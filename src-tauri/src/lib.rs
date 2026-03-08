use chrono::{Duration, Local, NaiveDate, Utc};
use parking_lot::Mutex;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{collections::HashSet, fs, path::Path};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Position, Size, State};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as AutostartExt};
use uuid::Uuid;

#[cfg(target_os = "macos")]
use base64::Engine as _;
#[cfg(target_os = "macos")]
use regex::Regex;
#[cfg(target_os = "macos")]
use objc2::AllocAnyThread;
#[cfg(target_os = "macos")]
use objc2_app_kit::{
    NSAttributedStringAppKitDocumentFormats, NSAttributedStringDocumentAttributeKey, NSImage,
    NSPasteboard, NSPasteboardTypeHTML, NSPasteboardTypePNG, NSPasteboardTypeRTF,
    NSPasteboardTypeRTFD, NSPasteboardTypeString, NSPasteboardTypeTIFF,
};
#[cfg(target_os = "macos")]
use objc2::runtime::AnyObject;
#[cfg(target_os = "macos")]
use objc2_foundation::{NSData, NSDictionary, NSAttributedString, NSRange, NSString};

const SETTINGS_KEY_APP: &str = "app_settings";
const SETTINGS_KEY_OVERLAY: &str = "overlay_state";
const SETTINGS_KEY_THEME: &str = "theme_config";
const SETTINGS_KEY_LAST_RESET: &str = "last_daily_reset";
const SETTINGS_KEY_LIST_LAYOUT: &str = "list_layout_config";
const SETTINGS_KEY_NORMAL_WINDOW: &str = "normal_window_state";

#[derive(Default)]
struct AppState {
    conn: Mutex<Option<Connection>>,
}

type CmdResult<T> = Result<T, String>;

fn default_retention_days() -> i64 {
    3
}

fn default_history_retention_days() -> i64 {
    30
}

fn default_points_debt_floor() -> f64 {
    -50.0
}

fn default_timezone() -> String {
    "Asia/Shanghai".to_string()
}

