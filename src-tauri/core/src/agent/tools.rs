//! Tool registry: the agent's eyes and hands on the planning domain.
//!
//! IDs are shown to the model as 8-char prefixes and resolved back here, which
//! keeps prompts small and stops the model from inventing UUIDs.

use std::collections::HashSet;

use chrono::{Datelike, Duration};
use once_cell::sync::Lazy;
use rusqlite::{params, Connection};
use serde_json::{json, Value};

use super::llm::ToolSpec;
use crate::db::{
    get_agent_state, parse_date, save_agent_state, today_date_by_settings, week_start_of, ymd,
};
use crate::domain::planning::{
    complete_task_ex, defer_or_drop_task, delete_task as delete_task_domain,
    find_or_create_section_by_name, get_goal_by_id, get_section_by_id, get_task_by_id,
    list_sections, list_tasks_active_on, query_tasks, save_goal_spec, set_day_feeling, upsert_goal,
    upsert_task,
};
use crate::domain::routines::{
    cadence_label, curriculum_progress, effort_of, list_routines, pick_curriculum, priority_of,
    sanitize_spec,
};
use crate::domain::scheduler::{build_draft, plan_day, PlanOptions};
use crate::domain::{budget, habits, memory, notes, reviews, timelog};
use crate::models::{
    Cadence, CmdResult, GoalInput, MemoryInput, PlaybookStep, ReviewPolicy, TaskInput,
};

