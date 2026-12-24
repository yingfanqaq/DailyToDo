//! What the planner's own records say about how the user really works: a few plain
//! facts the companion can lean on. No model involved, and nothing is claimed
//! without enough records behind it.

use std::collections::{BTreeMap, BTreeSet};

use chrono::{Duration, NaiveDate};
use rusqlite::{params, Connection};

use super::scheduler::routine_health;
use crate::db::{parse_date, utc_iso_to_local_hm, ymd};
use crate::models::{CmdResult, Portrait, PortraitFact};

const LOOKBACK_DAYS: i64 = 28;

struct Finished {
    day: String,
    goal_id: Option<String>,
    est: i64,
    /// Minutes the user reported or timed; plain check-offs only carry the estimate.
    measured: Option<i64>,
    /// Local hour of the check-off.
    hour: Option<i64>,
}

fn finished_tasks(conn: &Connection, start: &str, end: &str) -> CmdResult<Vec<Finished>> {
    let mut stmt = conn
        .prepare(
            "SELECT COALESCE(t.done_date, t.plan_date), t.goal_id, t.est_minutes, t.completed_at,
                    (SELECT SUM(l.minutes) FROM time_logs l WHERE l.task_id = t.id AND l.deleted_at IS NULL
                      HAVING SUM(l.source = 'estimate') = 0)
             FROM tasks t
             WHERE t.status = 'done' AND t.deleted_at IS NULL AND t.tier != 'review'
               AND COALESCE(t.done_date, t.plan_date) BETWEEN ?1 AND ?2",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![start, end], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<i64>>(4)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows
        .into_iter()
        .map(|(day, goal_id, est, completed_at, measured)| Finished {
            day,
            goal_id,
            est,
            measured,
            hour: completed_at.and_then(|ts| utc_iso_to_local_hm(conn, &ts).get(11..13)?.parse().ok()),
        })
        .collect())
}

