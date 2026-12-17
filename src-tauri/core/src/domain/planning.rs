use chrono::{Datelike, Duration};
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::db::{get_app_settings, now_utc, parse_date, round_points, today_date_by_settings, ymd};
use crate::domain::insights::compute_load_calibration;
use crate::domain::{briefs, budget, reviews, routines, surprise, timelog};
use crate::domain::ledger::{
    current_balance, evaluate_mit_settlement, record_coin_delta, soft_delete_ledger_by_source,
};
use crate::models::{
    CmdResult, CompleteTaskResult, DayPlan, DayPlanBundle, Goal, GoalInput, PlaybookStep,
    RoutineSpec, Section, SectionInput, TaskInput, TaskItem,
};

/// Column list shared by every task SELECT (keep in sync with `row_to_task`).
pub const TASK_COLUMNS: &str = "id, plan_date, goal_id, section_id, tier, title, est_minutes, points, steps_json, status, completed_at, note, reschedule_reason, sort_order, created_at, updated_at, due_date, actual_minutes, source, auto_key, review_item_id, slot, user_touched, done_date, meta_json";

pub const GOAL_COLUMNS: &str = "id, title, kind, section_id, deadline_date, default_est_minutes, default_points, playbook_steps_json, notes, is_archived, sort_order, created_at, updated_at, spec_json";

pub const VALID_TIERS: [&str; 4] = ["core", "routine", "bonus", "review"];

pub fn normalize_tier(raw: &str) -> &'static str {
    match raw.trim() {
        "core" => "core",
        "bonus" => "bonus",
        "review" => "review",
        _ => "routine",
    }
}

pub fn normalize_slot(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim) {
        Some("fragment") => "fragment",
        _ => "focus",
    }
}

const PALETTE: [&str; 6] = [
    "#F0607F", "#3E9E6A", "#7A66E8", "#1F93CC", "#E0A100", "#B86BD6",
];

pub fn list_sections(conn: &Connection, include_archived: bool) -> CmdResult<Vec<Section>> {
    let sql = if include_archived {
        "SELECT id, name, color, unit, default_est_minutes, default_points, is_archived, sort_order, created_at, updated_at
         FROM sections WHERE deleted_at IS NULL ORDER BY is_archived ASC, sort_order ASC, created_at ASC"
    } else {
        "SELECT id, name, color, unit, default_est_minutes, default_points, is_archived, sort_order, created_at, updated_at
         FROM sections WHERE deleted_at IS NULL AND is_archived = 0 ORDER BY sort_order ASC, created_at ASC"
    };
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Section {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
                unit: row.get(3)?,
                default_est_minutes: row.get(4)?,
                default_points: row.get(5)?,
                is_archived: row.get::<_, i64>(6)? != 0,
                sort_order: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

pub fn upsert_section(conn: &Connection, input: SectionInput) -> CmdResult<Section> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err("板块名称不能为空".to_string());
    }
    let color = if input.color.trim().is_empty() {
        PALETTE[0].to_string()
    } else {
        input.color.trim().to_string()
    };
    let unit = if input.unit.trim().is_empty() {
        "次".to_string()
    } else {
        input.unit.trim().to_string()
    };
    let est = input.default_est_minutes.clamp(5, 600);
    let pts = round_points(input.default_points.max(0.0));
    let archived = input.is_archived.unwrap_or(false);
    let ts = now_utc();

    if let Some(id) = input.id.filter(|s| !s.trim().is_empty()) {
        let sort_order = match input.sort_order {
            Some(v) => v,
            None => conn
                .query_row(
                    "SELECT sort_order FROM sections WHERE id = ?1",
                    params![id],
                    |r| r.get(0),
                )
                .unwrap_or(0),
        };
        conn.execute(
            "UPDATE sections
             SET name = ?2, color = ?3, unit = ?4, default_est_minutes = ?5,
                 default_points = ?6, is_archived = ?7, sort_order = ?8, updated_at = ?9
             WHERE id = ?1 AND deleted_at IS NULL",
            params![id, name, color, unit, est, pts, i64::from(archived), sort_order, ts],
        )
        .map_err(|e| e.to_string())?;
        return get_section_by_id(conn, &id)?
            .ok_or_else(|| "板块不存在".to_string());
    }

    let next_order: i64 = input.sort_order.unwrap_or_else(|| {
        conn.query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM sections WHERE deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0)
    });
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO sections(id, name, color, unit, default_est_minutes, default_points, is_archived, sort_order, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![id, name, color, unit, est, pts, i64::from(archived), next_order, ts, ts],
    )
    .map_err(|e| e.to_string())?;
    get_section_by_id(conn, &id)?.ok_or_else(|| "创建板块失败".to_string())
}

