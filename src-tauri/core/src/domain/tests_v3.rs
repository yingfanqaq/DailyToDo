//! Tests for the v3 planning domain: presets, scheduler, budgets, reviews,
//! multi-day tasks, time logs and the v2 → v3 migration.

use chrono::NaiveDate;
use rusqlite::{params, Connection};

use crate::db::{init_schema, set_today_override};
use crate::domain::budget::{decide_target, set_week_target, week_overview};
use crate::domain::planning::{
    complete_task_ex, get_goal_by_id, list_goals, list_sections, list_tasks_active_on, upsert_task,
};
use crate::domain::presets::import_study_plan;
use crate::domain::reviews::{list_due, rate_item};
use crate::domain::scheduler::{build_draft, ensure_day_initialized, plan_day, PlanOptions};
use crate::domain::timelog::{insert_log, sum_for_task};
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

fn goal_by_tag(conn: &Connection, key: &str) -> crate::models::Goal {
    list_goals(conn, true)
        .unwrap()
        .into_iter()
        .find(|g| g.spec.tags.contains(&format!("preset:{key}")))
        .unwrap_or_else(|| panic!("preset {key} missing"))
}

fn backdate_goals(conn: &Connection, created: &str) {
    conn.execute("UPDATE goals SET created_at = ?1", params![format!("{created}T00:00:00Z")]).unwrap();
}

#[test]
fn preset_import_is_idempotent_and_links_substitutes() {
    let conn = conn_at("2026-12-13");
    let r1 = import_study_plan(&conn).unwrap();
    assert_eq!(r1.created_routines, 18);
    assert!(r1.memories_added >= 8);
    let r2 = import_study_plan(&conn).unwrap();
    assert_eq!(r2.created_routines, 0);
    assert_eq!(r2.updated_routines, 18);
    assert_eq!(r2.memories_added, 0, "memories must not duplicate");
    let course = goal_by_tag(&conn, "course");
    let practice = goal_by_tag(&conn, "ielts_practice");
    assert_eq!(course.spec.substitutes[0].goal_id, practice.id);
}

#[test]
fn monday_plan_fits_capacity_and_uses_variants_and_curricula() {
    let conn = conn_at("2026-12-14");
    import_study_plan(&conn).unwrap();
    let draft = build_draft(&conn, "2026-12-14", &PlanOptions { energy: Some("normal".into()), capacity_override: None }).unwrap();
    let titles: Vec<&str> = draft.items.iter().map(|i| i.title.as_str()).collect();
    println!("{:#?}", draft.items.iter().map(|i| (&i.title, i.est_minutes, &i.tier, &i.reason)).collect::<Vec<_>>());
    println!("skipped: {:#?}\nnotes: {:#?}", draft.skipped, draft.notes);

    assert!(titles.iter().any(|t| t.contains("长难句 8 句")), "Monday reading variant");
    assert!(titles.iter().any(|t| t.contains("S13")), "handwrite curriculum starts at S13");
    assert!(titles.iter().any(|t| t.contains("第1课")), "N1 counter");
    assert!(titles.iter().any(|t| t.contains("常考词汇.md")), "docs cycle day 0");
    // LeetCode W1 sessions are spread to Tue/Thu/Sat, not Monday
    assert!(!titles.iter().any(|t| t.contains("LC 128")));
    assert!(draft.skipped.iter().any(|s| s.contains("算法题")));
    // never more than 3 core items
    assert!(draft.items.iter().filter(|i| i.tier == "core").count() <= 3);
    assert!(draft.items.iter().any(|i| i.tier == "core" && i.title.contains("论文")));
    // capacity respected
    assert!(draft.focus_minutes <= draft.capacity_minutes, "{} > {}", draft.focus_minutes, draft.capacity_minutes);
    // handwrite is a 2–3 day window
    let hw = draft.items.iter().find(|i| i.title.contains("S13")).unwrap();
    assert_eq!(hw.due_date.as_deref(), Some("2026-12-15"));
}

