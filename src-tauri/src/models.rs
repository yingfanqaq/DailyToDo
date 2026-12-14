use serde::{Deserialize, Serialize};

pub type CmdResult<T> = Result<T, String>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_timezone")]
    pub timezone: String,
    #[serde(default = "default_mit_bonus_rate")]
    pub mit_bonus_rate: f64,
    #[serde(default = "default_mit_stake")]
    pub default_mit_stake: f64,
    #[serde(default = "default_weekly_excused_limit")]
    pub weekly_excused_limit: i64,
    #[serde(default = "default_est_minutes")]
    pub default_est_minutes: i64,
    #[serde(default = "default_task_points")]
    pub default_task_points: f64,
    #[serde(default = "default_theme_mode")]
    pub theme_mode: String,
    #[serde(default = "default_font_scale")]
    pub font_scale: f64,
}

fn default_timezone() -> String {
    "Asia/Shanghai".to_string()
}
fn default_mit_bonus_rate() -> f64 {
    0.25
}
fn default_mit_stake() -> f64 {
    10.0
}
fn default_weekly_excused_limit() -> i64 {
    2
}
fn default_est_minutes() -> i64 {
    30
}
fn default_task_points() -> f64 {
    15.0
}
fn default_theme_mode() -> String {
    "light".to_string()
}
fn default_font_scale() -> f64 {
    1.0
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            timezone: default_timezone(),
            mit_bonus_rate: default_mit_bonus_rate(),
            default_mit_stake: default_mit_stake(),
            weekly_excused_limit: default_weekly_excused_limit(),
            default_est_minutes: default_est_minutes(),
            default_task_points: default_task_points(),
            theme_mode: default_theme_mode(),
            font_scale: default_font_scale(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfig {
    #[serde(default = "default_ai_base_url")]
    pub base_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default = "default_ai_model")]
    pub model: String,
}

fn default_ai_base_url() -> String {
    "https://api.deepseek.com".to_string()
}
fn default_ai_model() -> String {
    "deepseek-chat".to_string()
}

