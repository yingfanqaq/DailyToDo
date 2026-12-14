//! Routines = goals with a scheduling spec. This module owns spec hygiene and
//! curriculum progress (which LeetCode problem / lesson / chapter is next).

use std::collections::HashSet;

use chrono::{Datelike, NaiveDate};
use rusqlite::Connection;

use crate::db::{parse_date, week_start_of};
use crate::domain::planning::{get_goal_by_id, list_goals, save_goal_spec};
use crate::models::{Cadence, CmdResult, Curriculum, Goal, RoutineSpec, TaskItem, WeekdayVariant};

pub fn effort_of(spec: &RoutineSpec) -> u8 {
    if spec.effort == 0 { 2 } else { spec.effort.clamp(1, 3) }
}

pub fn priority_of(spec: &RoutineSpec) -> u8 {
    if spec.priority == 0 { 3 } else { spec.priority.clamp(1, 5) }
}

pub fn slot_of(spec: &RoutineSpec) -> &'static str {
    if spec.slot == "fragment" { "fragment" } else { "focus" }
}

/// Clamp and normalise user/AI supplied specs so the scheduler can trust them.
pub fn sanitize_spec(mut spec: RoutineSpec) -> RoutineSpec {
    let clamp_opt = |v: Option<i64>, lo: i64, hi: i64| v.filter(|m| *m > 0).map(|m| m.clamp(lo, hi));
    spec.min_minutes = clamp_opt(spec.min_minutes, 1, 720);
    spec.max_minutes = clamp_opt(spec.max_minutes, 1, 720);
    if let (Some(a), Some(b)) = (spec.min_minutes, spec.max_minutes) {
        if a > b {
            spec.min_minutes = Some(b);
            spec.max_minutes = Some(a);
        }
    }
    spec.weekly_budget_minutes = clamp_opt(spec.weekly_budget_minutes, 5, 7 * 720);
    spec.weekly_floor_minutes = spec.weekly_floor_minutes.map(|m| m.clamp(0, 7 * 720));
    spec.session_min_minutes = clamp_opt(spec.session_min_minutes, 5, 720);
    spec.session_max_minutes = clamp_opt(spec.session_max_minutes, 5, 720);
    if let (Some(a), Some(b)) = (spec.session_min_minutes, spec.session_max_minutes) {
        if a > b {
            spec.session_min_minutes = Some(b);
            spec.session_max_minutes = Some(a);
        }
    }
    spec.preferred_weekdays.retain(|d| (1..=7).contains(d));
    spec.preferred_weekdays.sort_unstable();
    spec.preferred_weekdays.dedup();
    for v in &mut spec.variants {
        v.days.retain(|d| (1..=7).contains(d));
    }
    if let Cadence::Weekdays { days } = &mut spec.cadence {
        days.retain(|d| (1..=7).contains(d));
        days.sort_unstable();
        days.dedup();
    }
    if let Cadence::EveryNDays { min, max } = &mut spec.cadence {
        *min = (*min).clamp(1, 60);
        *max = (*max).clamp(*min, 90);
    }
    if spec.effort > 3 {
        spec.effort = 3;
    }
    if spec.priority > 5 {
        spec.priority = 5;
    }
    if spec.slot != "fragment" {
        spec.slot = "focus".to_string();
    }
    for s in &mut spec.substitutes {
        if !(s.ratio > 0.0 && s.ratio <= 3.0) {
            s.ratio = 1.0;
        }
    }
    if let Some(c) = &mut spec.curriculum {
        if !matches!(c.mode.as_str(), "sequence" | "dated" | "cycle" | "counter") {
            c.mode = "sequence".to_string();
        }
        for (i, it) in c.items.iter_mut().enumerate() {
            if it.key.trim().is_empty() {
                it.key = format!("item-{}", i + 1);
            }
        }
        if c.mode == "counter" {
            c.parts_per_session = c.parts_per_session.clamp(0, c.counter_parts.clamp(0, 20));
            if c.counter_next <= 0 {
                c.counter_next = 1;
            }
            if c.counter_parts > 0 && c.counter_part_next <= 0 {
                c.counter_part_next = 1;
            }
            if c.counter_template.trim().is_empty() {
                c.counter_template = "第{n}课".to_string();
            }
        }
    }
    spec
}

/// Active routines that the scheduler or budget ledger care about.
pub fn list_routines(conn: &Connection) -> CmdResult<Vec<Goal>> {
    Ok(list_goals(conn, false)?
        .into_iter()
        .filter(|g| g.kind == "routine" || g.spec.cadence != Cadence::Flexible || g.spec.weekly_budget_minutes.is_some())
        .collect())
}