#[test]
fn tuesday_gets_leetcode_w1_and_replanning_is_idempotent() {
    let conn = conn_at("2026-12-15");
    import_study_plan(&conn).unwrap();
    let r1 = plan_day(&conn, "2026-12-15", &PlanOptions::default()).unwrap();
    assert!(r1.created > 10);
    let lc = list_tasks_active_on(&conn, "2026-12-15")
        .unwrap()
        .into_iter()
        .find(|t| t.title.contains("LC 128"))
        .expect("LC 128 on Tuesday");
    assert_eq!(lc.meta["curriculumKey"], "W1-1");
    let r2 = plan_day(&conn, "2026-12-15", &PlanOptions::default()).unwrap();
    assert_eq!(r2.created, 0, "second run must not duplicate");
    assert_eq!(r2.removed, 0);

    // Finishing LC 128 advances the curriculum: the next session picks LC 15.
    complete_task_ex(&conn, &lc.id, true, None, Some(55), None).unwrap();
    let goal = get_goal_by_id(&conn, lc.goal_id.as_deref().unwrap()).unwrap().unwrap();
    assert!(goal.spec.curriculum.unwrap().done_keys.contains(&"W1-1".to_string()));
    set_today_override(Some(d("2026-12-17")));
    let draft = build_draft(&conn, "2026-12-17", &PlanOptions::default()).unwrap();
    assert!(draft.items.iter().any(|i| i.title.contains("LC 15 ")), "{:?}", draft.items.iter().map(|i| &i.title).collect::<Vec<_>>());
}

#[test]
fn ledger_math_overdraft_floor_debt_and_comfort_drift() {
    // 2h budget, did 5h → next week shrinks but never below the floor
    let a = decide_target(120, 30, 0, 120, 300, true, 2, Some(0.8), false);
    assert_eq!(a.carry_in, 180);
    assert_eq!(a.target, 30);
    assert_eq!(a.status, "reduced");
    // the surplus is consumed over the following week(s)
    let b = decide_target(120, 30, a.carry_in, a.target, 30, true, 2, Some(0.8), false);
    assert_eq!(b.carry_in, 90);
    assert_eq!(b.target, 30);
    let c = decide_target(120, 30, b.carry_in, b.target, 30, true, 2, Some(0.8), false);
    assert_eq!(c.target, 120);
    // deficit: half forgiven, at most +50%
    let e = decide_target(120, 30, 0, 120, 0, true, 2, Some(0.7), false);
    assert_eq!(e.carry_in, -60);
    assert_eq!(e.target, 180);
    // terrible week: debt dropped entirely
    let f = decide_target(120, 30, 0, 120, 0, true, 2, Some(0.2), false);
    assert_eq!(f.target, 120);
    // comfort drift: easy routine overdone while everything else slipped
    let g = decide_target(120, 30, 0, 120, 300, true, 1, Some(0.45), true);
    assert_eq!(g.status, "substituted");
    assert_eq!(g.target, 0);
    let h = decide_target(120, 30, 0, 120, 300, true, 1, Some(0.45), false);
    assert_eq!(h.status, "paused");
    // same overdraft but a good week → just reduced (floor)
    let i = decide_target(120, 30, 0, 120, 300, true, 1, Some(0.85), true);
    assert_eq!(i.status, "reduced");
}

#[test]
fn comfort_drift_end_to_end_boosts_the_harder_substitute() {
    let conn = conn_at("2026-12-07");
    import_study_plan(&conn).unwrap();
    backdate_goals(&conn, "2026-11-01");
    let course = goal_by_tag(&conn, "course");
    let practice = goal_by_tag(&conn, "ielts_practice");
    let secs = list_sections(&conn, false).unwrap();
    // Week of 12-07: binge 5h of lectures...
    insert_log(&conn, "2026-12-08", Some(&course.id), None, None, 360, None, "manual").unwrap();
    // ...while 8h of other planned work stays undone
    for day in ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"] {
        upsert_task(
            &conn,
            TaskInput {
                id: None,
                plan_date: day.into(),
                goal_id: None,
                section_id: secs[0].id.clone(),
                tier: "routine".into(),
                title: "论文".into(),
                est_minutes: 120,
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
    }
    set_today_override(Some(d("2026-12-14")));
    let ov = week_overview(&conn, d("2026-12-14")).unwrap();
    let c = ov.items.iter().find(|i| i.goal_id == course.id).unwrap();
    assert_eq!(c.status, "substituted", "{:?}", c);
    assert_eq!(c.target_minutes, 0);
    let p = ov.items.iter().find(|i| i.goal_id == practice.id).expect("substitute shows up");
    assert!(p.target_minutes >= 60, "{:?}", p);
    // and the scheduler now schedules the substitute at some point this week
    let mut found = false;
    for day in ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"] {
        let dr = build_draft(&conn, day, &PlanOptions::default()).unwrap();
        assert!(!dr.items.iter().any(|i| i.goal_id.as_deref() == Some(course.id.as_str())));
        found |= dr.items.iter().any(|i| i.goal_id.as_deref() == Some(practice.id.as_str()));
    }
    assert!(found);
    // agent / user can override the week
    let w = set_week_target(&conn, &course.id, "2026-12-16", 60, "听课只保留 1 小时", "agent").unwrap();
    assert_eq!(w.target_minutes, 60);
    assert_eq!(w.decided_by, "agent");
}

