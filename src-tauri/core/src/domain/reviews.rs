//! Spaced review of finished work. Every completed task can become a review
//! card; the scheduler drops due cards into each day within a time budget.
//!
//! Intervals follow an Ebbinghaus-style ladder (1, 3, 7, 14, 30, 60, 120 days)
//! scaled by a per-card ease that recall ratings nudge up or down.

use chrono::Duration;
use rusqlite::{params, Connection, OptionalExtension};

use crate::db::{new_id, now_utc, parse_date, ymd};
use crate::domain::planning::get_goal_by_id;
use crate::models::{CmdResult, ReviewItem, ReviewQueue, TaskItem};

pub const INTERVALS: [i64; 7] = [1, 3, 7, 14, 30, 60, 120];
const STAGE_RATIO: [f64; 7] = [0.3, 0.22, 0.16, 0.12, 0.1, 0.08, 0.08];

const COLS: &str = "id, title, content_md, hint, source_task_id, goal_id, section_id, base_minutes, fixed_minutes, stage, ease, interval_days, next_due_date, last_reviewed_date, lapses, status, created_date, created_at, updated_at";

/// Suggested minutes for the next review: a shrinking slice of the original effort.
pub fn suggested_minutes(base: i64, fixed: Option<i64>, stage: i64) -> i64 {
    if let Some(f) = fixed.filter(|f| *f > 0) {
        return f.clamp(3, 60);
    }
    let ratio = STAGE_RATIO[(stage.max(0) as usize).min(STAGE_RATIO.len() - 1)];
    let raw = (base.max(10) as f64 * ratio).round() as i64;
    // round to 5 for friendly numbers
    (((raw + 2) / 5) * 5).clamp(5, 25)
}

fn row_to_item(r: &rusqlite::Row<'_>) -> rusqlite::Result<ReviewItem> {
    let base: i64 = r.get(7)?;
    let fixed: Option<i64> = r.get(8)?;
    let stage: i64 = r.get(9)?;
    Ok(ReviewItem {
        id: r.get(0)?,
        title: r.get(1)?,
        content_md: r.get(2)?,
        hint: r.get(3)?,
        source_task_id: r.get(4)?,
        goal_id: r.get(5)?,
        section_id: r.get(6)?,
        base_minutes: base,
        fixed_minutes: fixed,
        stage,
        ease: r.get(10)?,
        interval_days: r.get(11)?,
        next_due_date: r.get(12)?,
        last_reviewed_date: r.get(13)?,
        lapses: r.get(14)?,
        status: r.get(15)?,
        created_date: r.get(16)?,
        suggested_minutes: suggested_minutes(base, fixed, stage),
        created_at: r.get(17)?,
        updated_at: r.get(18)?,
    })
}

pub fn get_item(conn: &Connection, id: &str) -> CmdResult<Option<ReviewItem>> {
    conn.query_row(
        &format!("SELECT {COLS} FROM review_items WHERE id = ?1 AND deleted_at IS NULL"),
        params![id],
        row_to_item,
    )
    .optional()
    .map_err(|e| e.to_string())
}

