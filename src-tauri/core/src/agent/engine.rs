//! The agent loop: model ⇄ tools (+ parallel subagents) until the model answers in plain text.
//!
//! The DB lock is only held while building the prompt and while a single tool
//! runs — never across a network call — so the UI stays responsive while the
//! agent thinks.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures_util::future::join_all;
use parking_lot::Mutex;
use rusqlite::Connection;
use serde_json::{json, Value};

use super::cancel::StopSignal;
use super::llm::{ChatMessage, ChatRequest, ChatResponse, LlmProvider, StreamDelta, ToolCall};
use super::prompts::{subagent_system_prompt, system_prompt, turn_context};
use super::router::{normalize_config, resolve_profile, ProviderFactory, Purpose};
use super::store;
use super::tools::{self, ToolSet};
use super::undo;
use crate::db::{
    get_agent_state, get_ai_config, get_kv, parse_date, set_kv, today_date_by_settings, utc_iso_to_local_date, ymd,
};
use crate::domain::{briefs, memory, notes, portrait, scheduler};
use crate::models::{
    AgentActionSummary, AgentEvent, AgentRunRecord, CmdResult, DayBrief, UndoResult,
};

pub type Db = Arc<Mutex<Connection>>;

pub struct AgentDeps {
    pub db: Db,
    pub factory: Arc<dyn ProviderFactory>,
}

pub struct RunRequest {
    pub purpose: Purpose,
    pub thread_id: Option<String>,
    pub message: String,
    pub max_steps: Option<usize>,
}

const KV_LAST_REFLECTION: &str = "last_reflection_day";

pub type Emit<'a> = &'a (dyn Fn(AgentEvent) + Send + Sync);

fn toolset_for(p: Purpose) -> ToolSet {
    match p {
        Purpose::Chat => ToolSet::All,
        Purpose::Planning => ToolSet::Planning,
        Purpose::Reflection => ToolSet::Reflection,
        _ => ToolSet::None,
    }
}

fn clip(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        s.to_string()
    } else {
        format!("{}…", s.chars().take(n).collect::<String>())
    }
}

/// Forwards a reply to the UI while it is generated, batched so that fast models
/// don't flood the event channel. Also remembers the text, in case the run is stopped.
struct Relay<'a> {
    run_id: &'a str,
    emit: Emit<'a>,
    state: Mutex<RelayState>,
}

#[derive(Default)]
struct RelayState {
    said: String,
    text: String,
    reasoning: String,
    sent_at: Option<Instant>,
}

impl<'a> Relay<'a> {
    const BATCH: Duration = Duration::from_millis(40);

    fn start(run_id: &'a str, emit: Emit<'a>) -> Self {
        emit(AgentEvent::StepStarted { run_id: run_id.to_string() });
        Self { run_id, emit, state: Mutex::default() }
    }

    fn push(&self, delta: StreamDelta) {
        let mut st = self.state.lock();
        match delta {
            StreamDelta::Text(t) => {
                st.said.push_str(&t);
                st.text.push_str(&t);
            }
            StreamDelta::Reasoning(t) => st.reasoning.push_str(&t),
            StreamDelta::Restart => {
                *st = RelayState::default();
                (self.emit)(AgentEvent::StepStarted { run_id: self.run_id.to_string() });
                return;
            }
        }
        if st.sent_at.is_none_or(|t| t.elapsed() >= Self::BATCH) {
            self.send(&mut st);
        }
    }

    fn send(&self, st: &mut RelayState) {
        if st.text.is_empty() && st.reasoning.is_empty() {
            return;
        }
        st.sent_at = Some(Instant::now());
        (self.emit)(AgentEvent::Delta {
            run_id: self.run_id.to_string(),
            text: std::mem::take(&mut st.text),
            reasoning: std::mem::take(&mut st.reasoning),
        });
    }

    /// Sends what is left of the batch.
    fn flush(&self) {
        self.send(&mut self.state.lock());
    }

    fn said(&self) -> String {
        self.state.lock().said.trim().to_string()
    }
}

/// One model call; `None` when the user stopped the run meanwhile.
async fn ask_model(
    provider: &dyn LlmProvider,
    req: ChatRequest,
    relay: Option<&Relay<'_>>,
    stop: &StopSignal,
) -> Option<Result<ChatResponse, String>> {
    let Some(relay) = relay else {
        return stop.or_stop(provider.chat(req)).await;
    };
    let push = |d: StreamDelta| relay.push(d);
    let out = stop.or_stop(provider.chat_stream(req, &push)).await;
    relay.flush();
    out
}

