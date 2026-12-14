//! Tool registry: the agent's hands on the planning domain.
//!
//! IDs are shown to the model as 8-char prefixes and resolved back here, which
//! keeps prompts small and stops the model from inventing UUIDs.

use chrono::{Datelike, Duration};
use rusqlite::{params, Connection};
use serde_json::{json, Value};

use super::llm::ToolSpec;
use crate::db::{parse_date, today_date_by_settings, week_start_of, ymd};
use crate::domain::planning::{
    complete_task_ex, defer_or_drop_task, find_or_create_section_by_name, get_goal_by_id, get_section_by_id,
    get_task_by_id, list_sections, list_tasks_active_on, query_tasks, save_goal_spec, set_day_feeling, upsert_goal,
    upsert_task,
};
use crate::domain::routines::{cadence_label, curriculum_progress, effort_of, list_routines, priority_of, sanitize_spec};
use crate::domain::scheduler::{build_draft, plan_day, PlanOptions};
use crate::domain::{budget, memory, reviews, timelog};
use crate::models::{Cadence, CmdResult, GoalInput, MemoryInput, PlaybookStep, ReviewPolicy, TaskInput};

#[derive(Debug, Clone)]
pub struct ToolOutput {
    /// One short line for the UI ("✅ 完成「BBC 精听」+20 🪙").
    pub summary: String,
    /// Compact JSON returned to the model.
    pub data: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolSet {
    All,
    ReadOnly,
    MemoryOnly,
    None,
}

pub fn short(id: &str) -> String {
    id.chars().take(8).collect()
}

const WEEKDAY_CN: [&str; 7] = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

// ───────────────────────── argument helpers ─────────────────────────

fn s(a: &Value, k: &str) -> Option<String> {
    match a.get(k) {
        Some(Value::String(v)) if !v.trim().is_empty() => Some(v.trim().to_string()),
        Some(Value::Number(n)) => Some(n.to_string()),
        _ => None,
    }
}
fn i(a: &Value, k: &str) -> Option<i64> {
    match a.get(k) {
        Some(Value::Number(n)) => n.as_i64().or_else(|| n.as_f64().map(|f| f.round() as i64)),
        Some(Value::String(v)) => v.trim().trim_end_matches("分钟").trim_end_matches('m').trim().parse().ok(),
        _ => None,
    }
}
fn b(a: &Value, k: &str) -> Option<bool> {
    match a.get(k) {
        Some(Value::Bool(v)) => Some(*v),
        Some(Value::String(v)) => match v.as_str() {
            "true" | "yes" | "1" => Some(true),
            "false" | "no" | "0" => Some(false),
            _ => None,
        },
        _ => None,
    }
}
fn strs(a: &Value, k: &str) -> Vec<String> {
    a.get(k)
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect())
        .unwrap_or_default()
}
fn req_s(a: &Value, k: &str) -> CmdResult<String> {
    s(a, k).ok_or_else(|| format!("缺少参数 {k}"))
}