#[test]
fn new_routines_do_not_start_in_debt() {
    let conn = conn_at("2026-12-14");
    import_study_plan(&conn).unwrap(); // created "today": no previous week
    let ov = week_overview(&conn, d("2026-12-14")).unwrap();
    for it in &ov.items {
        assert_eq!(it.carry_in_minutes, 0, "{}", it.title);
        assert_eq!(it.target_minutes, it.base_minutes, "{}", it.title);
    }
}

#[test]
fn multi_day_task_spans_window_and_completes_midway() {
    let conn = conn_at("2026-12-14");
    let secs = list_sections(&conn, false).unwrap();
    let t = upsert_task(
        &conn,
        TaskInput {
            id: None,
            plan_date: "2026-12-14".into(),
            goal_id: None,
            section_id: secs[0].id.clone(),
            tier: "core".into(),
            title: "精读 3DGS 论文 + 跑代码".into(),
            est_minutes: 600,
            points: 30.0,
            steps: vec![],
            note: None,
            sort_order: None,
            due_date: Some("2026-12-16".into()),
            slot: None,
            source: Some("agent".into()),
            meta: None,
        },
    )
    .unwrap();
    for day in ["2026-12-14", "2026-12-15", "2026-12-16"] {
        assert!(list_tasks_active_on(&conn, day).unwrap().iter().any(|x| x.id == t.id), "{day}");
    }
    assert!(!list_tasks_active_on(&conn, "2026-12-17").unwrap().iter().any(|x| x.id == t.id));
    // progress logged on day 1 via the timer, finished on day 2
    insert_log(&conn, "2026-12-14", None, Some(&secs[0].id), Some(&t.id), 240, None, "timer").unwrap();
    set_today_override(Some(d("2026-12-15")));
    let res = complete_task_ex(&conn, &t.id, true, None, Some(420), None).unwrap();
    assert_eq!(res.task.done_date.as_deref(), Some("2026-12-15"));
    assert_eq!(sum_for_task(&conn, &t.id).unwrap(), 420, "timer + top-up, no double count");
    // no longer shown on day 3
    assert!(!list_tasks_active_on(&conn, "2026-12-16").unwrap().iter().any(|x| x.id == t.id));
    // unchecking removes only the top-up
    complete_task_ex(&conn, &t.id, false, None, None, None).unwrap();
    assert_eq!(sum_for_task(&conn, &t.id).unwrap(), 240);
}

#[test]
fn completed_work_becomes_review_and_returns_next_day() {
    let conn = conn_at("2026-12-14");
    import_study_plan(&conn).unwrap();
    plan_day(&conn, "2026-12-14", &PlanOptions::default()).unwrap();
    let bbc = list_tasks_active_on(&conn, "2026-12-14")
        .unwrap()
        .into_iter()
        .find(|t| t.title.contains("BBC"))
        .unwrap();
    assert!(!goal_by_tag(&conn, "bbc").spec.review.enabled);
    let res = complete_task_ex(&conn, &bbc.id, true, Some("学到 a far cry from".into()), Some(45), Some(true)).unwrap();
    let card = res.review_item.expect("explicitly selected BBC review");
    assert_eq!(card.next_due_date.as_deref(), Some("2026-12-15"));
    assert_eq!(card.suggested_minutes, 5);

    set_today_override(Some(d("2026-12-15")));
    let ran = ensure_day_initialized(&conn, "2026-12-15", false).unwrap();
    assert!(ran.is_some());
    let tasks = list_tasks_active_on(&conn, "2026-12-15").unwrap();
    let rt = tasks.iter().find(|t| t.tier == "review").expect("review inserted");
    assert_eq!(rt.review_item_id.as_deref(), Some(card.id.as_str()));
    // yesterday's untouched routine instances expired quietly
    let left: i64 = conn
        .query_row("SELECT COUNT(1) FROM tasks WHERE plan_date = '2026-12-14' AND status = 'pending' AND source = 'auto' AND due_date IS NULL", [], |r| r.get(0))
        .unwrap();
    assert_eq!(left, 0);
    // checking the review task advances the card
    complete_task_ex(&conn, &rt.id, true, None, None, None).unwrap();
    let after = crate::domain::reviews::get_item(&conn, &card.id).unwrap().unwrap();
    assert_eq!(after.stage, 1);
    assert_eq!(after.next_due_date.as_deref(), Some("2026-12-18"));
    // "again" resets
    let again = rate_item(&conn, &card.id, "again", "2026-12-18").unwrap();
    assert_eq!(again.stage, 0);
    assert_eq!(again.lapses, 1);
    assert!(list_due(&conn, "2026-12-19").unwrap().iter().any(|i| i.id == card.id));
}