struct SubagentResult {
    call_id: String,
    ok: bool,
    summary: String,
    content: String,
    actions: Vec<AgentActionSummary>,
    changesets: Vec<Vec<u8>>,
    tokens_in: i64,
    tokens_out: i64,
}

async fn run_subagent_once(deps: &AgentDeps, call: &ToolCall, stop: &StopSignal) -> SubagentResult {
    let args: Value = match serde_json::from_str(&call.arguments) {
        Ok(v) => v,
        Err(e) => {
            return SubagentResult {
                call_id: call.id.clone(),
                ok: false,
                summary: format!("⚠️ 子代理参数无效：{e}"),
                content: json!({ "ok": false, "error": format!("参数不是合法 JSON：{e}") }).to_string(),
                actions: Vec::new(),
                changesets: Vec::new(),
                tokens_in: 0,
                tokens_out: 0,
            };
        }
    };
    let goal = args
        .get("goal")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    if goal.is_empty() {
        return SubagentResult {
            call_id: call.id.clone(),
            ok: false,
            summary: "⚠️ 子代理缺少 goal".into(),
            content: json!({ "ok": false, "error": "缺少 goal 参数" }).to_string(),
            actions: Vec::new(),
            changesets: Vec::new(),
            tokens_in: 0,
            tokens_out: 0,
        };
    }
    let role = match args.get("role").and_then(|v| v.as_str()) {
        Some("writer") => "writer",
        _ => "researcher",
    };
    let context = args
        .get("context")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let model_hint = args.get("model").and_then(|v| v.as_str()).unwrap_or("flash");

    let toolset = if role == "writer" {
        ToolSet::Writer
    } else {
        ToolSet::ReadOnly
    };
    let specs = tools::specs(toolset);

    let (rp, sys) = {
        let conn = deps.db.lock();
        let cfg = match get_ai_config(&conn) {
            Ok(c) => normalize_config(c),
            Err(e) => {
                return SubagentResult {
                    call_id: call.id.clone(),
                    ok: false,
                    summary: format!("⚠️ 子代理读取配置失败：{}", clip(&e, 60)),
                    content: json!({ "ok": false, "error": e }).to_string(),
                    actions: Vec::new(),
                    changesets: Vec::new(),
                    tokens_in: 0,
                    tokens_out: 0,
                };
            }
        };
        let purpose = if model_hint == "pro" {
            Purpose::Planning
        } else {
            Purpose::Chat
        };
        let rp = resolve_profile(&cfg, purpose);
        let sys = match subagent_system_prompt(&conn, role) {
            Ok(s) => s,
            Err(e) => {
                return SubagentResult {
                    call_id: call.id.clone(),
                    ok: false,
                    summary: format!("⚠️ 子代理初始化失败：{}", clip(&e, 60)),
                    content: json!({ "ok": false, "error": e }).to_string(),
                    actions: Vec::new(),
                    changesets: Vec::new(),
                    tokens_in: 0,
                    tokens_out: 0,
                };
            }
        };
        (rp, sys)
    };

    let provider = match deps.factory.make(&rp) {
        Ok(p) => p,
        Err(e) => {
            return SubagentResult {
                call_id: call.id.clone(),
                ok: false,
                summary: format!("⚠️ 子代理模型不可用：{}", clip(&e, 60)),
                content: json!({ "ok": false, "error": e }).to_string(),
                actions: Vec::new(),
                changesets: Vec::new(),
                tokens_in: 0,
                tokens_out: 0,
            };
        }
    };

    let user_prompt = match context {
        Some(ctx) => format!("目标：{goal}\n\n附带材料：\n{ctx}"),
        None => format!("目标：{goal}"),
    };
    let mut messages = vec![ChatMessage::system(sys), ChatMessage::user(user_prompt)];
    let mut sub_actions = Vec::new();
    let mut sub_changesets = Vec::new();
    let (mut tin, mut tout) = (0i64, 0i64);
    let mut answer = String::new();
    let max_steps = 6usize;

    for step in 0..max_steps {
        let is_last = step + 1 == max_steps;
        if is_last {
            messages.push(ChatMessage::system(
                "（步数已到上限：请不要再调工具，直接返回精炼结论给主代理。）",
            ));
        }
        let req = ChatRequest {
            model: rp.profile.model.clone(),
            messages: messages.clone(),
            tools: if is_last { Vec::new() } else { specs.clone() },
            thinking: rp.profile.thinking,
            effort: rp.profile.effort.clone(),
            temperature: rp.profile.temperature,
            json_mode: false,
            max_tokens: None,
        };
        let reply = stop.or_stop(provider.chat(req)).await.unwrap_or_else(|| Err("已停下".to_string()));
        let resp = match reply {
            Ok(r) => r,
            Err(e) => {
                return SubagentResult {
                    call_id: call.id.clone(),
                    ok: false,
                    summary: format!("⚠️ 子代理执行失败：{}", clip(&e, 60)),
                    content: json!({ "ok": false, "error": e }).to_string(),
                    actions: sub_actions,
                    changesets: sub_changesets,
                    tokens_in: tin,
                    tokens_out: tout,
                };
            }
        };
        tin += resp.usage.prompt_tokens;
        tout += resp.usage.completion_tokens;
        let msg = resp.message;
        messages.push(msg.clone());
        if msg.tool_calls.is_empty() || is_last {
            answer = msg.content;
            break;
        }
        for sub_call in &msg.tool_calls {
            let content = if !tools::is_allowed(toolset, &sub_call.name) {
                json!({ "ok": false, "error": "该工具在子代理角色中不可用" }).to_string()
            } else {
                let conn = deps.db.lock();
                let res = if tools::is_mutating(&sub_call.name) {
                    undo::capture(&conn, |c| tools::execute(c, &sub_call.name, &sub_call.arguments)).map(
                        |(out, cs)| {
                            sub_changesets.push(cs);
                            out
                        },
                    )
                } else {
                    tools::execute(&conn, &sub_call.name, &sub_call.arguments)
                };
                match res {
                    Ok(out) => {
                        if tools::is_mutating(&sub_call.name) {
                            sub_actions.push(AgentActionSummary {
                                tool: sub_call.name.clone(),
                                summary: out.summary,
                                ok: true,
                            });
                        }
                        out.data.to_string()
                    }
                    Err(e) => json!({ "ok": false, "error": e }).to_string(),
                }
            };
            messages.push(ChatMessage::tool(sub_call.id.clone(), clip(&content, 5000)));
        }
    }

    let summary_label = if role == "writer" {
        format!("🧩 子代理（整理）完成：{}", clip(&goal, 34))
    } else {
        format!("🧩 子代理（调研）完成：{}", clip(&goal, 34))
    };
    let payload = json!({
        "ok": true,
        "role": role,
        "result": clip(answer.trim(), 2800),
        "actions": sub_actions.iter().map(|a| a.summary.clone()).collect::<Vec<_>>(),
    });
    SubagentResult {
        call_id: call.id.clone(),
        ok: true,
        summary: summary_label,
        content: payload.to_string(),
        actions: sub_actions,
        changesets: sub_changesets,
        tokens_in: tin,
        tokens_out: tout,
    }
}

