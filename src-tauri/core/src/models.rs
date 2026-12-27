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
    /// Focus-time capacity per weekday (Mon..Sun) in minutes.
    #[serde(default = "default_capacity")]
    pub capacity_minutes: Vec<i64>,
    /// Daily time budget reserved for spaced reviews.
    #[serde(default = "default_review_budget")]
    pub review_budget_minutes: i64,
    /// Let the scheduler lay out each new day automatically from routines.
    #[serde(default = "default_true")]
    pub auto_plan: bool,
    /// Ask the AI for a short morning brief when a new day starts.
    #[serde(default = "default_true")]
    pub auto_brief: bool,
    /// Let the AI distill patterns into long-term memory when a day is wrapped.
    #[serde(default = "default_true")]
    pub auto_reflect: bool,
    /// 0 = off, 1 = normal, 2 = lots of confetti and sticker drops.
    #[serde(default = "default_surprise")]
    pub surprise_level: i64,
    #[serde(default = "default_mascot_name")]
    pub mascot_name: String,
    /// "roommates" = シーナ and ミミ at their window, with short Japanese lines; "mochi" = just the rice cake.
    #[serde(default = "default_companion_style")]
    pub companion_style: String,
    /// Singer or song the window's music button looks up; empty hides the button.
    #[serde(default = "default_music_query")]
    pub music_query: String,
    /// Sound effects, 0 (off) to 100.
    #[serde(default = "default_sound_volume")]
    pub sound_volume: i64,
    /// Who stands on the desktop: "both", "sheena", "mimi" or "off". Only the desktop app shows them.
    #[serde(default = "default_desktop_pet")]
    pub desktop_pet: String,
    /// 鹿乃 as a model ("3d") or as a drawing ("2d"), in the main window and on the desktop.
    #[serde(default = "default_home_figure")]
    pub home_figure: String,
    #[serde(default = "default_pet_figure")]
    pub pet_figure: String,
    /// The same for couples that come as models.
    #[serde(default = "default_pet_figure")]
    pub home_pair_figure: String,
    #[serde(default = "default_pet_figure")]
    pub pet_pair_figure: String,
    /// Opt in to using the quick model for occasional unsolicited dialogue.
    #[serde(default)]
    pub pet_ai_lines: bool,
    /// How often they speak up on their own: "lively", "normal" or "quiet" (never).
    #[serde(default = "default_pet_chatter")]
    pub pet_chatter: String,
    /// Desktop pet scale multiplier (0.55–1.5, default 1.0).
    #[serde(default = "default_pet_scale")]
    pub pet_scale: f64,
    /// When recent days finish well under plan, size the day to what actually gets done.
    #[serde(default = "default_true")]
    pub adaptive_capacity: bool,
    /// Local hour at which a new day starts (0–6). Late nights before it still count as yesterday.
    #[serde(default = "default_day_start_hour")]
    pub day_start_hour: i64,
}

fn default_day_start_hour() -> i64 {
    4
}

fn default_capacity() -> Vec<i64> {
    vec![540; 7]
}
fn default_review_budget() -> i64 {
    30
}
fn default_true() -> bool {
    true
}
fn default_surprise() -> i64 {
    1
}
fn default_mascot_name() -> String {
    "鹿乃".to_string()
}
fn default_companion_style() -> String {
    "roommates".to_string()
}
fn default_sound_volume() -> i64 {
    45
}
fn default_desktop_pet() -> String {
    "both".to_string()
}
fn default_home_figure() -> String {
    "3d".to_string()
}
fn default_pet_figure() -> String {
    "2d".to_string()
}
fn default_pet_chatter() -> String {
    "normal".to_string()
}
fn default_pet_scale() -> f64 {
    1.0
}
fn default_music_query() -> String {
    "鹿乃".to_string()
}

