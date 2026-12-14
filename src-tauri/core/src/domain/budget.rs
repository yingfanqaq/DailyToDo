//! Weekly budget ledger with carry-over ("透支分配").
//!
//! Each budgeted routine keeps a running balance against its base weekly budget:
//!   balance_{w+1} = balance_w + actual_w - base        (clamped to [-base, 2·base])
//! * Ahead (balance > 0): next week's target shrinks by the surplus, but never
//!   below the floor (so a routine never disappears for a whole week).
//! * Behind (balance < 0): half of the debt is forgiven every week and at most
//!   +50% of base is added, so missed work never snowballs. After a very bad week
//!   (overall completion < 40%) the debt is dropped entirely.
//! * Comfort drift: if a *passive / comfortable* routine (effort = 1) was overdone
//!   by ≥ 1.5× while the rest of the plan completed < 60%, it is paused for the
//!   week — or handed to its harder substitute if one is configured.

use chrono::{Duration, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};

use crate::db::{new_id, now_utc, parse_date, today_date_by_settings, week_start_of, ymd};
use crate::domain::planning::get_goal_by_id;
use crate::domain::routines::{effort_of, list_routines};
use crate::domain::timelog::sum_for_goal;
use crate::models::{BudgetStatus, CmdResult, Goal, RoutineWeek, WeekBudgetOverview};

pub fn round5(v: f64) -> i64 {
    ((v / 5.0).round() * 5.0) as i64
}

pub fn floor_of(goal: &Goal) -> i64 {
    let base = goal.spec.weekly_budget_minutes.unwrap_or(0);
    goal.spec
        .weekly_floor_minutes
        .unwrap_or_else(|| if base <= 0 { 0 } else { round5(base as f64 * 0.25).max(15).min(base) })
}

fn row_to_week(r: &rusqlite::Row<'_>) -> rusqlite::Result<RoutineWeek> {
    Ok(RoutineWeek {
        id: r.get(0)?,
        goal_id: r.get(1)?,
        week_start: r.get(2)?,
        base_minutes: r.get(3)?,
        carry_in_minutes: r.get(4)?,
        target_minutes: r.get(5)?,
        status: r.get(6)?,
        reason: r.get(7)?,
        decided_by: r.get(8)?,
        created_at: r.get(9)?,
        updated_at: r.get(10)?,
    })
}

pub fn get_week_row(conn: &Connection, goal_id: &str, week_start: &str) -> CmdResult<Option<RoutineWeek>> {
    conn.query_row(
        "SELECT id, goal_id, week_start, base_minutes, carry_in_minutes, target_minutes, status, reason, decided_by, created_at, updated_at
         FROM routine_weeks WHERE goal_id = ?1 AND week_start = ?2 AND deleted_at IS NULL",
        params![goal_id, week_start],
        row_to_week,
    )
    .optional()
    .map_err(|e| e.to_string())
}

#[allow(clippy::too_many_arguments)]
fn insert_week(
    conn: &Connection,
    goal_id: &str,
    week_start: &str,
    base: i64,
    carry: i64,
    target: i64,
    status: &str,
    reason: &str,
    by: &str,
) -> CmdResult<RoutineWeek> {
    let ts = now_utc();
    conn.execute(
        "INSERT INTO routine_weeks(id, goal_id, week_start, base_minutes, carry_in_minutes, target_minutes, status, reason, decided_by, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
         ON CONFLICT(goal_id, week_start) DO UPDATE SET
           base_minutes = excluded.base_minutes, carry_in_minutes = excluded.carry_in_minutes,
           target_minutes = excluded.target_minutes, status = excluded.status, reason = excluded.reason,
           decided_by = excluded.decided_by, updated_at = excluded.updated_at, deleted_at = NULL",
        params![new_id(), goal_id, week_start, base, carry, target, status, reason, by, ts],
    )
    .map_err(|e| e.to_string())?;
    get_week_row(conn, goal_id, week_start)?.ok_or_else(|| "写入周预算失败".to_string())
}