pub async fn run_agent(deps: &AgentDeps, req: RunRequest, emit: Emit<'_>) -> CmdResult<AgentRunRecord> {
    let purpose = req.purpose;
    let toolset = toolset_for(purpose);
    let max_steps = req.max_steps.unwrap_or(match purpose {
        Purpose::Planning => 14,
        Purpose::Chat => 12,
        Purpose::Reflection => 6,
        _ => 1,
    });

    // ── prepare (short lock) ──
    let (rp, run_id, thread_id, mut messages) = {
        let conn = deps.db.lock();
        let cfg = normalize_config(get_ai_config(&conn)?);
        let rp = resolve_profile(&cfg, purpose);
        let thread_id = match purpose {
            Purpose::Chat => Some(match req.thread_id.as_deref() {
                Some(id) if store::get_thread(&conn, id)?.is_some() => id.to_string(),
                _ => store::create_thread(&conn, store::NEW_THREAD_TITLE)?.id,
            }),
            Purpose::Planning => Some(match req.thread_id.as_deref() {
                Some(id) if store::get_thread(&conn, id)?.is_some() => id.to_string(),
                _ => {
                    let week = crate::db::week_start_of(today_date_by_settings(&conn)?);
                    store::create_thread(&conn, &format!("每周规划 · {}", week.format("%m/%d")))?.id
                }
            }),
            _ => None,
        };
        let run_id = store::create_run(&conn, thread_id.as_deref(), purpose.as_str(), &rp.profile.model)?;
        let (sys, mem_ids) = system_prompt(&conn, purpose, &req.message)?;
        memory::touch_used(&conn, &mem_ids)?;
        let mut msgs = vec![ChatMessage::system(sys)];
        if let (Some(t), Purpose::Chat) = (&thread_id, purpose) {
            super::confirmation::dismiss_for_thread(&conn, t)?;
            msgs.extend(store::history_for_llm(&conn, t, 40)?);
        }
        let user = ChatMessage::user(req.message.clone());
        if let Some(t) = &thread_id {
            store::append_message(&conn, t, Some(&run_id), &user, None)?;
            store::touch_thread(
                &conn,
                t,
                if purpose == Purpose::Chat {
                    Some(&req.message)
                } else {
                    None
                },
            )?;
        }
        // Volatile facts go last so the system prompt + history stay a cacheable prefix.
        msgs.push(ChatMessage::system(turn_context(&conn)?));
        msgs.push(user);
        (rp, run_id, thread_id, msgs)
    };

    let stop = StopSignal::register(&run_id);
    emit(AgentEvent::RunStarted {
        run_id: run_id.clone(),
        thread_id: thread_id.clone(),
        purpose: purpose.as_str().to_string(),
        model: rp.profile.model.clone(),
    });

    let provider = match deps.factory.make(&rp) {
        Ok(p) => p,
        Err(e) => return fail(deps, &run_id, &[], &[], 0, 0, &e, emit),
    };

    let specs = tools::specs(toolset);
    let mut actions: Vec<AgentActionSummary> = Vec::new();
    let mut changesets: Vec<Vec<u8>> = Vec::new();
    let (mut tin, mut tout) = (0i64, 0i64);
    let mut final_text = String::new();

    for step in 0..max_steps {
        let is_last = step + 1 == max_steps && max_steps > 1;
        if is_last {
            messages.push(ChatMessage::system(
                "（工具调用次数已到上限：请不要再调用工具，直接用一两句话总结你已经完成的操作。）",
            ));
        }
        let request = ChatRequest {
            model: rp.profile.model.clone(),
            messages: messages.clone(),
            tools: if is_last { Vec::new() } else { specs.clone() },
            thinking: rp.profile.thinking && purpose != Purpose::Brief,
            effort: rp.profile.effort.clone(),
            temperature: rp.profile.temperature,
            json_mode: purpose == Purpose::Brief,
            max_tokens: None,
        };
        // Runs without a thread (brief, reflection) have nobody watching them.
        let relay = thread_id.is_some().then(|| Relay::start(&run_id, emit));
        let mut reply = ask_model(&*provider, request.clone(), relay.as_ref(), &stop).await;
        if step == 0 && messages.len() > 3 && matches!(&reply, Some(Err(e)) if e.contains("400")) {
            // Drop the replayed history, keep system prompt + turn context + the new message.
            let last = messages.len() - 1;
            messages = vec![messages[0].clone(), messages[last - 1].clone(), messages[last].clone()];
            reply = ask_model(&*provider, ChatRequest { messages: messages.clone(), ..request }, relay.as_ref(), &stop).await;
        }
        let resp = match reply {
            Some(Ok(r)) => r,
            Some(Err(e)) => return fail(deps, &run_id, &actions, &changesets, tin, tout, &e, emit),
            None => {
                let said = relay.map(|r| r.said()).unwrap_or_default();
                return finish_stopped(deps, &run_id, thread_id.as_deref(), &said, &actions, &changesets, tin, tout, emit);
            }
        };
        tin += resp.usage.prompt_tokens;
        tout += resp.usage.completion_tokens;
        if resp.usage.cached_tokens > 0 {
            let conn = deps.db.lock();
            store::add_run_cached_tokens(&conn, &run_id, resp.usage.cached_tokens)?;
        }
        let msg = resp.message;

        // Check confirmation interception (weekly planning batch preview OR explicit negation guard).
        if let Some(thread) = thread_id.as_deref().filter(|_| !msg.tool_calls.is_empty() && !is_last) {
            let non_ask: Vec<ToolCall> = msg
                .tool_calls
                .iter()
                .filter(|c| c.name != "ask_checkin")
                .cloned()
                .collect();
            let conn = deps.db.lock();
            match super::confirmation::intercept(&conn, purpose, &req.message, &non_ask) {
                Ok(Some(proposal)) => {
                    let blob = undo::pack(&changesets);
                    let run = super::confirmation::save(
                        &conn,
                        &run_id,
                        thread,
                        proposal,
                        &actions,
                        (!blob.is_empty()).then_some(blob.as_slice()),
                        tin,
                        tout,
                    )?;
                    drop(conn);
                    emit(AgentEvent::Finished { run: run.clone() });
                    return Ok(run);
                }
                Ok(None) => {}
                Err(e) => {
                    // A bad id in one call spoils the preview. Nothing was applied, so let the model fix it.
                    let why = json!({ "ok": false, "error": format!("预览失败，这一轮的工具都没有执行：{e}") }).to_string();
                    let results: Vec<_> = msg.tool_calls.iter().map(|c| (c, why.clone())).collect();
                    push_exchange(&conn, thread, &run_id, &mut messages, &msg, &results)?;
                    continue;
                }
            }
        }

        // If `ask_checkin` is requested alongside other unambiguous calls in the same turn,
        // execute the unambiguous calls first and then present the confirmation card!
        let ask_call = if !is_last && thread_id.is_some() {
            msg.tool_calls.iter().find(|c| c.name == "ask_checkin").cloned()
        } else {
            None
        };

        // Only persist the assistant message with tool calls when not immediately short-circuiting into ask_checkin-only.
        let has_other_calls = msg.tool_calls.iter().any(|c| c.name != "ask_checkin");
        if ask_call.is_none() || has_other_calls {
            let persist_msg = if ask_call.is_some() {
                let mut m = msg.clone();
                m.tool_calls.retain(|c| c.name != "ask_checkin");
                m
            } else {
                msg.clone()
            };
            if let Some(t) = &thread_id {
                let conn = deps.db.lock();
                store::append_message(&conn, t, Some(&run_id), &persist_msg, None)?;
            }
            messages.push(persist_msg);
        }

        if let Some(r) = msg.reasoning.as_deref().filter(|r| !r.trim().is_empty()) {
            emit(AgentEvent::Thinking {
                run_id: run_id.clone(),
                text: clip(r, 800),
            });
        }

        if msg.tool_calls.is_empty() || is_last {
            final_text = msg.content.clone();
            break;
        }
        if !msg.content.trim().is_empty() && ask_call.is_none() {
            emit(AgentEvent::AssistantMessage {
                run_id: run_id.clone(),
                content: msg.content.clone(),
            });
        }

        // Split normal tool calls vs parallel subagent calls (excluding ask_checkin).
        let exec_calls: Vec<&ToolCall> = msg
            .tool_calls
            .iter()
            .filter(|c| c.name != "ask_checkin")
            .collect();
        let sub_calls: Vec<&ToolCall> = exec_calls
            .iter()
            .copied()
            .filter(|c| c.name == "run_subagent" && tools::is_allowed(toolset, "run_subagent"))
            .collect();

        // Execute synchronous DB tools first (under short locks), then run any subagents concurrently.
        let mut results_by_id: HashMap<String, (bool, String, String)> = HashMap::new();
        for call in exec_calls.iter().copied().filter(|c| c.name != "run_subagent") {
            emit(AgentEvent::ToolCall {
                run_id: run_id.clone(),
                call_id: call.id.clone(),
                name: call.name.clone(),
                arguments: clip(&call.arguments, 600),
            });
            let (ok, summary, content) = if !tools::is_allowed(toolset, &call.name) {
                (
                    false,
                    format!("工具 {} 在这里不可用", call.name),
                    json!({ "ok": false, "error": "tool not available in this mode" }).to_string(),
                )
            } else {
                let conn = deps.db.lock();
                let result = if tools::is_mutating(&call.name) {
                    undo::capture(&conn, |c| tools::execute(c, &call.name, &call.arguments)).map(
                        |(out, cs)| {
                            changesets.push(cs);
                            out
                        },
                    )
                } else {
                    tools::execute(&conn, &call.name, &call.arguments)
                };
                match result {
                    Ok(out) => (true, out.summary, out.data.to_string()),
                    Err(e) => (
                        false,
                        format!("⚠️ {}：{}", call.name, clip(&e, 80)),
                        json!({ "ok": false, "error": e }).to_string(),
                    ),
                }
            };
            emit(AgentEvent::ToolResult {
                run_id: run_id.clone(),
                call_id: call.id.clone(),
                name: call.name.clone(),
                ok,
                summary: summary.clone(),
                changed: ok && tools::is_mutating(&call.name),
            });
            if tools::is_mutating(&call.name) || !ok {
                actions.push(AgentActionSummary {
                    tool: call.name.clone(),
                    summary: summary.clone(),
                    ok,
                });
            }
            results_by_id.insert(call.id.clone(), (ok, summary, content));
        }

        if !sub_calls.is_empty() {
            for call in &sub_calls {
                emit(AgentEvent::ToolCall {
                    run_id: run_id.clone(),
                    call_id: call.id.clone(),
                    name: call.name.clone(),
                    arguments: clip(&call.arguments, 600),
                });
            }
            let sub_results = join_all(sub_calls.iter().map(|c| run_subagent_once(deps, c, &stop))).await;
            for sr in sub_results {
                tin += sr.tokens_in;
                tout += sr.tokens_out;
                let changed = !sr.changesets.is_empty();
                actions.extend(sr.actions);
                changesets.extend(sr.changesets);
                emit(AgentEvent::ToolResult {
                    run_id: run_id.clone(),
                    call_id: sr.call_id.clone(),
                    name: "run_subagent".into(),
                    ok: sr.ok,
                    summary: sr.summary.clone(),
                    changed,
                });
                if !sr.ok {
                    actions.push(AgentActionSummary {
                        tool: "run_subagent".into(),
                        summary: sr.summary.clone(),
                        ok: false,
                    });
                }
                results_by_id.insert(sr.call_id, (sr.ok, sr.summary, sr.content));
            }
        }

        // Append tool results in the exact order requested by the assistant message.
        for call in exec_calls {
            let content = results_by_id
                .remove(&call.id)
                .map(|(_, _, c)| c)
                .unwrap_or_else(|| json!({ "ok": false, "error": "工具不可用" }).to_string());
            let tool_msg = ChatMessage::tool(call.id.clone(), clip(&content, 6000));
            if let Some(t) = &thread_id {
                let conn = deps.db.lock();
                store::append_message(&conn, t, Some(&run_id), &tool_msg, Some(&call.name))?;
            }
            messages.push(tool_msg);
        }

        // Now handle ask_checkin if present in this step (preserving any prior committed writes!).
        if let (Some(ask), Some(thread)) = (ask_call, thread_id.as_deref()) {
            let conn = deps.db.lock();
            match super::confirmation::build_ask_checkin(&conn, &req.message, &ask) {
                Ok(proposal) => {
                    let blob = undo::pack(&changesets);
                    let run = super::confirmation::save(
                        &conn,
                        &run_id,
                        thread,
                        proposal,
                        &actions,
                        (!blob.is_empty()).then_some(blob.as_slice()),
                        tin,
                        tout,
                    )?;
                    drop(conn);
                    emit(AgentEvent::Finished { run: run.clone() });
                    return Ok(run);
                }
                Err(e) => {
                    // No card can be built from these arguments. Say why, so the model can look the task up.
                    let mut asked = if has_other_calls { ChatMessage::assistant("") } else { msg.clone() };
                    asked.tool_calls = vec![ask.clone()];
                    let why = json!({ "ok": false, "error": e }).to_string();
                    push_exchange(&conn, thread, &run_id, &mut messages, &asked, &[(&ask, why)])?;
                }
            }
        }
    }

    if final_text.trim().is_empty() {
        final_text = if actions.iter().any(|a| a.ok) {
            format!(
                "已处理：\n{}",
                actions
                    .iter()
                    .filter(|a| a.ok)
                    .map(|a| format!("- {}", a.summary))
                    .collect::<Vec<_>>()
                    .join("\n")
            )
        } else {
            "没想好怎么回答，换个说法再试试？".to_string()
        };
    }

    let run = {
        let conn = deps.db.lock();
        let blob = undo::pack(&changesets);
        store::finish_run(
            &conn,
            &run_id,
            "done",
            &final_text,
            &actions,
            if blob.is_empty() { None } else { Some(&blob) },
            tin,
            tout,
            None,
        )?
    };
    emit(AgentEvent::Finished { run: run.clone() });
    Ok(run)
}

