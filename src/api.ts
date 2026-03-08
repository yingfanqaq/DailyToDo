import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  DailyJournalEntry,
  DailyJournalReviewItem,
  DashboardSummary,
  DailyResetResult,
  DailyTask,
  Habit,
  HabitCheckinResult,
  HabitHistoryItem,
  ListLayoutConfig,
  OverlayState,
  PauseDayResult,
  QuickNote,
  RedemptionLog,
  RedeemResult,
  RewardItem,
  ShortcutBinding,
  TaskPenaltyHistoryItem,
  TaskTemplate,
  ThemeConfig
} from "./types";

export const api = {
  runDailyReset: (forDate?: string) =>
    invoke<DailyResetResult>("run_daily_reset", { forDate }),
  pauseTaskDay: (forDate?: string) =>
    invoke<PauseDayResult>("pause_task_day", { forDate }),
  isTaskDayPaused: (forDate?: string) =>
    invoke<boolean>("is_task_day_paused_cmd", { forDate }),

  getDashboardSummary: (date?: string) =>
    invoke<DashboardSummary>("get_dashboard_summary", { date }),

  getListLayoutConfig: () => invoke<ListLayoutConfig>("get_list_layout_config"),
  saveListLayoutConfig: (input: ListLayoutConfig) =>
    invoke<ListLayoutConfig>("save_list_layout_config", { input }),

  getPointsBalance: () => invoke<number>("get_points_balance"),

  listHabits: () => invoke<Habit[]>("list_habits"),
  listHabitHistory: (query?: string, limit = 200) =>
    invoke<HabitHistoryItem[]>("list_habit_history", { query, limit }),
  createHabit: (input: { name: string; pointsPerCheckin: number; dailyLimitCount: number | null }) =>
    invoke<Habit>("create_habit", { input }),
  updateHabit: (input: {
    id: string;
    name: string;
    pointsPerCheckin: number;
    dailyLimitCount: number | null;
    isArchived: boolean;
  }) => invoke<void>("update_habit", { input }),
  deleteHabit: (habitId: string) => invoke<void>("delete_habit", { habitId }),
  checkinHabit: (habitId: string, note?: string) =>
    invoke<HabitCheckinResult>("checkin_habit", { habitId, note }),

  listTaskTemplates: () => invoke<TaskTemplate[]>("list_task_templates"),
  createTaskTemplate: (input: {
    title: string;
    points: number;
    retentionMode: "expire_today" | "retain_k_days";
    retentionDaysOverride: number | null;
    isActive?: boolean;
  }) => invoke<TaskTemplate>("create_task_template", { input }),
  updateTaskTemplate: (input: {
    id: string;
    title: string;
    points: number;
    retentionMode: "expire_today" | "retain_k_days";
    retentionDaysOverride: number | null;
    isActive: boolean;
  }) => invoke<void>("update_task_template", { input }),
  deleteTaskTemplate: (templateId: string) =>
    invoke<void>("delete_task_template", { templateId }),

  createTask: (input: {
    title: string;
    points: number;
    sourceType?: "ad_hoc" | "template";
    retentionMode: "expire_today" | "retain_k_days";
    retentionDaysOverride: number | null;
  }) => invoke<DailyTask>("create_task", { input }),
  listTodayTasks: (date?: string) => invoke<DailyTask[]>("list_today_tasks", { date }),
  listTaskHistory: (limit = 50) => invoke<DailyTask[]>("list_task_history", { limit }),
  listTaskPenaltyHistory: (query?: string, limit = 120) =>
    invoke<TaskPenaltyHistoryItem[]>("list_task_penalty_history", { query, limit }),
  completeDailyTask: (taskId: string, note?: string) =>
    invoke<number>("complete_daily_task", { taskId, note }),
  updateDailyTask: (input: {
    id: string;
    title: string;
    points: number;
    retentionMode: "expire_today" | "retain_k_days";
    retentionDaysOverride: number | null;
  }) => invoke<void>("update_daily_task", { input }),
  deleteDailyTask: (taskId: string) => invoke<void>("delete_daily_task", { taskId }),
  cleanupExpiredTasks: (forDate?: string) => invoke<number>("cleanup_expired_tasks", { forDate }),

  listQuickNotes: (query?: string, limit = 200) =>
    invoke<QuickNote[]>("list_quick_notes", { query, limit }),
  createQuickNote: (input: { title: string; contentHtml: string; contentText: string }) =>
    invoke<QuickNote>("create_quick_note", { input }),
  updateQuickNote: (input: { id: string; title: string; contentHtml: string; contentText: string }) =>
    invoke<void>("update_quick_note", { input }),
  deleteQuickNote: (noteId: string) => invoke<void>("delete_quick_note", { noteId }),

  getTodayDailyJournalEntry: () =>
    invoke<DailyJournalEntry>("get_today_daily_journal_entry"),
  saveDailyJournalEntry: (input: { entryDate: string; contentHtml: string; contentText: string }) =>
    invoke<DailyJournalEntry>("save_daily_journal_entry", { input }),
  listDailyJournalReview: (forDate?: string) =>
    invoke<DailyJournalReviewItem[]>("list_daily_journal_review", { forDate }),
  listDailyJournalHistory: (query?: string, date?: string, limit = 240) =>
    invoke<DailyJournalEntry[]>("list_daily_journal_history", { query, date, limit }),

  listRewardItems: () => invoke<RewardItem[]>("list_reward_items"),
  createRewardItem: (input: {
    name: string;
    costPoints: number;
    limitType: "unlimited" | "window";
    windowDays: number | null;
    maxRedeemInWindow: number | null;
  }) => invoke<RewardItem>("create_reward_item", { input }),
  updateRewardItem: (input: {
    id: string;
    name: string;
    costPoints: number;
    limitType: "unlimited" | "window";
    windowDays: number | null;
    maxRedeemInWindow: number | null;
  }) => invoke<void>("update_reward_item", { input }),
  deleteRewardItem: (rewardId: string) => invoke<void>("delete_reward_item", { rewardId }),
  redeemReward: (rewardItemId: string) =>
    invoke<RedeemResult>("redeem_reward", { rewardItemId }),
  listRedemptionLogs: (limit = 30) =>
    invoke<RedemptionLog[]>("list_redemption_logs", { limit }),

  getSettings: () => invoke<AppSettings>("get_settings"),
  updateSettings: (input: {
    defaultRetentionDays?: number;
    historyRetentionDays?: number;
    pointsDebtFloor?: number;
    timezone?: string;
    missedTaskPenaltyRate?: number;
  }) => invoke<AppSettings>("update_settings", { input }),
  getLaunchOnLoginEnabled: () => invoke<boolean>("get_launch_on_login_enabled"),
  setLaunchOnLoginEnabled: (enabled: boolean) =>
    invoke<boolean>("set_launch_on_login_enabled", { enabled }),

  getOverlayState: () => invoke<OverlayState>("get_overlay_state"),
  updateOverlayState: (input: OverlayState) =>
    invoke<OverlayState>("update_overlay_state", { input }),
  enableOverlayWindow: () => invoke<OverlayState>("enable_overlay_window"),
  disableOverlayWindow: () => invoke<OverlayState>("disable_overlay_window"),
  saveWindowMetrics: () => invoke<void>("save_window_metrics"),

  getThemeConfig: () => invoke<ThemeConfig>("get_theme_config"),
  saveThemeConfig: (input: ThemeConfig) => invoke<ThemeConfig>("save_theme_config", { input }),
  resetThemeConfig: () => invoke<ThemeConfig>("reset_theme_config"),

  listShortcutBindings: () => invoke<ShortcutBinding[]>("list_shortcut_bindings"),
  saveShortcutBinding: (input: {
    actionId: string;
    scope: "in_app" | "global";
    accelerator: string;
    enabled: boolean;
  }) => invoke<ShortcutBinding>("save_shortcut_binding", { input }),
  resetShortcutBindings: () => invoke<ShortcutBinding[]>("reset_shortcut_bindings"),
  registerGlobalShortcuts: () => invoke<ShortcutBinding[]>("register_global_shortcuts"),

  exportData: () => invoke<string>("export_data"),
  importData: (jsonPayload: string, mode: "replace" | "merge") =>
    invoke<void>("import_data", { input: { jsonPayload, mode } })
};
