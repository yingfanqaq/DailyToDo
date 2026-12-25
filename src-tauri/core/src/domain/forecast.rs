//! When will each course be finished at the pace it is really going, and is that in time?

use std::collections::{HashMap, HashSet};

use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::{params, Connection};

use super::planning::query_tasks;
use super::routines::{curriculum_keys, list_routines};
use crate::db::{local_date_of, parse_date, ymd};
use crate::models::{Cadence, CmdResult, Curriculum, DraftItem, Goal, RoutineForecast};

/// How far back the pace is measured.
const WINDOW_DAYS: i64 = 28;
/// Fewer sessions than this say nothing about the pace yet.
const MIN_SLOTS: i64 = 5;
/// Finishing closer to the target than this leaves no room for a bad week.
const SLACK_DAYS: i64 = 7;
/// A longer delay than this is no way out.
const MAX_DELAY_DAYS: i64 = 90;
const HORIZON_DAYS: i64 = 3 * 366;

fn md(d: NaiveDate) -> String {
    format!("{}月{}日", d.month(), d.day())
}

/// (units in total, units still to do); None for a course without an end.
fn size_of(c: &Curriculum) -> Option<(i64, i64)> {
    match c.mode.as_str() {
        "sequence" | "dated" => {
            let left = c.items.iter().filter(|i| !c.done_keys.contains(&i.key)).count() as i64;
            Some((c.items.len() as i64, left))
        }
        "counter" => {
            let (max, parts) = (c.counter_max?, c.counter_parts.max(1));
            let mut left = 0;
            for n in c.counter_next.max(1)..=max {
                for p in 1..=parts {
                    let key = if c.counter_parts > 0 { format!("n{n}p{p}") } else { format!("n{n}") };
                    let passed = c.counter_parts > 0 && n == c.counter_next.max(1) && p < c.counter_part_next.max(1);
                    left += i64::from(!passed && !c.done_keys.contains(&key));
                }
            }
            Some((max * parts, left))
        }
        _ => None,
    }
}

/// Sessions the plan gives this routine on `d` (a fraction when the weekday isn't fixed).
fn sessions_on(g: &Goal, d: NaiveDate) -> f64 {
    match &g.spec.cadence {
        Cadence::Daily => 1.0,
        Cadence::Weekdays { days } => f64::from(u8::from(days.contains(&(d.weekday().number_from_monday() as u8)))),
        Cadence::EveryNDays { min, max } => 2.0 / (min + max).max(2) as f64,
        Cadence::WeeklyBudget => {
            let budget = g.spec.weekly_budget_minutes.unwrap_or(0) as f64;
            budget / g.default_est_minutes.max(1) as f64 / 7.0
        }
        Cadence::Flexible => 0.0,
    }
}

/// The first day by which `need` units are done, at `rate` units per session.
fn finish_day(g: &Goal, from: NaiveDate, need: i64, rate: f64) -> Option<NaiveDate> {
    let mut sum = 0.0;
    (0..HORIZON_DAYS).map(|i| from + Duration::days(i)).find(|d| {
        sum += sessions_on(g, *d) * rate;
        sum + 1e-6 >= need as f64
    })
}

struct History {
    /// Days on which the scheduler laid out a plan at all.
    planned: HashSet<String>,
    excused: HashSet<String>,
    /// Days per routine on which it had a session, also one left out for lack of room.
    offered: HashMap<String, HashSet<String>>,
    /// Curriculum units finished per routine and day.
    finished: HashMap<String, HashMap<String, i64>>,
}

