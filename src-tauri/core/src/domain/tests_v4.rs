//! Tests for v4 scheduling: calibrated capacity, the "今天先不排" list,
//! the day-start hour and back-filled completions.

use chrono::NaiveDate;
use rusqlite::{params, Connection};

use crate::db::{init_schema, local_date_of, set_today_override};
use crate::domain::planning::{complete_task_ex, get_day_plan_bundle, list_sections, list_tasks_active_on, set_completion_date, upsert_task};
use crate::domain::presets::import_study_plan;
use crate::domain::scheduler::{plan_day, pull_deferred, recent_throughput, PlanOptions};
use crate::domain::timelog::daily_effort;
use crate::models::TaskInput;

fn d(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
}

fn conn_at(today: &str) -> Connection {
    set_today_override(Some(d(today)));
    let conn = Connection::open_in_memory().unwrap();
    init_schema(&conn).unwrap();
    conn
}

/// Three planned days where only one 60-minute main task got done each day.
fn three_light_days(conn: &Connection) {
    for day in ["2026-12-14", "2026-12-15", "2026-12-16"] {
        set_today_override(Some(d(day)));
        plan_day(conn, day, &PlanOptions { energy: Some("normal".into()), capacity_override: None }).unwrap();
        let first = list_tasks_active_on(conn, day)
            .unwrap()
            .into_iter()
            .find(|t| t.tier == "core")
            .expect("a core task");
        complete_task_ex(conn, &first.id, true, None, Some(60), Some(false)).unwrap();
    }
}

#[test]
fn light_recent_days_shrink_today_and_extras_wait_in_a_list() {
    let conn = conn_at("2026-12-14");
    import_study_plan(&conn).unwrap();
    conn.execute("UPDATE goals SET created_at = '2026-12-01T00:00:00Z'", []).unwrap();
    three_light_days(&conn);

    let tp = recent_throughput(&conn, d("2026-12-17"), 4).unwrap().expect("enough history");
    assert_eq!(tp.days, 3);
    assert_eq!(tp.avg_done_minutes, 60);
    assert!(tp.completion < 0.6, "{tp:?}");

    set_today_override(Some(d("2026-12-17")));
    let day = "2026-12-17";
    let draft = plan_day(&conn, day, &PlanOptions { energy: Some("normal".into()), capacity_override: None }).unwrap().draft;
    // 60 × 1.3 + 30 = 108 → floor of 2 hours.
    assert_eq!(draft.capacity_minutes, 120);
    assert!(draft.load_note.as_deref().is_some_and(|n| n.contains("最近 3 天")));
    assert!(!draft.capacity_manual);
    assert!(draft.focus_minutes <= 120, "planned {}", draft.focus_minutes);
    assert!(draft.items.iter().filter(|i| i.tier == "core").count() <= 2);
    assert!(draft.items.iter().filter(|i| i.tier == "bonus").count() <= 1);
    assert!(!draft.deferred.is_empty());

    // The bundle shows the list, and nothing in it exists as a task.
    let bundle = get_day_plan_bundle(&conn, Some(day.into())).unwrap();
    assert_eq!(bundle.deferred_items.len(), draft.deferred.len());
    assert!(bundle.load_note.is_some());
    for it in &bundle.deferred_items {
        assert!(!bundle.tasks.iter().any(|t| t.auto_key.as_deref() == Some(it.auto_key.as_str())));
    }

    // Pulling one back makes it a normal task that a re-plan keeps.
    let pick = bundle.deferred_items[0].clone();
    let task = pull_deferred(&conn, day, &pick.auto_key).unwrap();
    assert!(task.user_touched);
    assert_eq!(task.title, pick.title);
    plan_day(&conn, day, &PlanOptions::default()).unwrap();
    let after = get_day_plan_bundle(&conn, Some(day.into())).unwrap();
    assert!(after.tasks.iter().any(|t| t.id == task.id && t.status == "pending"));
    assert!(!after.deferred_items.iter().any(|i| i.auto_key == pick.auto_key));
    assert!(pull_deferred(&conn, day, &pick.auto_key).is_err(), "can't pull the same item twice");

    // A capacity picked by hand wins and sticks through later refreshes.
    let manual = plan_day(&conn, day, &PlanOptions { energy: None, capacity_override: Some(540) }).unwrap().draft;
    assert_eq!(manual.capacity_minutes, 540);
    assert!(manual.load_note.is_none());
    let again = plan_day(&conn, day, &PlanOptions::default()).unwrap().draft;
    assert_eq!(again.capacity_minutes, 540);
    assert!(again.capacity_manual);
}