/// Accepts a full UUID or a unique 4+ char prefix.
pub fn resolve_id(conn: &Connection, table: &str, raw: &str) -> CmdResult<String> {
    let raw = raw.trim().trim_matches(|c| c == '[' || c == ']' || c == '#');
    if raw.len() < 4 {
        return Err(format!("id「{raw}」太短"));
    }
    let mut stmt = conn
        .prepare(&format!("SELECT id FROM {table} WHERE id LIKE ?1 || '%' AND deleted_at IS NULL LIMIT 3"))
        .map_err(|e| e.to_string())?;
    let ids: Vec<String> = stmt
        .query_map(params![raw], |r| r.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    match ids.len() {
        1 => Ok(ids[0].clone()),
        0 => Err(format!("找不到 id 为「{raw}」的记录（{table}），请先用查询工具确认")),
        _ => Err(format!("id「{raw}」不唯一，请给更长的 id")),
    }
}

fn date_arg(conn: &Connection, a: &Value, k: &str) -> CmdResult<String> {
    match s(a, k) {
        Some(v) => {
            let t = v.as_str();
            let today = today_date_by_settings(conn)?;
            let d = match t {
                "today" | "今天" => today,
                "tomorrow" | "明天" => today + Duration::days(1),
                "yesterday" | "昨天" => today - Duration::days(1),
                _ => parse_date(t)?,
            };
            Ok(ymd(d))
        }
        None => Ok(ymd(today_date_by_settings(conn)?)),
    }
}

fn section_arg(conn: &Connection, a: &Value) -> CmdResult<Option<String>> {
    let Some(raw) = s(a, "section") else { return Ok(None) };
    if raw.len() >= 8 {
        if let Ok(id) = resolve_id(conn, "sections", &raw) {
            return Ok(Some(id));
        }
    }
    Ok(Some(find_or_create_section_by_name(conn, &raw)?.0.id))
}

fn section_name(conn: &Connection, id: &str) -> String {
    get_section_by_id(conn, id).ok().flatten().map(|s| s.name).unwrap_or_else(|| "未分类".into())
}

fn fmt_min(m: i64) -> String {
    if m < 60 {
        format!("{m} 分钟")
    } else if m % 60 == 0 {
        format!("{} 小时", m / 60)
    } else {
        format!("{}h{}m", m / 60, m % 60)
    }
}

// ───────────────────────── specs ─────────────────────────

fn obj(props: Value, required: &[&str]) -> Value {
    json!({ "type": "object", "properties": props, "required": required })
}

struct Def {
    name: &'static str,
    desc: &'static str,
    schema: Value,
    mutating: bool,
    memory: bool,
}

fn defs() -> Vec<Def> {
    let id = |d: &str| json!({ "type": "string", "description": d });
    let date = |d: &str| json!({ "type": "string", "description": format!("{d}（YYYY-MM-DD，或 today/tomorrow）") });
    vec![
        Def {
            name: "ask_checkin",
            desc: "有多个可能目标或本次内容可能替代原任务时，展示选择卡。只传今日待办 ID，title 填实际做的内容，replace 表示可能改做了另一项。单独调用，等待用户点选。",
            schema: obj(json!({
                "title": { "type": "string" },
                "task_ids": { "type": "array", "items": { "type": "string" }, "minItems": 1 },
                "replace": { "type": "boolean" }
            }), &["title", "task_ids", "replace"]),
            mutating: false, memory: false,
        },
        Def { name: "get_day", desc: "查看某天的全部任务（含跨天任务）、容量、已排时长、复习积压。用户提到「今天/明天的计划」时先调用。", schema: obj(json!({ "date": date("日期，默认今天") }), &[]), mutating: false, memory: false },
        Def { name: "list_routines", desc: "列出所有常规计划（routine）：节奏、时长范围、本周预算执行情况、课程进度、替代项。修改或记时间前用它拿 routine id。", schema: obj(json!({}), &[]), mutating: false, memory: false },
        Def { name: "get_week_budget", desc: "查看某周每个预算型常规的目标/已完成/剩余、结转余额、暂停或替代原因，以及上周整体完成率。", schema: obj(json!({ "date": date("该周内任意一天，默认今天") }), &[]), mutating: false, memory: false },
        Def { name: "get_history", desc: "最近 N 天的执行情况：每天计划/完成数量与分钟、体感；各常规近 7/28 天投入。用于判断节奏与偏好。", schema: obj(json!({ "days": { "type": "integer", "description": "回看天数，默认 7，最多 28" } }), &[]), mutating: false, memory: false },
        Def { name: "search_tasks", desc: "按标题模糊搜索任务（前后若干天）。用户说完成了某事但今天列表里没有时用。", schema: obj(json!({ "query": { "type": "string" }, "days_back": { "type": "integer" }, "days_forward": { "type": "integer" } }), &["query"]), mutating: false, memory: false },
        Def { name: "list_reviews", desc: "查看某天到期的复习卡片和未来 7 天的复习。", schema: obj(json!({ "date": date("默认今天") }), &[]), mutating: false, memory: false },
        Def { name: "preview_day_plan", desc: "用排程引擎预演某天的计划（不写入），返回条目、理由、被跳过的项和容量。可指定精力或可用分钟数。", schema: obj(json!({ "date": date("默认今天"), "energy": { "type": "string", "enum": ["low", "normal", "high"] }, "capacity_minutes": { "type": "integer", "description": "当天可用专注分钟数（覆盖设置）" } }), &[]), mutating: false, memory: false },
        Def { name: "search_memory", desc: "检索长期记忆（偏好、约束、目标、规律）。", schema: obj(json!({ "query": { "type": "string" } }), &[]), mutating: false, memory: true },

        Def { name: "complete_task", desc: "把任务标记为完成。实际用时填 actual_minutes。新标日只看一部分时用 completed_parts 记录看完的视频数，不从时长推断。", schema: obj(json!({ "task_id": id("任务 id"), "actual_minutes": { "type": "integer" }, "completed_parts": { "type": "integer", "minimum": 1 }, "note": { "type": "string", "description": "收获/备注，会出现在复习卡上" }, "make_review": { "type": "boolean", "description": "用户选择加入复习时设为 true" } }), &["task_id"]), mutating: true, memory: false },
        Def { name: "uncomplete_task", desc: "撤回任务的完成状态。", schema: obj(json!({ "task_id": id("任务 id") }), &["task_id"]), mutating: true, memory: false },
        Def { name: "log_time", desc: "给某个常规计划记一笔实际投入（不对应具体任务时用，例如「今天额外听了 2 小时王陆」）。会计入周预算和透支结转。", schema: obj(json!({ "routine_id": id("常规 id"), "minutes": { "type": "integer" }, "date": date("默认今天"), "note": { "type": "string" } }), &["routine_id", "minutes"]), mutating: true, memory: false },
        Def { name: "add_task", desc: "新增任务。跨 2–3 天的任务设置 due_date（多日窗口）。计划外已经做完的事设 done=true 并给 actual_minutes。tier: core=主线(每天≤3) / routine=常规 / bonus=余力。slot: focus=需要整块时间, fragment=碎片时间。", schema: obj(json!({ "title": { "type": "string" }, "date": date("开始日期，默认今天"), "due_date": date("多日任务的最后一天"), "section": { "type": "string", "description": "板块名（如 英语/日语/科研）或 id" }, "routine_id": id("关联的常规 id（可选）"), "tier": { "type": "string", "enum": ["core", "routine", "bonus"] }, "est_minutes": { "type": "integer" }, "slot": { "type": "string", "enum": ["focus", "fragment"] }, "steps": { "type": "array", "items": { "type": "string" } }, "note": { "type": "string" }, "done": { "type": "boolean" }, "actual_minutes": { "type": "integer" } }), &["title"]), mutating: true, memory: false },
        Def { name: "update_task", desc: "修改任务（标题、日期、多日窗口、时长、层级、备注、时段）。", schema: obj(json!({ "task_id": id("任务 id"), "title": { "type": "string" }, "date": date("开始日期"), "due_date": date("多日窗口最后一天；传 none 取消"), "est_minutes": { "type": "integer" }, "tier": { "type": "string", "enum": ["core", "routine", "bonus"] }, "slot": { "type": "string", "enum": ["focus", "fragment"] }, "note": { "type": "string" } }), &["task_id"]), mutating: true, memory: false },
        Def { name: "move_or_drop_task", desc: "把任务挪到另一天，或放弃（drop）。", schema: obj(json!({ "task_id": id("任务 id"), "action": { "type": "string", "enum": ["move", "drop"] }, "to_date": date("move 的目标日期"), "reason": { "type": "string" } }), &["task_id", "action"]), mutating: true, memory: false },
        Def { name: "apply_day_plan", desc: "用排程引擎重排某天并写入（只会改动引擎生成且未被用户改过的任务）。用户说「今天只有 3 小时」「今天好累」时配合 capacity_minutes / energy 使用。", schema: obj(json!({ "date": date("默认今天"), "energy": { "type": "string", "enum": ["low", "normal", "high"] }, "capacity_minutes": { "type": "integer" } }), &[]), mutating: true, memory: false },
        Def { name: "upsert_routine", desc: "新建或修改常规计划（用户「临时制定 xxx 计划」时用）。cadence.type: daily / weekdays(days:1-7) / weeklyBudget(配 weekly_budget_minutes) / everyNDays(min,max) / flexible。可设起止日期做临时计划。effort: 1=被动轻松(听课) 2=普通 3=费脑(做题)。", schema: obj(json!({
            "routine_id": id("修改时填"),
            "title": { "type": "string" },
            "section": { "type": "string" },
            "est_minutes": { "type": "integer", "description": "每次默认时长" },
            "cadence": { "type": "object", "properties": { "type": { "type": "string", "enum": ["daily", "weekdays", "weeklyBudget", "everyNDays", "flexible"] }, "days": { "type": "array", "items": { "type": "integer" } }, "min": { "type": "integer" }, "max": { "type": "integer" } }, "required": ["type"] },
            "min_minutes": { "type": "integer" }, "max_minutes": { "type": "integer" },
            "weekly_budget_minutes": { "type": "integer" }, "weekly_floor_minutes": { "type": "integer" },
            "session_min_minutes": { "type": "integer" }, "session_max_minutes": { "type": "integer" },
            "effort": { "type": "integer" }, "priority": { "type": "integer", "description": "1-5" },
            "slot": { "type": "string", "enum": ["focus", "fragment"] },
            "steps": { "type": "array", "items": { "type": "string" } },
            "notes": { "type": "string" },
            "start_date": date("开始"), "end_date": date("结束（临时计划）"),
            "review_enabled": { "type": "boolean" }, "review_hint": { "type": "string" }, "review_minutes": { "type": "integer" }
        }), &["title"]), mutating: true, memory: false },
        Def { name: "pause_routine", desc: "暂停常规计划到某天（含当天）；until_date 不填表示恢复。", schema: obj(json!({ "routine_id": id("常规 id"), "until_date": date("暂停到"), "reason": { "type": "string" } }), &["routine_id"]), mutating: true, memory: false },
        Def { name: "set_week_target", desc: "手动设定某个预算型常规在某周的目标分钟（覆盖自动结转），必须给理由。0 表示本周暂停。", schema: obj(json!({ "routine_id": id("常规 id"), "target_minutes": { "type": "integer" }, "reason": { "type": "string" }, "date": date("该周任意一天，默认本周") }), &["routine_id", "target_minutes", "reason"]), mutating: true, memory: false },
        Def { name: "set_curriculum_position", desc: "调整课程进度：计数型课程设置下一课 counter_next（及视频 part_next）；列表型课程把某些条目标为已完成/未完成。", schema: obj(json!({ "routine_id": id("常规 id"), "counter_next": { "type": "integer" }, "part_next": { "type": "integer" }, "mark_done": { "type": "array", "items": { "type": "string" } }, "mark_undone": { "type": "array", "items": { "type": "string" } } }), &["routine_id"]), mutating: true, memory: false },
        Def { name: "add_review", desc: "手动加一张复习卡（可关联任务）。", schema: obj(json!({ "title": { "type": "string" }, "content": { "type": "string" }, "minutes": { "type": "integer" }, "first_due": date("第一次复习日期，默认明天"), "task_id": id("关联任务") }), &["title"]), mutating: true, memory: false },
        Def { name: "rate_review", desc: "记录一次复习的效果并重新排期：again=忘了 hard=模糊 good=记得 easy=秒答。", schema: obj(json!({ "review_id": id("复习卡 id"), "rating": { "type": "string", "enum": ["again", "hard", "good", "easy"] } }), &["review_id", "rating"]), mutating: true, memory: false },
        Def { name: "set_day_feeling", desc: "记录当天体感：easy 轻松 / steady 刚好 / strained 勉强 / fatigued 疲惫。", schema: obj(json!({ "feeling": { "type": "string", "enum": ["easy", "steady", "strained", "fatigued"] }, "date": date("默认今天") }), &["feeling"]), mutating: true, memory: false },
        Def { name: "remember", desc: "写入一条长期记忆（偏好 / 事实 / 规律 / 约束 / 目标），一句话、可复用；相近内容会自动合并。", schema: obj(json!({ "kind": { "type": "string", "enum": ["preference", "fact", "pattern", "constraint", "goal"] }, "content": { "type": "string" }, "importance": { "type": "integer", "description": "1-5" }, "pinned": { "type": "boolean" } }), &["kind", "content"]), mutating: true, memory: true },
        Def { name: "forget", desc: "删除一条过时或错误的长期记忆。", schema: obj(json!({ "memory_id": id("记忆 id") }), &["memory_id"]), mutating: true, memory: true },
    ]
}

pub fn specs(set: ToolSet) -> Vec<ToolSpec> {
    defs()
        .into_iter()
        .filter(|d| match set {
            ToolSet::All => true,
            ToolSet::ReadOnly => !d.mutating,
            ToolSet::MemoryOnly => d.memory,
            ToolSet::None => false,
        })
        .map(|d| ToolSpec { name: d.name.to_string(), description: d.desc.to_string(), parameters: d.schema })
        .collect()
}

pub fn is_mutating(name: &str) -> bool {
    defs().iter().any(|d| d.name == name && d.mutating)
}

pub fn is_allowed(set: ToolSet, name: &str) -> bool {
    specs(set).iter().any(|s| s.name == name)
}

// ───────────────────────── execution ─────────────────────────

pub fn execute(conn: &Connection, name: &str, raw_args: &str) -> CmdResult<ToolOutput> {
    let a: Value = if raw_args.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(raw_args).map_err(|e| format!("参数不是合法 JSON：{e}"))?
    };
    match name {
        "get_day" => get_day(conn, &a),
        "list_routines" => list_routines_tool(conn),
        "get_week_budget" => get_week_budget(conn, &a),
        "get_history" => get_history(conn, &a),
        "search_tasks" => search_tasks(conn, &a),
        "list_reviews" => list_reviews(conn, &a),
        "preview_day_plan" => preview_day_plan(conn, &a),
        "search_memory" => search_memory(conn, &a),
        "complete_task" => complete_task(conn, &a),
        "uncomplete_task" => uncomplete_task(conn, &a),
        "log_time" => log_time(conn, &a),
        "add_task" => add_task(conn, &a),
        "update_task" => update_task(conn, &a),
        "move_or_drop_task" => move_or_drop(conn, &a),
        "apply_day_plan" => apply_day_plan(conn, &a),
        "upsert_routine" => upsert_routine(conn, &a),
        "pause_routine" => pause_routine(conn, &a),
        "set_week_target" => set_week_target(conn, &a),
        "set_curriculum_position" => set_curriculum_position(conn, &a),
        "add_review" => add_review(conn, &a),
        "rate_review" => rate_review(conn, &a),
        "set_day_feeling" => set_feeling(conn, &a),
        "remember" => remember(conn, &a),
        "forget" => forget(conn, &a),
        other => Err(format!("未知工具：{other}")),
    }
}

