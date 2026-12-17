//! Deterministic day scheduler.
//!
//! Turns routines + weekly budgets + due reviews into a concrete day plan that
//! fits the day's focus capacity. It works fully offline; the AI agent calls it
//! as a tool and then applies judgement on top (swaps, explanations, extras).
//!
//! Ownership rule: tasks the scheduler creates carry `source = 'auto'` and an
//! `auto_key`. Re-planning only rewrites auto tasks that are still pending and
//! that the user has not edited (`user_touched = 0`). Everything else is "fixed"
//! and only consumes capacity.

use std::collections::{HashMap, HashSet};

use chrono::{Duration, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::json;
use uuid::Uuid;

use crate::db::{get_app_settings, now_utc, parse_date, today_date_by_settings, week_start_of, ymd};
use crate::domain::budget::{round5, target_for};
use crate::domain::insights::compute_load_calibration;
use crate::domain::planning::{
    ensure_day_plan, list_sections, list_tasks_active_on, query_tasks,
};
use crate::domain::routines::{
    effort_of, is_active_on, list_routines, pick_curriculum, priority_of, slot_of, variant_for,
    weekday_number,
};
use crate::domain::timelog::{estimate_ratio_for_goal, sum_for_goal};
use crate::domain::{briefs, reviews};
use crate::models::{
    ApplyDraftResult, Cadence, CmdResult, DayPlanDraft, DraftItem, Goal, PlaybookStep, TaskItem,
};

#[derive(Debug, Clone, Default)]
pub struct PlanOptions {
    /// "low" | "normal" | "high" — None derives it from recent day feelings.
    pub energy: Option<String>,
    pub capacity_override: Option<i64>,
}

const WEEKDAY_CN: [&str; 7] = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

fn steps_from_titles(titles: &[String]) -> Vec<PlaybookStep> {
    titles
        .iter()
        .filter(|t| !t.trim().is_empty())
        .map(|t| PlaybookStep { id: Uuid::new_v4().to_string(), title: t.trim().to_string(), est_minutes: None, done: false })
        .collect()
}

fn fresh_steps(steps: &[PlaybookStep]) -> Vec<PlaybookStep> {
    steps
        .iter()
        .map(|s| PlaybookStep { id: s.id.clone(), title: s.title.clone(), est_minutes: s.est_minutes, done: false })
        .collect()
}

/// Share of a task's remaining time that lands on `date`.
pub(crate) fn day_share(task: &TaskItem, date: NaiveDate) -> i64 {
    if task.status == "done" {
        return 0; // The day's logged work is counted separately.
    }
    match task.due_date.as_deref().and_then(|d| parse_date(d).ok()) {
        Some(due) if due > date => {
            let remaining = (task.est_minutes - task.actual_minutes.unwrap_or(0)).max(0);
            let days_left = (due - date).num_days() + 1;
            (remaining as f64 / days_left as f64).ceil() as i64
        }
        _ => (task.est_minutes - task.actual_minutes.unwrap_or(0)).max(0),
    }
}

fn last_done_date(conn: &Connection, goal_id: &str, before: &str) -> CmdResult<Option<String>> {
    conn.query_row(
        "SELECT MAX(d) FROM (
            SELECT done_date AS d FROM tasks WHERE goal_id = ?1 AND tier != 'review' AND status = 'done' AND deleted_at IS NULL AND done_date < ?2
            UNION ALL
            SELECT l.log_date AS d FROM time_logs l LEFT JOIN tasks t ON l.task_id=t.id
            WHERE l.goal_id = ?1 AND l.deleted_at IS NULL AND l.log_date < ?2 AND COALESCE(t.tier, '') != 'review'
              AND t.review_item_id IS NULL
         )",
        params![goal_id, before],
        |r| r.get::<_, Option<String>>(0),
    )
    .map_err(|e| e.to_string())
}

fn derive_energy(conn: &Connection, today: NaiveDate) -> CmdResult<String> {
    let cal = compute_load_calibration(conn, today)?;
    Ok(if cal.burnout_warning.is_some() { "low".to_string() } else { "normal".to_string() })
}

struct Candidate {
    item: DraftItem,
    effort: u8,
    is_budget_session: bool,
    lite: Option<(String, i64, Vec<String>)>,
    /// Days since this routine was last worked on (capped). Drives rotation.
    age_days: i64,
    /// Created today and never done: the user just asked for it, so show it.
    fresh: bool,
}

impl Candidate {
    /// Priority used when deciding what to cut. Routines left undone for days
    /// climb up, so the same item isn't the one dropped every single day.
    ///
    /// Aging is worth less than one priority level, so it rotates items of
    /// similar importance but never pushes the top-priority block off the day.
    fn keep_score(&self) -> u8 {
        let aging = match self.age_days {
            d if d >= 6 => 2,
            d if d >= 3 => 1,
            _ => 0,
        };
        self.item.priority * 3 + aging + u8::from(self.is_budget_session)
    }
}

/// Planned vs done focus minutes over the most recent planned days before `before`.
pub fn recent_throughput(conn: &Connection, before: NaiveDate, n: i64) -> CmdResult<Option<crate::models::Throughput>> {
    let lo = ymd(before - Duration::days(10));
    let hi = ymd(before);
    let mut stmt = conn
        .prepare(
            "SELECT plan_date FROM day_plans
             WHERE plan_date >= ?1 AND plan_date < ?2 AND auto_planned_at IS NOT NULL
               AND excused_disruption = 0
             ORDER BY plan_date DESC LIMIT ?3",
        )
        .map_err(|e| e.to_string())?;
    let days: Vec<String> = stmt
        .query_map(params![lo, hi, n], |r| r.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let (mut done_sum, mut planned_sum, mut counted) = (0i64, 0i64, 0i64);
    for day in &days {
        let planned: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(est_minutes), 0) FROM tasks
                 WHERE plan_date = ?1 AND deleted_at IS NULL AND slot != 'fragment'
                   AND tier IN ('core', 'routine', 'review')
                   AND status IN ('pending', 'done', 'dropped', 'deferred')",
                params![day],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if planned < 60 {
            continue;
        }
        let e = crate::domain::timelog::daily_effort(conn, day)?;
        done_sum += (e.focus + e.bonus).max(0);
        planned_sum += planned;
        counted += 1;
    }
    if counted < 2 {
        return Ok(None);
    }
    Ok(Some(crate::models::Throughput {
        days: counted,
        avg_done_minutes: done_sum / counted,
        avg_planned_minutes: planned_sum / counted,
        completion: done_sum as f64 / planned_sum.max(1) as f64,
    }))
}

