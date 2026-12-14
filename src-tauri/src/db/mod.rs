use chrono::{NaiveDate, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{de::DeserializeOwned, Serialize};
use uuid::Uuid;

use crate::models::{
    AiConfig, AppSettings, CmdResult, NormalWindowState, OverlayState, ShortcutBinding,
};

pub const KV_APP_SETTINGS: &str = "app_settings";
pub const KV_AI_CONFIG: &str = "ai_config";
pub const KV_USER_CONTEXT_PROFILE: &str = "user_context_profile";
pub const KV_OVERLAY_STATE: &str = "overlay_state";
pub const KV_NORMAL_WINDOW_STATE: &str = "normal_window_state";
pub const KV_SHORTCUTS: &str = "shortcuts";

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
    let tz_str = timezone.trim();
    if tz_str.is_empty() || tz_str.eq_ignore_ascii_case("system") {
        return chrono::Local::now().date_naive();
    }
    match tz_str.parse::<chrono_tz::Tz>() {
        Ok(tz) => Utc::now().with_timezone(&tz).date_naive(),
        Err(_) => chrono::Local::now().date_naive(),
    }
}

pub fn today_date_by_settings(conn: &Connection) -> CmdResult<NaiveDate> {
    let settings = get_app_settings(conn)?;
    Ok(today_date_for_tz(&settings.timezone))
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

    seed_defaults_if_empty(conn)?;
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
            ("科研", "#C46849", "项", 45, 25.0, 0),
            ("英语", "#4E7A5B", "次", 30, 20.0, 1),
            ("日语", "#5B7B8C", "课", 25, 15.0, 2),
            ("开发与刷题", "#8B6F4E", "题", 30, 15.0, 3),
            ("生活与运动", "#C78A28", "次", 15, 10.0, 4),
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
    Ok(get_kv::<AppSettings>(conn, KV_APP_SETTINGS)?.unwrap_or_default())
}

pub fn get_ai_config(conn: &Connection) -> CmdResult<AiConfig> {
    Ok(get_kv::<AiConfig>(conn, KV_AI_CONFIG)?.unwrap_or_default())
}

pub fn get_user_context_profile(conn: &Connection) -> CmdResult<String> {
    Ok(get_kv::<String>(conn, KV_USER_CONTEXT_PROFILE)?.unwrap_or_default())
}