/// Is the routine active (not paused, inside its date range) on `date`?
pub fn is_active_on(spec: &RoutineSpec, date: NaiveDate) -> bool {
    let d = date.format("%Y-%m-%d").to_string();
    if let Some(p) = &spec.paused_until {
        if d.as_str() <= p.as_str() {
            return false;
        }
    }
    if let Some(s) = &spec.start_date {
        if d.as_str() < s.as_str() {
            return false;
        }
    }
    if let Some(e) = &spec.end_date {
        if d.as_str() > e.as_str() {
            return false;
        }
    }
    true
}

pub fn variant_for(spec: &RoutineSpec, weekday: u8) -> Option<&WeekdayVariant> {
    spec.variants.iter().find(|v| v.days.contains(&weekday))
}

/// The curriculum step a new session on `date` should work on.
#[derive(Debug, Clone)]
pub struct CurriculumPick {
    pub key: String,
    pub title: String,
    pub detail: String,
    pub est_minutes: Option<i64>,
    pub overdue: bool,
}

fn counter_title(c: &Curriculum, n: i64, p: i64) -> String {
    c.counter_template
        .replace("{n}", &n.to_string())
        .replace("{p}", &p.to_string())
        .replace("{parts}", &c.counter_parts.to_string())
}

/// `taken` = curriculum keys already attached to other pending tasks (so two
/// sessions in the same week don't both pick "LC 128").
pub fn pick_curriculum(c: &Curriculum, date: NaiveDate, taken: &HashSet<String>) -> Option<CurriculumPick> {
    let done: HashSet<&str> = c.done_keys.iter().map(String::as_str).collect();
    let d = date.format("%Y-%m-%d").to_string();
    match c.mode.as_str() {
        "counter" => {
            let mut n = c.counter_next.max(1);
            let mut p = if c.counter_parts > 0 { c.counter_part_next.max(1) } else { 0 };
            // Skip positions already promised to another pending task.
            for _ in 0..64 {
                if let Some(max) = c.counter_max {
                    if n > max {
                        return None;
                    }
                }
                let key = if c.counter_parts > 0 { format!("n{n}p{p}") } else { format!("n{n}") };
                if !taken.contains(&key) && !done.contains(key.as_str()) {
                    return Some(CurriculumPick {
                        title: counter_title(c, n, p),
                        key,
                        detail: String::new(),
                        est_minutes: None,
                        overdue: false,
                    });
                }
                if c.counter_parts > 0 {
                    p += 1;
                    if p > c.counter_parts {
                        p = 1;
                        n += 1;
                    }
                } else {
                    n += 1;
                }
            }
            None
        }
        "cycle" => {
            if c.items.is_empty() {
                return None;
            }
            let anchor = c
                .anchor_date
                .as_deref()
                .and_then(|a| parse_date(a).ok())
                .unwrap_or_else(|| NaiveDate::from_ymd_opt(2024, 1, 1).unwrap());
            let units = if c.cycle_unit == "day" {
                (date - anchor).num_days()
            } else {
                (week_start_of(date) - week_start_of(anchor)).num_days() / 7
            };
            let idx = units.rem_euclid(c.items.len() as i64) as usize;
            let it = &c.items[idx];
            let period_key = if c.cycle_unit == "day" { d.clone() } else { week_start_of(date).format("%Y-%m-%d").to_string() };
            Some(CurriculumPick {
                key: format!("{}@{}", it.key, period_key),
                title: it.title.clone(),
                detail: it.detail.clone(),
                est_minutes: it.est_minutes,
                overdue: false,
            })
        }
        "dated" => c
            .items
            .iter()
            .filter(|it| !done.contains(it.key.as_str()) && !taken.contains(&it.key))
            .filter(|it| it.start_date.as_deref().map(|s| s <= d.as_str()).unwrap_or(true))
            .min_by(|a, b| a.start_date.cmp(&b.start_date))
            .map(|it| CurriculumPick {
                key: it.key.clone(),
                title: it.title.clone(),
                detail: it.detail.clone(),
                est_minutes: it.est_minutes,
                overdue: it.end_date.as_deref().map(|e| e < d.as_str()).unwrap_or(false),
            }),
        _ => c
            .items
            .iter()
            .find(|it| !done.contains(it.key.as_str()) && !taken.contains(&it.key))
            .map(|it| CurriculumPick {
                key: it.key.clone(),
                title: it.title.clone(),
                detail: it.detail.clone(),
                est_minutes: it.est_minutes,
                overdue: false,
            }),
    }
}