/// Records an assistant message together with the results of its tool calls.
fn push_exchange(
    conn: &Connection,
    thread: &str,
    run_id: &str,
    messages: &mut Vec<ChatMessage>,
    asked: &ChatMessage,
    results: &[(&ToolCall, String)],
) -> CmdResult<()> {
    store::append_message(conn, thread, Some(run_id), asked, None)?;
    messages.push(asked.clone());
    for (call, content) in results {
        let answer = ChatMessage::tool(call.id.clone(), content.clone());
        store::append_message(conn, thread, Some(run_id), &answer, Some(&call.name))?;
        messages.push(answer);
    }
    Ok(())
}

/// Ends a run the user stopped. What it already changed stays, and stays undoable.
#[allow(clippy::too_many_arguments)]
fn finish_stopped(
    deps: &AgentDeps,
    run_id: &str,
    thread_id: Option<&str>,
    said: &str,
    actions: &[AgentActionSummary],
    changesets: &[Vec<u8>],
    tin: i64,
    tout: i64,
    emit: Emit<'_>,
) -> CmdResult<AgentRunRecord> {
    let done = actions.iter().filter(|a| a.ok).count();
    let mut text = if said.is_empty() { "已停下。".to_string() } else { format!("{said}…\n\n（已停下）") };
    if done > 0 {
        text.push_str(&format!("前面改好的 {done} 处保留了，不需要可以撤销。"));
    }
    let run = {
        let conn = deps.db.lock();
        if let Some(t) = thread_id {
            store::append_message(&conn, t, Some(run_id), &ChatMessage::assistant(&text), None)?;
        }
        let blob = undo::pack(changesets);
        store::finish_run(
            &conn,
            run_id,
            "cancelled",
            &text,
            actions,
            (!blob.is_empty()).then_some(blob.as_slice()),
            tin,
            tout,
            None,
        )?
    };
    emit(AgentEvent::Finished { run: run.clone() });
    Ok(run)
}