#[test]
fn counter_curriculum_advances_and_rolls_back() {
    let conn = conn_at("2026-12-14");
    import_study_plan(&conn).unwrap();
    plan_day(&conn, "2026-12-14", &PlanOptions::default()).unwrap();
    let shin = list_tasks_active_on(&conn, "2026-12-14")
        .unwrap()
        .into_iter()
        .find(|t| t.title.contains("新标日"))
        .expect("新标日 session on Monday");
    assert!(shin.title.contains("第1课 · 视频1/4"), "{}", shin.title);
    super::planning::complete_session(&conn, &shin.id, true, None, Some(27), None, Some(1)).unwrap();
    let g = get_goal_by_id(&conn, shin.goal_id.as_deref().unwrap()).unwrap().unwrap();
    let c = g.spec.curriculum.unwrap();
    assert_eq!((c.counter_next, c.counter_part_next), (1, 2));
    complete_task_ex(&conn, &shin.id, false, None, None, None).unwrap();
    let g = get_goal_by_id(&conn, shin.goal_id.as_deref().unwrap()).unwrap().unwrap();
    let c = g.spec.curriculum.unwrap();
    assert_eq!((c.counter_next, c.counter_part_next), (1, 1));
    let res = super::planning::complete_session(&conn, &shin.id, true, None, Some(48), None, Some(2)).unwrap();
    assert_eq!(res.task.actual_minutes, Some(48));
    let week = week_overview(&conn, d("2026-12-14")).unwrap();
    let budget = week.items.iter().find(|b| Some(&b.goal_id) == shin.goal_id.as_ref()).unwrap();
    assert_eq!((budget.actual_minutes, budget.remaining_minutes), (48, 180));
    let c = goal_by_tag(&conn, "shinhyo").spec.curriculum.unwrap();
    assert_eq!((c.counter_next, c.counter_part_next), (1, 3));
    complete_task_ex(&conn, &shin.id, false, None, None, None).unwrap();
    let c = goal_by_tag(&conn, "shinhyo").spec.curriculum.unwrap();
    assert_eq!((c.counter_next, c.counter_part_next), (1, 1));
}

#[test]
fn low_energy_uses_lite_versions() {
    let conn = conn_at("2026-12-14");
    import_study_plan(&conn).unwrap();
    let draft = build_draft(&conn, "2026-12-14", &PlanOptions { energy: Some("low".into()), capacity_override: None }).unwrap();
    assert!(draft.items.iter().any(|i| i.title.contains("日语保底")));
    assert_eq!(
        draft.items.iter().filter(|i| i.title.contains("byte size")).count(),
        1,
        "byte size Japanese should appear once, not split into extensive + lite"
    );
    assert!(draft.items.iter().any(|i| i.title.contains("BBC 轻量版")));
}

