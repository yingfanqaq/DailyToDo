//! Candidate actions stay on the desktop. The UI selects an index, never executable arguments.
use once_cell::sync::Lazy;
use regex::Regex;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use super::{
    llm::{ChatMessage, ToolCall},
    router::Purpose,
    store, tools, undo,
};
use crate::db::{today_date_by_settings, ymd};
use crate::domain::planning::{self, list_tasks_active_on};
use crate::models::AgentActionSummary;
use crate::models::{AgentRunRecord, CmdResult, TaskItem};
use serde_json::json;

#[derive(Clone, Serialize, Deserialize)]
enum Action {
    Batch { calls: Vec<ToolCall> },
    Replace { task: String, title: String },
    Routine { title: String, section: String },
    Log { title: String, section: String },
    Extra { title: String, section: String },
    Finish { task: String, parts: Option<i64>, note: Option<String>, make_review: Option<bool> },
}

#[derive(Clone, Serialize, Deserialize)]
struct Choice {
    label: String,
    detail: String,
    action: Action,
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Proposal {
    question: String,
    minutes: Option<i64>,
    choices: Vec<Choice>,
}

fn minutes(text: &str) -> Option<i64> {
    static TIME: Lazy<Regex> =
        Lazy::new(|| Regex::new(r"(?i)(\d+(?:\.\d+)?)\s*(?:个)?(小时|分钟|分|mins?|m|h)").unwrap());
    let normalized = text
        .replace("一个半小时", "90分钟")
        .replace("一个小时", "1小时")
        .replace("一小时", "1小时")
        .replace("半个小时", "30分钟")
        .replace("半小时", "30分钟");
    let mut total = 0i64;
    for caps in TIME.captures_iter(&normalized) {
        let value: f64 = caps[1].parse().ok()?;
        let scale = if caps[2].eq_ignore_ascii_case("h") || &caps[2] == "小时" {
            60.0
        } else {
            1.0
        };
        total = total.checked_add((value * scale).round() as i64)?;
    }
    (1..=1440).contains(&total).then_some(total)
}

fn compact(s: &str) -> String {
    s.to_lowercase()
        .replace("博客", "播客")
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
}

fn offer(title: String, targets: &[&TaskItem], minutes: Option<i64>, replace: bool) -> Option<Proposal> {
    let first = targets.first()?;
    let mut choices = Vec::new();
    for t in targets.iter().take(6) {
        if replace {
            if t.actual_minutes.is_some()
                || t.steps.iter().any(|s| s.done)
                || t.due_date.is_some()
                || t.meta["curriculumKey"].is_string()
                || t.meta["partKeys"].is_array()
                || t.review_item_id.is_some()
            {
                continue;
            }
            choices.push(Choice {
                label: if targets.len() == 1 {
                    "替换并完成".into()
                } else {
                    format!("替换「{}」并完成", t.title)
                },
                detail: format!("{} → {}。只改今天，保留任务归属，清除原步骤。", t.title, title),
                action: Action::Replace {
                    task: t.id.clone(),
                    title: title.clone(),
                },
            });
        } else if let Some(keys) = t.meta["partKeys"].as_array().filter(|keys| keys.len() > 1) {
            for count in 1..=keys.len() {
                choices.push(Choice {
                    label: format!("「{}」看完 {count} 个视频", t.title),
                    detail: format!("今天计划 {} 个视频，只推进选中的数量。", keys.len()),
                    action: Action::Finish {
                        task: t.id.clone(),
                        parts: Some(count as i64),
                        note: None,
                        make_review: None,
                    },
                });
            }
        } else {
            choices.push(Choice {
                label: format!("完成「{}」", t.title),
                detail: format!("原计划 {} 分钟", t.est_minutes),
                action: Action::Finish {
                    task: t.id.clone(),
                    parts: None,
                    note: None,
                    make_review: None,
                },
            });
        }
    }
    let question = if replace && choices.is_empty() {
        format!("今天的任务已有进度或需要保留。要单独记录「{title}」吗？")
    } else if replace && choices.len() == 1 && targets.len() == 1 {
        format!("要把今天的「{}」换成「{title}」并标记完成吗？", first.title)
    } else if replace {
        format!(
            "今天有「{}」等任务。「{title}」要替换其中一项，还是另外记录？",
            first.title
        )
    } else {
        format!("「{title}」对应今天的哪一项？")
    };
    if replace {
        choices.push(Choice {
            label: "另记为计划外完成".into(),
            detail: format!("单独记录「{title}」，保留原任务。"),
            action: Action::Extra {
                title: title.clone(),
                section: first.section_id.clone(),
            },
        });
        choices.push(Choice {
            label: "从明天起新建每日常规".into(),
            detail: format!("每天安排「{title}」，时长按上方填写。今天不打卡，原常规保留。"),
            action: Action::Routine {
                title,
                section: first.section_id.clone(),
            },
        });
    } else if targets.iter().all(|t| t.section_id == first.section_id) {
        choices.push(Choice {
            label: "只记时间".into(),
            detail: "记入对应板块，不勾选任务、不推进课程。".into(),
            action: Action::Log {
                title,
                section: first.section_id.clone(),
            },
        });
    }
    Some(Proposal {
        question,
        minutes,
        choices,
    })
}

fn completion_offer(task: &TaskItem, reported: Option<i64>, args: &serde_json::Value) -> Option<Proposal> {
    let mut proposal = offer(task.title.clone(), &[task], reported, false)?;
    proposal.question = format!("要把「{}」标记为完成，还是只记录用时？", task.title);
    let (note, make_review) = tools::completion_details(args);
    for choice in &mut proposal.choices {
        if let Action::Finish { note: saved, make_review: review, .. } = &mut choice.action {
            *saved = note.clone();
            *review = make_review;
            if let Some(content) = &note {
                choice.detail.push_str(&format!("\n收获 · {content}"));
            }
            if let Some(enabled) = make_review {
                choice.detail.push_str(if enabled { "\n加入复习" } else { "\n不加入复习" });
            }
        }
    }
    Some(proposal)
}

pub(crate) fn save(
    conn: &Connection,
    run_id: &str,
    thread: &str,
    proposal: Proposal,
    prior_actions: &[AgentActionSummary],
    prior_undo: Option<&[u8]>,
    tin: i64,
    tout: i64,
) -> CmdResult<AgentRunRecord> {
    let date = ymd(today_date_by_settings(conn)?);
    let raw = serde_json::to_string(&proposal).map_err(|e| e.to_string())?;
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO agent_confirmations(run_id, plan_date, payload, fingerprint) VALUES(?1,?2,?3,?4)",
        params![run_id, date, raw, fingerprint_for_proposal(&tx, &date, &proposal)?],
    )
    .map_err(|e| e.to_string())?;
    store::append_message(
        &tx,
        thread,
        Some(run_id),
        &ChatMessage::assistant(&proposal.question),
        None,
    )?;
    let run = store::finish_run(
        &tx,
        run_id,
        "pending",
        &proposal.question,
        prior_actions,
        prior_undo.filter(|b| !b.is_empty()),
        tin,
        tout,
        None,
    )?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(run)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Confirmation {
    pub run_id: String,
    pub thread_id: String,
    pub question: String,
    pub minutes: Option<i64>,
    pub ask_minutes: bool,
    pub choices: Vec<ChoiceView>,
    pub stale: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChoiceView {
    pub label: String,
    pub detail: String,
    pub task_id: Option<String>,
}

// Reject stale cards, including edits to the underlying plan from a different window.
fn fingerprint(conn: &Connection, day: &str) -> CmdResult<String> {
    use sha2::{Digest, Sha256};
    let state = (
        list_tasks_active_on(conn, day)?,
        crate::domain::planning::get_day_plan_optional(conn, day)?,
        crate::domain::planning::list_goals(conn, true)?,
        crate::domain::budget::list_all_weeks(conn)?,
        crate::domain::timelog::list_logs(conn, day, day, None)?,
        crate::db::get_app_settings(conn)?,
    );
    let bytes = serde_json::to_vec(&state).map_err(|e| e.to_string())?;
    Ok(hex::encode(Sha256::digest(bytes)))
}

// Whole-plan batch proposals hash the entire day; targeted check-in cards only hash the
// referenced task(s) + calendar day so checking off unrelated tasks does not invalidate them.
fn fingerprint_for_proposal(conn: &Connection, day: &str, p: &Proposal) -> CmdResult<String> {
    use sha2::{Digest, Sha256};
    if p.choices.iter().any(|c| matches!(c.action, Action::Batch { .. })) {
        return fingerprint(conn, day);
    }
    let mut ids: Vec<&str> = p
        .choices
        .iter()
        .filter_map(|c| match &c.action {
            Action::Finish { task, .. } | Action::Replace { task, .. } => Some(task.as_str()),
            _ => None,
        })
        .collect();
    ids.sort_unstable();
    ids.dedup();
    let mut targets = Vec::with_capacity(ids.len());
    for id in ids {
        targets.push(planning::get_task_by_id(conn, id)?);
    }
    let bytes = serde_json::to_vec(&(day, targets)).map_err(|e| e.to_string())?;
    Ok(hex::encode(Sha256::digest(bytes)))
}

pub fn list(conn: &Connection) -> CmdResult<Vec<Confirmation>> {
    let mut stmt = conn
        .prepare(
            "SELECT p.run_id, r.thread_id, p.plan_date, p.payload, p.fingerprint
         FROM agent_confirmations p JOIN agent_runs r ON r.id=p.run_id
         JOIN agent_threads t ON t.id=r.thread_id
         WHERE r.status='pending' AND t.deleted_at IS NULL ORDER BY r.created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
    let today = ymd(today_date_by_settings(conn)?);
    let mut result = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let field = |i: usize| row.get::<_, String>(i).map_err(|e| e.to_string());
        let plan_date = field(2)?;
        let stored_fp = field(4)?;
        let p: Proposal = serde_json::from_str(&field(3)?).map_err(|e| e.to_string())?;
        let current_fp = fingerprint_for_proposal(conn, &today, &p)?;
        let stale = plan_date != today || current_fp != stored_fp;
        result.push(Confirmation {
            run_id: field(0)?,
            thread_id: field(1)?,
            question: p.question,
            minutes: p.minutes,
            ask_minutes: !matches!(p.choices.first().map(|c| &c.action), Some(Action::Batch { .. })),
            choices: p
                .choices
                .into_iter()
                .map(|c| ChoiceView {
                    label: c.label,
                    detail: c.detail,
                    task_id: match c.action {
                        Action::Finish { task, .. } | Action::Replace { task, .. } => Some(task),
                        _ => None,
                    },
                })
                .collect(),
            stale,
        });
    }
    Ok(result)
}

fn run_batch(conn: &Connection, calls: &[ToolCall]) -> CmdResult<Vec<AgentActionSummary>> {
    let mut actions = Vec::new();
    for call in calls {
        if !tools::is_mutating(&call.name) {
            return Err("不支持的操作".into());
        }
        let result = tools::execute(conn, &call.name, &call.arguments)?;
        let mut summary = result.summary;
        let plan = &result.data["plan"];
        if let Some(cap) = plan["capacity"].as_i64() {
            summary.push_str(&format!("，容量 {cap} 分钟"));
            if let Some(items) = plan["items"].as_array() {
                let names: Vec<_> = items
                    .iter()
                    .filter(|it| it["tier"] == "bonus")
                    .filter_map(|it| it["title"].as_str())
                    .collect();
                if !names.is_empty() {
                    summary.push_str(&format!("\n余力任务（{} 项） · {}", names.len(), names.join("、")));
                }
            }
        }
        let args: serde_json::Value = serde_json::from_str(&call.arguments).unwrap_or_default();
        if call.name == "update_task" {
            let task = &result.data["task"];
            if let Some(date) = task["date"].as_str().or_else(|| task["window"].as_str()) {
                summary.push_str(&format!(" · {date}"));
            }
            if let Some(est) = task["est"].as_i64() {
                summary.push_str(&format!(" · 预计 {est} 分钟"));
            }
        }
        if call.name == "upsert_routine" {
            for (key, label) in [
                ("est_minutes", "每次"),
                ("weekly_budget_minutes", "每周"),
                ("weekly_floor_minutes", "每周保底"),
            ] {
                if let Some(m) = args[key].as_i64() {
                    summary.push_str(&format!(" · {label} {m} 分钟"));
                }
            }
        }
        if let Some(n) = args["completed_parts"].as_i64() {
            summary.push_str(&format!(" · {n} 个视频"));
        }
        if let Some(m) = args["actual_minutes"].as_i64() {
            if !summary.contains(&format!("{m} 分钟")) {
                summary.push_str(&format!(" · {m} 分钟"));
            }
        }
        actions.push(AgentActionSummary {
            tool: call.name.clone(),
            summary,
            ok: true,
        });
    }
    Ok(actions)
}

fn summary(actions: &[AgentActionSummary]) -> String {
    actions
        .iter()
        .map(|a| a.summary.as_str())
        .collect::<Vec<_>>()
        .join("\n")
}

// Simulate one complete set of proposed writes under the DB lock. No transaction
// or lock is held while the user reads the preview.
fn batch(conn: &Connection, calls: Vec<ToolCall>, weekly: bool) -> CmdResult<Proposal> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let preview = run_batch(&tx, &calls)?;
    tx.rollback().map_err(|e| e.to_string())?;
    let question = if weekly {
        "本周有一份调整建议，确认后才会修改计划。"
    } else {
        "这样调整符合你的意思吗？确认前不会修改计划。"
    };
    let detail = summary(&preview);
    Ok(Proposal {
        question: question.into(),
        minutes: None,
        choices: vec![Choice {
            label: "确认应用".into(),
            detail,
            action: Action::Batch { calls },
        }],
    })
}

fn has_explicit_negation(text: &str, task: &TaskItem) -> bool {
    let intent = if task.title.contains("不背单词") {
        text.replacen("不背单词", "词汇应用", 1)
    } else {
        text.to_owned()
    };
    ["没完成", "没做完", "没听完", "没看", "别打卡", "不要打卡", "不要给", "别完成", "先别", "没做"]
        .iter()
        .any(|s| intent.contains(s))
}

pub(crate) fn build_ask_checkin(
    conn: &Connection,
    text: &str,
    ask: &ToolCall,
) -> CmdResult<Proposal> {
    let today = ymd(today_date_by_settings(conn)?);
    let tasks = list_tasks_active_on(conn, &today)?;
    let args: serde_json::Value = serde_json::from_str(&ask.arguments).unwrap_or_default();
    let ids = args["task_ids"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|id| id.as_str())
        .filter_map(|id| tools::resolve_id(conn, "tasks", id).ok())
        .collect::<Vec<_>>();
    let targets: Vec<_> = tasks
        .iter()
        .filter(|t| ids.contains(&t.id) && t.status == "pending" && t.tier != "review")
        .collect();
    let title = args["title"].as_str().unwrap_or("").trim();
    if targets.is_empty() || title.is_empty() {
        return Err("没有找到对应的今日任务，请补充任务名。".into());
    }
    offer(
        title.chars().take(120).collect(),
        &targets,
        minutes(text),
        args["replace"].as_bool().unwrap_or(false),
    )
    .ok_or_else(|| "无法生成候选卡片".into())
}

pub(crate) fn intercept(
    conn: &Connection,
    purpose: Purpose,
    text: &str,
    calls: &[ToolCall],
) -> CmdResult<Option<Proposal>> {
    if !matches!(purpose, Purpose::Chat | Purpose::Planning) {
        return Ok(None);
    }
    let writes: Vec<_> = calls.iter().filter(|c| tools::is_mutating(&c.name)).cloned().collect();
    if writes.is_empty() {
        return Ok(None);
    }
    // Weekly planning stays preview-first because it proposes batch multi-day adjustments proactively.
    if purpose == Purpose::Planning {
        if writes.iter().any(|c| !tools::is_allowed(tools::ToolSet::Planning, &c.name)) {
            return Err("每周规划不能修改应用偏好".into());
        }
        return batch(conn, writes, true).map(Some);
    }
    // In normal chat, explicit user instructions execute directly (all covered by 1-click Undo).
    // Only guard against an accidental `complete_task` when the user's message clearly negated it.
    if writes.len() == 1 && writes[0].name == "complete_task" {
        let today = ymd(today_date_by_settings(conn)?);
        let tasks = list_tasks_active_on(conn, &today)?;
        let args: serde_json::Value = serde_json::from_str(&writes[0].arguments).unwrap_or_default();
        if let Some(id) = args["task_id"]
            .as_str()
            .and_then(|id| tools::resolve_id(conn, "tasks", id).ok())
        {
            if let Some(t) = tasks.iter().find(|t| t.id == id && t.status == "pending") {
                if has_explicit_negation(text, t) && t.tier != "review" {
                    return Ok(completion_offer(t, minutes(text), &args));
                }
            }
        }
    }
    Ok(None)
}

fn perform(conn: &Connection, choice: &Choice, minutes: Option<i64>) -> CmdResult<Vec<AgentActionSummary>> {
    if let Action::Batch { calls } = &choice.action {
        let actions = run_batch(conn, calls)?;
        if summary(&actions) != choice.detail {
            return Err("预览已变化，请重新生成建议。".into());
        }
        return Ok(actions);
    }
    let m = minutes
        .filter(|m| (1..=1440).contains(m))
        .ok_or("请填写实际用时（1–1440 分钟）")?;
    let today = ymd(today_date_by_settings(conn)?);
    let (tool, summary) = match &choice.action {
        Action::Batch { .. } => unreachable!(),
        Action::Routine { title, section } => {
            if planning::list_goals(conn, false)?
                .iter()
                .any(|g| compact(&g.title) == compact(title))
            {
                return Err("同名常规已存在，请在蓝图里查看。".into());
            }
            let args = json!({"title":title,"section":section,"est_minutes":m,
                "start_date":"tomorrow","cadence":{"type":"daily"}});
            tools::execute(conn, "upsert_routine", &args.to_string())?;
            (
                "upsert_routine",
                format!("已从明天起添加每日常规「{title}」，每天 {m} 分钟。"),
            )
        }
        Action::Log { title, section } => {
            crate::domain::timelog::insert_log(conn, &today, None, Some(section), None, m, Some(title), "agent")?;
            ("log_time", format!("已记录「{title}」{m} 分钟，原任务不变。"))
        }
        Action::Replace { task, title } => {
            let t = planning::get_task_by_id(conn, task)?.ok_or("原任务已不存在")?;
            if t.status != "pending" || t.actual_minutes.is_some() {
                return Err("原任务已修改或开始，请重新选择".into());
            }
            conn.execute(
                "UPDATE tasks SET title=?2, steps_json='[]', user_touched=1, meta_json=?3, updated_at=?4
                 WHERE id=?1 AND status='pending' AND deleted_at IS NULL",
                params![
                    task,
                    title,
                    json!({"replacementOf": t.title}).to_string(),
                    crate::db::now_utc()
                ],
            )
            .map_err(|e| e.to_string())?;
            planning::complete_task_ex(conn, task, true, None, Some(m), Some(false))?;
            (
                "complete_task",
                format!(
                    "今天的「{}」已换成「{title}」并完成，记录 {m} 分钟。常规计划不变。",
                    t.title
                ),
            )
        }
        Action::Finish { task, parts, note, make_review } => {
            let t = planning::get_task_by_id(conn, task)?.ok_or("原任务已不存在")?;
            if t.status != "pending" {
                return Err("任务状态已改变".into());
            }
            planning::complete_session(conn, task, true, note.clone(), Some(m), *make_review, *parts)?;
            let count = parts.map(|n| format!("中的 {n} 个视频")).unwrap_or_default();
            (
                "complete_task",
                format!("已完成「{}」{count}，记录 {m} 分钟。", t.title),
            )
        }
        Action::Extra { title, section } => {
            let args = json!({"date":today, "title":title, "section":section, "est_minutes":m,
                "actual_minutes":m, "tier":"bonus", "done":true});
            tools::execute(conn, "add_task", &args.to_string())?;
            ("add_task", format!("已另记「{title}」{m} 分钟，原任务不变。"))
        }
    };
    Ok(vec![AgentActionSummary {
        tool: tool.into(),
        summary,
        ok: true,
    }])
}

pub(crate) fn expire_before(conn: &Connection, today: &str) -> CmdResult<usize> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let mut stmt = tx
        .prepare("SELECT run_id FROM agent_confirmations WHERE plan_date < ?1")
        .map_err(|e| e.to_string())?;
    let ids: Vec<String> = stmt
        .query_map([today], |r| r.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    drop(stmt);
    let ts = crate::db::now_utc();
    for id in &ids {
        tx.execute("DELETE FROM agent_confirmations WHERE run_id=?1", [id])
            .map_err(|e| e.to_string())?;
        tx.execute(
            "UPDATE agent_runs SET status = CASE WHEN actions_json != '[]' THEN 'done' ELSE 'cancelled' END, updated_at = ?2
             WHERE id = ?1 AND status = 'pending'",
            params![id, ts],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(ids.len())
}

pub(crate) fn dismiss_for_thread(conn: &Connection, thread_id: &str) -> CmdResult<usize> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let mut stmt = tx
        .prepare(
            "SELECT p.run_id FROM agent_confirmations p
             JOIN agent_runs r ON r.id = p.run_id
             WHERE r.thread_id = ?1 AND r.status = 'pending'",
        )
        .map_err(|e| e.to_string())?;
    let ids: Vec<String> = stmt
        .query_map([thread_id], |r| r.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    drop(stmt);
    let ts = crate::db::now_utc();
    for id in &ids {
        tx.execute("DELETE FROM agent_confirmations WHERE run_id=?1", [id])
            .map_err(|e| e.to_string())?;
        tx.execute(
            "UPDATE agent_runs SET status = CASE WHEN actions_json != '[]' THEN 'done' ELSE 'cancelled' END, updated_at = ?2
             WHERE id = ?1 AND status = 'pending'",
            params![id, ts],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(ids.len())
}

pub fn decide(
    conn: &Connection,
    run_id: &str,
    index: Option<usize>,
    minutes: Option<i64>,
) -> CmdResult<AgentRunRecord> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let run = store::get_run(&tx, run_id)?.ok_or("未找到这条建议")?;
    if run.status != "pending" {
        return Err("这条建议已经处理过了".into());
    }
    let thread = run.thread_id.as_deref().ok_or("对话不存在")?;
    store::get_thread(&tx, thread)?.ok_or("对话已删除")?;
    let (day, raw, expected): (String, String, String) = tx
        .query_row(
            "SELECT plan_date,payload,fingerprint FROM agent_confirmations WHERE run_id=?1",
            [run_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|e| e.to_string())?;
    let p: Proposal = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let prior_actions = run.actions.clone();
    let prior_blob = store::get_undo_blob(&tx, run_id)?.unwrap_or_default();
    let is_stale = day != ymd(today_date_by_settings(&tx)?)
        || expected != fingerprint_for_proposal(&tx, &day, &p)?;
    let (status, answer, actions, blob) = if let Some(i) = index {
        if is_stale {
            return Err("目标任务或日期已经变化，请取消这条建议后重新发送。".into());
        }
        let choice = p.choices.get(i).ok_or("无效选项")?;
        let (new_actions, cs) = undo::capture(&tx, |c| perform(c, choice, minutes.or(p.minutes)))?;
        let mut merged_actions = prior_actions.clone();
        merged_actions.extend(new_actions);
        let mut combined = prior_blob.clone();
        if !cs.is_empty() {
            combined.extend_from_slice(&undo::pack(&[cs]));
        }
        ("done", choice.label.clone(), merged_actions, combined)
    } else {
        let status = if prior_actions.is_empty() { "cancelled" } else { "done" };
        (status, "不修改".into(), prior_actions.clone(), prior_blob)
    };
    let message = if index.is_none() {
        if prior_actions.is_empty() {
            "已取消，没有修改计划。".into()
        } else {
            "已取消待确认项，前面已执行的改动保留。".into()
        }
    } else {
        actions
            .iter()
            .map(|a| a.summary.as_str())
            .collect::<Vec<_>>()
            .join("\n")
    };
    tx.execute("DELETE FROM agent_confirmations WHERE run_id=?1", [run_id])
        .map_err(|e| e.to_string())?;
    if index.is_some() || !is_stale {
        store::append_message(&tx, thread, Some(run_id), &ChatMessage::user(answer), None)?;
        store::append_message(&tx, thread, Some(run_id), &ChatMessage::assistant(&message), None)?;
    }
    store::touch_thread(&tx, thread, None)?;
    let result = store::finish_run(
        &tx,
        run_id,
        status,
        &message,
        &actions,
        (!blob.is_empty()).then_some(blob.as_slice()),
        run.tokens_in,
        run.tokens_out,
        None,
    )?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(result)
}