#[allow(clippy::too_many_arguments)]
fn fail(
    deps: &AgentDeps,
    run_id: &str,
    actions: &[AgentActionSummary],
    changesets: &[Vec<u8>],
    tin: i64,
    tout: i64,
    err: &str,
    emit: Emit<'_>,
) -> CmdResult<AgentRunRecord> {
    {
        let conn = deps.db.lock();
        let blob = undo::pack(changesets);
        store::finish_run(
            &conn,
            run_id,
            "error",
            "",
            actions,
            if blob.is_empty() { None } else { Some(&blob) },
            tin,
            tout,
            Some(err),
        )?;
    }
    emit(AgentEvent::Failed {
        run_id: run_id.to_string(),
        message: err.to_string(),
    });
    Err(err.to_string())
}

/// Reverts everything a run changed (skipping rows edited since).
pub fn undo_run(conn: &Connection, run_id: &str) -> CmdResult<UndoResult> {
    let run = store::get_run(conn, run_id)?.ok_or_else(|| "运行记录不存在".to_string())?;
    if run.status == "undone" {
        return Err("这次操作已经撤销过了".to_string());
    }
    let blob = store::get_undo_blob(conn, run_id)?.unwrap_or_default();
    if blob.is_empty() {
        return Ok(UndoResult {
            run_id: run_id.to_string(),
            applied: false,
            skipped_conflicts: 0,
        });
    }
    let skipped = undo::revert(conn, &blob)?;
    store::mark_undone(conn, run_id)?;
    Ok(UndoResult {
        run_id: run_id.to_string(),
        applied: true,
        skipped_conflicts: skipped,
    })
}

