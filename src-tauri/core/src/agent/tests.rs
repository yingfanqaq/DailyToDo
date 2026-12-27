//! Agent loop tests with a scripted provider (no network).

use std::collections::VecDeque;
use std::sync::Arc;

use async_trait::async_trait;
use chrono::NaiveDate;
use parking_lot::Mutex;
use rusqlite::Connection;

use super::engine::{catch_up_reflection, reflect_day, run_agent, undo_run, AgentDeps, RunRequest};
use super::llm::{
    ChatMessage, ChatRequest, ChatResponse, LlmProvider, OnDelta, Role, StreamDelta, ToolCall, Usage,
};
use super::openai::{OpenAiCompatProvider, StreamedReply};
use super::router::{resolve_profile, ProviderFactory, Purpose, ResolvedProfile};
use super::store;
use super::tools::short;
use crate::db::{get_agent_state, init_schema, set_today_override};
use crate::domain::ledger::current_balance;
use crate::domain::planning::{get_goal_by_id, get_task_by_id, list_tasks_active_on, save_goal_spec};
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
        usage: Usage { prompt_tokens: 100, completion_tokens: 20, cached_tokens: 0 },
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
async fn chat_can_summon_resize_and_undo_the_pet() {
    use crate::db::{get_app_settings, set_kv, KV_APP_SETTINGS};
    let (deps, script) = setup();
    let mut initial = get_app_settings(&deps.db.lock()).unwrap();
    initial.desktop_pet = "off".into();
    initial.pet_scale = 0.8;
    initial.mascot_name = "自定义名字".into();
    set_kv(&deps.db.lock(), KV_APP_SETTINGS, &initial, "synced").unwrap();
    script.replies.lock().extend([
        reply("", None, vec![("get_app_settings", "{}".into())]),
        reply("", None, vec![("update_app_settings", r#"{"desktop_pet":"show","pet_scale":1.2,"theme_mode":"dark"}"#.into())]),
        reply("已打开桌宠。", None, vec![]),
    ]);
    let run = run_agent(&deps, RunRequest {
        purpose: Purpose::Chat, thread_id: None, message: "唤出桌宠，调到120%，开深色模式".into(), max_steps: None
    }, &|_| {}).await.unwrap();
    let conn = deps.db.lock();
    assert!(run.undoable);
    assert_eq!(run.actions.len(), 1);
    assert!(run.actions[0].ok);
    let current = get_app_settings(&conn).unwrap();
    assert_eq!(current.desktop_pet, "both");
    assert_eq!(current.pet_scale, 1.2);
    assert_eq!(current.theme_mode, "dark");
    assert_eq!(current.mascot_name, initial.mascot_name);
    assert_eq!(undo_run(&conn, &run.id).unwrap().skipped_conflicts, 0);
    assert_eq!(get_app_settings(&conn).unwrap().desktop_pet, "off");
    assert_eq!(get_app_settings(&conn).unwrap().pet_scale, 0.8);
}

#[test]
fn settings_tools_reject_unrelated_or_invalid_changes_atomically() {
    use super::tools::{execute, is_allowed, ToolSet};
    let (deps, _) = setup();
    let conn = deps.db.lock();
    let read = || execute(&conn, "get_app_settings", "{}").unwrap().data;
    let before = read();
    assert!(before["desktop_pet"].is_string());
    assert!(before.get("api_key").is_none() && before.get("music_query").is_none());
    for mode in [ToolSet::Planning, ToolSet::Writer, ToolSet::ReadOnly, ToolSet::Reflection, ToolSet::None] {
        assert!(!is_allowed(mode, "update_app_settings"));
        assert!(!is_allowed(mode, "get_app_settings"));
    }
    for args in [
        r#"{"desktop_pet":"off","api_key":"no"}"#, r#"{"pet_scale":9}"#,
        r#"{"sound_volume":-1}"#, r#"{"theme_mode":"purple"}"#, r#"{"pet_chatter":null}"#,
        r#"{"desktop_pet":"yes"}"#, r#"{"launch_on_login":true}"#, "{}",
    ] {
        assert!(execute(&conn, "update_app_settings", args).is_err(), "{args}");
        assert_eq!(read(), before);
    }
}

#[test]
fn weekly_preview_cannot_smuggle_a_setting_into_a_confirmation() {
    let (deps, _) = setup();
    let call = ToolCall { id: "call".into(), name: "update_app_settings".into(), arguments: r#"{"desktop_pet":"off"}"#.into() };
    let conn = deps.db.lock();
    assert!(super::confirmation::intercept(&conn, Purpose::Planning, "安排本周", &[call]).is_err());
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
        reply("安排好了。", None, vec![]),
    ]);
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None, message: "这三天读 LGM 顺便跑代码；另外两周内每天背 20 个 GRE 单词".into(), max_steps: None }, &|_| {})
        .await
        .unwrap();
    assert_eq!(run.status, "done");
    assert!(run.undoable);
    assert!(run.actions.iter().all(|a| a.ok), "{:?}", run.actions);
    {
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
        // one-click undo cleanly reverts all 4 writes
        assert_eq!(undo_run(&conn, &run.id).unwrap().skipped_conflicts, 0);
        assert!(!list_tasks_active_on(&conn, "2026-12-14").unwrap().iter().any(|t| t.title.contains("GRE")));
        assert!(!crate::domain::memory::list_memories(&conn).unwrap().iter().any(|m| m.content.contains("拆成 3 天")));
    }
}

#[tokio::test]
async fn a_different_podcast_waits_instead_of_inventing_a_completion() {
    let (deps, script) = setup();
    let bbc = find_task(&deps, "BBC");
    script.replies.lock().push_back(reply(
        "",
        None,
        vec![(
            "ask_checkin",
            serde_json::json!({"title":"The Daily","task_ids":[short(&bbc.id)],"replace":true}).to_string(),
        )],
    ));
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "我听了 The Daily 播客，25分钟。".into(), max_steps: None }, &|_| {}).await.unwrap();
    assert_eq!(run.status, "pending");
    assert!(run.final_message.contains("The Daily") && run.final_message.contains("BBC"));
    let db = deps.db.lock();
    assert_eq!(get_task_by_id(&db, &bbc.id).unwrap().unwrap().status, "pending");
    assert!(crate::domain::timelog::list_logs(&db, "2026-12-14", "2026-12-14", None).unwrap().is_empty());
}

#[tokio::test]
async fn confirmation_is_atomic_one_shot_and_undoable() {
    let (deps, script) = setup();
    let task = find_task(&deps, "BBC");
    script.replies.lock().push_back(reply(
        "",
        None,
        vec![(
            "ask_checkin",
            serde_json::json!({"title":"B 播客","task_ids":[short(&task.id)],"replace":true}).to_string(),
        )],
    ));
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "我听了B博客".into(), max_steps: None }, &|_| {}).await.unwrap();
    let db = deps.db.lock();
    let card = super::confirmation::list(&db).unwrap().remove(0);
    assert_eq!(card.run_id, run.id);
    assert!(card.minutes.is_none());
    assert!(super::confirmation::decide(&db, &run.id, Some(0), None).is_err());
    let applied = super::confirmation::decide(&db, &run.id, Some(0), Some(25)).unwrap();
    assert!(applied.undoable);
    let after = get_task_by_id(&db, &task.id).unwrap().unwrap();
    assert_eq!(after.title, "B 播客");
    assert_eq!(after.actual_minutes, Some(25));
    assert_eq!(after.status, "done");
    assert!(after.steps.is_empty());
    assert!(super::confirmation::decide(&db, &run.id, Some(0), Some(25)).is_err());
    assert!(super::confirmation::list(&db).unwrap().is_empty());
    assert_eq!(undo_run(&db, &run.id).unwrap().skipped_conflicts, 0);
    let restored = get_task_by_id(&db, &task.id).unwrap().unwrap();
    assert_eq!((restored.title, restored.status), (task.title, task.status));
    assert_eq!(restored.steps.len(), task.steps.len());
    assert_eq!(current_balance(&db).unwrap(), 0.0);
}

