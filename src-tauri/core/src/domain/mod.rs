pub mod briefs;
pub mod budget;
pub mod companion;
pub mod forecast;
pub mod habits;
pub mod insights;
pub mod ledger;
pub mod markdown_plan;
pub mod memory;
pub mod notes;
pub mod planning;
pub mod portrait;
pub mod presets;
pub mod reviews;
pub mod routines;
pub mod scheduler;
pub mod surprise;
pub mod timelog;

#[cfg(test)]
mod tests_forecast;
#[cfg(test)]
mod tests_v3;
#[cfg(test)]
mod tests_v4;

#[cfg(test)]
mod tests {
    use chrono::NaiveDate;
    use rusqlite::Connection;

    use crate::db::init_schema;
    use crate::domain::habits::{log_habit_delta, upsert_habit_group};
    use crate::domain::insights::{compute_insights_overview, export_bundle_v2};
    use crate::domain::ledger::{current_balance, record_coin_delta};
    use crate::domain::markdown_plan::{
        apply_markdown_to_day_plan, parse_markdown_plan, tasks_to_markdown,
    };
    use crate::domain::notes::{advance_note_review, create_quick_note, list_ebbinghaus_review};
    use crate::domain::planning::{
        list_sections, lock_day_plan, mark_day_disruption, set_day_feeling,
        sync_task_steps_to_goal, toggle_task_complete, upsert_goal, upsert_task,
    };
    use crate::models::{GoalInput, HabitGroupInput, HabitOptionInput, PlaybookStep, TaskInput};

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        init_schema(&conn).expect("schema init");
        conn
    }

    #[test]
    fn coin_balance_never_drops_below_zero() {
        let conn = test_conn();
        let (a1, b1) = record_coin_delta(&conn, "task", "t1", 30.0, None).unwrap();
        assert_eq!(a1, 30.0);
        assert_eq!(b1, 30.0);

        // Negative habit of -50 should clamp to -30, leaving balance at 0.0 (never debt!)
        let (a2, b2) = record_coin_delta(&conn, "habit", "h1", -50.0, None).unwrap();
        assert_eq!(a2, -30.0);
        assert_eq!(b2, 0.0);
        assert_eq!(current_balance(&conn).unwrap(), 0.0);
    }

    #[test]
    fn markdown_roundtrip_preserves_ids_and_never_double_awards_coins() {
        let conn = test_conn();
        let md1 = r#"
## 英语
- [ ] ★ 精听 1 篇 BBC 播客 (35m, +20)
  - [ ] 纯盲听 (6m)
  - [ ] 对照纯英文稿精听 (8m)
- [ ] 背 20 个单词

## 日语
- [ ] 多邻国 1 part (10m, +10)
"#;
        let res1 = apply_markdown_to_day_plan(&conn, "2026-12-12", md1).unwrap();
        assert_eq!(res1.created_count, 3);
        let listen = res1
            .bundle
            .tasks
            .iter()
            .find(|t| t.title.contains("精听"))
            .unwrap()
            .clone();
        assert_eq!(listen.tier, "core");
        assert_eq!(listen.est_minutes, 35);
        assert_eq!(listen.points, 20.0);
        assert_eq!(listen.steps.len(), 2);

        // Complete the core task -> awards 20 + 25% MIT bonus = 25
        let comp = toggle_task_complete(&conn, &listen.id, true, None).unwrap();
        assert_eq!(comp.awarded_points, 20.0);
        assert_eq!(comp.mit_bonus_awarded, 5.0);
        assert_eq!(comp.coin_balance, 25.0);

        // Now serialize back to MD, tweak wording slightly & add a new section "## 论文精读"
        let serialized = tasks_to_markdown(&res1.bundle.sections, &comp.task_list_placeholder(&conn));
        let edited_md = format!(
            "{}\n\n## 论文精读\n- 精读 FlashAttention-2 (NeurIPS) (45m, +30)",
            serialized.replace("BBC 播客", "BBC 播客 2026")
        );
        let res2 = apply_markdown_to_day_plan(&conn, "2026-12-12", &edited_md).unwrap();
        assert!(res2.created_sections.contains(&"论文精读".to_string()));

        // Same task UUID preserved, still done, and balance did NOT double-award!
        let listen_after = res2
            .bundle
            .tasks
            .iter()
            .find(|t| t.title.contains("BBC 播客 2026"))
            .unwrap();
        assert_eq!(listen_after.id, listen.id);
        assert_eq!(listen_after.status, "done");
        assert_eq!(current_balance(&conn).unwrap(), 25.0);
    }

    trait HelperTaskFetch {
        fn task_list_placeholder(&self, conn: &Connection) -> Vec<crate::models::TaskItem>;
    }
    impl HelperTaskFetch for crate::models::CompleteTaskResult {
        fn task_list_placeholder(&self, conn: &Connection) -> Vec<crate::models::TaskItem> {
            crate::domain::planning::list_tasks_for_date(conn, &self.task.plan_date).unwrap()
        }
    }

    #[test]
    fn parser_keeps_non_meta_parentheses_in_title() {
        let parsed = parse_markdown_plan(
            "## 科研\n- 读《Attention》(NeurIPS 2017) (45m, +30)\n- 普通任务 (无数字)\n- 英语精听（35分钟，20分）",
        );
        assert_eq!(parsed.tasks.len(), 3);
        assert_eq!(parsed.tasks[0].title, "读《Attention》(NeurIPS 2017)");
        assert_eq!(parsed.tasks[0].est_minutes, Some(45));
        assert_eq!(parsed.tasks[0].points, Some(30.0));
        assert_eq!(parsed.tasks[1].title, "普通任务 (无数字)");
        assert_eq!(parsed.tasks[1].est_minutes, None);
        assert_eq!(parsed.tasks[2].title, "英语精听");
        assert_eq!(parsed.tasks[2].est_minutes, Some(35));
        assert_eq!(parsed.tasks[2].points, Some(20.0));
    }

    #[test]
    fn mit_stake_refunds_on_excused_disruption() {
        let conn = test_conn();
        record_coin_delta(&conn, "task", "seed", 50.0, None).unwrap();
        let secs = list_sections(&conn, false).unwrap();
        let t = upsert_task(
            &conn,
            TaskInput {
                id: None,
                plan_date: "2026-12-12".to_string(),
                goal_id: None,
                section_id: secs[0].id.clone(),
                tier: "core".to_string(),
                title: "写实验报告".to_string(),
                est_minutes: 60,
                points: 20.0,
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
        let _ = t;

        // Lock with 15 stake -> balance drops 50 -> 35
        let locked = lock_day_plan(&conn, "2026-12-12", 15.0).unwrap();
        assert_eq!(locked.day_plan.mit_stake_coins, 15.0);
        assert_eq!(current_balance(&conn).unwrap(), 35.0);

        // Sudden dinner -> use weekly excuse shield -> stake refunded (35 -> 50) & pending deferred
        let after = mark_day_disruption(&conn, "2026-12-12", "临时聚餐", true, true).unwrap();
        assert!(after.day_plan.excused_disruption);
        assert_eq!(current_balance(&conn).unwrap(), 50.0);
        assert!(after.tasks.is_empty());
    }

    #[test]
    fn playbook_snapshot_isolates_history_and_can_sync_back() {
        let conn = test_conn();
        let secs = list_sections(&conn, false).unwrap();
        let goal = upsert_goal(
            &conn,
            GoalInput {
                id: None,
                title: "英语精听".to_string(),
                kind: "goal".to_string(),
                section_id: secs[1].id.clone(),
                deadline_date: None,
                default_est_minutes: 20,
                default_points: 20.0,
                playbook_steps: vec![
                    PlaybookStep {
                        id: "s1".into(),
                        title: "纯盲听".into(),
                        est_minutes: Some(6),
                        done: false,
                    },
                    PlaybookStep {
                        id: "s2".into(),
                        title: "精听文本".into(),
                        est_minutes: Some(8),
                        done: false,
                    },
                ],
                notes: "每日英语听力".into(),
                is_archived: Some(false),
                sort_order: None,
                spec: None,
            },
        )
        .unwrap();

        let task = upsert_task(
            &conn,
            TaskInput {
                id: None,
                plan_date: "2026-12-12".into(),
                goal_id: Some(goal.id.clone()),
                section_id: goal.section_id.clone(),
                tier: "core".into(),
                title: "英语精听 Day1".into(),
                est_minutes: 20,
                points: 20.0,
                steps: vec![
                    PlaybookStep {
                        id: "s1".into(),
                        title: "纯盲听".into(),
                        est_minutes: Some(6),
                        done: true,
                    },
                    PlaybookStep {
                        id: "s3".into(),
                        title: "影子跟读".into(),
                        est_minutes: Some(5),
                        done: false,
                    },
                ],
                note: None,
                sort_order: None,
                due_date: None,
                slot: None,
                source: None,
                meta: None,
            },
        )
        .unwrap();

        let upgraded_goal = sync_task_steps_to_goal(&conn, &task.id).unwrap();
        assert_eq!(upgraded_goal.playbook_steps.len(), 2);
        assert_eq!(upgraded_goal.playbook_steps[1].title, "影子跟读");
        assert!(!upgraded_goal.playbook_steps[0].done);
    }

    #[test]
    fn tiered_sleep_habit_switches_cleanly_without_double_counting() {
        let conn = test_conn();
        let sleep = upsert_habit_group(
            &conn,
            HabitGroupInput {
                id: None,
                name: "睡眠时间".into(),
                mode: "tiered".into(),
                section_id: None,
                is_archived: Some(false),
                options: vec![
                    HabitOptionInput {
                        id: None,
                        label: "12点前睡".into(),
                        points: 100.0,
                        daily_limit: None,
                    },
                    HabitOptionInput {
                        id: None,
                        label: "1点前睡".into(),
                        points: 40.0,
                        daily_limit: None,
                    },
                ],
            },
        )
        .unwrap();

        let r1 = log_habit_delta(&conn, &sleep.id, &sleep.options[0].id, 1, Some("2026-12-12"), None).unwrap();
        assert_eq!(r1.coin_balance, 100.0);

        // Switch from 12点前 to 1点前 -> replaces previous entry cleanly!
        let r2 = log_habit_delta(&conn, &sleep.id, &sleep.options[1].id, 1, Some("2026-12-12"), None).unwrap();
        assert_eq!(r2.coin_balance, 40.0);
    }

    #[test]
    fn ebbinghaus_advances_and_export_strips_api_key() {
        let conn = test_conn();
        crate::db::set_kv(
            &conn,
            crate::db::KV_AI_CONFIG,
            &crate::models::AiConfig {
                api_key: "sk-SUPER-SECRET-KEY".into(),
                ..Default::default()
            },
            "local_only",
        )
        .unwrap();

        let note = create_quick_note(&conn, "记一个好句子", vec![], None).unwrap();
        let tomorrow = NaiveDate::parse_from_str(note.next_review_date.as_deref().unwrap(), "%Y-%m-%d").unwrap();
        let due = list_ebbinghaus_review(&conn, tomorrow).unwrap();
        assert_eq!(due.len(), 1);

        advance_note_review(&conn, &note.id, false).unwrap();
        let due_after = list_ebbinghaus_review(&conn, tomorrow).unwrap();
        assert!(due_after.is_empty());

        set_day_feeling(&conn, "2026-12-12", Some("steady".into()), true).unwrap();
        let _ = compute_insights_overview(&conn).unwrap();

        let exported = export_bundle_v2(&conn).unwrap();
        assert!(!exported.contains("sk-SUPER-SECRET-KEY"));
    }
}
