//! The agent loop: model ⇄ tools until the model answers in plain text.
//!
//! The DB lock is only held while building the prompt and while a single tool
//! runs — never across a network call — so the UI stays responsive while the
//! agent thinks.

use std::sync::Arc;

use parking_lot::Mutex;
use rusqlite::Connection;
use serde_json::json;

use super::llm::{ChatMessage, ChatRequest};
use super::prompts::system_prompt;
use super::router::{normalize_config, resolve_profile, ProviderFactory, Purpose};
use super::store;
use super::tools::{self, ToolSet};
use super::undo;
use crate::db::{get_ai_config, today_date_by_settings, ymd};
use crate::domain::{briefs, memory, scheduler};
use crate::models::{AgentActionSummary, AgentEvent, AgentRunRecord, CmdResult, DayBrief, UndoResult};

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

pub type Emit<'a> = &'a (dyn Fn(AgentEvent) + Send + Sync);

fn toolset_for(p: Purpose) -> ToolSet {
    match p {
        Purpose::Chat | Purpose::Planning => ToolSet::All,
        Purpose::Reflection => ToolSet::MemoryOnly,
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

pub async fn run_agent(deps: &AgentDeps, req: RunRequest, emit: Emit<'_>) -> CmdResult<AgentRunRecord> {
    let purpose = req.purpose;
    let toolset = toolset_for(purpose);
    let max_steps = req.max_steps.unwrap_or(match purpose {
        Purpose::Planning => 14,
        Purpose::Chat => 10,
        Purpose::Reflection => 4,
        _ => 1,
    });

    // ── prepare (short lock) ──
    let (rp, run_id, thread_id, mut messages) = {
        let conn = deps.db.lock();
        let cfg = normalize_config(get_ai_config(&conn)?);
        let rp = resolve_profile(&cfg, purpose);
        // Chat continues a thread; weekly planning gets its own thread (fresh
        // context, but the user can read and continue it); the rest are ephemeral.
        let thread_id = match purpose {
            Purpose::Chat => Some(match req.thread_id.as_deref() {
                Some(id) if store::get_thread(&conn, id)?.is_some() => id.to_string(),
                _ => store::create_thread(&conn, "和团子聊聊")?.id,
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
            msgs.extend(store::history_for_llm(&conn, t, 40)?);
        }
        let user = ChatMessage::user(req.message.clone());
        if let Some(t) = &thread_id {
            store::append_message(&conn, t, Some(&run_id), &user, None)?;
            store::touch_thread(&conn, t, if purpose == Purpose::Chat { Some(&req.message) } else { None })?;
        }
        msgs.push(user);
        (rp, run_id, thread_id, msgs)
    };

    emit(AgentEvent::RunStarted { run_id: run_id.clone(), purpose: purpose.as_str().to_string(), model: rp.profile.model.clone() });

    if let (Purpose::Chat, Some(thread)) = (purpose, thread_id.as_deref()) {
        let conn = deps.db.lock();
        if let Some(p) = super::confirmation::check_in(&conn, &req.message)? {
            let run = super::confirmation::save(&conn, &run_id, thread, p, 0, 0)?;
            drop(conn);
            emit(AgentEvent::Finished { run: run.clone() });
            return Ok(run);
        }
    }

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
            messages.push(ChatMessage::system("（工具调用次数已到上限：请不要再调用工具，直接用一两句话总结你已经完成的操作。）"));
        }
        // A direct check-in is already committed. Only ask for the final reply
        // now, so a later proposal can't replace this run's undo record.
        let summarize_only = purpose == Purpose::Chat && !changesets.is_empty();
        let request = ChatRequest {
            model: rp.profile.model.clone(),
            messages: messages.clone(),
            tools: if summarize_only { Vec::new() } else { specs.clone() },
            thinking: rp.profile.thinking && purpose != Purpose::Brief,
            effort: rp.profile.effort.clone(),
            temperature: rp.profile.temperature,
            json_mode: purpose == Purpose::Brief,
            max_tokens: None,
        };
        let resp = match provider.chat(request.clone()).await {
            Ok(r) => r,
            // A rejected history (e.g. reasoning_content missing on old turns after
            // switching models) shouldn't kill the turn: retry once with fresh context.
            Err(e) if step == 0 && e.contains("400") && messages.len() > 2 => {
                let fresh = vec![messages[0].clone(), messages[messages.len() - 1].clone()];
                messages = fresh.clone();
                match provider.chat(ChatRequest { messages: fresh, ..request }).await {
                    Ok(r) => r,
                    Err(e2) => return fail(deps, &run_id, &actions, &changesets, tin, tout, &e2, emit),
                }
            }
            Err(e) => return fail(deps, &run_id, &actions, &changesets, tin, tout, &e, emit),
        };
        tin += resp.usage.prompt_tokens;
        tout += resp.usage.completion_tokens;
        let msg = resp.message;
        if summarize_only && !msg.tool_calls.is_empty() {
            final_text = actions.iter().filter(|a| a.ok).map(|a| a.summary.as_str()).collect::<Vec<_>>().join("\n");
            if let Some(t) = &thread_id {
                store::append_message(&deps.db.lock(), t, Some(&run_id), &ChatMessage::assistant(&final_text), None)?;
            }
            break;
        }
        if let Some(thread) = thread_id.as_deref().filter(|_| !msg.tool_calls.is_empty() && !is_last) {
            let conn = deps.db.lock();
            match super::confirmation::intercept(&conn, purpose, &req.message, &msg.tool_calls) {
                Ok(Some(proposal)) => {
                    let run = super::confirmation::save(&conn, &run_id, thread, proposal, tin, tout)?;
                    drop(conn);
                    emit(AgentEvent::Finished { run: run.clone() });
                    return Ok(run);
                }
                Ok(None) => {}
                Err(e) => {
                    drop(conn);
                    return fail(deps, &run_id, &actions, &changesets, tin, tout, &e, emit);
                }
            }
        }
        if let Some(t) = &thread_id {
            let conn = deps.db.lock();
            store::append_message(&conn, t, Some(&run_id), &msg, None)?;
        }
        if let Some(r) = msg.reasoning.as_deref().filter(|r| !r.trim().is_empty()) {
            emit(AgentEvent::Thinking { run_id: run_id.clone(), text: clip(r, 800) });
        }
        messages.push(msg.clone());

        if msg.tool_calls.is_empty() || is_last {
            final_text = msg.content.clone();
            break;
        }
        if !msg.content.trim().is_empty() {
            emit(AgentEvent::AssistantMessage { run_id: run_id.clone(), content: msg.content.clone() });
        }

        for call in &msg.tool_calls {
            emit(AgentEvent::ToolCall { run_id: run_id.clone(), call_id: call.id.clone(), name: call.name.clone(), arguments: clip(&call.arguments, 600) });
            let (ok, summary, content) = if !tools::is_allowed(toolset, &call.name) {
                (false, format!("工具 {} 在这里不可用", call.name), json!({ "ok": false, "error": "tool not available in this mode" }).to_string())
            } else {
                let conn = deps.db.lock();
                let result = if tools::is_mutating(&call.name) {
                    undo::capture(&conn, |c| tools::execute(c, &call.name, &call.arguments)).map(|(out, cs)| {
                        changesets.push(cs);
                        out
                    })
                } else {
                    tools::execute(&conn, &call.name, &call.arguments)
                };
                match result {
                    Ok(out) => (true, out.summary, out.data.to_string()),
                    Err(e) => (false, format!("⚠️ {}：{}", call.name, clip(&e, 80)), json!({ "ok": false, "error": e }).to_string()),
                }
            };
            let tool_msg = ChatMessage::tool(call.id.clone(), clip(&content, 6000));
            if let Some(t) = &thread_id {
                let conn = deps.db.lock();
                store::append_message(&conn, t, Some(&run_id), &tool_msg, Some(&call.name))?;
            }
            messages.push(tool_msg);
            emit(AgentEvent::ToolResult { run_id: run_id.clone(), call_id: call.id.clone(), name: call.name.clone(), ok, summary: summary.clone() });
            if tools::is_mutating(&call.name) || !ok {
                actions.push(AgentActionSummary { tool: call.name.clone(), summary, ok });
            }
        }
    }

    if final_text.trim().is_empty() {
        final_text = if actions.iter().any(|a| a.ok) {
            format!(
                "好啦～我做了这些：\n{}",
                actions.iter().filter(|a| a.ok).map(|a| format!("- {}", a.summary)).collect::<Vec<_>>().join("\n")
            )
        } else {
            "唔…团子没想好怎么回答，换个说法再试试？".to_string()
        };
    }

    let run = {
        let conn = deps.db.lock();
        let blob = undo::pack(&changesets);
        store::finish_run(&conn, &run_id, "done", &final_text, &actions, if blob.is_empty() { None } else { Some(&blob) }, tin, tout, None)?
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
        store::finish_run(&conn, run_id, "error", "", actions, if blob.is_empty() { None } else { Some(&blob) }, tin, tout, Some(err))?;
    }
    emit(AgentEvent::Failed { run_id: run_id.to_string(), message: err.to_string() });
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
        return Ok(UndoResult { run_id: run_id.to_string(), applied: false, skipped_conflicts: 0 });
    }
    let skipped = undo::revert(conn, &blob)?;
    store::mark_undone(conn, run_id)?;
    Ok(UndoResult { run_id: run_id.to_string(), applied: true, skipped_conflicts: skipped })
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
    let run = run_agent(deps, RunRequest { purpose: Purpose::Brief, thread_id: None, message: draft_text, max_steps: Some(1) }, emit).await?;
    let parsed: serde_json::Value = serde_json::from_str(crate::ai::extract_json_block(&run.final_message)).unwrap_or_else(|_| json!({ "content": run.final_message }));
    let content = parsed["content"].as_str().unwrap_or(&run.final_message).trim().to_string();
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

/// Evening reflection: distils patterns into long-term memory.
pub async fn reflect_day(deps: &AgentDeps, emit: Emit<'_>) -> CmdResult<AgentRunRecord> {
    let message = {
        let conn = deps.db.lock();
        let today = ymd(today_date_by_settings(&conn)?);
        let tasks = crate::domain::planning::list_tasks_active_on(&conn, &today)?;
        let lines: Vec<String> = tasks
            .iter()
            .filter(|t| t.status == "pending" || t.status == "done")
            .map(|t| {
                format!(
                    "{}｜{}｜预计 {}｜实际 {}｜{}",
                    if t.status == "done" { "✓" } else { "✗" },
                    t.title,
                    t.est_minutes,
                    t.actual_minutes.map(|m| m.to_string()).unwrap_or_else(|| "-".into()),
                    t.tier
                )
            })
            .collect();
        let feeling = crate::domain::planning::get_day_plan_optional(&conn, &today)?.and_then(|p| p.feeling).unwrap_or_else(|| "未记录".into());
        format!("今天（{today}）的执行数据：\n{}\n体感：{feeling}", lines.join("\n"))
    };
    run_agent(deps, RunRequest { purpose: Purpose::Reflection, thread_id: None, message, max_steps: None }, emit).await
}