/// Minutes logged per day.
fn logged_minutes(conn: &Connection, start: &str, end: &str) -> CmdResult<BTreeMap<String, i64>> {
    let mut stmt = conn
        .prepare(
            "SELECT log_date, SUM(minutes) FROM time_logs
             WHERE deleted_at IS NULL AND log_date BETWEEN ?1 AND ?2 GROUP BY log_date",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![start, end], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(|e| e.to_string())?
        .collect::<Result<BTreeMap<_, _>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

/// The three-hour window holding most check-offs, if one clearly stands out.
fn usual_hours(hours: &[i64]) -> Option<(i64, usize)> {
    if hours.len() < 8 {
        return None;
    }
    let within = |from: i64| hours.iter().filter(|h| (**h - from).rem_euclid(24) < 3).count();
    let (from, n) = (0..24).map(|h| (h, within(h))).max_by_key(|(h, n)| (*n, -h))?;
    (n * 2 >= hours.len()).then_some((from, n))
}

fn quoted(titles: &[String]) -> String {
    titles.iter().map(|t| format!("「{t}」")).collect::<Vec<_>>().join("、")
}

pub fn portrait(conn: &Connection, today: NaiveDate) -> CmdResult<Portrait> {
    let (start, end) = (ymd(today - Duration::days(LOOKBACK_DAYS)), ymd(today - Duration::days(1)));
    let finished = finished_tasks(conn, &start, &end)?;
    let minutes = logged_minutes(conn, &start, &end)?;
    let days: BTreeSet<&str> = finished.iter().map(|f| f.day.as_str()).chain(minutes.keys().map(String::as_str)).collect();
    let last_active = days.last().map(|d| d.to_string());
    let idle_days = match &last_active {
        Some(d) => ((today - parse_date(d)?).num_days() - 1).max(0),
        None => 0,
    };
    let active_days = days.len() as i64;
    let mut facts = Vec::new();
    let mut fact = |key: &str, text: String, basis: String| {
        facts.push(PortraitFact { key: key.to_string(), text, basis });
    };

    if active_days >= 3 {
        let per_day = finished.len() as f64 / active_days as f64;
        let focus = minutes.values().sum::<i64>() / active_days;
        fact(
            "rhythm",
            format!("有记录的日子，平均一天完成 {per_day:.1} 项、投入 {focus} 分钟"),
            format!("近 {LOOKBACK_DAYS} 天里有 {active_days} 天有记录"),
        );
    }

    let hours: Vec<i64> = finished.iter().filter_map(|f| f.hour).collect();
    if let Some((from, n)) = usual_hours(&hours) {
        fact(
            "checkin_hours",
            format!("打勾多在 {from}–{} 点", (from + 3) % 24),
            format!("{} 次打勾里有 {n} 次；这是打勾的时间，不一定是做事的时间", hours.len()),
        );
    }

    let health = routine_health(conn, today)?;
    let title_of = |id: &str| health.iter().find(|h| h.goal_id == id).map(|h| h.title.clone());
    let mut by_goal: BTreeMap<&str, Vec<(i64, i64)>> = BTreeMap::new();
    for f in &finished {
        if let (Some(goal), Some(actual)) = (f.goal_id.as_deref(), f.measured) {
            by_goal.entry(goal).or_default().push((f.est, actual));
        }
    }
    for (goal, runs) in by_goal {
        let n = runs.len() as i64;
        let (est, actual) = runs.iter().fold((0, 0), |(a, b), (e, m)| (a + e, b + m));
        let ratio = actual as f64 / est.max(1) as f64;
        if let (true, Some(title)) = (n >= 3 && !(0.8..=1.25).contains(&ratio), title_of(goal)) {
            fact(
                "duration",
                format!("「{title}」实际常用 {} 分钟，计划写的是 {} 分钟", actual / n, est / n),
                format!("最近 {n} 次有真实用时的记录"),
            );
        }
    }

    let steady: Vec<String> =
        health.iter().filter(|h| h.done >= 3 && h.done * 10 >= h.planned * 7).map(|h| h.title.clone()).take(3).collect();
    if !steady.is_empty() {
        fact("steady", format!("最稳的是{}", quoted(&steady)), "近 14 天排了的基本都做了".to_string());
    }
    let mut drifting: Vec<_> = health.iter().filter(|h| h.status != "ok").collect();
    drifting.sort_by_key(|h| std::cmp::Reverse(h.dropped_streak));
    if !drifting.is_empty() {
        let titles: Vec<String> = drifting.iter().take(3).map(|h| h.title.clone()).collect();
        fact("drifting", format!("总是落空的是{}", quoted(&titles)), "近 14 天排了却很少做".to_string());
    }

    Ok(Portrait { active_days, last_active, idle_days, facts })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_schema;
    use crate::domain::presets::import_study_plan;

    fn day(d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, d).unwrap()
    }

    fn finish(conn: &Connection, id: &str, d: u32, goal: &str, est: i64, log: Option<(i64, &str)>) {
        let date = ymd(day(d));
        // 14:30 UTC = 22:30 in Shanghai, the default timezone
        conn.execute(
            "INSERT INTO tasks(id, plan_date, goal_id, section_id, tier, title, est_minutes, status, completed_at, done_date, created_at, updated_at)
             VALUES(?1, ?2, ?3, 's', 'routine', 't', ?4, 'done', ?5, ?2, ?5, ?5)",
            params![id, date, goal, est, format!("{date}T14:30:00+00:00")],
        )
        .unwrap();
        if let Some((m, source)) = log {
            conn.execute(
                "INSERT INTO time_logs(id, log_date, goal_id, task_id, minutes, source, created_at, updated_at)
                 VALUES(?1, ?2, ?3, ?1, ?4, ?5, '', '')",
                params![id, date, goal, m, source],
            )
            .unwrap();
        }
    }

    #[test]
    fn says_nothing_without_enough_records() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let p = portrait(&conn, day(20)).unwrap();
        assert!(p.facts.is_empty() && p.last_active.is_none());
        assert_eq!(p.idle_days, 0);
        finish(&conn, "a", 19, "g", 30, Some((90, "manual")));
        let p = portrait(&conn, day(20)).unwrap();
        assert!(p.facts.is_empty(), "one record is not a habit: {:?}", p.facts);
        assert_eq!((p.active_days, p.idle_days), (1, 0));
    }

    #[test]
    fn learns_real_durations_hours_and_the_gap() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        import_study_plan(&conn).unwrap();
        let goals = crate::domain::planning::list_goals(&conn, false).unwrap();
        let (slow, unmeasured) = (&goals[0], &goals[1]);
        for (i, d) in (10..=15).enumerate() {
            finish(&conn, &format!("s{i}"), d, &slow.id, 30, Some((50, "manual")));
            finish(&conn, &format!("e{i}"), d, &unmeasured.id, 40, Some((40, "estimate")));
        }
        let p = portrait(&conn, day(20)).unwrap();
        assert_eq!((p.active_days, p.last_active.as_deref(), p.idle_days), (6, Some("2026-12-15"), 4));
        let text = |key: &str| p.facts.iter().filter(|f| f.key == key).map(|f| f.text.clone()).collect::<Vec<_>>();
        assert_eq!(text("duration"), [format!("「{}」实际常用 50 分钟，计划写的是 30 分钟", slow.title)]);
        assert!(text("rhythm")[0].contains("2.0 项") && text("rhythm")[0].contains("90 分钟"));
        assert_eq!(text("checkin_hours").len(), 1);
        assert!(usual_hours(&[22; 8]).unwrap().0 <= 22);
    }
}