fn fmt_hm(m: i64) -> String {
    if m < 60 {
        format!("{m} 分钟")
    } else if m % 60 == 0 {
        format!("{} 小时", m / 60)
    } else {
        format!("{}h{}m", m / 60, m % 60)
    }
}

fn replaceable(t: &TaskItem, date: &str) -> bool {
    t.source == "auto" && t.status == "pending" && t.plan_date == date
        && !t.user_touched && t.actual_minutes.is_none() && !t.steps.iter().any(|s| s.done)
}

/// Builds (but does not save) the plan for `date`.
pub fn build_draft(conn: &Connection, date: &str, opts: &PlanOptions) -> CmdResult<DayPlanDraft> {
    let d = parse_date(date)?;
    let today = today_date_by_settings(conn)?;
    let wd = weekday_number(d);
    let settings = get_app_settings(conn)?;
    let energy = match opts.energy.as_deref() {
        Some(e @ ("low" | "normal" | "high")) => e.to_string(),
        _ => derive_energy(conn, today)?,
    };
    // A capacity stored for this day is only sticky if the user picked it by hand.
    let previous: Option<i64> = conn
        .query_row(
            "SELECT capacity_minutes FROM day_plans WHERE plan_date = ?1 AND capacity_source = 'manual' AND deleted_at IS NULL",
            params![date],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .flatten();
    let manual = opts.capacity_override.or(previous.filter(|_| opts.energy.is_none()));
    let mut load_note: Option<String> = None;
    let capacity = match manual {
        Some(c) => c,
        None => {
            let base = settings.capacity_for_weekday(wd as u32);
            let mut cap = match energy.as_str() {
                "low" => base.min(360),
                "high" => 660,
                _ => base,
            };
            // Size the day to what recent days actually finished, with room to grow.
            if settings.adaptive_capacity && d >= today {
                if let Some(tp) = recent_throughput(conn, d, 4)? {
                    if tp.completion < 0.6 {
                        // A strong start today lifts the cap again: never plan less than "done so far + 1.5h".
                        let done_today = crate::domain::timelog::daily_effort(conn, date)?.focus.max(0);
                        let calibrated = round5(tp.avg_done_minutes as f64 * 1.3 + 30.0)
                            .max(if done_today > 0 { done_today + 120 } else { 0 })
                            .clamp(120, cap.max(120));
                        if calibrated < cap {
                            load_note = Some(format!(
                                "最近 {} 天平均完成专注 {}（约为计划的 {}%），今天容量先定为 {}；完成得好会自动放宽。设置里的容量（{}）不变，需要时在「调整今天」里选更长。",
                                tp.days,
                                fmt_hm(tp.avg_done_minutes),
                                (tp.completion * 100.0).round(),
                                fmt_hm(calibrated),
                                fmt_hm(base)
                            ));
                            cap = calibrated;
                        }
                    }
                }
            }
            cap
        }
    }
    .clamp(0, 1440);

    crate::domain::budget::ensure_all_weeks(conn, d)?;
    let sections = list_sections(conn, false)?;
    let fallback_section = sections.first().map(|s| s.id.clone()).unwrap_or_default();
    let existing = list_tasks_active_on(conn, date)?;
    let fixed: Vec<&TaskItem> = existing
        .iter()
        .filter(|t| !replaceable(t, date) && (t.status == "pending" || t.status == "done"))
        .collect();

    let mut notes: Vec<String> = Vec::new();
    let mut skipped: Vec<String> = Vec::new();

    let day_created_at: Option<String> = conn
        .query_row("SELECT created_at FROM day_plans WHERE plan_date = ?1", params![date], |r| r.get(0))
        .optional()
        .map_err(|e| e.to_string())?;
    let effort = crate::domain::timelog::daily_effort(conn, date)?;
    let fixed_focus = effort.focus.max(0) + fixed.iter().filter(|t| t.slot != "fragment" && t.tier != "bonus")
        .map(|t| day_share(t, d)).sum::<i64>();
    let fixed_review_ids: HashSet<String> = fixed.iter().filter_map(|t| t.review_item_id.clone()).collect();
    // Routines already handled today by a non-replaceable task.
    let mut fixed_single: HashSet<String> = HashSet::new();
    let mut fixed_multi_share: HashMap<String, i64> = HashMap::new();
    for t in &fixed {
        if t.tier == "review" {
            continue;
        }
        if let Some(g) = &t.goal_id {
            if t.due_date.is_some() {
                *fixed_multi_share.entry(g.clone()).or_default() += day_share(t, d);
            } else {
                fixed_single.insert(g.clone());
            }
        }
    }

    // Curriculum keys promised to other pending tasks (any nearby day).
    let window_lo = ymd(d - Duration::days(21));
    let window_hi = ymd(d + Duration::days(21));
    let pending_nearby = query_tasks(
        conn,
        "status = 'pending' AND goal_id IS NOT NULL AND plan_date >= ?1 AND plan_date <= ?2",
        &[&window_lo, &window_hi],
    )?;
    let mut taken: HashMap<String, HashSet<String>> = HashMap::new();
    for t in &pending_nearby {
        if replaceable(t, date) {
            continue;
        }
        if let Some(g) = &t.goal_id {
            taken.entry(g.clone()).or_default().extend(super::routines::curriculum_keys(t));
        }
    }

    let since = ymd(d - Duration::days(28));
    let mut cands: Vec<Candidate> = Vec::new();

    for g in list_routines(conn)? {
        let spec = &g.spec;
        if !is_active_on(spec, d) {
            continue;
        }
        if fixed_single.contains(&g.id) {
            skipped.push(format!("「{}」今天已有安排", g.title));
            continue;
        }
        let priority = priority_of(spec);
        let effort = effort_of(spec);
        let slot = slot_of(spec).to_string();
        let mut title = g.title.clone();
        let mut detail = spec.detail.clone();
        let mut steps = fresh_steps(&g.playbook_steps);
        let mut due_date: Option<String> = None;
        let mut is_budget_session = false;
        let reason: String;
        let mut est: i64;
        let mut min_m = spec.min_minutes;
        let mut max_m = spec.max_minutes;
        if spec.tags.iter().any(|tag| tag == "preset:papers") && min_m == Some(180) {
            if energy == "low" || capacity <= 360 {
                min_m = Some(120);
                max_m = Some(180);
            } else if energy == "high" && capacity >= 660 {
                min_m = Some(300);
            } else {
                max_m = Some(max_m.unwrap_or(270).min(270));
            }
        }

        let week_row = target_for(conn, &g, d)?;
        let budget_mode = matches!(spec.cadence, Cadence::WeeklyBudget)
            || (matches!(spec.cadence, Cadence::Flexible) && week_row.as_ref().map(|r| r.target_minutes > 0).unwrap_or(false));

        if budget_mode {
            let Some(row) = week_row.as_ref() else { continue };
            if row.target_minutes <= 0 {
                skipped.push(format!("「{}」本周暂停：{}", g.title, row.reason));
                continue;
            }
            let ws = week_start_of(d);
            let we = ws + Duration::days(6);
            let logged_before = super::timelog::budget_credit(conn, &g, &ymd(ws), &ymd(d - Duration::days(1)))?;
            let logged_today = sum_for_goal(conn, &g.id, date, date)?;
            if logged_today > 0 {
                skipped.push(format!("「{}」今天已记录 {} 分钟", g.title, logged_today));
                continue;
            }
            let remaining = row.target_minutes - logged_before;
            if remaining <= 0 {
                skipped.push(format!("「{}」本周预算已完成 ✓", g.title));
                continue;
            }
            // Spread the week's target over evenly spaced days, anchored to the whole
            // week (stable day to day). Off-plan days only get a catch-up session when
            // logged time is behind the plan so far.
            let allowed = |day: NaiveDate| spec.preferred_weekdays.is_empty() || spec.preferred_weekdays.contains(&weekday_number(day));
            let mut week_days: Vec<NaiveDate> = (0..7).map(|i| ws + Duration::days(i)).filter(|x| allowed(*x)).collect();
            if week_days.is_empty() {
                week_days = (0..7).map(|i| ws + Duration::days(i)).collect();
            }
            let videos = spec.curriculum.as_ref().is_some_and(|c| c.mode == "counter" && c.parts_per_session > 0);
            let limit = if videos { g.default_est_minutes.max(1) } else { i64::MAX };
            let smin = spec.session_min_minutes.unwrap_or(30).min(remaining).min(limit);
            let smax = spec.session_max_minutes.unwrap_or(120).min(limit).max(smin);
            let l = week_days.len();
            let n_week = ((row.target_minutes as f64 / smax as f64).ceil() as usize).clamp(1, l);
            let mut chosen: Vec<NaiveDate> = (0..n_week)
                .map(|i| week_days[(((i as f64 + 0.5) * l as f64 / n_week as f64).floor() as usize).min(l - 1)])
                .collect();
            chosen.dedup();
            let per_session = row.target_minutes as f64 / chosen.len() as f64;
            let expected_before = per_session * chosen.iter().filter(|x| **x < d).count() as f64;
            let today_chosen = chosen.contains(&d);
            let behind = (logged_before as f64) + 10.0 < expected_before;
            let ahead = (logged_before as f64) >= expected_before + per_session - 5.0;
            let last_chance = d == we || !week_days.iter().any(|x| *x > d);
            if !((today_chosen && !ahead) || (behind && allowed(d)) || last_chance) {
                let when = chosen
                    .iter()
                    .find(|x| **x > d)
                    .map(|x| WEEKDAY_CN[(weekday_number(*x) - 1) as usize].to_string())
                    .unwrap_or_else(|| "本周后面".to_string());
                skipped.push(format!("「{}」本周还剩 {} 分钟，下一次在{}", g.title, remaining, when));
                continue;
            }
            let sessions_left = chosen.iter().filter(|x| **x > d).count() + 1;
            let n = sessions_left as i64;
            est = round5(remaining as f64 / n as f64).clamp(smin, smax);
            if videos {
                est = smax.min(remaining).max(smin);
            }
            min_m = Some(smin);
            max_m = Some(smax.min(remaining));
            is_budget_session = true;
            let status_hint = match row.status.as_str() {
                "reduced" => "（上周超额，本周已自动减量）",
                "boosted" => "（补一点之前的欠账）",
                _ => "",
            };
            reason = format!(
                "本周目标 {} 分钟，按进度还需约 {} 分钟{}",
                row.target_minutes, remaining, status_hint
            );
        } else {
            match &spec.cadence {
                Cadence::Daily => {
                    reason = "每日常规".to_string();
                }
                Cadence::Weekdays { days } => {
                    if !days.contains(&wd) {
                        continue;
                    }
                    reason = format!("{}的安排", WEEKDAY_CN[(wd - 1) as usize]);
                }
                Cadence::EveryNDays { min, max } => {
                    // A still-open window task means this cycle is already scheduled.
                    if fixed.iter().any(|t| t.goal_id.as_deref() == Some(g.id.as_str()) && t.status == "pending") {
                        continue;
                    }
                    let last = last_done_date(conn, &g.id, date)?;
                    let since_last = last.as_deref().and_then(|l| parse_date(l).ok()).map(|l| (d - l).num_days());
                    if let Some(n) = since_last {
                        if n < *min {
                            skipped.push(format!("「{}」{} 天前刚做过（每 {}–{} 天一次）", g.title, n, min, max));
                            continue;
                        }
                    }
                    let window_end = match last.as_deref().and_then(|l| parse_date(l).ok()) {
                        Some(l) => (l + Duration::days(*max)).max(d),
                        None => d + Duration::days((*max - *min).max(0)),
                    };
                    if window_end > d {
                        due_date = Some(ymd(window_end));
                    }
                    reason = match since_last {
                        Some(n) => format!("距上次 {n} 天（每 {min}–{max} 天一次），窗口到 {}", ymd(window_end)),
                        None => format!("每 {min}–{max} 天一次，窗口到 {}", ymd(window_end)),
                    };
                }
                Cadence::Flexible | Cadence::WeeklyBudget => continue,
            }
            let variant = variant_for(spec, wd);
            if let Some(v) = variant {
                if !v.title.trim().is_empty() {
                    title = format!("{} · {}", g.title, v.title.trim());
                }
                if !v.steps.is_empty() {
                    steps = steps_from_titles(&v.steps);
                }
                if !v.detail.trim().is_empty() {
                    detail = v.detail.clone();
                }
            }
            let base_est = variant.and_then(|v| v.est_minutes).unwrap_or(g.default_est_minutes);
            let ratio = estimate_ratio_for_goal(conn, &g.id, &since)?.unwrap_or(1.0);
            est = round5(base_est as f64 * ratio).max(5);
            if let Some(lo) = min_m {
                est = est.max(lo);
            }
            if let Some(hi) = max_m {
                est = est.min(hi);
            }
        }

        // A multi-day task linked to this routine already covers part of today.
        if let Some(share) = fixed_multi_share.get(&g.id) {
            let left = est - share;
            if left < min_m.unwrap_or(15).clamp(10, 15) {
                skipped.push(format!("「{}」今天由进行中的多日任务覆盖", g.title));
                continue;
            }
            est = round5(left as f64);
            min_m = min_m.map(|m| m.min(est));
        }

        let mut meta = json!({ "reason": reason });
        if let Some(c) = &spec.curriculum {
            let mut taken_set = taken.get(&g.id).cloned().unwrap_or_default();
            if let Some(pick) = pick_curriculum(c, d, &taken_set) {
                title = format!("{} · {}", title, pick.title);
                if let Some(m) = pick.est_minutes {
                    if !is_budget_session {
                        est = m;
                    }
                }
                if !pick.detail.is_empty() {
                    detail = if detail.is_empty() { pick.detail.clone() } else { format!("{}\n\n{}", pick.detail, detail) };
                }
                meta["curriculumKey"] = json!(pick.key);
                meta["curriculumTitle"] = json!(pick.title);
                if pick.overdue {
                    meta["overdue"] = json!(true);
                }
                if c.mode == "counter" && c.parts_per_session > 0 {
                    let unit = (g.default_est_minutes / c.parts_per_session).max(1);
                    let mut keys = vec![pick.key.clone()];
                    let mut labels = vec![pick.title];
                    taken_set.insert(pick.key);
                    for _ in 1..(est / unit).clamp(1, c.parts_per_session.min(20)) {
                        let Some(next) = pick_curriculum(c, d, &taken_set) else { break };
                        taken_set.insert(next.key.clone());
                        keys.push(next.key);
                        labels.push(next.title);
                    }
                    est = unit * keys.len() as i64;
                    min_m = Some(unit);
                    meta["partKeys"] = json!(keys);
                    meta["partLabels"] = json!(labels);
                }
            } else if matches!(c.mode.as_str(), "dated" | "sequence" | "counter") {
                continue;
            }
        }
        if !detail.trim().is_empty() {
            meta["detail"] = json!(detail);
        }
        if !spec.prompts.is_empty() {
            meta["hasPrompts"] = json!(true);
        }

        let share = match due_date.as_deref().and_then(|x| parse_date(x).ok()) {
            Some(due) => (est as f64 / ((due - d).num_days() + 1) as f64).ceil() as i64,
            None => est,
        };
        let since_created = g
            .created_at
            .get(0..10)
            .and_then(|c| parse_date(c).ok())
            .map(|c| (d - c).num_days())
            .unwrap_or(0);
        let last_done = last_done_date(conn, &g.id, date)?.and_then(|x| parse_date(&x).ok());
        // Added after the day was first set up (e.g. "从今天起每天背 20 个单词") and never done.
        let fresh = last_done.is_none() && day_created_at.as_deref().is_some_and(|t| g.created_at.as_str() > t);
        let age_days = last_done.map(|l| (d - l).num_days()).unwrap_or(since_created).clamp(0, 14);
        cands.push(Candidate {
            item: DraftItem {
                auto_key: format!("routine:{}:{}", g.id, date),
                goal_id: Some(g.id.clone()),
                review_item_id: None,
                section_id: g.section_id.clone(),
                title,
                tier: "routine".to_string(),
                est_minutes: est,
                slot,
                steps,
                due_date,
                reason: meta["reason"].as_str().unwrap_or_default().to_string(),
                priority,
                meta,
                day_share_minutes: share,
                min_minutes: min_m,
                max_minutes: max_m,
            },
            effort,
            is_budget_session,
            lite: spec.lite.as_ref().map(|l| (l.title.clone(), l.est_minutes, l.steps.clone())),
            age_days,
            fresh,
        });
    }

    for c in cands.iter_mut().filter(|c| c.age_days >= 3) {
        c.item.meta["staleDays"] = json!(c.age_days);
    }

    // ── Low energy: switch to lite versions where available ──
    if energy == "low" {
        for c in cands.iter_mut() {
            if let Some((lt, lm, ls)) = c.lite.clone() {
                if lm > 0 && lm < c.item.est_minutes {
                    c.item.title = if lt.trim().is_empty() { format!("{}（轻量版）", c.item.title) } else { lt };
                    c.item.est_minutes = lm;
                    c.item.day_share_minutes = lm;
                    c.item.min_minutes = Some(lm);
                    if !ls.is_empty() {
                        c.item.steps = steps_from_titles(&ls);
                    }
                    c.item.reason.push_str("（低能量日 → 轻量版，保持不断档）");
                    c.item.meta["lite"] = json!(true);
                }
            }
        }
        notes.push("轻量日优先保留必要任务，能降级的任务用了轻量版。".to_string());
    }

    // ── Reviews ──
    let mut review_budget = settings.review_budget_minutes.max(0);
    if energy == "low" {
        review_budget = round5(review_budget as f64 * 0.7);
    }
    let mut review_used = effort.review.max(0) + fixed.iter().filter(|t| t.tier == "review")
        .map(|t| day_share(t, d)).sum::<i64>();
    let mut review_backlog = 0;
    let mut review_items: Vec<DraftItem> = Vec::new();
    if d >= today {
        for it in reviews::list_due(conn, date)? {
            if fixed_review_ids.contains(&it.id) {
                continue;
            }
            let m = it.suggested_minutes;
            if review_used + m > review_budget {
                review_backlog += 1;
                continue;
            }
            review_used += m;
            let overdue = it.next_due_date.as_deref().map(|x| x < date).unwrap_or(false);
            let mut steps = Vec::new();
            if !it.hint.trim().is_empty() {
                steps.push(PlaybookStep { id: Uuid::new_v4().to_string(), title: it.hint.clone(), est_minutes: None, done: false });
            }
            review_items.push(DraftItem {
                auto_key: format!("review:{}:{}", it.id, date),
                goal_id: it.goal_id.clone(),
                review_item_id: Some(it.id.clone()),
                section_id: it.section_id.clone().unwrap_or_else(|| fallback_section.clone()),
                title: it.title.clone(),
                tier: "review".to_string(),
                est_minutes: m,
                slot: "focus".to_string(),
                steps,
                due_date: None,
                reason: format!(
                    "第 {} 次复习（间隔 {} 天）{}",
                    it.stage + 1,
                    it.interval_days,
                    if overdue { "，已逾期，优先" } else { "" }
                ),
                priority: 3,
                meta: json!({ "reviewStage": it.stage, "content": it.content_md }),
                day_share_minutes: m,
                min_minutes: Some(m),
                max_minutes: Some(m),
            });
        }
    }
    // ── Fit focus capacity ──
    let focus_of = |cands: &[Candidate]| -> i64 {
        cands.iter().filter(|c| c.item.slot != "fragment" && c.item.tier != "bonus").map(|c| c.item.day_share_minutes).sum()
    };
    let review_focus: i64 = review_items.iter().map(|r| r.day_share_minutes).sum();
    let mut need = fixed_focus + focus_of(&cands) + review_focus;
    // Use roughly 90% of the day. Keep manual/started work even on a short day.
    let target = (capacity * 9 / 50 * 5).max(fixed_focus);
    let mut order: Vec<usize> = (0..cands.len()).collect();
    order.sort_by_key(|&i| {
        let c = &cands[i];
        (c.keep_score(), c.is_budget_session, c.effort)
    });
    // Shrink elastic daily blocks before touching a weekly session.
    for &i in &order {
        let c = &mut cands[i];
        if need <= target || c.is_budget_session || c.item.slot == "fragment" || c.item.due_date.is_some() {
            continue;
        }
        let lo = c.item.min_minutes.unwrap_or(c.item.est_minutes);
        let cut = (c.item.est_minutes - lo).clamp(0, need - target);
        c.item.est_minutes -= cut;
        c.item.day_share_minutes -= cut;
        need -= cut;
    }
    for &i in &order {
        if need <= target {
            break;
        }
        let c = &mut cands[i];
        if c.item.slot == "fragment" {
            continue;
        }
        if c.is_budget_session {
            let lo = c.item.min_minutes.unwrap_or(c.item.est_minutes);
            let cut = c.item.est_minutes - lo;
            if need - cut <= target {
                c.item.est_minutes = lo;
                c.item.day_share_minutes -= cut;
                need -= cut;
                continue;
            }
        }
        // Use the reserve before pushing a main task off the day.
        if c.item.priority >= 4 && need <= capacity {
            break;
        }
        c.item.tier = "bonus".into();
        let when = if c.is_budget_session && wd == 7 { "下周重新核算".to_string() }
            else { format!("预计 {} 再评估", ymd(d + Duration::days(1))) };
        c.item.meta["deferred"] = json!(when);
        need -= c.item.day_share_minutes;
    }
    while need > capacity {
        let Some(review) = review_items.pop() else { break };
        need -= review.day_share_minutes;
        review_backlog += 1;
    }
    if need > capacity {
        notes.push(format!("已投入及锁定任务超出容量 {} 分钟，需手动调整。", need - capacity));
    }
    if review_backlog > 0 {
        notes.push(format!("还有 {review_backlog} 条复习超出今日预算，顺延到之后几天。"));
    }
    // Backfill: pushing a big block off can leave room for a smaller one cut before it.
    let mut back: Vec<usize> = (0..cands.len()).filter(|&i| cands[i].item.meta.get("deferred").is_some()).collect();
    back.sort_by_key(|&i| (std::cmp::Reverse(cands[i].keep_score()), cands[i].item.day_share_minutes));
    for i in back {
        let c = &mut cands[i];
        let limit = if c.item.priority >= 4 { capacity } else { target };
        if need + c.item.day_share_minutes <= limit {
            c.item.tier = "routine".into();
            if let Some(m) = c.item.meta.as_object_mut() {
                m.remove("deferred");
            }
            need += c.item.day_share_minutes;
        }
    }
    // Reuse gaps left by moving a whole block without spending the reserve.
    for i in order.into_iter().rev() {
        let c = &mut cands[i];
        let it = &mut c.item;
        if need < target && !c.is_budget_session && it.tier != "bonus" && it.slot != "fragment"
            && it.due_date.is_none() && it.meta["lite"] != true {
            let add = (it.max_minutes.unwrap_or(it.est_minutes) - it.est_minutes).clamp(0, target - need) / 5 * 5;
            it.est_minutes += add;
            it.day_share_minutes += add;
            need += add;
        }
        if let Some(when) = it.meta["deferred"].as_str() {
            it.reason.push_str(&format!("（今天可选，{when}）"));
        }
        if let Some(unit) = it.min_minutes.filter(|_| it.meta["partKeys"].is_array()) {
            let n = (it.est_minutes / unit) as usize;
            if let Some(keys) = it.meta["partKeys"].as_array_mut() {
                keys.truncate(n);
            }
            if let Some(labels) = it.meta["partLabels"].as_array_mut() {
                labels.truncate(n);
                for label in labels.iter().skip(1).filter_map(|label| label.as_str()) {
                    it.title.push_str(&format!(" + {label}"));
                }
            }
        }
        it.meta["reason"] = json!(it.reason);
    }

    // ── Core (MIT) selection: keep at most 3 core items for the day ──
    // Tired days get fewer main tasks: one big block and one more at most.
    let core_cap: usize = if energy == "low" || load_note.is_some() { 2 } else { 3 };
    let fixed_core = fixed.iter().filter(|t| t.tier == "core" && t.plan_date == date).count();
    let mut slots_left = core_cap.saturating_sub(fixed_core);
    let mut order: Vec<usize> = (0..cands.len()).collect();
    order.sort_by_key(|i| std::cmp::Reverse((cands[*i].item.priority, cands[*i].effort, cands[*i].item.est_minutes)));
    for i in order {
        if slots_left == 0 {
            break;
        }
        let c = &mut cands[i];
        if c.item.tier == "routine" && c.item.priority >= 4 && c.item.slot != "fragment" {
            c.item.tier = "core".to_string();
            slots_left -= 1;
        }
    }

    // ── Optional extras: keep only a couple; the rest wait in a pull-back list ──
    // (Real data: 5–8 optional items a day all expired unread and made the day look impossible.)
    let max_bonus = if energy == "low" || load_note.is_some() { 1 } else { 2 };
    let mut bonus_idx: Vec<usize> = (0..cands.len()).filter(|&i| cands[i].item.tier == "bonus").collect();
    // The optional slot goes to whatever has been waiting longest, so it rotates.
    bonus_idx.sort_by_key(|&i| {
        let c = &cands[i];
        (std::cmp::Reverse(c.fresh), std::cmp::Reverse(c.age_days >= 3), std::cmp::Reverse(c.keep_score()), c.item.est_minutes)
    });
    let deferred_idx: HashSet<usize> = bonus_idx.into_iter().skip(max_bonus).collect();
    let mut deferred: Vec<DraftItem> = Vec::new();
    let mut kept_cands: Vec<Candidate> = Vec::new();
    for (i, mut c) in cands.into_iter().enumerate() {
        if deferred_idx.contains(&i) {
            c.item.tier = "routine".into();
            c.item.reason = c.item.reason.replace("（今天可选，", "（").to_string();
            deferred.push(c.item);
        } else {
            kept_cands.push(c);
        }
    }
    let cands = kept_cands;
    if !deferred.is_empty() {
        notes.push(format!("今天先不排 {} 项，想做的话可以在「今天先不排」里拉回来。", deferred.len()));
    }
    if let Some(n) = &load_note {
        notes.insert(0, n.clone());
    }

    // ── Assemble ──
    let tier_rank = |t: &str| match t {
        "core" => 0,
        "review" => 1,
        "routine" => 2,
        _ => 3,
    };
    let sec_rank: HashMap<String, usize> = sections.iter().enumerate().map(|(i, s)| (s.id.clone(), i)).collect();
    let mut items: Vec<DraftItem> = cands.into_iter().map(|c| c.item).collect();
    items.extend(review_items);
    items.sort_by_key(|it| {
        (
            tier_rank(&it.tier),
            sec_rank.get(&it.section_id).copied().unwrap_or(99),
            std::cmp::Reverse(it.priority),
        )
    });

    let focus_minutes = fixed_focus
        + items.iter().filter(|i| i.slot != "fragment" && i.tier != "bonus").map(|i| i.day_share_minutes).sum::<i64>();
    let fragment_minutes = effort.fragment.max(0) + fixed.iter().filter(|t| t.slot == "fragment").map(|t| day_share(t, d)).sum::<i64>()
        + items.iter().filter(|i| i.slot == "fragment").map(|i| i.day_share_minutes).sum::<i64>();

    Ok(DayPlanDraft {
        date: date.to_string(),
        items,
        capacity_minutes: capacity,
        focus_minutes,
        fragment_minutes,
        fixed_focus_minutes: fixed_focus,
        energy,
        notes,
        skipped,
        review_backlog,
        deferred,
        load_note,
        capacity_manual: manual.is_some(),
    })
}

/// Writes a draft into the day: creates / refreshes / removes scheduler-owned tasks.
pub fn apply_draft(conn: &Connection, draft: DayPlanDraft) -> CmdResult<ApplyDraftResult> {
    let date = draft.date.clone();
    ensure_day_plan(conn, &date)?;
    let ts = now_utc();
    let existing = query_tasks(conn, "plan_date = ?1 AND auto_key IS NOT NULL", &[&date])?;
    let by_key: HashMap<String, &TaskItem> = existing
        .iter()
        .filter_map(|t| t.auto_key.clone().map(|k| (k, t)))
        .collect();
    let goals: HashMap<String, Goal> = list_routines(conn)?.into_iter().map(|g| (g.id.clone(), g)).collect();
    let sections = list_sections(conn, false)?;
    let sec_points: HashMap<String, f64> = sections.iter().map(|s| (s.id.clone(), s.default_points)).collect();
    let wanted: HashSet<String> = draft.items.iter().map(|i| i.auto_key.clone()).collect();

    let (mut created, mut updated, mut kept, mut removed) = (0, 0, 0, 0);
    for (idx, it) in draft.items.iter().enumerate() {
        let steps_json = serde_json::to_string(&it.steps).map_err(|e| e.to_string())?;
        let meta_json = serde_json::to_string(&it.meta).map_err(|e| e.to_string())?;
        if let Some(t) = by_key.get(&it.auto_key) {
            if replaceable(t, &date) {
                conn.execute(
                    "UPDATE tasks SET title = ?2, tier = ?3, est_minutes = ?4, slot = ?5, steps_json = ?6,
                       due_date = ?7, meta_json = ?8, section_id = ?9, sort_order = ?10, updated_at = ?11
                     WHERE id = ?1",
                    params![t.id, it.title, it.tier, it.est_minutes, it.slot, steps_json, it.due_date, meta_json, it.section_id, idx as i64, ts],
                )
                .map_err(|e| e.to_string())?;
                updated += 1;
            } else {
                kept += 1;
            }
            continue;
        }
        let points = match (&it.goal_id, it.tier.as_str()) {
            (_, "review") => 5.0,
            (Some(g), _) => goals.get(g).map(|g| g.default_points).unwrap_or(10.0),
            (None, _) => sec_points.get(&it.section_id).copied().unwrap_or(10.0),
        };
        conn.execute(
            "INSERT INTO tasks(id, plan_date, goal_id, section_id, tier, title, est_minutes, points, steps_json, status, completed_at, note, reschedule_reason, sort_order, created_at, updated_at, due_date, source, auto_key, review_item_id, slot, meta_json)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pending', NULL, NULL, NULL, ?10, ?11, ?11, ?12, 'auto', ?13, ?14, ?15, ?16)",
            params![
                Uuid::new_v4().to_string(),
                date,
                it.goal_id,
                it.section_id,
                it.tier,
                it.title,
                it.est_minutes,
                points,
                steps_json,
                idx as i64 + 100,
                ts,
                it.due_date,
                it.auto_key,
                it.review_item_id,
                it.slot,
                meta_json
            ],
        )
        .map_err(|e| e.to_string())?;
        created += 1;
    }
    for t in &existing {
        if replaceable(t, &date) {
            if let Some(k) = &t.auto_key {
                if !wanted.contains(k) {
                    conn.execute(
                        "UPDATE tasks SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
                        params![t.id, ts],
                    )
                    .map_err(|e| e.to_string())?;
                    removed += 1;
                }
            }
        }
    }
    conn.execute(
        "UPDATE day_plans SET auto_planned_at = ?2, capacity_minutes = ?3, capacity_source = ?4, deferred_json = ?5, load_note = ?6,
           status = CASE WHEN status = 'unplanned' THEN 'active' ELSE status END, updated_at = ?2 WHERE plan_date = ?1",
        params![
            date,
            ts,
            draft.capacity_minutes,
            if draft.capacity_manual { "manual" } else { "auto" },
            serde_json::to_string(&draft.deferred).map_err(|e| e.to_string())?,
            draft.load_note
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(ApplyDraftResult { created, updated, removed, kept, draft })
}

pub fn plan_day(conn: &Connection, date: &str, opts: &PlanOptions) -> CmdResult<ApplyDraftResult> {
    let draft = build_draft(conn, date, opts)?;
    let res = apply_draft(conn, draft)?;
    if briefs::get_brief(conn, date)?.is_none_or(|b| b.source == "local") {
        let (text, mood) = briefs::local_brief(conn, &res.draft)?;
        briefs::save_brief(conn, date, &text, &mood, "local")?;
    }
    Ok(res)
}

/// Yesterday's unfinished routine instances and review tasks expire quietly:
/// routines regenerate, budgets re-flow and review cards stay due.
pub fn expire_stale_auto_tasks(conn: &Connection, today: &str) -> CmdResult<i64> {
    let n = conn
        .execute(
            "UPDATE tasks SET status = 'dropped', reschedule_reason = '自动过期：常规任务每天重新生成', updated_at = ?2
             WHERE deleted_at IS NULL AND status = 'pending' AND source = 'auto'
               AND user_touched = 0 AND actual_minutes IS NULL
               AND NOT EXISTS (SELECT 1 FROM json_each(steps_json) WHERE json_extract(value, '$.done') = 1)
               AND COALESCE(due_date, plan_date) < ?1",
            params![today, now_utc()],
        )
        .map_err(|e| e.to_string())?;
    Ok(n as i64)
}

/// Idempotent "good morning": expire leftovers, lay out the day once, write a local brief.
/// Returns Some(result) if the scheduler ran.
pub fn ensure_day_initialized(conn: &Connection, date: &str, force: bool) -> CmdResult<Option<ApplyDraftResult>> {
    let d = parse_date(date)?;
    let today = today_date_by_settings(conn)?;
    let settings = get_app_settings(conn)?;
    if d == today {
        expire_stale_auto_tasks(conn, date)?;
        let _ = crate::agent::confirmation::expire_before(conn, date);
    }
    let plan = ensure_day_plan(conn, date)?;
    let already = plan.auto_planned_at;
    // Auto-plan only *today*: browsing future days must not freeze their plan early.
    // A day that was laid out in advance gets refreshed once it actually starts
    // (only untouched scheduler tasks are rewritten).
    let planned_before_today = already.as_deref()
        .and_then(|ts| crate::db::local_date_of(ts, &settings.timezone, settings.day_start_hour))
        .is_none_or(|planned| planned < d);
    if !(force || (settings.auto_plan && d == today && planned_before_today)) {
        return Ok(None);
    }
    plan_day(conn, date, &PlanOptions::default()).map(Some)
}


/// Sessions left out of `date` by the scheduler, plus the capacity note.
pub fn deferred_for(conn: &Connection, date: &str) -> CmdResult<(Vec<DraftItem>, Option<String>)> {
    let row: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT deferred_json, load_note FROM day_plans WHERE plan_date = ?1 AND deleted_at IS NULL",
            params![date],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some((raw, note)) = row else { return Ok((Vec::new(), None)) };
    let items: Vec<DraftItem> = serde_json::from_str(&raw).unwrap_or_default();
    // Hide items whose routine already has something today (e.g. the user added it by hand).
    let active = list_tasks_active_on(conn, date)?;
    let visible = items
        .into_iter()
        .filter(|it| !active.iter().any(|t| t.goal_id.is_some() && t.goal_id == it.goal_id && t.status != "dropped"))
        .collect();
    Ok((visible, note))
}

/// Puts one deferred session back on the day as a normal task the scheduler won't remove.
pub fn pull_deferred(conn: &Connection, date: &str, auto_key: &str) -> CmdResult<TaskItem> {
    let raw: String = conn
        .query_row("SELECT deferred_json FROM day_plans WHERE plan_date = ?1 AND deleted_at IS NULL", params![date], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let mut items: Vec<DraftItem> = serde_json::from_str(&raw).unwrap_or_default();
    let pos = items.iter().position(|i| i.auto_key == auto_key).ok_or_else(|| "这一项已经不在「今天先不排」里了".to_string())?;
    let it = items.remove(pos);
    let points = match &it.goal_id {
        Some(g) => crate::domain::planning::get_goal_by_id(conn, g)?.map(|g| g.default_points).unwrap_or(10.0),
        None => 10.0,
    };
    let id = Uuid::new_v4().to_string();
    let ts = now_utc();
    let mut meta = it.meta.clone();
    meta["pulledBack"] = json!(true);
    conn.execute(
        "INSERT INTO tasks(id, plan_date, goal_id, section_id, tier, title, est_minutes, points, steps_json, status, completed_at, note, reschedule_reason, sort_order, created_at, updated_at, due_date, source, auto_key, review_item_id, slot, meta_json, user_touched)
         VALUES(?1, ?2, ?3, ?4, 'routine', ?5, ?6, ?7, ?8, 'pending', NULL, NULL, NULL, 900, ?9, ?9, ?10, 'auto', ?11, NULL, ?12, ?13, 1)",
        params![
            id,
            date,
            it.goal_id,
            it.section_id,
            it.title,
            it.est_minutes,
            points,
            serde_json::to_string(&it.steps).map_err(|e| e.to_string())?,
            ts,
            it.due_date,
            it.auto_key,
            it.slot,
            serde_json::to_string(&meta).map_err(|e| e.to_string())?
        ],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE day_plans SET deferred_json = ?2, updated_at = ?3 WHERE plan_date = ?1",
        params![date, serde_json::to_string(&items).map_err(|e| e.to_string())?, ts],
    )
    .map_err(|e| e.to_string())?;
    crate::domain::planning::get_task_by_id(conn, &id)?.ok_or_else(|| "拉回失败".to_string())
}

/// How each active routine actually went over the last 14 days (before `today`).
/// A day counts as "planned" if the routine had a task that day or sat in that
/// day's 今天先不排 list; "done" if any work was logged or completed for it.
pub fn routine_health(conn: &Connection, today: NaiveDate) -> CmdResult<Vec<crate::models::RoutineHealth>> {
    let lo = ymd(today - Duration::days(14));
    let hi = ymd(today);
    let mut planned_days: HashMap<String, HashSet<String>> = HashMap::new();
    let mut done_days: HashMap<String, HashSet<String>> = HashMap::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT goal_id, plan_date, status, done_date FROM tasks
                 WHERE goal_id IS NOT NULL AND deleted_at IS NULL AND tier != 'review' AND review_item_id IS NULL
                   AND plan_date >= ?1 AND plan_date < ?2",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![lo, hi], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, Option<String>>(3)?)))
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (g, day, status, done) = row.map_err(|e| e.to_string())?;
            planned_days.entry(g.clone()).or_default().insert(day.clone());
            if status == "done" {
                done_days.entry(g).or_default().insert(done.unwrap_or(day));
            }
        }
        let mut stmt = conn
            .prepare(
                "SELECT l.goal_id, l.log_date FROM time_logs l LEFT JOIN tasks t ON l.task_id = t.id
                 WHERE l.goal_id IS NOT NULL AND l.deleted_at IS NULL AND l.log_date >= ?1 AND l.log_date < ?2
                   AND t.review_item_id IS NULL AND COALESCE(t.tier, '') != 'review'",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![lo, hi], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (g, day) = row.map_err(|e| e.to_string())?;
            done_days.entry(g).or_default().insert(day);
        }
        let mut stmt = conn
            .prepare("SELECT plan_date, deferred_json FROM day_plans WHERE plan_date >= ?1 AND plan_date < ?2 AND deleted_at IS NULL")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![lo, hi], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (day, raw) = row.map_err(|e| e.to_string())?;
            for it in serde_json::from_str::<Vec<DraftItem>>(&raw).unwrap_or_default() {
                if let Some(g) = it.goal_id {
                    planned_days.entry(g).or_default().insert(day.clone());
                }
            }
        }
    }
    let mut out = Vec::new();
    for g in list_routines(conn)? {
        if !is_active_on(&g.spec, today) {
            continue;
        }
        let planned = planned_days.remove(&g.id).unwrap_or_default();
        let done = done_days.remove(&g.id).unwrap_or_default();
        let mut days: Vec<&String> = planned.iter().collect();
        days.sort();
        let dropped_streak = days.iter().rev().take_while(|d| !done.contains(**d)).count() as i64;
        let (p, dn) = (planned.len() as i64, done.len() as i64);
        let status = if (dn == 0 && p >= 3) || dropped_streak >= 5 {
            "stalled"
        } else if dropped_streak >= 3 || (p >= 4 && dn * 3 < p) {
            "slipping"
        } else {
            "ok"
        };
        out.push(crate::models::RoutineHealth {
            goal_id: g.id.clone(),
            title: g.title.clone(),
            planned: p,
            done: dn,
            dropped_streak,
            last_done: last_done_date(conn, &g.id, &hi)?,
            status: status.to_string(),
        });
    }
    Ok(out)
}