#[tokio::test]
async fn weekly_changes_are_previewed_and_cancellable() {
    let (deps, script) = setup();
    let day = "2026-12-14";
    let run_plan = || async {
        script.replies.lock().push_back(reply("", None, vec![
            ("apply_day_plan", r#"{"date":"2026-12-14","capacity_minutes":180}"#.into()),
        ]));
        run_agent(&deps, RunRequest { purpose: Purpose::Planning, thread_id: None,
            message: "帮我调整本周".into(), max_steps: None }, &|_| {}).await.unwrap()
    };
    let capacity = || crate::domain::planning::get_day_plan_optional(&deps.db.lock(), day).unwrap().unwrap().capacity_minutes;
    let before = capacity();
    let run = run_plan().await;
    assert_eq!(run.status, "pending");
    assert_eq!(capacity(), before);
    let card = super::confirmation::list(&deps.db.lock()).unwrap().remove(0);
    assert!(!card.ask_minutes);
    assert!(card.choices[0].detail.contains("180"));
    super::confirmation::decide(&deps.db.lock(), &run.id, None, None).unwrap();
    assert_eq!(capacity(), before);
    let run = run_plan().await;
    super::confirmation::decide(&deps.db.lock(), &run.id, Some(0), None).unwrap();
    assert_eq!(capacity(), Some(180));
    assert_eq!(undo_run(&deps.db.lock(), &run.id).unwrap().skipped_conflicts, 0);
    assert_eq!(capacity(), before);
}

#[tokio::test]
async fn model_can_nominate_candidates_but_cannot_confirm_a_stale_choice() {
    let (deps, script) = setup();
    let task = find_task(&deps, "BBC");
    script.replies.lock().push_back(reply("", None, vec![("ask_checkin",
        serde_json::json!({"title":"Science Friday","task_ids":[short(&task.id)],"replace":true}).to_string())]));
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "换成 Science Friday 了，花了 18 分钟".into(), max_steps: None }, &|_| {}).await.unwrap();
    assert_eq!(run.status, "pending");
    let db = deps.db.lock();
    let card = super::confirmation::list(&db).unwrap().remove(0);
    assert_eq!(card.minutes, Some(18));
    crate::domain::planning::toggle_task_step(&db, &task.id, &task.steps[0].id, true).unwrap();
    assert!(super::confirmation::decide(&db, &run.id, Some(0), None).is_err());
    assert!(super::confirmation::list(&db).unwrap()[0].stale);
    super::confirmation::decide(&db, &run.id, None, None).unwrap();
    assert_eq!(get_task_by_id(&db, &task.id).unwrap().unwrap().status, "pending");
}

#[tokio::test]
async fn podcast_extra_stays_separate_and_japanese_has_multiple_candidates() {
    let (deps, script) = setup();
    let bbc = find_task(&deps, "BBC");
    let n1 = find_task(&deps, "N1");
    let shin = find_task(&deps, "新标日");
    script.replies.lock().extend([
        reply("", None, vec![(
            "ask_checkin",
            serde_json::json!({"title":"B 播客","task_ids":[short(&bbc.id)],"replace":true}).to_string(),
        )]),
        reply("", None, vec![(
            "ask_checkin",
            serde_json::json!({"title":"日语学习","task_ids":[short(&n1.id), short(&shin.id)],"replace":false}).to_string(),
        )]),
    ]);
    for message in ["我听了 B 播客，25 分钟", "今天日语学了一小时"] {
        let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
            message: message.into(), max_steps: None }, &|_| {}).await.unwrap();
        let db = deps.db.lock();
        let card = super::confirmation::list(&db).unwrap().remove(0);
        assert_eq!(run.id, card.run_id);
        if message.contains("播客") {
            assert_eq!(card.minutes, Some(25));
            let extra = card.choices.iter().position(|c| c.label.contains("计划外")).unwrap();
            super::confirmation::decide(&db, &run.id, Some(extra), None).unwrap();
            let tasks = list_tasks_active_on(&db, "2026-12-14").unwrap();
            assert!(tasks.iter().any(|t| t.id == bbc.id && t.status == "pending"));
            assert!(tasks.iter().any(|t| t.title == "B 播客" && t.actual_minutes == Some(25) && t.goal_id.is_none()));
        } else {
            assert_eq!(card.minutes, Some(60));
            assert!(card.choices.iter().any(|c| c.label.contains("N1")));
            assert!(card.choices.iter().any(|c| c.label.contains("新标日")));
            assert!(card.choices.iter().any(|c| c.label.contains("只记时间")));
            super::confirmation::decide(&db, &run.id, None, None).unwrap();
        }
    }
}

#[tokio::test]
async fn multi_task_single_turn_executes_across_steps_and_undoes_atomically() {
    let (deps, script) = setup();
    let bbc = find_task(&deps, "BBC");
    script.replies.lock().extend([
        reply("", None, vec![("complete_task", format!(r#"{{"task_id":"{}","actual_minutes":30}}"#, bbc.id))]),
        reply("", None, vec![
            ("add_task", r#"{"title":"读 NeRF 论文","section":"科研","done":true,"actual_minutes":90}"#.into()),
            ("remember", r#"{"kind":"alias","content":"小绿 = BBC 六分钟英语"}"#.into()),
        ]),
        reply("BBC 和 NeRF 都记好了，也记下小绿这个简称了。", None, vec![]),
    ]);
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "BBC 听完了 30 分钟，另外今天读了 NeRF 论文 90 分钟，以后我叫 BBC 小绿".into(), max_steps: None }, &|_| {}).await.unwrap();
    let db = deps.db.lock();
    assert_eq!(run.status, "done");
    assert!(run.undoable);
    assert_eq!(run.actions.len(), 3);
    assert!(run.actions.iter().all(|a| a.ok));
    assert_eq!(get_task_by_id(&db, &bbc.id).unwrap().unwrap().status, "done");
    assert!(list_tasks_active_on(&db, "2026-12-14").unwrap().iter().any(|t| t.title == "读 NeRF 论文" && t.status == "done"));
    assert!(crate::domain::memory::list_memories(&db).unwrap().iter().any(|m| m.kind == "alias" && m.content.contains("小绿")));

    assert_eq!(undo_run(&db, &run.id).unwrap().skipped_conflicts, 0);
    assert_eq!(get_task_by_id(&db, &bbc.id).unwrap().unwrap().status, "pending");
    assert!(!list_tasks_active_on(&db, "2026-12-14").unwrap().iter().any(|t| t.title == "读 NeRF 论文"));
    assert!(!crate::domain::memory::list_memories(&db).unwrap().iter().any(|m| m.content.contains("小绿")));
}

#[tokio::test]
async fn vague_study_report_requires_a_video_count() {
    let (deps, script) = setup();
    let n1 = find_task(&deps, "N1");
    let task = find_task(&deps, "新标日");
    script.replies.lock().push_back(reply(
        "",
        None,
        vec![(
            "ask_checkin",
            serde_json::json!({"title":"日语学习","task_ids":[short(&n1.id), short(&task.id)],"replace":false}).to_string(),
        )],
    ));
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "日语学了30分钟".into(), max_steps: None }, &|_| {}).await.unwrap();
    let db = deps.db.lock();
    let card = super::confirmation::list(&db).unwrap().remove(0);
    let first = card.choices.iter().position(|c| c.label.contains("新标日") && c.label.contains("1 个视频"))
        .expect("choose a single video");
    super::confirmation::decide(&db, &run.id, Some(first), None).unwrap();
    let done = get_task_by_id(&db, &task.id).unwrap().unwrap();
    assert_eq!(done.actual_minutes, Some(30));
    assert_eq!(done.meta["completedParts"], 1);
}

#[tokio::test]
async fn stale_yesterday_card_cannot_start_a_new_routine() {
    let (deps, script) = setup();
    let bbc = find_task(&deps, "BBC");
    script.replies.lock().push_back(reply(
        "",
        None,
        vec![(
            "ask_checkin",
            serde_json::json!({"title":"B 播客","task_ids":[short(&bbc.id)],"replace":true}).to_string(),
        )],
    ));
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "今天听了B博客，25分钟".into(), max_steps: None }, &|_| {}).await.unwrap();
    let db = deps.db.lock();
    let card = super::confirmation::list(&db).unwrap().remove(0);
    let routine = card.choices.iter().position(|c| c.label.contains("每日常规")).unwrap();
    set_today_override(Some(NaiveDate::from_ymd_opt(2026, 12, 15).unwrap()));
    assert!(super::confirmation::list(&db).unwrap()[0].stale);
    assert!(super::confirmation::decide(&db, &run.id, Some(routine), None).is_err());
    set_today_override(Some(NaiveDate::from_ymd_opt(2026, 12, 14).unwrap()));
    super::confirmation::decide(&db, &run.id, Some(routine), None).unwrap();
    assert!(!list_tasks_active_on(&db, "2026-12-14").unwrap().iter().any(|t| t.title == "B 播客"));
    plan_day(&db, "2026-12-15", &PlanOptions::default()).unwrap();
    assert!(list_tasks_active_on(&db, "2026-12-15").unwrap().iter().any(|t| t.title == "B 播客" && t.est_minutes == 25));
}