pub fn task_json(conn: &Connection, t: &crate::models::TaskItem) -> Value {
    let mut v = json!({
        "id": short(&t.id),
        "title": t.title,
        "tier": t.tier,
        "status": t.status,
        "est": t.est_minutes,
        "section": section_name(conn, &t.section_id),
    });
    if let Some(a) = t.actual_minutes {
        v["actual"] = json!(a);
    }
    if t.slot == "fragment" {
        v["slot"] = json!("fragment");
    }
    if let Some(g) = &t.goal_id {
        v["routineId"] = json!(short(g));
    }
    if let Some(due) = &t.due_date {
        v["window"] = json!(format!("{} ~ {}", t.plan_date, due));
    } else {
        v["date"] = json!(t.plan_date);
    }
    if let Some(k) = t.meta.get("curriculumKey") {
        v["curriculum"] = k.clone();
    }
    if t.source == "auto" {
        v["auto"] = json!(true);
    }
    v
}

fn get_day(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let d = parse_date(&date)?;
    let tasks = list_tasks_active_on(conn, &date)?;
    let settings = crate::db::get_app_settings(conn)?;
    let plan = crate::domain::planning::get_day_plan_optional(conn, &date)?;
    let cap = plan.as_ref().and_then(|p| p.capacity_minutes)
        .unwrap_or_else(|| settings.capacity_for_weekday(d.weekday().number_from_monday()));
    let effort = timelog::daily_effort(conn, &date)?;
    let focus = effort.focus + tasks.iter().filter(|t| t.status == "pending" && t.slot != "fragment" && t.tier != "bonus")
        .map(|t| crate::domain::scheduler::day_share(t, d)).sum::<i64>();
    let list: Vec<Value> = tasks.iter().filter(|t| t.status == "pending" || t.status == "done").map(|t| task_json(conn, t)).collect();
    let done = tasks.iter().filter(|t| t.status == "done").count();
    Ok(ToolOutput {
        summary: format!("查看 {date} 的计划（{}/{} 完成）", done, list.len()),
        data: json!({
            "date": date,
            "weekday": WEEKDAY_CN[(d.weekday().number_from_monday() - 1) as usize],
            "capacityMinutes": cap,
            "plannedFocusMinutes": focus,
            "doneMinutes": effort.focus,
            "effort": effort,
            "tasks": list,
            "reviewBacklog": reviews::backlog_after_plan(conn, &date)?,
            "feeling": plan.and_then(|p| p.feeling),
        }),
    })
}