fn history(conn: &Connection, today: NaiveDate) -> CmdResult<History> {
    let (lo, hi) = (ymd(today - Duration::days(WINDOW_DAYS)), ymd(today));
    let mut h = History { planned: HashSet::new(), excused: HashSet::new(), offered: HashMap::new(), finished: HashMap::new() };
    for t in query_tasks(conn, "goal_id IS NOT NULL AND tier != 'review' AND review_item_id IS NULL AND COALESCE(done_date, plan_date) >= ?1 AND plan_date <= ?2", &[&lo, &hi])? {
        let Some(g) = t.goal_id.clone() else { continue };
        if t.status == "done" {
            let units = curriculum_keys(&t).len() as i64;
            let day = t.done_date.clone().unwrap_or_else(|| t.plan_date.clone());
            *h.finished.entry(g.clone()).or_default().entry(day).or_default() += units;
        }
        h.offered.entry(g).or_default().insert(t.plan_date);
    }
    let mut stmt = conn
        .prepare(
            "SELECT plan_date, auto_planned_at IS NOT NULL, excused_disruption, deferred_json FROM day_plans
             WHERE plan_date >= ?1 AND plan_date < ?2 AND deleted_at IS NULL",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![lo, hi], |r| Ok((r.get::<_, String>(0)?, r.get::<_, bool>(1)?, r.get::<_, bool>(2)?, r.get::<_, String>(3)?)))
        .map_err(|e| e.to_string())?;
    for row in rows {
        let (day, planned, excused, deferred) = row.map_err(|e| e.to_string())?;
        if excused {
            h.excused.insert(day.clone());
        }
        for it in serde_json::from_str::<Vec<DraftItem>>(&deferred).unwrap_or_default() {
            if let Some(g) = it.goal_id {
                h.offered.entry(g).or_default().insert(day.clone());
            }
        }
        if planned {
            h.planned.insert(day);
        }
    }
    Ok(h)
}

/// One entry per routine that works through a course with an end, the most pressing first.
pub fn forecasts(conn: &Connection, today: NaiveDate) -> CmdResult<Vec<RoutineForecast>> {
    let settings = crate::db::get_app_settings(conn)?;
    let h = history(conn, today)?;
    let mut out = Vec::new();
    for g in list_routines(conn)? {
        let spec = &g.spec;
        let Some((total, left)) = spec.curriculum.as_ref().and_then(size_of) else { continue };
        let ended = spec.end_date.as_deref().is_some_and(|e| e < ymd(today).as_str());
        if left == 0 || ended || spec.cadence == Cadence::Flexible {
            continue;
        }
        let day = |s: &Option<String>| s.as_deref().and_then(|x| parse_date(x).ok());
        let start = day(&spec.start_date);
        let finished = h.finished.get(&g.id);

        // The pace: units finished per session the plan had for it. A day without any plan
        // (the app stayed closed) was a missed session; one where the routine was paused was not.
        let created = local_date_of(&g.created_at, &settings.timezone, settings.day_start_hour);
        let since = [Some(today - Duration::days(WINDOW_DAYS)), start, created].into_iter().flatten().max().unwrap_or(today);
        let (mut slots, mut units) = (0.0, 0);
        for d in since.iter_days().take_while(|d| *d < today) {
            let key = ymd(d);
            units += finished.and_then(|f| f.get(&key)).copied().unwrap_or(0);
            let fixed_day = matches!(spec.cadence, Cadence::Daily | Cadence::Weekdays { .. });
            let offered = h.offered.get(&g.id).is_some_and(|o| o.contains(&key));
            if !h.excused.contains(&key) && (!fixed_day || offered || !h.planned.contains(&key)) {
                slots += sessions_on(&g, d);
            }
        }
        let slots_seen = slots.round() as i64;
        let known = slots_seen >= MIN_SLOTS;
        let full = spec.curriculum.as_ref().map_or(1, |c| c.parts_per_session.max(1)) as f64;
        let rate = if known { units as f64 / slots } else { full };

        let worked_today = finished.is_some_and(|f| f.contains_key(&ymd(today)));
        let mut from = today + Duration::days(i64::from(worked_today));
        from = from.max(start.unwrap_or(from));
        from = from.max(day(&spec.paused_until).map_or(from, |p| p + Duration::days(1)));

        let target = [day(&spec.end_date), day(&g.deadline_date)].into_iter().flatten().min();
        let finish = finish_day(&g, from, left, rate);
        let sessions_left: f64 = target.map_or(0.0, |t| from.iter_days().take_while(|d| *d <= t).map(|d| sessions_on(&g, d)).sum());
        let unfinished = target.map_or(0, |_| (left as f64 - sessions_left * rate - 1e-6).ceil().max(0.0) as i64);
        let status = match target {
            None => "open",
            Some(_) if unfinished > 0 => "late",
            Some(t) if finish.is_none_or(|f| f > t - Duration::days(SLACK_DAYS)) => "tight",
            Some(_) => "ok",
        };

        let mut options = Vec::new();
        if let (Some(t), true) = (target, unfinished > 0) {
            if let Some(f) = finish.filter(|f| *f <= t + Duration::days(MAX_DELAY_DAYS)) {
                let year = if f.year() == t.year() { String::new() } else { format!("{}年", f.year()) };
                options.push(format!("把期限从 {} 挪到 {year}{}", md(t), md(f)));
            }
            let weeks = ((t - from).num_days() + 1) as f64 / 7.0;
            let per_week: f64 = (0..7).map(|i| sessions_on(&g, from + Duration::days(i))).sum();
            if rate > 0.0 && weeks >= 1.0 {
                let extra = ((left as f64 / rate - sessions_left) / weeks).ceil();
                if per_week + extra <= 7.0 {
                    options.push(format!("每周多排 {extra} 次，期限不变"));
                }
            }
            if unfinished < left {
                options.push(format!("只学最要紧的 {} 节，跳过 {} 节", left - unfinished, unfinished));
            }
            if known && rate < full / 2.0 {
                options.push("每次改短一点，先把做成的次数提上来".to_string());
            }
        }
        out.push(RoutineForecast {
            goal_id: g.id.clone(),
            title: g.title.clone(),
            total,
            left,
            slots: slots_seen,
            units,
            known,
            finish: finish.map(ymd),
            target: target.map(ymd),
            unfinished,
            status: status.to_string(),
            options,
        });
    }
    let rank = |s: &str| ["late", "tight", "ok", "open"].iter().position(|x| *x == s);
    out.sort_by(|a, b| (rank(&a.status), a.target.as_ref().or(a.finish.as_ref())).cmp(&(rank(&b.status), b.target.as_ref().or(b.finish.as_ref()))));
    Ok(out)
}

/// One line for the agent.
pub fn describe(f: &RoutineForecast) -> String {
    let pace = if f.known {
        format!("近 4 周该做 {} 次，学完 {} 节", f.slots, f.units)
    } else {
        "数据还少，按全勤算".to_string()
    };
    let end = f.finish.as_deref().map_or("按这个速度学不完".to_string(), |d| format!("预计 {d} 学完"));
    let target = match (&f.target, f.status.as_str()) {
        (Some(t), "late") => format!("，期限 {t}，到时还差 {} 节。可选：{}", f.unfinished, f.options.join(" / ")),
        (Some(t), "tight") => format!("，期限 {t}，很紧"),
        (Some(t), _) => format!("，期限 {t}，来得及"),
        _ => String::new(),
    };
    format!("{}：剩 {}/{} 节，{pace}，{end}{target}", f.title, f.left, f.total)
}