/// Share of planned core/routine minutes actually finished in the week (None = no plan).
pub fn week_completion_rate(conn: &Connection, week_start: NaiveDate) -> CmdResult<Option<f64>> {
    let start = ymd(week_start);
    let end = ymd(week_start + Duration::days(6));
    let (total, done): (i64, i64) = conn
        .query_row(
            "SELECT COALESCE(SUM(est_minutes), 0),
                    COALESCE(SUM(CASE WHEN status = 'done' THEN est_minutes ELSE 0 END), 0)
             FROM tasks
             WHERE plan_date >= ?1 AND plan_date <= ?2 AND deleted_at IS NULL
               AND tier IN ('core', 'routine') AND status IN ('pending', 'done', 'dropped', 'deferred')",
            params![start, end],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| e.to_string())?;
    if total < 60 {
        return Ok(None);
    }
    Ok(Some(done as f64 / total as f64))
}

/// The pure ledger maths, separated for unit tests.
#[derive(Debug, Clone, PartialEq)]
pub struct LedgerDecision {
    pub carry_in: i64,
    pub target: i64,
    pub status: &'static str,
    pub reason: String,
}

#[allow(clippy::too_many_arguments)]
pub fn decide_target(
    base: i64,
    floor: i64,
    prev_carry: i64,
    prev_target: i64,
    prev_actual: i64,
    had_prev_week: bool,
    effort: u8,
    prev_completion: Option<f64>,
    has_substitute: bool,
) -> LedgerDecision {
    if !had_prev_week {
        return LedgerDecision { carry_in: 0, target: base, status: "normal", reason: "新的一周，按基础预算".to_string() };
    }
    let mut balance = (prev_carry + prev_actual - base).clamp(-base, 2 * base);
    let mut notes: Vec<String> = Vec::new();
    if balance < 0 {
        if prev_completion.map(|c| c < 0.4).unwrap_or(false) {
            notes.push("上周整体完成率很低，不追加欠账，避免雪崩".to_string());
            balance = 0;
        } else {
            balance = (balance as f64 * 0.5).round() as i64; // forgive half each week
        }
    }

    // Comfort drift: overdid the easy thing while the rest of the plan slipped.
    let overdid = prev_target > 0 && prev_actual as f64 >= prev_target as f64 * 1.5;
    if effort == 1 && overdid && prev_completion.map(|c| c < 0.6).unwrap_or(false) {
        let pct = (prev_completion.unwrap_or(0.0) * 100.0).round();
        return if has_substitute {
            LedgerDecision {
                carry_in: balance,
                target: 0,
                status: "substituted",
                reason: format!(
                    "上周这项轻松任务超额（{prev_actual}/{prev_target} 分钟），但整体完成率只有 {pct}% → 本周暂停，时间换给更费脑的替代练习"
                ),
            }
        } else {
            LedgerDecision {
                carry_in: balance,
                target: 0,
                status: "paused",
                reason: format!(
                    "上周这项轻松任务超额（{prev_actual}/{prev_target} 分钟），但整体完成率只有 {pct}% → 本周先暂停，把精力还给其他任务"
                ),
            }
        };
    }

    if balance > 0 {
        let target = (base - balance).max(floor);
        let mut reason = format!("之前多做了 {balance} 分钟 → 本周减到 {target} 分钟");
        if target == floor && base - balance < floor {
            reason.push_str(&format!("（保底 {floor} 分钟，不让它空缺）"));
        }
        if !notes.is_empty() {
            reason = format!("{}；{}", notes.join("；"), reason);
        }
        return LedgerDecision { carry_in: balance, target, status: "reduced", reason };
    }
    if balance < 0 {
        let extra = (-balance).min(base / 2);
        let target = base + extra;
        return LedgerDecision {
            carry_in: balance,
            target,
            status: "boosted",
            reason: format!("之前欠了 {} 分钟（已减免一半）→ 本周补 {extra} 分钟", -balance),
        };
    }
    LedgerDecision {
        carry_in: 0,
        target: base,
        status: "normal",
        reason: if notes.is_empty() { "按基础预算".to_string() } else { notes.join("；") },
    }
}

/// Returns (and persists, for current/past weeks) the ledger row of a routine.
/// `persist = false` gives a projection for future weeks without freezing it.
pub fn ensure_week(conn: &Connection, goal: &Goal, week_start: NaiveDate, persist: bool) -> CmdResult<Option<RoutineWeek>> {
    ensure_week_depth(conn, goal, week_start, persist, 0)
}