fn list_routines_tool(conn: &Connection) -> CmdResult<ToolOutput> {
    let today = today_date_by_settings(conn)?;
    let ov = budget::week_overview(conn, today)?;
    let mut out = Vec::new();
    for g in list_routines(conn)? {
        let mut v = json!({
            "id": short(&g.id),
            "title": g.title,
            "section": section_name(conn, &g.section_id),
            "cadence": cadence_label(&g.spec),
            "estMinutes": g.default_est_minutes,
            "effort": effort_of(&g.spec),
            "priority": priority_of(&g.spec),
        });
        if let (Some(lo), Some(hi)) = (g.spec.min_minutes, g.spec.max_minutes) {
            v["range"] = json!(format!("{lo}-{hi}"));
        }
        if g.spec.slot == "fragment" {
            v["slot"] = json!("fragment");
        }
        if let Some(b) = ov.items.iter().find(|b| b.goal_id == g.id) {
            v["thisWeek"] = json!({ "target": b.target_minutes, "actual": b.actual_minutes, "remaining": b.remaining_minutes, "status": b.status, "reason": b.reason });
        }
        if let Some(c) = &g.spec.curriculum {
            v["curriculum"] = json!(curriculum_progress(c));
        }
        if !g.spec.substitutes.is_empty() {
            v["substitutes"] = json!(g.spec.substitutes.iter().map(|s| s.title.clone()).collect::<Vec<_>>());
        }
        if g.spec.lite.is_some() {
            v["hasLite"] = json!(true);
        }
        if let Some(p) = &g.spec.paused_until {
            v["pausedUntil"] = json!(p);
        }
        if let Some(e) = &g.spec.end_date {
            v["endDate"] = json!(e);
        }
        out.push(v);
    }
    Ok(ToolOutput { summary: format!("查看了 {} 个常规计划", out.len()), data: json!({ "routines": out }) })
}

fn get_week_budget(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let ov = budget::week_overview(conn, parse_date(&date)?)?;
    let items: Vec<Value> = ov
        .items
        .iter()
        .map(|b| json!({
            "routineId": short(&b.goal_id), "title": b.title, "base": b.base_minutes, "floor": b.floor_minutes,
            "carryIn": b.carry_in_minutes, "target": b.target_minutes, "actual": b.actual_minutes, "units": b.unit_progress,
            "remaining": b.remaining_minutes, "status": b.status, "reason": b.reason, "decidedBy": b.decided_by, "effort": b.effort
        }))
        .collect();
    Ok(ToolOutput {
        summary: format!("查看 {} 这周的预算", ov.week_start),
        data: json!({ "weekStart": ov.week_start, "items": items, "prevWeekCompletion": ov.prev_week_completion, "notes": ov.notes }),
    })
}