impl AppSettings {
    /// Focus capacity (minutes) for a weekday where 1 = Monday .. 7 = Sunday.
    pub fn capacity_for_weekday(&self, weekday_1_based: u32) -> i64 {
        let idx = (weekday_1_based.clamp(1, 7) - 1) as usize;
        self.capacity_minutes
            .get(idx)
            .copied()
            .unwrap_or(540)
            .clamp(0, 24 * 60)
    }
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
            capacity_minutes: default_capacity(),
            review_budget_minutes: default_review_budget(),
            auto_plan: true,
            auto_brief: true,
            auto_reflect: true,
            surprise_level: default_surprise(),
            mascot_name: default_mascot_name(),
            companion_style: default_companion_style(),
            music_query: default_music_query(),
            sound_volume: default_sound_volume(),
            desktop_pet: default_desktop_pet(),
            home_figure: default_home_figure(),
            pet_figure: default_pet_figure(),
            home_pair_figure: default_pet_figure(),
            pet_pair_figure: default_pet_figure(),
            pet_ai_lines: false,
            pet_chatter: default_pet_chatter(),
            pet_scale: default_pet_scale(),
            adaptive_capacity: true,
            day_start_hour: default_day_start_hour(),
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
    /// Legacy single-model field (v2). Kept so old configs still load.
    #[serde(default = "default_ai_model")]
    pub model: String,
    /// Named model profiles. A profile with an empty base_url/api_key falls back to the fields above.
    #[serde(default = "default_profiles")]
    pub profiles: Vec<ModelProfile>,
    /// purpose -> profile id. Missing purposes use the built-in routing table.
    #[serde(default)]
    pub routing: std::collections::BTreeMap<String, String>,
}

fn default_ai_base_url() -> String {
    "https://api.deepseek.com".to_string()
}
fn default_ai_model() -> String {
    "deepseek-flash".to_string()
}

/// One callable model. `provider` selects the wire protocol; today only
/// "openai_compat" exists, which covers DeepSeek and most other vendors.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelProfile {
    pub id: String,
    pub label: String,
    #[serde(default = "default_provider_kind")]
    pub provider: String,
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub api_key: String,
    pub model: String,
    /// Enable the model's thinking / reasoning mode.
    #[serde(default)]
    pub thinking: bool,
    /// "low" | "high" | "max" (DeepSeek reasoning_effort).
    #[serde(default = "default_effort")]
    pub effort: String,
    #[serde(default)]
    pub temperature: Option<f32>,
}

fn default_provider_kind() -> String {
    "openai_compat".to_string()
}
fn default_effort() -> String {
    "high".to_string()
}

pub fn default_profiles() -> Vec<ModelProfile> {
    vec![
        ModelProfile {
            id: "flash".into(),
            label: "DeepSeek Flash · 快速".into(),
            provider: default_provider_kind(),
            base_url: String::new(),
            api_key: String::new(),
            model: "deepseek-flash".into(),
            thinking: false,
            effort: "low".into(),
            temperature: Some(0.4),
        },
        ModelProfile {
            id: "pro".into(),
            label: "DeepSeek V4 Pro · 深度规划".into(),
            provider: default_provider_kind(),
            base_url: String::new(),
            api_key: String::new(),
            model: "deepseek-v4-pro".into(),
            thinking: true,
            effort: "high".into(),
            temperature: None,
        },
    ]
}

