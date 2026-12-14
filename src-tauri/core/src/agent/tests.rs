//! Agent loop tests with a scripted provider (no network).

use std::collections::VecDeque;
use std::sync::Arc;

use async_trait::async_trait;
use chrono::NaiveDate;
use parking_lot::Mutex;
use rusqlite::Connection;

use super::engine::{run_agent, undo_run, AgentDeps, RunRequest};
use super::llm::{ChatMessage, ChatRequest, ChatResponse, LlmProvider, Role, ToolCall, Usage};
use super::openai::OpenAiCompatProvider;
use super::router::{resolve_profile, ProviderFactory, Purpose, ResolvedProfile};
use super::store;
use super::tools::short;
use crate::db::{init_schema, set_today_override};
use crate::domain::ledger::current_balance;
use crate::domain::planning::{get_task_by_id, list_tasks_active_on};
use crate::domain::presets::import_study_plan;
use crate::domain::scheduler::{plan_day, PlanOptions};
use crate::models::{AgentEvent, AiConfig};

struct Scripted {
    replies: Mutex<VecDeque<ChatResponse>>,
    seen: Mutex<Vec<ChatRequest>>,
}

#[async_trait]
impl LlmProvider for Scripted {
    fn describe(&self) -> String {
        "scripted".into()
    }
    async fn chat(&self, req: ChatRequest) -> Result<ChatResponse, String> {
        self.seen.lock().push(req);
        self.replies.lock().pop_front().ok_or_else(|| "script exhausted".to_string())
    }
}

struct Factory(Arc<Scripted>);
impl ProviderFactory for Factory {
    fn make(&self, _rp: &ResolvedProfile) -> Result<Arc<dyn LlmProvider>, String> {
        Ok(self.0.clone())
    }
}

fn reply(content: &str, reasoning: Option<&str>, calls: Vec<(&str, String)>) -> ChatResponse {
    ChatResponse {
        message: ChatMessage {
            role: Role::Assistant,
            content: content.to_string(),
            reasoning: reasoning.map(str::to_string),
            tool_calls: calls
                .into_iter()
                .enumerate()
                .map(|(i, (n, a))| ToolCall { id: format!("call_{i}_{n}"), name: n.to_string(), arguments: a })
                .collect(),
            tool_call_id: None,
        },
        finish_reason: None,
        usage: Usage { prompt_tokens: 100, completion_tokens: 20 },
    }
}

fn setup() -> (AgentDeps, Arc<Scripted>) {
    set_today_override(Some(NaiveDate::from_ymd_opt(2026, 12, 14).unwrap()));
    let conn = Connection::open_in_memory().unwrap();
    init_schema(&conn).unwrap();
    import_study_plan(&conn).unwrap();
    plan_day(&conn, "2026-12-14", &PlanOptions::default()).unwrap();
    let scripted = Arc::new(Scripted { replies: Mutex::new(VecDeque::new()), seen: Mutex::new(vec![]) });
    (AgentDeps { db: Arc::new(Mutex::new(conn)), factory: Arc::new(Factory(scripted.clone())) }, scripted)
}

fn find_task(deps: &AgentDeps, needle: &str) -> crate::models::TaskItem {
    let conn = deps.db.lock();
    list_tasks_active_on(&conn, "2026-12-14").unwrap().into_iter().find(|t| t.title.contains(needle)).unwrap()
}