#[test]
fn adaptive_capacity_can_be_switched_off() {
    let conn = conn_at("2026-12-14");
    import_study_plan(&conn).unwrap();
    conn.execute("UPDATE goals SET created_at = '2026-12-01T00:00:00Z'", []).unwrap();
    three_light_days(&conn);
    let mut settings = crate::db::get_app_settings(&conn).unwrap();
    settings.adaptive_capacity = false;
    crate::db::set_kv(&conn, crate::db::KV_APP_SETTINGS, &settings, "synced").unwrap();
    set_today_override(Some(d("2026-12-17")));
    let draft = plan_day(&conn, "2026-12-17", &PlanOptions { energy: Some("normal".into()), capacity_override: None }).unwrap().draft;
    assert_eq!(draft.capacity_minutes, settings.capacity_for_weekday(4));
    assert!(draft.load_note.is_none());
    // Extras are still capped so the day stays readable.
    assert!(draft.items.iter().filter(|i| i.tier == "bonus").count() <= 2);
}

#[test]
fn day_start_uses_local_time_during_dst_transitions() {
    let day = |iso| local_date_of(iso, "America/Los_Angeles", 4).unwrap();
    assert_eq!(day("2026-03-08T10:59:00Z"), d("2026-03-07"));
    assert_eq!(day("2026-03-08T11:00:00Z"), d("2026-03-08"));
    assert_eq!(day("2026-11-01T11:59:00Z"), d("2026-10-31"));
    assert_eq!(day("2026-11-01T12:00:00Z"), d("2026-11-01"));
}

#[test]
fn day_start_hour_keeps_a_late_wrap_up_on_the_previous_day() {
    // 00:30 in Shanghai on the 17th.
    let late = "2026-12-16T16:30:00+00:00";
    assert_eq!(local_date_of(late, "Asia/Shanghai", 4), Some(d("2026-12-16")));
    assert_eq!(local_date_of(late, "Asia/Shanghai", 0), Some(d("2026-12-17")));
    // 04:30 is the new day.
    assert_eq!(local_date_of("2026-12-16T20:30:00+00:00", "Asia/Shanghai", 4), Some(d("2026-12-17")));
}

#[test]
fn back_filled_completion_counts_on_its_own_day() {
    let conn = conn_at("2026-12-16");
    let secs = list_sections(&conn, false).unwrap();
    let t = upsert_task(
        &conn,
        TaskInput {
            id: None,
            plan_date: "2026-12-15".into(),
            goal_id: None,
            section_id: secs[0].id.clone(),
            tier: "routine".into(),
            title: "读完 Mip-NeRF".into(),
            est_minutes: 90,
            points: 10.0,
            steps: vec![],
            note: None,
            sort_order: None,
            due_date: None,
            slot: None,
            source: None,
            meta: None,
        },
    )
    .unwrap();
    complete_task_ex(&conn, &t.id, true, None, Some(90), Some(false)).unwrap();
    assert_eq!(daily_effort(&conn, "2026-12-16").unwrap().focus, 90);
    set_completion_date(&conn, &t.id, "2026-12-15").unwrap();
    assert_eq!(daily_effort(&conn, "2026-12-16").unwrap().focus, 0);
    assert_eq!(daily_effort(&conn, "2026-12-15").unwrap().focus, 90);
    let done: String = conn.query_row("SELECT done_date FROM tasks WHERE id = ?1", params![t.id], |r| r.get(0)).unwrap();
    assert_eq!(done, "2026-12-15");
}