pub fn get_section_by_id(conn: &Connection, id: &str) -> CmdResult<Option<Section>> {
    conn.query_row(
        "SELECT id, name, color, unit, default_est_minutes, default_points, is_archived, sort_order, created_at, updated_at
         FROM sections WHERE id = ?1 AND deleted_at IS NULL",
        params![id],
        |row| {
            Ok(Section {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
                unit: row.get(3)?,
                default_est_minutes: row.get(4)?,
                default_points: row.get(5)?,
                is_archived: row.get::<_, i64>(6)? != 0,
                sort_order: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn find_or_create_section_by_name(conn: &Connection, raw_name: &str) -> CmdResult<(Section, bool)> {
    let name = raw_name.trim();
    let target = if name.is_empty() { "未分类" } else { name };
    let existing = list_sections(conn, true)?;
    if let Some(found) = existing
        .iter()
        .find(|s| s.name.trim().eq_ignore_ascii_case(target))
    {
        if found.is_archived {
            conn.execute(
                "UPDATE sections SET is_archived = 0, updated_at = ?2 WHERE id = ?1",
                params![found.id, now_utc()],
            )
            .map_err(|e| e.to_string())?;
            let refreshed = get_section_by_id(conn, &found.id)?.unwrap_or_else(|| found.clone());
            return Ok((refreshed, false));
        }
        return Ok((found.clone(), false));
    }

    let settings = get_app_settings(conn)?;
    let color = PALETTE[existing.len() % PALETTE.len()].to_string();
    let created = upsert_section(
        conn,
        SectionInput {
            id: None,
            name: target.to_string(),
            color,
            unit: "次".to_string(),
            default_est_minutes: settings.default_est_minutes,
            default_points: settings.default_task_points,
            is_archived: Some(false),
            sort_order: None,
        },
    )?;
    Ok((created, true))
}

pub fn delete_section(conn: &Connection, id: &str) -> CmdResult<()> {
    let ts = now_utc();
    conn.execute(
        "UPDATE sections SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn reorder_sections(conn: &Connection, ordered_ids: &[String]) -> CmdResult<()> {
    let ts = now_utc();
    for (idx, id) in ordered_ids.iter().enumerate() {
        conn.execute(
            "UPDATE sections SET sort_order = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL",
            params![id, idx as i64, ts],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn list_goals(conn: &Connection, include_archived: bool) -> CmdResult<Vec<Goal>> {
    let sql = if include_archived {
        format!("SELECT {GOAL_COLUMNS} FROM goals WHERE deleted_at IS NULL ORDER BY is_archived ASC, sort_order ASC, created_at ASC")
    } else {
        format!("SELECT {GOAL_COLUMNS} FROM goals WHERE deleted_at IS NULL AND is_archived = 0 ORDER BY sort_order ASC, created_at ASC")
    };
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], row_to_goal)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

pub fn row_to_goal(row: &rusqlite::Row<'_>) -> rusqlite::Result<Goal> {
    let steps_raw: String = row.get(7)?;
    let steps = serde_json::from_str::<Vec<PlaybookStep>>(&steps_raw).unwrap_or_default();
    let spec_raw: String = row.get(13)?;
    let spec = serde_json::from_str::<RoutineSpec>(&spec_raw).unwrap_or_default();
    Ok(Goal {
        id: row.get(0)?,
        title: row.get(1)?,
        kind: row.get(2)?,
        section_id: row.get(3)?,
        deadline_date: row.get(4)?,
        default_est_minutes: row.get(5)?,
        default_points: row.get(6)?,
        playbook_steps: steps,
        notes: row.get(8)?,
        is_archived: row.get::<_, i64>(9)? != 0,
        sort_order: row.get(10)?,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
        spec,
    })
}

pub fn get_goal_by_id(conn: &Connection, id: &str) -> CmdResult<Option<Goal>> {
    conn.query_row(
        &format!("SELECT {GOAL_COLUMNS} FROM goals WHERE id = ?1 AND deleted_at IS NULL"),
        params![id],
        row_to_goal,
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// Persists only the spec of a routine (used for curriculum progress, pauses...).
pub fn save_goal_spec(conn: &Connection, goal_id: &str, spec: &RoutineSpec) -> CmdResult<()> {
    let raw = serde_json::to_string(spec).map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE goals SET spec_json = ?2, updated_at = ?3 WHERE id = ?1",
        params![goal_id, raw, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn upsert_goal(conn: &Connection, input: GoalInput) -> CmdResult<Goal> {
    let title = input.title.trim();
    if title.is_empty() {
        return Err("目标名称不能为空".to_string());
    }
    let kind = if input.kind == "routine" {
        "routine"
    } else {
        "goal"
    };
    if let Some(ref d) = input.deadline_date {
        if !d.trim().is_empty() {
            parse_date(d)?;
        }
    }
    let deadline = input
        .deadline_date
        .and_then(|d| {
            let t = d.trim().to_string();
            if t.is_empty() { None } else { Some(t) }
        });
    let steps: Vec<PlaybookStep> = input
        .playbook_steps
        .into_iter()
        .filter(|s| !s.title.trim().is_empty())
        .map(|s| PlaybookStep {
            id: if s.id.trim().is_empty() {
                Uuid::new_v4().to_string()
            } else {
                s.id
            },
            title: s.title.trim().to_string(),
            est_minutes: s.est_minutes.filter(|m| *m > 0),
            done: false,
        })
        .collect();
    let steps_json = serde_json::to_string(&steps).map_err(|e| e.to_string())?;
    let est = input.default_est_minutes.clamp(1, 720);
    let pts = round_points(input.default_points.max(0.0));
    let archived = input.is_archived.unwrap_or(false);
    let ts = now_utc();
    let spec_json_new = match &input.spec {
        Some(spec) => Some(serde_json::to_string(&routines::sanitize_spec(spec.clone())).map_err(|e| e.to_string())?),
        None => None,
    };

    if let Some(id) = input.id.filter(|s| !s.trim().is_empty()) {
        let sort_order = input.sort_order.unwrap_or_else(|| {
            conn.query_row(
                "SELECT sort_order FROM goals WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .unwrap_or(0)
        });
        conn.execute(
            "UPDATE goals
             SET title = ?2, kind = ?3, section_id = ?4, deadline_date = ?5,
                 default_est_minutes = ?6, default_points = ?7, playbook_steps_json = ?8,
                 notes = ?9, is_archived = ?10, sort_order = ?11, updated_at = ?12,
                 spec_json = COALESCE(?13, spec_json)
             WHERE id = ?1 AND deleted_at IS NULL",
            params![
                id,
                title,
                kind,
                input.section_id,
                deadline,
                est,
                pts,
                steps_json,
                input.notes.trim(),
                i64::from(archived),
                sort_order,
                ts,
                spec_json_new
            ],
        )
        .map_err(|e| e.to_string())?;
        return get_goal_by_id(conn, &id)?.ok_or_else(|| "目标不存在".to_string());
    }

    let next_order: i64 = input.sort_order.unwrap_or_else(|| {
        conn.query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM goals WHERE deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0)
    });
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO goals(id, title, kind, section_id, deadline_date, default_est_minutes, default_points, playbook_steps_json, notes, is_archived, sort_order, created_at, updated_at, spec_json)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        params![
            id,
            title,
            kind,
            input.section_id,
            deadline,
            est,
            pts,
            steps_json,
            input.notes.trim(),
            i64::from(archived),
            next_order,
            ts,
            ts,
            spec_json_new.unwrap_or_else(|| "{}".to_string())
        ],
    )
    .map_err(|e| e.to_string())?;
    get_goal_by_id(conn, &id)?.ok_or_else(|| "创建目标失败".to_string())
}

pub fn delete_goal(conn: &Connection, id: &str) -> CmdResult<()> {
    let ts = now_utc();
    conn.execute(
        "UPDATE goals SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn sync_task_steps_to_goal(conn: &Connection, task_id: &str) -> CmdResult<Goal> {
    let task = get_task_by_id(conn, task_id)?.ok_or_else(|| "任务不存在".to_string())?;
    let goal_id = task
        .goal_id
        .ok_or_else(|| "该任务未关联目标模板，无法回写步骤".to_string())?;
    let clean_steps: Vec<PlaybookStep> = task
        .steps
        .into_iter()
        .map(|s| PlaybookStep {
            id: s.id,
            title: s.title,
            est_minutes: s.est_minutes,
            done: false,
        })
        .collect();
    let json = serde_json::to_string(&clean_steps).map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE goals SET playbook_steps_json = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL",
        params![goal_id, json, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    get_goal_by_id(conn, &goal_id)?.ok_or_else(|| "目标不存在".to_string())
}

pub fn ensure_day_plan(conn: &Connection, plan_date: &str) -> CmdResult<DayPlan> {
    parse_date(plan_date)?;
    if let Some(existing) = get_day_plan_optional(conn, plan_date)? {
        return Ok(existing);
    }
    let id = Uuid::new_v4().to_string();
    let ts = now_utc();
    conn.execute(
        "INSERT INTO day_plans(id, plan_date, status, mit_stake_coins, mit_stake_settled, mit_bonus_awarded, feeling, excused_disruption, disruption_note, created_at, updated_at)
         VALUES(?1, ?2, 'unplanned', 0.0, 0, 0, NULL, 0, NULL, ?3, ?4)",
        params![id, plan_date, ts, ts],
    )
    .map_err(|e| e.to_string())?;
    get_day_plan_optional(conn, plan_date)?.ok_or_else(|| "创建日计划失败".to_string())
}

pub fn get_day_plan_optional(conn: &Connection, plan_date: &str) -> CmdResult<Option<DayPlan>> {
    conn.query_row(
        "SELECT id, plan_date, status, mit_stake_coins, mit_stake_settled, mit_bonus_awarded, feeling, excused_disruption, disruption_note, created_at, updated_at, capacity_minutes, auto_planned_at
         FROM day_plans WHERE plan_date = ?1 AND deleted_at IS NULL",
        params![plan_date],
        |row| {
            Ok(DayPlan {
                id: row.get(0)?,
                plan_date: row.get(1)?,
                status: row.get(2)?,
                mit_stake_coins: row.get(3)?,
                mit_stake_settled: row.get::<_, i64>(4)? != 0,
                mit_bonus_awarded: row.get::<_, i64>(5)? != 0,
                feeling: row.get(6)?,
                excused_disruption: row.get::<_, i64>(7)? != 0,
                disruption_note: row.get(8)?,
                created_at: row.get(9)?,
                updated_at: row.get(10)?,
                capacity_minutes: row.get(11)?,
                auto_planned_at: row.get(12)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn row_to_task(row: &rusqlite::Row<'_>) -> rusqlite::Result<TaskItem> {
    let steps_raw: String = row.get(8)?;
    let steps = serde_json::from_str::<Vec<PlaybookStep>>(&steps_raw).unwrap_or_default();
    let meta_raw: String = row.get(24)?;
    let meta = serde_json::from_str::<serde_json::Value>(&meta_raw)
        .unwrap_or_else(|_| serde_json::json!({}));
    Ok(TaskItem {
        id: row.get(0)?,
        plan_date: row.get(1)?,
        goal_id: row.get(2)?,
        section_id: row.get(3)?,
        tier: row.get(4)?,
        title: row.get(5)?,
        est_minutes: row.get(6)?,
        points: row.get(7)?,
        steps,
        status: row.get(9)?,
        completed_at: row.get(10)?,
        note: row.get(11)?,
        reschedule_reason: row.get(12)?,
        sort_order: row.get(13)?,
        created_at: row.get(14)?,
        updated_at: row.get(15)?,
        due_date: row.get(16)?,
        actual_minutes: row.get(17)?,
        source: row.get(18)?,
        auto_key: row.get(19)?,
        review_item_id: row.get(20)?,
        slot: row.get(21)?,
        user_touched: row.get::<_, i64>(22)? != 0,
        done_date: row.get(23)?,
        meta,
    })
}

pub fn get_task_by_id(conn: &Connection, id: &str) -> CmdResult<Option<TaskItem>> {
    conn.query_row(
        &format!("SELECT {TASK_COLUMNS} FROM tasks WHERE id = ?1 AND deleted_at IS NULL"),
        params![id],
        row_to_task,
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn query_tasks(conn: &Connection, where_sql: &str, args: &[&dyn rusqlite::ToSql]) -> CmdResult<Vec<TaskItem>> {
    let sql = format!("SELECT {TASK_COLUMNS} FROM tasks WHERE deleted_at IS NULL AND ({where_sql}) ORDER BY plan_date ASC, sort_order ASC, created_at ASC");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(args, row_to_task)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

/// Tasks whose *start* date is `plan_date` (what the Markdown editor owns).
pub fn list_tasks_for_date(conn: &Connection, plan_date: &str) -> CmdResult<Vec<TaskItem>> {
    query_tasks(conn, "plan_date = ?1", &[&plan_date])
}

/// Everything visible on `date`: tasks starting that day plus multi-day windows
/// covering it (pending ones, or ones finished on/after that day).
pub fn list_tasks_active_on(conn: &Connection, date: &str) -> CmdResult<Vec<TaskItem>> {
    let mut rows = query_tasks(
        conn,
        "plan_date = ?1
         OR (due_date IS NOT NULL AND plan_date < ?1 AND due_date >= ?1
             AND (status = 'pending' OR (status = 'done' AND done_date >= ?1)))",
        &[&date],
    )?;
    // Same-day tasks first in their saved order, multi-day carry-ins after.
    rows.sort_by(|a, b| {
        let a_carry = a.plan_date.as_str() != date;
        let b_carry = b.plan_date.as_str() != date;
        a_carry.cmp(&b_carry).then(a.sort_order.cmp(&b.sort_order))
    });
    Ok(rows)
}

/// Pending tasks whose window ended on `date` (yesterday's leftovers).
pub fn list_leftovers_ending_on(conn: &Connection, date: &str) -> CmdResult<Vec<TaskItem>> {
    query_tasks(
        conn,
        "status = 'pending' AND COALESCE(due_date, plan_date) = ?1",
        &[&date],
    )
}

pub fn upsert_task(conn: &Connection, input: TaskInput) -> CmdResult<TaskItem> {
    parse_date(&input.plan_date)?;
    let title = input.title.trim();
    if title.is_empty() {
        return Err("任务标题不能为空".to_string());
    }
    ensure_day_plan(conn, &input.plan_date)?;

    let tier = normalize_tier(&input.tier);
    let est = input.est_minutes.clamp(1, 24 * 60);
    let due_date = match input.due_date.as_deref().map(str::trim) {
        Some(d) if !d.is_empty() => {
            let dd = parse_date(d)?;
            let start = parse_date(&input.plan_date)?;
            if dd < start {
                return Err("截止日期不能早于开始日期".to_string());
            }
            if dd == start { None } else { Some(ymd(dd)) }
        }
        _ => None,
    };
    let slot = normalize_slot(input.slot.as_deref());
    let source = match input.source.as_deref() {
        Some("agent") => "agent",
        Some("review") => "review",
        Some("auto") => "auto",
        _ => "manual",
    };
    let pts = round_points(input.points.max(0.0));
    let steps: Vec<PlaybookStep> = input
        .steps
        .into_iter()
        .filter(|s| !s.title.trim().is_empty())
        .map(|s| PlaybookStep {
            id: if s.id.trim().is_empty() {
                Uuid::new_v4().to_string()
            } else {
                s.id
            },
            title: s.title.trim().to_string(),
            est_minutes: s.est_minutes.filter(|m| *m > 0),
            done: s.done,
        })
        .collect();
    let steps_json = serde_json::to_string(&steps).map_err(|e| e.to_string())?;
    let note = input.note.and_then(|n| {
        let t = n.trim().to_string();
        if t.is_empty() { None } else { Some(t) }
    });
    let ts = now_utc();

    if let Some(id) = input.id.filter(|s| !s.trim().is_empty()) {
        let sort_order = input.sort_order.unwrap_or_else(|| {
            conn.query_row(
                "SELECT sort_order FROM tasks WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .unwrap_or(0)
        });
        let meta_json = match &input.meta {
            Some(m) => Some(serde_json::to_string(m).map_err(|e| e.to_string())?),
            None => None,
        };
        // Any edit to a scheduler-owned task pins it: the scheduler won't overwrite it.
        conn.execute(
            "UPDATE tasks
             SET plan_date = ?2, goal_id = ?3, section_id = ?4, tier = ?5,
                 title = ?6, est_minutes = ?7, points = ?8, steps_json = ?9,
                 note = ?10, sort_order = ?11, updated_at = ?12, due_date = ?13, slot = ?14,
                 meta_json = COALESCE(?15, meta_json),
                 user_touched = CASE WHEN source = 'auto' THEN 1 ELSE user_touched END
             WHERE id = ?1 AND deleted_at IS NULL",
            params![
                id,
                input.plan_date,
                input.goal_id,
                input.section_id,
                tier,
                title,
                est,
                pts,
                steps_json,
                note,
                sort_order,
                ts,
                due_date,
                slot,
                meta_json
            ],
        )
        .map_err(|e| e.to_string())?;
        return get_task_by_id(conn, &id)?.ok_or_else(|| "任务不存在".to_string());
    }

    let next_order: i64 = input.sort_order.unwrap_or_else(|| {
        conn.query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM tasks WHERE plan_date = ?1 AND deleted_at IS NULL",
            params![input.plan_date],
            |r| r.get(0),
        )
        .unwrap_or(0)
    });
    let id = Uuid::new_v4().to_string();
    let meta_json = serde_json::to_string(&input.meta.clone().unwrap_or_else(|| serde_json::json!({})))
        .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO tasks(id, plan_date, goal_id, section_id, tier, title, est_minutes, points, steps_json, status, completed_at, note, reschedule_reason, sort_order, created_at, updated_at, due_date, source, slot, meta_json)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pending', NULL, ?10, NULL, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
        params![
            id,
            input.plan_date,
            input.goal_id,
            input.section_id,
            tier,
            title,
            est,
            pts,
            steps_json,
            note,
            next_order,
            ts,
            ts,
            due_date,
            source,
            slot,
            meta_json
        ],
    )
    .map_err(|e| e.to_string())?;

    // Activate day plan automatically once a task is added
    conn.execute(
        "UPDATE day_plans SET status = CASE WHEN status = 'unplanned' THEN 'active' ELSE status END, updated_at = ?2 WHERE plan_date = ?1",
        params![input.plan_date, ts],
    )
    .map_err(|e| e.to_string())?;

    get_task_by_id(conn, &id)?.ok_or_else(|| "创建任务失败".to_string())
}

pub fn toggle_task_complete(
    conn: &Connection,
    task_id: &str,
    done: bool,
    note: Option<String>,
) -> CmdResult<CompleteTaskResult> {
    complete_task_ex(conn, task_id, done, note, None, None)
}

/// Completes / un-completes a task.
/// * `actual_minutes`: total minutes really spent (None = keep timer logs, else estimate).
/// * `make_review`: force (Some(true)) or suppress (Some(false)) a review item; None = routine policy.
pub fn complete_task_ex(
    conn: &Connection,
    task_id: &str,
    done: bool,
    note: Option<String>,
    actual_minutes: Option<i64>,
    make_review: Option<bool>,
) -> CmdResult<CompleteTaskResult> {
    complete_session(conn, task_id, done, note, actual_minutes, make_review, None)
}

/// Moves a just-recorded completion onto an earlier day (back-filling "I did X yesterday"),
/// so yesterday's work doesn't count against today's capacity or budget.
pub fn set_completion_date(conn: &Connection, task_id: &str, date: &str) -> CmdResult<()> {
    parse_date(date)?;
    conn.execute("UPDATE tasks SET done_date = ?2 WHERE id = ?1 AND status = 'done'", params![task_id, date])
        .map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE time_logs SET log_date = ?2, updated_at = ?3
         WHERE task_id = ?1 AND deleted_at IS NULL AND source IN ('complete', 'estimate')",
        params![task_id, date, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Return only rows changed by this click, so undo preserves a partial check-in.
pub fn complete_task_group(
    conn: &mut Connection,
    task_ids: &[String],
    done: bool,
) -> CmdResult<Vec<CompleteTaskResult>> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut changed = Vec::new();
    for id in task_ids {
        let task = get_task_by_id(&tx, id)?.ok_or("任务已不存在，请刷新计划")?;
        if !matches!(task.status.as_str(), "pending" | "done") {
            return Err("任务状态已变化，请刷新计划".into());
        }
        if (task.status == "done") != done {
            changed.push(complete_task_ex(&tx, id, done, None, None, None)?);
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(changed)
}

pub fn complete_session(
    conn: &Connection,
    task_id: &str,
    done: bool,
    note: Option<String>,
    actual_minutes: Option<i64>,
    make_review: Option<bool>,
    completed_parts: Option<i64>,
) -> CmdResult<CompleteTaskResult> {
    let task = get_task_by_id(conn, task_id)?.ok_or_else(|| "任务不存在".to_string())?;
    let ts = now_utc();
    let today = ymd(today_date_by_settings(conn)?);

    let mut awarded = 0.0;
    let mut mit_bonus = 0.0;
    let mut mit_refund = 0.0;
    let mut review_item = None;
    let mut sticker = None;
    let mut all_core_done = false;

    if done {
        if task.status != "done" {
            let mut estimate = task.est_minutes;
            if let Some(keys) = task.meta["partKeys"].as_array() {
                let planned = keys.len() as i64;
                let count = completed_parts.unwrap_or(planned);
                if !(1..=planned).contains(&count) {
                    return Err(format!("本次可以完成 1–{planned} 个视频"));
                }
                estimate = estimate * count / planned;
                conn.execute(
                    "UPDATE tasks SET meta_json=json_set(meta_json, '$.completedParts', ?2) WHERE id=?1",
                    params![task_id, count],
                ).map_err(|e| e.to_string())?;
            }
            let final_note = note
                .and_then(|n| {
                    let t = n.trim().to_string();
                    if t.is_empty() { None } else { Some(t) }
                })
                .or(task.note.clone());
            // A task finished "today" while it was planned for a later day still counts today.
            let done_date = today;
            conn.execute(
                "UPDATE tasks SET status = 'done', completed_at = ?2, note = ?3, updated_at = ?2, done_date = ?4 WHERE id = ?1",
                params![task_id, ts, final_note, done_date],
            )
            .map_err(|e| e.to_string())?;

            // Time accounting: top up the logs so the task's total equals the real effort.
            let logged = timelog::sum_for_task(conn, task_id)?;
            let target_total = actual_minutes.filter(|m| *m > 0).unwrap_or(if logged > 0 { logged } else { estimate });
            if target_total > logged {
                timelog::insert_log(
                    conn,
                    &done_date,
                    task.goal_id.as_deref(),
                    Some(&task.section_id),
                    Some(task_id),
                    target_total - logged,
                    None,
                    if actual_minutes.is_some_and(|m| m > 0) { "complete" } else { "estimate" },
                )?;
            }
            timelog::refresh_task_actual(conn, task_id)?;

            if task.points > 0.0 {
                let (applied, _) = record_coin_delta(
                    conn,
                    "task",
                    task_id,
                    task.points,
                    Some(&format!("完成任务：{}", task.title)),
                )?;
                awarded = applied;
            }
            let (b, r) = evaluate_mit_settlement(conn, &task.plan_date)?;
            mit_bonus = b;
            mit_refund = r;
            all_core_done = b > 0.0 || r > 0.0;

            // Curriculum progress + review candidate + review rescheduling
            let fresh = get_task_by_id(conn, task_id)?.ok_or_else(|| "任务不存在".to_string())?;
            routines::on_task_completed(conn, &fresh)?;
            if let Some(rid) = &fresh.review_item_id {
                reviews::mark_reviewed_from_task(conn, rid, &done_date)?;
            } else {
                review_item = reviews::maybe_create_from_task(conn, &fresh, make_review)?;
            }
            sticker = surprise::roll_on_completion(conn, &fresh, all_core_done)?;
        }
    } else if task.status == "done" {
        conn.execute(
            "UPDATE tasks SET status = 'pending', completed_at = NULL, done_date = NULL, updated_at = ?2,
                meta_json = json_remove(meta_json, '$.completedParts') WHERE id = ?1",
            params![task_id, ts],
        )
        .map_err(|e| e.to_string())?;
        let _ = soft_delete_ledger_by_source(conn, "task", task_id)?;
        timelog::remove_completion_logs(conn, task_id)?;
        timelog::refresh_task_actual(conn, task_id)?;
        routines::on_task_uncompleted(conn, &task)?;
        reviews::remove_unreviewed_for_task(conn, task_id)?;
    }

    let updated = get_task_by_id(conn, task_id)?.ok_or_else(|| "任务不存在".to_string())?;
    Ok(CompleteTaskResult {
        task: updated,
        awarded_points: awarded,
        mit_bonus_awarded: mit_bonus,
        mit_stake_refunded: mit_refund,
        coin_balance: current_balance(conn)?,
        review_item,
        sticker,
        all_core_done,
    })
}

pub fn toggle_task_step(
    conn: &Connection,
    task_id: &str,
    step_id: &str,
    done: bool,
) -> CmdResult<TaskItem> {
    let mut task = get_task_by_id(conn, task_id)?.ok_or_else(|| "任务不存在".to_string())?;
    for step in &mut task.steps {
        if step.id == step_id {
            step.done = done;
        }
    }
    let json = serde_json::to_string(&task.steps).map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE tasks SET steps_json = ?2, updated_at = ?3, user_touched = 1 WHERE id = ?1",
        params![task_id, json, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    get_task_by_id(conn, task_id)?.ok_or_else(|| "任务不存在".to_string())
}

pub fn delete_task(conn: &Connection, task_id: &str) -> CmdResult<f64> {
    let ts = now_utc();
    conn.execute(
        "UPDATE tasks SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![task_id, ts],
    )
    .map_err(|e| e.to_string())?;
    soft_delete_ledger_by_source(conn, "task", task_id)
}

pub fn defer_or_drop_task(
    conn: &Connection,
    task_id: &str,
    action: &str, // "move_to_date" | "return_to_pool" | "drop"
    target_date: Option<&str>,
    reason: Option<&str>,
) -> CmdResult<()> {
    let task = get_task_by_id(conn, task_id)?.ok_or_else(|| "任务不存在".to_string())?;
    let ts = now_utc();
    let clean_reason = reason.and_then(|r| {
        let t = r.trim();
        if t.is_empty() { None } else { Some(t.to_string()) }
    });

    match action {
        "move_to_date" => {
            let dest = target_date.ok_or_else(|| "缺少目标日期".to_string())?;
            parse_date(dest)?;
            ensure_day_plan(conn, dest)?;
            conn.execute(
                "UPDATE tasks
                 SET plan_date = ?2, status = 'pending', reschedule_reason = ?3, updated_at = ?4,
                     user_touched = 1, due_date = CASE WHEN due_date > ?2 THEN due_date END
                 WHERE id = ?1",
                params![task_id, dest, clean_reason, ts],
            )
            .map_err(|e| e.to_string())?;
            conn.execute(
                "UPDATE day_plans SET status = CASE WHEN status = 'unplanned' THEN 'active' ELSE status END, updated_at = ?2 WHERE plan_date = ?1",
                params![dest, ts],
            )
            .map_err(|e| e.to_string())?;
        }
        "return_to_pool" => {
            if task.goal_id.is_none() {
                let _ = upsert_goal(
                    conn,
                    GoalInput {
                        id: None,
                        title: task.title.clone(),
                        kind: "goal".to_string(),
                        section_id: task.section_id.clone(),
                        deadline_date: None,
                        default_est_minutes: task.est_minutes,
                        default_points: task.points,
                        playbook_steps: task.steps.clone(),
                        notes: task.note.clone().unwrap_or_default(),
                        is_archived: Some(false),
                        sort_order: None,
                        spec: None,
                    },
                )?;
            }
            conn.execute(
                "UPDATE tasks SET status = 'deferred', reschedule_reason = ?2, updated_at = ?3 WHERE id = ?1",
                params![task_id, clean_reason, ts],
            )
            .map_err(|e| e.to_string())?;
        }
        "drop" => {
            conn.execute(
                "UPDATE tasks SET status = 'dropped', reschedule_reason = ?2, updated_at = ?3 WHERE id = ?1",
                params![task_id, clean_reason, ts],
            )
            .map_err(|e| e.to_string())?;
        }
        _ => return Err(format!("不支持的处理动作: {action}")),
    }

    let _ = evaluate_mit_settlement(conn, &task.plan_date)?;
    Ok(())
}

pub fn lock_day_plan(
    conn: &Connection,
    plan_date: &str,
    stake_coins: f64,
) -> CmdResult<DayPlanBundle> {
    let plan = ensure_day_plan(conn, plan_date)?;
    let ts = now_utc();

    let mut actual_stake = plan.mit_stake_coins;
    if stake_coins > 0.0 && plan.mit_stake_coins <= 0.0 {
        let bal = current_balance(conn)?;
        let capped = round_points(stake_coins.min(bal).clamp(0.0, 50.0));
        if capped > 0.0 {
            let (applied, _) = record_coin_delta(
                conn,
                "mit_stake",
                &plan.id,
                -capped,
                Some(&format!("{plan_date} 主线承诺押注")),
            )?;
            actual_stake = (-applied).max(0.0);
        }
    }

    conn.execute(
        "UPDATE day_plans
         SET status = 'active', mit_stake_coins = ?2, updated_at = ?3
         WHERE id = ?1",
        params![plan.id, actual_stake, ts],
    )
    .map_err(|e| e.to_string())?;

    let _ = evaluate_mit_settlement(conn, plan_date)?;
    get_day_plan_bundle(conn, Some(plan_date.to_string()))
}

pub fn set_day_feeling(
    conn: &Connection,
    plan_date: &str,
    feeling: Option<String>,
    wrap_day: bool,
) -> CmdResult<DayPlan> {
    let plan = ensure_day_plan(conn, plan_date)?;
    let normalized = feeling.and_then(|f| {
        let t = f.trim().to_string();
        match t.as_str() {
            "easy" | "steady" | "strained" | "fatigued" => Some(t),
            _ => None,
        }
    });
    let next_status = if wrap_day { "wrapped" } else { &plan.status };
    let ts = now_utc();
    conn.execute(
        "UPDATE day_plans SET feeling = ?2, status = ?3, updated_at = ?4 WHERE id = ?1",
        params![plan.id, normalized, next_status, ts],
    )
    .map_err(|e| e.to_string())?;
    ensure_day_plan(conn, plan_date)
}

pub fn count_weekly_excused_disruptions(conn: &Connection, date_str: &str) -> CmdResult<i64> {
    let d = parse_date(date_str)?;
    let days_from_mon = d.weekday().num_days_from_monday() as i64;
    let week_start = (d - Duration::days(days_from_mon))
        .format("%Y-%m-%d")
        .to_string();
    let week_end = (d + Duration::days(6 - days_from_mon))
        .format("%Y-%m-%d")
        .to_string();
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(1) FROM day_plans
             WHERE plan_date >= ?1 AND plan_date <= ?2
               AND excused_disruption = 1
               AND deleted_at IS NULL",
            params![week_start, week_end],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(count)
}

pub fn mark_day_disruption(
    conn: &Connection,
    plan_date: &str,
    reason: &str,
    use_excuse_shield: bool,
    defer_pending_to_tomorrow: bool,
) -> CmdResult<DayPlanBundle> {
    let plan = ensure_day_plan(conn, plan_date)?;
    let settings = get_app_settings(conn)?;
    let used = count_weekly_excused_disruptions(conn, plan_date)?;
    let grant_excuse =
        use_excuse_shield && (plan.excused_disruption || used < settings.weekly_excused_limit);
    let ts = now_utc();

    if grant_excuse && plan.mit_stake_coins > 0.0 && !plan.mit_stake_settled {
        let _ = record_coin_delta(
            conn,
            "mit_stake_refund",
            &plan.id,
            plan.mit_stake_coins,
            Some(&format!("{plan_date} 生活意外豁免，退还承诺押注")),
        )?;
        conn.execute(
            "UPDATE day_plans SET mit_stake_settled = 1, updated_at = ?2 WHERE id = ?1",
            params![plan.id, ts],
        )
        .map_err(|e| e.to_string())?;
    }

    conn.execute(
        "UPDATE day_plans
         SET excused_disruption = ?2, disruption_note = ?3, updated_at = ?4
         WHERE id = ?1",
        params![plan.id, i64::from(grant_excuse), reason.trim(), ts],
    )
    .map_err(|e| e.to_string())?;

    if defer_pending_to_tomorrow {
        let next_date = (parse_date(plan_date)? + Duration::days(1))
            .format("%Y-%m-%d")
            .to_string();
        let tasks = list_tasks_active_on(conn, plan_date)?;
        for t in tasks {
            if t.status != "pending" {
                continue;
            }
            if (t.source == "auto" || t.tier == "review") && !t.user_touched
                && t.actual_minutes.is_none() && !t.steps.iter().any(|s| s.done) {
                // Routine instances & reviews regenerate tomorrow on their own.
                defer_or_drop_task(conn, &t.id, "drop", None, Some(reason))?;
            } else if t.due_date.as_deref().map(|d| d > plan_date).unwrap_or(false) {
                // Multi-day window still open: nothing to move.
                continue;
            } else {
                defer_or_drop_task(conn, &t.id, "move_to_date", Some(&next_date), Some(reason))?;
            }
        }
    }

    get_day_plan_bundle(conn, Some(plan_date.to_string()))
}

pub fn get_day_plan_bundle(
    conn: &Connection,
    date_opt: Option<String>,
) -> CmdResult<DayPlanBundle> {
    let today = today_date_by_settings(conn)?;
    let today_str = today.format("%Y-%m-%d").to_string();
    let plan_date_str = match date_opt {
        Some(raw) if !raw.trim().is_empty() => {
            parse_date(&raw)?;
            raw.trim().to_string()
        }
        _ => today_str.clone(),
    };
    let plan_date = parse_date(&plan_date_str)?;

    let day_plan = ensure_day_plan(conn, &plan_date_str)?;
    let tasks = list_tasks_active_on(conn, &plan_date_str)?;
    let sections = list_sections(conn, false)?;

    // Only surface YESTERDAY's leftovers (never pile up older days!). Scheduler-owned
    // routine instances are excluded: they regenerate every day by design.
    let yesterday_str = (today - Duration::days(1)).format("%Y-%m-%d").to_string();
    let yesterday_pending = if plan_date_str == today_str {
        list_leftovers_ending_on(conn, &yesterday_str)?
            .into_iter()
            .filter(|t| t.tier != "review" && (t.source != "auto" || t.user_touched
                || t.actual_minutes.is_some() || t.steps.iter().any(|s| s.done)))
            .collect()
    } else {
        Vec::new()
    };

    let settings = get_app_settings(conn)?;
    let calibration = compute_load_calibration(conn, today)?;
    let weekly_excused_used = count_weekly_excused_disruptions(conn, &plan_date_str)?;
    let coin_balance = current_balance(conn)?;
    let week_budgets = budget::week_overview(conn, plan_date)?.items;
    let review_backlog = reviews::backlog_after_plan(conn, &plan_date_str)?;

    let (deferred_items, load_note) = crate::domain::scheduler::deferred_for(conn, &plan_date_str)?;
    let capacity_minutes = day_plan.capacity_minutes
        .unwrap_or_else(|| settings.capacity_for_weekday(plan_date.weekday().number_from_monday()));
    Ok(DayPlanBundle {
        plan_date: plan_date_str.clone(),
        today_date: today_str,
        day_plan,
        tasks,
        sections,
        yesterday_pending,
        calibration,
        weekly_excused_used,
        weekly_excused_limit: settings.weekly_excused_limit,
        coin_balance,
        brief: briefs::get_brief(conn, &plan_date_str)?,
        week_budgets,
        capacity_minutes,
        effort: timelog::daily_effort(conn, &plan_date_str)?,
        review_backlog,
        sticker_count: surprise::count(conn)?,
        deferred_items,
        load_note,
    })
}