fn get_history(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let days = i(a, "days").unwrap_or(7).clamp(1, 28);
    let today = today_date_by_settings(conn)?;
    let mut rows = Vec::new();
    for k in (1..=days).rev() {
        let d = ymd(today - Duration::days(k));
        let (planned, done, pmin, dmin): (i64, i64, i64, i64) = conn
            .query_row(
                "SELECT COUNT(1), (SELECT COUNT(*) FROM tasks WHERE done_date=?1 AND deleted_at IS NULL AND status='done'),
                        COALESCE(SUM(est_minutes), 0), (SELECT COALESCE(SUM(minutes),0) FROM time_logs WHERE log_date=?1 AND deleted_at IS NULL)
                 FROM tasks WHERE plan_date = ?1 AND deleted_at IS NULL AND status IN ('pending','done','dropped','deferred')",
                params![d],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .map_err(|e| e.to_string())?;
        let feeling = crate::domain::planning::get_day_plan_optional(conn, &d)?.and_then(|p| p.feeling);
        if planned > 0 || dmin > 0 || done > 0 || feeling.is_some() {
            rows.push(json!({ "date": d, "planned": planned, "done": done, "plannedMin": pmin, "doneMin": dmin, "feeling": feeling }));
        }
    }
    let mut per_routine = Vec::new();
    let t = ymd(today);
    for g in list_routines(conn)? {
        let w = timelog::sum_for_goal(conn, &g.id, &ymd(today - Duration::days(7)), &t)?;
        let m = timelog::sum_for_goal(conn, &g.id, &ymd(today - Duration::days(28)), &t)?;
        if w > 0 || m > 0 {
            per_routine.push(json!({ "routineId": short(&g.id), "title": g.title, "last7": w, "last28": m }));
        }
    }
    Ok(ToolOutput { summary: format!("回看了最近 {days} 天"), data: json!({ "days": rows, "routines": per_routine }) })
}

fn search_tasks(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let q = req_s(a, "query")?.to_lowercase();
    let today = today_date_by_settings(conn)?;
    let lo = ymd(today - Duration::days(i(a, "days_back").unwrap_or(14).clamp(0, 90)));
    let hi = ymd(today + Duration::days(i(a, "days_forward").unwrap_or(7).clamp(0, 90)));
    let all = query_tasks(conn, "plan_date >= ?1 AND plan_date <= ?2", &[&lo, &hi])?;
    let words: Vec<String> = q.split_whitespace().map(str::to_string).collect();
    let mut hits: Vec<_> = all
        .iter()
        .filter(|t| {
            let title = t.title.to_lowercase();
            title.contains(&q) || (!words.is_empty() && words.iter().all(|w| title.contains(w)))
        })
        .collect();
    hits.sort_by(|x, y| y.plan_date.cmp(&x.plan_date));
    let list: Vec<Value> = hits.iter().take(15).map(|t| task_json(conn, t)).collect();
    Ok(ToolOutput { summary: format!("搜索「{q}」找到 {} 条", list.len()), data: json!({ "tasks": list }) })
}

fn list_reviews(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let q = reviews::list_queue(conn, &date)?;
    let f = |r: &crate::models::ReviewItem| json!({ "id": short(&r.id), "title": r.title, "due": r.next_due_date, "stage": r.stage, "minutes": r.suggested_minutes, "lapses": r.lapses });
    Ok(ToolOutput {
        summary: format!("{} 条复习到期", q.due.len()),
        data: json!({ "due": q.due.iter().map(f).collect::<Vec<_>>(), "upcoming": q.upcoming.iter().take(10).map(f).collect::<Vec<_>>(), "totalActive": q.total_active }),
    })
}

fn plan_opts(a: &Value) -> PlanOptions {
    PlanOptions { energy: s(a, "energy"), capacity_override: i(a, "capacity_minutes").map(|m| m.clamp(0, 24 * 60)) }
}

fn draft_json(d: &crate::models::DayPlanDraft) -> Value {
    json!({
        "date": d.date,
        "capacity": d.capacity_minutes,
        "focusMinutes": d.focus_minutes,
        "fragmentMinutes": d.fragment_minutes,
        "fixedFocusMinutes": d.fixed_focus_minutes,
        "energy": d.energy,
        "items": d.items.iter().map(|it| json!({ "title": it.title, "est": it.est_minutes, "tier": it.tier, "slot": it.slot, "reason": it.reason, "window": it.due_date })).collect::<Vec<_>>(),
        "skipped": d.skipped,
        "notes": d.notes,
        "reviewBacklog": d.review_backlog,
    })
}

fn preview_day_plan(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let d = build_draft(conn, &date, &plan_opts(a))?;
    Ok(ToolOutput { summary: format!("预演 {date}：{} 项，专注 {}", d.items.len(), fmt_min(d.focus_minutes)), data: draft_json(&d) })
}

fn search_memory(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let q = s(a, "query").unwrap_or_default();
    let mems = memory::context_memories(conn, &q, 2400)?;
    let list: Vec<Value> = mems.iter().map(|m| json!({ "id": short(&m.id), "kind": m.kind, "content": m.content, "pinned": m.pinned })).collect();
    Ok(ToolOutput { summary: format!("翻了翻记忆（{} 条）", list.len()), data: json!({ "memories": list }) })
}

pub(super) fn completion_details(a: &Value) -> (Option<String>, Option<bool>) {
    (s(a, "note"), b(a, "make_review"))
}

fn complete_task(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "tasks", &req_s(a, "task_id")?)?;
    let (note, make_review) = completion_details(a);
    let res = crate::domain::planning::complete_session(conn, &id, true, note,
        i(a, "actual_minutes"), make_review, i(a, "completed_parts"))?;
    let mut summary = format!("✅ 完成「{}」", res.task.title);
    if let Some(m) = res.task.actual_minutes {
        summary.push_str(&format!(" · {}", fmt_min(m)));
    }
    if res.awarded_points > 0.0 {
        summary.push_str(&format!(" · +{} 🪙", res.awarded_points));
    }
    if res.review_item.is_some() {
        summary.push_str(" · 已加入复习");
    }
    Ok(ToolOutput {
        summary,
        data: json!({
            "ok": true, "task": task_json(conn, &res.task), "coins": res.awarded_points, "coinBalance": res.coin_balance,
            "allCoreDone": res.all_core_done, "reviewCard": res.review_item.map(|r| json!({ "id": short(&r.id), "firstDue": r.next_due_date })),
            "sticker": res.sticker.map(|s| format!("{} {}", s.emoji, s.name)),
        }),
    })
}

