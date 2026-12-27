use std::sync::Arc;

use chrono::Duration;
use parking_lot::Mutex;
use rusqlite::Connection;
use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt as AutostartExt;

use dailytodo_core::agent::engine::{self, AgentDeps, RunRequest};
use dailytodo_core::agent::router::{normalize_config, DefaultProviderFactory, Purpose};
use dailytodo_core::agent::store as agent_store;
use dailytodo_core::ai::{self, PlanPromptContext};
use dailytodo_core::db::{
    default_shortcuts, get_agent_state, get_ai_config, get_app_settings, get_kv,
    get_user_context_profile, parse_date, save_agent_state, set_kv, today_date_by_settings,
    week_start_of, ymd, KV_ACTIVE_TIMER, KV_AI_CONFIG, KV_APP_SETTINGS, KV_SHORTCUTS,
    KV_USER_CONTEXT_PROFILE,
};
use dailytodo_core::domain::scheduler::{self, PlanOptions};
use dailytodo_core::domain::{
    briefs, budget, companion, habits, insights, ledger, markdown_plan, memory, notes, planning, portrait, presets,
    reviews, surprise, timelog,
};
use dailytodo_core::models::{
    ActiveFocusTimer, AgentEvent, AgentMessageRecord, AgentRunRecord, AgentState, AgentThread,
    AiConfig, AiHabitBatchResponse, AiPlanResponse, AiReviewRecord, AppSettings, ApplyDraftResult,
    AttachmentInfo, CmdResult, CoinLedgerEntry, CompanionState, CompleteTaskResult, DailyJournal, DayBrief,
    DayPlan, DayPlanBundle, DayPlanDraft, EbbinghausItem, Goal, GoalInput, HabitBundle,
    HabitBundleItem, HabitCheckinResult, HabitGroup, HabitGroupInput, HabitLog, InsightsOverview,
    MarkdownApplySummary, Memory, MemoryInput, OverlayState, Portrait, PresetImportResult, QuickNote,
    RedemptionLog, ReviewItem, ReviewQueue, RewardInput, RewardItem, RoutineWeek, Section,
    SectionInput, ShortcutBinding, Sticker, TaskInput, TaskItem, TimeLog, UndoResult,
    WeekBudgetOverview, WeeklySeason,
};

use crate::desktop;

pub struct AppState {
    pub conn: Arc<Mutex<Connection>>,
}

fn with_conn<T>(
    state: &State<'_, AppState>,
    f: impl FnOnce(&mut Connection) -> CmdResult<T>,
) -> CmdResult<T> {
    let mut guard = state.conn.lock();
    f(&mut guard)
}

fn agent_deps(state: &State<'_, AppState>) -> AgentDeps {
    AgentDeps { db: state.conn.clone(), factory: Arc::new(DefaultProviderFactory) }
}

const AGENT_EVENT: &str = "agent://event";

// ── Settings, AI Config, Profile, Shortcuts, Overlay ──

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> CmdResult<AppSettings> {
    with_conn(&state, |c| get_app_settings(c))
}

#[tauri::command]
pub fn save_settings(state: State<'_, AppState>, input: AppSettings) -> CmdResult<AppSettings> {
    with_conn(&state, |c| {
        set_kv(c, KV_APP_SETTINGS, &input, "synced")?;
        get_app_settings(c)
    })
}

#[tauri::command]
pub fn get_ai_config_cmd(state: State<'_, AppState>) -> CmdResult<AiConfig> {
    with_conn(&state, |c| Ok(normalize_config(get_ai_config(c)?)))
}

#[tauri::command]
pub fn save_ai_config_cmd(state: State<'_, AppState>, input: AiConfig) -> CmdResult<AiConfig> {
    with_conn(&state, |c| {
        set_kv(c, KV_AI_CONFIG, &normalize_config(input), "local_only")?;
        get_ai_config(c)
    })
}

#[tauri::command]
pub async fn test_ai_connection(state: State<'_, AppState>, input: Option<AiConfig>) -> CmdResult<String> {
    let cfg = match input {
        Some(draft) => normalize_config(draft),
        None => with_conn(&state, |c| get_ai_config(c))?,
    };
    ai::test_connection(&cfg).await
}

#[tauri::command]
pub fn get_user_profile(state: State<'_, AppState>) -> CmdResult<String> {
    with_conn(&state, |c| get_user_context_profile(c))
}

#[tauri::command]
pub fn save_user_profile(state: State<'_, AppState>, profile: String) -> CmdResult<String> {
    with_conn(&state, |c| {
        let trimmed = profile.trim().to_string();
        set_kv(c, KV_USER_CONTEXT_PROFILE, &trimmed, "synced")?;
        Ok(trimmed)
    })
}

#[tauri::command]
pub fn list_shortcuts(state: State<'_, AppState>) -> CmdResult<Vec<ShortcutBinding>> {
    with_conn(&state, |c| {
        let mut shortcuts = get_kv::<Vec<ShortcutBinding>>(c, KV_SHORTCUTS)?.unwrap_or_else(default_shortcuts);
        for mut entry in default_shortcuts() {
            if matches!(entry.action_id.as_str(), "open_agent" | "open_review")
                && !shortcuts.iter().any(|s| s.action_id == entry.action_id) {
                entry.enabled = !shortcuts.iter().any(|s| s.enabled && s.accelerator.eq_ignore_ascii_case(&entry.accelerator));
                shortcuts.push(entry);
            }
        }
        Ok(shortcuts)
    })
}

#[tauri::command]
pub fn save_shortcuts(
    state: State<'_, AppState>,
    bindings: Vec<ShortcutBinding>,
) -> CmdResult<Vec<ShortcutBinding>> {
    with_conn(&state, |c| {
        set_kv(c, KV_SHORTCUTS, &bindings, "local_only")?;
        Ok(bindings)
    })
}