fn ensure_week_depth(conn: &Connection, goal: &Goal, week_start: NaiveDate, persist: bool, depth: u8) -> CmdResult<Option<RoutineWeek>> {
    let ws = ymd(week_start);
    if let Some(row) = get_week_row(conn, &goal.id, &ws)? {
        return Ok(Some(row));
    }
    let Some(base) = goal.spec.weekly_budget_minutes.filter(|b| *b > 0) else {
        return Ok(None);
    };
    let floor = floor_of(goal);
    let prev_start = week_start - Duration::days(7);
    let prev_ws = ymd(prev_start);
    let prev_end = ymd(prev_start + Duration::days(6));
    // Only carry over if the routine existed for the whole previous week.
    let created = crate::db::local_date_of(&goal.created_at, &crate::db::get_app_settings(conn)?.timezone);
    let had_prev_week = created.is_some_and(|day| day < prev_start);
    let prev_row = get_week_row(conn, &goal.id, &prev_ws)?;
    let prev_target = prev_row.as_ref().map(|r| r.target_minutes).unwrap_or(base);
    let prev_carry = prev_row.as_ref().map(|r| r.carry_in_minutes).unwrap_or(0);
    let prev_actual = super::timelog::budget_credit(conn, goal, &prev_ws, &prev_end)?;
    let prev_completion = week_completion_rate(conn, prev_start)?;
    let decision = decide_target(
        base,
        floor,
        prev_carry,
        prev_target,
        prev_actual,
        had_prev_week || prev_row.is_some(),
        effort_of(&goal.spec),
        prev_completion,
        !goal.spec.substitutes.is_empty(),
    );

    if !persist {
        let ts = now_utc();
        return Ok(Some(RoutineWeek {
            id: String::new(),
            goal_id: goal.id.clone(),
            week_start: ws,
            base_minutes: base,
            carry_in_minutes: decision.carry_in,
            target_minutes: decision.target,
            status: "projected".to_string(),
            reason: decision.reason,
            decided_by: "system".to_string(),
            created_at: ts.clone(),
            updated_at: ts,
        }));
    }

    let row = insert_week(conn, &goal.id, &ws, base, decision.carry_in, decision.target, decision.status, &decision.reason, "system")?;

    if decision.status == "substituted" && depth == 0 {
        for sub in &goal.spec.substitutes {
            let Some(sub_goal) = get_goal_by_id(conn, &sub.goal_id)? else { continue };
            let boost = round5((floor.max(base / 2)) as f64 * sub.ratio).max(15);
            match ensure_week_depth(conn, &sub_goal, week_start, true, depth + 1)? {
                Some(existing) => {
                    conn.execute(
                        "UPDATE routine_weeks SET target_minutes = target_minutes + ?2, status = 'boosted',
                           reason = reason || ?3, updated_at = ?4 WHERE id = ?1",
                        params![existing.id, boost, format!("；替代「{}」+{boost} 分钟", goal.title), now_utc()],
                    )
                    .map_err(|e| e.to_string())?;
                }
                None => {
                    insert_week(
                        conn,
                        &sub_goal.id,
                        &ws,
                        0,
                        0,
                        boost,
                        "boosted",
                        &format!("替代「{}」本周 {boost} 分钟（更费脑，但更有效）", goal.title),
                        "system",
                    )?;
                }
            }
        }
    }
    Ok(Some(row))
}

/// Agent / user override for one week.
pub fn set_week_target(conn: &Connection, goal_id: &str, week_start: &str, target: i64, reason: &str, by: &str) -> CmdResult<RoutineWeek> {
    let ws = week_start_of(parse_date(week_start)?);
    let goal = get_goal_by_id(conn, goal_id)?.ok_or_else(|| "常规计划不存在".to_string())?;
    let existing = ensure_week(conn, &goal, ws, true)?;
    let base = existing.as_ref().map(|r| r.base_minutes).unwrap_or(goal.spec.weekly_budget_minutes.unwrap_or(0));
    let carry = existing.as_ref().map(|r| r.carry_in_minutes).unwrap_or(0);
    let target = target.clamp(0, 7 * 720);
    let status = if target == 0 { "paused" } else if target < base { "reduced" } else if target > base { "boosted" } else { "normal" };
    insert_week(conn, goal_id, &ymd(ws), base, carry, target, status, reason.trim(), by)
}