/// Morning brief by the AI; falls back to (and keeps) the local brief on failure.
pub async fn generate_brief(deps: &AgentDeps, date: &str, emit: Emit<'_>) -> CmdResult<DayBrief> {
    let draft_text = {
        let conn = deps.db.lock();
        let draft = scheduler::build_draft(&conn, date, &Default::default())?;
        let items: Vec<String> = draft
            .items
            .iter()
            .map(|i| format!("{}｜{}｜{} 分钟｜{}", i.tier, i.title, i.est_minutes, i.reason))
            .collect();
        format!(
            "日期 {date}；专注容量 {} 分钟，计划专注 {} 分钟、碎片 {} 分钟；精力 {}。\n计划：\n{}\n跳过：{}\n提示：{}",
            draft.capacity_minutes,
            draft.focus_minutes,
            draft.fragment_minutes,
            draft.energy,
            items.join("\n"),
            draft.skipped.join("；"),
            draft.notes.join("；")
        )
    };
    let run = run_agent(
        deps,
        RunRequest {
            purpose: Purpose::Brief,
            thread_id: None,
            message: draft_text,
            max_steps: Some(1),
        },
        emit,
    )
    .await?;
    if run.status != "done" {
        return Err(run.final_message);
    }
    let parsed: serde_json::Value = serde_json::from_str(crate::ai::extract_json_block(&run.final_message))
        .unwrap_or_else(|_| json!({ "content": run.final_message }));
    let content = parsed["content"]
        .as_str()
        .unwrap_or(&run.final_message)
        .trim()
        .to_string();
    let mood = match parsed["mood"].as_str().unwrap_or("happy") {
        m @ ("happy" | "focused" | "worried" | "sleepy" | "celebrate") => m.to_string(),
        _ => "happy".to_string(),
    };
    if content.is_empty() {
        return Err("AI 简报为空".to_string());
    }
    let conn = deps.db.lock();
    briefs::save_brief(&conn, date, &content, &mood, "ai")
}