fn uncomplete_task(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "tasks", &req_s(a, "task_id")?)?;
    let res = complete_task_ex(conn, &id, false, None, None, None)?;
    Ok(ToolOutput { summary: format!("↩️ 撤回「{}」的完成", res.task.title), data: json!({ "ok": true, "task": task_json(conn, &res.task) }) })
}

fn log_time(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let gid = resolve_id(conn, "goals", &req_s(a, "routine_id")?)?;
    let goal = get_goal_by_id(conn, &gid)?.ok_or_else(|| "常规不存在".to_string())?;
    let minutes = i(a, "minutes").ok_or_else(|| "缺少 minutes".to_string())?;
    let date = date_arg(conn, a, "date")?;
    timelog::insert_log(conn, &date, Some(&gid), Some(&goal.section_id), None, minutes, s(a, "note").as_deref(), "agent")?;
    let ov = budget::week_overview(conn, parse_date(&date)?)?;
    let week = ov.items.iter().find(|b| b.goal_id == gid).map(|b| {
        json!({ "target": b.target_minutes, "actual": b.actual_minutes, "remaining": b.remaining_minutes, "overBy": (b.actual_minutes - b.target_minutes).max(0) })
    });
    Ok(ToolOutput {
        summary: format!("⏱️ 给「{}」记了 {}", goal.title, fmt_min(minutes)),
        data: json!({ "ok": true, "routine": goal.title, "date": date, "minutes": minutes, "thisWeek": week }),
    })
}

fn add_task(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let title = req_s(a, "title")?;
    let date = date_arg(conn, a, "date")?;
    let due = match s(a, "due_date") {
        Some(_) => Some(date_arg(conn, a, "due_date")?),
        None => None,
    };
    let routine = match s(a, "routine_id") {
        Some(r) => get_goal_by_id(conn, &resolve_id(conn, "goals", &r)?)?,
        None => None,
    };
    let section_id = match section_arg(conn, a)? {
        Some(sid) => sid,
        None => match &routine {
            Some(g) => g.section_id.clone(),
            None => list_sections(conn, false)?.first().map(|s| s.id.clone()).ok_or_else(|| "还没有任何板块".to_string())?,
        },
    };
    let sec = get_section_by_id(conn, &section_id)?;
    let est = i(a, "est_minutes")
        .or_else(|| routine.as_ref().map(|g| g.default_est_minutes))
        .or_else(|| sec.as_ref().map(|s| s.default_est_minutes))
        .unwrap_or(30);
    let points = routine.as_ref().map(|g| g.default_points).or_else(|| sec.as_ref().map(|s| s.default_points)).unwrap_or(10.0);
    let steps: Vec<PlaybookStep> = strs(a, "steps")
        .into_iter()
        .map(|t| PlaybookStep { id: String::new(), title: t, est_minutes: None, done: false })
        .collect();
    let t = upsert_task(
        conn,
        TaskInput {
            id: None,
            plan_date: date.clone(),
            goal_id: routine.as_ref().map(|g| g.id.clone()),
            section_id,
            tier: s(a, "tier").unwrap_or_else(|| "routine".into()),
            title: title.clone(),
            est_minutes: est,
            points,
            steps,
            note: s(a, "note"),
            sort_order: None,
            due_date: due.clone(),
            slot: s(a, "slot"),
            source: Some("agent".into()),
            meta: None,
        },
    )?;
    let mut summary = match &due {
        Some(dd) => format!("🗓️ 新增多日任务「{title}」{date} ~ {dd}"),
        None => format!("➕ 新增「{title}」（{date}，{}）", fmt_min(est)),
    };
    let mut task = t.clone();
    if b(a, "done").unwrap_or(false) {
        let res = complete_task_ex(conn, &t.id, true, None, i(a, "actual_minutes"), None)?;
        task = res.task;
        summary = format!("✅ 记录计划外完成「{title}」");
    }
    Ok(ToolOutput { summary, data: json!({ "ok": true, "task": task_json(conn, &task) }) })
}

fn update_task(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "tasks", &req_s(a, "task_id")?)?;
    let t = get_task_by_id(conn, &id)?.ok_or_else(|| "任务不存在".to_string())?;
    let plan_date = if s(a, "date").is_some() { date_arg(conn, a, "date")? } else { t.plan_date.clone() };
    let due = match s(a, "due_date").as_deref() {
        Some("none") | Some("null") => None,
        Some(_) => Some(date_arg(conn, a, "due_date")?),
        None => t.due_date.clone(),
    };
    let updated = upsert_task(
        conn,
        TaskInput {
            id: Some(id.clone()),
            plan_date,
            goal_id: t.goal_id.clone(),
            section_id: t.section_id.clone(),
            tier: s(a, "tier").unwrap_or(t.tier.clone()),
            title: s(a, "title").unwrap_or(t.title.clone()),
            est_minutes: i(a, "est_minutes").unwrap_or(t.est_minutes),
            points: t.points,
            steps: t.steps.clone(),
            note: s(a, "note").or(t.note.clone()),
            sort_order: Some(t.sort_order),
            due_date: due,
            slot: Some(s(a, "slot").unwrap_or(t.slot.clone())),
            source: None,
            meta: None,
        },
    )?;
    Ok(ToolOutput { summary: format!("✏️ 修改了「{}」", updated.title), data: json!({ "ok": true, "task": task_json(conn, &updated) }) })
}