#[test]
fn a_tired_day_stops_lightening_the_plan_once_it_is_over() {
    let conn = conn_at("2026-12-14");
    import_study_plan(&conn).unwrap();
    for day in ["2026-12-14", "2026-12-15"] {
        crate::domain::planning::ensure_day_plan(&conn, day).unwrap();
        conn.execute("UPDATE day_plans SET feeling = 'fatigued' WHERE plan_date = ?1", [day]).unwrap();
    }
    let energy_on = |day: &str| {
        set_today_override(Some(d(day)));
        build_draft(&conn, day, &PlanOptions::default()).unwrap().energy
    };
    assert_eq!(energy_on("2026-12-16"), "low");
    assert_eq!(energy_on("2026-12-17"), "low");
    assert_eq!(energy_on("2026-12-18"), "normal");
    assert_eq!(energy_on("2026-12-25"), "normal");
}

#[test]
fn migrates_a_v2_database_in_place() {
    set_today_override(Some(d("2026-12-14")));
    let conn = Connection::open_in_memory().unwrap();
    // minimal v2 tasks/goals/day_plans tables
    conn.execute_batch(
        "CREATE TABLE tasks (id TEXT PRIMARY KEY, plan_date TEXT NOT NULL, goal_id TEXT, section_id TEXT NOT NULL,
            tier TEXT NOT NULL DEFAULT 'bonus', title TEXT NOT NULL, est_minutes INTEGER NOT NULL DEFAULT 30,
            points REAL NOT NULL DEFAULT 15.0, steps_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'pending',
            completed_at TEXT, note TEXT, reschedule_reason TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
         CREATE TABLE goals (id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'goal', section_id TEXT NOT NULL,
            deadline_date TEXT, default_est_minutes INTEGER NOT NULL DEFAULT 30, default_points REAL NOT NULL DEFAULT 15.0,
            playbook_steps_json TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '', is_archived INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
         INSERT INTO tasks(id, plan_date, section_id, tier, title, est_minutes, status, created_at, updated_at)
            VALUES('t1', '2026-12-10', 's1', 'bonus', '旧任务', 45, 'done', '2026-12-10T10:00:00Z', '2026-12-10T10:00:00Z');",
    )
    .unwrap();
    init_schema(&conn).unwrap();
    let t = crate::domain::planning::get_task_by_id(&conn, "t1").unwrap().unwrap();
    assert_eq!(t.done_date.as_deref(), Some("2026-12-10"));
    assert_eq!(t.actual_minutes, Some(45));
    assert_eq!(t.slot, "focus");
    assert_eq!(sum_for_task(&conn, "t1").unwrap(), 45);
    // running init again is a no-op
    init_schema(&conn).unwrap();
    assert_eq!(sum_for_task(&conn, "t1").unwrap(), 45);
}

#[test]
fn mode_switch_updates_brief_and_protects_logged_effort() {
    let day = "2026-12-14";
    let conn = conn_at(day);
    import_study_plan(&conn).unwrap();
    ensure_day_initialized(&conn, day, true).unwrap();
    let original = super::briefs::get_brief(&conn, day).unwrap().unwrap();
    let tasks = list_tasks_active_on(&conn, day).unwrap();
    let fragment = tasks.iter().find(|t| t.slot == "fragment").unwrap();
    complete_task_ex(&conn, &fragment.id, true, None, Some(10), None).unwrap();
    insert_log(&conn, day, None, None, None, 25, None, "agent").unwrap();
    let low = plan_day(&conn, day, &PlanOptions { energy: Some("low".into()), capacity_override: None }).unwrap();
    assert_eq!(low.draft.capacity_minutes, 360);
    assert_eq!(low.draft.fixed_focus_minutes, 25);
    let bundle = super::planning::get_day_plan_bundle(&conn, Some(day.into())).unwrap();
    assert_eq!(bundle.effort.fragment, 10);
    assert_eq!(bundle.effort.focus, 25);
    assert_ne!(bundle.brief.unwrap().content_md, original.content_md);
    let high = plan_day(&conn, day, &PlanOptions { energy: Some("high".into()), capacity_override: None }).unwrap();
    assert_eq!(high.draft.capacity_minutes, 660);
    assert!(high.draft.items.iter().any(|it| it.title.contains("论文精读") && it.est_minutes >= 300));
}

#[test]
fn standard_week_has_a_writing_block_and_discrete_video_sessions() {
    let conn = conn_at("2026-12-14");
    import_study_plan(&conn).unwrap();
    let mut writing = 0;
    let mut videos = 0;
    let mut lc = 0;
    for day in 14..=20 {
        let date = format!("2026-12-{day}");
        set_today_override(Some(d(&date)));
        let draft = ensure_day_initialized(&conn, &date, false).unwrap().unwrap().draft;
        assert_eq!(draft.capacity_minutes, 540);
        assert!(draft.focus_minutes <= draft.capacity_minutes);
        let mut sessions = Vec::new();
        for t in list_tasks_active_on(&conn, &date).unwrap() {
            if t.status != "pending" || t.tier == "bonus" { continue; }
            if t.tier != "review" {
                if t.title.contains("机考") && t.title.contains("写作") { writing += t.est_minutes; }
                if t.title.contains("新标日") {
                    assert!(matches!(t.est_minutes, 30 | 60));
                    videos += t.est_minutes / 30;
                }
                if t.title.contains("算法题") { lc += 1; }
                if t.goal_id.is_some() && t.slot == "focus" {
                    sessions.push(format!("{} {}", t.title.split('·').next().unwrap().trim(), t.est_minutes));
                }
            }
            complete_task_ex(&conn, &t.id, true, None, None, None).unwrap();
        }
        println!("{date} · {} min · {} due · {}", draft.focus_minutes, list_due(&conn, &date).unwrap().len(), sessions.join(", "));
    }
    assert_eq!(writing, 60);
    assert_eq!(videos, 8);
    assert_eq!(lc, 3);
    let counter = goal_by_tag(&conn, "shinhyo").spec.curriculum.unwrap();
    assert_eq!((counter.counter_next, counter.counter_part_next), (3, 1));
    assert!(list_due(&conn, "2026-12-20").unwrap().is_empty());
}

#[test]
fn short_day_limits_survive_refresh_and_zero_review_budget_is_respected() {
    let day = "2026-12-14";
    let conn = conn_at(day);
    import_study_plan(&conn).unwrap();
    let mut settings = crate::db::get_app_settings(&conn).unwrap();
    settings.review_budget_minutes = 0;
    crate::db::set_kv(&conn, crate::db::KV_APP_SETTINGS, &settings, "synced").unwrap();
    super::reviews::create_item(&conn, "review", "", "", None, None, None, 25, Some(10), day, day).unwrap();
    for cap in [180, 360, 0, 540, 660] {
        let draft = plan_day(&conn, day, &PlanOptions { capacity_override: Some(cap), energy: None }).unwrap().draft;
        assert!(draft.focus_minutes <= cap, "capacity {cap}: {} planned", draft.focus_minutes);
        if cap >= 180 {
            assert!(draft.items.iter().any(|it| it.tier == "core" && it.title.contains("论文精读")));
        }
        assert!(!draft.items.iter().any(|i| i.tier == "review"));
        assert_eq!(draft.review_backlog, 1);
        let bundle = super::planning::get_day_plan_bundle(&conn, Some(day.into())).unwrap();
        assert_eq!(bundle.capacity_minutes, cap);
        assert!(bundle.tasks.iter().filter(|t| t.tier == "core").count() <= 3);
    }
}

#[test]
fn late_timer_replaces_only_the_estimate_and_review_does_not_pay_a_course_budget() {
    let day = "2026-12-14";
    let conn = conn_at(day);
    import_study_plan(&conn).unwrap();
    plan_day(&conn, day, &PlanOptions::default()).unwrap();
    let tasks = list_tasks_active_on(&conn, day).unwrap();
    let task = tasks.iter().find(|t| t.title.contains("BBC")).unwrap();
    complete_task_ex(&conn, &task.id, true, None, None, Some(true)).unwrap();
    insert_log(&conn, day, task.goal_id.as_deref(), Some(&task.section_id), Some(&task.id), 25, None, "timer").unwrap();
    assert_eq!(sum_for_task(&conn, &task.id).unwrap(), 25);
    let next = "2026-12-15";
    set_today_override(Some(d(next)));
    plan_day(&conn, next, &PlanOptions::default()).unwrap();
    let tasks = list_tasks_active_on(&conn, next).unwrap();
    let review = tasks.iter().find(|t| t.tier == "review").unwrap();
    complete_task_ex(&conn, &review.id, true, None, None, None).unwrap();
    assert_eq!(super::timelog::sum_for_goal(&conn, task.goal_id.as_ref().unwrap(), day, next).unwrap(), 25);
}

#[test]
fn course_budgets_combine_units_and_extra_time_without_inventing_progress() {
    use crate::agent::tools::execute;
    for (tag, day, unit, base) in [("leetcode", "2026-12-15", 50, 150), ("shinhyo", "2026-12-14", 30, 240)] {
        let conn = conn_at(day);
        import_study_plan(&conn).unwrap();
        plan_day(&conn, day, &PlanOptions::default()).unwrap();
        let g = goal_by_tag(&conn, tag);
        let task = list_tasks_active_on(&conn, day).unwrap().into_iter()
            .find(|t| t.goal_id.as_ref() == Some(&g.id)).unwrap();
        let status = |date| week_overview(&conn, d(date)).unwrap().items.into_iter()
            .find(|b| b.goal_id == g.id).unwrap();
        let log = |minutes| execute(&conn, "log_time",
            &serde_json::json!({"routine_id":g.id,"minutes":minutes}).to_string()).unwrap();
        log(60);
        assert_eq!(status(day).remaining_minutes, base - 60, "{tag}");
        assert!(status(day).unit_progress.unwrap().starts_with("0/"));
        execute(&conn, "add_task", &serde_json::json!({
            "routine_id":g.id, "title":"额外练习", "actual_minutes":15, "done":true
        }).to_string()).unwrap();
        insert_log(&conn, day, Some(&g.id), Some(&g.section_id), Some(&task.id), 9, None, "timer").unwrap();
        super::planning::complete_session(&conn, &task.id, true, None, Some(18), Some(false), Some(1)).unwrap();
        let b = status(day);
        assert_eq!(b.actual_minutes, 60 + 15 + 18);
        assert_eq!(b.remaining_minutes, base - 60 - 15 - unit);
        assert!(b.unit_progress.unwrap().starts_with("1/"));
        log(base - 75 - unit + 30);
        assert_eq!(status(day).remaining_minutes, 0);
        assert_eq!(status("2026-12-21").carry_in_minutes, 30);
    }
}

#[test]
fn single_video_default_caps_the_session_even_with_a_larger_weekly_max() {
    let day = "2026-12-14";
    let conn = conn_at(day);
    import_study_plan(&conn).unwrap();
    let mut goal = goal_by_tag(&conn, "shinhyo");
    goal.spec.curriculum.as_mut().unwrap().parts_per_session = 1;
    goal.default_est_minutes = 30;
    super::planning::upsert_goal(&conn,
        serde_json::from_value(serde_json::to_value(&goal).unwrap()).unwrap()).unwrap();
    plan_day(&conn, day, &PlanOptions::default()).unwrap();
    let task = list_tasks_active_on(&conn, day).unwrap().into_iter()
        .find(|t| t.goal_id.as_ref() == Some(&goal.id)).unwrap();
    assert_eq!(task.est_minutes, 30);
    assert_eq!(task.meta["partKeys"].as_array().unwrap().len(), 1);
    complete_task_ex(&conn, &task.id, true, None, Some(23), None).unwrap();
    let status = week_overview(&conn, d(day)).unwrap().items.into_iter().find(|b| b.goal_id == goal.id).unwrap();
    assert_eq!(status.unit_progress.as_deref(), Some("1/8 个视频"));
    assert_eq!(status.remaining_minutes, 210);
}

#[test]
fn anki_group_is_atomic_and_only_undoes_tasks_changed_together() {
    use super::planning::complete_task_group;
    let day = "2026-12-14";
    let mut conn = conn_at(day);
    import_study_plan(&conn).unwrap();
    plan_day(&conn, day, &PlanOptions::default()).unwrap();
    let ids: Vec<_> = list_tasks_active_on(&conn, day).unwrap().into_iter()
        .filter(|t| t.title.contains("Anki")).map(|t| t.id).collect();
    assert_eq!(ids.len(), 2);
    let starting_balance = super::ledger::current_balance(&conn).unwrap();
    assert!(complete_task_group(&mut conn, &[ids[0].clone(), "missing".into()], true).is_err());
    assert_eq!(sum_for_task(&conn, &ids[0]).unwrap(), 0);
    assert_eq!(super::ledger::current_balance(&conn).unwrap(), starting_balance);
    let both = complete_task_group(&mut conn, &ids, true).unwrap();
    assert_eq!(both.len(), 2);
    assert_eq!(both.iter().map(|r| r.awarded_points).sum::<f64>(), 10.0);
    assert!(complete_task_group(&mut conn, &ids, true).unwrap().is_empty());
    assert_eq!(complete_task_group(&mut conn, &ids, false).unwrap().len(), 2);
    assert_eq!(super::ledger::current_balance(&conn).unwrap(), starting_balance);
    complete_task_ex(&conn, &ids[0], true, None, Some(13), None).unwrap();
    let changed = complete_task_group(&mut conn, &ids, true).unwrap();
    assert_eq!(changed.len(), 1);
    assert_eq!(changed[0].task.id, ids[1]);
    complete_task_group(&mut conn, &[changed[0].task.id.clone()], false).unwrap();
    assert_eq!(sum_for_task(&conn, &ids[0]).unwrap(), 13);
    assert_eq!(sum_for_task(&conn, &ids[1]).unwrap(), 0);
}

#[test]
fn logs_drive_achievements_and_calibration_without_double_counting() {
    let day = "2026-12-14";
    let conn = conn_at(day);
    import_study_plan(&conn).unwrap();
    plan_day(&conn, day, &PlanOptions::default()).unwrap();
    let tasks = list_tasks_active_on(&conn, day).unwrap();
    let task = tasks.iter().find(|t| t.title.contains("BBC")).unwrap();
    set_today_override(Some(d("2026-12-15")));
    complete_task_ex(&conn, &task.id, true, None, Some(25), Some(false)).unwrap();
    insert_log(&conn, day, task.goal_id.as_deref(), Some(&task.section_id), None, 75, None, "agent").unwrap();
    let stats = super::insights::compute_insights_overview(&conn).unwrap();
    assert_eq!(stats.total_minutes_invested, 100);
    assert_eq!(stats.section_achievements.iter().find(|s| s.section_id == task.section_id).unwrap().total_minutes, 100);
    assert_eq!(stats.heatmap.last().unwrap().completed_count, 1);
    let cal = super::insights::compute_load_calibration(&conn, d("2026-12-16")).unwrap();
    assert_eq!(cal.avg_completed_minutes_7d, 50.0);
}

#[test]
fn shanghai_midnight_uses_local_day_for_plans_and_stickers() {
    let day = "2026-12-14";
    let conn = conn_at(day);
    import_study_plan(&conn).unwrap();
    plan_day(&conn, day, &PlanOptions::default()).unwrap();
    // 04:40 in Shanghai on the 14th is still the 13th in UTC.
    let stamp = "2026-12-13T20:40:00+00:00";
    conn.execute("UPDATE day_plans SET auto_planned_at=?1", [stamp]).unwrap();
    assert!(ensure_day_initialized(&conn, day, false).unwrap().is_none());
    let task = list_tasks_active_on(&conn, day).unwrap().remove(0);
    super::surprise::roll_on_completion(&conn, &task, true).unwrap();
    conn.execute("UPDATE stickers SET created_at=?1", [stamp]).unwrap();
    super::surprise::roll_on_completion(&conn, &task, true).unwrap();
    let count = super::surprise::list(&conn).unwrap().iter().filter(|s| s.reason.starts_with("主线")).count();
    assert_eq!(count, 1);
}

#[test]
fn started_tasks_survive_a_replan() {
    let day = "2026-12-14";
    let conn = conn_at(day);
    import_study_plan(&conn).unwrap();
    plan_day(&conn, day, &PlanOptions::default()).unwrap();
    let tasks = list_tasks_active_on(&conn, day).unwrap();
    let bbc = tasks.iter().find(|t| t.title.contains("BBC")).unwrap();
    let jp = tasks.iter().find(|t| t.title.contains("新标日")).unwrap();
    super::planning::toggle_task_step(&conn, &bbc.id, &bbc.steps[0].id, true).unwrap();
    insert_log(&conn, day, jp.goal_id.as_deref(), Some(&jp.section_id), Some(&jp.id), 15, None, "timer").unwrap();
    super::timelog::refresh_task_actual(&conn, &jp.id).unwrap();
    plan_day(&conn, day, &PlanOptions::default()).unwrap();
    let new_tasks = list_tasks_active_on(&conn, day).unwrap();
    assert!(new_tasks.iter().find(|t| t.id == bbc.id).unwrap().steps[0].done);
    assert!(new_tasks.iter().any(|t| t.id == jp.id && t.actual_minutes == Some(15)));
}