#[tauri::command]
pub fn get_overlay_state_cmd(state: State<'_, AppState>) -> CmdResult<OverlayState> {
    with_conn(&state, |c| desktop::get_overlay_state(c))
}

#[tauri::command]
pub fn toggle_overlay_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> CmdResult<OverlayState> {
    with_conn(&state, |c| desktop::set_overlay_enabled(&app, c, enabled))
}

/// Shows or puts away the figures on the desktop.
#[tauri::command]
pub fn set_pet_open_cmd(app: AppHandle, state: State<'_, AppState>, open: bool) -> CmdResult<()> {
    with_conn(&state, |c| desktop::pet::set_open(&app, c, open))
}

#[tauri::command]
pub fn pet_drag_start_cmd(app: AppHandle, state: State<'_, AppState>, lift: f64, max_lift: f64) -> CmdResult<bool> {
    desktop::pet::start_drag(app, state.conn.clone(), lift, max_lift)
}

#[tauri::command]
pub fn pet_dropped_cmd(app: AppHandle, state: State<'_, AppState>) -> CmdResult<desktop::pet::Point> {
    with_conn(&state, |c| desktop::pet::dropped(&app, c))
}

#[tauri::command]
pub fn pet_visible_bounds_cmd(app: AppHandle) -> CmdResult<desktop::pet::VisibleBounds> {
    desktop::pet::visible_bounds(&app)
}

/// Brings the main window to the front, on a given page if there is one.
#[tauri::command]
pub fn show_main_cmd(app: AppHandle, tab: Option<String>) -> CmdResult<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Err("主窗口不在了，请重新打开 DailyTodo".into());
    };
    let _ = window.unminimize();
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    if let Some(tab) = tab {
        window.emit("app://open-tab", tab).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn update_overlay_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    input: OverlayState,
) -> CmdResult<OverlayState> {
    with_conn(&state, |c| desktop::update_overlay_state(&app, c, input))
}

#[tauri::command]
pub fn save_window_metrics_cmd(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    with_conn(&state, |c| desktop::save_current_window_metrics(&app, c))
}

#[tauri::command]
pub fn get_launch_on_login(app: AppHandle) -> CmdResult<bool> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_launch_on_login(app: AppHandle, enabled: bool) -> CmdResult<bool> {
    let mgr = app.autolaunch();
    if enabled {
        mgr.enable().map_err(|e| e.to_string())?;
    } else {
        mgr.disable().map_err(|e| e.to_string())?;
    }
    mgr.is_enabled().map_err(|e| e.to_string())
}

// ── Sections & Goals (Playbook) ──

#[tauri::command]
pub fn list_sections_cmd(
    state: State<'_, AppState>,
    include_archived: Option<bool>,
) -> CmdResult<Vec<Section>> {
    with_conn(&state, |c| {
        planning::list_sections(c, include_archived.unwrap_or(false))
    })
}

#[tauri::command]
pub fn upsert_section_cmd(state: State<'_, AppState>, input: SectionInput) -> CmdResult<Section> {
    with_conn(&state, |c| planning::upsert_section(c, input))
}

#[tauri::command]
pub fn delete_section_cmd(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    with_conn(&state, |c| planning::delete_section(c, &id))
}

#[tauri::command]
pub fn reorder_sections_cmd(state: State<'_, AppState>, ordered_ids: Vec<String>) -> CmdResult<()> {
    with_conn(&state, |c| planning::reorder_sections(c, &ordered_ids))
}

#[tauri::command]
pub fn list_goals_cmd(
    state: State<'_, AppState>,
    include_archived: Option<bool>,
) -> CmdResult<Vec<Goal>> {
    with_conn(&state, |c| {
        planning::list_goals(c, include_archived.unwrap_or(false))
    })
}

#[tauri::command]
pub fn upsert_goal_cmd(state: State<'_, AppState>, input: GoalInput) -> CmdResult<Goal> {
    with_conn(&state, |c| planning::upsert_goal(c, input))
}

#[tauri::command]
pub fn delete_goal_cmd(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    with_conn(&state, |c| planning::delete_goal(c, &id))
}

#[tauri::command]
pub fn sync_task_steps_to_goal_cmd(state: State<'_, AppState>, task_id: String) -> CmdResult<Goal> {
    with_conn(&state, |c| planning::sync_task_steps_to_goal(c, &task_id))
}

// ── Day Plan, Tasks & Markdown 1:1 Bidirectional Sync ──

#[tauri::command]
pub fn get_day_plan_cmd(
    state: State<'_, AppState>,
    date: Option<String>,
) -> CmdResult<DayPlanBundle> {
    with_conn(&state, |c| planning::get_day_plan_bundle(c, date))
}

#[tauri::command]
pub fn get_day_markdown_cmd(state: State<'_, AppState>, date: String) -> CmdResult<String> {
    with_conn(&state, |c| {
        let sections = planning::list_sections(c, false)?;
        let tasks = planning::list_tasks_for_date(c, &date)?;
        Ok(markdown_plan::tasks_to_markdown(&sections, &tasks))
    })
}

#[tauri::command]
pub fn apply_day_markdown_cmd(
    state: State<'_, AppState>,
    date: String,
    markdown: String,
) -> CmdResult<MarkdownApplySummary> {
    with_conn(&state, |c| {
        markdown_plan::apply_markdown_to_day_plan(c, &date, &markdown)
    })
}

#[tauri::command]
pub fn upsert_task_cmd(state: State<'_, AppState>, input: TaskInput) -> CmdResult<TaskItem> {
    with_conn(&state, |c| planning::upsert_task(c, input))
}

#[tauri::command]
pub fn toggle_task_complete_cmd(
    state: State<'_, AppState>,
    task_id: String,
    done: bool,
    note: Option<String>,
) -> CmdResult<CompleteTaskResult> {
    with_conn(&state, |c| {
        planning::toggle_task_complete(c, &task_id, done, note)
    })
}