fn move_or_drop(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "tasks", &req_s(a, "task_id")?)?;
    let t = get_task_by_id(conn, &id)?.ok_or_else(|| "任务不存在".to_string())?;
    let reason = s(a, "reason");
    match req_s(a, "action")?.as_str() {
        "move" => {
            let to = date_arg(conn, a, "to_date")?;
            defer_or_drop_task(conn, &id, "move_to_date", Some(&to), reason.as_deref())?;
            // moving pins scheduler tasks so they don't vanish on re-plan
            conn.execute("UPDATE tasks SET user_touched = 1 WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
            Ok(ToolOutput { summary: format!("📦 「{}」挪到 {to}", t.title), data: json!({ "ok": true, "movedTo": to }) })
        }
        _ => {
            defer_or_drop_task(conn, &id, "drop", None, reason.as_deref())?;
            Ok(ToolOutput { summary: format!("🗑️ 放下了「{}」", t.title), data: json!({ "ok": true, "dropped": t.title }) })
        }
    }
}

fn apply_day_plan(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let res = plan_day(conn, &date, &plan_opts(a))?;
    Ok(ToolOutput {
        summary: format!("🧩 重排 {date}：新增 {} · 更新 {} · 移除 {}", res.created, res.updated, res.removed),
        data: json!({ "ok": true, "created": res.created, "updated": res.updated, "removed": res.removed, "kept": res.kept, "plan": draft_json(&res.draft) }),
    })
}

fn upsert_routine(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let existing = match s(a, "routine_id") {
        Some(r) => Some(get_goal_by_id(conn, &resolve_id(conn, "goals", &r)?)?.ok_or_else(|| "常规不存在".to_string())?),
        None => None,
    };
    let title = s(a, "title").or_else(|| existing.as_ref().map(|g| g.title.clone())).ok_or_else(|| "缺少 title".to_string())?;
    let section_id = match section_arg(conn, a)? {
        Some(sid) => sid,
        None => match &existing {
            Some(g) => g.section_id.clone(),
            None => list_sections(conn, false)?.first().map(|s| s.id.clone()).ok_or_else(|| "还没有任何板块".to_string())?,
        },
    };
    let mut spec = existing.as_ref().map(|g| g.spec.clone()).unwrap_or_default();
    if let Some(c) = a.get("cadence") {
        spec.cadence = match c.get("type").and_then(|v| v.as_str()).unwrap_or("flexible") {
            "daily" => Cadence::Daily,
            "weekdays" => Cadence::Weekdays {
                days: c.get("days").and_then(|v| v.as_array()).map(|arr| arr.iter().filter_map(|x| x.as_u64().map(|n| n as u8)).collect()).unwrap_or_default(),
            },
            "weeklyBudget" => Cadence::WeeklyBudget,
            "everyNDays" => Cadence::EveryNDays {
                min: c.get("min").and_then(|v| v.as_i64()).unwrap_or(2),
                max: c.get("max").and_then(|v| v.as_i64()).unwrap_or(3),
            },
            _ => Cadence::Flexible,
        };
    }
    macro_rules! opt_i {
        ($field:ident, $key:expr) => {
            if let Some(v) = i(a, $key) {
                spec.$field = Some(v);
            }
        };
    }
    opt_i!(min_minutes, "min_minutes");
    opt_i!(max_minutes, "max_minutes");
    opt_i!(weekly_budget_minutes, "weekly_budget_minutes");
    opt_i!(weekly_floor_minutes, "weekly_floor_minutes");
    opt_i!(session_min_minutes, "session_min_minutes");
    opt_i!(session_max_minutes, "session_max_minutes");
    if let Some(v) = i(a, "effort") {
        spec.effort = v.clamp(1, 3) as u8;
    }
    if let Some(v) = i(a, "priority") {
        spec.priority = v.clamp(1, 5) as u8;
    }
    if let Some(v) = s(a, "slot") {
        spec.slot = v;
    }
    if s(a, "start_date").is_some() {
        spec.start_date = Some(date_arg(conn, a, "start_date")?);
    }
    if s(a, "end_date").is_some() {
        spec.end_date = Some(date_arg(conn, a, "end_date")?);
    }
    if let Some(en) = b(a, "review_enabled") {
        spec.review = ReviewPolicy { enabled: en, minutes: i(a, "review_minutes").or(spec.review.minutes), hint: s(a, "review_hint").unwrap_or(spec.review.hint.clone()) };
    }
    if matches!(spec.cadence, Cadence::WeeklyBudget) && spec.weekly_budget_minutes.is_none() {
        return Err("weeklyBudget 节奏需要 weekly_budget_minutes".to_string());
    }
    let steps_in = strs(a, "steps");
    let steps: Vec<PlaybookStep> = if steps_in.is_empty() {
        existing.as_ref().map(|g| g.playbook_steps.clone()).unwrap_or_default()
    } else {
        steps_in.into_iter().map(|t| PlaybookStep { id: String::new(), title: t, est_minutes: None, done: false }).collect()
    };
    let est = i(a, "est_minutes").or_else(|| existing.as_ref().map(|g| g.default_est_minutes)).unwrap_or(30);
    let sec = get_section_by_id(conn, &section_id)?;
    let goal = upsert_goal(
        conn,
        GoalInput {
            id: existing.as_ref().map(|g| g.id.clone()),
            title: title.clone(),
            kind: "routine".into(),
            section_id,
            deadline_date: existing.as_ref().and_then(|g| g.deadline_date.clone()),
            default_est_minutes: est,
            default_points: existing.as_ref().map(|g| g.default_points).or_else(|| sec.map(|s| s.default_points)).unwrap_or(15.0),
            playbook_steps: steps,
            notes: s(a, "notes").or_else(|| existing.as_ref().map(|g| g.notes.clone())).unwrap_or_default(),
            is_archived: Some(false),
            sort_order: None,
            spec: Some(sanitize_spec(spec)),
        },
    )?;
    Ok(ToolOutput {
        summary: format!("{} 常规「{}」· {}", if existing.is_some() { "🛠️ 更新" } else { "🌱 新建" }, goal.title, cadence_label(&goal.spec)),
        data: json!({ "ok": true, "routineId": short(&goal.id), "title": goal.title, "cadence": cadence_label(&goal.spec), "hint": "如果要立刻出现在今天的计划里，可以再调用 apply_day_plan" }),
    })
}