/// Progress text like "W1 · 1/3" or "第 12 课" for UI and prompts.
pub fn curriculum_progress(c: &Curriculum) -> String {
    match c.mode.as_str() {
        "counter" => {
            if c.counter_parts > 0 {
                format!("下一个：{}", counter_title(c, c.counter_next.max(1), c.counter_part_next.max(1)))
            } else {
                format!("下一个：{}", counter_title(c, c.counter_next.max(1), 0))
            }
        }
        "cycle" => format!("{} 项轮换", c.items.len()),
        _ => {
            let total = c.items.len();
            let done = c.items.iter().filter(|it| c.done_keys.contains(&it.key)).count();
            format!("{done}/{total}")
        }
    }
}

pub fn curriculum_keys(task: &TaskItem) -> Vec<String> {
    if let Some(keys) = task.meta["partKeys"].as_array() {
        let count = task.meta["completedParts"].as_u64().unwrap_or(keys.len() as u64);
        keys.iter().take(count as usize).filter_map(|v| v.as_str().map(str::to_string)).collect()
    } else {
        task.meta["curriculumKey"].as_str().map(str::to_string).into_iter().collect()
    }
}

/// Advances curriculum progress when a session that worked on it is finished.
pub fn on_task_completed(conn: &Connection, task: &TaskItem) -> CmdResult<()> {
    let keys = curriculum_keys(task);
    let Some(goal_id) = task.goal_id.as_deref().filter(|_| !keys.is_empty()) else {
        return Ok(());
    };
    let Some(goal) = get_goal_by_id(conn, goal_id)? else {
        return Ok(());
    };
    let mut spec = goal.spec.clone();
    let Some(c) = spec.curriculum.as_mut() else {
        return Ok(());
    };
    for key in keys {
        if c.mode == "counter" {
            let cur_key = if c.counter_parts > 0 {
                format!("n{}p{}", c.counter_next.max(1), c.counter_part_next.max(1))
            } else {
                format!("n{}", c.counter_next.max(1))
            };
            if key == cur_key {
                if c.counter_parts > 0 {
                    c.counter_part_next = c.counter_part_next.max(1) + 1;
                    if c.counter_part_next > c.counter_parts {
                        c.counter_part_next = 1;
                        c.counter_next = c.counter_next.max(1) + 1;
                    }
                } else {
                    c.counter_next = c.counter_next.max(1) + 1;
                }
            }
        }
        if !c.done_keys.contains(&key) {
            c.done_keys.push(key);
        }
    }
    // keep the list bounded
    if c.done_keys.len() > 400 {
        let drop_n = c.done_keys.len() - 400;
        c.done_keys.drain(0..drop_n);
    }
    save_goal_spec(conn, goal_id, &spec)
}

pub fn on_task_uncompleted(conn: &Connection, task: &TaskItem) -> CmdResult<()> {
    let keys = curriculum_keys(task);
    let Some(goal_id) = task.goal_id.as_deref().filter(|_| !keys.is_empty()) else {
        return Ok(());
    };
    let Some(goal) = get_goal_by_id(conn, goal_id)? else {
        return Ok(());
    };
    let mut spec = goal.spec.clone();
    let Some(c) = spec.curriculum.as_mut() else {
        return Ok(());
    };
    c.done_keys.retain(|k| !keys.contains(k));
    for key in keys.into_iter().rev().filter(|_| c.mode == "counter") {
        // Roll the counter back only if this was the most recent step.
        let prev = if c.counter_parts > 0 {
            let (mut n, mut p) = (c.counter_next.max(1), c.counter_part_next.max(1) - 1);
            if p < 1 {
                n -= 1;
                p = c.counter_parts;
            }
            (n, p, format!("n{n}p{p}"))
        } else {
            let n = c.counter_next.max(1) - 1;
            (n, 0, format!("n{n}"))
        };
        if prev.2 == key && prev.0 >= 1 {
            c.counter_next = prev.0;
            if c.counter_parts > 0 {
                c.counter_part_next = prev.1;
            }
        }
    }
    save_goal_spec(conn, goal_id, &spec)
}

pub fn weekday_number(d: NaiveDate) -> u8 {
    d.weekday().number_from_monday() as u8
}

/// Short human label for a cadence (used in prompts and UI fallbacks).
pub fn cadence_label(spec: &RoutineSpec) -> String {
    match &spec.cadence {
        Cadence::Daily => "每天".to_string(),
        Cadence::Weekdays { days } => {
            let names = ["一", "二", "三", "四", "五", "六", "日"];
            let s: Vec<&str> = days.iter().filter_map(|d| names.get((*d as usize).saturating_sub(1)).copied()).collect();
            format!("每周{}", s.join("/"))
        }
        Cadence::WeeklyBudget => format!(
            "每周预算 {} 分钟",
            spec.weekly_budget_minutes.unwrap_or(0)
        ),
        Cadence::EveryNDays { min, max } => format!("每 {min}–{max} 天一次"),
        Cadence::Flexible => "有空再做".to_string(),
    }
}
