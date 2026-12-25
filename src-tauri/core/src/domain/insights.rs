use std::collections::{HashMap, HashSet};

use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::db::{
    get_app_settings, get_user_context_profile, now_utc, parse_date, round_points, set_kv,
    today_date_by_settings, KV_APP_SETTINGS, KV_USER_CONTEXT_PROFILE,
};
use crate::domain::habits::{list_habit_bundles, list_habit_groups, list_habit_logs, list_redemptions, list_rewards};
use crate::domain::ledger::{current_balance, list_coin_ledger, record_coin_delta};
use crate::domain::notes::{list_daily_journals, list_quick_notes};
use crate::domain::planning::{list_goals, list_sections};
use crate::models::{
    AiReviewRecord, CmdResult, ComfortBucket, DayFeelingPoint, DayPlan, ExportBundleV2,
    HeatmapDay, InsightsOverview, LoadCalibration, SectionAchievement, TaskItem, WeeklySeason,
};

pub fn compute_load_calibration(conn: &Connection, today: NaiveDate) -> CmdResult<LoadCalibration> {
    let start = (today - Duration::days(7)).format("%Y-%m-%d").to_string();
    let end = (today - Duration::days(1)).format("%Y-%m-%d").to_string();

    let mut stmt = conn
        .prepare(
            "WITH activity(day, completed, minutes) AS (
                 SELECT plan_date, 0, 0 FROM tasks WHERE deleted_at IS NULL
                 UNION ALL
                 SELECT COALESCE(done_date, plan_date), 1, 0 FROM tasks
                   WHERE deleted_at IS NULL AND status = 'done'
                 UNION ALL
                 SELECT log_date, 0, minutes FROM time_logs WHERE deleted_at IS NULL
             )
             SELECT day, SUM(completed), SUM(minutes) FROM activity
             WHERE day BETWEEN ?1 AND ?2 GROUP BY day",
        )
        .map_err(|e| e.to_string())?;
    let rows: Vec<(String, i64, i64)> = stmt
        .query_map(params![start, end], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let (avg_cnt, avg_mins) = if rows.is_empty() {
        (3.0, 120.0)
    } else {
        let days = rows.len() as f64;
        let sum_cnt: i64 = rows.iter().map(|r| r.1).sum();
        let sum_mins: i64 = rows.iter().map(|r| r.2).sum();
        (
            ((sum_cnt as f64 / days) * 10.0).round() / 10.0,
            (sum_mins as f64 / days).round(),
        )
    };

    let mut f_stmt = conn
        .prepare(
            "SELECT plan_date, feeling FROM day_plans
             WHERE feeling IS NOT NULL AND deleted_at IS NULL
             ORDER BY plan_date DESC LIMIT 5",
        )
        .map_err(|e| e.to_string())?;
    let recent_feelings: Vec<DayFeelingPoint> = f_stmt
        .query_map([], |r| {
            Ok(DayFeelingPoint {
                date: r.get(0)?,
                feeling: r.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    // Only the last days count: a mark from last week says nothing about today.
    let since = |days: i64| (today - Duration::days(days)).format("%Y-%m-%d").to_string();
    let strained_streak = recent_feelings
        .iter()
        .take_while(|f| f.date >= since(3))
        .take_while(|f| f.feeling == "strained" || f.feeling == "fatigued")
        .count();

    let burnout_warning = if strained_streak >= 2 {
        Some("最近连续几天都标记了「勉强/疲惫」，建议今天主动减量、留 2 件主线就好，换点轻松任务调剂节奏。".to_string())
    } else if recent_feelings
        .first()
        .map(|f| f.feeling == "fatigued" && f.date >= since(1))
        .unwrap_or(false)
    {
        Some("昨天标记了「疲惫乏味」，今天可以切轻一点的节奏，给大脑一点喘息空间。".to_string())
    } else {
        None
    };

    Ok(LoadCalibration {
        avg_completed_count_7d: avg_cnt,
        avg_completed_minutes_7d: avg_mins,
        recent_feelings,
        burnout_warning,
    })
}

pub fn ensure_current_weekly_season(conn: &Connection, today: NaiveDate) -> CmdResult<WeeklySeason> {
    let days_from_mon = today.weekday().num_days_from_monday() as i64;
    let week_start_date = today - Duration::days(days_from_mon);
    let week_start = week_start_date.format("%Y-%m-%d").to_string();
    let week_end = (week_start_date + Duration::days(6))
        .format("%Y-%m-%d")
        .to_string();

    let existing: Option<(String, i64, f64, Option<String>)> = conn
        .query_row(
            "SELECT id, target_core_tasks, bonus_coins, claimed_at
             FROM weekly_seasons WHERE week_start = ?1 AND deleted_at IS NULL",
            params![week_start],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let (id, target, bonus, claimed_at) = if let Some(row) = existing {
        row
    } else {
        let nid = Uuid::new_v4().to_string();
        let ts = now_utc();
        conn.execute(
            "INSERT INTO weekly_seasons(id, week_start, target_core_tasks, bonus_coins, claimed_at, created_at, updated_at)
             VALUES(?1, ?2, 12, 50.0, NULL, ?3, ?4)",
            params![nid, week_start, ts, ts],
        )
        .map_err(|e| e.to_string())?;
        (nid, 12, 50.0, None)
    };

    let completed_core: i64 = conn
        .query_row(
            "SELECT COUNT(1) FROM tasks
             WHERE COALESCE(done_date, plan_date) BETWEEN ?1 AND ?2
               AND status = 'done'
               AND deleted_at IS NULL",
            params![week_start, week_end],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    Ok(WeeklySeason {
        id,
        week_start,
        target_core_tasks: target,
        completed_core_tasks: completed_core,
        bonus_coins: bonus,
        claimed_at,
    })
}

pub fn update_weekly_season_target(
    conn: &Connection,
    target_core_tasks: i64,
    bonus_coins: f64,
) -> CmdResult<WeeklySeason> {
    let today = today_date_by_settings(conn)?;
    let season = ensure_current_weekly_season(conn, today)?;
    let target = target_core_tasks.clamp(1, 100);
    let bonus = round_points(bonus_coins.clamp(0.0, 500.0));
    conn.execute(
        "UPDATE weekly_seasons SET target_core_tasks = ?2, bonus_coins = ?3, updated_at = ?4 WHERE id = ?1",
        params![season.id, target, bonus, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    ensure_current_weekly_season(conn, today)
}

pub fn claim_weekly_season_bonus(conn: &Connection) -> CmdResult<(WeeklySeason, f64)> {
    let today = today_date_by_settings(conn)?;
    let season = ensure_current_weekly_season(conn, today)?;
    if season.claimed_at.is_some() {
        return Err("本周宝箱已领取".to_string());
    }
    if season.completed_core_tasks < season.target_core_tasks {
        return Err("尚未达到本周目标件数".to_string());
    }
    let ts = now_utc();
    conn.execute(
        "UPDATE weekly_seasons SET claimed_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![season.id, ts],
    )
    .map_err(|e| e.to_string())?;
    let (_, bal) = record_coin_delta(
        conn,
        "week_bonus",
        &season.id,
        season.bonus_coins,
        Some(&format!("{} 周赛季目标达成宝箱", season.week_start)),
    )?;
    let refreshed = ensure_current_weekly_season(conn, today)?;
    Ok((refreshed, bal))
}

pub fn save_ai_review(
    conn: &Connection,
    period_type: &str,
    period_key: &str,
    content_md: &str,
    metrics_json: &str,
) -> CmdResult<AiReviewRecord> {
    let id = Uuid::new_v4().to_string();
    let ts = now_utc();
    conn.execute(
        "INSERT INTO ai_reviews(id, period_type, period_key, content_md, metrics_snapshot_json, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, period_type, period_key, content_md, metrics_json, ts, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(AiReviewRecord {
        id,
        period_type: period_type.to_string(),
        period_key: period_key.to_string(),
        content_md: content_md.to_string(),
        created_at: ts,
    })
}

pub fn list_ai_reviews(conn: &Connection, limit: i64) -> CmdResult<Vec<AiReviewRecord>> {
    let cap = limit.clamp(1, 100);
    let mut stmt = conn
        .prepare(
            "SELECT id, period_type, period_key, content_md, created_at
             FROM ai_reviews WHERE deleted_at IS NULL
             ORDER BY created_at DESC LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![cap], |r| {
            Ok(AiReviewRecord {
                id: r.get(0)?,
                period_type: r.get(1)?,
                period_key: r.get(2)?,
                content_md: r.get(3)?,
                created_at: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

pub fn compute_insights_overview(conn: &Connection) -> CmdResult<InsightsOverview> {
    let today = today_date_by_settings(conn)?;
    let coin_balance = current_balance(conn)?;

    let (total_tasks_completed, total_minutes_invested): (i64, i64) = conn
        .query_row(
            "SELECT COUNT(1), (SELECT COALESCE(SUM(minutes), 0) FROM time_logs WHERE deleted_at IS NULL)
             FROM tasks WHERE status = 'done' AND deleted_at IS NULL",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| e.to_string())?;

    // Section achievements (permanent cumulative milestones!)
    let sections = list_sections(conn, true)?;
    let mut section_achievements: Vec<SectionAchievement> = Vec::new();
    for sec in sections {
        let (done_cnt, mins): (i64, i64) = conn
            .query_row(
                "SELECT COUNT(1), (SELECT COALESCE(SUM(l.minutes), 0) FROM time_logs l
                   LEFT JOIN goals g ON g.id = l.goal_id
                   WHERE COALESCE(l.section_id, g.section_id) = ?1 AND l.deleted_at IS NULL)
                 FROM tasks WHERE section_id = ?1 AND status = 'done' AND deleted_at IS NULL",
                params![sec.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or((0, 0));
        let habit_cnt: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(l.count), 0)
                 FROM habit_logs l
                 JOIN habit_groups g ON g.id = l.group_id
                 WHERE g.section_id = ?1 AND l.deleted_at IS NULL",
                params![sec.id],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if !sec.is_archived || done_cnt > 0 || habit_cnt > 0 || mins > 0 {
            section_achievements.push(SectionAchievement {
                section_id: sec.id,
                section_name: sec.name,
                color: sec.color,
                unit: sec.unit,
                completed_tasks: done_cnt,
                total_minutes: mins,
                habit_checkins: habit_cnt,
            });
        }
    }

    // 140-day heatmap & streak calculation
    let heatmap_start = today - Duration::days(139);
    let start_str = heatmap_start.format("%Y-%m-%d").to_string();

    let mut day_task_stats: HashMap<String, (i64, i64, i64, i64)> = HashMap::new();
    let mut t_stmt = conn
        .prepare(
            "SELECT COALESCE(done_date, plan_date) AS activity_day,
                    COUNT(1),
                    SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END),
                    SUM(CASE WHEN tier = 'core' THEN 1 ELSE 0 END),
                    SUM(CASE WHEN tier = 'core' AND status = 'done' THEN 1 ELSE 0 END)
             FROM tasks
             WHERE deleted_at IS NULL AND status IN ('pending', 'done')
             GROUP BY activity_day",
        )
        .map_err(|e| e.to_string())?;
    let t_rows = t_stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, i64>(3)?,
                r.get::<_, i64>(4)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    for (d, total, done, core_total, core_done) in t_rows {
        day_task_stats.insert(d, (total, done, core_total, core_done));
    }

    let mut day_plan_meta: HashMap<String, (Option<String>, bool)> = HashMap::new();
    let mut dp_stmt = conn
        .prepare("SELECT plan_date, feeling, excused_disruption FROM day_plans WHERE deleted_at IS NULL")
        .map_err(|e| e.to_string())?;
    let dp_rows = dp_stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, i64>(2)? != 0,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    for (d, feeling, excused) in dp_rows {
        day_plan_meta.insert(d, (feeling, excused));
    }

    // Active dates for streaks: >= 1 completed task OR >= 1 habit log OR excused disruption
    let mut active_dates: HashSet<NaiveDate> = HashSet::new();
    for (d, (_, done, _, _)) in &day_task_stats {
        if *done > 0 {
            if let Ok(nd) = parse_date(d) {
                active_dates.insert(nd);
            }
        }
    }
    for (d, (_, excused)) in &day_plan_meta {
        if *excused {
            if let Ok(nd) = parse_date(d) {
                active_dates.insert(nd);
            }
        }
    }
    let mut hl_stmt = conn
        .prepare("SELECT log_date FROM habit_logs WHERE deleted_at IS NULL
                  UNION SELECT log_date FROM time_logs WHERE deleted_at IS NULL
                  GROUP BY log_date HAVING SUM(minutes) > 0")
        .map_err(|e| e.to_string())?;
    for d in hl_stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?
        .flatten()
    {
        if let Ok(nd) = parse_date(&d) {
            active_dates.insert(nd);
        }
    }

    let mut current_streak = 0_i64;
    let mut cursor = if active_dates.contains(&today) {
        today
    } else {
        today - Duration::days(1)
    };
    while active_dates.contains(&cursor) {
        current_streak += 1;
        cursor -= Duration::days(1);
    }

    let mut sorted_dates: Vec<NaiveDate> = active_dates.into_iter().collect();
    sorted_dates.sort();
    let mut longest_streak = 0_i64;
    let mut run = 0_i64;
    let mut prev: Option<NaiveDate> = None;
    for d in sorted_dates {
        if prev.map(|p| d == p + Duration::days(1)).unwrap_or(false) {
            run += 1;
        } else {
            run = 1;
        }
        longest_streak = longest_streak.max(run);
        prev = Some(d);
    }

    let mut heatmap = Vec::with_capacity(140);
    let mut hc = heatmap_start;
    while hc <= today {
        let ds = hc.format("%Y-%m-%d").to_string();
        let (_, done, core_total, core_done) = day_task_stats.get(&ds).copied().unwrap_or((0, 0, 0, 0));
        let (feeling, excused) = day_plan_meta.get(&ds).cloned().unwrap_or((None, false));
        heatmap.push(HeatmapDay {
            date: ds,
            completed_count: done,
            core_completed: core_done,
            core_total,
            feeling,
            excused,
        });
        hc += Duration::days(1);
    }
    let _ = start_str;

    // Comfort zone buckets: planned count -> completion rate & feeling breakdown
    let bucket_defs = [("1-2 件", 1_i64, 2_i64), ("3 件", 3, 3), ("4 件", 4, 4), ("5 件+", 5, 999)];
    let mut comfort_zone = Vec::new();
    for (label, min_p, max_p) in bucket_defs {
        let mut days_cnt = 0_i64;
        let mut rate_sum = 0.0;
        let mut feeling_total = 0_i64;
        let mut comfortable = 0_i64;
        let mut strained = 0_i64;

        for (d, (total, done, _, _)) in &day_task_stats {
            if *total >= min_p && *total <= max_p {
                days_cnt += 1;
                rate_sum += (*done as f64) / (*total as f64);
                if let Some((Some(f), _)) = day_plan_meta.get(d) {
                    feeling_total += 1;
                    if f == "easy" || f == "steady" {
                        comfortable += 1;
                    } else if f == "strained" || f == "fatigued" {
                        strained += 1;
                    }
                }
            }
        }
        comfort_zone.push(ComfortBucket {
            label: label.to_string(),
            days_count: days_cnt,
            avg_completion_rate: if days_cnt > 0 {
                ((rate_sum / days_cnt as f64) * 100.0).round()
            } else {
                0.0
            },
            comfortable_rate: if feeling_total > 0 {
                ((comfortable as f64 / feeling_total as f64) * 100.0).round()
            } else {
                0.0
            },
            strained_rate: if feeling_total > 0 {
                ((strained as f64 / feeling_total as f64) * 100.0).round()
            } else {
                0.0
            },
        });
    }

    let weekly_season = ensure_current_weekly_season(conn, today)?;
    let ai_reviews = list_ai_reviews(conn, 20)?;

    Ok(InsightsOverview {
        coin_balance,
        total_tasks_completed,
        total_minutes_invested,
        current_streak_days: current_streak,
        longest_streak_days: longest_streak,
        section_achievements,
        heatmap,
        comfort_zone,
        weekly_season,
        ai_reviews,
    })
}

/// Exports all synced user data as JSON. Explicitly EXCLUDES `ai_config` (API keys) and local window states.
pub fn export_bundle_v2(conn: &Connection) -> CmdResult<String> {
    let app_settings = get_app_settings(conn)?;
    let user_context_profile = get_user_context_profile(conn)?;
    let sections = list_sections(conn, true)?;
    let goals = list_goals(conn, true)?;

    let mut dp_stmt = conn
        .prepare("SELECT id, plan_date, status, mit_stake_coins, mit_stake_settled, mit_bonus_awarded, feeling, excused_disruption, disruption_note, created_at, updated_at, capacity_minutes, auto_planned_at FROM day_plans WHERE deleted_at IS NULL ORDER BY plan_date ASC")
        .map_err(|e| e.to_string())?;
    let day_plans = dp_stmt
        .query_map([], |row| {
            Ok(DayPlan {
                id: row.get(0)?,
                plan_date: row.get(1)?,
                status: row.get(2)?,
                mit_stake_coins: row.get(3)?,
                mit_stake_settled: row.get::<_, i64>(4)? != 0,
                mit_bonus_awarded: row.get::<_, i64>(5)? != 0,
                feeling: row.get(6)?,
                excused_disruption: row.get::<_, i64>(7)? != 0,
                disruption_note: row.get(8)?,
                created_at: row.get(9)?,
                updated_at: row.get(10)?,
                capacity_minutes: row.get(11)?,
                auto_planned_at: row.get(12)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let tasks: Vec<TaskItem> = crate::domain::planning::query_tasks(conn, "1 = 1", &[])?;

    let habit_groups = list_habit_groups(conn, None, true)?;
    let habit_bundles = list_habit_bundles(conn)?;
    let habit_logs = list_habit_logs(conn, 5000)?;
    let rewards = list_rewards(conn)?;
    let redemptions = list_redemptions(conn, 5000)?;
    let coin_ledger = list_coin_ledger(conn, 5000)?;
    let quick_notes = list_quick_notes(conn, None, None, 5000)?;
    let daily_journals = list_daily_journals(conn, 5000)?;

    let mut ws_stmt = conn
        .prepare("SELECT id, week_start, target_core_tasks, bonus_coins, claimed_at FROM weekly_seasons WHERE deleted_at IS NULL")
        .map_err(|e| e.to_string())?;
    let weekly_seasons = ws_stmt
        .query_map([], |r| {
            Ok(WeeklySeason {
                id: r.get(0)?,
                week_start: r.get(1)?,
                target_core_tasks: r.get(2)?,
                completed_core_tasks: 0,
                bonus_coins: r.get(3)?,
                claimed_at: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let ai_reviews = list_ai_reviews(conn, 500)?;

    let bundle = ExportBundleV2 {
        version: "3.0".to_string(),
        exported_at: now_utc(),
        app_settings,
        user_context_profile,
        sections,
        goals,
        day_plans,
        tasks,
        habit_groups,
        habit_bundles,
        habit_logs,
        rewards,
        redemptions,
        coin_ledger,
        quick_notes,
        daily_journals,
        weekly_seasons,
        ai_reviews,
        time_logs: crate::domain::timelog::list_logs(conn, "0000-01-01", "9999-12-31", None)?,
        routine_weeks: crate::domain::budget::list_all_weeks(conn)?,
        review_items: crate::domain::reviews::list_all(conn, true)?,
        memories: crate::domain::memory::list_memories(conn)?,
        stickers: crate::domain::surprise::list(conn)?,
        day_briefs: crate::domain::briefs::list_briefs(conn)?,
    };

    serde_json::to_string_pretty(&bundle).map_err(|e| e.to_string())
}

pub fn import_bundle_v2(conn: &mut Connection, raw_json: &str) -> CmdResult<()> {
    let bundle: ExportBundleV2 =
        serde_json::from_str(raw_json).map_err(|e| format!("备份 JSON 格式无效: {e}"))?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    for table in [
        "sections",
        "goals",
        "day_plans",
        "tasks",
        "habit_groups",
        "habit_options",
        "habit_bundles",
        "habit_logs",
        "rewards",
        "redemptions",
        "coin_ledger",
        "quick_notes",
        "daily_journals",
        "weekly_seasons",
        "ai_reviews",
        "time_logs",
        "routine_weeks",
        "review_items",
        "memories",
        "stickers",
        "day_briefs",
    ] {
        tx.execute(&format!("DELETE FROM {table}"), [])
            .map_err(|e| e.to_string())?;
    }

    set_kv(&tx, KV_APP_SETTINGS, &bundle.app_settings, "synced")?;
    set_kv(
        &tx,
        KV_USER_CONTEXT_PROFILE,
        &bundle.user_context_profile,
        "synced",
    )?;

    for s in bundle.sections {
        tx.execute(
            "INSERT INTO sections(id, name, color, unit, default_est_minutes, default_points, is_archived, sort_order, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![s.id, s.name, s.color, s.unit, s.default_est_minutes, s.default_points, i64::from(s.is_archived), s.sort_order, s.created_at, s.updated_at],
        ).map_err(|e| e.to_string())?;
    }
    for g in bundle.goals {
        let steps = serde_json::to_string(&g.playbook_steps).unwrap_or_else(|_| "[]".into());
        let spec = serde_json::to_string(&g.spec).unwrap_or_else(|_| "{}".into());
        tx.execute(
            "INSERT INTO goals(id, title, kind, section_id, deadline_date, default_est_minutes, default_points, playbook_steps_json, notes, is_archived, sort_order, created_at, updated_at, spec_json)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![g.id, g.title, g.kind, g.section_id, g.deadline_date, g.default_est_minutes, g.default_points, steps, g.notes, i64::from(g.is_archived), g.sort_order, g.created_at, g.updated_at, spec],
        ).map_err(|e| e.to_string())?;
    }
    for dp in bundle.day_plans {
        tx.execute(
            "INSERT INTO day_plans(id, plan_date, status, mit_stake_coins, mit_stake_settled, mit_bonus_awarded, feeling, excused_disruption, disruption_note, created_at, updated_at, capacity_minutes, auto_planned_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![dp.id, dp.plan_date, dp.status, dp.mit_stake_coins, i64::from(dp.mit_stake_settled), i64::from(dp.mit_bonus_awarded), dp.feeling, i64::from(dp.excused_disruption), dp.disruption_note, dp.created_at, dp.updated_at, dp.capacity_minutes, dp.auto_planned_at],
        ).map_err(|e| e.to_string())?;
    }
    for t in bundle.tasks {
        let steps = serde_json::to_string(&t.steps).unwrap_or_else(|_| "[]".into());
        let meta = if t.meta.is_null() { "{}".to_string() } else { serde_json::to_string(&t.meta).unwrap_or_else(|_| "{}".into()) };
        let done_date = t.done_date.clone().or_else(|| if t.status == "done" { Some(t.plan_date.clone()) } else { None });
        tx.execute(
            "INSERT INTO tasks(id, plan_date, goal_id, section_id, tier, title, est_minutes, points, steps_json, status, completed_at, note, reschedule_reason, sort_order, created_at, updated_at, due_date, actual_minutes, source, auto_key, review_item_id, slot, user_touched, done_date, meta_json)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25)",
            params![t.id, t.plan_date, t.goal_id, t.section_id, t.tier, t.title, t.est_minutes, t.points, steps, t.status, t.completed_at, t.note, t.reschedule_reason, t.sort_order, t.created_at, t.updated_at, t.due_date, t.actual_minutes, t.source, t.auto_key, t.review_item_id, t.slot, i64::from(t.user_touched), done_date, meta],
        ).map_err(|e| e.to_string())?;
    }
    for hg in bundle.habit_groups {
        tx.execute(
            "INSERT INTO habit_groups(id, name, mode, section_id, is_archived, sort_order, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![hg.id, hg.name, hg.mode, hg.section_id, i64::from(hg.is_archived), hg.sort_order, hg.created_at, hg.updated_at],
        ).map_err(|e| e.to_string())?;
        for opt in hg.options {
            tx.execute(
                "INSERT INTO habit_options(id, group_id, label, points, daily_limit, sort_order, created_at, updated_at)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![opt.id, opt.group_id, opt.label, opt.points, opt.daily_limit, opt.sort_order, hg.created_at, hg.updated_at],
            ).map_err(|e| e.to_string())?;
        }
    }
    for b in bundle.habit_bundles {
        let items = serde_json::to_string(&b.items).unwrap_or_else(|_| "[]".into());
        tx.execute(
            "INSERT INTO habit_bundles(id, name, items_json, sort_order, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
            params![b.id, b.name, items, b.sort_order, b.created_at, b.updated_at],
        ).map_err(|e| e.to_string())?;
    }
    for l in bundle.habit_logs {
        tx.execute(
            "INSERT INTO habit_logs(id, log_date, group_id, option_id, count, points_delta, note, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![l.id, l.log_date, l.group_id, l.option_id, l.count, l.points_delta, l.note, l.created_at, l.created_at],
        ).map_err(|e| e.to_string())?;
    }
    for r in bundle.rewards {
        tx.execute(
            "INSERT INTO rewards(id, name, cost_points, limit_type, window_days, max_redeem_in_window, sort_order, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![r.id, r.name, r.cost_points, r.limit_type, r.window_days, r.max_redeem_in_window, r.sort_order, r.created_at, r.updated_at],
        ).map_err(|e| e.to_string())?;
    }
    for rd in bundle.redemptions {
        tx.execute(
            "INSERT INTO redemptions(id, reward_id, reward_name_snapshot, cost_points, redeemed_at, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![rd.id, rd.reward_id, rd.reward_name_snapshot, rd.cost_points, rd.redeemed_at, rd.redeemed_at, rd.redeemed_at],
        ).map_err(|e| e.to_string())?;
    }
    for cl in bundle.coin_ledger {
        tx.execute(
            "INSERT INTO coin_ledger(id, source_type, source_id, raw_delta, applied_delta, note, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![cl.id, cl.source_type, cl.source_id, cl.raw_delta, cl.applied_delta, cl.note, cl.created_at, cl.created_at],
        ).map_err(|e| e.to_string())?;
    }
    for qn in bundle.quick_notes {
        let att = serde_json::to_string(&qn.attachment_ids).unwrap_or_else(|_| "[]".into());
        tx.execute(
            "INSERT INTO quick_notes(id, content_md, attachment_ids_json, section_id, review_stage, next_review_date, review_muted, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![qn.id, qn.content_md, att, qn.section_id, qn.review_stage, qn.next_review_date, i64::from(qn.review_muted), qn.created_at, qn.updated_at],
        ).map_err(|e| e.to_string())?;
    }
    for dj in bundle.daily_journals {
        tx.execute(
            "INSERT INTO daily_journals(id, entry_date, content_md, ai_assisted, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
            params![dj.id, dj.entry_date, dj.content_md, i64::from(dj.ai_assisted), dj.created_at, dj.updated_at],
        ).map_err(|e| e.to_string())?;
    }
    for ws in bundle.weekly_seasons {
        let ts = now_utc();
        tx.execute(
            "INSERT INTO weekly_seasons(id, week_start, target_core_tasks, bonus_coins, claimed_at, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![ws.id, ws.week_start, ws.target_core_tasks, ws.bonus_coins, ws.claimed_at, ts, ts],
        ).map_err(|e| e.to_string())?;
    }
    for rev in bundle.ai_reviews {
        tx.execute(
            "INSERT INTO ai_reviews(id, period_type, period_key, content_md, metrics_snapshot_json, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, '{}', ?5, ?6)",
            params![rev.id, rev.period_type, rev.period_key, rev.content_md, rev.created_at, rev.created_at],
        ).map_err(|e| e.to_string())?;
    }

    for l in bundle.time_logs {
        tx.execute(
            "INSERT INTO time_logs(id, log_date, goal_id, section_id, task_id, minutes, note, source, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
            params![l.id, l.log_date, l.goal_id, l.section_id, l.task_id, l.minutes, l.note, l.source, l.created_at],
        ).map_err(|e| e.to_string())?;
    }
    for w in bundle.routine_weeks {
        tx.execute(
            "INSERT INTO routine_weeks(id, goal_id, week_start, base_minutes, carry_in_minutes, target_minutes, status, reason, decided_by, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![w.id, w.goal_id, w.week_start, w.base_minutes, w.carry_in_minutes, w.target_minutes, w.status, w.reason, w.decided_by, w.created_at, w.updated_at],
        ).map_err(|e| e.to_string())?;
    }
    for r in bundle.review_items {
        tx.execute(
            "INSERT INTO review_items(id, title, content_md, hint, source_task_id, goal_id, section_id, base_minutes, fixed_minutes, stage, ease, interval_days, next_due_date, last_reviewed_date, lapses, status, created_date, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
            params![r.id, r.title, r.content_md, r.hint, r.source_task_id, r.goal_id, r.section_id, r.base_minutes, r.fixed_minutes, r.stage, r.ease, r.interval_days, r.next_due_date, r.last_reviewed_date, r.lapses, r.status, r.created_date, r.created_at, r.updated_at],
        ).map_err(|e| e.to_string())?;
    }
    for m in bundle.memories {
        tx.execute(
            "INSERT INTO memories(id, kind, content, importance, pinned, source, use_count, last_used_at, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![m.id, m.kind, m.content, m.importance, i64::from(m.pinned), m.source, m.use_count, m.last_used_at, m.created_at, m.updated_at],
        ).map_err(|e| e.to_string())?;
    }
    for st in bundle.stickers {
        tx.execute(
            "INSERT INTO stickers(id, sticker_key, emoji, name, rarity, reason, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
            params![st.id, st.sticker_key, st.emoji, st.name, st.rarity, st.reason, st.created_at],
        ).map_err(|e| e.to_string())?;
    }
    for b in bundle.day_briefs {
        tx.execute(
            "INSERT INTO day_briefs(id, plan_date, content_md, mood, source, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?6)",
            params![crate::db::new_id(), b.plan_date, b.content_md, b.mood, b.source, b.created_at],
        ).map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}
