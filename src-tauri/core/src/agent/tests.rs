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
    assert_eq!(run.status, "pending");
    let run = super::confirmation::decide(&deps.db.lock(), &run.id, Some(0), None).unwrap();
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

#[tokio::test]
async fn a_different_podcast_waits_instead_of_inventing_a_completion() {
    let (deps, script) = setup();
    let bbc = find_task(&deps, "BBC");
    script.replies.lock().extend([
        reply("", None, vec![("add_task", r#"{"title":"The Daily","done":true,"actual_minutes":25,"section":"英语"}"#.into())]),
        reply("已经记录", None, vec![]),
    ]);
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
    let (deps, _) = setup();
    let task = find_task(&deps, "BBC");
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
    assert!(script.seen.lock().is_empty());
}

#[tokio::test]
async fn direct_completion_cannot_be_followed_by_a_second_unapproved_write() {
    let (deps, script) = setup();
    let task = find_task(&deps, "BBC");
    script.replies.lock().extend([
        reply("", None, vec![("complete_task", format!(r#"{{"task_id":"{}","actual_minutes":30}}"#, task.id))]),
        reply("", None, vec![("add_task", r#"{"title":"额外训练","section":"英语"}"#.into())]),
        reply("BBC 已完成。", None, vec![]),
    ]);
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "BBC 听完了，30分钟".into(), max_steps: None }, &|_| {}).await.unwrap();
    let db = deps.db.lock();
    assert_eq!(run.status, "done");
    assert!(run.undoable);
    assert!(super::confirmation::list(&db).unwrap().is_empty());
    assert!(!list_tasks_active_on(&db, "2026-12-14").unwrap().iter().any(|t| t.title == "额外训练"));
    undo_run(&db, &run.id).unwrap();
    assert_eq!(get_task_by_id(&db, &task.id).unwrap().unwrap().status, "pending");
}

#[tokio::test]
async fn vague_study_report_requires_a_video_count() {
    let (deps, _) = setup();
    let task = find_task(&deps, "新标日");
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
    let (deps, _) = setup();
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
    let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
        message: "我听了B博客".into(), max_steps: None }, &|_| {}).await.unwrap();
    let db = deps.db.lock();
    let card = super::confirmation::list(&db).unwrap().remove(0);
    assert!(card.question.contains("A博客") && card.question.contains("B 播客"));
    assert_eq!(card.choices[0].label, "替换并完成");
    assert!(script.seen.lock().is_empty());
    assert_eq!(get_task_by_id(&db, &task.id).unwrap().unwrap().title, "A博客");
    super::confirmation::decide(&db, &run.id, Some(0), Some(18)).unwrap();
    assert_eq!(get_task_by_id(&db, &task.id).unwrap().unwrap().title, "B 播客");
    undo_run(&db, &run.id).unwrap();
    assert_eq!(get_task_by_id(&db, &task.id).unwrap().unwrap().title, "A博客");
}

#[tokio::test]
async fn a_model_cannot_guess_or_drop_reported_minutes_on_a_direct_checkin() {
    for actual in ["", r#","actual_minutes":"70""#] {
        let (deps, script) = setup();
        let bbc = find_task(&deps, "BBC");
        script.replies.lock().extend([
            reply("", None, vec![("complete_task", format!(r#"{{"task_id":"{}"{actual}}}"#, bbc.id))]),
            reply("已完成", None, vec![]),
        ]);
        let run = run_agent(&deps, RunRequest { purpose: Purpose::Chat, thread_id: None,
            message: "BBC 听完了，一小时15分钟".into(), max_steps: None }, &|_| {}).await.unwrap();
        assert_eq!(run.status, "pending");
        let db = deps.db.lock();
        let card = super::confirmation::list(&db).unwrap().remove(0);
        assert_eq!(card.minutes, Some(75));
        assert_eq!(get_task_by_id(&db, &bbc.id).unwrap().unwrap().status, "pending");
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
        let message = "BBC 听完了，用了 45 分钟，学到 not bad，今天没听太懂";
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
        let mut spec = crate::domain::planning::get_goal_by_id(&db, &id).unwrap().unwrap().spec;
        spec.session_max_minutes = Some(30);
        crate::domain::planning::save_goal_spec(&db, &id, &spec).unwrap();
        plan_day(&db, "2026-12-14", &PlanOptions::default()).unwrap();
    }
    let task = find_task(&deps, "新标日");
    assert_eq!(task.meta["partKeys"].as_array().unwrap().len(), 1);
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