#[tauri::command]
pub fn toggle_task_step_cmd(
    state: State<'_, AppState>,
    task_id: String,
    step_id: String,
    done: bool,
) -> CmdResult<TaskItem> {
    with_conn(&state, |c| {
        planning::toggle_task_step(c, &task_id, &step_id, done)
    })
}

#[tauri::command]
pub fn delete_task_cmd(state: State<'_, AppState>, task_id: String) -> CmdResult<f64> {
    with_conn(&state, |c| planning::delete_task(c, &task_id))
}

#[tauri::command]
pub fn defer_or_drop_task_cmd(
    state: State<'_, AppState>,
    task_id: String,
    action: String,
    target_date: Option<String>,
    reason: Option<String>,
) -> CmdResult<()> {
    with_conn(&state, |c| {
        planning::defer_or_drop_task(
            c,
            &task_id,
            &action,
            target_date.as_deref(),
            reason.as_deref(),
        )
    })
}

#[tauri::command]
pub fn lock_day_plan_cmd(
    state: State<'_, AppState>,
    date: String,
    stake_coins: f64,
) -> CmdResult<DayPlanBundle> {
    with_conn(&state, |c| planning::lock_day_plan(c, &date, stake_coins))
}

#[tauri::command]
pub fn set_day_feeling_cmd(
    state: State<'_, AppState>,
    date: String,
    feeling: Option<String>,
    wrap_day: Option<bool>,
) -> CmdResult<DayPlan> {
    with_conn(&state, |c| {
        planning::set_day_feeling(c, &date, feeling, wrap_day.unwrap_or(false))
    })
}

#[tauri::command]
pub fn mark_day_disruption_cmd(
    state: State<'_, AppState>,
    date: String,
    reason: String,
    use_excuse_shield: bool,
    defer_pending_to_tomorrow: bool,
) -> CmdResult<DayPlanBundle> {
    with_conn(&state, |c| {
        planning::mark_day_disruption(
            c,
            &date,
            &reason,
            use_excuse_shield,
            defer_pending_to_tomorrow,
        )
    })
}

// ── Habits & Mall ──

#[tauri::command]
pub fn list_habit_groups_cmd(
    state: State<'_, AppState>,
    date: Option<String>,
    include_archived: Option<bool>,
) -> CmdResult<Vec<HabitGroup>> {
    with_conn(&state, |c| {
        habits::list_habit_groups(c, date.as_deref(), include_archived.unwrap_or(false))
    })
}

#[tauri::command]
pub fn upsert_habit_group_cmd(
    state: State<'_, AppState>,
    input: HabitGroupInput,
) -> CmdResult<HabitGroup> {
    with_conn(&state, |c| habits::upsert_habit_group(c, input))
}

#[tauri::command]
pub fn delete_habit_group_cmd(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    with_conn(&state, |c| habits::delete_habit_group(c, &id))
}

#[tauri::command]
pub fn log_habit_delta_cmd(
    state: State<'_, AppState>,
    group_id: String,
    option_id: String,
    delta_count: i64,
    date: Option<String>,
    note: Option<String>,
) -> CmdResult<HabitCheckinResult> {
    with_conn(&state, |c| {
        habits::log_habit_delta(
            c,
            &group_id,
            &option_id,
            delta_count,
            date.as_deref(),
            note.as_deref(),
        )
    })
}

#[tauri::command]
pub fn list_habit_bundles_cmd(state: State<'_, AppState>) -> CmdResult<Vec<HabitBundle>> {
    with_conn(&state, |c| habits::list_habit_bundles(c))
}

#[tauri::command]
pub fn upsert_habit_bundle_cmd(
    state: State<'_, AppState>,
    id: Option<String>,
    name: String,
    items: Vec<HabitBundleItem>,
) -> CmdResult<HabitBundle> {
    with_conn(&state, |c| habits::upsert_habit_bundle(c, id, name, items))
}

#[tauri::command]
pub fn delete_habit_bundle_cmd(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    with_conn(&state, |c| habits::delete_habit_bundle(c, &id))
}

#[tauri::command]
pub fn execute_habit_batch_cmd(
    state: State<'_, AppState>,
    items: Vec<HabitBundleItem>,
    date: Option<String>,
    note: Option<String>,
) -> CmdResult<(f64, f64, i64)> {
    with_conn(&state, |c| {
        habits::execute_habit_batch(c, &items, date.as_deref(), note.as_deref())
    })
}

