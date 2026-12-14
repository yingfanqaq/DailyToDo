//! The mascot's daily speech bubble. A local (offline) version is always
//! generated from the scheduler draft; the AI may later replace it.

use rusqlite::{params, Connection, OptionalExtension};

use crate::db::{get_app_settings, new_id, now_utc};
use crate::models::{CmdResult, DayBrief, DayPlanDraft};

pub fn get_brief(conn: &Connection, date: &str) -> CmdResult<Option<DayBrief>> {
    conn.query_row(
        "SELECT plan_date, content_md, mood, source, created_at FROM day_briefs WHERE plan_date = ?1 AND deleted_at IS NULL",
        params![date],
        |r| {
            Ok(DayBrief {
                plan_date: r.get(0)?,
                content_md: r.get(1)?,
                mood: r.get(2)?,
                source: r.get(3)?,
                created_at: r.get(4)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn save_brief(conn: &Connection, date: &str, content: &str, mood: &str, source: &str) -> CmdResult<DayBrief> {
    let ts = now_utc();
    conn.execute(
        "INSERT INTO day_briefs(id, plan_date, content_md, mood, source, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?6)
         ON CONFLICT(plan_date) DO UPDATE SET content_md = excluded.content_md, mood = excluded.mood,
           source = excluded.source, updated_at = excluded.updated_at, deleted_at = NULL",
        params![new_id(), date, content.trim(), mood, source, ts],
    )
    .map_err(|e| e.to_string())?;
    get_brief(conn, date)?.ok_or_else(|| "保存简报失败".to_string())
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

/// (content, mood) built from the scheduler draft without any network call.
pub fn local_brief(conn: &Connection, draft: &DayPlanDraft) -> CmdResult<(String, String)> {
    let name = get_app_settings(conn)?.mascot_name;
    let tasks = super::planning::list_tasks_active_on(conn, &draft.date)?;
    let core: Vec<&str> = tasks.iter().filter(|t| t.tier == "core" && t.status == "pending")
        .map(|i| i.title.as_str()).collect();
    let reviews = tasks.iter().filter(|t| t.tier == "review" && t.status == "pending").count();
    let mut lines = Vec::new();
    let mood;
    if draft.energy == "low" {
        mood = "sleepy";
        lines.push(format!("今天{name}帮你把节奏放慢一点 🍵 能降级的都换成了轻量版，不断档就是胜利。"));
    } else if draft.focus_minutes > draft.capacity_minutes {
        mood = "worried";
        lines.push(format!(
            "今天有点满（约 {}，容量 {}）😮‍💨 先拿下主线，其余随缘～",
            fmt_min(draft.focus_minutes),
            fmt_min(draft.capacity_minutes)
        ));
    } else {
        mood = "happy";
        lines.push(format!(
            "早安！今天专注时间约 {}，碎片时间 {} ✨",
            fmt_min(draft.focus_minutes),
            fmt_min(draft.fragment_minutes)
        ));
    }
    if !core.is_empty() {
        lines.push(format!("主线：{}", core.join("、")));
    }
    if reviews > 0 {
        lines.push(format!("还有 {reviews} 条复习在等你，趁热打铁 🔁"));
    }
    if let Some(n) = draft.notes.iter().find(|n| n.contains("超额") || n.contains("暂停")) {
        lines.push(n.clone());
    }
    Ok((lines.join("\n"), mood.to_string()))
}

pub fn list_briefs(conn: &Connection) -> CmdResult<Vec<DayBrief>> {
    let mut stmt = conn
        .prepare("SELECT plan_date, content_md, mood, source, created_at FROM day_briefs WHERE deleted_at IS NULL ORDER BY plan_date ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(DayBrief { plan_date: r.get(0)?, content_md: r.get(1)?, mood: r.get(2)?, source: r.get(3)?, created_at: r.get(4)? })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}
