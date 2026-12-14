//! Actual time spent. Every minute that counts toward a weekly budget lives here:
//! completion top-ups, focus-timer sessions, and free-form "I did 2h of X" logs.

use rusqlite::{params, Connection};

use crate::db::{new_id, now_utc, parse_date};
use crate::models::{CmdResult, TimeLog};

pub fn daily_effort(conn: &Connection, day: &str) -> CmdResult<crate::models::DailyEffort> {
    conn.query_row(
        "WITH logs AS (
            SELECT l.minutes, COALESCE(t.slot, json_extract(g.spec_json, '$.slot'), 'focus') AS slot,
                   COALESCE(t.tier, 'routine') AS tier
            FROM time_logs l LEFT JOIN tasks t ON t.id=l.task_id LEFT JOIN goals g ON g.id=l.goal_id
            WHERE l.log_date=?1 AND l.deleted_at IS NULL
        )
        SELECT COALESCE(SUM(minutes) FILTER (WHERE slot != 'fragment' AND tier != 'bonus'), 0),
               COALESCE(SUM(minutes) FILTER (WHERE slot = 'fragment'), 0),
               COALESCE(SUM(minutes) FILTER (WHERE tier = 'review'), 0),
               COALESCE(SUM(minutes) FILTER (WHERE slot != 'fragment' AND tier = 'bonus'), 0) FROM logs",
        params![day],
        |r| Ok(crate::models::DailyEffort {
            focus: r.get(0)?, fragment: r.get(1)?, review: r.get(2)?, bonus: r.get(3)?,
        }),
    ).map_err(|e| e.to_string())
}

#[allow(clippy::too_many_arguments)]
pub fn insert_log(
    conn: &Connection,
    log_date: &str,
    goal_id: Option<&str>,
    section_id: Option<&str>,
    task_id: Option<&str>,
    minutes: i64,
    note: Option<&str>,
    source: &str,
) -> CmdResult<TimeLog> {
    parse_date(log_date)?;
    if minutes == 0 {
        return Err("时长不能为 0".to_string());
    }
    let minutes = minutes.clamp(-24 * 60, 24 * 60);
    let id = new_id();
    let ts = now_utc();
    conn.execute(
        "INSERT INTO time_logs(id, log_date, goal_id, section_id, task_id, minutes, note, source, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![id, log_date, goal_id, section_id, task_id, minutes, note, source, ts],
    )
    .map_err(|e| e.to_string())?;
    if source == "timer" {
        if let Some(tid) = task_id {
            // A checkmark (including from the agent) can arrive before the timer stops.
            conn.execute(
                "UPDATE time_logs SET deleted_at=?2, updated_at=?2
                 WHERE task_id=?1 AND source='estimate' AND deleted_at IS NULL",
                params![tid, ts],
            ).map_err(|e| e.to_string())?;
            refresh_task_actual(conn, tid)?;
        }
    }
    Ok(TimeLog {
        id,
        log_date: log_date.to_string(),
        goal_id: goal_id.map(str::to_string),
        section_id: section_id.map(str::to_string),
        task_id: task_id.map(str::to_string),
        minutes,
        note: note.map(str::to_string),
        source: source.to_string(),
        created_at: ts,
    })
}