/// Evening reflection: distils patterns, aliases, skills and working notes with full daily context
/// (tasks + feeling + today's journal + today's chat messages).
pub async fn reflect_day(deps: &AgentDeps, emit: Emit<'_>) -> CmdResult<AgentRunRecord> {
    let today = today_date_by_settings(&deps.db.lock())?;
    reflect_on(deps, today, emit).await
}

/// Reflects on the last day the user was active, if nobody did so that evening. Knowing
/// the user must not depend on them remembering to close the day.
pub async fn catch_up_reflection(deps: &AgentDeps, emit: Emit<'_>) -> CmdResult<Option<AgentRunRecord>> {
    let day = {
        let conn = deps.db.lock();
        let today = today_date_by_settings(&conn)?;
        let Some(last) = portrait::portrait(&conn, today)?.last_active else { return Ok(None) };
        let day = parse_date(&last)?;
        let reflected: Option<String> = get_kv(&conn, KV_LAST_REFLECTION)?;
        if (today - day).num_days() > 7 || reflected.is_some_and(|r| r >= last) {
            return Ok(None);
        }
        day
    };
    reflect_on(deps, day, emit).await.map(Some)
}

async fn reflect_on(deps: &AgentDeps, day: chrono::NaiveDate, emit: Emit<'_>) -> CmdResult<AgentRunRecord> {
    let message = {
        let conn = deps.db.lock();
        let actual_today = today_date_by_settings(&conn)?;
        let today = ymd(day);
        let tasks = crate::domain::planning::list_tasks_active_on(&conn, &today)?;
        let lines: Vec<String> = tasks
            .iter()
            .filter(|t| t.status == "pending" || t.status == "done")
            .map(|t| {
                let note = t
                    .note
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|n| format!("｜备注 {}", clip(n, 60)))
                    .unwrap_or_default();
                format!(
                    "{}｜{}｜预计 {}｜实际 {}｜{}{}",
                    if t.status == "done" { "✓" } else { "✗" },
                    t.title,
                    t.est_minutes,
                    t.actual_minutes.map(|m| m.to_string()).unwrap_or_else(|| "-".into()),
                    t.tier,
                    note
                )
            })
            .collect();
        let feeling = crate::domain::planning::get_day_plan_optional(&conn, &today)?
            .and_then(|p| p.feeling)
            .unwrap_or_else(|| "未记录".into());
        let journal = notes::get_daily_journal(&conn, &today)?
            .map(|j| j.content_md.trim().to_string())
            .filter(|s| !s.is_empty());

        // Pull that day's user & assistant chat snippets (in local timezone!) so reflection sees WHY things happened.
        let mut stmt = conn
            .prepare(
                "SELECT m.role, m.content, m.created_at FROM agent_messages m
                 JOIN agent_threads t ON t.id = m.thread_id
                 WHERE m.deleted_at IS NULL AND t.deleted_at IS NULL
                   AND m.role IN ('user', 'assistant')
                   AND length(trim(m.content)) > 0
                 ORDER BY m.created_at DESC
                 LIMIT 80",
            )
            .map_err(|e| e.to_string())?;
        let mut chat_lines: Vec<String> = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .filter(|(_, _, ts)| utc_iso_to_local_date(&conn, ts) == Some(day))
            .take(24)
            .map(|(role, content, _)| {
                format!(
                    "- {}：{}",
                    if role == "user" { "用户" } else { "助手" },
                    clip(content.trim(), 160)
                )
            })
            .collect();
        chat_lines.reverse();

        let state = get_agent_state(&conn)?;
        let mut sections = Vec::new();
        if day != actual_today {
            sections.push(format!(
                "这是补做 {today} 的复盘，下文的「今天」指那一天；现在其实是 {}，写备忘时用具体日期。",
                ymd(actual_today)
            ));
        }
        sections.push(format!("今天（{today}）的执行数据：\n{}\n体感：{feeling}", lines.join("\n")));
        if let Some(j) = journal {
            sections.push(format!("今日小结：\n{}", clip(&j, 500)));
        }
        if !chat_lines.is_empty() {
            sections.push(format!("今天聊过的内容：\n{}", chat_lines.join("\n")));
        }
        if !state.working_notes.trim().is_empty() {
            sections.push(format!("当前工作备忘：\n{}", state.working_notes.trim()));
        }
        sections.join("\n\n")
    };
    let request = RunRequest { purpose: Purpose::Reflection, thread_id: None, message, max_steps: None };
    let run = run_agent(deps, request, emit).await?;
    set_kv(&deps.db.lock(), KV_LAST_REFLECTION, &ymd(day), "local_only")?;
    Ok(run)
}