fn default_missed_task_penalty_rate() -> f64 {
    0.5
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppSettings {
    #[serde(default = "default_retention_days")]
    default_retention_days: i64,
    #[serde(default = "default_history_retention_days")]
    history_retention_days: i64,
    #[serde(default = "default_points_debt_floor")]
    points_debt_floor: f64,
    #[serde(default = "default_timezone")]
    timezone: String,
    #[serde(default = "default_missed_task_penalty_rate")]
    missed_task_penalty_rate: f64,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            default_retention_days: default_retention_days(),
            history_retention_days: default_history_retention_days(),
            points_debt_floor: default_points_debt_floor(),
            timezone: default_timezone(),
            missed_task_penalty_rate: default_missed_task_penalty_rate(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppSettingsInput {
    default_retention_days: Option<i64>,
    history_retention_days: Option<i64>,
    points_debt_floor: Option<f64>,
    timezone: Option<String>,
    missed_task_penalty_rate: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OverlayState {
    enabled: bool,
    always_on_top: bool,
    locked: bool,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    opacity: f64,
}

impl Default for OverlayState {
    fn default() -> Self {
        Self {
            enabled: false,
            always_on_top: true,
            locked: false,
            x: 80.0,
            y: 80.0,
            width: 460.0,
            height: 740.0,
            opacity: 0.92,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NormalWindowState {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl Default for NormalWindowState {
    fn default() -> Self {
        Self {
            x: 80.0,
            y: 80.0,
            width: 1180.0,
            height: 820.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThemeConfig {
    preset_id: Option<String>,
    primary_color: String,
    accent_color: String,
    bg_tint: String,
    opacity: f64,
    radius_scale: f64,
    font_scale: f64,
    shadow_level: i64,
}

impl Default for ThemeConfig {
    fn default() -> Self {
        Self {
            preset_id: Some("fresh".to_string()),
            primary_color: "#1f7a7a".to_string(),
            accent_color: "#f59e0b".to_string(),
            bg_tint: "#f4f7f5".to_string(),
            opacity: 0.94,
            radius_scale: 1.0,
            font_scale: 1.0,
            shadow_level: 2,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Habit {
    id: String,
    name: String,
    points_per_checkin: f64,
    daily_limit_count: Option<i64>,
    is_archived: bool,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateHabitInput {
    name: String,
    points_per_checkin: f64,
    daily_limit_count: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateHabitInput {
    id: String,
    name: String,
    points_per_checkin: f64,
    daily_limit_count: Option<i64>,
    is_archived: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HabitCheckinResult {
    awarded_points: f64,
    current_points: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TaskTemplate {
    id: String,
    title: String,
    points: f64,
    retention_mode: String,
    retention_days_override: Option<i64>,
    is_active: bool,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateTaskTemplateInput {
    title: String,
    points: f64,
    retention_mode: String,
    retention_days_override: Option<i64>,
    is_active: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateTaskTemplateInput {
    id: String,
    title: String,
    points: f64,
    retention_mode: String,
    retention_days_override: Option<i64>,
    is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DailyTask {
    id: String,
    title: String,
    points: f64,
    source_type: String,
    origin_date: String,
    task_date: String,
    retention_mode: String,
    retention_days: Option<i64>,
    expires_at_date: String,
    status: String,
    template_id: Option<String>,
    completed_at: Option<String>,
    #[serde(default)]
    completion_note: Option<String>,
    created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateTaskInput {
    title: String,
    points: f64,
    source_type: Option<String>,
    retention_mode: String,
    retention_days_override: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateTaskInput {
    id: String,
    title: String,
    points: f64,
    retention_mode: String,
    retention_days_override: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DailyResetResult {
    processed_dates: Vec<String>,
    generated_tasks: i64,
    expired_tasks: i64,
    pruned_history_tasks: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PauseDayResult {
    pause_date: String,
    already_paused: bool,
    completed_without_points: i64,
    deferred_carry_over_tasks: i64,
    removed_penalty_entries: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RewardItem {
    id: String,
    name: String,
    cost_points: f64,
    limit_type: String,
    window_days: Option<i64>,
    max_redeem_in_window: Option<i64>,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateRewardItemInput {
    name: String,
    cost_points: f64,
    limit_type: String,
    window_days: Option<i64>,
    max_redeem_in_window: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateRewardItemInput {
    id: String,
    name: String,
    cost_points: f64,
    limit_type: String,
    window_days: Option<i64>,
    max_redeem_in_window: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RedemptionLog {
    id: String,
    reward_item_id: String,
    redeemed_at: String,
    cost_points: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PointsLedgerEntry {
    id: String,
    source_type: String,
    source_id: String,
    delta: f64,
    note: Option<String>,
    created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TaskPenaltyHistoryItem {
    id: String,
    source_type: String,
    task_id: String,
    task_title: String,
    penalty_date: String,
    delta: f64,
    note: Option<String>,
    created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HabitHistoryItem {
    id: String,
    habit_id: String,
    habit_name: String,
    delta: f64,
    note: Option<String>,
    created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RedeemResult {
    current_points: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ShortcutBinding {
    action_id: String,
    scope: String,
    accelerator: String,
    enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveShortcutBindingInput {
    action_id: String,
    scope: String,
    accelerator: String,
    enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DashboardSummary {
    current_points: f64,
    pending_tasks: i64,
    carry_over_tasks: i64,
    completed_today: i64,
    habit_count: i64,
    reward_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportBundle {
    habits: Vec<Habit>,
    task_templates: Vec<TaskTemplate>,
    daily_tasks: Vec<DailyTask>,
    #[serde(default)]
    paused_task_days: Vec<String>,
    reward_items: Vec<RewardItem>,
    redemption_logs: Vec<RedemptionLog>,
    #[serde(default)]
    points_ledger: Vec<PointsLedgerEntry>,
    #[serde(default)]
    shortcut_bindings: Vec<ShortcutBinding>,
    #[serde(default)]
    list_layout_config: ListLayoutConfig,
    #[serde(default)]
    quick_notes: Vec<QuickNote>,
    #[serde(default)]
    daily_journal_entries: Vec<DailyJournalEntry>,
    app_settings: AppSettings,
    overlay_state: OverlayState,
    theme_config: ThemeConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportInput {
    json_payload: String,
    mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ListLayoutConfig {
    #[serde(default)]
    habit_order: Vec<String>,
    #[serde(default)]
    task_order: Vec<String>,
    #[serde(default)]
    reward_order: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct QuickNote {
    id: String,
    title: String,
    content_html: String,
    content_text: String,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateQuickNoteInput {
    title: String,
    content_html: String,
    content_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateQuickNoteInput {
    id: String,
    title: String,
    content_html: String,
    content_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DailyJournalEntry {
    id: String,
    entry_date: String,
    content_html: String,
    content_text: String,
    auto_generated: bool,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveDailyJournalEntryInput {
    entry_date: String,
    content_html: String,
    content_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoreEditorImageInput {
    bytes: Vec<u8>,
    mime_type: Option<String>,
    file_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DailyJournalReviewItem {
    schedule_key: String,
    label: String,
    target_date: String,
    entry: Option<DailyJournalEntry>,
}

fn now_ts() -> String {
    Local::now().to_rfc3339()
}

fn parse_date(input: &str) -> CmdResult<NaiveDate> {
    NaiveDate::parse_from_str(input, "%Y-%m-%d").map_err(|_| format!("invalid date: {input}"))
}

fn parse_retention_mode(input: &str) -> CmdResult<&str> {
    match input {
        "expire_today" | "retain_k_days" => Ok(input),
        _ => Err("retentionMode must be expire_today or retain_k_days".to_string()),
    }
}

fn parse_limit_type(input: &str) -> CmdResult<&str> {
    match input {
        "unlimited" | "window" => Ok(input),
        _ => Err("limitType must be unlimited or window".to_string()),
    }
}

fn round_points(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

fn bool_to_int(value: bool) -> i64 {
    if value {
        1
    } else {
        0
    }
}

fn normalize_optional_note(note: Option<String>) -> Option<String> {
    note.and_then(|value| {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

fn normalize_image_extension(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_start_matches('.');
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    let normalized = match lower.as_str() {
        "png" => "png",
        "jpg" | "jpeg" | "jfif" => "jpg",
        "webp" => "webp",
        "gif" => "gif",
        "bmp" => "bmp",
        "svg" => "svg",
        "avif" => "avif",
        "heic" => "heic",
        "heif" => "heif",
        "tif" | "tiff" => "tiff",
        _ => return None,
    };
    Some(normalized.to_string())
}

fn image_extension_from_input(
    mime_type: Option<&str>,
    file_name: Option<&str>,
) -> String {
    if let Some(name) = file_name {
        if let Some(ext) = Path::new(name).extension().and_then(|value| value.to_str()) {
            if let Some(normalized) = normalize_image_extension(ext) {
                return normalized;
            }
        }
    }

    if let Some(mime) = mime_type {
        if let Some((_, subtype)) = mime.to_ascii_lowercase().split_once('/') {
            if let Some(normalized) = normalize_image_extension(subtype) {
                return normalized;
            }
        }
    }

    "png".to_string()
}

fn ensure_table_column(
    conn: &Connection,
    table_name: &str,
    column_name: &str,
    column_definition: &str,
) -> CmdResult<()> {
    let pragma = format!("PRAGMA table_info({table_name})");
    let mut stmt = conn.prepare(&pragma).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    if rows.iter().any(|name| name == column_name) {
        return Ok(());
    }
    let sql = format!(
        "ALTER TABLE {table_name} ADD COLUMN {column_name} {column_definition}"
    );
    conn.execute(&sql, []).map_err(|e| e.to_string())?;
    Ok(())
}

fn io_error(message: impl Into<String>) -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::Other, message.into())
}

fn with_conn<T>(
    state: &State<'_, AppState>,
    f: impl FnOnce(&mut Connection) -> CmdResult<T>,
) -> CmdResult<T> {
    let mut guard = state.conn.lock();
    let conn = guard
        .as_mut()
        .ok_or_else(|| "database is not initialized".to_string())?;
    f(conn)
}

fn get_json_setting<T: DeserializeOwned>(conn: &Connection, key: &str) -> CmdResult<Option<T>> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    raw.map(|payload| serde_json::from_str::<T>(&payload).map_err(|e| e.to_string()))
        .transpose()
}

fn set_json_setting<T: Serialize>(conn: &Connection, key: &str, value: &T) -> CmdResult<()> {
    let raw = serde_json::to_string(value).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO settings(key, value) VALUES(?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, raw],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn dedupe_nonempty_ids(values: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut output = Vec::new();
    for raw in values {
        let id = raw.trim().to_string();
        if id.is_empty() {
            continue;
        }
        if seen.insert(id.clone()) {
            output.push(id);
        }
    }
    output
}

fn normalize_list_layout(input: ListLayoutConfig) -> ListLayoutConfig {
    ListLayoutConfig {
        habit_order: dedupe_nonempty_ids(input.habit_order),
        task_order: dedupe_nonempty_ids(input.task_order),
        reward_order: dedupe_nonempty_ids(input.reward_order),
    }
}

fn get_list_layout_config_internal(conn: &Connection) -> CmdResult<ListLayoutConfig> {
    Ok(normalize_list_layout(
        get_json_setting::<ListLayoutConfig>(conn, SETTINGS_KEY_LIST_LAYOUT)?.unwrap_or_default(),
    ))
}

fn set_list_layout_config_internal(conn: &Connection, input: &ListLayoutConfig) -> CmdResult<()> {
    let normalized = normalize_list_layout(input.clone());
    set_json_setting(conn, SETTINGS_KEY_LIST_LAYOUT, &normalized)
}

fn normalize_timezone(timezone: &str) -> String {
    let trimmed = timezone.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("system") {
        return "Asia/Shanghai".to_string();
    }
    trimmed.to_string()
}

fn current_date_for_timezone(timezone: &str) -> NaiveDate {
    if timezone.eq_ignore_ascii_case("system") {
        return Local::now().date_naive();
    }
    match timezone.parse::<chrono_tz::Tz>() {
        Ok(tz) => Utc::now().with_timezone(&tz).date_naive(),
        Err(_) => Local::now().date_naive(),
    }
}

fn get_app_settings(conn: &Connection) -> CmdResult<AppSettings> {
    let mut settings = get_json_setting::<AppSettings>(conn, SETTINGS_KEY_APP)?.unwrap_or_default();
    settings.timezone = normalize_timezone(&settings.timezone);
    settings.missed_task_penalty_rate = settings.missed_task_penalty_rate.clamp(0.0, 1.0);
    Ok(settings)
}

fn set_app_settings(conn: &Connection, settings: &AppSettings) -> CmdResult<()> {
    let raw = serde_json::json!({
        "defaultRetentionDays": settings.default_retention_days,
        "historyRetentionDays": settings.history_retention_days,
        "pointsDebtFloor": settings.points_debt_floor,
        "timezone": settings.timezone,
        "missedTaskPenaltyRate": settings.missed_task_penalty_rate
    })
    .to_string();
    conn.execute(
        "INSERT INTO settings(key, value) VALUES(?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![SETTINGS_KEY_APP, raw],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn get_overlay_state_internal(conn: &Connection) -> CmdResult<OverlayState> {
    Ok(get_json_setting::<OverlayState>(conn, SETTINGS_KEY_OVERLAY)?.unwrap_or_default())
}

fn set_overlay_state_internal(conn: &Connection, input: &OverlayState) -> CmdResult<()> {
    set_json_setting(conn, SETTINGS_KEY_OVERLAY, input)
}

fn get_normal_window_state_internal(conn: &Connection) -> CmdResult<NormalWindowState> {
    Ok(get_json_setting::<NormalWindowState>(conn, SETTINGS_KEY_NORMAL_WINDOW)?.unwrap_or_default())
}

fn set_normal_window_state_internal(
    conn: &Connection,
    input: &NormalWindowState,
) -> CmdResult<()> {
    set_json_setting(conn, SETTINGS_KEY_NORMAL_WINDOW, input)
}

fn get_theme_config_internal(conn: &Connection) -> CmdResult<ThemeConfig> {
    Ok(get_json_setting::<ThemeConfig>(conn, SETTINGS_KEY_THEME)?.unwrap_or_default())
}

fn set_theme_config_internal(conn: &Connection, input: &ThemeConfig) -> CmdResult<()> {
    set_json_setting(conn, SETTINGS_KEY_THEME, input)
}

fn get_last_reset(conn: &Connection) -> CmdResult<Option<NaiveDate>> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![SETTINGS_KEY_LAST_RESET],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    match raw {
        Some(value) => {
            let parsed = serde_json::from_str::<String>(&value).map_err(|e| e.to_string())?;
            Ok(Some(parse_date(&parsed)?))
        }
        None => Ok(None),
    }
}

fn set_last_reset(conn: &Connection, date: NaiveDate) -> CmdResult<()> {
    set_json_setting(
        conn,
        SETTINGS_KEY_LAST_RESET,
        &date.format("%Y-%m-%d").to_string(),
    )
}

fn resolve_retention_days(
    conn: &Connection,
    retention_mode: &str,
    retention_days_override: Option<i64>,
) -> CmdResult<Option<i64>> {
    parse_retention_mode(retention_mode)?;
    if retention_mode == "expire_today" {
        return Ok(None);
    }

    let app_settings = get_app_settings(conn)?;
    let k = retention_days_override.unwrap_or(app_settings.default_retention_days);
    if k < 0 {
        return Err("retentionDays must be >= 0".to_string());
    }
    Ok(Some(k))
}

fn today_str_by_settings(conn: &Connection) -> CmdResult<String> {
    let settings = get_app_settings(conn)?;
    Ok(current_date_for_timezone(&settings.timezone)
        .format("%Y-%m-%d")
        .to_string())
}

fn today_date_by_settings(conn: &Connection) -> CmdResult<NaiveDate> {
    let settings = get_app_settings(conn)?;
    Ok(current_date_for_timezone(&settings.timezone))
}

fn calculate_expiry(task_date: NaiveDate, retention_days: Option<i64>) -> NaiveDate {
    match retention_days {
        Some(days) => task_date + Duration::days(days),
        None => task_date,
    }
}

fn add_points_ledger(
    conn: &Connection,
    delta: f64,
    source_type: &str,
    source_id: &str,
    note: Option<&str>,
) -> CmdResult<()> {
    let normalized = round_points(delta);
    conn.execute(
        "INSERT INTO points_ledger(id, source_type, source_id, delta, note, created_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            Uuid::new_v4().to_string(),
            source_type,
            source_id,
            normalized,
            note,
            now_ts()
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn current_points(conn: &Connection) -> CmdResult<f64> {
    let total: f64 = conn
        .query_row(
        "SELECT COALESCE(SUM(delta), 0) FROM points_ledger",
        [],
        |row| row.get(0),
    )
    .map_err(|e| e.to_string())?;
    Ok(round_points(total))
}

fn to_daily_task(row: &rusqlite::Row<'_>) -> rusqlite::Result<DailyTask> {
    Ok(DailyTask {
        id: row.get(0)?,
        title: row.get(1)?,
        points: row.get(2)?,
        source_type: row.get(3)?,
        origin_date: row.get(4)?,
        task_date: row.get(5)?,
        retention_mode: row.get(6)?,
        retention_days: row.get(7)?,
        expires_at_date: row.get(8)?,
        status: row.get(9)?,
        template_id: row.get(10)?,
        completed_at: row.get(11)?,
        completion_note: row.get(12)?,
        created_at: row.get(13)?,
    })
}

fn prune_history(conn: &Connection, date: NaiveDate) -> CmdResult<i64> {
    let settings = get_app_settings(conn)?;
    let keep_days = settings.history_retention_days.max(1);
    let cutoff = date - Duration::days(keep_days);
    let cutoff_str = cutoff.format("%Y-%m-%d").to_string();

    let rows = conn
        .execute(
            "DELETE FROM daily_tasks
             WHERE status IN ('done', 'expired')
               AND substr(COALESCE(completed_at, created_at), 1, 10) < ?1",
            params![cutoff_str],
        )
        .map_err(|e| e.to_string())?;

    Ok(rows as i64)
}

fn cleanup_expired_for_date(conn: &Connection, date: NaiveDate) -> CmdResult<i64> {
    let date_str = date.format("%Y-%m-%d").to_string();
    let updated = conn
        .execute(
            "UPDATE daily_tasks
             SET status = 'expired'
             WHERE status = 'pending' AND expires_at_date < ?1",
            params![date_str],
        )
        .map_err(|e| e.to_string())?;
    Ok(updated as i64)
}

fn is_task_day_paused(conn: &Connection, date: NaiveDate) -> CmdResult<bool> {
    let date_str = date.format("%Y-%m-%d").to_string();
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(1) FROM paused_task_days WHERE pause_date = ?1",
            params![date_str],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(count > 0)
}

fn pause_task_day_internal(conn: &Connection, date: NaiveDate) -> CmdResult<PauseDayResult> {
    let date_str = date.format("%Y-%m-%d").to_string();
    if is_task_day_paused(conn, date)? {
        return Ok(PauseDayResult {
            pause_date: date_str,
            already_paused: true,
            completed_without_points: 0,
            deferred_carry_over_tasks: 0,
            removed_penalty_entries: 0,
        });
    }

    conn.execute(
        "INSERT INTO paused_task_days(pause_date, created_at) VALUES(?1, ?2)",
        params![date_str, now_ts()],
    )
    .map_err(|e| e.to_string())?;

    add_points_ledger(
        conn,
        0.0,
        "task_pause_effect",
        &format!("__pause_day__@{date_str}"),
        Some(&format!("{} 启用任务暂停日：当日任务流冻结，且不触发漏做扣分。", date_str)),
    )?;

    let mut complete_stmt = conn
        .prepare(
            "SELECT id, title
             FROM daily_tasks
             WHERE status = 'pending' AND task_date = ?1",
        )
        .map_err(|e| e.to_string())?;
    let to_complete = complete_stmt
        .query_map(params![date_str.clone()], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let completion_note = format!("{date_str} 任务暂停日自动完成（不加分）");
    for (task_id, task_title) in &to_complete {
        conn.execute(
            "UPDATE daily_tasks
             SET status = 'done',
                 completed_at = ?2,
                 completion_note = ?3
             WHERE id = ?1",
            params![task_id, now_ts(), completion_note.as_str()],
        )
        .map_err(|e| e.to_string())?;
        add_points_ledger(
            conn,
            0.0,
            "task_pause_effect",
            &format!("{task_id}@{date_str}"),
            Some(&format!(
                "{} 暂停任务流：任务“{}”自动标记为完成，但不增加积分。",
                date_str, task_title
            )),
        )?;
    }
    let completed_without_points = to_complete.len() as i64;

    let mut defer_stmt = conn
        .prepare(
            "SELECT id, title, expires_at_date
             FROM daily_tasks
             WHERE status = 'pending'
               AND task_date < ?1
               AND expires_at_date >= ?1",
        )
        .map_err(|e| e.to_string())?;
    let to_defer = defer_stmt
        .query_map(params![date_str.clone()], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    for (task_id, task_title, old_expires_at) in &to_defer {
        let old_date = parse_date(old_expires_at)?;
        let new_expires_at = (old_date + Duration::days(1)).format("%Y-%m-%d").to_string();
        conn.execute(
            "UPDATE daily_tasks
             SET expires_at_date = ?2
             WHERE id = ?1",
            params![task_id, new_expires_at],
        )
        .map_err(|e| e.to_string())?;
        add_points_ledger(
            conn,
            0.0,
            "task_pause_effect",
            &format!("{task_id}@{date_str}"),
            Some(&format!(
                "{} 暂停任务流：任务“{}”当天不计入保留时长，截止日从 {} 顺延到 {}。",
                date_str, task_title, old_expires_at, new_expires_at
            )),
        )?;
    }
    let deferred_carry_over_tasks = to_defer.len() as i64;

    let mut skipped_penalty_stmt = conn
        .prepare(
            "SELECT id, title, task_date
             FROM daily_tasks
             WHERE task_date <= ?1
               AND expires_at_date >= ?1
               AND (
                 status = 'pending'
                 OR status = 'expired'
                 OR (status = 'done' AND substr(COALESCE(completed_at, ''), 1, 10) > ?1)
               )",
        )
        .map_err(|e| e.to_string())?;
    let skipped_penalty_tasks = skipped_penalty_stmt
        .query_map(params![date_str.clone()], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    for (task_id, task_title, task_date) in skipped_penalty_tasks {
        let note = if task_date < date_str {
            format!(
                "{} 任务“{}”本应触发漏做扣分；因启用任务暂停日，本次不扣分且当天不计入保留时长。",
                date_str, task_title
            )
        } else {
            format!(
                "{} 任务“{}”本应触发漏做扣分；因启用任务暂停日，本次不扣分。",
                date_str, task_title
            )
        };
        add_points_ledger(
            conn,
            0.0,
            "task_pause_effect",
            &format!("{task_id}@{date_str}"),
            Some(&note),
        )?;
    }

    let removed_penalty_entries = conn
        .execute(
            "DELETE FROM points_ledger
             WHERE source_type = 'task_penalty'
               AND source_id LIKE ?1",
            params![format!("%@{}", date_str)],
        )
        .map_err(|e| e.to_string())? as i64;

    Ok(PauseDayResult {
        pause_date: date_str,
        already_paused: false,
        completed_without_points,
        deferred_carry_over_tasks,
        removed_penalty_entries,
    })
}

fn apply_missed_task_penalties_for_date(conn: &Connection, penalty_date: NaiveDate) -> CmdResult<i64> {
    if is_task_day_paused(conn, penalty_date)? {
        return Ok(0);
    }

    let settings = get_app_settings(conn)?;
    if settings.missed_task_penalty_rate <= 0.0 {
        return Ok(0);
    }

    let penalty_date_str = penalty_date.format("%Y-%m-%d").to_string();
    let mut stmt = conn
        .prepare(
            "SELECT id, points
             FROM daily_tasks
             WHERE task_date <= ?1
               AND expires_at_date >= ?1
               AND (
                 status = 'pending'
                 OR status = 'expired'
                 OR (status = 'done' AND substr(COALESCE(completed_at, ''), 1, 10) > ?1)
               )",
        )
        .map_err(|e| e.to_string())?;

    let tasks = stmt
        .query_map(params![penalty_date_str.clone()], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)?))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut applied = 0_i64;
    for (task_id, points) in tasks {
        let penalty = -round_points(points * settings.missed_task_penalty_rate);
        if penalty == 0.0 {
            continue;
        }

        let source_id = format!("{task_id}@{penalty_date_str}");
        let already_applied: i64 = conn
            .query_row(
                "SELECT COUNT(1)
                 FROM points_ledger
                 WHERE source_type = 'task_penalty' AND source_id = ?1",
                params![source_id],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;

        if already_applied > 0 {
            continue;
        }

        add_points_ledger(
            conn,
            penalty,
            "task_penalty",
            &source_id,
            Some(&format!("task missed on {penalty_date_str}")),
        )?;
        applied += 1;
    }

    Ok(applied)
}

fn generate_template_tasks_for_date(conn: &Connection, date: NaiveDate) -> CmdResult<i64> {
    let mut generated = 0_i64;
    let date_str = date.format("%Y-%m-%d").to_string();

    let mut stmt = conn
        .prepare(
            "SELECT id, title, points, retention_mode, retention_days_override
             FROM task_templates WHERE is_active = 1",
        )
        .map_err(|e| e.to_string())?;

    let templates = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, f64>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<i64>>(4)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    for (template_id, title, points, retention_mode, retention_days_override) in templates {
        let already_exists: i64 = conn
            .query_row(
                "SELECT COUNT(1) FROM daily_tasks
                 WHERE template_id = ?1 AND task_date = ?2",
                params![template_id, date_str],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;

        if already_exists > 0 {
            continue;
        }

        let retention_days =
            resolve_retention_days(conn, &retention_mode, retention_days_override)?;
        let expires_at = calculate_expiry(date, retention_days)
            .format("%Y-%m-%d")
            .to_string();

        conn.execute(
            "INSERT INTO daily_tasks(
                id, title, points, source_type, origin_date, task_date,
                retention_mode, retention_days, expires_at_date, status,
                template_id, completed_at, completion_note, created_at
            ) VALUES (?1, ?2, ?3, 'template', ?4, ?5, ?6, ?7, ?8, 'pending', ?9, NULL, NULL, ?10)",
            params![
                Uuid::new_v4().to_string(),
                title,
                points,
                date_str,
                date_str,
                retention_mode,
                retention_days,
                expires_at,
                template_id,
                now_ts(),
            ],
        )
        .map_err(|e| e.to_string())?;

        generated += 1;
    }

    Ok(generated)
}

fn run_daily_reset_for_date(conn: &Connection, date: NaiveDate) -> CmdResult<(i64, i64, i64)> {
    let penalty_date = date - Duration::days(1);
    let _ = apply_missed_task_penalties_for_date(conn, penalty_date)?;
    let day_paused = is_task_day_paused(conn, date)?;
    let expired = if day_paused {
        0
    } else {
        cleanup_expired_for_date(conn, date)?
    };
    let generated = if day_paused {
        0
    } else {
        generate_template_tasks_for_date(conn, date)?
    };
    ensure_daily_journal_entries_until(conn, date)?;
    let pruned = prune_history(conn, date)?;
    set_last_reset(conn, date)?;
    Ok((generated, expired, pruned))
}

fn align_pending_task_expiry_dates(conn: &Connection) -> CmdResult<()> {
    conn.execute(
        "UPDATE daily_tasks
         SET expires_at_date = date(task_date, '+' || retention_days || ' day')
         WHERE status = 'pending'
           AND retention_mode = 'retain_k_days'
           AND retention_days IS NOT NULL",
        [],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn run_daily_reset_internal(
    conn: &Connection,
    for_date: Option<String>,
) -> CmdResult<DailyResetResult> {
    let target_date = match for_date.as_ref() {
        Some(date) => parse_date(date)?,
        None => today_date_by_settings(conn)?,
    };

    let mut processed = Vec::new();
    let mut generated_sum = 0_i64;
    let mut expired_sum = 0_i64;
    let mut pruned_sum = 0_i64;

    if for_date.is_some() {
        let (generated, expired, pruned) = run_daily_reset_for_date(conn, target_date)?;
        processed.push(target_date.format("%Y-%m-%d").to_string());
        generated_sum += generated;
        expired_sum += expired;
        pruned_sum += pruned;
    } else {
        let last_reset = get_last_reset(conn)?;

        let start_date = match last_reset {
            Some(last) if last < target_date => last + Duration::days(1),
            Some(last) if last == target_date => target_date,
            Some(_) => target_date,
            None => target_date,
        };

        let mut cursor = start_date;
        while cursor <= target_date {
            let (generated, expired, pruned) = run_daily_reset_for_date(conn, cursor)?;
            processed.push(cursor.format("%Y-%m-%d").to_string());
            generated_sum += generated;
            expired_sum += expired;
            pruned_sum += pruned;
            cursor += Duration::days(1);
        }
    }

    Ok(DailyResetResult {
        processed_dates: processed,
        generated_tasks: generated_sum,
        expired_tasks: expired_sum,
        pruned_history_tasks: pruned_sum,
    })
}

fn init_schema(conn: &Connection) -> CmdResult<()> {
    conn.execute_batch(
        r#"
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS habits (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            points_per_checkin REAL NOT NULL,
            daily_limit_count INTEGER,
            is_archived INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS habit_checkin_logs (
            id TEXT PRIMARY KEY,
            habit_id TEXT NOT NULL,
            occurred_at TEXT NOT NULL,
            points_awarded REAL NOT NULL,
            note TEXT,
            FOREIGN KEY(habit_id) REFERENCES habits(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS task_templates (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            points REAL NOT NULL,
            retention_mode TEXT NOT NULL,
            retention_days_override INTEGER,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS daily_tasks (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            points REAL NOT NULL,
            source_type TEXT NOT NULL,
            origin_date TEXT NOT NULL,
            task_date TEXT NOT NULL,
            retention_mode TEXT NOT NULL,
            retention_days INTEGER,
            expires_at_date TEXT NOT NULL,
            status TEXT NOT NULL,
            template_id TEXT,
            completed_at TEXT,
            completion_note TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY(template_id) REFERENCES task_templates(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS paused_task_days (
            pause_date TEXT PRIMARY KEY,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS reward_items (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            cost_points REAL NOT NULL,
            limit_type TEXT NOT NULL,
            window_days INTEGER,
            max_redeem_in_window INTEGER,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS redemption_logs (
            id TEXT PRIMARY KEY,
            reward_item_id TEXT NOT NULL,
            redeemed_at TEXT NOT NULL,
            cost_points REAL NOT NULL,
            FOREIGN KEY(reward_item_id) REFERENCES reward_items(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS points_ledger (
            id TEXT PRIMARY KEY,
            source_type TEXT NOT NULL,
            source_id TEXT NOT NULL,
            delta REAL NOT NULL,
            note TEXT,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS shortcut_bindings (
            action_id TEXT NOT NULL,
            scope TEXT NOT NULL,
            accelerator TEXT NOT NULL,
            enabled INTEGER NOT NULL,
            PRIMARY KEY(action_id, scope)
        );

        CREATE TABLE IF NOT EXISTS quick_notes (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            content_html TEXT NOT NULL DEFAULT '',
            content_text TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS daily_journal_entries (
            id TEXT PRIMARY KEY,
            entry_date TEXT NOT NULL UNIQUE,
            content_html TEXT NOT NULL DEFAULT '',
            content_text TEXT NOT NULL DEFAULT '',
            auto_generated INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_daily_tasks_status_expires ON daily_tasks(status, expires_at_date);
        CREATE INDEX IF NOT EXISTS idx_daily_tasks_date ON daily_tasks(task_date, origin_date);
        CREATE INDEX IF NOT EXISTS idx_paused_task_days_created ON paused_task_days(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_redemption_logs_item_time ON redemption_logs(reward_item_id, redeemed_at);
        CREATE INDEX IF NOT EXISTS idx_points_ledger_created ON points_ledger(created_at);
        CREATE INDEX IF NOT EXISTS idx_quick_notes_updated ON quick_notes(updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_daily_journal_entry_date ON daily_journal_entries(entry_date DESC);
        "#,
    )
    .map_err(|e| e.to_string())?;

    let settings = get_app_settings(conn)?;
    set_app_settings(conn, &settings)?;
    set_overlay_state_internal(conn, &get_overlay_state_internal(conn)?)?;
    set_theme_config_internal(conn, &get_theme_config_internal(conn)?)?;
    set_list_layout_config_internal(conn, &get_list_layout_config_internal(conn)?)?;
    ensure_table_column(conn, "habit_checkin_logs", "note", "TEXT")?;
    ensure_table_column(conn, "daily_tasks", "completion_note", "TEXT")?;
    align_pending_task_expiry_dates(conn)?;
    ensure_daily_journal_entries_until(conn, today_date_by_settings(conn)?)?;

    ensure_default_shortcuts(conn)?;

    Ok(())
}

fn default_shortcuts() -> Vec<ShortcutBinding> {
    vec![
        ShortcutBinding {
            action_id: "show_points".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+0".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "open_habits".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+1".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "open_tasks".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+2".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "open_rewards".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+3".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "new_task".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+N".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "new_habit".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+Shift+H".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "complete_task".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+Enter".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "redeem_reward".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+Shift+R".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "toggle_overlay".to_string(),
            scope: "in_app".to_string(),
            accelerator: "Cmd+Shift+O".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "focus_app".to_string(),
            scope: "global".to_string(),
            accelerator: "Ctrl+Option+D".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "show_points".to_string(),
            scope: "global".to_string(),
            accelerator: "Ctrl+Option+0".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "quick_new_task".to_string(),
            scope: "global".to_string(),
            accelerator: "Ctrl+Option+T".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "quick_checkin".to_string(),
            scope: "global".to_string(),
            accelerator: "Ctrl+Option+H".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "quick_redeem".to_string(),
            scope: "global".to_string(),
            accelerator: "Ctrl+Option+R".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "quick_panel".to_string(),
            scope: "global".to_string(),
            accelerator: "Ctrl+Option+P".to_string(),
            enabled: true,
        },
        ShortcutBinding {
            action_id: "toggle_overlay".to_string(),
            scope: "global".to_string(),
            accelerator: "Ctrl+Option+O".to_string(),
            enabled: true,
        },
    ]
}

fn ensure_default_shortcuts(conn: &Connection) -> CmdResult<()> {
    for item in default_shortcuts() {
        conn.execute(
            "INSERT OR IGNORE INTO shortcut_bindings(action_id, scope, accelerator, enabled)
             VALUES(?1, ?2, ?3, ?4)",
            params![
                item.action_id,
                item.scope,
                item.accelerator,
                bool_to_int(item.enabled)
            ],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn apply_overlay_state(app: &AppHandle, overlay_state: &OverlayState) -> CmdResult<()> {
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_always_on_top(overlay_state.enabled && overlay_state.always_on_top)
            .map_err(|e| e.to_string())?;
        window
            .set_resizable(!overlay_state.locked)
            .map_err(|e| e.to_string())?;

        if overlay_state.enabled {
            window
                .set_size(Size::Logical(LogicalSize::new(
                    overlay_state.width,
                    overlay_state.height,
                )))
                .map_err(|e| e.to_string())?;
            window
                .set_position(Position::Logical(LogicalPosition::new(
                    overlay_state.x,
                    overlay_state.y,
                )))
                .map_err(|e| e.to_string())?;
        }

        let _ = window.show();
        let _ = window.set_focus();
    }
    Ok(())
}

fn set_overlay_enabled_internal(
    app: &AppHandle,
    conn: &Connection,
    enabled: bool,
) -> CmdResult<OverlayState> {
    let mut current = get_overlay_state_internal(conn)?;

    if let Some(window) = app.get_webview_window("main") {
        if enabled {
            if let Ok(position) = window.outer_position() {
                current.x = position.x as f64;
                current.y = position.y as f64;
            }
            if let Ok(size) = window.outer_size() {
                let normal = NormalWindowState {
                    x: current.x,
                    y: current.y,
                    width: size.width as f64,
                    height: size.height as f64,
                };
                set_normal_window_state_internal(conn, &normal)?;
            }
            current.width = current.width.max(320.0);
            current.height = current.height.max(360.0);
        } else {
            let normal = get_normal_window_state_internal(conn)?;
            current.x = normal.x;
            current.y = normal.y;
            current.width = normal.width.max(900.0);
            current.height = normal.height.max(650.0);
        }
    }

    current.enabled = enabled;
    current.always_on_top = enabled;
    current.locked = enabled && current.locked;

    set_overlay_state_internal(conn, &current)?;
    apply_overlay_state(app, &current)?;

    if let Some(window) = app.get_webview_window("main") {
        if !enabled {
            window.set_always_on_top(false).map_err(|e| e.to_string())?;
            window.set_resizable(true).map_err(|e| e.to_string())?;
            window
                .set_size(Size::Logical(LogicalSize::new(current.width, current.height)))
                .map_err(|e| e.to_string())?;
            window
                .set_position(Position::Logical(LogicalPosition::new(current.x, current.y)))
                .map_err(|e| e.to_string())?;
        }
    }

    get_overlay_state_internal(conn)
}

fn to_quick_note(row: &rusqlite::Row<'_>) -> rusqlite::Result<QuickNote> {
    Ok(QuickNote {
        id: row.get(0)?,
        title: row.get(1)?,
        content_html: row.get(2)?,
        content_text: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
    })
}

fn to_daily_journal_entry(row: &rusqlite::Row<'_>) -> rusqlite::Result<DailyJournalEntry> {
    Ok(DailyJournalEntry {
        id: row.get(0)?,
        entry_date: row.get(1)?,
        content_html: row.get(2)?,
        content_text: row.get(3)?,
        auto_generated: row.get::<_, i64>(4)? != 0,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
    })
}

fn list_quick_notes_internal(
    conn: &Connection,
    query: Option<String>,
    limit: i64,
) -> CmdResult<Vec<QuickNote>> {
    let cap = limit.clamp(1, 5000);
    let query_trimmed = query.unwrap_or_default().trim().to_string();
    if query_trimmed.is_empty() {
        let mut stmt = conn
            .prepare(
                "SELECT id, title, content_html, content_text, created_at, updated_at
                 FROM quick_notes
                 ORDER BY updated_at DESC
                 LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;
        return stmt
            .query_map(params![cap], to_quick_note)
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string());
    }

    let like_query = format!("%{}%", query_trimmed.to_lowercase());
    let mut stmt = conn
        .prepare(
            "SELECT id, title, content_html, content_text, created_at, updated_at
             FROM quick_notes
             WHERE lower(title) LIKE ?1 OR lower(content_text) LIKE ?1
             ORDER BY updated_at DESC
             LIMIT ?2",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![like_query, cap], to_quick_note)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

fn get_daily_journal_entry_by_date_internal(
    conn: &Connection,
    entry_date: NaiveDate,
) -> CmdResult<Option<DailyJournalEntry>> {
    let date_str = entry_date.format("%Y-%m-%d").to_string();
    let mut stmt = conn
        .prepare(
            "SELECT id, entry_date, content_html, content_text, auto_generated, created_at, updated_at
             FROM daily_journal_entries
             WHERE entry_date = ?1",
        )
        .map_err(|e| e.to_string())?;
    stmt.query_row(params![date_str], to_daily_journal_entry)
        .optional()
        .map_err(|e| e.to_string())
}

fn ensure_daily_journal_entries_until(conn: &Connection, target_date: NaiveDate) -> CmdResult<()> {
    let latest_entry_date: Option<String> = conn
        .query_row(
            "SELECT MAX(entry_date) FROM daily_journal_entries",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .flatten();

    let start_date = match latest_entry_date {
        Some(raw) => parse_date(&raw)? + Duration::days(1),
        None => target_date,
    };

    if start_date > target_date {
        return Ok(());
    }

    let mut cursor = start_date;
    while cursor <= target_date {
        let date_str = cursor.format("%Y-%m-%d").to_string();
        let ts = now_ts();
        conn.execute(
            "INSERT OR IGNORE INTO daily_journal_entries(
                id, entry_date, content_html, content_text, auto_generated, created_at, updated_at
             ) VALUES(?1, ?2, '', '', 1, ?3, ?4)",
            params![Uuid::new_v4().to_string(), date_str, ts, ts],
        )
        .map_err(|e| e.to_string())?;
        cursor += Duration::days(1);
    }

    Ok(())
}

fn save_daily_journal_entry_by_date_internal(
    conn: &Connection,
    entry_date: NaiveDate,
    content_html: &str,
    content_text: &str,
) -> CmdResult<DailyJournalEntry> {
    ensure_daily_journal_entries_until(conn, entry_date)?;
    let date_str = entry_date.format("%Y-%m-%d").to_string();
    let ts = now_ts();
    conn.execute(
        "INSERT INTO daily_journal_entries(
            id, entry_date, content_html, content_text, auto_generated, created_at, updated_at
         ) VALUES(?1, ?2, ?3, ?4, 0, ?5, ?6)
         ON CONFLICT(entry_date) DO UPDATE SET
            content_html = excluded.content_html,
            content_text = excluded.content_text,
            auto_generated = 0,
            updated_at = excluded.updated_at",
        params![
            Uuid::new_v4().to_string(),
            date_str,
            content_html.trim(),
            content_text.trim(),
            ts,
            ts,
        ],
    )
    .map_err(|e| e.to_string())?;

    get_daily_journal_entry_by_date_internal(conn, entry_date)?
        .ok_or_else(|| "failed to load saved journal entry".to_string())
}

fn list_daily_journal_history_internal(
    conn: &Connection,
    query: Option<String>,
    date: Option<String>,
    limit: i64,
) -> CmdResult<Vec<DailyJournalEntry>> {
    let cap = limit.clamp(1, 5000);
    let query_trimmed = query.unwrap_or_default().trim().to_lowercase();
    let selected_date = date.unwrap_or_default().trim().to_string();

    if !selected_date.is_empty() {
        parse_date(&selected_date)?;
    }

    match (!query_trimmed.is_empty(), !selected_date.is_empty()) {
        (false, false) => {
            let mut stmt = conn
                .prepare(
                    "SELECT id, entry_date, content_html, content_text, auto_generated, created_at, updated_at
                     FROM daily_journal_entries
                     ORDER BY entry_date DESC
                     LIMIT ?1",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![cap], to_daily_journal_entry)
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            Ok(rows)
        }
        (true, false) => {
            let like_query = format!("%{}%", query_trimmed);
            let mut stmt = conn
                .prepare(
                    "SELECT id, entry_date, content_html, content_text, auto_generated, created_at, updated_at
                     FROM daily_journal_entries
                     WHERE lower(content_text) LIKE ?1 OR lower(content_html) LIKE ?1
                     ORDER BY entry_date DESC
                     LIMIT ?2",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![like_query, cap], to_daily_journal_entry)
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            Ok(rows)
        }
        (false, true) => {
            let mut stmt = conn
                .prepare(
                    "SELECT id, entry_date, content_html, content_text, auto_generated, created_at, updated_at
                     FROM daily_journal_entries
                     WHERE entry_date = ?1
                     ORDER BY entry_date DESC
                     LIMIT ?2",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![selected_date, cap], to_daily_journal_entry)
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            Ok(rows)
        }
        (true, true) => {
            let like_query = format!("%{}%", query_trimmed);
            let mut stmt = conn
                .prepare(
                    "SELECT id, entry_date, content_html, content_text, auto_generated, created_at, updated_at
                     FROM daily_journal_entries
                     WHERE entry_date = ?1
                       AND (lower(content_text) LIKE ?2 OR lower(content_html) LIKE ?2)
                     ORDER BY entry_date DESC
                     LIMIT ?3",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![selected_date, like_query, cap], to_daily_journal_entry)
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            Ok(rows)
        }
    }
}

fn list_daily_journal_review_internal(
    conn: &Connection,
    for_date: NaiveDate,
) -> CmdResult<Vec<DailyJournalReviewItem>> {
    let schedules = [
        ("d1", "1天前复习", 1_i64),
        ("w1", "1周前复习", 7_i64),
        ("w2", "2周前复习", 14_i64),
        ("m1", "1个月前复习", 30_i64),
    ];

    let mut output = Vec::new();
    for (key, label, days) in schedules {
        let target_date = for_date - Duration::days(days);
        let entry = get_daily_journal_entry_by_date_internal(conn, target_date)?;
        output.push(DailyJournalReviewItem {
            schedule_key: key.to_string(),
            label: label.to_string(),
            target_date: target_date.format("%Y-%m-%d").to_string(),
            entry,
        });
    }
    Ok(output)
}

fn list_habits_internal(conn: &Connection) -> CmdResult<Vec<Habit>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, points_per_checkin, daily_limit_count, is_archived, created_at, updated_at
             FROM habits ORDER BY is_archived ASC, created_at DESC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(Habit {
                id: row.get(0)?,
                name: row.get(1)?,
                points_per_checkin: row.get(2)?,
                daily_limit_count: row.get(3)?,
                is_archived: row.get::<_, i64>(4)? != 0,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

fn list_task_templates_internal(conn: &Connection) -> CmdResult<Vec<TaskTemplate>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, title, points, retention_mode, retention_days_override, is_active, created_at, updated_at
             FROM task_templates ORDER BY is_active DESC, created_at DESC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(TaskTemplate {
                id: row.get(0)?,
                title: row.get(1)?,
                points: row.get(2)?,
                retention_mode: row.get(3)?,
                retention_days_override: row.get(4)?,
                is_active: row.get::<_, i64>(5)? != 0,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

fn list_reward_items_internal(conn: &Connection) -> CmdResult<Vec<RewardItem>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, cost_points, limit_type, window_days, max_redeem_in_window, created_at, updated_at
             FROM reward_items ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(RewardItem {
                id: row.get(0)?,
                name: row.get(1)?,
                cost_points: row.get(2)?,
                limit_type: row.get(3)?,
                window_days: row.get(4)?,
                max_redeem_in_window: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

fn list_redemption_logs_internal(conn: &Connection, limit: i64) -> CmdResult<Vec<RedemptionLog>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, reward_item_id, redeemed_at, cost_points
             FROM redemption_logs
             ORDER BY redeemed_at DESC
             LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![limit], |row| {
            Ok(RedemptionLog {
                id: row.get(0)?,
                reward_item_id: row.get(1)?,
                redeemed_at: row.get(2)?,
                cost_points: row.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

fn list_shortcut_bindings_internal(conn: &Connection) -> CmdResult<Vec<ShortcutBinding>> {
    ensure_default_shortcuts(conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT action_id, scope, accelerator, enabled
             FROM shortcut_bindings
             ORDER BY scope ASC, action_id ASC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(ShortcutBinding {
                action_id: row.get(0)?,
                scope: row.get(1)?,
                accelerator: row.get(2)?,
                enabled: row.get::<_, i64>(3)? != 0,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

fn list_points_ledger_internal(conn: &Connection) -> CmdResult<Vec<PointsLedgerEntry>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, source_type, source_id, delta, note, created_at
             FROM points_ledger
             ORDER BY created_at ASC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(PointsLedgerEntry {
                id: row.get(0)?,
                source_type: row.get(1)?,
                source_id: row.get(2)?,
                delta: row.get(3)?,
                note: row.get(4)?,
                created_at: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

#[tauri::command]
fn list_habits(state: State<'_, AppState>) -> CmdResult<Vec<Habit>> {
    with_conn(&state, |conn| list_habits_internal(conn))
}

#[tauri::command]
fn list_habit_history(
    state: State<'_, AppState>,
    query: Option<String>,
    limit: Option<i64>,
) -> CmdResult<Vec<HabitHistoryItem>> {
    let cap = limit.unwrap_or(200).clamp(1, 2000);
    let query_trimmed = query.unwrap_or_default().trim().to_lowercase();
    with_conn(&state, |conn| {
        let rows: Vec<HabitHistoryItem>;
        if query_trimmed.is_empty() {
            let mut stmt = conn
                .prepare(
                    "SELECT
                        pl.id,
                        pl.source_id AS habit_id,
                        COALESCE(h.name, '(已删除习惯)') AS habit_name,
                        pl.delta,
                        pl.note,
                        pl.created_at
                     FROM points_ledger pl
                     LEFT JOIN habits h ON h.id = pl.source_id
                     WHERE pl.source_type = 'habit'
                     ORDER BY pl.created_at DESC
                     LIMIT ?1",
                )
                .map_err(|e| e.to_string())?;
            let mapped = stmt.query_map(params![cap], |row| {
                Ok(HabitHistoryItem {
                    id: row.get(0)?,
                    habit_id: row.get(1)?,
                    habit_name: row.get(2)?,
                    delta: row.get(3)?,
                    note: row.get(4)?,
                    created_at: row.get(5)?,
                })
            });
            rows = mapped
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
        } else {
            let like_query = format!("%{}%", query_trimmed);
            let mut stmt = conn
                .prepare(
                    "SELECT
                        pl.id,
                        pl.source_id AS habit_id,
                        COALESCE(h.name, '(已删除习惯)') AS habit_name,
                        pl.delta,
                        pl.note,
                        pl.created_at
                     FROM points_ledger pl
                     LEFT JOIN habits h ON h.id = pl.source_id
                     WHERE pl.source_type = 'habit'
                       AND (
                         lower(COALESCE(h.name, '')) LIKE ?1
                         OR lower(COALESCE(pl.note, '')) LIKE ?1
                         OR lower(COALESCE(pl.created_at, '')) LIKE ?1
                         OR lower(COALESCE(pl.source_id, '')) LIKE ?1
                       )
                     ORDER BY pl.created_at DESC
                     LIMIT ?2",
                )
                .map_err(|e| e.to_string())?;
            let mapped = stmt.query_map(params![like_query, cap], |row| {
                Ok(HabitHistoryItem {
                    id: row.get(0)?,
                    habit_id: row.get(1)?,
                    habit_name: row.get(2)?,
                    delta: row.get(3)?,
                    note: row.get(4)?,
                    created_at: row.get(5)?,
                })
            });
            rows = mapped
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
        }
        Ok(rows)
    })
}

#[tauri::command]
fn create_habit(state: State<'_, AppState>, input: CreateHabitInput) -> CmdResult<Habit> {
    if input.name.trim().is_empty() {
        return Err("habit name is required".to_string());
    }
    if !input.points_per_checkin.is_finite() {
        return Err("pointsPerCheckin must be a finite number".to_string());
    }
    if let Some(limit) = input.daily_limit_count {
        if limit <= 0 {
            return Err("dailyLimitCount must be > 0".to_string());
        }
    }

    with_conn(&state, |conn| {
        let id = Uuid::new_v4().to_string();
        let ts = now_ts();
        let points_per_checkin = round_points(input.points_per_checkin);

        conn.execute(
            "INSERT INTO habits(
                id, name, points_per_checkin, daily_limit_count, is_archived, created_at, updated_at
             ) VALUES(?1, ?2, ?3, ?4, 0, ?5, ?6)",
            params![
                id,
                input.name.trim(),
                points_per_checkin,
                input.daily_limit_count,
                ts,
                ts
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(Habit {
            id,
            name: input.name.trim().to_string(),
            points_per_checkin,
            daily_limit_count: input.daily_limit_count,
            is_archived: false,
            created_at: ts.clone(),
            updated_at: ts,
        })
    })
}

#[tauri::command]
fn update_habit(state: State<'_, AppState>, input: UpdateHabitInput) -> CmdResult<()> {
    if input.name.trim().is_empty() {
        return Err("habit name is required".to_string());
    }
    if !input.points_per_checkin.is_finite() {
        return Err("pointsPerCheckin must be a finite number".to_string());
    }
    if let Some(limit) = input.daily_limit_count {
        if limit <= 0 {
            return Err("dailyLimitCount must be > 0".to_string());
        }
    }

    with_conn(&state, |conn| {
        let points_per_checkin = round_points(input.points_per_checkin);
        conn.execute(
            "UPDATE habits
             SET name = ?2,
                 points_per_checkin = ?3,
                 daily_limit_count = ?4,
                 is_archived = ?5,
                 updated_at = ?6
             WHERE id = ?1",
            params![
                input.id,
                input.name.trim(),
                points_per_checkin,
                input.daily_limit_count,
                bool_to_int(input.is_archived),
                now_ts(),
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
fn delete_habit(state: State<'_, AppState>, habit_id: String) -> CmdResult<()> {
    with_conn(&state, |conn| {
        conn.execute("DELETE FROM habits WHERE id = ?1", params![habit_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
fn checkin_habit(
    state: State<'_, AppState>,
    habit_id: String,
    note: Option<String>,
) -> CmdResult<HabitCheckinResult> {
    with_conn(&state, |conn| {
        let habit = conn
            .query_row(
                "SELECT points_per_checkin, daily_limit_count, is_archived FROM habits WHERE id = ?1",
                params![habit_id],
                |row| {
                    Ok((
                        row.get::<_, f64>(0)?,
                        row.get::<_, Option<i64>>(1)?,
                        row.get::<_, i64>(2)? != 0,
                    ))
                },
            )
            .optional()
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "habit not found".to_string())?;

        if habit.2 {
            return Err("cannot check in archived habit".to_string());
        }

        if let Some(limit) = habit.1 {
            let today = today_str_by_settings(conn)?;
            let count: i64 = conn
                .query_row(
                    "SELECT COUNT(1)
                     FROM habit_checkin_logs
                     WHERE habit_id = ?1 AND substr(occurred_at, 1, 10) = ?2",
                    params![habit_id, today],
                    |row| row.get(0),
                )
                .map_err(|e| e.to_string())?;

            if count >= limit {
                return Err("daily checkin limit reached".to_string());
            }
        }

        let awarded_points = round_points(habit.0);
        let normalized_note = normalize_optional_note(note);
        let note_ref = normalized_note.as_deref();
        conn.execute(
            "INSERT INTO habit_checkin_logs(id, habit_id, occurred_at, points_awarded, note)
             VALUES(?1, ?2, ?3, ?4, ?5)",
            params![
                Uuid::new_v4().to_string(),
                habit_id,
                now_ts(),
                awarded_points,
                note_ref
            ],
        )
        .map_err(|e| e.to_string())?;

        add_points_ledger(
            conn,
            awarded_points,
            "habit",
            &habit_id,
            note_ref,
        )?;
        Ok(HabitCheckinResult {
            awarded_points,
            current_points: current_points(conn)?,
        })
    })
}

#[tauri::command]
fn list_task_templates(state: State<'_, AppState>) -> CmdResult<Vec<TaskTemplate>> {
    with_conn(&state, |conn| list_task_templates_internal(conn))
}

#[tauri::command]
fn create_task_template(
    state: State<'_, AppState>,
    input: CreateTaskTemplateInput,
) -> CmdResult<TaskTemplate> {
    if input.title.trim().is_empty() {
        return Err("template title is required".to_string());
    }
    if !input.points.is_finite() {
        return Err("template points must be a finite number".to_string());
    }
    if input.points < 0.0 {
        return Err("template points must be >= 0".to_string());
    }
    parse_retention_mode(&input.retention_mode)?;

    with_conn(&state, |conn| {
        let retention_days_override = if input.retention_mode == "retain_k_days" {
            match input.retention_days_override {
                Some(value) if value >= 0 => Some(value),
                Some(_) => return Err("retentionDaysOverride must be >= 0".to_string()),
                None => None,
            }
        } else {
            None
        };

        let id = Uuid::new_v4().to_string();
        let ts = now_ts();
        let active = input.is_active.unwrap_or(true);
        let points = round_points(input.points);

        conn.execute(
            "INSERT INTO task_templates(
                id, title, points, retention_mode, retention_days_override, is_active, created_at, updated_at
             ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id,
                input.title.trim(),
                points,
                input.retention_mode,
                retention_days_override,
                bool_to_int(active),
                ts,
                ts,
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(TaskTemplate {
            id,
            title: input.title.trim().to_string(),
            points,
            retention_mode: input.retention_mode,
            retention_days_override,
            is_active: active,
            created_at: ts.clone(),
            updated_at: ts,
        })
    })
}

#[tauri::command]
fn update_task_template(
    state: State<'_, AppState>,
    input: UpdateTaskTemplateInput,
) -> CmdResult<()> {
    if input.title.trim().is_empty() {
        return Err("template title is required".to_string());
    }
    if !input.points.is_finite() {
        return Err("template points must be a finite number".to_string());
    }
    if input.points < 0.0 {
        return Err("template points must be >= 0".to_string());
    }
    parse_retention_mode(&input.retention_mode)?;

    let retention_days_override = if input.retention_mode == "retain_k_days" {
        match input.retention_days_override {
            Some(value) if value >= 0 => Some(value),
            Some(_) => return Err("retentionDaysOverride must be >= 0".to_string()),
            None => None,
        }
    } else {
        None
    };

    with_conn(&state, |conn| {
        let points = round_points(input.points);
        conn.execute(
            "UPDATE task_templates
             SET title = ?2,
                 points = ?3,
                 retention_mode = ?4,
                 retention_days_override = ?5,
                 is_active = ?6,
                 updated_at = ?7
             WHERE id = ?1",
            params![
                input.id,
                input.title.trim(),
                points,
                input.retention_mode,
                retention_days_override,
                bool_to_int(input.is_active),
                now_ts(),
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
fn delete_task_template(state: State<'_, AppState>, template_id: String) -> CmdResult<()> {
    with_conn(&state, |conn| {
        conn.execute(
            "DELETE FROM task_templates WHERE id = ?1",
            params![template_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
fn create_task(state: State<'_, AppState>, input: CreateTaskInput) -> CmdResult<DailyTask> {
    if input.title.trim().is_empty() {
        return Err("task title is required".to_string());
    }
    if !input.points.is_finite() {
        return Err("task points must be a finite number".to_string());
    }
    if input.points < 0.0 {
        return Err("task points must be >= 0".to_string());
    }
    parse_retention_mode(&input.retention_mode)?;

    with_conn(&state, |conn| {
        let date = today_date_by_settings(conn)?;
        if is_task_day_paused(conn, date)? {
            return Err("today is paused task day; cannot add ad-hoc task".to_string());
        }
        let date_str = date.format("%Y-%m-%d").to_string();
        let retention_days =
            resolve_retention_days(conn, &input.retention_mode, input.retention_days_override)?;
        let expires_at_date = calculate_expiry(date, retention_days)
            .format("%Y-%m-%d")
            .to_string();
        let source_type = input
            .source_type
            .unwrap_or_else(|| "ad_hoc".to_string())
            .to_lowercase();

        if source_type != "ad_hoc" && source_type != "template" {
            return Err("sourceType must be ad_hoc or template".to_string());
        }

        let id = Uuid::new_v4().to_string();
        let created_at = now_ts();
        let points = round_points(input.points);

        conn.execute(
            "INSERT INTO daily_tasks(
                id, title, points, source_type, origin_date, task_date,
                retention_mode, retention_days, expires_at_date, status,
                template_id, completed_at, completion_note, created_at
             ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pending', NULL, NULL, NULL, ?10)",
            params![
                id,
                input.title.trim(),
                points,
                source_type,
                date_str,
                date_str,
                input.retention_mode,
                retention_days,
                expires_at_date,
                created_at,
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(DailyTask {
            id,
            title: input.title.trim().to_string(),
            points,
            source_type,
            origin_date: date_str.clone(),
            task_date: date_str,
            retention_mode: input.retention_mode,
            retention_days,
            expires_at_date,
            status: "pending".to_string(),
            template_id: None,
            completed_at: None,
            completion_note: None,
            created_at,
        })
    })
}

#[tauri::command]
fn list_today_tasks(state: State<'_, AppState>, date: Option<String>) -> CmdResult<Vec<DailyTask>> {
    with_conn(&state, |conn| {
        let target_date = match date.as_ref() {
            Some(value) => parse_date(value)?,
            None => today_date_by_settings(conn)?,
        };
        if is_task_day_paused(conn, target_date)? {
            return Ok(Vec::new());
        }
        let target = target_date.format("%Y-%m-%d").to_string();

        let mut stmt = conn
            .prepare(
                "SELECT
                    id, title, points, source_type, origin_date, task_date,
                    retention_mode, retention_days, expires_at_date, status,
                    template_id, completed_at, completion_note, created_at
                 FROM daily_tasks
                 WHERE status = 'pending'
                   AND task_date <= ?1
                   AND expires_at_date >= ?1
                 ORDER BY origin_date ASC, created_at ASC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![target], to_daily_task)
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        Ok(rows)
    })
}

#[tauri::command]
fn list_task_history(state: State<'_, AppState>, limit: Option<i64>) -> CmdResult<Vec<DailyTask>> {
    let cap = limit.unwrap_or(50).clamp(1, 500);
    with_conn(&state, |conn| {
        let mut stmt = conn
            .prepare(
                "SELECT
                    id, title, points, source_type, origin_date, task_date,
                    retention_mode, retention_days, expires_at_date, status,
                    template_id, completed_at, completion_note, created_at
                 FROM daily_tasks
                 WHERE status IN ('done', 'expired')
                 ORDER BY COALESCE(completed_at, created_at) DESC
                 LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![cap], to_daily_task)
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        Ok(rows)
    })
}

#[tauri::command]
fn list_task_penalty_history(
    state: State<'_, AppState>,
    query: Option<String>,
    limit: Option<i64>,
) -> CmdResult<Vec<TaskPenaltyHistoryItem>> {
    let cap = limit.unwrap_or(120).clamp(1, 1000);
    let trimmed_query = query.unwrap_or_default().trim().to_lowercase();
    with_conn(&state, |conn| {
        let parse_task_id = "CASE
                WHEN instr(pl.source_id, '@') > 0 THEN substr(pl.source_id, 1, instr(pl.source_id, '@') - 1)
                ELSE pl.source_id
            END";
        let parse_penalty_date = "CASE
                WHEN instr(pl.source_id, '@') > 0 THEN substr(pl.source_id, instr(pl.source_id, '@') + 1)
                ELSE ''
            END";

        let base_select = format!(
            "SELECT
                pl.id,
                pl.source_type,
                {task_id_expr} AS task_id,
                CASE
                    WHEN {task_id_expr} = '__pause_day__' THEN '任务暂停日'
                    ELSE COALESCE(dt.title, '(已删除任务)')
                END AS task_title,
                {penalty_date_expr} AS penalty_date,
                pl.delta,
                pl.note,
                pl.created_at
             FROM points_ledger pl
             LEFT JOIN daily_tasks dt ON dt.id = {task_id_expr}
             WHERE pl.source_type IN ('task_penalty', 'task_pause_effect')",
            task_id_expr = parse_task_id,
            penalty_date_expr = parse_penalty_date
        );

        let rows: Vec<TaskPenaltyHistoryItem>;
        if trimmed_query.is_empty() {
            let sql = format!(
                "{base}
                 ORDER BY pl.created_at DESC
                 LIMIT ?1",
                base = base_select
            );
            let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
            let mapped = stmt.query_map(params![cap], |row| {
                Ok(TaskPenaltyHistoryItem {
                    id: row.get(0)?,
                    source_type: row.get(1)?,
                    task_id: row.get(2)?,
                    task_title: row.get(3)?,
                    penalty_date: row.get(4)?,
                    delta: row.get(5)?,
                    note: row.get(6)?,
                    created_at: row.get(7)?,
                })
            });
            rows = mapped
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
        } else {
            let like_query = format!("%{}%", trimmed_query);
            let sql = format!(
                "{base}
                   AND (
                     lower(COALESCE(dt.title, '')) LIKE ?1
                     OR lower(COALESCE(pl.note, '')) LIKE ?1
                     OR lower(COALESCE(pl.source_id, '')) LIKE ?1
                     OR lower({penalty_date_expr}) LIKE ?1
                   )
                 ORDER BY pl.created_at DESC
                 LIMIT ?2",
                base = base_select,
                penalty_date_expr = parse_penalty_date
            );
            let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
            let mapped = stmt.query_map(params![like_query, cap], |row| {
                Ok(TaskPenaltyHistoryItem {
                    id: row.get(0)?,
                    source_type: row.get(1)?,
                    task_id: row.get(2)?,
                    task_title: row.get(3)?,
                    penalty_date: row.get(4)?,
                    delta: row.get(5)?,
                    note: row.get(6)?,
                    created_at: row.get(7)?,
                })
            });
            rows = mapped
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
        }

        Ok(rows)
    })
}

#[tauri::command]
fn complete_daily_task(
    state: State<'_, AppState>,
    task_id: String,
    note: Option<String>,
) -> CmdResult<f64> {
    with_conn(&state, |conn| {
        let normalized_note = normalize_optional_note(note);
        let note_ref = normalized_note.as_deref();
        let points: f64 = conn
            .query_row(
                "SELECT points FROM daily_tasks WHERE id = ?1 AND status = 'pending'",
                params![task_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "task not found or already completed".to_string())?;

        conn.execute(
            "UPDATE daily_tasks
             SET status = 'done',
                 completed_at = ?2,
                 completion_note = ?3
             WHERE id = ?1",
            params![task_id, now_ts(), note_ref],
        )
        .map_err(|e| e.to_string())?;

        add_points_ledger(conn, points, "task", &task_id, note_ref)?;
        current_points(conn)
    })
}

#[tauri::command]
fn update_daily_task(state: State<'_, AppState>, input: UpdateTaskInput) -> CmdResult<()> {
    if input.title.trim().is_empty() {
        return Err("task title is required".to_string());
    }
    if !input.points.is_finite() {
        return Err("task points must be a finite number".to_string());
    }
    if input.points < 0.0 {
        return Err("task points must be >= 0".to_string());
    }
    parse_retention_mode(&input.retention_mode)?;

    with_conn(&state, |conn| {
        let task_date_raw: String = conn
            .query_row(
                "SELECT task_date FROM daily_tasks WHERE id = ?1 AND status = 'pending'",
                params![input.id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "task not found or already completed".to_string())?;

        let task_date = parse_date(&task_date_raw)?;
        let retention_days =
            resolve_retention_days(conn, &input.retention_mode, input.retention_days_override)?;
        let expires_at_date = calculate_expiry(task_date, retention_days)
            .format("%Y-%m-%d")
            .to_string();
        let points = round_points(input.points);

        conn.execute(
            "UPDATE daily_tasks
             SET title = ?2,
                 points = ?3,
                 retention_mode = ?4,
                 retention_days = ?5,
                 expires_at_date = ?6
             WHERE id = ?1 AND status = 'pending'",
            params![
                input.id,
                input.title.trim(),
                points,
                input.retention_mode,
                retention_days,
                expires_at_date,
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(())
    })
}

#[tauri::command]
fn delete_daily_task(state: State<'_, AppState>, task_id: String) -> CmdResult<()> {
    with_conn(&state, |conn| {
        conn.execute(
            "DELETE FROM daily_tasks WHERE id = ?1 AND status = 'pending'",
            params![task_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
fn cleanup_expired_tasks(state: State<'_, AppState>, for_date: Option<String>) -> CmdResult<i64> {
    with_conn(&state, |conn| {
        let date = match for_date.as_ref() {
            Some(value) => parse_date(value)?,
            None => today_date_by_settings(conn)?,
        };
        if is_task_day_paused(conn, date)? {
            return Ok(0);
        }
        cleanup_expired_for_date(conn, date)
    })
}

#[tauri::command]
fn run_daily_reset(
    state: State<'_, AppState>,
    for_date: Option<String>,
) -> CmdResult<DailyResetResult> {
    with_conn(&state, |conn| run_daily_reset_internal(conn, for_date))
}

#[tauri::command]
fn pause_task_day(state: State<'_, AppState>, for_date: Option<String>) -> CmdResult<PauseDayResult> {
    with_conn(&state, |conn| {
        let target_date = match for_date.as_ref() {
            Some(value) => parse_date(value)?,
            None => today_date_by_settings(conn)?,
        };
        pause_task_day_internal(conn, target_date)
    })
}

#[tauri::command]
fn is_task_day_paused_cmd(state: State<'_, AppState>, for_date: Option<String>) -> CmdResult<bool> {
    with_conn(&state, |conn| {
        let target_date = match for_date.as_ref() {
            Some(value) => parse_date(value)?,
            None => today_date_by_settings(conn)?,
        };
        is_task_day_paused(conn, target_date)
    })
}

#[tauri::command]
fn list_reward_items(state: State<'_, AppState>) -> CmdResult<Vec<RewardItem>> {
    with_conn(&state, |conn| list_reward_items_internal(conn))
}

#[tauri::command]
fn create_reward_item(
    state: State<'_, AppState>,
    input: CreateRewardItemInput,
) -> CmdResult<RewardItem> {
    if input.name.trim().is_empty() {
        return Err("reward name is required".to_string());
    }
    if !input.cost_points.is_finite() {
        return Err("costPoints must be a finite number".to_string());
    }
    if input.cost_points < 0.0 {
        return Err("costPoints must be >= 0".to_string());
    }
    parse_limit_type(&input.limit_type)?;

    let (window_days, max_redeem_in_window) = if input.limit_type == "window" {
        let days = input
            .window_days
            .ok_or_else(|| "windowDays is required for limitType=window".to_string())?;
        let max = input
            .max_redeem_in_window
            .ok_or_else(|| "maxRedeemInWindow is required for limitType=window".to_string())?;
        if days <= 0 || max <= 0 {
            return Err("windowDays and maxRedeemInWindow must be > 0".to_string());
        }
        (Some(days), Some(max))
    } else {
        (None, None)
    };

    with_conn(&state, |conn| {
        let id = Uuid::new_v4().to_string();
        let ts = now_ts();
        let cost_points = round_points(input.cost_points);
        conn.execute(
            "INSERT INTO reward_items(
                id, name, cost_points, limit_type, window_days, max_redeem_in_window, created_at, updated_at
             ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id,
                input.name.trim(),
                cost_points,
                input.limit_type,
                window_days,
                max_redeem_in_window,
                ts,
                ts,
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(RewardItem {
            id,
            name: input.name.trim().to_string(),
            cost_points,
            limit_type: input.limit_type,
            window_days,
            max_redeem_in_window,
            created_at: ts.clone(),
            updated_at: ts,
        })
    })
}

#[tauri::command]
fn update_reward_item(state: State<'_, AppState>, input: UpdateRewardItemInput) -> CmdResult<()> {
    if input.name.trim().is_empty() {
        return Err("reward name is required".to_string());
    }
    if !input.cost_points.is_finite() {
        return Err("costPoints must be a finite number".to_string());
    }
    if input.cost_points < 0.0 {
        return Err("costPoints must be >= 0".to_string());
    }
    parse_limit_type(&input.limit_type)?;

    let (window_days, max_redeem_in_window) = if input.limit_type == "window" {
        let days = input
            .window_days
            .ok_or_else(|| "windowDays is required for limitType=window".to_string())?;
        let max = input
            .max_redeem_in_window
            .ok_or_else(|| "maxRedeemInWindow is required for limitType=window".to_string())?;
        if days <= 0 || max <= 0 {
            return Err("windowDays and maxRedeemInWindow must be > 0".to_string());
        }
        (Some(days), Some(max))
    } else {
        (None, None)
    };

    with_conn(&state, |conn| {
        let cost_points = round_points(input.cost_points);
        conn.execute(
            "UPDATE reward_items
             SET name = ?2,
                 cost_points = ?3,
                 limit_type = ?4,
                 window_days = ?5,
                 max_redeem_in_window = ?6,
                 updated_at = ?7
             WHERE id = ?1",
            params![
                input.id,
                input.name.trim(),
                cost_points,
                input.limit_type,
                window_days,
                max_redeem_in_window,
                now_ts(),
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
fn delete_reward_item(state: State<'_, AppState>, reward_id: String) -> CmdResult<()> {
    with_conn(&state, |conn| {
        conn.execute("DELETE FROM reward_items WHERE id = ?1", params![reward_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
fn list_redemption_logs(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> CmdResult<Vec<RedemptionLog>> {
    let cap = limit.unwrap_or(30).clamp(1, 500);
    with_conn(&state, |conn| list_redemption_logs_internal(conn, cap))
}

#[tauri::command]
fn redeem_reward(state: State<'_, AppState>, reward_item_id: String) -> CmdResult<RedeemResult> {
    with_conn(&state, |conn| {
        let item = conn
            .query_row(
                "SELECT cost_points, limit_type, window_days, max_redeem_in_window
                 FROM reward_items WHERE id = ?1",
                params![reward_item_id],
                |row| {
                    Ok((
                        row.get::<_, f64>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, Option<i64>>(2)?,
                        row.get::<_, Option<i64>>(3)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "reward item not found".to_string())?;

        if item.1 == "window" {
            let window_days = item
                .2
                .ok_or_else(|| "invalid reward window settings".to_string())?;
            let max_redeem = item
                .3
                .ok_or_else(|| "invalid reward window settings".to_string())?;

            let today_date = today_date_by_settings(conn)?;
            let start = today_date - Duration::days((window_days - 1).max(0));
            let start_str = start.format("%Y-%m-%d").to_string();
            let today = today_date.format("%Y-%m-%d").to_string();

            let redeem_count: i64 = conn
                .query_row(
                    "SELECT COUNT(1)
                     FROM redemption_logs
                     WHERE reward_item_id = ?1
                       AND substr(redeemed_at, 1, 10) >= ?2
                       AND substr(redeemed_at, 1, 10) <= ?3",
                    params![reward_item_id, start_str, today],
                    |row| row.get(0),
                )
                .map_err(|e| e.to_string())?;

            if redeem_count >= max_redeem {
                return Err("redeem limit reached for this reward".to_string());
            }
        }

        let settings = get_app_settings(conn)?;
        let points_before = current_points(conn)?;
        let points_after = points_before - item.0;
        if points_after < settings.points_debt_floor {
            return Err(format!(
                "insufficient points. debt floor is {}",
                settings.points_debt_floor
            ));
        }

        let redemption_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO redemption_logs(id, reward_item_id, redeemed_at, cost_points)
             VALUES(?1, ?2, ?3, ?4)",
            params![redemption_id, reward_item_id, now_ts(), item.0],
        )
        .map_err(|e| e.to_string())?;

        add_points_ledger(
            conn,
            -item.0,
            "reward",
            &redemption_id,
            Some("reward redemption"),
        )?;

        Ok(RedeemResult {
            current_points: current_points(conn)?,
        })
    })
}

#[tauri::command]
fn get_points_balance(state: State<'_, AppState>) -> CmdResult<f64> {
    with_conn(&state, |conn| current_points(conn))
}

#[tauri::command]
fn get_dashboard_summary(
    state: State<'_, AppState>,
    date: Option<String>,
) -> CmdResult<DashboardSummary> {
    with_conn(&state, |conn| {
        let target_date = match date.as_ref() {
            Some(value) => parse_date(value)?,
            None => today_date_by_settings(conn)?,
        };
        let target = target_date.format("%Y-%m-%d").to_string();
        let is_paused = is_task_day_paused(conn, target_date)?;

        let pending_tasks: i64 = if is_paused {
            0
        } else {
            conn.query_row(
                "SELECT COUNT(1) FROM daily_tasks
                 WHERE status = 'pending' AND task_date <= ?1 AND expires_at_date >= ?1",
                params![target],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?
        };

        let carry_over_tasks: i64 = if is_paused {
            0
        } else {
            conn.query_row(
                "SELECT COUNT(1) FROM daily_tasks
                 WHERE status = 'pending'
                   AND task_date < ?1
                   AND expires_at_date >= ?1",
                params![target],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?
        };

        let completed_today: i64 = conn
            .query_row(
                "SELECT COUNT(1)
                 FROM daily_tasks
                 WHERE status = 'done'
                   AND substr(completed_at, 1, 10) = ?1",
                params![target],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;

        let habit_count: i64 = conn
            .query_row(
                "SELECT COUNT(1) FROM habits WHERE is_archived = 0",
                [],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;

        let reward_count: i64 = conn
            .query_row("SELECT COUNT(1) FROM reward_items", [], |row| row.get(0))
            .map_err(|e| e.to_string())?;

        Ok(DashboardSummary {
            current_points: current_points(conn)?,
            pending_tasks,
            carry_over_tasks,
            completed_today,
            habit_count,
            reward_count,
        })
    })
}

#[tauri::command]
fn get_list_layout_config(state: State<'_, AppState>) -> CmdResult<ListLayoutConfig> {
    with_conn(&state, |conn| get_list_layout_config_internal(conn))
}

#[tauri::command]
fn save_list_layout_config(
    state: State<'_, AppState>,
    input: ListLayoutConfig,
) -> CmdResult<ListLayoutConfig> {
    with_conn(&state, |conn| {
        let normalized = normalize_list_layout(input);
        set_list_layout_config_internal(conn, &normalized)?;
        Ok(normalized)
    })
}

#[tauri::command]
fn list_quick_notes(
    state: State<'_, AppState>,
    query: Option<String>,
    limit: Option<i64>,
) -> CmdResult<Vec<QuickNote>> {
    with_conn(&state, |conn| list_quick_notes_internal(conn, query, limit.unwrap_or(200)))
}

#[tauri::command]
fn create_quick_note(state: State<'_, AppState>, input: CreateQuickNoteInput) -> CmdResult<QuickNote> {
    with_conn(&state, |conn| {
        let ts = now_ts();
        let note = QuickNote {
            id: Uuid::new_v4().to_string(),
            title: input.title.trim().to_string(),
            content_html: input.content_html.trim().to_string(),
            content_text: input.content_text.trim().to_string(),
            created_at: ts.clone(),
            updated_at: ts,
        };
        conn.execute(
            "INSERT INTO quick_notes(id, title, content_html, content_text, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                note.id,
                note.title,
                note.content_html,
                note.content_text,
                note.created_at,
                note.updated_at
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(note)
    })
}

#[tauri::command]
fn update_quick_note(state: State<'_, AppState>, input: UpdateQuickNoteInput) -> CmdResult<()> {
    with_conn(&state, |conn| {
        conn.execute(
            "UPDATE quick_notes
             SET title = ?2,
                 content_html = ?3,
                 content_text = ?4,
                 updated_at = ?5
             WHERE id = ?1",
            params![
                input.id,
                input.title.trim(),
                input.content_html.trim(),
                input.content_text.trim(),
                now_ts(),
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
fn delete_quick_note(state: State<'_, AppState>, note_id: String) -> CmdResult<()> {
    with_conn(&state, |conn| {
        conn.execute("DELETE FROM quick_notes WHERE id = ?1", params![note_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
fn store_editor_image(app: AppHandle, input: StoreEditorImageInput) -> CmdResult<String> {
    if input.bytes.is_empty() {
        return Err("image bytes is empty".to_string());
    }

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;
    let image_dir = app_data_dir.join("editor_images");
    fs::create_dir_all(&image_dir).map_err(|e| e.to_string())?;

    let extension = image_extension_from_input(
        input.mime_type.as_deref(),
        input.file_name.as_deref(),
    );
    let filename = format!(
        "{}_{}.{}",
        Utc::now().timestamp_millis(),
        Uuid::new_v4().simple(),
        extension
    );
    let image_path = image_dir.join(filename);
    fs::write(&image_path, &input.bytes).map_err(|e| e.to_string())?;

    Ok(image_path.to_string_lossy().to_string())
}

#[tauri::command]
fn get_today_daily_journal_entry(state: State<'_, AppState>) -> CmdResult<DailyJournalEntry> {
    with_conn(&state, |conn| {
        let today = today_date_by_settings(conn)?;
        ensure_daily_journal_entries_until(conn, today)?;
        get_daily_journal_entry_by_date_internal(conn, today)?
            .ok_or_else(|| "failed to load today's journal entry".to_string())
    })
}

#[tauri::command]
fn save_daily_journal_entry(
    state: State<'_, AppState>,
    input: SaveDailyJournalEntryInput,
) -> CmdResult<DailyJournalEntry> {
    with_conn(&state, |conn| {
        let entry_date = parse_date(input.entry_date.trim())?;
        save_daily_journal_entry_by_date_internal(
            conn,
            entry_date,
            &input.content_html,
            &input.content_text,
        )
    })
}

#[tauri::command]
fn list_daily_journal_review(
    state: State<'_, AppState>,
    for_date: Option<String>,
) -> CmdResult<Vec<DailyJournalReviewItem>> {
    with_conn(&state, |conn| {
        let target = match for_date {
            Some(raw) => parse_date(raw.trim())?,
            None => today_date_by_settings(conn)?,
        };
        list_daily_journal_review_internal(conn, target)
    })
}

#[tauri::command]
fn list_daily_journal_history(
    state: State<'_, AppState>,
    query: Option<String>,
    date: Option<String>,
    limit: Option<i64>,
) -> CmdResult<Vec<DailyJournalEntry>> {
    with_conn(&state, |conn| {
        list_daily_journal_history_internal(conn, query, date, limit.unwrap_or(240))
    })
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> CmdResult<AppSettings> {
    with_conn(&state, |conn| get_app_settings(conn))
}

#[tauri::command]
fn update_settings(state: State<'_, AppState>, input: AppSettingsInput) -> CmdResult<AppSettings> {
    with_conn(&state, |conn| {
        let mut current = get_app_settings(conn)?;

        if let Some(value) = input.default_retention_days {
            if value < 0 {
                return Err("defaultRetentionDays must be >= 0".to_string());
            }
            current.default_retention_days = value;
        }

        if let Some(value) = input.history_retention_days {
            if value <= 0 {
                return Err("historyRetentionDays must be > 0".to_string());
            }
            current.history_retention_days = value;
        }

        if let Some(value) = input.points_debt_floor {
            if value > 0.0 {
                return Err("pointsDebtFloor must be <= 0".to_string());
            }
            current.points_debt_floor = round_points(value);
        }

        if let Some(value) = input.timezone {
            let trimmed = value.trim();
            if trimmed.is_empty() {
                return Err("timezone is required".to_string());
            }
            if !trimmed.eq_ignore_ascii_case("system")
                && trimmed.parse::<chrono_tz::Tz>().is_err()
            {
                return Err("timezone must be a valid IANA timezone, e.g. Asia/Shanghai".to_string());
            }
            current.timezone = normalize_timezone(trimmed);
        }

        if let Some(value) = input.missed_task_penalty_rate {
            if !(0.0..=1.0).contains(&value) {
                return Err("missedTaskPenaltyRate must be between 0 and 1".to_string());
            }
            current.missed_task_penalty_rate = round_points(value);
        }

        set_app_settings(conn, &current)?;
        Ok(current)
    })
}

#[tauri::command]
fn get_launch_on_login_enabled(app: AppHandle) -> CmdResult<bool> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn set_launch_on_login_enabled(app: AppHandle, enabled: bool) -> CmdResult<bool> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|e| e.to_string())?;
    } else {
        manager.disable().map_err(|e| e.to_string())?;
    }
    manager.is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_overlay_state(state: State<'_, AppState>) -> CmdResult<OverlayState> {
    with_conn(&state, |conn| get_overlay_state_internal(conn))
}

#[tauri::command]
fn update_overlay_state(
    app: AppHandle,
    state: State<'_, AppState>,
    input: OverlayState,
) -> CmdResult<OverlayState> {
    if !(0.5..=1.0).contains(&input.opacity) {
        return Err("overlay opacity must be between 0.5 and 1.0".to_string());
    }
    if input.width < 320.0 || input.height < 360.0 {
        return Err("overlay size is too small".to_string());
    }

    with_conn(&state, |conn| {
        set_overlay_state_internal(conn, &input)?;
        apply_overlay_state(&app, &input)?;
        Ok(input)
    })
}

#[tauri::command]
fn enable_overlay_window(app: AppHandle, state: State<'_, AppState>) -> CmdResult<OverlayState> {
    with_conn(&state, |conn| set_overlay_enabled_internal(&app, conn, true))
}

#[tauri::command]
fn disable_overlay_window(app: AppHandle, state: State<'_, AppState>) -> CmdResult<OverlayState> {
    with_conn(&state, |conn| set_overlay_enabled_internal(&app, conn, false))
}

#[tauri::command]
fn get_theme_config(state: State<'_, AppState>) -> CmdResult<ThemeConfig> {
    with_conn(&state, |conn| get_theme_config_internal(conn))
}

#[tauri::command]
fn save_theme_config(state: State<'_, AppState>, input: ThemeConfig) -> CmdResult<ThemeConfig> {
    if !(0.5..=1.0).contains(&input.opacity) {
        return Err("theme opacity must be between 0.5 and 1.0".to_string());
    }
    if !(0.8..=1.4).contains(&input.radius_scale) {
        return Err("radiusScale must be between 0.8 and 1.4".to_string());
    }
    if !(0.9..=1.2).contains(&input.font_scale) {
        return Err("fontScale must be between 0.9 and 1.2".to_string());
    }
    if !(0..=3).contains(&input.shadow_level) {
        return Err("shadowLevel must be between 0 and 3".to_string());
    }

    with_conn(&state, |conn| {
        set_theme_config_internal(conn, &input)?;
        Ok(input)
    })
}

#[tauri::command]
fn reset_theme_config(state: State<'_, AppState>) -> CmdResult<ThemeConfig> {
    with_conn(&state, |conn| {
        let default_config = ThemeConfig::default();
        set_theme_config_internal(conn, &default_config)?;
        Ok(default_config)
    })
}

#[tauri::command]
fn list_shortcut_bindings(state: State<'_, AppState>) -> CmdResult<Vec<ShortcutBinding>> {
    with_conn(&state, |conn| list_shortcut_bindings_internal(conn))
}

#[tauri::command]
fn save_shortcut_binding(
    state: State<'_, AppState>,
    input: SaveShortcutBindingInput,
) -> CmdResult<ShortcutBinding> {
    if input.action_id.trim().is_empty() {
        return Err("actionId is required".to_string());
    }

    if input.scope != "in_app" && input.scope != "global" {
        return Err("scope must be in_app or global".to_string());
    }

    let normalized = input.accelerator.trim().to_string();
    if input.enabled && normalized.is_empty() {
        return Err("accelerator is required when enabled".to_string());
    }
    let action_id = input.action_id.clone();
    let scope = input.scope.clone();
    let enabled = input.enabled;

    with_conn(&state, |conn| {
        let mut used = HashSet::new();
        let mut stmt = conn
            .prepare(
                "SELECT action_id, accelerator
                 FROM shortcut_bindings
                 WHERE scope = ?1 AND enabled = 1",
            )
            .map_err(|e| e.to_string())?;

        let existing = stmt
            .query_map(params![scope.clone()], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        for (existing_action_id, accelerator) in existing {
            if existing_action_id != action_id {
                used.insert(accelerator.to_lowercase());
            }
        }

        if enabled && used.contains(&normalized.to_lowercase()) {
            return Err("shortcut conflict: accelerator already used in this scope".to_string());
        }

        let action_id_for_sql = action_id.clone();
        let scope_for_sql = scope.clone();
        let normalized_for_sql = normalized.clone();
        conn.execute(
            "INSERT INTO shortcut_bindings(action_id, scope, accelerator, enabled)
             VALUES(?1, ?2, ?3, ?4)
             ON CONFLICT(action_id, scope) DO UPDATE SET
               accelerator = excluded.accelerator,
               enabled = excluded.enabled",
            params![
                action_id_for_sql,
                scope_for_sql,
                normalized_for_sql,
                bool_to_int(enabled)
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(ShortcutBinding {
            action_id,
            scope,
            accelerator: normalized,
            enabled,
        })
    })
}

#[tauri::command]
fn reset_shortcut_bindings(state: State<'_, AppState>) -> CmdResult<Vec<ShortcutBinding>> {
    with_conn(&state, |conn| {
        conn.execute("DELETE FROM shortcut_bindings", [])
            .map_err(|e| e.to_string())?;
        ensure_default_shortcuts(conn)?;
        list_shortcut_bindings_internal(conn)
    })
}

#[tauri::command]
fn register_global_shortcuts(state: State<'_, AppState>) -> CmdResult<Vec<ShortcutBinding>> {
    with_conn(&state, |conn| {
        let mut stmt = conn
            .prepare(
                "SELECT action_id, scope, accelerator, enabled
                 FROM shortcut_bindings
                 WHERE scope = 'global' AND enabled = 1",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |row| {
                Ok(ShortcutBinding {
                    action_id: row.get(0)?,
                    scope: row.get(1)?,
                    accelerator: row.get(2)?,
                    enabled: row.get::<_, i64>(3)? != 0,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        Ok(rows)
    })
}

#[tauri::command]
fn export_data(state: State<'_, AppState>) -> CmdResult<String> {
    with_conn(&state, |conn| {
        let habits = list_habits_internal(conn)?;
        let task_templates = list_task_templates_internal(conn)?;

        let mut task_stmt = conn
            .prepare(
                "SELECT
                    id, title, points, source_type, origin_date, task_date,
                    retention_mode, retention_days, expires_at_date, status,
                    template_id, completed_at, completion_note, created_at
                 FROM daily_tasks
                 ORDER BY created_at ASC",
            )
            .map_err(|e| e.to_string())?;

        let daily_tasks = task_stmt
            .query_map([], to_daily_task)
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        let mut paused_stmt = conn
            .prepare(
                "SELECT pause_date
                 FROM paused_task_days
                 ORDER BY pause_date ASC",
            )
            .map_err(|e| e.to_string())?;
        let paused_task_days = paused_stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let reward_items = list_reward_items_internal(conn)?;
        let redemption_logs = list_redemption_logs_internal(conn, 5000)?;
        let points_ledger = list_points_ledger_internal(conn)?;
        let shortcut_bindings = list_shortcut_bindings_internal(conn)?;
        let list_layout_config = get_list_layout_config_internal(conn)?;
        let quick_notes = list_quick_notes_internal(conn, None, 10000)?;
        let mut journal_stmt = conn
            .prepare(
                "SELECT id, entry_date, content_html, content_text, auto_generated, created_at, updated_at
                 FROM daily_journal_entries
                 ORDER BY entry_date ASC",
            )
            .map_err(|e| e.to_string())?;
        let daily_journal_entries = journal_stmt
            .query_map([], to_daily_journal_entry)
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        let app_settings = get_app_settings(conn)?;
        let overlay_state = get_overlay_state_internal(conn)?;
        let theme_config = get_theme_config_internal(conn)?;

        let payload = ExportBundle {
            habits,
            task_templates,
            daily_tasks,
            paused_task_days,
            reward_items,
            redemption_logs,
            points_ledger,
            shortcut_bindings,
            list_layout_config,
            quick_notes,
            daily_journal_entries,
            app_settings,
            overlay_state,
            theme_config,
        };

        serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())
    })
}

#[tauri::command]
fn import_data(state: State<'_, AppState>, input: ImportInput) -> CmdResult<()> {
    let payload: ExportBundle =
        serde_json::from_str(&input.json_payload).map_err(|e| e.to_string())?;
    let mode = input.mode.to_lowercase();
    if mode != "replace" && mode != "merge" {
        return Err("mode must be replace or merge".to_string());
    }

    with_conn(&state, |conn| {
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;

        if mode == "replace" {
            tx.execute("DELETE FROM habits", [])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM task_templates", [])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM daily_tasks", [])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM paused_task_days", [])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM reward_items", [])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM redemption_logs", [])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM points_ledger", [])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM shortcut_bindings", [])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM quick_notes", [])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM daily_journal_entries", [])
                .map_err(|e| e.to_string())?;
        }

        for item in payload.habits {
            tx.execute(
                "INSERT OR REPLACE INTO habits(id, name, points_per_checkin, daily_limit_count, is_archived, created_at, updated_at)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    item.id,
                    item.name,
                    item.points_per_checkin,
                    item.daily_limit_count,
                    bool_to_int(item.is_archived),
                    item.created_at,
                    item.updated_at
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        for item in payload.task_templates {
            tx.execute(
                "INSERT OR REPLACE INTO task_templates(id, title, points, retention_mode, retention_days_override, is_active, created_at, updated_at)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    item.id,
                    item.title,
                    item.points,
                    item.retention_mode,
                    item.retention_days_override,
                    bool_to_int(item.is_active),
                    item.created_at,
                    item.updated_at,
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        for item in payload.daily_tasks {
            tx.execute(
                "INSERT OR REPLACE INTO daily_tasks(
                    id, title, points, source_type, origin_date, task_date, retention_mode,
                    retention_days, expires_at_date, status, template_id, completed_at, completion_note, created_at
                 ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                params![
                    item.id,
                    item.title,
                    item.points,
                    item.source_type,
                    item.origin_date,
                    item.task_date,
                    item.retention_mode,
                    item.retention_days,
                    item.expires_at_date,
                    item.status,
                    item.template_id,
                    item.completed_at,
                    item.completion_note,
                    item.created_at,
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        for day in payload.paused_task_days {
            tx.execute(
                "INSERT OR REPLACE INTO paused_task_days(pause_date, created_at)
                 VALUES(?1, ?2)",
                params![day, now_ts()],
            )
            .map_err(|e| e.to_string())?;
        }

        for item in payload.reward_items {
            tx.execute(
                "INSERT OR REPLACE INTO reward_items(id, name, cost_points, limit_type, window_days, max_redeem_in_window, created_at, updated_at)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    item.id,
                    item.name,
                    item.cost_points,
                    item.limit_type,
                    item.window_days,
                    item.max_redeem_in_window,
                    item.created_at,
                    item.updated_at,
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        for item in payload.redemption_logs {
            tx.execute(
                "INSERT OR REPLACE INTO redemption_logs(id, reward_item_id, redeemed_at, cost_points)
                 VALUES(?1, ?2, ?3, ?4)",
                params![item.id, item.reward_item_id, item.redeemed_at, item.cost_points],
            )
            .map_err(|e| e.to_string())?;
        }

        for item in payload.points_ledger {
            tx.execute(
                "INSERT OR REPLACE INTO points_ledger(id, source_type, source_id, delta, note, created_at)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    item.id,
                    item.source_type,
                    item.source_id,
                    item.delta,
                    item.note,
                    item.created_at
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        for item in payload.shortcut_bindings {
            tx.execute(
                "INSERT OR REPLACE INTO shortcut_bindings(action_id, scope, accelerator, enabled)
                 VALUES(?1, ?2, ?3, ?4)",
                params![
                    item.action_id,
                    item.scope,
                    item.accelerator,
                    bool_to_int(item.enabled)
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        for item in payload.quick_notes {
            tx.execute(
                "INSERT OR REPLACE INTO quick_notes(id, title, content_html, content_text, created_at, updated_at)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    item.id,
                    item.title,
                    item.content_html,
                    item.content_text,
                    item.created_at,
                    item.updated_at
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        for item in payload.daily_journal_entries {
            tx.execute(
                "INSERT OR REPLACE INTO daily_journal_entries(
                    id, entry_date, content_html, content_text, auto_generated, created_at, updated_at
                 ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    item.id,
                    item.entry_date,
                    item.content_html,
                    item.content_text,
                    bool_to_int(item.auto_generated),
                    item.created_at,
                    item.updated_at
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        let app_settings_raw =
            serde_json::to_string(&payload.app_settings).map_err(|e| e.to_string())?;
        let overlay_raw =
            serde_json::to_string(&payload.overlay_state).map_err(|e| e.to_string())?;
        let theme_raw = serde_json::to_string(&payload.theme_config).map_err(|e| e.to_string())?;
        let list_layout_raw =
            serde_json::to_string(&normalize_list_layout(payload.list_layout_config))
                .map_err(|e| e.to_string())?;

        tx.execute(
            "INSERT INTO settings(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![SETTINGS_KEY_APP, app_settings_raw],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO settings(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![SETTINGS_KEY_OVERLAY, overlay_raw],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO settings(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![SETTINGS_KEY_THEME, theme_raw],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO settings(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![SETTINGS_KEY_LIST_LAYOUT, list_layout_raw],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;

        Ok(())
    })
}

#[cfg(target_os = "macos")]
fn extract_first_data_image_from_html(html: &str) -> CmdResult<Option<(String, Vec<u8>)>> {
    let pattern = Regex::new(
        r#"(?is)<img[^>]*src=["']data:image/(?P<mime>[a-z0-9.+-]+);base64,(?P<data>[A-Za-z0-9+/=\r\n]+)["'][^>]*>"#,
    )
    .map_err(|e| e.to_string())?;
    let Some(captures) = pattern.captures(html) else {
        return Ok(None);
    };

    let mime = captures
        .name("mime")
        .map(|m| m.as_str().to_ascii_lowercase())
        .unwrap_or_else(|| "png".to_string());
    let data_part = captures.name("data").map(|m| m.as_str()).unwrap_or("");
    let compact_data: String = data_part.chars().filter(|c| !c.is_whitespace()).collect();

    let decoded = base64::engine::general_purpose::STANDARD
        .decode(compact_data.as_bytes())
        .map_err(|e| e.to_string())?;
    Ok(Some((mime, decoded)))
}

#[cfg(target_os = "macos")]
fn ns_data_from_bytes(bytes: &[u8]) -> objc2::rc::Retained<NSData> {
    unsafe { NSData::initWithBytes_length(NSData::alloc(), bytes.as_ptr().cast(), bytes.len()) }
}

#[cfg(target_os = "macos")]
fn write_rtf_variants_to_pasteboard(
    pasteboard: &NSPasteboard,
    html: &str,
) -> CmdResult<(bool, bool)> {
    let html_data = ns_data_from_bytes(html.as_bytes());
    let Some(attributed) = (unsafe {
        NSAttributedString::initWithHTML_documentAttributes(
            NSAttributedString::alloc(),
            &html_data,
            None,
        )
    }) else {
        return Ok((false, false));
    };

    let document_attrs: objc2::rc::Retained<
        NSDictionary<NSAttributedStringDocumentAttributeKey, AnyObject>,
    > = NSDictionary::new();
    let full_range = NSRange::new(0, attributed.length());

    let wrote_rtf = (unsafe { attributed.RTFFromRange_documentAttributes(full_range, &document_attrs) })
        .map(|rtf_data| pasteboard.setData_forType(Some(&rtf_data), unsafe { NSPasteboardTypeRTF }))
        .unwrap_or(false);

    let wrote_rtfd = (unsafe { attributed.RTFDFromRange_documentAttributes(full_range, &document_attrs) })
        .map(|rtfd_data| pasteboard.setData_forType(Some(&rtfd_data), unsafe { NSPasteboardTypeRTFD }))
        .unwrap_or(false);

    Ok((wrote_rtf, wrote_rtfd))
}

#[tauri::command]
fn write_rich_clipboard_macos(html: String, text: String) -> CmdResult<bool> {
    #[cfg(target_os = "macos")]
    {
        let wrapped_html = format!(
            r#"<html><head><meta http-equiv="content-type" content="text/html; charset=utf-8"></head><body>{html}</body></html>"#
        );
        let pasteboard = NSPasteboard::generalPasteboard();
        let _ = pasteboard.clearContents();

        let html_ns = NSString::from_str(&wrapped_html);
        let text_ns = NSString::from_str(&text);
        let wrote_html =
            pasteboard.setString_forType(&html_ns, unsafe { NSPasteboardTypeHTML });
        let wrote_text =
            pasteboard.setString_forType(&text_ns, unsafe { NSPasteboardTypeString });
        let _ = write_rtf_variants_to_pasteboard(&pasteboard, &wrapped_html);

        let maybe_image = extract_first_data_image_from_html(&html)?;
        let mut wrote_image = true;
        if let Some((mime, bytes)) = maybe_image {
            let image_data = ns_data_from_bytes(&bytes);

            wrote_image = if mime == "png" {
                pasteboard.setData_forType(Some(&image_data), unsafe { NSPasteboardTypePNG })
            } else if let Some(image) = NSImage::initWithData(NSImage::alloc(), &image_data) {
                if let Some(tiff) = image.TIFFRepresentation() {
                    pasteboard.setData_forType(Some(&tiff), unsafe { NSPasteboardTypeTIFF })
                } else {
                    false
                }
            } else {
                false
            };
        }

        Ok(wrote_html && wrote_text && wrote_image)
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (html, text);
        Ok(false)
    }
}

#[tauri::command]
fn save_window_metrics(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    with_conn(&state, |conn| {
        let mut overlay_state = get_overlay_state_internal(conn)?;
        if let Some(window) = app.get_webview_window("main") {
            if let Ok(position) = window.outer_position() {
                overlay_state.x = position.x as f64;
                overlay_state.y = position.y as f64;
            }

            if let Ok(size) = window.outer_size() {
                overlay_state.width = size.width as f64;
                overlay_state.height = size.height as f64;
            }
        }

        set_overlay_state_internal(conn, &overlay_state)
    })
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None::<Vec<&'static str>>,
        ))
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| io_error(e.to_string()))?;
            fs::create_dir_all(&app_data_dir).map_err(|e| io_error(e.to_string()))?;
            let db_path = app_data_dir.join("dailytodo.sqlite");

            let conn = Connection::open(db_path).map_err(|e| io_error(e.to_string()))?;
            conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
                .map_err(|e| io_error(e.to_string()))?;

            init_schema(&conn).map_err(io_error)?;
            run_daily_reset_internal(&conn, None).map_err(io_error)?;

            app.manage(AppState {
                conn: Mutex::new(Some(conn)),
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_habits,
            list_habit_history,
            create_habit,
            update_habit,
            delete_habit,
            checkin_habit,
            list_task_templates,
            create_task_template,
            update_task_template,
            delete_task_template,
            create_task,
            list_today_tasks,
            list_task_history,
            list_task_penalty_history,
            complete_daily_task,
            update_daily_task,
            delete_daily_task,
            cleanup_expired_tasks,
            run_daily_reset,
            pause_task_day,
            is_task_day_paused_cmd,
            list_reward_items,
            create_reward_item,
            update_reward_item,
            delete_reward_item,
            list_redemption_logs,
            redeem_reward,
            get_points_balance,
            get_dashboard_summary,
            get_list_layout_config,
            save_list_layout_config,
            list_quick_notes,
            create_quick_note,
            update_quick_note,
            delete_quick_note,
            store_editor_image,
            get_today_daily_journal_entry,
            save_daily_journal_entry,
            list_daily_journal_review,
            list_daily_journal_history,
            get_settings,
            update_settings,
            get_launch_on_login_enabled,
            set_launch_on_login_enabled,
            get_overlay_state,
            update_overlay_state,
            enable_overlay_window,
            disable_overlay_window,
            get_theme_config,
            save_theme_config,
            reset_theme_config,
            list_shortcut_bindings,
            save_shortcut_binding,
            reset_shortcut_bindings,
            register_global_shortcuts,
            export_data,
            import_data,
            write_rich_clipboard_macos,
            save_window_metrics,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