fn query_items(conn: &Connection, where_sql: &str, args: &[&dyn rusqlite::ToSql]) -> CmdResult<Vec<ReviewItem>> {
    let sql = format!("SELECT {COLS} FROM review_items WHERE deleted_at IS NULL AND ({where_sql})");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(args, row_to_item)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

#[allow(clippy::too_many_arguments)]
pub fn create_item(
    conn: &Connection,
    title: &str,
    content_md: &str,
    hint: &str,
    source_task_id: Option<&str>,
    goal_id: Option<&str>,
    section_id: Option<&str>,
    base_minutes: i64,
    fixed_minutes: Option<i64>,
    created_date: &str,
    first_due: &str,
) -> CmdResult<ReviewItem> {
    let title = title.trim();
    if title.is_empty() {
        return Err("复习条目标题不能为空".to_string());
    }
    parse_date(created_date)?;
    parse_date(first_due)?;
    let id = new_id();
    let ts = now_utc();
    conn.execute(
        "INSERT INTO review_items(id, title, content_md, hint, source_task_id, goal_id, section_id, base_minutes, fixed_minutes, stage, ease, interval_days, next_due_date, last_reviewed_date, lapses, status, created_date, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, 2.0, 1, ?10, NULL, 0, 'active', ?11, ?12, ?12)",
        params![
            id,
            title,
            content_md.trim(),
            hint.trim(),
            source_task_id,
            goal_id,
            section_id,
            base_minutes.clamp(5, 720),
            fixed_minutes,
            first_due,
            created_date,
            ts
        ],
    )
    .map_err(|e| e.to_string())?;
    get_item(conn, &id)?.ok_or_else(|| "创建复习条目失败".to_string())
}

/// Called when a task is completed. `force`: Some(true) always, Some(false) never,
/// None → follow the routine's review policy.
pub fn maybe_create_from_task(conn: &Connection, task: &TaskItem, force: Option<bool>) -> CmdResult<Option<ReviewItem>> {
    if force == Some(false) || task.tier == "review" || task.review_item_id.is_some() {
        return Ok(None);
    }
    if let Some(existing) = query_items(conn, "source_task_id = ?1", &[&task.id])?.into_iter().next() {
        return Ok(Some(existing));
    }
    let goal = match task.goal_id.as_deref() {
        Some(gid) => get_goal_by_id(conn, gid)?,
        None => None,
    };
    let policy = goal.as_ref().map(|g| g.spec.review.clone()).unwrap_or_default();
    if !(force == Some(true) || policy.enabled) {
        return Ok(None);
    }
    let done_date = task.done_date.clone().unwrap_or_else(|| task.plan_date.clone());
    let first_due = ymd(parse_date(&done_date)? + Duration::days(1));
    let base = task.actual_minutes.unwrap_or(task.est_minutes);
    let item = create_item(
        conn,
        &format!("复习 · {}", task.title),
        task.note.as_deref().unwrap_or(""),
        &policy.hint,
        Some(&task.id),
        task.goal_id.as_deref(),
        Some(&task.section_id),
        base,
        policy.minutes,
        &done_date,
        &first_due,
    )?;
    Ok(Some(item))
}

/// rating: "again" | "hard" | "good" | "easy"
pub fn rate_item(conn: &Connection, id: &str, rating: &str, date: &str) -> CmdResult<ReviewItem> {
    let item = get_item(conn, id)?.ok_or_else(|| "复习条目不存在".to_string())?;
    let d = parse_date(date)?;
    let mut stage = item.stage;
    let mut ease = item.ease;
    let mut lapses = item.lapses;
    match rating {
        "again" => {
            stage = 0;
            ease = (ease - 0.2).max(1.3);
            lapses += 1;
        }
        "hard" => {
            ease = (ease - 0.1).max(1.3);
        }
        "easy" => {
            stage += 2;
            ease = (ease + 0.15).min(2.8);
        }
        _ => {
            stage += 1;
        }
    }
    let graduated = stage as usize >= INTERVALS.len();
    let interval = if graduated {
        0
    } else {
        let base = INTERVALS[stage.max(0) as usize] as f64;
        let scaled = base * (ease / 2.0);
        let scaled = if rating == "hard" { (item.interval_days.max(1) as f64 * 1.2).max(1.0) } else { scaled };
        scaled.round().max(1.0) as i64
    };
    let next_due = if graduated { None } else { Some(ymd(d + Duration::days(interval))) };
    let status = if graduated { "graduated" } else { "active" };
    conn.execute(
        "UPDATE review_items SET stage = ?2, ease = ?3, lapses = ?4, interval_days = ?5, next_due_date = ?6, last_reviewed_date = ?7, status = ?8, updated_at = ?9 WHERE id = ?1",
        params![id, stage.min(INTERVALS.len() as i64), ease, lapses, interval, next_due, date, status, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    get_item(conn, id)?.ok_or_else(|| "复习条目不存在".to_string())
}

/// A review *task* was checked off without an explicit rating → "good",
/// unless the card was already rated today.
pub fn mark_reviewed_from_task(conn: &Connection, review_id: &str, date: &str) -> CmdResult<()> {
    if let Some(item) = get_item(conn, review_id)? {
        if item.last_reviewed_date.as_deref() == Some(date) {
            return Ok(());
        }
        rate_item(conn, review_id, "good", date)?;
    }
    Ok(())
}

pub fn remove_unreviewed_for_task(conn: &Connection, task_id: &str) -> CmdResult<()> {
    conn.execute(
        "UPDATE review_items SET deleted_at = ?2, updated_at = ?2
         WHERE source_task_id = ?1 AND last_reviewed_date IS NULL AND deleted_at IS NULL",
        params![task_id, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_due(conn: &Connection, date: &str) -> CmdResult<Vec<ReviewItem>> {
    let mut items = query_items(conn, "status = 'active' AND next_due_date IS NOT NULL AND next_due_date <= ?1", &[&date])?;
    items.sort_by(|a, b| a.next_due_date.cmp(&b.next_due_date).then(b.lapses.cmp(&a.lapses)));
    Ok(items)
}

pub fn list_queue(conn: &Connection, date: &str) -> CmdResult<ReviewQueue> {
    let d = parse_date(date)?;
    let due = list_due(conn, date)?;
    let horizon = ymd(d + Duration::days(7));
    let mut upcoming = query_items(
        conn,
        "status = 'active' AND next_due_date > ?1 AND next_due_date <= ?2",
        &[&date, &horizon],
    )?;
    upcoming.sort_by(|a, b| a.next_due_date.cmp(&b.next_due_date));
    let total_active: i64 = conn
        .query_row(
            "SELECT COUNT(1) FROM review_items WHERE status = 'active' AND deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(ReviewQueue { date: date.to_string(), due, upcoming, total_active })
}

pub fn list_all(conn: &Connection, include_inactive: bool) -> CmdResult<Vec<ReviewItem>> {
    let mut items = if include_inactive {
        query_items(conn, "1 = 1", &[])?
    } else {
        query_items(conn, "status = 'active'", &[])?
    };
    items.sort_by(|a, b| a.next_due_date.cmp(&b.next_due_date));
    Ok(items)
}

/// Due cards that are not on `date`'s plan (they wait for a later day).
pub fn backlog_after_plan(conn: &Connection, date: &str) -> CmdResult<i64> {
    conn.query_row(
        "SELECT COUNT(1) FROM review_items r
         WHERE r.deleted_at IS NULL AND r.status = 'active' AND r.next_due_date <= ?1
           AND NOT EXISTS (
             SELECT 1 FROM tasks t WHERE t.review_item_id = r.id AND t.plan_date = ?1 AND t.deleted_at IS NULL
           )",
        params![date],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

pub fn set_status(conn: &Connection, id: &str, status: &str) -> CmdResult<()> {
    let st = match status {
        "muted" => "muted",
        "graduated" => "graduated",
        _ => "active",
    };
    conn.execute(
        "UPDATE review_items SET status = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, st, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_item(conn: &Connection, id: &str) -> CmdResult<()> {
    conn.execute(
        "UPDATE review_items SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn update_content(conn: &Connection, id: &str, title: &str, content_md: &str, hint: &str) -> CmdResult<ReviewItem> {
    conn.execute(
        "UPDATE review_items SET title = ?2, content_md = ?3, hint = ?4, updated_at = ?5 WHERE id = ?1",
        params![id, title.trim(), content_md.trim(), hint.trim(), now_utc()],
    )
    .map_err(|e| e.to_string())?;
    get_item(conn, id)?.ok_or_else(|| "复习条目不存在".to_string())
}