#[tokio::test]
async fn completes_a_task_from_chat_and_can_be_undone() {
    let (deps, script) = setup();
    let bbc = find_task(&deps, "BBC");
    script.replies.lock().extend([
        reply("", Some("用户说 BBC 听完了，找到任务"), vec![("complete_task", format!(r#"{{"task_id":"{}","actual_minutes":45,"note":"a far cry from"}}"#, short(&bbc.id)))]),
        reply("搞定！BBC 精听记为 45 分钟 🎧", Some("总结"), vec![]),
    ]);
    let events = Arc::new(Mutex::new(Vec::<AgentEvent>::new()));
    let ev = events.clone();
    let emit = move |e: AgentEvent| ev.lock().push(e);
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None, message: "BBC 听完了，用了 45 分钟".into(), max_steps: None }, &emit)
        .await
        .unwrap();

    assert_eq!(run.final_message, "搞定！BBC 精听记为 45 分钟 🎧");
    assert!(run.undoable);
    assert_eq!(run.actions.len(), 1);
    assert!(run.actions[0].summary.contains("BBC"));
    {
        let conn = deps.db.lock();
        let t = get_task_by_id(&conn, &bbc.id).unwrap().unwrap();
        assert_eq!(t.status, "done");
        assert_eq!(t.actual_minutes, Some(45));
        assert!(current_balance(&conn).unwrap() > 0.0);
        // thread persisted: user, assistant(tool call), tool, assistant
        let msgs = store::list_messages(&conn, run.thread_id.as_deref().unwrap(), 50).unwrap();
        let roles: Vec<&str> = msgs.iter().map(|m| m.role.as_str()).collect();
        assert_eq!(roles, vec!["user", "assistant", "tool", "assistant"]);
    }
    let kinds: Vec<String> = events.lock().iter().map(|e| serde_json::to_value(e).unwrap()["kind"].as_str().unwrap().to_string()).collect();
    assert_eq!(kinds.first().map(String::as_str), Some("runStarted"));
    assert!(kinds.contains(&"toolCall".to_string()));
    assert!(kinds.contains(&"toolResult".to_string()));
    assert_eq!(kinds.last().map(String::as_str), Some("finished"));

    // second request must echo the first reasoning back (DeepSeek thinking + tools rule)
    let seen = script.seen.lock();
    let second = &seen[1];
    let asst = second.messages.iter().find(|m| m.role == Role::Assistant).unwrap();
    assert_eq!(asst.reasoning.as_deref(), Some("用户说 BBC 听完了，找到任务"));
    assert!(second.messages.iter().any(|m| m.role == Role::Tool));
    drop(seen);

    // undo restores everything the run touched
    let conn = deps.db.lock();
    let res = undo_run(&conn, &run.id).unwrap();
    assert!(res.applied);
    assert_eq!(res.skipped_conflicts, 0);
    let t = get_task_by_id(&conn, &bbc.id).unwrap().unwrap();
    assert_eq!(t.status, "pending");
    assert_eq!(t.actual_minutes, None);
    assert_eq!(current_balance(&conn).unwrap(), 0.0);
    let cards: i64 = conn.query_row("SELECT COUNT(1) FROM review_items WHERE deleted_at IS NULL", [], |r| r.get(0)).unwrap();
    assert_eq!(cards, 0);
    assert!(undo_run(&conn, &run.id).is_err(), "double undo refused");
}

#[tokio::test]
async fn tool_errors_are_fed_back_and_the_loop_recovers() {
    let (deps, script) = setup();
    let papers = find_task(&deps, "论文");
    script.replies.lock().extend([
        reply("", None, vec![("complete_task", r#"{"task_id":"zzzzzzzz"}"#.into()), ("no_such_tool", "{}".into())]),
        reply("", None, vec![("complete_task", format!(r#"{{"task_id":"{}"}}"#, short(&papers.id)))]),
        reply("论文精读完成 ✅", None, vec![]),
    ]);
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None, message: "论文读完了".into(), max_steps: None }, &|_| {})
        .await
        .unwrap();
    assert_eq!(run.final_message, "论文精读完成 ✅");
    assert_eq!(run.actions.iter().filter(|a| !a.ok).count(), 2);
    assert_eq!(run.actions.iter().filter(|a| a.ok).count(), 1);
    // the model saw the error text for the bad id
    let seen = script.seen.lock();
    let tool_msgs: Vec<&ChatMessage> = seen[1].messages.iter().filter(|m| m.role == Role::Tool).collect();
    assert!(tool_msgs[0].content.contains("找不到"));
}

#[tokio::test]
async fn adds_multi_day_task_and_routine_and_remembers() {
    let (deps, script) = setup();
    script.replies.lock().extend([
        reply(
            "",
            None,
            vec![
                ("add_task", r#"{"title":"精读 LGM 论文 + 跑代码","due_date":"2026-12-16","section":"科研","est_minutes":600,"tier":"core"}"#.into()),
                ("upsert_routine", r#"{"title":"GRE 单词 20 个","section":"英语","est_minutes":20,"cadence":{"type":"daily"},"end_date":"2026-12-27","effort":2,"priority":2}"#.into()),
                ("remember", r#"{"kind":"preference","content":"读带代码的论文喜欢拆成 3 天","importance":3}"#.into()),
                ("apply_day_plan", "{}".into()),
            ],
        ),
        reply("安排好啦～", None, vec![]),
    ]);
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None, message: "这三天读 LGM 顺便跑代码；另外两周内每天背 20 个 GRE 单词".into(), max_steps: None }, &|_| {})
        .await
        .unwrap();
    assert!(run.actions.iter().all(|a| a.ok), "{:?}", run.actions);
    let conn = deps.db.lock();
    let tue = list_tasks_active_on(&conn, "2026-12-15").unwrap();
    assert!(tue.iter().any(|t| t.title.contains("LGM") && t.due_date.as_deref() == Some("2026-12-16")));
    let today = list_tasks_active_on(&conn, "2026-12-14").unwrap();
    assert!(today.iter().any(|t| t.title.contains("GRE")), "new routine scheduled today");
    let mems = crate::domain::memory::list_memories(&conn).unwrap();
    assert!(mems.iter().any(|m| m.content.contains("拆成 3 天")));
    // the papers block shrank because the LGM window covers part of today
    let papers = today.iter().find(|t| t.title.starts_with("论文精读")).unwrap();
    assert!(papers.est_minutes < 330, "papers est {}", papers.est_minutes);
}

#[test]
fn deepseek_body_encodes_thinking_tools_and_reasoning() {
    let p = OpenAiCompatProvider::new("https://api.deepseek.com", "sk-test").unwrap();
    assert_eq!(p.endpoint(), "https://api.deepseek.com/chat/completions");
    let mut asst = ChatMessage::assistant("");
    asst.reasoning = Some("想一想".into());
    asst.tool_calls = vec![ToolCall { id: "c1".into(), name: "get_day".into(), arguments: "{}".into() }];
    let body = p.build_body(&ChatRequest {
        model: "deepseek-v4-pro".into(),
        messages: vec![ChatMessage::system("s"), ChatMessage::user("u"), asst, ChatMessage::tool("c1", "{}")],
        tools: super::tools::specs(super::tools::ToolSet::All),
        thinking: true,
        effort: "high".into(),
        temperature: Some(0.3),
        json_mode: false,
        max_tokens: None,
    });
    assert_eq!(body["thinking"]["type"], "enabled");
    assert_eq!(body["reasoning_effort"], "high");
    assert!(body.get("temperature").is_none(), "temperature is ignored in thinking mode");
    assert_eq!(body["messages"][2]["reasoning_content"], "想一想");
    assert_eq!(body["messages"][2]["tool_calls"][0]["function"]["name"], "get_day");
    assert_eq!(body["messages"][3]["role"], "tool");
    assert!(body["tools"].as_array().unwrap().len() >= 20);

    let flash = OpenAiCompatProvider::new("https://api.deepseek.com", "k").unwrap();
    let b2 = flash.build_body(&ChatRequest {
        model: "deepseek-flash".into(),
        messages: vec![ChatMessage::user("hi")],
        tools: vec![],
        thinking: false,
        effort: "low".into(),
        temperature: Some(0.4),
        json_mode: true,
        max_tokens: None,
    });
    assert_eq!(b2["thinking"]["type"], "disabled");
    assert_eq!(b2["response_format"]["type"], "json_object");
    assert!(b2.get("tools").is_none());
}

#[test]
fn parses_openai_style_tool_call_response() {
    let raw = r#"{"choices":[{"message":{"role":"assistant","content":"","reasoning_content":"r","tool_calls":[{"id":"call_1","type":"function","function":{"name":"log_time","arguments":"{\"routine_id\":\"abcd1234\",\"minutes\":120}"}}]},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":12,"completion_tokens":3}}"#;
    let r = OpenAiCompatProvider::parse_response(raw).unwrap();
    assert_eq!(r.message.tool_calls[0].name, "log_time");
    assert!(r.message.tool_calls[0].arguments.contains("120"));
    assert_eq!(r.message.reasoning.as_deref(), Some("r"));
    assert_eq!(r.usage.prompt_tokens, 12);
}

#[test]
fn routing_table_defaults_and_overrides() {
    let mut cfg = AiConfig { api_key: "k".into(), ..Default::default() };
    assert_eq!(resolve_profile(&cfg, Purpose::Chat).profile.model, "deepseek-flash");
    assert_eq!(resolve_profile(&cfg, Purpose::Planning).profile.model, "deepseek-v4-pro");
    assert!(resolve_profile(&cfg, Purpose::Planning).profile.thinking);
    assert_eq!(resolve_profile(&cfg, Purpose::Chat).api_key, "k");
    cfg.routing.insert("chat".into(), "pro".into());
    assert_eq!(resolve_profile(&cfg, Purpose::Chat).profile.model, "deepseek-v4-pro");
}

#[test]
fn v2_ai_config_still_loads() {
    let old = r#"{"baseUrl":"https://api.deepseek.com","apiKey":"sk-x","model":"deepseek-chat"}"#;
    let cfg: AiConfig = serde_json::from_str(old).unwrap();
    assert_eq!(cfg.profiles.len(), 2);
    assert_eq!(resolve_profile(&cfg, Purpose::Chat).api_key, "sk-x");
}

#[tokio::test]
async fn weekly_planning_gets_its_own_readable_thread_without_chat_history() {
    let (deps, script) = setup();
    // an earlier chat exchange
    script.replies.lock().push_back(reply("好的～", None, vec![]));
    let chat = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None, message: "你好".into(), max_steps: None }, &|_| {}).await.unwrap();
    script.replies.lock().extend([
        reply("", Some("看预算"), vec![("get_week_budget", "{}".into())]),
        reply("本周重点：论文 + W1 算法题。", Some("总结"), vec![]),
    ]);
    let plan = run_agent(&deps, RunRequest { purpose: Purpose::Planning, thread_id: None, message: "新的一周".into(), max_steps: None }, &|_| {}).await.unwrap();
    assert_ne!(plan.thread_id, chat.thread_id);
    let conn = deps.db.lock();
    let t = store::get_thread(&conn, plan.thread_id.as_deref().unwrap()).unwrap().unwrap();
    assert!(t.title.starts_with("每周规划"));
    let seen = script.seen.lock();
    // planning request did not carry the chat history
    assert!(!seen[1].messages.iter().any(|m| m.content == "你好"));
    assert!(seen[1].thinking, "planning uses the deep profile with thinking");
}

#[tokio::test]
async fn retries_once_without_history_on_a_400() {
    struct Flaky(Mutex<u32>);
    #[async_trait]
    impl LlmProvider for Flaky {
        fn describe(&self) -> String {
            "flaky".into()
        }
        async fn chat(&self, req: ChatRequest) -> Result<ChatResponse, String> {
            let mut n = self.0.lock();
            *n += 1;
            if *n == 2 {
                return Err("模型接口返回 400 Bad Request: reasoning_content missing".into());
            }
            assert!(*n != 3 || req.messages.len() == 2, "retry uses fresh context");
            Ok(reply("ok", None, vec![]))
        }
    }
    struct F(Arc<Flaky>);
    impl ProviderFactory for F {
        fn make(&self, _rp: &ResolvedProfile) -> Result<Arc<dyn LlmProvider>, String> {
            Ok(self.0.clone())
        }
    }
    let (deps, _) = setup();
    let deps = AgentDeps { db: deps.db.clone(), factory: Arc::new(F(Arc::new(Flaky(Mutex::new(0))))) };
    let first = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None, message: "a".into(), max_steps: None }, &|_| {}).await.unwrap();
    let second = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: first.thread_id.clone(), message: "b".into(), max_steps: None }, &|_| {}).await.unwrap();
    assert_eq!(second.final_message, "ok");
}