impl Default for AiConfig {
    fn default() -> Self {
        Self {
            base_url: default_ai_base_url(),
            api_key: String::new(),
            model: default_ai_model(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayState {
    pub enabled: bool,
    pub always_on_top: bool,
    pub locked: bool,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub opacity: f64,
}

impl Default for OverlayState {
    fn default() -> Self {
        Self {
            enabled: false,
            always_on_top: true,
            locked: false,
            x: 80.0,
            y: 80.0,
            width: 380.0,
            height: 620.0,
            opacity: 0.96,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalWindowState {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Default for NormalWindowState {
    fn default() -> Self {
        Self {
            x: 80.0,
            y: 60.0,
            width: 1220.0,
            height: 820.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutBinding {
    pub action_id: String,
    pub scope: String,
    pub accelerator: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Section {
    pub id: String,
    pub name: String,
    pub color: String,
    pub unit: String,
    pub default_est_minutes: i64,
    pub default_points: f64,
    pub is_archived: bool,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionInput {
    pub id: Option<String>,
    pub name: String,
    pub color: String,
    pub unit: String,
    pub default_est_minutes: i64,
    pub default_points: f64,
    pub is_archived: Option<bool>,
    pub sort_order: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlaybookStep {
    pub id: String,
    pub title: String,
    pub est_minutes: Option<i64>,
    #[serde(default)]
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    pub id: String,
    pub title: String,
    pub kind: String, // "goal" | "routine"
    pub section_id: String,
    pub deadline_date: Option<String>,
    pub default_est_minutes: i64,
    pub default_points: f64,
    pub playbook_steps: Vec<PlaybookStep>,
    pub notes: String,
    pub is_archived: bool,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalInput {
    pub id: Option<String>,
    pub title: String,
    pub kind: String,
    pub section_id: String,
    pub deadline_date: Option<String>,
    pub default_est_minutes: i64,
    pub default_points: f64,
    #[serde(default)]
    pub playbook_steps: Vec<PlaybookStep>,
    #[serde(default)]
    pub notes: String,
    pub is_archived: Option<bool>,
    pub sort_order: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayPlan {
    pub id: String,
    pub plan_date: String,
    pub status: String, // "unplanned" | "active" | "wrapped"
    pub mit_stake_coins: f64,
    pub mit_stake_settled: bool,
    pub mit_bonus_awarded: bool,
    pub feeling: Option<String>, // "easy" | "steady" | "strained" | "fatigued"
    pub excused_disruption: bool,
    pub disruption_note: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskItem {
    pub id: String,
    pub plan_date: String,
    pub goal_id: Option<String>,
    pub section_id: String,
    pub tier: String, // "core" | "bonus"
    pub title: String,
    pub est_minutes: i64,
    pub points: f64,
    pub steps: Vec<PlaybookStep>,
    pub status: String, // "pending" | "done" | "deferred" | "dropped"
    pub completed_at: Option<String>,
    pub note: Option<String>,
    pub reschedule_reason: Option<String>,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskInput {
    pub id: Option<String>,
    pub plan_date: String,
    pub goal_id: Option<String>,
    pub section_id: String,
    pub tier: String,
    pub title: String,
    pub est_minutes: i64,
    pub points: f64,
    #[serde(default)]
    pub steps: Vec<PlaybookStep>,
    pub note: Option<String>,
    pub sort_order: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayFeelingPoint {
    pub date: String,
    pub feeling: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadCalibration {
    pub avg_completed_count_7d: f64,
    pub avg_completed_minutes_7d: f64,
    pub recent_feelings: Vec<DayFeelingPoint>,
    pub burnout_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayPlanBundle {
    pub plan_date: String,
    pub today_date: String,
    pub day_plan: DayPlan,
    pub tasks: Vec<TaskItem>,
    pub sections: Vec<Section>,
    pub yesterday_pending: Vec<TaskItem>,
    pub calibration: LoadCalibration,
    pub weekly_excused_used: i64,
    pub weekly_excused_limit: i64,
    pub coin_balance: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkdownApplySummary {
    pub created_count: i64,
    pub updated_count: i64,
    pub unchanged_count: i64,
    pub removed_count: i64,
    pub created_sections: Vec<String>,
    pub bundle: DayPlanBundle,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompleteTaskResult {
    pub task: TaskItem,
    pub awarded_points: f64,
    pub mit_bonus_awarded: f64,
    pub mit_stake_refunded: f64,
    pub coin_balance: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitOption {
    pub id: String,
    pub group_id: String,
    pub label: String,
    pub points: f64,
    pub daily_limit: Option<i64>,
    pub sort_order: i64,
    pub today_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitGroup {
    pub id: String,
    pub name: String,
    pub mode: String, // "counter" | "tiered"
    pub section_id: Option<String>,
    pub is_archived: bool,
    pub sort_order: i64,
    pub options: Vec<HabitOption>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitOptionInput {
    pub id: Option<String>,
    pub label: String,
    pub points: f64,
    pub daily_limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitGroupInput {
    pub id: Option<String>,
    pub name: String,
    pub mode: String,
    pub section_id: Option<String>,
    pub is_archived: Option<bool>,
    pub options: Vec<HabitOptionInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitBundleItem {
    pub group_id: String,
    pub option_id: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitBundle {
    pub id: String,
    pub name: String,
    pub items: Vec<HabitBundleItem>,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitLog {
    pub id: String,
    pub log_date: String,
    pub group_id: String,
    pub group_name: String,
    pub option_id: String,
    pub option_label: String,
    pub count: i64,
    pub points_delta: f64,
    pub note: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitCheckinResult {
    pub applied_delta: f64,
    pub coin_balance: f64,
    pub today_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RewardItem {
    pub id: String,
    pub name: String,
    pub cost_points: f64,
    pub limit_type: String, // "unlimited" | "window"
    pub window_days: Option<i64>,
    pub max_redeem_in_window: Option<i64>,
    pub sort_order: i64,
    pub redeemed_in_window: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RewardInput {
    pub id: Option<String>,
    pub name: String,
    pub cost_points: f64,
    pub limit_type: String,
    pub window_days: Option<i64>,
    pub max_redeem_in_window: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RedemptionLog {
    pub id: String,
    pub reward_id: String,
    pub reward_name_snapshot: String,
    pub cost_points: f64,
    pub redeemed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoinLedgerEntry {
    pub id: String,
    pub source_type: String,
    pub source_id: String,
    pub raw_delta: f64,
    pub applied_delta: f64,
    pub note: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentInfo {
    pub id: String,
    pub rel_path: String,
    pub abs_path: String,
    pub mime_type: String,
    pub sha256: String,
    pub size_bytes: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickNote {
    pub id: String,
    pub content_md: String,
    pub attachment_ids: Vec<String>,
    pub section_id: Option<String>,
    pub review_stage: i64,
    pub next_review_date: Option<String>,
    pub review_muted: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyJournal {
    pub id: String,
    pub entry_date: String,
    pub content_md: String,
    pub ai_assisted: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EbbinghausItem {
    pub kind: String, // "note" | "journal"
    pub id: String,
    pub source_date: String,
    pub stage_label: String,
    pub review_stage: i64,
    pub content_md: String,
    pub attachment_ids: Vec<String>,
    pub section_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionAchievement {
    pub section_id: String,
    pub section_name: String,
    pub color: String,
    pub unit: String,
    pub completed_tasks: i64,
    pub total_minutes: i64,
    pub habit_checkins: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeatmapDay {
    pub date: String,
    pub completed_count: i64,
    pub core_completed: i64,
    pub core_total: i64,
    pub feeling: Option<String>,
    pub excused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComfortBucket {
    pub label: String,
    pub days_count: i64,
    pub avg_completion_rate: f64,
    pub comfortable_rate: f64,
    pub strained_rate: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklySeason {
    pub id: String,
    pub week_start: String,
    pub target_core_tasks: i64,
    pub completed_core_tasks: i64,
    pub bonus_coins: f64,
    pub claimed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiReviewRecord {
    pub id: String,
    pub period_type: String,
    pub period_key: String,
    pub content_md: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InsightsOverview {
    pub coin_balance: f64,
    pub total_tasks_completed: i64,
    pub total_minutes_invested: i64,
    pub current_streak_days: i64,
    pub longest_streak_days: i64,
    pub section_achievements: Vec<SectionAchievement>,
    pub heatmap: Vec<HeatmapDay>,
    pub comfort_zone: Vec<ComfortBucket>,
    pub weekly_season: WeeklySeason,
    pub ai_reviews: Vec<AiReviewRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPlanProposalTask {
    pub section_name: String,
    pub title: String,
    pub tier: String,
    pub est_minutes: i64,
    pub points: f64,
    #[serde(default)]
    pub steps: Vec<PlaybookStep>,
    pub goal_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPlanProposal {
    pub id: String,
    pub label: String,
    pub rationale: String,
    pub estimated_minutes: i64,
    pub tasks: Vec<AiPlanProposalTask>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPlanResponse {
    pub calibration_note: Option<String>,
    pub proposals: Vec<AiPlanProposal>,
    pub memory_suggestion: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiHabitMatch {
    pub group_id: String,
    pub group_name: String,
    pub option_id: String,
    pub option_label: String,
    pub count: i64,
    pub points_delta: f64,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiHabitBatchResponse {
    pub matches: Vec<AiHabitMatch>,
    pub unmatched_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportBundleV2 {
    pub version: String,
    pub exported_at: String,
    pub app_settings: AppSettings,
    pub user_context_profile: String,
    pub sections: Vec<Section>,
    pub goals: Vec<Goal>,
    pub day_plans: Vec<DayPlan>,
    pub tasks: Vec<TaskItem>,
    pub habit_groups: Vec<HabitGroup>,
    pub habit_bundles: Vec<HabitBundle>,
    pub habit_logs: Vec<HabitLog>,
    pub rewards: Vec<RewardItem>,
    pub redemptions: Vec<RedemptionLog>,
    pub coin_ledger: Vec<CoinLedgerEntry>,
    pub quick_notes: Vec<QuickNote>,
    pub daily_journals: Vec<DailyJournal>,
    pub weekly_seasons: Vec<WeeklySeason>,
    pub ai_reviews: Vec<AiReviewRecord>,
}