/// Makes sure every budgeted routine has its ledger row for the week of `date`
/// (so substitutions are applied before anyone reads a single routine).
pub fn ensure_all_weeks(conn: &Connection, date: NaiveDate) -> CmdResult<()> {
    let today = today_date_by_settings(conn)?;
    let ws = week_start_of(date);
    if ws > week_start_of(today) {
        return Ok(());
    }
    for goal in list_routines(conn)? {
        if goal.spec.weekly_budget_minutes.is_some() {
            ensure_week(conn, &goal, ws, true)?;
        }
    }
    Ok(())
}

/// Live budget status for every budgeted routine in the week containing `date`.
pub fn week_overview(conn: &Connection, date: NaiveDate) -> CmdResult<WeekBudgetOverview> {
    let today = today_date_by_settings(conn)?;
    let ws = week_start_of(date);
    let persist = ws <= week_start_of(today);
    ensure_all_weeks(conn, date)?;
    let start = ymd(ws);
    let end = ymd(ws + Duration::days(6));
    let mut items = Vec::new();
    let mut notes = Vec::new();
    for goal in list_routines(conn)? {
        let row = match ensure_week(conn, &goal, ws, persist)? {
            Some(r) => Some(r),
            // Flexible substitutes only show up when they got a boost this week.
            None => get_week_row(conn, &goal.id, &start)?,
        };
        let Some(row) = row else { continue };
        let actual = sum_for_goal(conn, &goal.id, &start, &end)?;
        let mut credit = actual;
        let mut unit_progress = None;
        if let Some(cur) = goal.spec.curriculum.as_ref().filter(|c| c.mode == "dated" || c.parts_per_session > 1) {
            credit = super::timelog::budget_credit(conn, &goal, &start, &end)?;
            let minutes = (goal.default_est_minutes / cur.parts_per_session.max(1)).max(1);
            let unit = if cur.mode == "dated" { "题" } else { "个视频" };
            unit_progress = Some(format!("{}/{} {unit}", credit / minutes, (row.target_minutes + minutes - 1) / minutes));
        }
        if matches!(row.status.as_str(), "paused" | "substituted") {
            notes.push(format!("「{}」{}", goal.title, row.reason));
        }
        items.push(BudgetStatus {
            goal_id: goal.id.clone(),
            title: goal.title.clone(),
            section_id: goal.section_id.clone(),
            week_start: start.clone(),
            base_minutes: row.base_minutes,
            floor_minutes: floor_of(&goal),
            carry_in_minutes: row.carry_in_minutes,
            target_minutes: row.target_minutes,
            actual_minutes: actual,
            remaining_minutes: (row.target_minutes - credit).max(0),
            unit_progress,
            status: row.status.clone(),
            reason: row.reason.clone(),
            decided_by: row.decided_by.clone(),
            effort: effort_of(&goal.spec),
        });
    }
    Ok(WeekBudgetOverview {
        week_start: start,
        items,
        prev_week_completion: week_completion_rate(conn, ws - Duration::days(7))?,
        notes,
    })
}

/// Target minutes for a routine in the week of `date` (None = not budgeted).
pub fn target_for(conn: &Connection, goal: &Goal, date: NaiveDate) -> CmdResult<Option<RoutineWeek>> {
    let today = today_date_by_settings(conn)?;
    let ws = week_start_of(date);
    let persist = ws <= week_start_of(today);
    match ensure_week(conn, goal, ws, persist)? {
        Some(r) => Ok(Some(r)),
        None => get_week_row(conn, &goal.id, &ymd(ws)),
    }
}

pub fn list_all_weeks(conn: &Connection) -> CmdResult<Vec<RoutineWeek>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, goal_id, week_start, base_minutes, carry_in_minutes, target_minutes, status, reason, decided_by, created_at, updated_at
             FROM routine_weeks WHERE deleted_at IS NULL ORDER BY week_start ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], row_to_week)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}
