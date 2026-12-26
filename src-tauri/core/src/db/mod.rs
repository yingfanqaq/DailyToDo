use chrono::{NaiveDate, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{de::DeserializeOwned, Serialize};
use uuid::Uuid;

use crate::domain::companion;
use crate::models::{
    AgentState, AiConfig, AppSettings, CmdResult, NormalWindowState, OverlayState, ShortcutBinding,
};

pub const KV_APP_SETTINGS: &str = "app_settings";
pub const KV_AI_CONFIG: &str = "ai_config";
pub const KV_USER_CONTEXT_PROFILE: &str = "user_context_profile";
pub const KV_OVERLAY_STATE: &str = "overlay_state";
pub const KV_NORMAL_WINDOW_STATE: &str = "normal_window_state";
pub const KV_SHORTCUTS: &str = "shortcuts";
pub const KV_ACTIVE_TIMER: &str = "active_focus_timer";
pub const KV_AGENT_STATE: &str = "agent_state";

pub fn now_utc() -> String {
    Utc::now().to_rfc3339()
}

pub fn round_points(value: f64) -> f64 {
    let r = (value * 100.0).round() / 100.0;
    if r == -0.0 {
        0.0
    } else {
        r
    }
}

pub fn parse_date(raw: &str) -> CmdResult<NaiveDate> {
    NaiveDate::parse_from_str(raw.trim(), "%Y-%m-%d")
        .map_err(|_| format!("日期格式无效，应为 YYYY-MM-DD: {raw}"))
}

pub fn today_date_for_tz(timezone: &str) -> NaiveDate {
    date_at(Utc::now(), timezone, 0)
}

/// "Today" in the user's timezone, where the day only turns over at `day_start_hour`
/// (e.g. 4 → anything before 04:00 still belongs to yesterday, so a late wrap-up at
/// 00:30 doesn't land on a fresh, auto-planned day).
pub fn today_date_for(timezone: &str, day_start_hour: i64) -> NaiveDate {
    date_at(Utc::now(), timezone, day_start_hour)
}

fn date_at(instant: chrono::DateTime<Utc>, timezone: &str, day_start_hour: i64) -> NaiveDate {
    // The cutoff is a wall-clock hour, including on 23- and 25-hour days.
    let local = match timezone.trim().parse::<chrono_tz::Tz>() {
        Ok(tz) => instant.with_timezone(&tz).naive_local(),
        Err(_) => instant.with_timezone(&chrono::Local).naive_local(),
    };
    (local - chrono::Duration::hours(day_start_hour.clamp(0, 8))).date()
}

/// The planner day a timestamp belongs to (timezone + day-start hour applied).
pub fn local_date_of(timestamp: &str, timezone: &str, day_start_hour: i64) -> Option<NaiveDate> {
    let instant = chrono::DateTime::parse_from_rfc3339(timestamp).ok()?;
    Some(date_at(instant.with_timezone(&Utc), timezone, day_start_hour))
}

thread_local! {
    /// Test hook: pretend "today" is a fixed date on this thread.
    static TODAY_OVERRIDE: std::cell::Cell<Option<NaiveDate>> = const { std::cell::Cell::new(None) };
}

/// Pins "today" for the current thread (tests / simulations). `None` restores the clock.
pub fn set_today_override(d: Option<NaiveDate>) {
    TODAY_OVERRIDE.with(|c| c.set(d));
}

pub fn today_date_by_settings(conn: &Connection) -> CmdResult<NaiveDate> {
    if let Some(d) = TODAY_OVERRIDE.with(|c| c.get()) {
        return Ok(d);
    }
    let settings = get_app_settings(conn)?;
    Ok(today_date_for(&settings.timezone, settings.day_start_hour))
}

/// Local wall-clock time "HH:MM" in the configured timezone.
pub fn local_time_hhmm(conn: &Connection) -> String {
    let tz_str = get_app_settings(conn).map(|s| s.timezone).unwrap_or_default();
    match tz_str.trim().parse::<chrono_tz::Tz>() {
        Ok(tz) => Utc::now().with_timezone(&tz).format("%H:%M").to_string(),
        Err(_) => chrono::Local::now().format("%H:%M").to_string(),
    }
}

/// Converts a stored RFC3339 UTC timestamp to the user's configured local date.
pub fn utc_iso_to_local_date(conn: &Connection, iso: &str) -> Option<NaiveDate> {
    let settings = get_app_settings(conn).ok()?;
    local_date_of(iso, &settings.timezone, settings.day_start_hour)
}

/// Converts a stored RFC3339 UTC timestamp to "YYYY-MM-DD HH:MM" in the configured timezone.
pub fn utc_iso_to_local_hm(conn: &Connection, iso: &str) -> String {
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(iso) {
        let tz_str = get_app_settings(conn).map(|s| s.timezone).unwrap_or_default();
        if let Ok(tz) = tz_str.trim().parse::<chrono_tz::Tz>() {
            return dt.with_timezone(&tz).format("%Y-%m-%d %H:%M").to_string();
        }
        return dt.with_timezone(&chrono::Local).format("%Y-%m-%d %H:%M").to_string();
    }
    iso.chars().take(16).collect()
}

pub fn ymd(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

/// Monday of the ISO week containing `d`.
pub fn week_start_of(d: NaiveDate) -> NaiveDate {
    use chrono::Datelike;
    d - chrono::Duration::days(d.weekday().num_days_from_monday() as i64)
}

pub fn new_id() -> String {
    Uuid::new_v4().to_string()
}

pub fn init_schema(conn: &Connection) -> CmdResult<()> {
    conn.execute_batch(
        r#"
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS kv_settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'synced',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sections (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            color TEXT NOT NULL DEFAULT '#4E7A5B',
            unit TEXT NOT NULL DEFAULT '次',
            default_est_minutes INTEGER NOT NULL DEFAULT 30,
            default_points REAL NOT NULL DEFAULT 15.0,
            is_archived INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS goals (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            kind TEXT NOT NULL DEFAULT 'goal',
            section_id TEXT NOT NULL,
            deadline_date TEXT,
            default_est_minutes INTEGER NOT NULL DEFAULT 30,
            default_points REAL NOT NULL DEFAULT 15.0,
            playbook_steps_json TEXT NOT NULL DEFAULT '[]',
            notes TEXT NOT NULL DEFAULT '',
            is_archived INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS day_plans (
            id TEXT PRIMARY KEY,
            plan_date TEXT NOT NULL UNIQUE,
            status TEXT NOT NULL DEFAULT 'unplanned',
            mit_stake_coins REAL NOT NULL DEFAULT 0.0,
            mit_stake_settled INTEGER NOT NULL DEFAULT 0,
            mit_bonus_awarded INTEGER NOT NULL DEFAULT 0,
            feeling TEXT,
            excused_disruption INTEGER NOT NULL DEFAULT 0,
            disruption_note TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            plan_date TEXT NOT NULL,
            goal_id TEXT,
            section_id TEXT NOT NULL,
            tier TEXT NOT NULL DEFAULT 'bonus',
            title TEXT NOT NULL,
            est_minutes INTEGER NOT NULL DEFAULT 30,
            points REAL NOT NULL DEFAULT 15.0,
            steps_json TEXT NOT NULL DEFAULT '[]',
            status TEXT NOT NULL DEFAULT 'pending',
            completed_at TEXT,
            note TEXT,
            reschedule_reason TEXT,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS habit_groups (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            mode TEXT NOT NULL DEFAULT 'counter',
            section_id TEXT,
            is_archived INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS habit_options (
            id TEXT PRIMARY KEY,
            group_id TEXT NOT NULL,
            label TEXT NOT NULL,
            points REAL NOT NULL DEFAULT 5.0,
            daily_limit INTEGER,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS habit_bundles (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            items_json TEXT NOT NULL DEFAULT '[]',
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS habit_logs (
            id TEXT PRIMARY KEY,
            log_date TEXT NOT NULL,
            group_id TEXT NOT NULL,
            option_id TEXT NOT NULL,
            count INTEGER NOT NULL DEFAULT 1,
            points_delta REAL NOT NULL DEFAULT 0.0,
            note TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS rewards (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            cost_points REAL NOT NULL DEFAULT 10.0,
            limit_type TEXT NOT NULL DEFAULT 'unlimited',
            window_days INTEGER,
            max_redeem_in_window INTEGER,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS redemptions (
            id TEXT PRIMARY KEY,
            reward_id TEXT NOT NULL,
            reward_name_snapshot TEXT NOT NULL,
            cost_points REAL NOT NULL,
            redeemed_at TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS coin_ledger (
            id TEXT PRIMARY KEY,
            source_type TEXT NOT NULL,
            source_id TEXT NOT NULL,
            raw_delta REAL NOT NULL,
            applied_delta REAL NOT NULL,
            note TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS quick_notes (
            id TEXT PRIMARY KEY,
            content_md TEXT NOT NULL,
            attachment_ids_json TEXT NOT NULL DEFAULT '[]',
            section_id TEXT,
            review_stage INTEGER NOT NULL DEFAULT 0,
            next_review_date TEXT,
            review_muted INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS daily_journals (
            id TEXT PRIMARY KEY,
            entry_date TEXT NOT NULL UNIQUE,
            content_md TEXT NOT NULL DEFAULT '',
            ai_assisted INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS attachments (
            id TEXT PRIMARY KEY,
            rel_path TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            sha256 TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS weekly_seasons (
            id TEXT PRIMARY KEY,
            week_start TEXT NOT NULL UNIQUE,
            target_core_tasks INTEGER NOT NULL DEFAULT 12,
            bonus_coins REAL NOT NULL DEFAULT 50.0,
            claimed_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS ai_reviews (
            id TEXT PRIMARY KEY,
            period_type TEXT NOT NULL,
            period_key TEXT NOT NULL,
            content_md TEXT NOT NULL,
            metrics_snapshot_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_tasks_plan_date ON tasks(plan_date, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_tasks_section ON tasks(section_id, status, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_habit_logs_date ON habit_logs(log_date, group_id, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_coin_ledger_source ON coin_ledger(source_type, source_id, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_quick_notes_review ON quick_notes(next_review_date, review_muted, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_daily_journals_date ON daily_journals(entry_date, deleted_at);
        "#,
    )
    .map_err(|e| format!("初始化数据库结构失败: {e}"))?;

    migrate_v3(conn)?;
    seed_defaults_if_empty(conn)?;
    Ok(())
}

/// Current schema version stored in `PRAGMA user_version`.
pub const SCHEMA_VERSION: i64 = 3;

fn column_exists(conn: &Connection, table: &str, column: &str) -> CmdResult<bool> {
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|e| e.to_string())?;
    let names = stmt
        .query_map([], |r| r.get::<_, String>(1))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(names.iter().any(|n| n.eq_ignore_ascii_case(column)))
}

fn add_column_if_missing(conn: &Connection, table: &str, column: &str, decl: &str) -> CmdResult<()> {
    if !column_exists(conn, table, column)? {
        conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {column} {decl};"))
            .map_err(|e| format!("迁移 {table}.{column} 失败: {e}"))?;
    }
    Ok(())
}

/// Non-destructive v2 → v3 migration. Safe to run on every start.
fn migrate_v3(conn: &Connection) -> CmdResult<()> {
    // tasks: multi-day windows, actual time, scheduler bookkeeping
    add_column_if_missing(conn, "tasks", "due_date", "TEXT")?;
    add_column_if_missing(conn, "tasks", "actual_minutes", "INTEGER")?;
    add_column_if_missing(conn, "tasks", "source", "TEXT NOT NULL DEFAULT 'manual'")?;
    add_column_if_missing(conn, "tasks", "auto_key", "TEXT")?;
    add_column_if_missing(conn, "tasks", "review_item_id", "TEXT")?;
    add_column_if_missing(conn, "tasks", "slot", "TEXT NOT NULL DEFAULT 'focus'")?;
    add_column_if_missing(conn, "tasks", "user_touched", "INTEGER NOT NULL DEFAULT 0")?;
    add_column_if_missing(conn, "tasks", "done_date", "TEXT")?;
    add_column_if_missing(conn, "tasks", "meta_json", "TEXT NOT NULL DEFAULT '{}'")?;
    // goals become routines with a scheduling spec
    add_column_if_missing(conn, "goals", "spec_json", "TEXT NOT NULL DEFAULT '{}'")?;
    // day plans remember whether the scheduler already laid them out
    add_column_if_missing(conn, "day_plans", "auto_planned_at", "TEXT")?;
    add_column_if_missing(conn, "day_plans", "capacity_minutes", "INTEGER")?;
    add_column_if_missing(conn, "day_plans", "capacity_source", "TEXT")?;
    add_column_if_missing(conn, "day_plans", "deferred_json", "TEXT NOT NULL DEFAULT '[]'")?;
    add_column_if_missing(conn, "day_plans", "load_note", "TEXT")?;

    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS time_logs (
            id TEXT PRIMARY KEY,
            log_date TEXT NOT NULL,
            goal_id TEXT,
            section_id TEXT,
            task_id TEXT,
            minutes INTEGER NOT NULL,
            note TEXT,
            source TEXT NOT NULL DEFAULT 'manual',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS routine_weeks (
            id TEXT PRIMARY KEY,
            goal_id TEXT NOT NULL,
            week_start TEXT NOT NULL,
            base_minutes INTEGER NOT NULL,
            carry_in_minutes INTEGER NOT NULL DEFAULT 0,
            target_minutes INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'normal',
            reason TEXT NOT NULL DEFAULT '',
            decided_by TEXT NOT NULL DEFAULT 'system',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS review_items (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            content_md TEXT NOT NULL DEFAULT '',
            hint TEXT NOT NULL DEFAULT '',
            source_task_id TEXT,
            goal_id TEXT,
            section_id TEXT,
            base_minutes INTEGER NOT NULL DEFAULT 30,
            fixed_minutes INTEGER,
            stage INTEGER NOT NULL DEFAULT 0,
            ease REAL NOT NULL DEFAULT 2.0,
            interval_days INTEGER NOT NULL DEFAULT 1,
            next_due_date TEXT,
            last_reviewed_date TEXT,
            lapses INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'active',
            created_date TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS memories (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL DEFAULT 'fact',
            content TEXT NOT NULL,
            importance INTEGER NOT NULL DEFAULT 3,
            pinned INTEGER NOT NULL DEFAULT 0,
            source TEXT NOT NULL DEFAULT 'chat',
            use_count INTEGER NOT NULL DEFAULT 0,
            last_used_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS stickers (
            id TEXT PRIMARY KEY,
            sticker_key TEXT NOT NULL,
            emoji TEXT NOT NULL,
            name TEXT NOT NULL,
            rarity TEXT NOT NULL,
            reason TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS day_briefs (
            id TEXT PRIMARY KEY,
            plan_date TEXT NOT NULL UNIQUE,
            content_md TEXT NOT NULL,
            mood TEXT NOT NULL DEFAULT 'happy',
            source TEXT NOT NULL DEFAULT 'local',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS agent_threads (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS agent_messages (
            id TEXT PRIMARY KEY,
            thread_id TEXT NOT NULL,
            run_id TEXT,
            role TEXT NOT NULL,
            content TEXT NOT NULL DEFAULT '',
            reasoning TEXT,
            tool_calls_json TEXT NOT NULL DEFAULT '[]',
            tool_call_id TEXT,
            tool_name TEXT,
            seq INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS agent_confirmations (
            run_id TEXT PRIMARY KEY,
            plan_date TEXT NOT NULL,
            fingerprint TEXT NOT NULL,
            payload TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS agent_runs (
            id TEXT PRIMARY KEY,
            thread_id TEXT,
            purpose TEXT NOT NULL,
            model TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'running',
            final_message TEXT NOT NULL DEFAULT '',
            actions_json TEXT NOT NULL DEFAULT '[]',
            undo_blob BLOB,
            tokens_in INTEGER NOT NULL DEFAULT 0,
            tokens_out INTEGER NOT NULL DEFAULT 0,
            error TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date, status, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_tasks_auto_key ON tasks(auto_key, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_tasks_goal ON tasks(goal_id, status, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_time_logs_date ON time_logs(log_date, goal_id, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_time_logs_task ON time_logs(task_id, deleted_at);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_routine_weeks_key ON routine_weeks(goal_id, week_start);
        CREATE INDEX IF NOT EXISTS idx_review_due ON review_items(status, next_due_date, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_agent_messages_thread ON agent_messages(thread_id, seq);
        "#,
    )
    .map_err(|e| format!("迁移 v3 数据表失败: {e}"))?;
    // v4: prompt-cache accounting for agent runs
    add_column_if_missing(conn, "agent_runs", "tokens_cached", "INTEGER NOT NULL DEFAULT 0")?;

    // Backfill completion dates / time logs for tasks completed under v2 so that
    // weekly budgets and history have real numbers from day one.
    let ver: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if ver < SCHEMA_VERSION {
        conn.execute(
            "UPDATE tasks SET done_date = plan_date WHERE status = 'done' AND done_date IS NULL",
            [],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO time_logs(id, log_date, goal_id, section_id, task_id, minutes, note, source, created_at, updated_at)
             SELECT lower(hex(randomblob(16))), t.plan_date, t.goal_id, t.section_id, t.id, t.est_minutes, NULL, 'complete', t.updated_at, t.updated_at
             FROM tasks t
             WHERE t.status = 'done' AND t.deleted_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM time_logs l WHERE l.task_id = t.id AND l.deleted_at IS NULL)",
            [],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE tasks SET actual_minutes = est_minutes WHERE status = 'done' AND actual_minutes IS NULL",
            [],
        )
        .map_err(|e| e.to_string())?;
        conn.execute_batch(&format!("PRAGMA user_version = {SCHEMA_VERSION};"))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn seed_defaults_if_empty(conn: &Connection) -> CmdResult<()> {
    if get_kv::<AppSettings>(conn, KV_APP_SETTINGS)?.is_none() {
        set_kv(conn, KV_APP_SETTINGS, &AppSettings::default(), "synced")?;
    }
    if get_kv::<AiConfig>(conn, KV_AI_CONFIG)?.is_none() {
        set_kv(conn, KV_AI_CONFIG, &AiConfig::default(), "local_only")?;
    }
    if get_kv::<String>(conn, KV_USER_CONTEXT_PROFILE)?.is_none() {
        set_kv(conn, KV_USER_CONTEXT_PROFILE, &String::new(), "synced")?;
    }
    if get_kv::<OverlayState>(conn, KV_OVERLAY_STATE)?.is_none() {
        set_kv(conn, KV_OVERLAY_STATE, &OverlayState::default(), "local_only")?;
    }
    if get_kv::<NormalWindowState>(conn, KV_NORMAL_WINDOW_STATE)?.is_none() {
        set_kv(
            conn,
            KV_NORMAL_WINDOW_STATE,
            &NormalWindowState::default(),
            "local_only",
        )?;
    }
    if get_kv::<Vec<ShortcutBinding>>(conn, KV_SHORTCUTS)?.is_none() {
        set_kv(conn, KV_SHORTCUTS, &default_shortcuts(), "local_only")?;
    }

    let section_count: i64 = conn
        .query_row("SELECT COUNT(1) FROM sections", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if section_count == 0 {
        let ts = now_utc();
        let defaults = [
            ("科研", "#F0607F", "项", 45, 25.0, 0),
            ("英语", "#3E9E6A", "次", 30, 20.0, 1),
            ("日语", "#7A66E8", "课", 25, 15.0, 2),
            ("开发与刷题", "#1F93CC", "题", 30, 15.0, 3),
            ("生活与运动", "#E0A100", "次", 15, 10.0, 4),
        ];
        for (name, color, unit, est, pts, order) in defaults {
            conn.execute(
                "INSERT INTO sections(id, name, color, unit, default_est_minutes, default_points, is_archived, sort_order, created_at, updated_at)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, ?9)",
                params![Uuid::new_v4().to_string(), name, color, unit, est, pts, order, ts, ts],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    Ok(())
}

pub fn default_shortcuts() -> Vec<ShortcutBinding> {
    vec![
        ShortcutBinding {
            action_id: "toggle_overlay".to_string(),
            scope: "global".to_string(),
            accelerator: "Ctrl+Option+O".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "quick_capture".to_string(),
            scope: "global".to_string(),
            accelerator: "Ctrl+Option+N".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "focus_app".to_string(),
            scope: "global".to_string(),
            accelerator: "Ctrl+Option+D".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "toggle_md_mode".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+E".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "open_today".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+1".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "open_plan".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+2".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "open_habits".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+3".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "open_notes".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+4".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "open_insights".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+5".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "open_agent".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+6".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "open_review".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+7".to_string(),
            enabled: true,
        },
    ]
}

pub fn get_kv<T: DeserializeOwned>(conn: &Connection, key: &str) -> CmdResult<Option<T>> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM kv_settings WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    raw.map(|s| serde_json::from_str::<T>(&s).map_err(|e| e.to_string()))
        .transpose()
}

pub fn set_kv<T: Serialize>(
    conn: &Connection,
    key: &str,
    value: &T,
    scope: &str,
) -> CmdResult<()> {
    let raw = serde_json::to_string(value).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO kv_settings(key, value_json, scope, updated_at)
         VALUES(?1, ?2, ?3, ?4)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           scope = excluded.scope,
           updated_at = excluded.updated_at",
        params![key, raw, scope, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn get_app_settings(conn: &Connection) -> CmdResult<AppSettings> {
    let mut settings = get_kv::<AppSettings>(conn, KV_APP_SETTINGS)?.unwrap_or_default();
    companion::match_name(conn, &mut settings)?;
    Ok(settings)
}

pub fn get_ai_config(conn: &Connection) -> CmdResult<AiConfig> {
    Ok(get_kv::<AiConfig>(conn, KV_AI_CONFIG)?.unwrap_or_default())
}

pub fn get_user_context_profile(conn: &Connection) -> CmdResult<String> {
    Ok(get_kv::<String>(conn, KV_USER_CONTEXT_PROFILE)?.unwrap_or_default())
}

pub fn get_agent_state(conn: &Connection) -> CmdResult<AgentState> {
    let mut state = get_kv::<AgentState>(conn, KV_AGENT_STATE)?.unwrap_or_default();
    if state.persona.trim().is_empty() {
        state.persona = crate::models::DEFAULT_AGENT_PERSONA.to_string();
    }
    Ok(state)
}

pub fn save_agent_state(conn: &Connection, mut state: AgentState) -> CmdResult<AgentState> {
    if state.persona.trim().is_empty() {
        state.persona = crate::models::DEFAULT_AGENT_PERSONA.to_string();
    } else {
        state.persona = state.persona.trim().chars().take(600).collect();
    }
    state.working_notes = state.working_notes.trim().chars().take(1200).collect();
    state.updated_at = now_utc();
    set_kv(conn, KV_AGENT_STATE, &state, "synced")?;
    Ok(state)
}