#[tokio::test]
async fn a_custom_podcast_title_is_an_explicit_choice_and_survives_undo() {
    let (deps, script) = setup();
    let task = find_task(&deps, "BBC");
    deps.db.lock().execute("UPDATE tasks SET title='A博客', user_touched=1 WHERE id=?1", [&task.id]).unwrap();
    script.replies.lock().push_back(reply(
        "",
        None,
        vec![(
            "ask_checkin",
            serde_json::json!({"title":"B 播客","task_ids":[short(&task.id)],"replace":true}).to_string(),
        )],
    ));
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "我听了B博客".into(), max_steps: None }, &|_| {}).await.unwrap();
    let db = deps.db.lock();
    let card = super::confirmation::list(&db).unwrap().remove(0);
    assert!(card.question.contains("A博客") && card.question.contains("B 播客"));
    assert_eq!(card.choices[0].label, "替换并完成");
    assert_eq!(get_task_by_id(&db, &task.id).unwrap().unwrap().title, "A博客");
    super::confirmation::decide(&db, &run.id, Some(0), Some(18)).unwrap();
    assert_eq!(get_task_by_id(&db, &task.id).unwrap().unwrap().title, "B 播客");
    undo_run(&db, &run.id).unwrap();
    assert_eq!(get_task_by_id(&db, &task.id).unwrap().unwrap().title, "A博客");
}

#[tokio::test]
async fn hybrid_turn_executes_clear_task_and_asks_for_ambiguous_task_preserving_undo() {
    let (deps, script) = setup();
    let bbc = find_task(&deps, "BBC");
    let bsj = find_task(&deps, "byte size");
    script.replies.lock().push_back(reply(
        "",
        None,
        vec![
            ("complete_task", format!(r#"{{"task_id":"{}","actual_minutes":40}}"#, short(&bbc.id))),
            ("ask_checkin", serde_json::json!({"title":"The Daily","task_ids":[short(&bsj.id)],"replace":true}).to_string()),
        ],
    ));
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "BBC 听完了 40 分钟，还听了 The Daily 播客 20 分钟".into(), max_steps: None }, &|_| {}).await.unwrap();
    assert_eq!(run.status, "pending");
    {
        let db = deps.db.lock();
        assert_eq!(get_task_by_id(&db, &bbc.id).unwrap().unwrap().status, "done");
        assert_eq!(get_task_by_id(&db, &bsj.id).unwrap().unwrap().status, "pending");
        let decided = super::confirmation::decide(&db, &run.id, Some(0), Some(20)).unwrap();
        assert_eq!(decided.status, "done");
        assert_eq!(decided.actions.len(), 2);
        assert!(decided.undoable);
        assert_eq!(get_task_by_id(&db, &bsj.id).unwrap().unwrap().title, "The Daily");
        // Single undo reverts BOTH the immediate completion AND the confirmed replacement
        assert_eq!(undo_run(&db, &run.id).unwrap().skipped_conflicts, 0);
        assert_eq!(get_task_by_id(&db, &bbc.id).unwrap().unwrap().status, "pending");
        let bsj_after = get_task_by_id(&db, &bsj.id).unwrap().unwrap();
        assert_eq!(bsj_after.status, "pending");
        assert_eq!(bsj_after.title, bsj.title);
    }
}

#[tokio::test]
async fn vocabulary_name_is_not_a_negation_but_a_real_negation_still_blocks_completion() {
    for (message, direct) in [
        ("不背单词背完了，15 分钟", true),
        ("不背单词没完成，15 分钟", false),
        ("不要给不背单词打卡，15 分钟", false),
    ] {
        let (deps, script) = setup();
        let task = find_task(&deps, "不背单词");
        script.replies.lock().extend([
            reply("", None, vec![("complete_task", format!(r#"{{"task_id":"{}","actual_minutes":15}}"#, task.id))]),
            reply("打卡成功", None, vec![]),
        ]);
        let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
            message: message.into(), max_steps: None }, &|_| {}).await.unwrap();
        let saved = get_task_by_id(&deps.db.lock(), &task.id).unwrap().unwrap();
        assert_eq!(run.status, if direct { "done" } else { "pending" }, "{message}");
        assert_eq!(saved.actual_minutes, direct.then_some(15));
    }
}

#[tokio::test]
async fn confirmed_checkin_preserves_the_note_and_explicit_review_choice() {
    for review in [true, false] {
        let (deps, script) = setup();
        let task = find_task(&deps, "BBC");
        let message = "BBC 没听完，用了 45 分钟，学到 not bad";
        let args = serde_json::json!({"task_id":task.id,"actual_minutes":45,"note":"not bad","make_review":review});
        script.replies.lock().push_back(reply("", None, vec![("complete_task", args.to_string())]));
        let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
            message: message.into(), max_steps: None }, &|_| {}).await.unwrap();
        let db = deps.db.lock();
        let card = super::confirmation::list(&db).unwrap().remove(0);
        assert!(!card.question.contains(message));
        assert!(card.question.contains(&task.title));
        assert!(card.choices[0].detail.contains("not bad"));
        assert!(card.choices[0].detail.contains(if review { "加入复习" } else { "不加入复习" }));
        assert_eq!(get_task_by_id(&db, &task.id).unwrap().unwrap().note, task.note);
        super::confirmation::decide(&db, &run.id, Some(0), Some(42)).unwrap();
        let done = get_task_by_id(&db, &task.id).unwrap().unwrap();
        assert_eq!(done.note.as_deref(), Some("not bad"));
        assert_eq!(done.actual_minutes, Some(42));
        let reviews = crate::domain::reviews::list_all(&db, false).unwrap();
        assert_eq!(reviews.iter().any(|r| r.source_task_id.as_ref() == Some(&task.id)), review);
        undo_run(&db, &run.id).unwrap();
        assert_eq!(get_task_by_id(&db, &task.id).unwrap().unwrap().note, task.note);
    }
}

