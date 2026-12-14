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
use rusqlite::{params, Connection};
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
fn day_share(task: &TaskItem, date: NaiveDate) -> i64 {
    if task.status == "done" {
        return if task.done_date.as_deref() == Some(&ymd(date)) {
            task.actual_minutes.unwrap_or(task.est_minutes)
        } else {
            0
        };
    }
    match task.due_date.as_deref().and_then(|d| parse_date(d).ok()) {
        Some(due) if due > date => {
            let remaining = (task.est_minutes - task.actual_minutes.unwrap_or(0)).max(0);
            let days_left = (due - date).num_days() + 1;
            (remaining as f64 / days_left as f64).ceil() as i64
        }
        _ => (task.est_minutes - task.actual_minutes.unwrap_or(0)).max(0).max(if task.status == "pending" { 5 } else { 0 }),
    }
}

fn last_done_date(conn: &Connection, goal_id: &str, before: &str) -> CmdResult<Option<String>> {
    conn.query_row(
        "SELECT MAX(d) FROM (
            SELECT done_date AS d FROM tasks WHERE goal_id = ?1 AND status = 'done' AND deleted_at IS NULL AND done_date < ?2
            UNION ALL
            SELECT log_date AS d FROM time_logs WHERE goal_id = ?1 AND deleted_at IS NULL AND log_date < ?2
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
    let mut capacity = opts.capacity_override.unwrap_or_else(|| settings.capacity_for_weekday(wd as u32));
    if energy == "low" {
        capacity = round5(capacity as f64 * 0.8);
    } else if energy == "high" {
        capacity = round5(capacity as f64 * 1.1);
    }

    crate::domain::budget::ensure_all_weeks(conn, d)?;
    let sections = list_sections(conn, false)?;
    let fallback_section = sections.first().map(|s| s.id.clone()).unwrap_or_default();
    let existing = list_tasks_active_on(conn, date)?;
    let replaceable = |t: &TaskItem| t.source == "auto" && !t.user_touched && t.status == "pending" && t.plan_date == date;
    let fixed: Vec<&TaskItem> = existing
        .iter()
        .filter(|t| !replaceable(t) && (t.status == "pending" || t.status == "done"))
        .collect();

    let mut notes: Vec<String> = Vec::new();
    let mut skipped: Vec<String> = Vec::new();

    let fixed_focus: i64 = fixed.iter().filter(|t| t.slot != "fragment").map(|t| day_share(t, d)).sum();
    let fixed_review_ids: HashSet<String> = fixed.iter().filter_map(|t| t.review_item_id.clone()).collect();
    // Routines already handled today by a non-replaceable task.
    let mut fixed_single: HashSet<String> = HashSet::new();
    let mut fixed_multi_share: HashMap<String, i64> = HashMap::new();
    for t in &fixed {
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
        if replaceable(t) {
            continue;
        }
        if let (Some(g), Some(k)) = (&t.goal_id, t.meta.get("curriculumKey").and_then(|v| v.as_str())) {
            taken.entry(g.clone()).or_default().insert(k.to_string());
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
            let logged_before = sum_for_goal(conn, &g.id, &ymd(ws), &ymd(d - Duration::days(1)))?;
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
            let smin = spec.session_min_minutes.unwrap_or(30).min(remaining);
            let smax = spec.session_max_minutes.unwrap_or(120).max(smin);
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
            min_m = Some(smin);
            max_m = Some(smax.min(remaining));
            is_budget_session = true;
            let status_hint = match row.status.as_str() {
                "reduced" => "（上周超额，本周已自动减量）",
                "boosted" => "（补一点之前的欠账）",
                _ => "",
            };
            reason = format!(
                "本周目标 {} 分钟，已完成 {}，剩 {} → 今天 {} 分钟{}",
                row.target_minutes, logged_before, remaining, est, status_hint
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
            if left < min_m.unwrap_or(15).min(15).max(10) {
                skipped.push(format!("「{}」今天由进行中的多日任务覆盖", g.title));
                continue;
            }
            est = round5(left as f64);
            min_m = min_m.map(|m| m.min(est));
        }

        let mut meta = json!({ "reason": reason });
        if let Some(c) = &spec.curriculum {
            let taken_set = taken.get(&g.id).cloned().unwrap_or_default();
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
                taken.entry(g.id.clone()).or_default().insert(pick.key);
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
        });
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
        notes.push("最近有疲惫信号：容量下调 20%，能降级的任务用了轻量版。".to_string());
    }

    // ── Reviews ──
    let mut review_budget = settings.review_budget_minutes.max(0);
    if energy == "low" {
        review_budget = round5(review_budget as f64 * 0.7);
    }
    let mut review_used = 0;
    let mut review_backlog = 0;
    let mut review_items: Vec<DraftItem> = Vec::new();
    if d >= today {
        for it in reviews::list_due(conn, date)? {
            if fixed_review_ids.contains(&it.id) {
                continue;
            }
            let m = it.suggested_minutes;
            if review_used > 0 && review_used + m > review_budget {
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
    if review_backlog > 0 {
        notes.push(format!("还有 {review_backlog} 条复习超出今日预算，顺延到之后几天。"));
    }

    // ── Fit focus capacity ──
    let focus_of = |cands: &[Candidate]| -> i64 {
        cands.iter().filter(|c| c.item.slot != "fragment" && c.item.tier != "bonus").map(|c| c.item.day_share_minutes).sum()
    };
    let review_focus: i64 = review_items.iter().map(|r| r.day_share_minutes).sum();
    let mut need = fixed_focus + focus_of(&cands) + review_focus;
    if need > capacity {
        let mut over = need - capacity;
        // 1) shrink ranged items toward their minimum, least important first
        let mut order: Vec<usize> = (0..cands.len()).collect();
        order.sort_by_key(|i| (cands[*i].item.priority, cands[*i].effort));
        for i in &order {
            if over <= 0 {
                break;
            }
            let c = &mut cands[*i];
            if c.item.slot == "fragment" {
                continue;
            }
            if let Some(lo) = c.item.min_minutes {
                let room = c.item.est_minutes - lo;
                if room > 0 && c.item.due_date.is_none() {
                    let cut = room.min(over);
                    c.item.est_minutes -= cut;
                    c.item.day_share_minutes -= cut;
                    c.item.reason.push_str(&format!("（今天偏满，压缩到 {} 分钟）", c.item.est_minutes));
                    over -= cut;
                }
            }
        }
        // 2) move weekly-budget sessions to other days (they reflow automatically)
        if over > 0 {
            for i in &order {
                if over <= 0 {
                    break;
                }
                let c = &mut cands[*i];
                if c.is_budget_session && c.item.tier != "bonus" && c.item.priority <= 4 {
                    c.item.tier = "bonus".to_string();
                    c.item.reason.push_str("（今天偏满，标为余力；没做会自动挪到本周其他天）");
                    over -= c.item.day_share_minutes;
                }
            }
        }
        // 3) demote low-priority daily items to optional
        if over > 0 {
            for i in &order {
                if over <= 0 {
                    break;
                }
                let c = &mut cands[*i];
                if c.item.tier == "routine" && c.item.priority <= 2 && c.item.slot != "fragment" {
                    c.item.tier = "bonus".to_string();
                    c.item.reason.push_str("（今天偏满，降为余力）");
                    over -= c.item.day_share_minutes;
                }
            }
        }
        // 4) trim reviews from the end
        while over > 0 && review_items.len() > 1 {
            if let Some(r) = review_items.pop() {
                over -= r.day_share_minutes;
                review_backlog += 1;
            }
        }
        need = fixed_focus + focus_of(&cands) + review_items.iter().map(|r| r.day_share_minutes).sum::<i64>();
        if need > capacity {
            notes.push(format!(
                "即使压缩后仍约 {} 分钟，超出今天容量 {} 分钟 —— 建议砍掉一项或接受这是个长日。",
                need, need - capacity
            ));
        } else {
            notes.push(format!("原计划超出容量，已压缩到 {} 分钟以内。", capacity));
        }
    } else if capacity - need >= 30 {
        // Spare time: grow high-priority ranged items toward their max (keep a 10% buffer).
        let mut spare = capacity - need - capacity / 10;
        let mut order: Vec<usize> = (0..cands.len()).collect();
        order.sort_by_key(|i| std::cmp::Reverse((cands[*i].item.priority, cands[*i].effort)));
        for i in order {
            if spare < 10 {
                break;
            }
            let c = &mut cands[i];
            if c.item.slot == "fragment" || c.item.due_date.is_some() {
                continue;
            }
            if let Some(hi) = c.item.max_minutes {
                let room = hi - c.item.est_minutes;
                if room >= 5 {
                    let add = round5(room.min(spare) as f64).min(room);
                    c.item.est_minutes += add;
                    c.item.day_share_minutes += add;
                    spare -= add;
                }
            }
        }
    }

    // ── Core (MIT) selection: keep at most 3 core items for the day ──
    let fixed_core = fixed.iter().filter(|t| t.tier == "core" && t.plan_date == date).count();
    let mut slots_left = 3usize.saturating_sub(fixed_core);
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
    let fragment_minutes = fixed.iter().filter(|t| t.slot == "fragment").map(|t| day_share(t, d)).sum::<i64>()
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
            if t.status == "pending" && !t.user_touched {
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
        if t.source == "auto" && !t.user_touched && t.status == "pending" {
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
        "UPDATE day_plans SET auto_planned_at = ?2, status = CASE WHEN status = 'unplanned' THEN 'active' ELSE status END, updated_at = ?2 WHERE plan_date = ?1",
        params![date, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(ApplyDraftResult { created, updated, removed, kept, draft })
}

pub fn plan_day(conn: &Connection, date: &str, opts: &PlanOptions) -> CmdResult<ApplyDraftResult> {
    let draft = build_draft(conn, date, opts)?;
    apply_draft(conn, draft)
}

/// Yesterday's unfinished routine instances and review tasks expire quietly:
/// routines regenerate, budgets re-flow and review cards stay due.
pub fn expire_stale_auto_tasks(conn: &Connection, today: &str) -> CmdResult<i64> {
    let n = conn
        .execute(
            "UPDATE tasks SET status = 'dropped', reschedule_reason = '自动过期：常规任务每天重新生成', updated_at = ?2
             WHERE deleted_at IS NULL AND status = 'pending' AND source = 'auto'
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
    }
    let plan = ensure_day_plan(conn, date)?;
    let already: Option<String> = conn
        .query_row(
            "SELECT auto_planned_at FROM day_plans WHERE id = ?1",
            params![plan.id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    // Auto-plan only *today*: browsing future days must not freeze their plan early.
    // A day that was laid out in advance gets refreshed once it actually starts
    // (only untouched scheduler tasks are rewritten).
    let planned_before_today = already.as_deref().map(|ts| ts.get(0..10).unwrap_or("") < date).unwrap_or(true);
    if !(force || (settings.auto_plan && d == today && planned_before_today)) {
        return Ok(None);
    }
    let res = plan_day(conn, date, &PlanOptions::default())?;
    if briefs::get_brief(conn, date)?.is_none() || force {
        let local = briefs::local_brief(conn, &res.draft)?;
        briefs::save_brief(conn, date, &local.0, &local.1, "local")?;
    }
    Ok(Some(res))
}