#[derive(Debug, Clone)]
pub struct ToolOutput {
    /// One short line for the UI ("✅ 完成「BBC 精听」+20 🪙").
    pub summary: String,
    /// Compact JSON returned to the model.
    pub data: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolSet {
    /// Main chat with explicit user requests.
    All,
    /// Weekly planning cannot change app preferences.
    Planning,
    /// Subagent researcher: all read tools (no writes, no recursive subagents).
    ReadOnly,
    /// Subagent writer: all read tools + content/memory creation (no plan mutations, no recursive subagents).
    Writer,
    /// Evening reflection: memory + self-state + context read tools.
    Reflection,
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
fn s_allow_empty(a: &Value, k: &str) -> Option<String> {
    match a.get(k) {
        Some(Value::String(v)) => Some(v.trim().to_string()),
        _ => None,
    }
}
fn i(a: &Value, k: &str) -> Option<i64> {
    match a.get(k) {
        Some(Value::Number(n)) => n.as_i64().or_else(|| n.as_f64().map(|f| f.round() as i64)),
        Some(Value::String(v)) => v
            .trim()
            .trim_end_matches("分钟")
            .trim_end_matches('m')
            .trim()
            .parse()
            .ok(),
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
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default()
}
fn req_s(a: &Value, k: &str) -> CmdResult<String> {
    s(a, k).ok_or_else(|| format!("缺少参数 {k}"))
}

fn clip(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        format!("{}…", s.chars().take(max_chars).collect::<String>())
    }
}

/// Accepts a full UUID or a unique 4+ char prefix.
pub fn resolve_id(conn: &Connection, table: &str, raw: &str) -> CmdResult<String> {
    let raw = raw.trim().trim_matches(|c| c == '[' || c == ']' || c == '#');
    if raw.len() < 4 {
        return Err(format!("id「{raw}」太短"));
    }
    let mut stmt = conn
        .prepare(&format!(
            "SELECT id FROM {table} WHERE id LIKE ?1 || '%' AND deleted_at IS NULL LIMIT 3"
        ))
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
    let Some(raw) = s(a, "section") else {
        return Ok(None);
    };
    if raw.len() >= 8 {
        if let Ok(id) = resolve_id(conn, "sections", &raw) {
            return Ok(Some(id));
        }
    }
    Ok(Some(find_or_create_section_by_name(conn, &raw)?.0.id))
}

fn section_name(conn: &Connection, id: &str) -> String {
    get_section_by_id(conn, id)
        .ok()
        .flatten()
        .map(|s| s.name)
        .unwrap_or_else(|| "未分类".into())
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
    main_only: bool,
    writer_write: bool,
    reflection: bool,
}

static DEFS: Lazy<Vec<Def>> = Lazy::new(|| {
    let id = |d: &str| json!({ "type": "string", "description": d });
    let date = |d: &str| {
        json!({ "type": "string", "description": format!("{d}（YYYY-MM-DD，或 today/tomorrow/yesterday）") })
    };
    vec![
        // ── Main-only orchestration tools ──
        Def {
            name: "get_app_settings",
            desc: "查看 DailyTodo 当前桌宠、外观、动效和音效偏好。只返回可调整的偏好。",
            schema: obj(json!({}), &[]),
            mutating: false, main_only: true, writer_write: false, reflection: false,
        },
        Def {
            name: "update_app_settings",
            desc: "仅按本轮用户明确要求修改 DailyTodo 偏好。只传要改的字段。呼唤/唤出桌宠用 desktop_pet=show，隐藏用 off。桌宠窗口只在桌面版显示。可撤销。",
            schema: json!({
                "type": "object", "additionalProperties": false, "minProperties": 1,
                "properties": {
                    "desktop_pet": { "type":"string", "enum":["show","off","both","sheena","mimi"], "description":"show 显示，保留当前选择；both 显示全部；sheena/mimi 只显示第一/第二位" },
                    "pet_scale": { "type":"number", "minimum":0.55, "maximum":1.5, "multipleOf":0.05, "description":"1 是 100%，每档 5%" },
                    "pet_chatter": { "type":"string", "enum":["quiet","normal","lively"], "description":"主动搭话频率：安静、正常、活跃" },
                    "pet_figure": { "type":"string", "enum":["2d","3d"], "description":"当前角色的桌宠形象偏好，限有对应形象的角色" },
                    "theme_mode": { "type":"string", "enum":["light","dark"] },
                    "sound_volume": { "type":"integer", "minimum":0, "maximum":100, "description":"软件音效音量，0 静音" },
                    "surprise_level": { "type":"integer", "minimum":0, "maximum":2, "description":"0 关闭庆祝和音效，1 正常，2 更多惊喜" }
                }
            }),
            mutating: true, main_only: true, writer_write: false, reflection: false,
        },
        Def {
            name: "ask_checkin",
            desc: "仅在真正存在多个候选任务，或用户把某项固定素材换成另一项不同素材（如把 BBC 换成另一档播客）需要决定「替换原任务 vs 另记计划外」时展示选择卡。通用任务槽位（如「论文精读（含代码）」填具体论文名 Mid-NeRF）不要用 replace=true，直接用 update_task/complete_task 处理即可。",
            schema: obj(json!({
                "title": { "type": "string" },
                "task_ids": { "type": "array", "items": { "type": "string" }, "minItems": 1 },
                "replace": { "type": "boolean" }
            }), &["title", "task_ids", "replace"]),
            mutating: false, main_only: true, writer_write: false, reflection: false,
        },
        Def {
            name: "run_subagent",
            desc: "把复杂调研、跨多周对比分析、或专项内容加工（如按常规提示词模板整理速记/复习卡）下发给独立上下文的子代理执行；同一轮可并行调用多次。简单查询与直接打卡不要用它。role='researcher' 为只读深查，role='writer' 可读写速记/复习卡/记忆（不改日计划）。",
            schema: obj(json!({
                "goal": { "type": "string", "description": "交给子代理的清晰目标与期望输出格式" },
                "role": { "type": "string", "enum": ["researcher", "writer"], "description": "默认 researcher" },
                "context": { "type": "string", "description": "可选：需要转交的原文材料或背景提示" },
                "model": { "type": "string", "enum": ["flash", "pro"], "description": "默认 flash；复杂深度分析可用 pro" }
            }), &["goal"]),
            mutating: false, main_only: true, writer_write: false, reflection: false,
        },

        // ── Read tools (available to main + researcher + writer; selected ones in reflection) ──
        Def { name: "get_day", desc: "查看某天的全部任务（含备注、步骤、跨天任务）、容量、已排时长、复习积压、体感。今天的任务如果已经列在「当前上下文」里，就不用再查。", schema: obj(json!({ "date": date("日期，默认今天") }), &[]), mutating: false, main_only: false, writer_write: false, reflection: false },
        Def { name: "list_routines", desc: "列出所有常规计划（routine）概览：节奏、时长、本周预算、课程进度、简短备注。需要详细细则/步骤/完整课表时再调 get_routine_detail。", schema: obj(json!({}), &[]), mutating: false, main_only: false, writer_write: false, reflection: false },
        Def { name: "get_routine_detail", desc: "查看某个常规计划的完整详情：完整备注 notes、细则 detail、执行步骤 steps、完整课程表与 doneKeys（已完成项）、接下来的待学项、附带的 AI 提示词模板、以及本周时间流水明细。", schema: obj(json!({ "routine_id": id("常规 id") }), &["routine_id"]), mutating: false, main_only: false, writer_write: false, reflection: true },
        Def { name: "get_week_budget", desc: "查看某周每个预算型常规的目标/实际投入/计件折算/剩余、结转余额、暂停或替代原因，以及上周整体完成率。", schema: obj(json!({ "date": date("该周内任意一天，默认今天") }), &[]), mutating: false, main_only: false, writer_write: false, reflection: false },
        Def { name: "get_history", desc: "最近 N 天（含今天）的执行情况：每天计划/完成数量与分钟、体感；各常规近 7/28 天投入。", schema: obj(json!({ "days": { "type": "integer", "description": "回看天数，默认 7，最多 28" } }), &[]), mutating: false, main_only: false, writer_write: false, reflection: true },
        Def { name: "list_time_logs", desc: "查看最近 N 天具体每一笔时间投入流水（id、日期、所属常规、分钟数、来源、备注）。排查或删除误记的时间流水前先调用。", schema: obj(json!({ "days": { "type": "integer", "description": "回看天数，默认 7，最多 30" }, "routine_id": id("可选：按常规筛选") }), &[]), mutating: false, main_only: false, writer_write: false, reflection: true },
        Def { name: "search_tasks", desc: "按标题或备注模糊搜索任务（前后若干天）。", schema: obj(json!({ "query": { "type": "string" }, "days_back": { "type": "integer" }, "days_forward": { "type": "integer" } }), &["query"]), mutating: false, main_only: false, writer_write: false, reflection: false },
        Def { name: "list_reviews", desc: "查看某天到期的复习卡片和未来 7 天的复习。", schema: obj(json!({ "date": date("默认今天") }), &[]), mutating: false, main_only: false, writer_write: false, reflection: false },
        Def { name: "list_habits", desc: "查看所有习惯项、分值与某天打卡次数。", schema: obj(json!({ "date": date("默认今天") }), &[]), mutating: false, main_only: false, writer_write: false, reflection: false },
        Def { name: "get_recent_notes_and_journals", desc: "查看最近的每日小结（daily_journals）和速记卡片（quick_notes），可按关键词搜索。", schema: obj(json!({ "days": { "type": "integer", "description": "回看天数，默认 7，最多 30" }, "query": { "type": "string", "description": "可选：关键词筛选" } }), &[]), mutating: false, main_only: false, writer_write: false, reflection: true },
        Def { name: "get_recent_chats", desc: "跨对话回看最近几天用户和你的聊天记录（不含工具原始日志），用于找回昨天或之前聊过的约定、背景和原因。", schema: obj(json!({ "days": { "type": "integer", "description": "回看天数，默认 5，最多 14" }, "query": { "type": "string", "description": "可选：关键词筛选" } }), &[]), mutating: false, main_only: false, writer_write: false, reflection: true },
        Def { name: "preview_day_plan", desc: "用排程引擎预演某天的计划（不写入），返回条目、理由、被跳过的项和容量。可指定精力或可用分钟数。", schema: obj(json!({ "date": date("默认今天"), "energy": { "type": "string", "enum": ["low", "normal", "high"] }, "capacity_minutes": { "type": "integer", "description": "当天可用专注分钟数（覆盖设置）" } }), &[]), mutating: false, main_only: false, writer_write: false, reflection: false },
        Def { name: "search_memory", desc: "检索长期记忆（含别名、经验、偏好、约束、目标、规律、事实等）。", schema: obj(json!({ "query": { "type": "string" } }), &[]), mutating: false, main_only: false, writer_write: false, reflection: true },

        // ── Write tools ──
        Def { name: "complete_task", desc: "把今日任务标记为完成（页面自动打勾、计入用时并推进课程进度）。多视频/多集任务即使只看完其中一部分（如 2 集里看完 1 集）也直接调本工具并传 completed_parts=N；若任务已完成但用户后续补报了实际用时，再次调用本工具传 actual_minutes 可无重复地修正用时。actual_minutes 只填用户说过的时长。", schema: obj(json!({ "task_id": id("任务 id"), "actual_minutes": { "type": "integer" }, "completed_parts": { "type": "integer", "minimum": 1 }, "note": { "type": "string", "description": "收获/备注，会出现在复习卡上" }, "make_review": { "type": "boolean", "description": "用户选择加入复习时设为 true" } }), &["task_id"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "uncomplete_task", desc: "撤回任务的完成状态（会同步回滚对应课程进度与计时记录）。", schema: obj(json!({ "task_id": id("任务 id") }), &["task_id"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "log_time", desc: "仅在今天没有对应待办任务（或任务已完成后的额外加练）时给常规记一笔投入。如果今天已有对应待办任务（如新标日中级、论文精读等），优先用 complete_task 完成或修正该任务的用时，不要只调 log_time 让页面任务保持未勾选。", schema: obj(json!({ "routine_id": id("常规 id"), "minutes": { "type": "integer" }, "date": date("默认今天"), "note": { "type": "string" } }), &["routine_id", "minutes"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "delete_time_log", desc: "删除一笔误记或重复的时间流水（先用 list_time_logs 拿到 8 位 log_id）。", schema: obj(json!({ "log_id": id("时间流水 id") }), &["log_id"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "add_task", desc: "新增任务。跨 2–3 天的任务设置 due_date（多日窗口）。计划外已经做完的事设 done=true 并给 actual_minutes。tier: core=主线 / routine=常规 / bonus=余力。slot: focus=整块时间, fragment=碎片时间。", schema: obj(json!({ "title": { "type": "string" }, "date": date("开始日期，默认今天"), "due_date": date("多日任务的最后一天"), "section": { "type": "string", "description": "板块名（如 英语/日语/科研）或 id" }, "routine_id": id("关联的常规 id（可选）"), "tier": { "type": "string", "enum": ["core", "routine", "bonus"] }, "est_minutes": { "type": "integer" }, "slot": { "type": "string", "enum": ["focus", "fragment"] }, "steps": { "type": "array", "items": { "type": "string" } }, "note": { "type": "string" }, "done": { "type": "boolean" }, "actual_minutes": { "type": "integer" } }), &["title"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "update_task", desc: "修改任务属性（标题、日期、多日窗口、预计时长、层级、备注、时段）；仅对已完成任务可修正 actual_minutes 或 completed_parts。要完成待办任务（含只看完多集任务中的 1 集）必须用 complete_task，不要用本工具。", schema: obj(json!({ "task_id": id("任务 id"), "title": { "type": "string" }, "date": date("开始日期"), "due_date": date("多日窗口最后一天；传 none 取消"), "est_minutes": { "type": "integer" }, "actual_minutes": { "type": "integer", "description": "仅对已完成任务：修正其实际用时（自动替换旧估算/完成流水，不重复计）" }, "tier": { "type": "string", "enum": ["core", "routine", "bonus"] }, "slot": { "type": "string", "enum": ["focus", "fragment"] }, "note": { "type": "string" }, "completed_parts": { "type": "integer", "minimum": 1, "description": "仅对已完成任务修正已看集数" } }), &["task_id"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "delete_task", desc: "删除一条误建或重复的任务（会清理关联记录）。", schema: obj(json!({ "task_id": id("任务 id") }), &["task_id"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "move_or_drop_task", desc: "把任务挪到另一天，或放弃（drop）。", schema: obj(json!({ "task_id": id("任务 id"), "action": { "type": "string", "enum": ["move", "drop"] }, "to_date": date("move 的目标日期"), "reason": { "type": "string" } }), &["task_id", "action"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "apply_day_plan", desc: "用排程引擎重排某天并写入（只会改动引擎生成且未被用户改过的任务）。用户说「今天只有 3 小时」「今天好累」时配合 capacity_minutes / energy 使用。", schema: obj(json!({ "date": date("默认今天"), "energy": { "type": "string", "enum": ["low", "normal", "high"] }, "capacity_minutes": { "type": "integer" } }), &[]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "upsert_routine", desc: "新建或修改常规计划（包含 notes 备注、detail 细则、steps 步骤、节奏与预算）。cadence.type: daily / weekdays(days:1-7) / weeklyBudget / everyNDays(min,max) / flexible。effort: 1=被动轻松 2=普通 3=费脑。", schema: obj(json!({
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
            "detail": { "type": "string" },
            "start_date": date("开始"), "end_date": date("结束（临时计划）"), "deadline": date("希望整套课程学完的日期，用来做进度预测；传 none 取消"),
            "review_enabled": { "type": "boolean" }, "review_hint": { "type": "string" }, "review_minutes": { "type": "integer" },
            "archived": { "type": "boolean", "description": "设为 true 可归档/停用重复或不再需要的常规" }
        }), &["title"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "pause_routine", desc: "暂停常规计划到某天（含当天）；until_date 不填表示恢复。", schema: obj(json!({ "routine_id": id("常规 id"), "until_date": date("暂停到"), "reason": { "type": "string" } }), &["routine_id"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "set_week_target", desc: "手动设定某个预算型常规在某周的目标分钟（覆盖自动结转），必须给理由。0 表示本周暂停。", schema: obj(json!({ "routine_id": id("常规 id"), "target_minutes": { "type": "integer" }, "reason": { "type": "string" }, "date": date("该周任意一天，默认本周") }), &["routine_id", "target_minutes", "reason"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "set_curriculum_position", desc: "调整或纠偏课程进度：计数型课程可设 counter_next / part_next，也支持直接用 mark_done / mark_undone 增删任意集数 key（如 'n3p1','n3p2','n4p1','n4p2'，或列表型课程的 item key/标题）；传 reset_done_keys=true 可先清空旧的误记 doneKeys 再写入新进度。", schema: obj(json!({ "routine_id": id("常规 id"), "counter_next": { "type": "integer" }, "part_next": { "type": "integer" }, "reset_done_keys": { "type": "boolean", "description": "清理脏 doneKeys 时设为 true" }, "mark_done": { "type": "array", "items": { "type": "string" } }, "mark_undone": { "type": "array", "items": { "type": "string" } } }), &["routine_id"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "add_review", desc: "手动加一张复习卡（可关联任务）。", schema: obj(json!({ "title": { "type": "string" }, "content": { "type": "string" }, "minutes": { "type": "integer" }, "first_due": date("第一次复习日期，默认明天"), "task_id": id("关联任务") }), &["title"]), mutating: true, main_only: false, writer_write: true, reflection: false },
        Def { name: "rate_review", desc: "记录一次复习的效果并重新排期：again=忘了 hard=模糊 good=记得 easy=秒答。", schema: obj(json!({ "review_id": id("复习卡 id"), "rating": { "type": "string", "enum": ["again", "hard", "good", "easy"] } }), &["review_id", "rating"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "create_quick_note", desc: "往用户的速记流写入一条 Markdown 笔记（会自动进入艾宾浩斯回顾）。适合保存提炼好的表达、播客拆解或论文要点。", schema: obj(json!({ "content_md": { "type": "string" }, "section": { "type": "string", "description": "可选：板块名或 id" } }), &["content_md"]), mutating: true, main_only: false, writer_write: true, reflection: false },
        Def { name: "set_day_feeling", desc: "记录当天体感：easy 轻松 / steady 刚好 / strained 勉强 / fatigued 疲惫。", schema: obj(json!({ "feeling": { "type": "string", "enum": ["easy", "steady", "strained", "fatigued"] }, "date": date("默认今天") }), &["feeling"]), mutating: true, main_only: false, writer_write: false, reflection: false },
        Def { name: "update_agent_state", desc: "更新你自己的持久化状态：working_notes 存跨天待跟进事项/短期备忘（传入完整新文本，空字符串表示清空）；仅当用户明确要求改变你的性格或语气时才修改 persona。", schema: obj(json!({ "working_notes": { "type": "string", "description": "精简的跨天工作备忘（≤600字）" }, "persona": { "type": "string", "description": "可选：仅当用户明确要求调整性格时才传" } }), &[]), mutating: true, main_only: false, writer_write: false, reflection: true },
        Def { name: "remember", desc: "写入或原地修订一条长期记忆。你自主判断值得长期复用的内容与类型（如 alias 别名 / skill 经验方法论 / preference 偏好 / pattern 规律 / constraint 约束 / goal 目标 / fact 事实，或自拟简短英文标签）；传 memory_id 可直接修订进化旧记忆。", schema: obj(json!({ "memory_id": id("可选：修订已有记忆时填 8 位 id"), "kind": { "type": "string", "description": "建议：alias / skill / preference / pattern / constraint / goal / fact，也可自拟简短标签" }, "content": { "type": "string" }, "importance": { "type": "integer", "description": "1-5" }, "pinned": { "type": "boolean" } }), &["kind", "content"]), mutating: true, main_only: false, writer_write: true, reflection: true },
        Def { name: "forget", desc: "删除一条过时或错误的长期记忆。", schema: obj(json!({ "memory_id": id("记忆 id") }), &["memory_id"]), mutating: true, main_only: false, writer_write: true, reflection: true },
    ]
});

fn allowed(set: ToolSet, d: &Def) -> bool {
    match set {
        ToolSet::All => true,
        ToolSet::Planning => !matches!(d.name, "get_app_settings" | "update_app_settings"),
        ToolSet::ReadOnly => !d.mutating && !d.main_only,
        ToolSet::Writer => (!d.mutating && !d.main_only) || d.writer_write,
        ToolSet::Reflection => d.reflection,
        ToolSet::None => false,
    }
}

pub fn specs(set: ToolSet) -> Vec<ToolSpec> {
    DEFS.iter()
        .filter(|d| allowed(set, d))
        .map(|d| ToolSpec {
            name: d.name.to_string(),
            description: d.desc.to_string(),
            parameters: d.schema.clone(),
        })
        .collect()
}

pub fn is_mutating(name: &str) -> bool {
    DEFS.iter().any(|d| d.name == name && d.mutating)
}

pub fn is_allowed(set: ToolSet, name: &str) -> bool {
    DEFS.iter().any(|d| d.name == name && allowed(set, d))
}

// ───────────────────────── execution ─────────────────────────

pub fn execute(conn: &Connection, name: &str, raw_args: &str) -> CmdResult<ToolOutput> {
    let a: Value = if raw_args.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(raw_args).map_err(|e| format!("参数不是合法 JSON：{e}"))?
    };
    match name {
        "get_app_settings" => app_settings(conn, None),
        "update_app_settings" => app_settings(conn, Some(&a)),
        "get_day" => get_day(conn, &a),
        "list_routines" => list_routines_tool(conn),
        "get_routine_detail" => get_routine_detail(conn, &a),
        "get_week_budget" => get_week_budget(conn, &a),
        "get_history" => get_history(conn, &a),
        "list_time_logs" => list_time_logs(conn, &a),
        "search_tasks" => search_tasks(conn, &a),
        "list_reviews" => list_reviews(conn, &a),
        "list_habits" => list_habits(conn, &a),
        "get_recent_notes_and_journals" => get_recent_notes_and_journals(conn, &a),
        "get_recent_chats" => get_recent_chats(conn, &a),
        "preview_day_plan" => preview_day_plan(conn, &a),
        "search_memory" => search_memory(conn, &a),
        "complete_task" => complete_task(conn, &a),
        "uncomplete_task" => uncomplete_task(conn, &a),
        "log_time" => log_time(conn, &a),
        "delete_time_log" => delete_time_log(conn, &a),
        "add_task" => add_task(conn, &a),
        "update_task" => update_task(conn, &a),
        "delete_task" => delete_task(conn, &a),
        "move_or_drop_task" => move_or_drop(conn, &a),
        "apply_day_plan" => apply_day_plan(conn, &a),
        "upsert_routine" => upsert_routine(conn, &a),
        "pause_routine" => pause_routine(conn, &a),
        "set_week_target" => set_week_target(conn, &a),
        "set_curriculum_position" => set_curriculum_position(conn, &a),
        "add_review" => add_review(conn, &a),
        "rate_review" => rate_review(conn, &a),
        "create_quick_note" => create_quick_note(conn, &a),
        "set_day_feeling" => set_feeling(conn, &a),
        "update_agent_state" => update_agent_state(conn, &a),
        "remember" => remember(conn, &a),
        "forget" => forget(conn, &a),
        other => Err(format!("未知工具：{other}")),
    }
}

fn app_settings(conn: &Connection, patch: Option<&Value>) -> CmdResult<ToolOutput> {
    use crate::db::{get_app_settings, set_kv, KV_APP_SETTINGS};
    let mut settings = get_app_settings(conn)?;
    let solo = crate::domain::companion::couple(conn)?.lively.is_none();
    let figure = if solo { &mut settings.pet_figure } else { &mut settings.pet_pair_figure };
    let mut changes = Vec::new();
    if let Some(patch) = patch {
        let fields = patch.as_object().filter(|f| !f.is_empty()).ok_or("请指定想调整的设置")?;
        for (key, value) in fields {
            let invalid = || format!("不支持的设置或取值：{key}");
            let choice = |options: &[&str]| {
                value.as_str().filter(|v| options.contains(v)).ok_or_else(invalid)
            };
            let label = match key.as_str() {
                "desktop_pet" => {
                    let mode = choice(&["show", "both", "sheena", "mimi", "off"])?;
                    if mode != "show" || settings.desktop_pet == "off" {
                        settings.desktop_pet = if mode == "show" { "both" } else { mode }.into();
                    }
                    if mode == "off" { "隐藏桌宠" } else { "显示桌宠" }.to_string()
                }
                "pet_scale" => {
                    let scale = value.as_f64().filter(|s| (0.55..=1.5).contains(s)).ok_or_else(invalid)?;
                    settings.pet_scale = (scale * 20.0).round() / 20.0;
                    format!("桌宠大小 {:.0}%", settings.pet_scale * 100.0)
                }
                "pet_chatter" => {
                    settings.pet_chatter = choice(&["quiet", "normal", "lively"])?.into();
                    match settings.pet_chatter.as_str() {
                        "quiet" => "桌宠保持安静", "lively" => "桌宠多搭话", _ => "桌宠正常搭话",
                    }.into()
                }
                "pet_figure" => {
                    *figure = choice(&["2d", "3d"])?.into();
                    format!("桌宠形象偏好 {}", figure.to_uppercase())
                }
                "theme_mode" => {
                    settings.theme_mode = choice(&["light", "dark"])?.into();
                    if settings.theme_mode == "dark" { "深色模式" } else { "浅色模式" }.to_string()
                }
                "sound_volume" => {
                    settings.sound_volume = value.as_i64().filter(|v| (0..=100).contains(v)).ok_or_else(invalid)?;
                    format!("音效音量 {}%", settings.sound_volume)
                }
                "surprise_level" => {
                    settings.surprise_level = value.as_i64().filter(|v| (0..=2).contains(v)).ok_or_else(invalid)?;
                    format!("惊喜等级 {}", settings.surprise_level)
                }
                _ => return Err(invalid()),
            };
            changes.push(label);
        }
    }
    // Never return the raw settings record or credentials to the provider.
    let data = json!({
        "desktop_pet": settings.desktop_pet, "pet_scale": settings.pet_scale,
        "pet_chatter": settings.pet_chatter, "pet_figure": figure,
        "theme_mode": settings.theme_mode, "sound_volume": settings.sound_volume,
        "surprise_level": settings.surprise_level
    });
    let summary = if patch.is_some() {
        set_kv(conn, KV_APP_SETTINGS, &settings, "synced")?;
        changes.join(" · ")
    } else {
        "已查看应用偏好".into()
    };
    Ok(ToolOutput { summary, data })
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
    if let Some(note) = t.note.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        v["note"] = json!(note);
    }
    if !t.steps.is_empty() {
        v["steps"] = json!(t
            .steps
            .iter()
            .map(|s| json!({ "title": s.title, "done": s.done }))
            .collect::<Vec<_>>());
    }
    if let Some(k) = t.meta.get("curriculumKey") {
        v["curriculum"] = k.clone();
    }
    if let Some(labels) = t.meta.get("partLabels") {
        v["partLabels"] = labels.clone();
    }
    if let Some(cp) = t.meta.get("completedParts") {
        v["completedParts"] = cp.clone();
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
    let cap = plan
        .as_ref()
        .and_then(|p| p.capacity_minutes)
        .unwrap_or_else(|| settings.capacity_for_weekday(d.weekday().number_from_monday()));
    let effort = timelog::daily_effort(conn, &date)?;
    let focus = effort.focus
        + tasks
            .iter()
            .filter(|t| t.status == "pending" && t.slot != "fragment" && t.tier != "bonus")
            .map(|t| crate::domain::scheduler::day_share(t, d))
            .sum::<i64>();
    let list: Vec<Value> = tasks
        .iter()
        .filter(|t| t.status == "pending" || t.status == "done")
        .map(|t| task_json(conn, t))
        .collect();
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
        if !g.notes.trim().is_empty() {
            v["notes"] = json!(clip(g.notes.trim(), 90));
        }
        if let (Some(lo), Some(hi)) = (g.spec.min_minutes, g.spec.max_minutes) {
            v["range"] = json!(format!("{lo}-{hi}"));
        }
        if g.spec.slot == "fragment" {
            v["slot"] = json!("fragment");
        }
        if let Some(b) = ov.items.iter().find(|b| b.goal_id == g.id) {
            let credited = (b.target_minutes - b.remaining_minutes).max(0);
            v["thisWeek"] = json!({
                "target": b.target_minutes,
                "actual": b.actual_minutes,
                "creditMinutes": credited,
                "units": b.unit_progress,
                "remaining": b.remaining_minutes,
                "status": b.status,
                "reason": b.reason
            });
        }
        if let Some(c) = &g.spec.curriculum {
            v["curriculum"] = json!(curriculum_progress(c));
        }
        if !g.spec.substitutes.is_empty() {
            v["substitutes"] = json!(g
                .spec
                .substitutes
                .iter()
                .map(|s| s.title.clone())
                .collect::<Vec<_>>());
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
    Ok(ToolOutput {
        summary: format!("查看了 {} 个常规计划", out.len()),
        data: json!({ "routines": out }),
    })
}

fn get_routine_detail(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let gid = resolve_id(conn, "goals", &req_s(a, "routine_id")?)?;
    let g = get_goal_by_id(conn, &gid)?.ok_or_else(|| "常规不存在".to_string())?;
    let today = today_date_by_settings(conn)?;
    let ws = ymd(week_start_of(today));
    let we = ymd(week_start_of(today) + Duration::days(6));
    let logs = timelog::list_logs(conn, &ws, &we, Some(&gid))?;
    let week_logs: Vec<Value> = logs
        .iter()
        .map(|l| {
            json!({
                "id": short(&l.id),
                "date": l.log_date,
                "minutes": l.minutes,
                "source": l.source,
                "note": l.note,
            })
        })
        .collect();

    let curriculum_val = g.spec.curriculum.as_ref().map(|c| {
        let mut taken = HashSet::new();
        let mut next_up = Vec::new();
        for _ in 0..4 {
            if let Some(p) = pick_curriculum(c, today, &taken) {
                taken.insert(p.key.clone());
                next_up.push(json!({ "key": p.key, "title": p.title, "detail": p.detail }));
            } else {
                break;
            }
        }
        let items: Vec<Value> = c
            .items
            .iter()
            .take(40)
            .map(|it| {
                json!({
                    "key": it.key,
                    "title": it.title,
                    "detail": it.detail,
                    "startDate": it.start_date,
                    "endDate": it.end_date,
                    "done": c.done_keys.contains(&it.key),
                })
            })
            .collect();
        json!({
            "mode": c.mode,
            "progress": curriculum_progress(c),
            "doneKeys": c.done_keys,
            "counterTemplate": c.counter_template,
            "counterNext": c.counter_next,
            "counterParts": c.counter_parts,
            "counterPartNext": c.counter_part_next,
            "partsPerSession": c.parts_per_session,
            "nextUp": next_up,
            "items": items,
        })
    });

    let data = json!({
        "id": short(&g.id),
        "title": g.title,
        "section": section_name(conn, &g.section_id),
        "cadence": cadence_label(&g.spec),
        "estMinutes": g.default_est_minutes,
        "minMinutes": g.spec.min_minutes,
        "maxMinutes": g.spec.max_minutes,
        "weeklyBudgetMinutes": g.spec.weekly_budget_minutes,
        "weeklyFloorMinutes": g.spec.weekly_floor_minutes,
        "effort": effort_of(&g.spec),
        "priority": priority_of(&g.spec),
        "slot": g.spec.slot,
        "notes": g.notes,
        "detail": g.spec.detail,
        "steps": g.playbook_steps.iter().map(|s| json!({ "title": s.title, "estMinutes": s.est_minutes })).collect::<Vec<_>>(),
        "lite": g.spec.lite,
        "variants": g.spec.variants,
        "substitutes": g.spec.substitutes,
        "prompts": g.spec.prompts,
        "pausedUntil": g.spec.paused_until,
        "startDate": g.spec.start_date,
        "endDate": g.spec.end_date,
        "curriculum": curriculum_val,
        "weekTimeLogs": week_logs,
    });
    Ok(ToolOutput {
        summary: format!("查阅「{}」的详细规则与课表", g.title),
        data,
    })
}

fn get_week_budget(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let ov = budget::week_overview(conn, parse_date(&date)?)?;
    let items: Vec<Value> = ov
        .items
        .iter()
        .map(|b| {
            let credit = (b.target_minutes - b.remaining_minutes).max(0);
            json!({
                "routineId": short(&b.goal_id),
                "title": b.title,
                "base": b.base_minutes,
                "floor": b.floor_minutes,
                "carryIn": b.carry_in_minutes,
                "target": b.target_minutes,
                "actual": b.actual_minutes,
                "creditMinutes": credit,
                "units": b.unit_progress,
                "remaining": b.remaining_minutes,
                "status": b.status,
                "reason": b.reason,
                "decidedBy": b.decided_by,
                "effort": b.effort
            })
        })
        .collect();
    Ok(ToolOutput {
        summary: format!("查看 {} 这周的预算", ov.week_start),
        data: json!({
            "weekStart": ov.week_start,
            "items": items,
            "prevWeekCompletion": ov.prev_week_completion,
            "notes": ov.notes
        }),
    })
}

fn get_history(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let days = i(a, "days").unwrap_or(7).clamp(1, 28);
    let today = today_date_by_settings(conn)?;
    let mut rows = Vec::new();
    for k in (0..=days).rev() {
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
    Ok(ToolOutput {
        summary: format!("回看了最近 {days} 天"),
        data: json!({ "days": rows, "routines": per_routine }),
    })
}

fn list_time_logs(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let days = i(a, "days").unwrap_or(7).clamp(1, 30);
    let today = today_date_by_settings(conn)?;
    let start = ymd(today - Duration::days(days - 1));
    let end = ymd(today);
    let gid = match s(a, "routine_id") {
        Some(r) => Some(resolve_id(conn, "goals", &r)?),
        None => None,
    };
    let logs = timelog::list_logs(conn, &start, &end, gid.as_deref())?;
    let items: Vec<Value> = logs
        .iter()
        .take(50)
        .map(|l| {
            let r_title = l
                .goal_id
                .as_deref()
                .and_then(|id| get_goal_by_id(conn, id).ok().flatten())
                .map(|g| g.title);
            json!({
                "id": short(&l.id),
                "date": l.log_date,
                "routineId": l.goal_id.as_deref().map(short),
                "routine": r_title,
                "taskId": l.task_id.as_deref().map(short),
                "minutes": l.minutes,
                "source": l.source,
                "note": l.note,
            })
        })
        .collect();
    Ok(ToolOutput {
        summary: format!("查到最近 {days} 天共 {} 笔时间记录", items.len()),
        data: json!({ "start": start, "end": end, "logs": items }),
    })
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
            let hay = format!(
                "{} {}",
                t.title.to_lowercase(),
                t.note.as_deref().unwrap_or("").to_lowercase()
            );
            hay.contains(&q) || (!words.is_empty() && words.iter().all(|w| hay.contains(w)))
        })
        .collect();
    hits.sort_by(|x, y| y.plan_date.cmp(&x.plan_date));
    let list: Vec<Value> = hits.iter().take(15).map(|t| task_json(conn, t)).collect();
    Ok(ToolOutput {
        summary: format!("搜索「{q}」找到 {} 条", list.len()),
        data: json!({ "tasks": list }),
    })
}

fn list_reviews(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let q = reviews::list_queue(conn, &date)?;
    let f = |r: &crate::models::ReviewItem| {
        json!({
            "id": short(&r.id),
            "title": r.title,
            "due": r.next_due_date,
            "stage": r.stage,
            "minutes": r.suggested_minutes,
            "lapses": r.lapses,
            "content": clip(&r.content_md, 160),
        })
    };
    Ok(ToolOutput {
        summary: format!("{} 条复习到期", q.due.len()),
        data: json!({
            "due": q.due.iter().map(f).collect::<Vec<_>>(),
            "upcoming": q.upcoming.iter().take(10).map(f).collect::<Vec<_>>(),
            "totalActive": q.total_active
        }),
    })
}

fn list_habits(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let groups = habits::list_habit_groups(conn, Some(&date), false)?;
    let items: Vec<Value> = groups
        .iter()
        .map(|g| {
            json!({
                "id": short(&g.id),
                "name": g.name,
                "mode": g.mode,
                "options": g.options.iter().map(|o| json!({
                    "label": o.label,
                    "points": o.points,
                    "todayCount": o.today_count,
                    "dailyLimit": o.daily_limit,
                })).collect::<Vec<_>>(),
            })
        })
        .collect();
    Ok(ToolOutput {
        summary: format!("查看了 {date} 的 {} 个习惯", items.len()),
        data: json!({ "date": date, "habits": items }),
    })
}

fn get_recent_notes_and_journals(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let days = i(a, "days").unwrap_or(7).clamp(1, 30);
    let q = s(a, "query");
    let q_low = q.as_deref().map(str::to_lowercase);
    let today = today_date_by_settings(conn)?;
    let cutoff = ymd(today - Duration::days(days - 1));

    let journals: Vec<Value> = notes::list_daily_journals(conn, 40)?
        .into_iter()
        .filter(|j| j.entry_date >= cutoff && !j.content_md.trim().is_empty())
        .filter(|j| {
            q_low
                .as_deref()
                .map(|needle| j.content_md.to_lowercase().contains(needle))
                .unwrap_or(true)
        })
        .take(15)
        .map(|j| json!({ "date": j.entry_date, "content": clip(&j.content_md, 400) }))
        .collect();

    let quick_notes: Vec<Value> = notes::list_quick_notes(conn, q.as_deref(), None, 40)?
        .into_iter()
        .filter(|n| {
            q.is_some()
                || crate::db::utc_iso_to_local_date(conn, &n.created_at)
                    .map(|d| d >= today - Duration::days(days - 1))
                    .unwrap_or_else(|| n.created_at.as_str() >= cutoff.as_str())
        })
        .take(20)
        .map(|n| {
            json!({
                "id": short(&n.id),
                "createdAt": crate::db::utc_iso_to_local_hm(conn, &n.created_at),
                "section": n.section_id.as_deref().map(|sid| section_name(conn, sid)),
                "content": clip(&n.content_md, 300),
            })
        })
        .collect();

    Ok(ToolOutput {
        summary: format!("翻看最近 {days} 天小结 {} 篇、速记 {} 条", journals.len(), quick_notes.len()),
        data: json!({ "journals": journals, "quickNotes": quick_notes }),
    })
}

fn get_recent_chats(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let days = i(a, "days").unwrap_or(5).clamp(1, 14);
    let q_low = s(a, "query").map(|q| q.to_lowercase());
    let today = today_date_by_settings(conn)?;
    let cutoff_date = today - Duration::days(days - 1);

    let mut stmt = conn
        .prepare(
            "SELECT t.title, m.role, m.content, m.created_at
             FROM agent_messages m
             JOIN agent_threads t ON t.id = m.thread_id
             WHERE m.deleted_at IS NULL AND t.deleted_at IS NULL
               AND m.role IN ('user', 'assistant')
               AND length(trim(m.content)) > 0
             ORDER BY m.created_at DESC
             LIMIT 120",
        )
        .map_err(|e| e.to_string())?;
    let rows: Vec<(String, String, String, String)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut msgs: Vec<Value> = rows
        .into_iter()
        .filter(|(_, _, _, created_at)| {
            crate::db::utc_iso_to_local_date(conn, created_at)
                .map(|d| d >= cutoff_date)
                .unwrap_or(true)
        })
        .filter(|(title, _, content, _)| {
            q_low
                .as_deref()
                .map(|needle| {
                    content.to_lowercase().contains(needle) || title.to_lowercase().contains(needle)
                })
                .unwrap_or(true)
        })
        .take(30)
        .map(|(title, role, content, created_at)| {
            json!({
                "time": crate::db::utc_iso_to_local_hm(conn, &created_at),
                "thread": clip(&title, 24),
                "role": role,
                "content": clip(&content, 240),
            })
        })
        .collect();
    msgs.reverse();
    Ok(ToolOutput {
        summary: format!("翻看了最近 {days} 天 {} 条聊天记录", msgs.len()),
        data: json!({ "messages": msgs }),
    })
}

fn plan_opts(a: &Value) -> PlanOptions {
    PlanOptions {
        energy: s(a, "energy"),
        capacity_override: i(a, "capacity_minutes").map(|m| m.clamp(0, 24 * 60)),
    }
}

fn draft_json(d: &crate::models::DayPlanDraft) -> Value {
    json!({
        "date": d.date,
        "capacity": d.capacity_minutes,
        "focusMinutes": d.focus_minutes,
        "fragmentMinutes": d.fragment_minutes,
        "fixedFocusMinutes": d.fixed_focus_minutes,
        "energy": d.energy,
        "items": d.items.iter().map(|it| json!({
            "title": it.title,
            "est": it.est_minutes,
            "tier": it.tier,
            "slot": it.slot,
            "reason": it.reason,
            "window": it.due_date
        })).collect::<Vec<_>>(),
        "skipped": d.skipped,
        "notes": d.notes,
        "reviewBacklog": d.review_backlog,
    })
}

fn preview_day_plan(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let d = build_draft(conn, &date, &plan_opts(a))?;
    Ok(ToolOutput {
        summary: format!("预演 {date}：{} 项，专注 {}", d.items.len(), fmt_min(d.focus_minutes)),
        data: draft_json(&d),
    })
}

fn search_memory(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let q = s(a, "query").unwrap_or_default();
    let mems = memory::context_memories(conn, &q, 4000)?;
    let list: Vec<Value> = mems
        .iter()
        .map(|m| {
            json!({
                "id": short(&m.id),
                "kind": m.kind,
                "content": m.content,
                "importance": m.importance,
                "pinned": m.pinned
            })
        })
        .collect();
    Ok(ToolOutput {
        summary: format!("翻了翻记忆（{} 条）", list.len()),
        data: json!({ "memories": list }),
    })
}

pub(super) fn completion_details(a: &Value) -> (Option<String>, Option<bool>) {
    (s(a, "note"), b(a, "make_review"))
}

fn set_completed_task_minutes(conn: &Connection, task: &crate::models::TaskItem, actual: i64) -> CmdResult<()> {
    let target = actual.clamp(1, 24 * 60);
    timelog::remove_completion_logs(conn, &task.id)?;
    let remaining_timer = timelog::sum_for_task(conn, &task.id)?;
    let log_date = task.done_date.as_deref().unwrap_or(&task.plan_date);
    if target > remaining_timer {
        timelog::insert_log(
            conn,
            log_date,
            task.goal_id.as_deref(),
            Some(&task.section_id),
            Some(&task.id),
            target - remaining_timer,
            None,
            "complete",
        )?;
    }
    timelog::refresh_task_actual(conn, &task.id)?;
    Ok(())
}

fn complete_task(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "tasks", &req_s(a, "task_id")?)?;
    let (note, make_review) = completion_details(a);
    let actual_in = i(a, "actual_minutes");
    let existing = get_task_by_id(conn, &id)?.ok_or_else(|| "任务不存在".to_string())?;
    if existing.status == "done" {
        if let Some(m) = actual_in.filter(|m| *m > 0) {
            set_completed_task_minutes(conn, &existing, m)?;
        }
        if let Some(n) = note.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            conn.execute(
                "UPDATE tasks SET note = ?2, updated_at = ?3 WHERE id = ?1",
                params![id, n, crate::db::now_utc()],
            )
            .map_err(|e| e.to_string())?;
        }
        let fresh = get_task_by_id(conn, &id)?.ok_or_else(|| "任务不存在".to_string())?;
        let mut summary = format!("✅ 更新已完成任务「{}」", fresh.title);
        if let Some(m) = fresh.actual_minutes {
            summary.push_str(&format!(" · {}", fmt_min(m)));
        }
        return Ok(ToolOutput {
            summary,
            data: json!({ "ok": true, "alreadyDone": true, "task": task_json(conn, &fresh) }),
        });
    }
    let res = crate::domain::planning::complete_session(
        conn,
        &id,
        true,
        note,
        actual_in,
        make_review,
        i(a, "completed_parts"),
    )?;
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
            "ok": true,
            "task": task_json(conn, &res.task),
            "coins": res.awarded_points,
            "coinBalance": res.coin_balance,
            "allCoreDone": res.all_core_done,
            "reviewCard": res.review_item.map(|r| json!({ "id": short(&r.id), "firstDue": r.next_due_date })),
            "sticker": res.sticker.map(|s| format!("{} {}", s.emoji, s.name)),
        }),
    })
}

fn uncomplete_task(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "tasks", &req_s(a, "task_id")?)?;
    let res = complete_task_ex(conn, &id, false, None, None, None)?;
    Ok(ToolOutput {
        summary: format!("↩️ 撤回「{}」的完成", res.task.title),
        data: json!({ "ok": true, "task": task_json(conn, &res.task) }),
    })
}

fn log_time(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let gid = resolve_id(conn, "goals", &req_s(a, "routine_id")?)?;
    let goal = get_goal_by_id(conn, &gid)?.ok_or_else(|| "常规不存在".to_string())?;
    let minutes = i(a, "minutes").ok_or_else(|| "缺少 minutes".to_string())?;
    let date = date_arg(conn, a, "date")?;
    timelog::insert_log(
        conn,
        &date,
        Some(&gid),
        Some(&goal.section_id),
        None,
        minutes,
        s(a, "note").as_deref(),
        "agent",
    )?;
    let ov = budget::week_overview(conn, parse_date(&date)?)?;
    let week = ov.items.iter().find(|b| b.goal_id == gid).map(|b| {
        json!({
            "target": b.target_minutes,
            "actual": b.actual_minutes,
            "remaining": b.remaining_minutes,
            "overBy": (b.actual_minutes - b.target_minutes).max(0)
        })
    });
    Ok(ToolOutput {
        summary: format!("⏱️ 给「{}」记了 {}", goal.title, fmt_min(minutes)),
        data: json!({ "ok": true, "routine": goal.title, "date": date, "minutes": minutes, "thisWeek": week }),
    })
}

fn delete_time_log(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "time_logs", &req_s(a, "log_id")?)?;
    timelog::delete_log(conn, &id)?;
    Ok(ToolOutput {
        summary: format!("🗑️ 删除时间流水 [{}]", short(&id)),
        data: json!({ "ok": true, "deletedId": short(&id) }),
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
            None => list_sections(conn, false)?
                .first()
                .map(|s| s.id.clone())
                .ok_or_else(|| "还没有任何板块".to_string())?,
        },
    };
    let sec = get_section_by_id(conn, &section_id)?;
    let est = i(a, "est_minutes")
        .or_else(|| routine.as_ref().map(|g| g.default_est_minutes))
        .or_else(|| sec.as_ref().map(|s| s.default_est_minutes))
        .unwrap_or(30);
    let points = routine
        .as_ref()
        .map(|g| g.default_points)
        .or_else(|| sec.as_ref().map(|s| s.default_points))
        .unwrap_or(10.0);
    let steps: Vec<PlaybookStep> = strs(a, "steps")
        .into_iter()
        .map(|t| PlaybookStep {
            id: String::new(),
            title: t,
            est_minutes: None,
            done: false,
        })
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
        // Back-filled work ("昨天读了 X") belongs to that day, not today.
        if date.as_str() < ymd(today_date_by_settings(conn)?).as_str() {
            crate::domain::planning::set_completion_date(conn, &t.id, &date)?;
            task = get_task_by_id(conn, &t.id)?.unwrap_or(task);
        }
        summary = format!("✅ 记录计划外完成「{title}」");
    }
    Ok(ToolOutput {
        summary,
        data: json!({ "ok": true, "task": task_json(conn, &task) }),
    })
}

fn update_task(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "tasks", &req_s(a, "task_id")?)?;
    let t = get_task_by_id(conn, &id)?.ok_or_else(|| "任务不存在".to_string())?;
    let plan_date = if s(a, "date").is_some() {
        date_arg(conn, a, "date")?
    } else {
        t.plan_date.clone()
    };
    let due = match s(a, "due_date").as_deref() {
        Some("none") | Some("null") => None,
        Some(_) => Some(date_arg(conn, a, "due_date")?),
        None => t.due_date.clone(),
    };
    let mut next_meta = t.meta.clone();
    let meta_changed = if let Some(cp) = i(a, "completed_parts") {
        if t.status != "done" {
            return Err("任务尚未完成，不能用 update_task 记 completed_parts；请直接调用 complete_task(task_id, completed_parts=N, actual_minutes=...) 让任务正式打勾并推进课程进度。".into());
        }
        if let Some(obj) = next_meta.as_object_mut() {
            obj.insert("completedParts".into(), json!(cp.max(1)));
        } else {
            next_meta = json!({ "completedParts": cp.max(1) });
        }
        true
    } else {
        false
    };
    let actual_in = i(a, "actual_minutes").filter(|m| *m > 0);
    if actual_in.is_some() && t.status != "done" {
        return Err("任务尚未完成，请直接调用 complete_task(task_id, actual_minutes=...) 完成并记录实际用时。".into());
    }
    let mut updated = upsert_task(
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
            meta: meta_changed.then_some(next_meta),
        },
    )?;
    if let Some(m) = actual_in {
        set_completed_task_minutes(conn, &updated, m)?;
        updated = get_task_by_id(conn, &id)?.unwrap_or(updated);
    }
    Ok(ToolOutput {
        summary: format!("✏️ 修改了「{}」", updated.title),
        data: json!({ "ok": true, "task": task_json(conn, &updated) }),
    })
}

fn delete_task(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "tasks", &req_s(a, "task_id")?)?;
    let title = get_task_by_id(conn, &id)?
        .map(|t| t.title)
        .unwrap_or_else(|| short(&id));
    delete_task_domain(conn, &id)?;
    Ok(ToolOutput {
        summary: format!("🗑️ 删除任务「{title}」"),
        data: json!({ "ok": true, "deleted": title }),
    })
}

fn move_or_drop(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "tasks", &req_s(a, "task_id")?)?;
    let t = get_task_by_id(conn, &id)?.ok_or_else(|| "任务不存在".to_string())?;
    let reason = s(a, "reason");
    match req_s(a, "action")?.as_str() {
        "move" => {
            let to = date_arg(conn, a, "to_date")?;
            defer_or_drop_task(conn, &id, "move_to_date", Some(&to), reason.as_deref())?;
            conn.execute("UPDATE tasks SET user_touched = 1 WHERE id = ?1", params![id])
                .map_err(|e| e.to_string())?;
            Ok(ToolOutput {
                summary: format!("📦 「{}」挪到 {to}", t.title),
                data: json!({ "ok": true, "movedTo": to }),
            })
        }
        _ => {
            defer_or_drop_task(conn, &id, "drop", None, reason.as_deref())?;
            Ok(ToolOutput {
                summary: format!("🗑️ 放下了「{}」", t.title),
                data: json!({ "ok": true, "dropped": t.title }),
            })
        }
    }
}

fn apply_day_plan(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let res = plan_day(conn, &date, &plan_opts(a))?;
    Ok(ToolOutput {
        summary: format!(
            "🧩 重排 {date}：新增 {} · 更新 {} · 移除 {}",
            res.created, res.updated, res.removed
        ),
        data: json!({
            "ok": true,
            "created": res.created,
            "updated": res.updated,
            "removed": res.removed,
            "kept": res.kept,
            "plan": draft_json(&res.draft)
        }),
    })
}

fn upsert_routine(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let existing = match s(a, "routine_id") {
        Some(r) => Some(
            get_goal_by_id(conn, &resolve_id(conn, "goals", &r)?)?
                .ok_or_else(|| "常规不存在".to_string())?,
        ),
        None => None,
    };
    let title = s(a, "title")
        .or_else(|| existing.as_ref().map(|g| g.title.clone()))
        .ok_or_else(|| "缺少 title".to_string())?;
    let section_id = match section_arg(conn, a)? {
        Some(sid) => sid,
        None => match &existing {
            Some(g) => g.section_id.clone(),
            None => list_sections(conn, false)?
                .first()
                .map(|s| s.id.clone())
                .ok_or_else(|| "还没有任何板块".to_string())?,
        },
    };
    let mut spec = existing.as_ref().map(|g| g.spec.clone()).unwrap_or_default();
    if let Some(c) = a.get("cadence") {
        spec.cadence = match c.get("type").and_then(|v| v.as_str()).unwrap_or("flexible") {
            "daily" => Cadence::Daily,
            "weekdays" => Cadence::Weekdays {
                days: c
                    .get("days")
                    .and_then(|v| v.as_array())
                    .map(|arr| arr.iter().filter_map(|x| x.as_u64().map(|n| n as u8)).collect())
                    .unwrap_or_default(),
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
    if let Some(v) = s(a, "detail") {
        spec.detail = v;
    }
    if s(a, "start_date").is_some() {
        spec.start_date = Some(date_arg(conn, a, "start_date")?);
    }
    if s(a, "end_date").is_some() {
        spec.end_date = Some(date_arg(conn, a, "end_date")?);
    }
    let deadline_date = match s(a, "deadline").as_deref() {
        None => existing.as_ref().and_then(|g| g.deadline_date.clone()),
        Some("none") => None,
        Some(_) => Some(date_arg(conn, a, "deadline")?),
    };
    if let Some(en) = b(a, "review_enabled") {
        spec.review = ReviewPolicy {
            enabled: en,
            minutes: i(a, "review_minutes").or(spec.review.minutes),
            hint: s(a, "review_hint").unwrap_or(spec.review.hint.clone()),
        };
    }
    if matches!(spec.cadence, Cadence::WeeklyBudget) && spec.weekly_budget_minutes.is_none() {
        return Err("weeklyBudget 节奏需要 weekly_budget_minutes".to_string());
    }
    let steps_in = strs(a, "steps");
    let steps: Vec<PlaybookStep> = if steps_in.is_empty() {
        existing.as_ref().map(|g| g.playbook_steps.clone()).unwrap_or_default()
    } else {
        steps_in
            .into_iter()
            .map(|t| PlaybookStep {
                id: String::new(),
                title: t,
                est_minutes: None,
                done: false,
            })
            .collect()
    };
    let est = i(a, "est_minutes")
        .or_else(|| existing.as_ref().map(|g| g.default_est_minutes))
        .unwrap_or(30);
    let sec = get_section_by_id(conn, &section_id)?;
    let goal = upsert_goal(
        conn,
        GoalInput {
            id: existing.as_ref().map(|g| g.id.clone()),
            title: title.clone(),
            kind: "routine".into(),
            section_id,
            deadline_date,
            default_est_minutes: est,
            default_points: existing
                .as_ref()
                .map(|g| g.default_points)
                .or_else(|| sec.map(|s| s.default_points))
                .unwrap_or(15.0),
            playbook_steps: steps,
            notes: s(a, "notes")
                .or_else(|| existing.as_ref().map(|g| g.notes.clone()))
                .unwrap_or_default(),
            is_archived: Some(b(a, "archived").unwrap_or(existing.as_ref().map(|g| g.is_archived).unwrap_or(false))),
            sort_order: None,
            spec: Some(sanitize_spec(spec)),
        },
    )?;
    Ok(ToolOutput {
        summary: format!(
            "{} 常规「{}」· {}",
            if goal.is_archived {
                "🗄️ 归档"
            } else if existing.is_some() {
                "🛠️ 更新"
            } else {
                "🌱 新建"
            },
            goal.title,
            cadence_label(&goal.spec)
        ),
        data: json!({
            "ok": true,
            "routineId": short(&goal.id),
            "title": goal.title,
            "cadence": cadence_label(&goal.spec),
            "hint": "如果要立刻出现在今天的计划里，可以再调用 apply_day_plan"
        }),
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
    Ok(ToolOutput {
        summary,
        data: json!({ "ok": true, "pausedUntil": spec.paused_until }),
    })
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
    let c = spec
        .curriculum
        .as_mut()
        .ok_or_else(|| "这个常规没有课程进度".to_string())?;
    if b(a, "reset_done_keys").unwrap_or(false) {
        c.done_keys.clear();
    }
    if let Some(n) = i(a, "counter_next") {
        c.counter_next = n.max(1);
    }
    if let Some(p) = i(a, "part_next") {
        c.counter_part_next = p.max(1);
    }
    for k in strs(a, "mark_done") {
        let key = c
            .items
            .iter()
            .find(|it| it.key == k || it.title.contains(&k))
            .map(|it| it.key.clone())
            .unwrap_or(k);
        if !c.done_keys.contains(&key) {
            c.done_keys.push(key);
        }
    }
    for k in strs(a, "mark_undone") {
        let key = c
            .items
            .iter()
            .find(|it| it.key == k || it.title.contains(&k))
            .map(|it| it.key.clone())
            .unwrap_or(k);
        c.done_keys.retain(|x| x != &key);
    }
    let progress = curriculum_progress(c);
    let done_keys = c.done_keys.clone();
    save_goal_spec(conn, &gid, &spec)?;
    Ok(ToolOutput {
        summary: format!("📚 「{}」进度 → {progress}", g.title),
        data: json!({ "ok": true, "progress": progress, "doneKeys": done_keys }),
    })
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
    Ok(ToolOutput {
        summary: format!("🔁 新复习卡「{}」（{first} 起）", item.title),
        data: json!({ "ok": true, "id": short(&item.id), "firstDue": first }),
    })
}

fn rate_review(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "review_items", &req_s(a, "review_id")?)?;
    let rating = req_s(a, "rating")?;
    let today = ymd(today_date_by_settings(conn)?);
    let item = reviews::rate_item(conn, &id, &rating, &today)?;
    let pending = query_tasks(
        conn,
        "review_item_id = ?1 AND status = 'pending' AND plan_date <= ?2",
        &[&id, &today],
    )?;
    for t in pending {
        complete_task_ex(conn, &t.id, true, None, None, Some(false))?;
    }
    Ok(ToolOutput {
        summary: format!(
            "🔁 「{}」→ 下次 {}",
            item.title,
            item.next_due_date.clone().unwrap_or_else(|| "已掌握 🎓".into())
        ),
        data: json!({ "ok": true, "nextDue": item.next_due_date, "stage": item.stage }),
    })
}

fn create_quick_note(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let content_md = req_s(a, "content_md")?;
    let section_id = section_arg(conn, a)?;
    let note = notes::create_quick_note(conn, &content_md, vec![], section_id)?;
    Ok(ToolOutput {
        summary: format!("📝 写入速记「{}」", clip(&content_md, 32)),
        data: json!({ "ok": true, "id": short(&note.id) }),
    })
}

fn set_feeling(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let date = date_arg(conn, a, "date")?;
    let f = req_s(a, "feeling")?;
    set_day_feeling(conn, &date, Some(f.clone()), false)?;
    Ok(ToolOutput {
        summary: format!("🌡️ {date} 体感：{f}"),
        data: json!({ "ok": true }),
    })
}

fn update_agent_state(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let mut state = get_agent_state(conn)?;
    let mut changed = Vec::new();
    if let Some(notes_txt) = s_allow_empty(a, "working_notes") {
        state.working_notes = notes_txt;
        changed.push(if state.working_notes.is_empty() {
            "清空工作备忘"
        } else {
            "更新工作备忘"
        });
    }
    if let Some(p) = s(a, "persona") {
        state.persona = p;
        changed.push("更新人格设定");
    }
    if changed.is_empty() {
        return Err("请提供 working_notes 或 persona".into());
    }
    let saved = save_agent_state(conn, state)?;
    Ok(ToolOutput {
        summary: format!("🗒️ {}", changed.join(" & ")),
        data: json!({ "ok": true, "workingNotes": saved.working_notes, "persona": saved.persona }),
    })
}

fn remember(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let resolved_id = match s(a, "memory_id") {
        Some(raw) => Some(resolve_id(conn, "memories", &raw)?),
        None => None,
    };
    let is_update = resolved_id.is_some();
    let m = memory::upsert_memory(
        conn,
        MemoryInput {
            id: resolved_id,
            kind: req_s(a, "kind")?,
            content: req_s(a, "content")?,
            importance: i(a, "importance"),
            pinned: b(a, "pinned"),
        },
        "chat",
    )?;
    Ok(ToolOutput {
        summary: format!(
            "{}（{}）：{}",
            if is_update { "🧠 更新记忆" } else { "🧠 记住" },
            m.kind,
            clip(&m.content, 60)
        ),
        data: json!({ "ok": true, "id": short(&m.id), "kind": m.kind }),
    })
}

fn forget(conn: &Connection, a: &Value) -> CmdResult<ToolOutput> {
    let id = resolve_id(conn, "memories", &req_s(a, "memory_id")?)?;
    let m = memory::get_memory(conn, &id)?.ok_or_else(|| "记忆不存在".to_string())?;
    memory::delete_memory(conn, &id)?;
    Ok(ToolOutput {
        summary: format!("🧹 忘掉了：{}", clip(&m.content, 50)),
        data: json!({ "ok": true }),
    })
}

/// Week label helper shared with prompts.
pub fn week_label(conn: &Connection) -> CmdResult<String> {
    let today = today_date_by_settings(conn)?;
    Ok(ymd(week_start_of(today)))
}
