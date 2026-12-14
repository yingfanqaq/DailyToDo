use chrono::Duration;
use parking_lot::Mutex;
use rusqlite::Connection;
use serde::Deserialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt as AutostartExt;

use crate::ai::{self, PlanPromptContext};
use crate::db::{
    default_shortcuts, get_ai_config, get_app_settings, get_kv, get_user_context_profile,
    parse_date, set_kv, today_date_by_settings, KV_AI_CONFIG, KV_APP_SETTINGS, KV_SHORTCUTS,
    KV_USER_CONTEXT_PROFILE,
};
use crate::desktop;
use crate::domain::{habits, insights, ledger, markdown_plan, notes, planning};
use crate::models::{
    AiConfig, AiHabitBatchResponse, AiPlanResponse, AiReviewRecord, AppSettings, AttachmentInfo,
    CmdResult, CoinLedgerEntry, CompleteTaskResult, DailyJournal, DayPlan, DayPlanBundle,
    EbbinghausItem, Goal, GoalInput, HabitBundle, HabitBundleItem, HabitCheckinResult, HabitGroup,
    HabitGroupInput, HabitLog, InsightsOverview, MarkdownApplySummary, OverlayState, QuickNote,
    RedemptionLog, RewardInput, RewardItem, Section, SectionInput, ShortcutBinding, TaskInput,
    TaskItem, WeeklySeason,
};

pub struct AppState {
    pub conn: Mutex<Connection>,
}

fn with_conn<T>(
    state: &State<'_, AppState>,
    f: impl FnOnce(&mut Connection) -> CmdResult<T>,
) -> CmdResult<T> {
    let mut guard = state.conn.lock();
    f(&mut guard)
}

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
    with_conn(&state, |c| get_ai_config(c))
}

#[tauri::command]
pub fn save_ai_config_cmd(state: State<'_, AppState>, input: AiConfig) -> CmdResult<AiConfig> {
    with_conn(&state, |c| {
        set_kv(c, KV_AI_CONFIG, &input, "local_only")?;
        get_ai_config(c)
    })
}

#[tauri::command]
pub async fn test_ai_connection(state: State<'_, AppState>) -> CmdResult<String> {
    let cfg = with_conn(&state, |c| get_ai_config(c))?;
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
        Ok(get_kv::<Vec<ShortcutBinding>>(c, KV_SHORTCUTS)?.unwrap_or_else(default_shortcuts))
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