impl Default for AiConfig {
    fn default() -> Self {
        Self {
            base_url: default_ai_base_url(),
            api_key: String::new(),
            model: default_ai_model(),
            profiles: default_profiles(),
            routing: Default::default(),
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
    /// Scheduling rules. An empty spec (cadence = flexible) means "template only".
    #[serde(default)]
    pub spec: RoutineSpec,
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
    /// None keeps the stored spec untouched on update.
    #[serde(default)]
    pub spec: Option<RoutineSpec>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayPlan {
    pub id: String,
    pub plan_date: String,
    #[serde(default)]
    pub capacity_minutes: Option<i64>,
    #[serde(default)]
    pub auto_planned_at: Option<String>,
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
    pub tier: String, // "core" | "routine" | "bonus" | "review"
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
    /// Inclusive last day of a multi-day window. None = single-day task.
    #[serde(default)]
    pub due_date: Option<String>,
    /// Sum of logged minutes (timer, completion, manual). None = nothing logged yet.
    #[serde(default)]
    pub actual_minutes: Option<i64>,
    /// "manual" | "auto" (scheduler) | "agent" | "review"
    #[serde(default = "default_task_source")]
    pub source: String,
    #[serde(default)]
    pub auto_key: Option<String>,
    #[serde(default)]
    pub review_item_id: Option<String>,
    /// "focus" (needs a desk) | "fragment" (commute / phone time)
    #[serde(default = "default_slot")]
    pub slot: String,
    /// The user edited an auto task; the scheduler leaves it alone afterwards.
    #[serde(default)]
    pub user_touched: bool,
    /// Local date the task was completed on.
    #[serde(default)]
    pub done_date: Option<String>,
    /// Free-form extras: curriculum key, variant, reasons from the scheduler...
    #[serde(default)]
    pub meta: serde_json::Value,
}

pub fn default_task_source() -> String {
    "manual".to_string()
}
pub fn default_slot() -> String {
    "focus".to_string()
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
    #[serde(default)]
    pub due_date: Option<String>,
    #[serde(default)]
    pub slot: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub meta: Option<serde_json::Value>,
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
    #[serde(default)]
    pub effort: DailyEffort,
    #[serde(default)]
    pub brief: Option<DayBrief>,
    #[serde(default)]
    pub week_budgets: Vec<BudgetStatus>,
    #[serde(default)]
    pub capacity_minutes: i64,
    /// Due review items that did not fit into today's review budget.
    #[serde(default)]
    pub review_backlog: i64,
    #[serde(default)]
    pub sticker_count: i64,
    /// Sessions the scheduler left out today (pull-back candidates).
    #[serde(default)]
    pub deferred_items: Vec<DraftItem>,
    #[serde(default)]
    pub load_note: Option<String>,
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
    #[serde(default)]
    pub review_item: Option<ReviewItem>,
    #[serde(default)]
    pub sticker: Option<Sticker>,
    #[serde(default)]
    pub all_core_done: bool,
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
    // v3 additions (absent in v2 backups → empty)
    #[serde(default)]
    pub time_logs: Vec<TimeLog>,
    #[serde(default)]
    pub routine_weeks: Vec<RoutineWeek>,
    #[serde(default)]
    pub review_items: Vec<ReviewItem>,
    #[serde(default)]
    pub memories: Vec<Memory>,
    #[serde(default)]
    pub stickers: Vec<Sticker>,
    #[serde(default)]
    pub day_briefs: Vec<DayBrief>,
}


// ═══════════════════════════════════════════════════════════════════════
// v3: routines, budgets, time logs, reviews, memory, agent, surprises
// ═══════════════════════════════════════════════════════════════════════

/// How often a routine wants time.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Cadence {
    /// Every day.
    Daily,
    /// Only on these weekdays (1 = Mon .. 7 = Sun).
    Weekdays { days: Vec<u8> },
    /// A weekly minute budget the scheduler spreads over the week.
    WeeklyBudget,
    /// A session every `min`..`max` days (scheduled as a flexible window task).
    EveryNDays { min: i64, max: i64 },
    /// Never auto-scheduled: an "if I have time" pool item or a template.
    #[default]
    Flexible,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct WeekdayVariant {
    pub days: Vec<u8>,
    pub title: String,
    pub est_minutes: Option<i64>,
    pub steps: Vec<String>,
    pub detail: String,
}

/// The "low energy" version of a routine (keeps the streak alive).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct LiteVariant {
    pub title: String,
    pub est_minutes: i64,
    pub steps: Vec<String>,
}

/// A harder / different routine that can take over this routine's time.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Substitute {
    pub goal_id: String,
    pub title: String,
    /// minutes of substitute per minute of this routine (harder work → < 1).
    pub ratio: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CurriculumItem {
    pub key: String,
    pub title: String,
    pub detail: String,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub est_minutes: Option<i64>,
}

/// Ordered content a routine walks through.
/// mode: "sequence" (next undone item) | "dated" (items with date windows,
/// overdue first) | "cycle" (rotate items by week/day) | "counter" (template
/// with an auto-incrementing number, optional parts per number).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Curriculum {
    pub mode: String,
    pub items: Vec<CurriculumItem>,
    pub done_keys: Vec<String>,
    /// "week" | "day" (for cycle mode)
    pub cycle_unit: String,
    pub anchor_date: Option<String>,
    /// e.g. "第{n}课 · 视频{p}/4"
    pub counter_template: String,
    pub counter_next: i64,
    pub counter_parts: i64,
    pub counter_part_next: i64,
    /// Multiple videos can be scheduled together while progress stays per video.
    pub parts_per_session: i64,
    pub counter_max: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PromptSnippet {
    pub label: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ReviewPolicy {
    pub enabled: bool,
    /// Fixed minutes per review; None = derived from the task's own time.
    pub minutes: Option<i64>,
    /// What to do when reviewing (shown on the review card).
    pub hint: String,
}

/// Everything the scheduler and the budget ledger need to know about a routine.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RoutineSpec {
    pub cadence: Cadence,
    /// Per-session range; the scheduler shrinks toward min / grows toward max.
    pub min_minutes: Option<i64>,
    pub max_minutes: Option<i64>,
    pub weekly_budget_minutes: Option<i64>,
    /// Never plan less than this per week (so a routine never vanishes).
    pub weekly_floor_minutes: Option<i64>,
    pub session_min_minutes: Option<i64>,
    pub session_max_minutes: Option<i64>,
    pub preferred_weekdays: Vec<u8>,
    pub variants: Vec<WeekdayVariant>,
    pub lite: Option<LiteVariant>,
    /// 1 = passive / comfortable (listening to a class), 2 = normal, 3 = active / tiring.
    pub effort: u8,
    /// 1..5, 5 = most important.
    pub priority: u8,
    /// "focus" | "fragment"
    pub slot: String,
    pub substitutes: Vec<Substitute>,
    pub curriculum: Option<Curriculum>,
    pub prompts: Vec<PromptSnippet>,
    pub review: ReviewPolicy,
    pub paused_until: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub tags: Vec<String>,
    pub detail: String,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyEffort {
    /// Includes reviews. Fragment and optional work have their own totals.
    pub focus: i64,
    pub fragment: i64,
    pub review: i64,
    pub bonus: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeLog {
    pub id: String,
    pub log_date: String,
    pub goal_id: Option<String>,
    pub section_id: Option<String>,
    pub task_id: Option<String>,
    pub minutes: i64,
    pub note: Option<String>,
    /// "complete" | "timer" | "manual" | "agent"
    pub source: String,
    pub created_at: String,
}

/// One routine's weekly ledger row (persisted when a week is first planned).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineWeek {
    pub id: String,
    pub goal_id: String,
    pub week_start: String,
    pub base_minutes: i64,
    /// Balance carried in: > 0 = ahead (over-delivered earlier), < 0 = behind.
    pub carry_in_minutes: i64,
    pub target_minutes: i64,
    /// "normal" | "reduced" | "boosted" | "paused" | "substituted"
    pub status: String,
    pub reason: String,
    /// "system" | "agent" | "user"
    pub decided_by: String,
    pub created_at: String,
    pub updated_at: String,
}

/// Live view of a budgeted routine for a week.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetStatus {
    pub goal_id: String,
    pub title: String,
    pub section_id: String,
    pub week_start: String,
    pub base_minutes: i64,
    pub floor_minutes: i64,
    pub carry_in_minutes: i64,
    pub target_minutes: i64,
    pub actual_minutes: i64,
    pub remaining_minutes: i64,
    #[serde(default)]
    pub unit_progress: Option<String>,
    pub status: String,
    pub reason: String,
    pub decided_by: String,
    pub effort: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeekBudgetOverview {
    pub week_start: String,
    pub items: Vec<BudgetStatus>,
    /// Completion rate (0..1) of planned core/routine minutes in the previous week.
    pub prev_week_completion: Option<f64>,
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewItem {
    pub id: String,
    pub title: String,
    pub content_md: String,
    pub hint: String,
    pub source_task_id: Option<String>,
    pub goal_id: Option<String>,
    pub section_id: Option<String>,
    pub base_minutes: i64,
    #[serde(default)]
    pub fixed_minutes: Option<i64>,
    pub stage: i64,
    pub ease: f64,
    pub interval_days: i64,
    pub next_due_date: Option<String>,
    pub last_reviewed_date: Option<String>,
    pub lapses: i64,
    /// "active" | "graduated" | "muted"
    pub status: String,
    pub created_date: String,
    pub suggested_minutes: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewQueue {
    pub date: String,
    pub due: Vec<ReviewItem>,
    pub upcoming: Vec<ReviewItem>,
    pub total_active: i64,
}

/// One proposed line of a day plan, with the reason the scheduler picked it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftItem {
    pub auto_key: String,
    pub goal_id: Option<String>,
    pub review_item_id: Option<String>,
    pub section_id: String,
    pub title: String,
    pub tier: String,
    pub est_minutes: i64,
    pub slot: String,
    pub steps: Vec<PlaybookStep>,
    pub due_date: Option<String>,
    pub reason: String,
    /// Minutes this item consumes from *today's* capacity (multi-day windows count a share).
    pub day_share_minutes: i64,
    pub min_minutes: Option<i64>,
    pub max_minutes: Option<i64>,
    pub priority: u8,
    pub meta: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayPlanDraft {
    pub date: String,
    pub items: Vec<DraftItem>,
    pub capacity_minutes: i64,
    pub focus_minutes: i64,
    pub fragment_minutes: i64,
    /// Minutes already committed by tasks that are not scheduler-owned.
    pub fixed_focus_minutes: i64,
    pub energy: String,
    pub notes: Vec<String>,
    pub skipped: Vec<String>,
    pub review_backlog: i64,
    /// Routine sessions that did not fit today. Not created as tasks; the UI can pull one back.
    #[serde(default)]
    pub deferred: Vec<DraftItem>,
    /// How today's capacity was sized when it was calibrated to recent throughput.
    #[serde(default)]
    pub load_note: Option<String>,
    /// Capacity was chosen by hand (调整今天) rather than derived.
    #[serde(default)]
    pub capacity_manual: bool,
}

/// Recent planned-vs-done focus minutes, used to size days realistically.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Throughput {
    pub days: i64,
    pub avg_done_minutes: i64,
    pub avg_planned_minutes: i64,
    pub completion: f64,
}

/// What the user's own records show about how they work.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Portrait {
    /// Days with any record in the last four weeks, not counting today.
    pub active_days: i64,
    pub last_active: Option<String>,
    /// Full days without a record since then.
    pub idle_days: i64,
    pub facts: Vec<PortraitFact>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortraitFact {
    pub key: String,
    pub text: String,
    /// The records behind it.
    pub basis: String,
}

/// How a routine has actually gone over the last two weeks.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineHealth {
    pub goal_id: String,
    pub title: String,
    pub planned: i64,
    pub done: i64,
    pub dropped_streak: i64,
    pub last_done: Option<String>,
    /// "ok" | "slipping" | "stalled"
    pub status: String,
}

/// When a course will be finished at its real pace.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineForecast {
    pub goal_id: String,
    pub title: String,
    pub total: i64,
    pub left: i64,
    /// Sessions the plan had for it lately, and the units finished in that time.
    pub slots: i64,
    pub units: i64,
    /// False while there is too little to go by: `finish` then assumes no session is missed.
    pub known: bool,
    /// None = never, at this pace.
    pub finish: Option<String>,
    /// The end date or the wished-for finish, whichever comes first.
    pub target: Option<String>,
    /// Units that would still be open on the target day.
    pub unfinished: i64,
    /// "late" | "tight" | "ok" | "open" (no target)
    pub status: String,
    /// Ways out when it is late.
    pub options: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyDraftResult {
    pub created: i64,
    pub updated: i64,
    pub removed: i64,
    pub kept: i64,
    pub draft: DayPlanDraft,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Memory {
    pub id: String,
    /// "preference" | "fact" | "pattern" | "goal" | "constraint"
    pub kind: String,
    pub content: String,
    pub importance: i64,
    pub pinned: bool,
    /// "user" | "chat" | "reflection" | "preset"
    pub source: String,
    pub use_count: i64,
    pub last_used_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryInput {
    pub id: Option<String>,
    pub kind: String,
    pub content: String,
    pub importance: Option<i64>,
    pub pinned: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sticker {
    pub id: String,
    pub sticker_key: String,
    pub emoji: String,
    pub name: String,
    /// "common" | "rare" | "legendary"
    pub rarity: String,
    pub reason: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionItem {
    pub key: String,
    pub name: String,
    pub blurb: String,
    pub cost: f64,
    /// Bond level needed before it can be bought.
    pub level: i64,
    pub owned: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionState {
    pub outfits: Vec<CompanionItem>,
    /// Who can keep the user company, and the key of the couple that does.
    pub couples: Vec<CompanionItem>,
    pub couple: String,
    /// An outfit key, or "auto" to dress by hour and season.
    pub wearing: String,
    pub bond_points: i64,
    pub bond_level: i64,
    /// Points at which the current level began, and at which the next one starts (none at the top).
    pub level_start: i64,
    pub next_level: Option<i64>,
    pub coin_balance: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayBrief {
    pub plan_date: String,
    pub content_md: String,
    /// mascot mood hint: "happy" | "focused" | "worried" | "sleepy" | "celebrate"
    pub mood: String,
    /// "ai" | "local"
    pub source: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentThread {
    pub id: String,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
}

/// A persisted chat message (user / assistant / tool).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentMessageRecord {
    pub id: String,
    pub thread_id: String,
    pub run_id: Option<String>,
    pub role: String,
    pub content: String,
    #[serde(default)]
    pub reasoning: Option<String>,
    #[serde(default)]
    pub tool_calls: Vec<AgentToolCallRecord>,
    #[serde(default)]
    pub tool_call_id: Option<String>,
    #[serde(default)]
    pub tool_name: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AgentToolCallRecord {
    pub id: String,
    pub name: String,
    pub arguments: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentActionSummary {
    pub tool: String,
    pub summary: String,
    pub ok: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentRunRecord {
    pub id: String,
    pub thread_id: Option<String>,
    pub purpose: String,
    pub model: String,
    /// "running" | "done" | "error" | "undone"
    pub status: String,
    pub final_message: String,
    pub actions: Vec<AgentActionSummary>,
    pub undoable: bool,
    pub tokens_in: i64,
    pub tokens_out: i64,
    /// Input tokens served from the provider's prompt cache (DeepSeek: billed at ~1/10).
    #[serde(default)]
    pub tokens_cached: i64,
    pub error: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Streamed to the UI while the agent works.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AgentEvent {
    #[serde(rename_all = "camelCase")]
    RunStarted { run_id: String, thread_id: Option<String>, purpose: String, model: String },
    /// A model call begins (or starts over): partial output shown so far is obsolete.
    #[serde(rename_all = "camelCase")]
    StepStarted { run_id: String },
    /// The next piece of the reply being generated.
    #[serde(rename_all = "camelCase")]
    Delta { run_id: String, text: String, reasoning: String },
    #[serde(rename_all = "camelCase")]
    Thinking { run_id: String, text: String },
    #[serde(rename_all = "camelCase")]
    AssistantMessage { run_id: String, content: String },
    #[serde(rename_all = "camelCase")]
    ToolCall { run_id: String, call_id: String, name: String, arguments: String },
    #[serde(rename_all = "camelCase")]
    ToolResult { run_id: String, call_id: String, name: String, ok: bool, summary: String, changed: bool },
    #[serde(rename_all = "camelCase")]
    Finished { run: AgentRunRecord },
    #[serde(rename_all = "camelCase")]
    Failed { run_id: String, message: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoResult {
    pub run_id: String,
    pub applied: bool,
    pub skipped_conflicts: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetImportResult {
    pub created_routines: i64,
    pub updated_routines: i64,
    pub created_sections: i64,
    pub memories_added: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ActiveFocusTimer {
    pub task_id: String,
    pub title: String,
    pub started_at: i64,
    pub accumulated_ms: i64,
    #[serde(default)]
    pub elapsed_by_day: std::collections::BTreeMap<String, i64>,
    #[serde(default)]
    pub review_item_id: Option<String>,
    #[serde(default)]
    pub part_count: Option<i64>,
}

pub const DEFAULT_AGENT_PERSONA: &str = "自然、靠谱、懂分寸的长期学习搭档。像熟悉彼此节奏的朋友聊天：短句、直奔重点，偶尔轻松接一句梗，但不堆砌「呀/啦/～」客服腔，不说教，不机械复述工具输出。状态疲惫时给轻量选项不施压，状态好时干脆推进。始终用中文。";

/// Persistent self-state for the agent: stable persona anchor + short-term working notes
/// (open loops, cross-day follow-ups) maintained across days and threads.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentState {
    pub persona: String,
    pub working_notes: String,
    pub updated_at: String,
}

impl Default for AgentState {
    fn default() -> Self {
        Self {
            persona: DEFAULT_AGENT_PERSONA.to_string(),
            working_notes: String::new(),
            updated_at: String::new(),
        }
    }
}
