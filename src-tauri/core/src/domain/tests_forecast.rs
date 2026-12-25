//! Tests for the finish-date forecast.

use chrono::{Datelike, NaiveDate};
use rusqlite::Connection;

use crate::db::{init_schema, parse_date, set_today_override, ymd};
use crate::domain::forecast::{describe, forecasts};
use crate::domain::planning::{list_sections, list_tasks_active_on, mark_day_disruption, save_goal_spec, toggle_task_complete, upsert_goal};
use crate::domain::scheduler::{plan_day, PlanOptions};
use crate::models::{Cadence, Curriculum, CurriculumItem, Goal, GoalInput, RoutineForecast, RoutineSpec};

fn d(s: &str) -> NaiveDate {
    parse_date(s).unwrap()
}

/// A course of `n` lessons on weekdays, from Monday 2026-12-28 on.
fn course(conn: &Connection, n: usize, end: Option<&str>) -> Goal {
    let items = (1..=n).map(|i| CurriculumItem { key: format!("k{i}"), title: format!("第{i}节"), ..Default::default() }).collect();
    let goal = upsert_goal(
        conn,
        GoalInput {
            id: None,
            title: "课".into(),
            kind: "routine".into(),
            section_id: list_sections(conn, false).unwrap()[0].id.clone(),
            deadline_date: None,
            default_est_minutes: 60,
            default_points: 10.0,
            playbook_steps: vec![],
            notes: String::new(),
            is_archived: None,
            sort_order: None,
            spec: Some(RoutineSpec {
                cadence: Cadence::Weekdays { days: vec![1, 2, 3, 4, 5] },
                curriculum: Some(Curriculum { mode: "sequence".into(), items, ..Default::default() }),
                start_date: Some("2026-12-28".into()),
                end_date: end.map(str::to_string),
                priority: 5,
                ..Default::default()
            }),
        },
    )
    .unwrap();
    conn.execute("UPDATE goals SET created_at = '2026-12-20T04:00:00+00:00'", []).unwrap();
    goal
}

fn db() -> Connection {
    let conn = Connection::open_in_memory().unwrap();
    init_schema(&conn).unwrap();
    conn
}

/// Plans every day in `[from, to)` and finishes the lesson on the days `does` picks.
fn live(conn: &Connection, from: &str, to: &str, does: impl Fn(NaiveDate) -> bool) {
    for day in d(from).iter_days().take_while(|x| *x < d(to)) {
        set_today_override(Some(day));
        plan_day(conn, &ymd(day), &PlanOptions::default()).unwrap();
        if does(day) {
            for t in list_tasks_active_on(conn, &ymd(day)).unwrap() {
                toggle_task_complete(conn, &t.id, true, None).unwrap();
            }
        }
    }
    set_today_override(Some(d(to)));
}

fn only(conn: &Connection, today: &str) -> RoutineForecast {
    let all = forecasts(conn, d(today)).unwrap();
    assert_eq!(all.len(), 1);
    all.into_iter().next().unwrap()
}

/// 10 sessions planned, 5 done: half pace, 15 of 20 lessons left.
fn half_pace(end: Option<&str>) -> RoutineForecast {
    let conn = db();
    course(&conn, 20, end);
    live(&conn, "2026-12-28", "2027-01-11", |x| x.day() % 2 == 0);
    only(&conn, "2027-01-11")
}

#[test]
fn the_finish_follows_the_real_pace() {
    let f = half_pace(None);
    assert_eq!((f.slots, f.units, f.left, f.known), (10, 5, 15, true));
    // 15 lessons at one in two sessions = 30 weekdays from Monday 01-11.
    assert_eq!(f.finish.as_deref(), Some("2027-02-19"));
    assert_eq!(f.status, "open");
    assert_eq!(half_pace(Some("2027-02-28")).status, "ok");
    assert_eq!(half_pace(Some("2027-02-20")).status, "tight");
}

#[test]
fn a_late_course_comes_with_ways_out() {
    let f = half_pace(Some("2027-01-31"));
    assert_eq!((f.status.as_str(), f.unfinished), ("late", 8));
    assert_eq!(f.options, ["把期限从 1月31日 挪到 2月19日", "只学最要紧的 7 节，跳过 8 节"]);
    let f = half_pace(Some("2027-02-14"));
    assert!(f.options.contains(&"每周多排 1 次，期限不变".to_string()), "{:?}", f.options);
    assert!(describe(&f).contains("到时还差"));
}

#[test]
fn a_new_course_is_judged_as_if_nothing_were_missed() {
    let conn = db();
    course(&conn, 20, Some("2027-01-31"));
    live(&conn, "2026-12-28", "2026-12-30", |_| false);
    let f = only(&conn, "2026-12-30");
    assert!(!f.known);
    assert_eq!((f.finish.as_deref(), f.status.as_str()), (Some("2027-01-26"), "tight"));
    // Not started yet: counted from its first day.
    assert_eq!(only(&conn, "2026-12-20").finish.as_deref(), Some("2027-01-22"));
}

#[test]
fn a_course_nobody_touches_never_finishes() {
    let conn = db();
    course(&conn, 20, Some("2027-01-31"));
    live(&conn, "2026-12-28", "2027-01-11", |_| false);
    let f = only(&conn, "2027-01-11");
    assert_eq!((f.finish.as_deref(), f.status.as_str(), f.unfinished), (None, "late", 20));
    assert_eq!(f.options, ["每次改短一点，先把做成的次数提上来"]);
}

#[test]
fn days_away_count_but_excused_and_paused_ones_do_not() {
    let conn = db();
    let goal = course(&conn, 40, None);
    live(&conn, "2026-12-28", "2027-01-04", |_| true);
    // A week without opening the app.
    assert_eq!((only(&conn, "2027-01-11").slots, only(&conn, "2027-01-11").units), (10, 5));
    mark_day_disruption(&conn, "2027-01-05", "聚餐", true, true).unwrap();
    assert_eq!(only(&conn, "2027-01-11").slots, 9);
    // A paused week, with the app in use.
    let mut spec = goal.spec.clone();
    spec.paused_until = Some("2027-01-17".into());
    spec.curriculum = crate::domain::planning::get_goal_by_id(&conn, &goal.id).unwrap().unwrap().spec.curriculum;
    save_goal_spec(&conn, &goal.id, &spec).unwrap();
    live(&conn, "2027-01-11", "2027-01-18", |_| true);
    assert_eq!(only(&conn, "2027-01-18").slots, 9);
}

#[test]
fn numbered_courses_need_an_end_to_be_forecast() {
    let conn = db();
    let goal = course(&conn, 1, None);
    let mut spec = goal.spec.clone();
    let mut counter = Curriculum { mode: "counter".into(), counter_next: 2, counter_parts: 4, counter_part_next: 3, parts_per_session: 1, ..Default::default() };
    spec.curriculum = Some(counter.clone());
    save_goal_spec(&conn, &goal.id, &spec).unwrap();
    assert!(forecasts(&conn, d("2026-12-28")).unwrap().is_empty());
    counter.counter_max = Some(3);
    spec.curriculum = Some(counter);
    save_goal_spec(&conn, &goal.id, &spec).unwrap();
    let f = only(&conn, "2026-12-28");
    assert_eq!((f.total, f.left), (12, 6));
}