pub fn sum_for_task(conn: &Connection, task_id: &str) -> CmdResult<i64> {
    conn.query_row(
        "SELECT COALESCE(SUM(minutes), 0) FROM time_logs WHERE task_id = ?1 AND deleted_at IS NULL",
        params![task_id],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

/// Recomputes the cached `tasks.actual_minutes` from the log.
pub fn refresh_task_actual(conn: &Connection, task_id: &str) -> CmdResult<()> {
    let total = sum_for_task(conn, task_id)?;
    let value: Option<i64> = if total > 0 { Some(total) } else { None };
    conn.execute(
        "UPDATE tasks SET actual_minutes = ?2 WHERE id = ?1",
        params![task_id, value],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Removes the automatic "completion top-up" when a task is unchecked.
/// Timer sessions stay: that time was really spent.
pub fn remove_completion_logs(conn: &Connection, task_id: &str) -> CmdResult<()> {
    conn.execute(
        "UPDATE time_logs SET deleted_at = ?2, updated_at = ?2
         WHERE task_id = ?1 AND source IN ('complete', 'estimate') AND deleted_at IS NULL",
        params![task_id, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Minutes logged for a routine in [start, end] (inclusive dates).
pub fn sum_for_goal(conn: &Connection, goal_id: &str, start: &str, end: &str) -> CmdResult<i64> {
    conn.query_row(
        "SELECT COALESCE(SUM(l.minutes), 0) FROM time_logs l LEFT JOIN tasks t ON l.task_id=t.id
         WHERE l.goal_id = ?1 AND l.log_date BETWEEN ?2 AND ?3 AND l.deleted_at IS NULL
           AND COALESCE(t.tier, '') != 'review' AND t.review_item_id IS NULL",
        params![goal_id, start, end],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

pub(super) struct CourseCredit {
    pub completed: i64,
    pub unit_minutes: i64,
    pub total: i64,
}

/// Credit curriculum tasks by completed units, and other work by logged time.
/// A unit's timer and completion top-up never count a second time, even across weeks.
pub(super) fn course_credit(
    conn: &Connection, goal: &crate::models::Goal, start: &str, end: &str,
) -> CmdResult<Option<CourseCredit>> {
    let units = goal.spec.curriculum.as_ref().map_or(0, |c| {
        if c.mode == "dated" { 1 } else { c.parts_per_session }
    });
    if units <= 0 {
        return Ok(None);
    }
    let completed: i64 = conn.query_row(
        "SELECT COALESCE(SUM(COALESCE(json_extract(meta_json, '$.completedParts'), 1)), 0)
         FROM tasks WHERE goal_id=?1 AND done_date BETWEEN ?2 AND ?3
           AND status='done' AND deleted_at IS NULL AND tier!='review' AND review_item_id IS NULL
           AND json_extract(meta_json, '$.curriculumKey') IS NOT NULL",
        params![goal.id, start, end], |r| r.get(0),
    ).map_err(|e| e.to_string())?;
    let extra: i64 = conn.query_row(
        "SELECT COALESCE(SUM(l.minutes), 0) FROM time_logs l LEFT JOIN tasks t ON t.id=l.task_id
         WHERE l.goal_id=?1 AND l.log_date BETWEEN ?2 AND ?3 AND l.deleted_at IS NULL
           AND (l.task_id IS NULL OR (t.deleted_at IS NULL AND t.tier!='review'
                AND t.review_item_id IS NULL AND json_extract(t.meta_json, '$.curriculumKey') IS NULL))",
        params![goal.id, start, end], |r| r.get(0),
    ).map_err(|e| e.to_string())?;
    let unit_minutes = (goal.default_est_minutes / units).max(1);
    Ok(Some(CourseCredit { completed, unit_minutes, total: completed * unit_minutes + extra }))
}

pub fn budget_credit(conn: &Connection, goal: &crate::models::Goal, start: &str, end: &str) -> CmdResult<i64> {
    match course_credit(conn, goal, start, end)? {
        Some(credit) => Ok(credit.total),
        None => sum_for_goal(conn, &goal.id, start, end),
    }
}

pub fn list_logs(conn: &Connection, start: &str, end: &str, goal_id: Option<&str>) -> CmdResult<Vec<TimeLog>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, log_date, goal_id, section_id, task_id, minutes, note, source, created_at
             FROM time_logs
             WHERE log_date >= ?1 AND log_date <= ?2 AND deleted_at IS NULL
               AND (?3 IS NULL OR goal_id = ?3)
             ORDER BY log_date DESC, created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![start, end, goal_id], |r| {
            Ok(TimeLog {
                id: r.get(0)?,
                log_date: r.get(1)?,
                goal_id: r.get(2)?,
                section_id: r.get(3)?,
                task_id: r.get(4)?,
                minutes: r.get(5)?,
                note: r.get(6)?,
                source: r.get(7)?,
                created_at: r.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

pub fn delete_log(conn: &Connection, id: &str) -> CmdResult<()> {
    let task_id: Option<String> = conn
        .query_row("SELECT task_id FROM time_logs WHERE id = ?1", params![id], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE time_logs SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    if let Some(t) = task_id {
        refresh_task_actual(conn, &t)?;
    }
    Ok(())
}

/// Ratio actual / estimate for a routine over its recent finished tasks.
/// Used to correct chronic under/over-estimation (clamped to 0.7..1.5).
pub fn estimate_ratio_for_goal(conn: &Connection, goal_id: &str, since: &str) -> CmdResult<Option<f64>> {
    let (n, est, act): (i64, i64, i64) = conn
        .query_row(
            "SELECT COUNT(1), COALESCE(SUM(est_minutes), 0), COALESCE(SUM(actual_minutes), 0)
             FROM tasks
             WHERE goal_id = ?1 AND status = 'done' AND actual_minutes IS NOT NULL
               AND done_date >= ?2 AND deleted_at IS NULL AND tier != 'review'",
            params![goal_id, since],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|e| e.to_string())?;
    if n < 3 || est <= 0 {
        return Ok(None);
    }
    Ok(Some((act as f64 / est as f64).clamp(0.7, 1.5)))
}