fn pause_routine(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let gid = resolve_id(conn, "goals", &req_s(a, "routine_id")?)?;
    let g = get_goal_by_id(conn, &gid)?.ok_or_else(|| "常规不存在".to_string())?;
    let mut spec = g.spec.clone();
    spec.paused_until = match s(a, "until_date") {
        Some(_) => Some(date_arg(conn, a, "until_date")?),
        None => None,
    };
    save_goal_spec(conn, &gid, &spec)?;
    let summary = match &spec.paused_until {
        Some(u) => format!("⏸️ 「{}」暂停到 {u}", g.title),
        None => format!("▶️ 恢复「{}」", g.title),
    };
    Ok(ToolOutput { summary, data: json!({ "ok": true, "pausedUntil": spec.paused_until }) })
}

fn set_week_target(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let gid = resolve_id(conn, "goals", &req_s(a, "routine_id")?)?;
    let date = date_arg(conn, a, "date")?;
    let target = i(a, "target_minutes").ok_or_else(|| "缺少 target_minutes".to_string())?;
    let reason = req_s(a, "reason")?;
    let row = budget::set_week_target(conn, &gid, &date, target, &reason, "agent")?;
    let g = get_goal_by_id(conn, &gid)?.map(|g| g.title).unwrap_or_default();
    Ok(ToolOutput {
        summary: format!("🎯 「{g}」{} 这周目标 → {}", row.week_start, fmt_min(row.target_minutes)),
        data: json!({ "ok": true, "weekStart": row.week_start, "target": row.target_minutes, "status": row.status }),
    })
}

fn set_curriculum_position(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let gid = resolve_id(conn, "goals", &req_s(a, "routine_id")?)?;
    let g = get_goal_by_id(conn, &gid)?.ok_or_else(|| "常规不存在".to_string())?;
    let mut spec = g.spec.clone();
    let c = spec.curriculum.as_mut().ok_or_else(|| "这个常规没有课程进度".to_string())?;
    if let Some(n) = i(a, "counter_next") {
        c.counter_next = n.max(1);
    }
    if let Some(p) = i(a, "part_next") {
        c.counter_part_next = p.max(1);
    }
    for k in strs(a, "mark_done") {
        let key = c.items.iter().find(|it| it.key == k || it.title.contains(&k)).map(|it| it.key.clone()).unwrap_or(k);
        if !c.done_keys.contains(&key) {
            c.done_keys.push(key);
        }
    }
    for k in strs(a, "mark_undone") {
        let key = c.items.iter().find(|it| it.key == k || it.title.contains(&k)).map(|it| it.key.clone()).unwrap_or(k);
        c.done_keys.retain(|x| x != &key);
    }
    let progress = curriculum_progress(c);
    save_goal_spec(conn, &gid, &spec)?;
    Ok(ToolOutput { summary: format!("📚 「{}」进度 → {progress}", g.title), data: json!({ "ok": true, "progress": progress }) })
}

fn add_review(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let title = req_s(a, "title")?;
    let today = today_date_by_settings(conn)?;
    let first = match s(a, "first_due") {
        Some(_) => date_arg(conn, a, "first_due")?,
        None => ymd(today + Duration::days(1)),
    };
    let task = match s(a, "task_id") {
        Some(t) => get_task_by_id(conn, &resolve_id(conn, "tasks", &t)?)?,
        None => None,
    };
    let item = reviews::create_item(
        conn,
        &title,
        &s(a, "content").unwrap_or_default(),
        "",
        task.as_ref().map(|t| t.id.as_str()),
        task.as_ref().and_then(|t| t.goal_id.as_deref()),
        task.as_ref().map(|t| t.section_id.as_str()),
        task.as_ref().map(|t| t.est_minutes).unwrap_or(30),
        i(a, "minutes"),
        &ymd(today),
        &first,
    )?;
    Ok(ToolOutput { summary: format!("🔁 新复习卡「{}」（{first} 起）", item.title), data: json!({ "ok": true, "id": short(&item.id), "firstDue": first }) })
}

fn rate_review(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "review_items", &req_s(a, "review_id")?)?;
    let rating = req_s(a, "rating")?;
    let today = ymd(today_date_by_settings(conn)?);
    let item = reviews::rate_item(conn, &id, &rating, &today)?;
    // tick off today's review task for this card, if any
    let pending = query_tasks(conn, "review_item_id = ?1 AND status = 'pending' AND plan_date <= ?2", &[&id, &today])?;
    for t in pending {
        complete_task_ex(conn, &t.id, true, None, None, Some(false))?;
    }
    Ok(ToolOutput {
        summary: format!("🔁 「{}」→ 下次 {}", item.title, item.next_due_date.clone().unwrap_or_else(|| "已掌握 🎓".into())),
        data: json!({ "ok": true, "nextDue": item.next_due_date, "stage": item.stage }),
    })
}

fn set_feeling(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let f = req_s(a, "feeling")?;
    set_day_feeling(conn, &date, Some(f.clone()), false)?;
    Ok(ToolOutput { summary: format!("🌡️ {date} 体感：{f}"), data: json!({ "ok": true }) })
}

fn remember(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let m = memory::upsert_memory(
        conn,
        MemoryInput { id: None, kind: req_s(a, "kind")?, content: req_s(a, "content")?, importance: i(a, "importance"), pinned: b(a, "pinned") },
        "chat",
    )?;
    Ok(ToolOutput { summary: format!("🧠 记住了：{}", m.content), data: json!({ "ok": true, "id": short(&m.id) }) })
}

fn forget(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "memories", &req_s(a, "memory_id")?)?;
    let m = memory::get_memory(conn, &id)?.ok_or_else(|| "记忆不存在".to_string())?;
    memory::delete_memory(conn, &id)?;
    Ok(ToolOutput { summary: format!("🧹 忘掉了：{}", m.content), data: json!({ "ok": true }) })
}

/// Week label helper shared with prompts.
pub fn week_label(conn: &Connection) -> CmdResult<String> {
    let today = today_date_by_settings(conn)?;
    Ok(ymd(week_start_of(today)))
}