#[tauri::command]
pub fn list_habit_logs_cmd(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> CmdResult<Vec<HabitLog>> {
    with_conn(&state, |c| habits::list_habit_logs(c, limit.unwrap_or(100)))
}

#[tauri::command]
pub fn list_rewards_cmd(state: State<'_, AppState>) -> CmdResult<Vec<RewardItem>> {
    with_conn(&state, |c| habits::list_rewards(c))
}

#[tauri::command]
pub fn upsert_reward_cmd(state: State<'_, AppState>, input: RewardInput) -> CmdResult<RewardItem> {
    with_conn(&state, |c| habits::upsert_reward(c, input))
}

#[tauri::command]
pub fn delete_reward_cmd(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    with_conn(&state, |c| habits::delete_reward(c, &id))
}

#[tauri::command]
pub fn redeem_reward_cmd(
    state: State<'_, AppState>,
    reward_id: String,
) -> CmdResult<(RedemptionLog, f64)> {
    with_conn(&state, |c| habits::redeem_reward(c, &reward_id))
}

#[tauri::command]
pub fn list_redemptions_cmd(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> CmdResult<Vec<RedemptionLog>> {
    with_conn(&state, |c| habits::list_redemptions(c, limit.unwrap_or(60)))
}

#[tauri::command]
pub fn get_coin_balance_cmd(state: State<'_, AppState>) -> CmdResult<f64> {
    with_conn(&state, |c| ledger::current_balance(c))
}

#[tauri::command]
pub fn list_coin_ledger_cmd(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> CmdResult<Vec<CoinLedgerEntry>> {
    with_conn(&state, |c| ledger::list_coin_ledger(c, limit.unwrap_or(100)))
}

// ── Notes, Journals, Ebbinghaus & Attachments ──

#[tauri::command]
pub fn list_quick_notes_cmd(
    state: State<'_, AppState>,
    query: Option<String>,
    section_id: Option<String>,
    limit: Option<i64>,
) -> CmdResult<Vec<QuickNote>> {
    with_conn(&state, |c| {
        notes::list_quick_notes(
            c,
            query.as_deref(),
            section_id.as_deref(),
            limit.unwrap_or(200),
        )
    })
}

#[tauri::command]
pub fn create_quick_note_cmd(
    state: State<'_, AppState>,
    content_md: String,
    attachment_ids: Vec<String>,
    section_id: Option<String>,
) -> CmdResult<QuickNote> {
    with_conn(&state, |c| {
        notes::create_quick_note(c, &content_md, attachment_ids, section_id)
    })
}

#[tauri::command]
pub fn update_quick_note_cmd(
    state: State<'_, AppState>,
    id: String,
    content_md: String,
    attachment_ids: Vec<String>,
    section_id: Option<String>,
) -> CmdResult<QuickNote> {
    with_conn(&state, |c| {
        notes::update_quick_note(c, &id, &content_md, attachment_ids, section_id)
    })
}

#[tauri::command]
pub fn delete_quick_note_cmd(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    with_conn(&state, |c| notes::delete_quick_note(c, &id))
}

#[tauri::command]
pub fn advance_note_review_cmd(
    state: State<'_, AppState>,
    id: String,
    mute: bool,
) -> CmdResult<()> {
    with_conn(&state, |c| notes::advance_note_review(c, &id, mute))
}

#[tauri::command]
pub fn list_ebbinghaus_review_cmd(
    state: State<'_, AppState>,
    for_date: Option<String>,
) -> CmdResult<Vec<EbbinghausItem>> {
    with_conn(&state, |c| {
        let d = match for_date {
            Some(s) if !s.trim().is_empty() => parse_date(&s)?,
            _ => today_date_by_settings(c)?,
        };
        notes::list_ebbinghaus_review(c, d)
    })
}

#[tauri::command]
pub fn get_daily_journal_cmd(
    state: State<'_, AppState>,
    entry_date: String,
) -> CmdResult<Option<DailyJournal>> {
    with_conn(&state, |c| notes::get_daily_journal(c, &entry_date))
}

#[tauri::command]
pub fn save_daily_journal_cmd(
    state: State<'_, AppState>,
    entry_date: String,
    content_md: String,
    ai_assisted: Option<bool>,
) -> CmdResult<DailyJournal> {
    with_conn(&state, |c| {
        notes::save_daily_journal(c, &entry_date, &content_md, ai_assisted.unwrap_or(false))
    })
}

#[tauri::command]
pub fn list_daily_journals_cmd(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> CmdResult<Vec<DailyJournal>> {
    with_conn(&state, |c| {
        notes::list_daily_journals(c, limit.unwrap_or(100))
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreAttachmentInput {
    pub bytes: Vec<u8>,
    pub mime_type: Option<String>,
    pub file_name: Option<String>,
}

#[tauri::command]
pub fn store_attachment_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    input: StoreAttachmentInput,
) -> CmdResult<AttachmentInfo> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    with_conn(&state, |c| {
        notes::store_attachment(
            c,
            &dir,
            &input.bytes,
            input.mime_type.as_deref(),
            input.file_name.as_deref(),
        )
    })
}

#[tauri::command]
pub fn list_attachments_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> CmdResult<Vec<AttachmentInfo>> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    with_conn(&state, |c| notes::list_attachments_by_ids(c, &dir, &ids))
}

// ── Insights, Weekly Season & Backup ──

#[tauri::command]
pub fn get_insights_overview_cmd(state: State<'_, AppState>) -> CmdResult<InsightsOverview> {
    with_conn(&state, |c| insights::compute_insights_overview(c))
}

#[tauri::command]
pub fn update_weekly_season_cmd(
    state: State<'_, AppState>,
    target_core_tasks: i64,
    bonus_coins: f64,
) -> CmdResult<WeeklySeason> {
    with_conn(&state, |c| {
        insights::update_weekly_season_target(c, target_core_tasks, bonus_coins)
    })
}

#[tauri::command]
pub fn claim_weekly_season_bonus_cmd(
    state: State<'_, AppState>,
) -> CmdResult<(WeeklySeason, f64)> {
    with_conn(&state, |c| insights::claim_weekly_season_bonus(c))
}

#[tauri::command]
pub fn export_data_v2_cmd(state: State<'_, AppState>) -> CmdResult<String> {
    with_conn(&state, |c| insights::export_bundle_v2(c))
}

#[tauri::command]
pub fn import_data_v2_cmd(state: State<'_, AppState>, json_payload: String) -> CmdResult<()> {
    with_conn(&state, |c| insights::import_bundle_v2(c, &json_payload))
}

// ── AI Commands (DeepSeek) ──

#[tauri::command]
pub async fn ai_propose_day_plan_cmd(
    state: State<'_, AppState>,
    plan_date: String,
    mode: String,
    user_prompt: String,
) -> CmdResult<AiPlanResponse> {
    let (cfg, ctx) = with_conn(&state, |c| {
        let cfg = get_ai_config(c)?;
        let today = today_date_by_settings(c)?;
        let ctx = PlanPromptContext {
            plan_date: plan_date.clone(),
            mode: mode.clone(),
            user_prompt: user_prompt.clone(),
            user_profile: get_user_context_profile(c)?,
            sections: planning::list_sections(c, false)?,
            goals: planning::list_goals(c, false)?,
            current_tasks: planning::list_tasks_for_date(c, &plan_date)?,
            calibration: insights::compute_load_calibration(c, today)?,
        };
        Ok((cfg, ctx))
    })?;
    ai::propose_day_plan(&cfg, ctx).await
}

#[tauri::command]
pub async fn ai_pet_lines_cmd(
    state: State<'_, AppState>,
    input: ai::pet::Request,
) -> CmdResult<Vec<ai::pet::Line>> {
    let chat = with_conn(&state, |c| ai::pet::prepare(c, input))?;
    ai::pet::generate(chat).await
}

#[tauri::command]
pub async fn ai_parse_habit_batch_cmd(
    state: State<'_, AppState>,
    user_text: String,
) -> CmdResult<AiHabitBatchResponse> {
    let (cfg, groups) = with_conn(&state, |c| {
        Ok((get_ai_config(c)?, habits::list_habit_groups(c, None, false)?))
    })?;
    ai::parse_habit_batch(&cfg, &groups, &user_text).await
}

#[tauri::command]
pub async fn ai_draft_daily_journal_cmd(
    state: State<'_, AppState>,
    entry_date: String,
) -> CmdResult<String> {
    let (cfg, completed_titles, habit_summary, quick_notes_text, feeling) =
        with_conn(&state, |c| {
            let cfg = get_ai_config(c)?;
            let tasks = planning::list_tasks_for_date(c, &entry_date)?;
            let completed_titles: Vec<String> = tasks
                .into_iter()
                .filter(|t| t.status == "done")
                .map(|t| format!("{} ({}m)", t.title, t.est_minutes))
                .collect();
            let habit_groups = habits::list_habit_groups(c, Some(&entry_date), false)?;
            let habit_summary: Vec<String> = habit_groups
                .into_iter()
                .flat_map(|g| {
                    let gname = g.name;
                    g.options
                        .into_iter()
                        .filter(|o| o.today_count > 0)
                        .map(move |o| format!("{gname}·{} ×{}", o.label, o.today_count))
                })
                .collect();
            let all_notes = notes::list_quick_notes(c, None, None, 100)?;
            let quick_notes_text: Vec<String> = all_notes
                .into_iter()
                .filter(|n| n.created_at.starts_with(&entry_date))
                .map(|n| n.content_md)
                .collect();
            let dp = planning::get_day_plan_optional(c, &entry_date)?;
            Ok((
                cfg,
                completed_titles,
                habit_summary,
                quick_notes_text,
                dp.and_then(|d| d.feeling),
            ))
        })?;

    ai::draft_daily_journal(
        &cfg,
        &entry_date,
        &completed_titles,
        &habit_summary,
        &quick_notes_text,
        feeling.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn ai_generate_period_review_cmd(
    state: State<'_, AppState>,
    period_type: String, // "week" | "month"
) -> CmdResult<AiReviewRecord> {
    let (cfg, period_key, user_profile, metrics_json) = with_conn(&state, |c| {
        let cfg = get_ai_config(c)?;
        let today = today_date_by_settings(c)?;
        let days = if period_type == "month" { 30 } else { 7 };
        let start = (today - Duration::days(days - 1))
            .format("%Y-%m-%d")
            .to_string();
        let end = today.format("%Y-%m-%d").to_string();
        let period_key = format!("{start} ~ {end}");
        let overview = insights::compute_insights_overview(c)?;
        let user_profile = get_user_context_profile(c)?;
        let recent_days: Vec<_> = overview
            .heatmap
            .into_iter()
            .filter(|h| h.date >= start && h.date <= end)
            .collect();
        let metrics = serde_json::json!({
            "range": period_key,
            "sectionAchievements": overview.section_achievements,
            "comfortZone": overview.comfort_zone,
            "dailyTrace": recent_days,
            "weeklySeason": overview.weekly_season
        });
        Ok((cfg, period_key, user_profile, metrics.to_string()))
    })?;

    let content = ai::generate_period_review(
        &cfg,
        &period_type,
        &period_key,
        &user_profile,
        &metrics_json,
    )
    .await?;

    with_conn(&state, |c| {
        insights::save_ai_review(c, &period_type, &period_key, &content, &metrics_json)
    })
}


// ═════════════════════════ v3: planning engine ═════════════════════════

fn today_or(c: &Connection, date: Option<String>) -> CmdResult<String> {
    match date {
        Some(d) if !d.trim().is_empty() => Ok(ymd(parse_date(&d)?)),
        _ => Ok(ymd(today_date_by_settings(c)?)),
    }
}

/// Idempotent "open the day": expires stale routine instances, lays the day out
/// once from routines/budgets/reviews (unless `force`), returns the fresh bundle.
#[tauri::command]
pub fn ensure_day_initialized_cmd(
    state: State<'_, AppState>,
    date: Option<String>,
    force: Option<bool>,
) -> CmdResult<DayPlanBundle> {
    with_conn(&state, |c| {
        let d = today_or(c, date)?;
        scheduler::ensure_day_initialized(c, &d, force.unwrap_or(false))?;
        planning::get_day_plan_bundle(c, Some(d))
    })
}

#[tauri::command]
pub fn preview_day_plan_cmd(
    state: State<'_, AppState>,
    date: Option<String>,
    energy: Option<String>,
    capacity_minutes: Option<i64>,
) -> CmdResult<DayPlanDraft> {
    with_conn(&state, |c| {
        let d = today_or(c, date)?;
        scheduler::build_draft(c, &d, &PlanOptions { energy, capacity_override: capacity_minutes })
    })
}

#[tauri::command]
pub fn apply_day_plan_cmd(
    state: State<'_, AppState>,
    date: Option<String>,
    energy: Option<String>,
    capacity_minutes: Option<i64>,
) -> CmdResult<ApplyDraftResult> {
    with_conn(&state, |c| {
        let d = today_or(c, date)?;
        scheduler::plan_day(c, &d, &PlanOptions { energy, capacity_override: capacity_minutes })
    })
}

/// Puts one item from 今天先不排 back on the day.
#[tauri::command]
pub fn pull_deferred_cmd(state: State<'_, AppState>, date: Option<String>, auto_key: String) -> CmdResult<TaskItem> {
    with_conn(&state, |c| {
        let d = today_or(c, date)?;
        scheduler::pull_deferred(c, &d, &auto_key)
    })
}

/// When each course will be finished at its real pace.
#[tauri::command]
pub fn list_forecasts_cmd(state: State<'_, AppState>) -> CmdResult<Vec<dailytodo_core::models::RoutineForecast>> {
    with_conn(&state, |c| dailytodo_core::domain::forecast::forecasts(c, today_date_by_settings(c)?))
}

/// How each active routine went over the last two weeks.
#[tauri::command]
pub fn routine_health_cmd(state: State<'_, AppState>) -> CmdResult<Vec<dailytodo_core::models::RoutineHealth>> {
    with_conn(&state, |c| scheduler::routine_health(c, today_date_by_settings(c)?))
}

#[tauri::command]
pub fn complete_task_ex_cmd(
    state: State<'_, AppState>,
    task_id: String,
    done: bool,
    note: Option<String>,
    actual_minutes: Option<i64>,
    make_review: Option<bool>,
    completed_parts: Option<i64>,
) -> CmdResult<CompleteTaskResult> {
    with_conn(&state, |c| {
        let tx = c.transaction().map_err(|e| e.to_string())?;
        let result = planning::complete_session(&tx, &task_id, done, note, actual_minutes, make_review, completed_parts)?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(result)
    })
}

#[tauri::command]
pub fn complete_task_group_cmd(
    state: State<'_, AppState>,
    task_ids: Vec<String>,
    done: bool,
) -> CmdResult<Vec<CompleteTaskResult>> {
    with_conn(&state, |c| planning::complete_task_group(c, &task_ids, done))
}

#[tauri::command]
pub fn start_focus_cmd(state: State<'_, AppState>, task_id: String) -> CmdResult<()> {
    with_conn(&state, |c| {
        let rows = c.execute("UPDATE tasks SET user_touched=1
            WHERE id=?1 AND deleted_at IS NULL AND status='pending'", [&task_id])
            .map_err(|e| e.to_string())?;
        if rows == 0 { return Err("任务已结束或不存在".into()); }
        Ok(())
    })
}

#[tauri::command]
pub fn save_focus_cmd(
    state: State<'_, AppState>,
    task_id: String,
    minutes_by_day: std::collections::BTreeMap<String, i64>,
) -> CmdResult<()> {
    with_conn(&state, |c| {
        let tx = c.transaction().map_err(|e| e.to_string())?;
        let task = planning::get_task_by_id(&tx, &task_id)?.ok_or_else(|| "任务不存在".to_string())?;
        for (day, minutes) in minutes_by_day {
            if !(1..=1440).contains(&minutes) { return Err("计时分钟数超出范围".into()); }
            timelog::insert_log(&tx, &day, task.goal_id.as_deref(), Some(&task.section_id),
                Some(&task_id), minutes, None, "timer")?;
        }
        tx.commit().map_err(|e| e.to_string())
    })
}

#[tauri::command]
pub fn get_active_timer_cmd(state: State<'_, AppState>) -> CmdResult<Option<ActiveFocusTimer>> {
    with_conn(&state, |c| Ok(get_kv::<Option<ActiveFocusTimer>>(c, KV_ACTIVE_TIMER)?.flatten()))
}

#[tauri::command]
pub fn set_active_timer_cmd(
    state: State<'_, AppState>,
    timer: Option<ActiveFocusTimer>,
) -> CmdResult<Option<ActiveFocusTimer>> {
    with_conn(&state, |c| {
        set_kv(c, KV_ACTIVE_TIMER, &timer, "synced")?;
        Ok(timer)
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeLogInput {
    pub date: Option<String>,
    pub goal_id: Option<String>,
    pub section_id: Option<String>,
    pub task_id: Option<String>,
    pub minutes: i64,
    pub note: Option<String>,
    pub source: Option<String>,
}

#[tauri::command]
pub fn log_time_cmd(state: State<'_, AppState>, input: TimeLogInput) -> CmdResult<TimeLog> {
    with_conn(&state, |c| {
        let d = today_or(c, input.date.clone())?;
        // Timer sessions on a task inherit the task's routine & section.
        let (goal, section) = match &input.task_id {
            Some(tid) => {
                let t = planning::get_task_by_id(c, tid)?.ok_or_else(|| "任务不存在".to_string())?;
                (t.goal_id.clone().or(input.goal_id.clone()), Some(t.section_id.clone()))
            }
            None => (input.goal_id.clone(), input.section_id.clone()),
        };
        let log = timelog::insert_log(
            c,
            &d,
            goal.as_deref(),
            section.as_deref(),
            input.task_id.as_deref(),
            input.minutes,
            input.note.as_deref(),
            input.source.as_deref().unwrap_or("manual"),
        )?;
        if let Some(tid) = &input.task_id {
            timelog::refresh_task_actual(c, tid)?;
        }
        Ok(log)
    })
}

#[tauri::command]
pub fn list_time_logs_cmd(
    state: State<'_, AppState>,
    start: String,
    end: String,
    goal_id: Option<String>,
) -> CmdResult<Vec<TimeLog>> {
    with_conn(&state, |c| timelog::list_logs(c, &start, &end, goal_id.as_deref()))
}

#[tauri::command]
pub fn delete_time_log_cmd(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    with_conn(&state, |c| timelog::delete_log(c, &id))
}

#[tauri::command]
pub fn week_budget_cmd(state: State<'_, AppState>, date: Option<String>) -> CmdResult<WeekBudgetOverview> {
    with_conn(&state, |c| {
        let d = today_or(c, date)?;
        budget::week_overview(c, parse_date(&d)?)
    })
}

#[tauri::command]
pub fn set_week_target_cmd(
    state: State<'_, AppState>,
    goal_id: String,
    date: Option<String>,
    target_minutes: i64,
    reason: String,
) -> CmdResult<RoutineWeek> {
    with_conn(&state, |c| {
        let d = today_or(c, date)?;
        budget::set_week_target(c, &goal_id, &d, target_minutes, &reason, "user")
    })
}

#[tauri::command]
pub fn pause_routine_cmd(
    state: State<'_, AppState>,
    goal_id: String,
    until_date: Option<String>,
) -> CmdResult<Goal> {
    with_conn(&state, |c| {
        let g = planning::get_goal_by_id(c, &goal_id)?.ok_or_else(|| "常规不存在".to_string())?;
        let mut spec = g.spec.clone();
        spec.paused_until = until_date.filter(|d| !d.trim().is_empty());
        planning::save_goal_spec(c, &goal_id, &spec)?;
        planning::get_goal_by_id(c, &goal_id)?.ok_or_else(|| "常规不存在".to_string())
    })
}

#[tauri::command]
pub fn import_study_plan_cmd(state: State<'_, AppState>) -> CmdResult<PresetImportResult> {
    with_conn(&state, |c| presets::import_study_plan(c))
}

// ── Reviews ──

#[tauri::command]
pub fn review_queue_cmd(state: State<'_, AppState>, date: Option<String>) -> CmdResult<ReviewQueue> {
    with_conn(&state, |c| {
        let d = today_or(c, date)?;
        reviews::list_queue(c, &d)
    })
}

#[tauri::command]
pub fn list_review_items_cmd(
    state: State<'_, AppState>,
    include_inactive: Option<bool>,
) -> CmdResult<Vec<ReviewItem>> {
    with_conn(&state, |c| reviews::list_all(c, include_inactive.unwrap_or(false)))
}

#[tauri::command]
pub fn rate_review_cmd(state: State<'_, AppState>, id: String, rating: String) -> CmdResult<ReviewItem> {
    with_conn(&state, |c| {
        let today = ymd(today_date_by_settings(c)?);
        let item = reviews::rate_item(c, &id, &rating, &today)?;
        let pending = planning::query_tasks(c, "review_item_id = ?1 AND status = 'pending' AND plan_date <= ?2", &[&id, &today])?;
        for t in pending {
            planning::complete_task_ex(c, &t.id, true, None, None, Some(false))?;
        }
        Ok(item)
    })
}

#[tauri::command]
pub fn make_review_from_task_cmd(state: State<'_, AppState>, task_id: String) -> CmdResult<Option<ReviewItem>> {
    with_conn(&state, |c| {
        let t = planning::get_task_by_id(c, &task_id)?.ok_or_else(|| "任务不存在".to_string())?;
        reviews::maybe_create_from_task(c, &t, Some(true))
    })
}

#[tauri::command]
pub fn add_review_cmd(
    state: State<'_, AppState>,
    title: String,
    content_md: Option<String>,
    minutes: Option<i64>,
    first_due: Option<String>,
) -> CmdResult<ReviewItem> {
    with_conn(&state, |c| {
        let today = today_date_by_settings(c)?;
        let first = match first_due {
            Some(d) if !d.trim().is_empty() => d,
            _ => ymd(today + Duration::days(1)),
        };
        reviews::create_item(c, &title, content_md.as_deref().unwrap_or(""), "", None, None, None, 30, minutes, &ymd(today), &first)
    })
}

#[tauri::command]
pub fn update_review_cmd(
    state: State<'_, AppState>,
    id: String,
    title: String,
    content_md: String,
    hint: String,
) -> CmdResult<ReviewItem> {
    with_conn(&state, |c| reviews::update_content(c, &id, &title, &content_md, &hint))
}

#[tauri::command]
pub fn set_review_status_cmd(state: State<'_, AppState>, id: String, status: String) -> CmdResult<()> {
    with_conn(&state, |c| reviews::set_status(c, &id, &status))
}

#[tauri::command]
pub fn delete_review_cmd(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    with_conn(&state, |c| reviews::delete_item(c, &id))
}

// ── Memory & surprises ──

#[tauri::command]
pub fn list_memories_cmd(state: State<'_, AppState>) -> CmdResult<Vec<Memory>> {
    with_conn(&state, |c| memory::list_memories(c))
}

#[tauri::command]
pub fn upsert_memory_cmd(state: State<'_, AppState>, input: MemoryInput) -> CmdResult<Memory> {
    with_conn(&state, |c| memory::upsert_memory(c, input, "user"))
}

#[tauri::command]
pub fn delete_memory_cmd(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    with_conn(&state, |c| memory::delete_memory(c, &id))
}

#[tauri::command]
pub fn list_stickers_cmd(state: State<'_, AppState>) -> CmdResult<Vec<Sticker>> {
    with_conn(&state, |c| surprise::list(c))
}

#[tauri::command]
pub fn get_agent_state_cmd(state: State<'_, AppState>) -> CmdResult<AgentState> {
    with_conn(&state, |c| get_agent_state(c))
}

#[tauri::command]
pub fn save_agent_state_cmd(state: State<'_, AppState>, input: AgentState) -> CmdResult<AgentState> {
    with_conn(&state, |c| save_agent_state(c, input))
}

// ── Agent ──

#[tauri::command]
pub async fn agent_send_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    thread_id: Option<String>,
    message: String,
    purpose: Option<String>,
) -> CmdResult<AgentRunRecord> {
    let deps = agent_deps(&state);
    let emitter = app.clone();
    let emit = move |e: AgentEvent| {
        let _ = emitter.emit(AGENT_EVENT, &e);
    };
    engine::run_agent(
        &deps,
        RunRequest {
            purpose: Purpose::parse(purpose.as_deref().unwrap_or("chat")),
            thread_id,
            message,
            max_steps: None,
        },
        &emit,
    )
    .await
}

/// Stops a run in progress; false if it had already finished.
#[tauri::command]
pub fn agent_stop_cmd(run_id: String) -> bool {
    dailytodo_core::agent::cancel::stop_run(&run_id)
}

#[tauri::command]
pub fn companion_state_cmd(state: State<'_, AppState>) -> CmdResult<CompanionState> {
    with_conn(&state, |c| companion::state(c))
}

#[tauri::command]
pub fn companion_buy_cmd(state: State<'_, AppState>, key: String) -> CmdResult<CompanionState> {
    with_conn(&state, |c| companion::buy(c, &key))
}

#[tauri::command]
pub fn companion_wear_cmd(state: State<'_, AppState>, key: String) -> CmdResult<CompanionState> {
    with_conn(&state, |c| companion::wear(c, &key))
}

#[tauri::command]
pub fn companion_pat_cmd(state: State<'_, AppState>) -> CmdResult<CompanionState> {
    with_conn(&state, |c| companion::pat(c))
}

#[tauri::command]
pub fn agent_portrait_cmd(state: State<'_, AppState>) -> CmdResult<Portrait> {
    with_conn(&state, |c| portrait::portrait(c, today_date_by_settings(c)?))
}

#[tauri::command]
pub fn agent_confirmations_cmd(
    state: State<'_, AppState>,
) -> CmdResult<Vec<dailytodo_core::agent::confirmation::Confirmation>> {
    with_conn(&state, |c| dailytodo_core::agent::confirmation::list(c))
}

#[tauri::command]
pub fn agent_decide_cmd(
    state: State<'_, AppState>,
    run_id: String,
    index: Option<usize>,
    minutes: Option<i64>,
) -> CmdResult<AgentRunRecord> {
    with_conn(&state, |c| dailytodo_core::agent::confirmation::decide(c, &run_id, index, minutes))
}

#[tauri::command]
pub fn agent_undo_cmd(state: State<'_, AppState>, run_id: String) -> CmdResult<UndoResult> {
    with_conn(&state, |c| engine::undo_run(c, &run_id))
}

#[tauri::command]
pub fn agent_list_threads_cmd(state: State<'_, AppState>) -> CmdResult<Vec<AgentThread>> {
    with_conn(&state, |c| agent_store::list_threads(c))
}

#[tauri::command]
pub fn agent_create_thread_cmd(state: State<'_, AppState>, title: Option<String>) -> CmdResult<AgentThread> {
    with_conn(&state, |c| agent_store::create_thread(c, title.as_deref().unwrap_or("")))
}

#[tauri::command]
pub fn agent_delete_thread_cmd(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    with_conn(&state, |c| agent_store::delete_thread(c, &id))
}

#[tauri::command]
pub fn agent_messages_cmd(
    state: State<'_, AppState>,
    thread_id: String,
    limit: Option<i64>,
) -> CmdResult<Vec<AgentMessageRecord>> {
    with_conn(&state, |c| agent_store::list_messages(c, &thread_id, limit.unwrap_or(200)))
}

#[tauri::command]
pub fn agent_runs_cmd(
    state: State<'_, AppState>,
    thread_id: Option<String>,
    limit: Option<i64>,
) -> CmdResult<Vec<AgentRunRecord>> {
    with_conn(&state, |c| agent_store::list_runs(c, thread_id.as_deref(), limit.unwrap_or(50)))
}

/// AI morning brief (keeps the local brief if the model is unreachable).
#[tauri::command]
pub async fn refresh_brief_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    date: Option<String>,
) -> CmdResult<DayBrief> {
    let d = with_conn(&state, |c| today_or(c, date))?;
    let deps = agent_deps(&state);
    let emitter = app.clone();
    let emit = move |e: AgentEvent| {
        let _ = emitter.emit(AGENT_EVENT, &e);
    };
    match engine::generate_brief(&deps, &d, &emit).await {
        Ok(b) => Ok(b),
        Err(e) => with_conn(&state, |c| briefs::get_brief(c, &d)?.ok_or(e)),
    }
}

const KV_LAST_WEEKLY_PLAN: &str = "last_weekly_plan_week";

/// Weekly planning run. Without `force` it runs at most once per week.
#[tauri::command]
pub async fn agent_weekly_plan_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    force: Option<bool>,
) -> CmdResult<Option<AgentRunRecord>> {
    let week = with_conn(&state, |c| Ok(ymd(week_start_of(today_date_by_settings(c)?))))?;
    let last: Option<String> = with_conn(&state, |c| get_kv::<String>(c, KV_LAST_WEEKLY_PLAN))?;
    if !force.unwrap_or(false) && last.as_deref() == Some(week.as_str()) {
        return Ok(None);
    }
    let deps = agent_deps(&state);
    let emitter = app.clone();
    let emit = move |e: AgentEvent| {
        let _ = emitter.emit(AGENT_EVENT, &e);
    };
    let run = engine::run_agent(
        &deps,
        RunRequest {
            purpose: Purpose::Planning,
            thread_id: None,
            message: format!("新的一周（{week} 起）开始啦，帮我看看上周的执行情况和这周的预算安排，有必要时提出建议，等我确认。"),
            max_steps: None,
        },
        &emit,
    )
    .await?;
    with_conn(&state, |c| set_kv(c, KV_LAST_WEEKLY_PLAN, &week, "local_only"))?;
    Ok(Some(run))
}

#[tauri::command]
pub async fn agent_reflect_cmd(app: AppHandle, state: State<'_, AppState>) -> CmdResult<AgentRunRecord> {
    let deps = agent_deps(&state);
    let emitter = app.clone();
    let emit = move |e: AgentEvent| {
        let _ = emitter.emit(AGENT_EVENT, &e);
    };
    engine::reflect_day(&deps, &emit).await
}

/// Reflects on the last active day if that evening was never closed.
#[tauri::command]
pub async fn agent_catch_up_cmd(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Option<AgentRunRecord>> {
    let deps = agent_deps(&state);
    let emit = move |e: AgentEvent| {
        let _ = app.emit(AGENT_EVENT, &e);
    };
    engine::catch_up_reflection(&deps, &emit).await
}