#[tokio::test]
async fn a_shortened_video_session_needs_no_count_prompt() {
    let (deps, script) = setup();
    let id = find_task(&deps, "新标日").goal_id.unwrap();
    {
        let db = deps.db.lock();
        let mut spec = get_goal_by_id(&db, &id).unwrap().unwrap().spec;
        spec.session_max_minutes = Some(30);
        save_goal_spec(&db, &id, &spec).unwrap();
        plan_day(&db, "2026-12-14", &PlanOptions::default()).unwrap();
    }
    let task = find_task(&deps, "新标日");
    let n1 = find_task(&deps, "N1");
    assert_eq!(task.meta["partKeys"].as_array().unwrap().len(), 1);
    script.replies.lock().push_back(reply(
        "",
        None,
        vec![(
            "ask_checkin",
            serde_json::json!({"title":"日语学习","task_ids":[short(&n1.id), short(&task.id)],"replace":false}).to_string(),
        )],
    ));
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "日语学了30分钟".into(), max_steps: None }, &|_| {}).await.unwrap();
    {
        let db = deps.db.lock();
        let card = super::confirmation::list(&db).unwrap().remove(0);
        assert!(card.choices.iter().any(|c| c.label == format!("完成「{}」", task.title)));
        super::confirmation::decide(&db, &run.id, None, None).unwrap();
    }
    script.replies.lock().extend([
        reply("", None, vec![("complete_task", format!(r#"{{"task_id":"{}","actual_minutes":30}}"#, task.id))]),
        reply("完成", None, vec![]),
    ]);
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "新标日中级看完了，30分钟".into(), max_steps: None }, &|_| {}).await.unwrap();
    assert_eq!(run.status, "done");
    assert_eq!(get_task_by_id(&deps.db.lock(), &task.id).unwrap().unwrap().meta["completedParts"], 1);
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
            assert!(*n != 3 || req.messages.len() == 3, "retry keeps system + turn context + message only");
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

#[tokio::test]
async fn parallel_subagents_researcher_and_writer_work_and_undo_atomically() {
    struct RoleScripted {
        parent: Mutex<VecDeque<ChatResponse>>,
        researcher: Mutex<VecDeque<ChatResponse>>,
        writer: Mutex<VecDeque<ChatResponse>>,
        seen: Mutex<Vec<ChatRequest>>,
    }
    #[async_trait]
    impl LlmProvider for RoleScripted {
        fn describe(&self) -> String {
            "role-scripted".into()
        }
        async fn chat(&self, req: ChatRequest) -> Result<ChatResponse, String> {
            let sys = req.messages.first().map(|m| m.content.as_str()).unwrap_or("");
            let is_researcher = sys.contains("子代理（researcher）");
            let is_writer = sys.contains("子代理（writer）");
            self.seen.lock().push(req);
            if is_researcher {
                self.researcher.lock().pop_front().ok_or_else(|| "researcher exhausted".into())
            } else if is_writer {
                self.writer.lock().pop_front().ok_or_else(|| "writer exhausted".into())
            } else {
                self.parent.lock().pop_front().ok_or_else(|| "parent exhausted".into())
            }
        }
    }
    struct RoleFactory(Arc<RoleScripted>);
    impl ProviderFactory for RoleFactory {
        fn make(&self, _rp: &ResolvedProfile) -> Result<Arc<dyn LlmProvider>, String> {
            Ok(self.0.clone())
        }
    }

    let (base_deps, _) = setup();
    let shin_goal_id = find_task(&base_deps, "新标日").goal_id.unwrap();
    let provider = Arc::new(RoleScripted {
        parent: Mutex::new(VecDeque::from([
            reply("", None, vec![
                ("run_subagent", r#"{"role":"researcher","goal":"核查新标日中级当前课程进度"}"#.into()),
                ("run_subagent", r#"{"role":"writer","goal":"把鱼猫简称写入记忆，并记一条速记"}"#.into()),
            ]),
            reply("查完也记好了。", None, vec![]),
        ])),
        researcher: Mutex::new(VecDeque::from([
            reply("", None, vec![("get_routine_detail", format!(r#"{{"routine_id":"{}"}}"#, short(&shin_goal_id)))]),
            reply("新标日中级目前在 counter 模式，下一课是第 1 课。", None, vec![]),
        ])),
        writer: Mutex::new(VecDeque::from([
            reply("", None, vec![
                ("remember", r#"{"kind":"alias","content":"鱼猫 = 偏头鱼猫 N1 单词课","importance":4}"#.into()),
                ("create_quick_note", r#"{"content_md":"本周重点：稳住新标日和论文节奏","section":"日语"}"#.into()),
            ]),
            reply("已写入别名记忆和速记。", None, vec![]),
        ])),
        seen: Mutex::new(vec![]),
    });
    let deps = AgentDeps { db: base_deps.db.clone(), factory: Arc::new(RoleFactory(provider.clone())) };
    let run = run_agent(
        &deps,
        RunRequest { purpose: Purpose::Chat, thread_id: None, message: "帮我查一下新标日进度，同时记下鱼猫是偏头鱼猫并存一条速记".into(), max_steps: None },
        &|_| {},
    )
    .await
    .unwrap();

    assert_eq!(run.status, "done");
    assert!(run.undoable);
    assert_eq!(run.final_message, "查完也记好了。");

    // Verify tool isolation: neither researcher nor writer gets run_subagent, and researcher has no write tools
    let seen = provider.seen.lock();
    let res_req = seen.iter().find(|r| r.messages[0].content.contains("子代理（researcher）")).unwrap();
    let res_names: Vec<&str> = res_req.tools.iter().map(|t| t.name.as_str()).collect();
    assert!(res_names.contains(&"get_routine_detail"));
    assert!(!res_names.contains(&"run_subagent"));
    assert!(!res_names.contains(&"create_quick_note"));
    assert!(!res_names.contains(&"complete_task"));

    let wri_req = seen.iter().find(|r| r.messages[0].content.contains("子代理（writer）")).unwrap();
    let wri_names: Vec<&str> = wri_req.tools.iter().map(|t| t.name.as_str()).collect();
    assert!(wri_names.contains(&"create_quick_note"));
    assert!(wri_names.contains(&"remember"));
    assert!(!wri_names.contains(&"run_subagent"));
    assert!(!wri_names.contains(&"delete_task"));
    drop(seen);

    // Writer's changes persisted and are reverted by parent's single undo
    let db = deps.db.lock();
    assert!(crate::domain::memory::list_memories(&db).unwrap().iter().any(|m| m.kind == "alias" && m.content.contains("鱼猫")));
    assert!(crate::domain::notes::list_quick_notes(&db, None, None, 20).unwrap().iter().any(|n| n.content_md.contains("稳住新标日")));

    assert_eq!(undo_run(&db, &run.id).unwrap().skipped_conflicts, 0);
    assert!(!crate::domain::memory::list_memories(&db).unwrap().iter().any(|m| m.content.contains("鱼猫")));
    assert!(crate::domain::notes::list_quick_notes(&db, None, None, 20).unwrap().is_empty());
}

#[tokio::test]
async fn agent_state_persona_and_working_notes_injected_updated_and_undone() {
    let (deps, script) = setup();
    script.replies.lock().extend([
        reply("", None, vec![("update_agent_state", r#"{"working_notes":"周三晚上聚餐，周三排轻一点"}"#.into())]),
        reply("记在近期备忘里了。", None, vec![]),
        reply("好的，我记得周三有聚餐。", None, vec![]),
    ]);
    let r1 = run_agent(
        &deps,
        RunRequest { purpose: Purpose::Chat, thread_id: None, message: "周三晚上我要聚餐".into(), max_steps: None },
        &|_| {},
    )
    .await
    .unwrap();
    assert_eq!(r1.status, "done");
    assert!(r1.undoable);
    {
        let db = deps.db.lock();
        let st = get_agent_state(&db).unwrap();
        assert_eq!(st.working_notes, "周三晚上聚餐，周三排轻一点");
        assert!(!st.persona.is_empty());
    }
    let _r2 = run_agent(
        &deps,
        RunRequest { purpose: Purpose::Chat, thread_id: None, message: "这周有什么要注意的？".into(), max_steps: None },
        &|_| {},
    )
    .await
    .unwrap();
    let seen = script.seen.lock();
    assert!(seen[0].messages[0].content.contains("性格与风格："));
    // Working notes are per-turn context (sent just before the user message), not part of the cached prefix.
    let last = seen.last().unwrap();
    assert!(!last.messages[0].content.contains("周三晚上聚餐"));
    assert!(last.messages.iter().any(|m| m.role == Role::System && m.content.contains("周三晚上聚餐，周三排轻一点")));
    drop(seen);

    let db = deps.db.lock();
    assert_eq!(undo_run(&db, &r1.id).unwrap().skipped_conflicts, 0);
    assert!(get_agent_state(&db).unwrap().working_notes.is_empty());
}

#[tokio::test]
async fn autonomous_memory_evolution_and_chinese_bigram_retrieval() {
    let (deps, script) = setup();
    script.replies.lock().extend([
        reply("", None, vec![
            ("remember", r#"{"kind":"skill","content":"处理新标日进度错乱时先看详情再重置","importance":4}"#.into()),
            ("remember", r#"{"kind":"protocol","content":"晚间优先做复习卡再开新内容","importance":3}"#.into()),
        ]),
        reply("已记录。", None, vec![]),
    ]);
    let _ = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None, message: "记住这个经验".into(), max_steps: None }, &|_| {})
        .await
        .unwrap();
    let skill_id = {
        let db = deps.db.lock();
        let all = crate::domain::memory::list_memories(&db).unwrap();
        assert!(all.iter().any(|m| m.kind == "protocol" && m.content.contains("晚间优先")));
        all.into_iter().find(|m| m.kind == "skill").unwrap().id
    };

    // Evolve existing memory in-place by memory_id
    script.replies.lock().extend([
        reply("", None, vec![(
            "remember",
            format!(r#"{{"memory_id":"{}","kind":"skill","content":"新标日进度错乱时，先查 get_routine_detail 再用 set_curriculum_position(reset_done_keys=true)","importance":5}}"#, short(&skill_id)),
        )]),
        reply("已更新原条目。", None, vec![]),
    ]);
    let _ = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None, message: "补充一下刚才那条方法".into(), max_steps: None }, &|_| {})
        .await
        .unwrap();

    let db = deps.db.lock();
    let skills: Vec<_> = crate::domain::memory::list_memories(&db).unwrap().into_iter().filter(|m| m.kind == "skill").collect();
    assert_eq!(skills.len(), 1);
    assert!(skills[0].content.contains("reset_done_keys"));

    // Chinese bigram overlap retrieves the skill even with different phrasing
    let picked = crate::domain::memory::context_memories(&db, "新标日进度坏了怎么修", 1000).unwrap();
    assert!(picked.iter().any(|m| m.id == skill_id));
}

#[tokio::test]
async fn self_correction_tools_inspect_and_clean_dirty_data() {
    let (deps, script) = setup();
    let shin_task = find_task(&deps, "新标日");
    let shin_goal_id = shin_task.goal_id.clone().unwrap();
    let stray_log_id: String;
    let stray_task_id: String;
    {
        let db = deps.db.lock();
        // Inject dirty doneKeys on counter curriculum
        let mut spec = get_goal_by_id(&db, &shin_goal_id).unwrap().unwrap().spec;
        if let Some(c) = spec.curriculum.as_mut() {
            c.done_keys = vec!["n1p1".into(), "n1p2".into()];
            c.counter_next = 1;
            c.counter_part_next = 3;
        }
        save_goal_spec(&db, &shin_goal_id, &spec).unwrap();
        let log = crate::domain::timelog::insert_log(&db, "2026-12-14", Some(&shin_goal_id), Some(&shin_task.section_id), None, 60, Some("重复误记"), "manual").unwrap();
        stray_log_id = log.id;
        let stray = crate::domain::planning::upsert_task(&db, crate::models::TaskInput {
            id: None,
            plan_date: "2026-12-14".into(),
            goal_id: None,
            section_id: shin_task.section_id.clone(),
            tier: "bonus".into(),
            title: "误建测试任务".into(),
            est_minutes: 15,
            points: 5.0,
            steps: vec![],
            note: None,
            sort_order: None,
            due_date: None,
            slot: None,
            source: Some("manual".into()),
            meta: None,
        }).unwrap();
        stray_task_id = stray.id;
        crate::domain::notes::create_quick_note(&db, "测试速记内容", vec![], None).unwrap();
        crate::domain::notes::save_daily_journal(&db, "2026-12-14", "今天状态不错", false).unwrap();
    }

    script.replies.lock().extend([
        reply("", None, vec![
            ("get_routine_detail", format!(r#"{{"routine_id":"{}"}}"#, short(&shin_goal_id))),
            ("list_time_logs", r#"{"start":"2026-12-14","end":"2026-12-14"}"#.into()),
            ("get_recent_notes_and_journals", r#"{"days":3}"#.into()),
            ("list_habits", "{}".into()),
            ("get_history", r#"{"days":3}"#.into()),
        ]),
        reply("", None, vec![
            ("set_curriculum_position", format!(r#"{{"routine_id":"{}","counter_next":1,"part_next":1,"reset_done_keys":true}}"#, short(&shin_goal_id))),
            ("delete_time_log", format!(r#"{{"log_id":"{}"}}"#, short(&stray_log_id))),
            ("delete_task", format!(r#"{{"task_id":"{}"}}"#, short(&stray_task_id))),
        ]),
        reply("已清理完脏数据和重复记录。", None, vec![]),
    ]);
    let run = run_agent(
        &deps,
        RunRequest { purpose: Purpose::Chat, thread_id: None, message: "帮我检查并清理新标日的脏数据、重复时间记录和误建任务".into(), max_steps: None },
        &|_| {},
    )
    .await
    .unwrap();
    assert_eq!(run.status, "done");
    assert!(run.undoable);
    assert!(run.actions.iter().all(|a| a.ok), "{:?}", run.actions);

    // Verify tool outputs fed back to model included doneKeys, logs, notes/journals, and today in history
    let seen = script.seen.lock();
    let tool_texts: String = seen[1].messages.iter().filter(|m| m.role == Role::Tool).map(|m| m.content.as_str()).collect::<Vec<_>>().join("\n");
    assert!(tool_texts.contains("n1p1"));
    assert!(tool_texts.contains("重复误记"));
    assert!(tool_texts.contains("测试速记内容"));
    assert!(tool_texts.contains("今天状态不错"));
    assert!(tool_texts.contains("2026-12-14"));
    drop(seen);

    let db = deps.db.lock();
    let spec_after = get_goal_by_id(&db, &shin_goal_id).unwrap().unwrap().spec;
    let cur = spec_after.curriculum.unwrap();
    assert!(cur.done_keys.is_empty());
    assert_eq!((cur.counter_next, cur.counter_part_next), (1, 1));
    assert!(crate::domain::timelog::list_logs(&db, "2026-12-14", "2026-12-14", None).unwrap().is_empty());
    assert!(get_task_by_id(&db, &stray_task_id).unwrap().is_none());

    // Undo restores dirty state cleanly
    assert_eq!(undo_run(&db, &run.id).unwrap().skipped_conflicts, 0);
    let restored_cur = get_goal_by_id(&db, &shin_goal_id).unwrap().unwrap().spec.curriculum.unwrap();
    assert_eq!(restored_cur.done_keys, vec!["n1p1", "n1p2"]);
    assert_eq!(crate::domain::timelog::list_logs(&db, "2026-12-14", "2026-12-14", None).unwrap().len(), 1);
    assert!(get_task_by_id(&db, &stray_task_id).unwrap().is_some());
}

#[tokio::test]
async fn reflect_day_receives_today_chats_journal_and_updates_state() {
    let (deps, script) = setup();
    {
        let db = deps.db.lock();
        let t = store::create_thread(&db, "今天对话").unwrap();
        // After midnight but before the 04:00 day start (2026-12-15 01:30 CST = 2026-12-14 17:30 UTC)
        // still belongs to the 14th; so does an afternoon message.
        let m1 = store::append_message(&db, &t.id, None, &ChatMessage::user("凌晨一点半睡前聊一句"), None).unwrap();
        db.execute("UPDATE agent_messages SET created_at='2026-12-14T17:30:00Z' WHERE id=?1", [&m1.id]).unwrap();
        // 01:30 CST on the 14th belongs to the 13th and must not leak in.
        let m0 = store::append_message(&db, &t.id, None, &ChatMessage::user("前一晚的闲聊"), None).unwrap();
        db.execute("UPDATE agent_messages SET created_at='2026-12-13T17:30:00Z' WHERE id=?1", [&m0.id]).unwrap();
        let m2 = store::append_message(&db, &t.id, None, &ChatMessage::user("今天下午四点才把计划做好，不是因为累"), None).unwrap();
        db.execute("UPDATE agent_messages SET created_at='2026-12-14T08:00:00Z' WHERE id=?1", [&m2.id]).unwrap();
        crate::domain::notes::save_daily_journal(&db, "2026-12-14", "整体效率不错，只是下午才开工。", false).unwrap();
    }
    script.replies.lock().extend([
        reply("", None, vec![
            ("update_agent_state", r#"{"working_notes":"昨天下午才起步，今天上午优先核心任务"}"#.into()),
            ("remember", r#"{"kind":"pattern","content":"下午才开始时不必强行补满全天预算","importance":3}"#.into()),
        ]),
        reply("已沉淀今天的观察。", None, vec![]),
    ]);
    let run = reflect_day(&deps, &|_| {}).await.unwrap();
    assert_eq!(run.status, "done");

    let seen = script.seen.lock();
    let user_prompt = &seen[0].messages.last().unwrap().content;
    assert!(user_prompt.contains("凌晨一点半睡前聊一句"), "local post-midnight chat must be included");
    assert!(!user_prompt.contains("前一晚的闲聊"), "the previous night belongs to the previous day");
    assert!(user_prompt.contains("下午四点才把计划做好"));
    assert!(user_prompt.contains("整体效率不错，只是下午才开工"));
    drop(seen);

    let db = deps.db.lock();
    assert!(get_agent_state(&db).unwrap().working_notes.contains("昨天下午才起步"));
    assert!(crate::domain::memory::list_memories(&db).unwrap().iter().any(|m| m.content.contains("下午才开始")));
}

#[tokio::test]
async fn unrelated_task_checkin_does_not_stale_pending_confirmation() {
    let (deps, script) = setup();
    let bbc = find_task(&deps, "BBC");
    let other = find_task(&deps, "不背单词");
    script.replies.lock().push_back(reply(
        "",
        None,
        vec![(
            "ask_checkin",
            serde_json::json!({"title":"Science Friday","task_ids":[short(&bbc.id)],"replace":true}).to_string(),
        )],
    ));
    let run = run_agent(
        &deps,
        RunRequest { purpose: Purpose::Chat, thread_id: None, message: "今天听了 Science Friday".into(), max_steps: None },
        &|_| {},
    )
    .await
    .unwrap();
    assert_eq!(run.status, "pending");

    let db = deps.db.lock();
    // Checking off an unrelated task on Today page must NOT invalidate the pending confirmation for BBC
    crate::domain::planning::complete_task_ex(&db, &other.id, true, None, Some(15), None).unwrap();
    let card = super::confirmation::list(&db).unwrap().remove(0);
    assert!(!card.stale, "checking off an unrelated task must not stale the card");
    let applied = super::confirmation::decide(&db, &run.id, Some(0), Some(22)).unwrap();
    assert_eq!(applied.status, "done");
    let done_bbc = get_task_by_id(&db, &bbc.id).unwrap().unwrap();
    assert_eq!(done_bbc.status, "done");
    assert_eq!(done_bbc.title, "Science Friday");
    assert_eq!(done_bbc.actual_minutes, Some(22));
}

#[tokio::test]
async fn multipart_completion_checks_off_task_and_followup_minutes_updates_without_double_count() {
    let (deps, script) = setup();
    let shin = find_task(&deps, "新标日");
    let shin_goal_id = shin.goal_id.clone().unwrap();

    // Turn 1: model first mistakenly tries update_task(completed_parts=1) on pending task -> rejected -> recovers with complete_task
    script.replies.lock().extend([
        reply("", None, vec![("update_task", format!(r#"{{"task_id":"{}","completed_parts":1}}"#, short(&shin.id)))]),
        reply("", None, vec![("complete_task", format!(r#"{{"task_id":"{}","completed_parts":1}}"#, short(&shin.id)))]),
        reply("已勾选完成第 1 节，你看了多久？", None, vec![]),
    ]);
    let r1 = run_agent(
        &deps,
        RunRequest { purpose: Purpose::Chat, thread_id: None, message: "我把新标日第 1 课 1/4 学完了".into(), max_steps: None },
        &|_| {},
    )
    .await
    .unwrap();
    assert_eq!(r1.status, "done");
    {
        let db = deps.db.lock();
        let after = get_task_by_id(&db, &shin.id).unwrap().unwrap();
        assert_eq!(after.status, "done");
        assert_eq!(after.meta["completedParts"], 1);
        assert_eq!(after.actual_minutes, Some(30));
        let cur = get_goal_by_id(&db, &shin_goal_id).unwrap().unwrap().spec.curriculum.unwrap();
        assert_eq!((cur.counter_next, cur.counter_part_next), (1, 2));
    }

    // Turn 2: user replies with actual duration -> complete_task updates actual_minutes from 30 to 90 without double-counting
    script.replies.lock().extend([
        reply("", None, vec![("complete_task", format!(r#"{{"task_id":"{}","actual_minutes":90}}"#, short(&shin.id)))]),
        reply("已把用时更新成 90 分钟。", None, vec![]),
    ]);
    let r2 = run_agent(
        &deps,
        RunRequest { purpose: Purpose::Chat, thread_id: r1.thread_id.clone(), message: "1 个半小时左右吧".into(), max_steps: None },
        &|_| {},
    )
    .await
    .unwrap();
    assert_eq!(r2.status, "done");
    assert!(r2.undoable);
    {
        let db = deps.db.lock();
        let after = get_task_by_id(&db, &shin.id).unwrap().unwrap();
        assert_eq!(after.status, "done");
        assert_eq!(after.actual_minutes, Some(90));
        assert_eq!(crate::domain::timelog::sum_for_task(&db, &shin.id).unwrap(), 90);
        // Undoing turn 2 cleanly restores 30 minutes
        assert_eq!(undo_run(&db, &r2.id).unwrap().skipped_conflicts, 0);
        assert_eq!(get_task_by_id(&db, &shin.id).unwrap().unwrap().actual_minutes, Some(30));
    }
}

#[tokio::test]
async fn upsert_routine_can_archive_duplicate_routine_and_undo() {
    let (deps, script) = setup();
    let bbc_goal_id = find_task(&deps, "BBC").goal_id.unwrap();
    script.replies.lock().extend([
        reply("", None, vec![(
            "upsert_routine",
            format!(r#"{{"routine_id":"{}","title":"BBC 六分钟英语 · 精听 1 篇","archived":true}}"#, short(&bbc_goal_id)),
        )]),
        reply("已归档。", None, vec![]),
    ]);
    let run = run_agent(
        &deps,
        RunRequest { purpose: Purpose::Chat, thread_id: None, message: "把重复常规归档".into(), max_steps: None },
        &|_| {},
    )
    .await
    .unwrap();
    assert_eq!(run.status, "done");
    let db = deps.db.lock();
    assert!(get_goal_by_id(&db, &bbc_goal_id).unwrap().unwrap().is_archived);
    assert_eq!(undo_run(&db, &run.id).unwrap().skipped_conflicts, 0);
    assert!(!get_goal_by_id(&db, &bbc_goal_id).unwrap().unwrap().is_archived);
}

#[tokio::test]
async fn new_message_and_new_day_auto_clear_abandoned_or_expired_confirmations() {
    let (deps, script) = setup();
    let bbc = find_task(&deps, "BBC");

    // 1. Sending a new message in the same thread auto-dismisses the old pending card
    script.replies.lock().extend([
        reply("", None, vec![(
            "ask_checkin",
            serde_json::json!({"title":"Podcast X","task_ids":[short(&bbc.id)],"replace":true}).to_string(),
        )]),
        reply("好的，继续聊下一件事。", None, vec![]),
    ]);
    let r1 = run_agent(
        &deps,
        RunRequest { purpose: Purpose::Chat, thread_id: None, message: "听了 Podcast X".into(), max_steps: None },
        &|_| {},
    )
    .await
    .unwrap();
    assert_eq!(r1.status, "pending");
    assert_eq!(super::confirmation::list(&deps.db.lock()).unwrap().len(), 1);

    let r2 = run_agent(
        &deps,
        RunRequest { purpose: Purpose::Chat, thread_id: r1.thread_id.clone(), message: "算了先聊别的".into(), max_steps: None },
        &|_| {},
    )
    .await
    .unwrap();
    assert_eq!(r2.status, "done");
    assert!(super::confirmation::list(&deps.db.lock()).unwrap().is_empty());

    // 2. Rolling into a new day auto-expires past-day pending cards via ensure_day_initialized
    script.replies.lock().push_back(reply("", None, vec![(
        "ask_checkin",
        serde_json::json!({"title":"Podcast Y","task_ids":[short(&bbc.id)],"replace":true}).to_string(),
    )]));
    let r3 = run_agent(
        &deps,
        RunRequest { purpose: Purpose::Chat, thread_id: r1.thread_id.clone(), message: "听了 Podcast Y".into(), max_steps: None },
        &|_| {},
    )
    .await
    .unwrap();
    assert_eq!(r3.status, "pending");
    set_today_override(Some(NaiveDate::from_ymd_opt(2026, 12, 15).unwrap()));
    {
        let db = deps.db.lock();
        crate::domain::scheduler::ensure_day_initialized(&db, "2026-12-15", false).unwrap();
        assert!(super::confirmation::list(&db).unwrap().is_empty());
        assert_eq!(store::get_run(&db, &r3.id).unwrap().unwrap().status, "cancelled");
    }
}

#[tokio::test]
async fn follow_up_turns_keep_a_stable_prefix_and_shrink_old_tool_results() {
    let (deps, script) = setup();
    script.replies.lock().extend([
        reply("", None, vec![("list_routines", "{}".into())]),
        reply("看过了。", None, vec![]),
        reply("好的。", None, vec![]),
    ]);
    let first = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None, message: "看看我的常规".into(), max_steps: None }, &|_| {})
        .await
        .unwrap();
    run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: first.thread_id.clone(), message: "谢谢".into(), max_steps: None }, &|_| {})
        .await
        .unwrap();
    let seen = script.seen.lock();
    let (turn1, turn2) = (&seen[0], seen.last().unwrap());
    // Same system prompt on both turns: the clock and today's tasks are not in it.
    assert_eq!(turn1.messages[0].content, turn2.messages[0].content);
    assert!(!turn1.messages[0].content.contains("## 当前上下文"));
    // Fresh context sits right before the newest user message.
    let n = turn2.messages.len();
    assert_eq!(turn2.messages[n - 1].content, "谢谢");
    assert!(turn2.messages[n - 2].content.contains("## 当前上下文"));
    // The first turn's big tool result is replayed in short form.
    let fresh_tool = turn1.messages.iter().chain(seen[1].messages.iter()).find(|m| m.role == Role::Tool).unwrap();
    let old_tool = turn2.messages.iter().find(|m| m.role == Role::Tool).unwrap();
    assert!(fresh_tool.content.chars().count() > 400);
    assert!(old_tool.content.contains("已截断"));
    assert!(old_tool.content.chars().count() < 450);
}

/// Streams a few pieces, then hangs until the run is stopped.
struct Talker {
    pieces: Vec<StreamDelta>,
    hang: bool,
}
#[async_trait]
impl LlmProvider for Talker {
    fn describe(&self) -> String {
        "talker".into()
    }
    async fn chat(&self, _req: ChatRequest) -> Result<ChatResponse, String> {
        unreachable!("chat runs are streamed")
    }
    async fn chat_stream(&self, _req: ChatRequest, on_delta: OnDelta<'_>) -> Result<ChatResponse, String> {
        for p in &self.pieces {
            on_delta(p.clone());
        }
        if self.hang {
            std::future::pending::<()>().await;
        }
        Ok(reply("从头再说：好了", None, vec![]))
    }
}
struct TalkerFactory(Arc<Talker>);
impl ProviderFactory for TalkerFactory {
    fn make(&self, _rp: &ResolvedProfile) -> Result<Arc<dyn LlmProvider>, String> {
        Ok(self.0.clone())
    }
}

fn chat(message: &str, thread_id: Option<String>) -> RunRequest {
    RunRequest { purpose: Purpose::Chat, thread_id, message: message.into(), max_steps: None }
}

#[tokio::test]
async fn streamed_text_reaches_the_ui_and_restarts_cleanly() {
    let (deps, _) = setup();
    let pieces = vec![
        StreamDelta::Reasoning("想一下".into()),
        StreamDelta::Text("断掉的半句".into()),
        StreamDelta::Restart,
        StreamDelta::Text("从头再说：".into()),
        StreamDelta::Text("好了".into()),
    ];
    let deps = AgentDeps { db: deps.db.clone(), factory: Arc::new(TalkerFactory(Arc::new(Talker { pieces, hang: false }))) };
    // What a UI following the events would show.
    let shown = Arc::new(Mutex::new((String::new(), 0)));
    let ui = shown.clone();
    let emit = move |e: AgentEvent| match e {
        AgentEvent::StepStarted { .. } => {
            let mut s = ui.lock();
            *s = (String::new(), s.1 + 1);
        }
        AgentEvent::Delta { text, .. } => ui.lock().0.push_str(&text),
        _ => {}
    };
    let run = run_agent(&deps, chat("在吗", None), &emit).await.unwrap();
    assert_eq!(run.final_message, "从头再说：好了");
    assert_eq!(*shown.lock(), ("从头再说：好了".to_string(), 2));
}

#[tokio::test]
async fn a_stopped_run_keeps_its_text_and_leaves_a_usable_conversation() {
    let (deps, script) = setup();
    let talker = Talker { pieces: vec![StreamDelta::Text("我先看看".into())], hang: true };
    let hanging = AgentDeps { db: deps.db.clone(), factory: Arc::new(TalkerFactory(Arc::new(talker))) };
    let emit = |e: AgentEvent| {
        if let AgentEvent::Delta { run_id, .. } = e {
            assert!(super::cancel::stop_run(&run_id));
        }
    };
    let run = run_agent(&hanging, chat("帮我规划", None), &emit).await.unwrap();
    assert_eq!(run.status, "cancelled");
    assert!(run.final_message.starts_with("我先看看") && run.final_message.contains("已停下"));
    assert!(!super::cancel::stop_run(&run.id), "finished runs can't be stopped");

    script.replies.lock().push_back(reply("继续。", None, vec![]));
    run_agent(&deps, chat("继续", run.thread_id.clone()), &|_| {}).await.unwrap();
    let seen = script.seen.lock();
    let roles: Vec<_> = seen[0].messages.iter().map(|m| m.role.clone()).collect();
    assert_eq!(roles, [Role::System, Role::User, Role::Assistant, Role::System, Role::User]);
    assert!(seen[0].messages[1].content.starts_with('〔') && seen[0].messages[1].content.ends_with("帮我规划"));
}

#[tokio::test]
async fn a_check_in_card_with_a_bad_id_goes_back_to_the_model() {
    let (deps, script) = setup();
    let bbc = find_task(&deps, "BBC");
    let ask = |id: &str| serde_json::json!({"title":"The Daily","task_ids":[id],"replace":true}).to_string();
    script.replies.lock().extend([
        reply("", Some("找任务"), vec![("ask_checkin", ask("zzzzzzzz"))]),
        reply("", None, vec![("ask_checkin", ask(short(&bbc.id).as_str()))]),
    ]);
    let run = run_agent(&deps, chat("我听了 The Daily 播客，25 分钟", None), &|_| {}).await.unwrap();
    assert_eq!(run.status, "pending");
    let seen = script.seen.lock();
    let n = seen[1].messages.len();
    assert_eq!(seen[1].messages[n - 2].reasoning.as_deref(), Some("找任务"));
    assert!(seen[1].messages[n - 1].content.contains("没有找到对应的今日任务"));
}

#[tokio::test]
async fn a_weekly_proposal_with_a_bad_id_is_corrected_instead_of_lost() {
    let (deps, script) = setup();
    script.replies.lock().extend([
        reply("", None, vec![
            ("get_week_budget", "{}".into()),
            ("pause_routine", r#"{"routine_id":"zzzzzzzz"}"#.into()),
        ]),
        reply("", None, vec![("apply_day_plan", r#"{"date":"2026-12-14","capacity_minutes":180}"#.into())]),
    ]);
    let req = RunRequest { purpose: Purpose::Planning, thread_id: None, message: "规划本周".into(), max_steps: None };
    let run = run_agent(&deps, req, &|_| {}).await.unwrap();
    assert_eq!(run.status, "pending");
    let seen = script.seen.lock();
    let answers: Vec<_> = seen[1].messages.iter().filter(|m| m.role == Role::Tool).collect();
    assert_eq!(answers.len(), 2, "every call needs an answer");
    assert!(answers.iter().all(|m| m.content.contains("都没有执行")));
}

#[test]
fn history_survives_a_run_that_was_cut_off() {
    let (deps, _) = setup();
    let conn = deps.db.lock();
    let t = store::create_thread(&conn, "t").unwrap().id;
    let run = store::create_run(&conn, Some(&t), "chat", "m").unwrap();
    let add = |m: ChatMessage| store::append_message(&conn, &t, Some(&run), &m, None).unwrap();
    let calling = |text: &str, id: &str| {
        let mut m = ChatMessage::assistant(text);
        m.tool_calls = vec![ToolCall { id: id.into(), name: "get_day".into(), arguments: "{}".into() }];
        m
    };
    add(ChatMessage::user("一"));
    add(calling("", "a"));
    add(ChatMessage::tool("a", "ok"));
    add(calling("我查一下", "b"));
    add(ChatMessage::user("二"));
    add(calling("", "c"));
    assert_eq!(store::close_interrupted_runs(&conn).unwrap(), 1);
    assert_eq!(store::get_run(&conn, &run).unwrap().unwrap().status, "error");
    let history = store::history_for_llm(&conn, &t, 40).unwrap();
    let shape: Vec<_> = history.iter().map(|m| (m.role.clone(), m.tool_calls.len())).collect();
    assert_eq!(shape, [(Role::User, 0), (Role::Assistant, 1), (Role::Tool, 0), (Role::Assistant, 0), (Role::User, 0)]);
}

#[tokio::test]
async fn an_unclosed_day_is_reflected_on_once() {
    let (deps, script) = setup();
    let bbc = find_task(&deps, "BBC");
    crate::domain::planning::complete_task_ex(&deps.db.lock(), &bbc.id, true, None, Some(50), None).unwrap();
    assert!(catch_up_reflection(&deps, &|_| {}).await.unwrap().is_none(), "today is not over yet");
    set_today_override(Some(NaiveDate::from_ymd_opt(2026, 12, 17).unwrap()));
    script.replies.lock().push_back(reply("记下了。", None, vec![]));
    let run = catch_up_reflection(&deps, &|_| {}).await.unwrap().unwrap();
    assert_eq!(run.purpose, "reflection");
    {
        let seen = script.seen.lock();
        let ask = &seen[0].messages.last().unwrap().content;
        assert!(ask.contains("补做 2026-12-14") && ask.contains("现在其实是 2026-12-17") && ask.contains("BBC"));
    }
    assert!(catch_up_reflection(&deps, &|_| {}).await.unwrap().is_none());
    set_today_override(None);
}

#[test]
fn stream_lines_add_up_to_the_same_reply() {
    let mut r = StreamedReply::default();
    let deltas = Mutex::new(Vec::new());
    let on = |d: StreamDelta| deltas.lock().push(d);
    for line in [
        ": keep-alive",
        "",
        r#"data: {"choices":[{"index":0,"delta":{"role":"assistant","reasoning_content":"查"}}]}"#,
        r#"data: {"choices":[{"index":0,"delta":{"content":"好"}}]}"#,
        r#"data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"get_day","arguments":""}}]}}]}"#,
        r#"data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\"date\":"}}]}}]}"#,
        r#"data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\"today\"}"}},{"index":1,"id":"c2","function":{"name":"list_habits"}}]}}]}"#,
        r#"data: {"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":10,"completion_tokens":4,"prompt_cache_hit_tokens":6}}"#,
        "data: [DONE]",
    ] {
        r.push_line(line, &on).unwrap();
    }
    assert!(r.done);
    let resp = r.finish().unwrap();
    assert_eq!((resp.message.content.as_str(), resp.message.reasoning.as_deref()), ("好", Some("查")));
    let calls: Vec<_> = resp.message.tool_calls.iter().map(|c| (c.id.as_str(), c.name.as_str(), c.arguments.as_str())).collect();
    assert_eq!(calls, [("c1", "get_day", r#"{"date":"today"}"#), ("c2", "list_habits", "{}")]);
    assert_eq!((resp.usage.prompt_tokens, resp.usage.cached_tokens), (10, 6));
    assert_eq!(*deltas.lock(), [StreamDelta::Reasoning("查".into()), StreamDelta::Text("好".into())]);
    assert!(StreamedReply::default().finish().is_err(), "a stream that just ends is not an answer");
    assert!(StreamedReply::default().push_line(r#"data: {"error":{"message":"busy"}}"#, &on).unwrap_err().contains("busy"));
}

/// Serves each canned response once, on a real socket.
fn serve(responses: Vec<Vec<Vec<u8>>>) -> String {
    use std::io::{Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        for chunks in responses {
            let (mut sock, _) = listener.accept().unwrap();
            let mut buf = [0u8; 65536];
            let _ = sock.read(&mut buf);
            for c in chunks {
                sock.write_all(&c).unwrap();
                sock.flush().unwrap();
                std::thread::sleep(std::time::Duration::from_millis(15));
            }
        }
    });
    url
}

#[tokio::test]
async fn pet_exchange_uses_a_single_quick_completion() {
    let content = r#"{"lines":[{"ja":"{風|かぜ}がいいね。","zh":"风真舒服呀。"},{"ja":"そうね。","zh":"是呀。"}]}"#;
    let response = serde_json::json!({"choices":[{"message":{"role":"assistant","content":content},"finish_reason":"stop"}]});
    let body = format!("HTTP/1.1 200 OK\r\ncontent-type: application/json\r\nconnection: close\r\n\r\n{response}");
    let config = AiConfig { api_key: "test".into(), base_url: serve(vec![vec![body.into_bytes()]]), ..AiConfig::default() };
    let conn = Connection::open_in_memory().unwrap();
    init_schema(&conn).unwrap();
    crate::db::set_kv(&conn, crate::db::KV_AI_CONFIG, &config, "synced").unwrap();
    crate::db::set_kv(&conn, "companion", &serde_json::json!({"couple":"sakura"}), "synced").unwrap();
    let input = serde_json::from_str(r#"{"couple":"sakura","who":"mimi","automatic":false}"#).unwrap();
    let chat = crate::ai::pet::prepare(&conn, input).unwrap();
    drop(conn);
    let lines = crate::ai::pet::generate(chat).await.unwrap();
    assert_eq!(serde_json::to_value(lines).unwrap(), serde_json::from_str::<serde_json::Value>(content).unwrap()["lines"]);
}

#[tokio::test]
async fn streaming_over_http_handles_split_characters_and_a_dropped_connection() {
    let head = b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n".to_vec();
    let line = |t: &str| format!("data: {{\"choices\":[{{\"delta\":{{\"content\":\"{t}\"}}}}]}}\n\n").into_bytes();
    let whole = line("团子");
    let cut = whole.iter().position(|b| *b >= 0x80).unwrap() + 1; // inside the first character
    let url = serve(vec![
        vec![head.clone(), line("半句")],
        vec![head, whole[..cut].to_vec(), whole[cut..].to_vec(), b"data: [DONE]\n\n".to_vec()],
    ]);
    let provider = OpenAiCompatProvider::new(&url, "k").unwrap();
    let deltas = Mutex::new(Vec::new());
    let req = ChatRequest {
        model: "m".into(), messages: vec![ChatMessage::user("hi")], tools: vec![], thinking: false,
        effort: "low".into(), temperature: None, json_mode: false, max_tokens: None,
    };
    let resp = provider.chat_stream(req, &|d| deltas.lock().push(d)).await.unwrap();
    assert_eq!(resp.message.content, "团子");
    assert_eq!(*deltas.lock(), [StreamDelta::Text("半句".into()), StreamDelta::Restart, StreamDelta::Text("团子".into())]);
}

#[test]
fn memories_keep_their_order_whatever_is_asked() {
    let (deps, _) = setup();
    let conn = deps.db.lock();
    for (kind, content) in [("fact", "听播客喜欢在通勤路上"), ("alias", "鱼猫是 N1 单词课"), ("fact", "论文要先看图再看公式")] {
        crate::agent::tools::execute(&conn, "remember", &serde_json::json!({"kind": kind, "content": content}).to_string()).unwrap();
    }
    let prompt = |q: &str| super::prompts::system_prompt(&conn, Purpose::Chat, q).unwrap().0;
    assert_eq!(prompt("播客听完了"), prompt("论文读到哪了"));
}
