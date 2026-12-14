import { invoke } from "@tauri-apps/api/core";
import type { DataClient } from "./client";

export const tauriClient: DataClient = {
  getSettings: () => invoke("get_settings"),
  saveSettings: (input) => invoke("save_settings", { input }),
  getAiConfig: () => invoke("get_ai_config_cmd"),
  saveAiConfig: (input) => invoke("save_ai_config_cmd", { input }),
  testAiConnection: () => invoke("test_ai_connection"),
  getUserProfile: () => invoke("get_user_profile"),
  saveUserProfile: (profile) => invoke("save_user_profile", { profile }),
  listShortcuts: () => invoke("list_shortcuts"),
  saveShortcuts: (bindings) => invoke("save_shortcuts", { bindings }),
  getOverlayState: () => invoke("get_overlay_state_cmd"),
  toggleOverlay: (enabled) => invoke("toggle_overlay_cmd", { enabled }),
  updateOverlay: (input) => invoke("update_overlay_cmd", { input }),
  saveWindowMetrics: () => invoke("save_window_metrics_cmd"),
  getLaunchOnLogin: () => invoke("get_launch_on_login"),
  setLaunchOnLogin: (enabled) => invoke("set_launch_on_login", { enabled }),

  listSections: (includeArchived) => invoke("list_sections_cmd", { includeArchived }),
  upsertSection: (input) => invoke("upsert_section_cmd", { input }),
  deleteSection: (id) => invoke("delete_section_cmd", { id }),
  reorderSections: (orderedIds) => invoke("reorder_sections_cmd", { orderedIds }),

  listGoals: (includeArchived) => invoke("list_goals_cmd", { includeArchived }),
  upsertGoal: (input) => invoke("upsert_goal_cmd", { input }),
  deleteGoal: (id) => invoke("delete_goal_cmd", { id }),
  syncTaskStepsToGoal: (taskId) => invoke("sync_task_steps_to_goal_cmd", { taskId }),

  getDayPlan: (date) => invoke("get_day_plan_cmd", { date }),
  getDayMarkdown: (date) => invoke("get_day_markdown_cmd", { date }),
  applyDayMarkdown: (date, markdown) => invoke("apply_day_markdown_cmd", { date, markdown }),
  upsertTask: (input) => invoke("upsert_task_cmd", { input }),
  toggleTaskComplete: (taskId, done, note) =>
    invoke("toggle_task_complete_cmd", { taskId, done, note }),
  toggleTaskStep: (taskId, stepId, done) =>
    invoke("toggle_task_step_cmd", { taskId, stepId, done }),
  deleteTask: (taskId) => invoke("delete_task_cmd", { taskId }),
  deferOrDropTask: (taskId, action, targetDate, reason) =>
    invoke("defer_or_drop_task_cmd", { taskId, action, targetDate, reason }),
  lockDayPlan: (date, stakeCoins) => invoke("lock_day_plan_cmd", { date, stakeCoins }),
  setDayFeeling: (date, feeling, wrapDay) =>
    invoke("set_day_feeling_cmd", { date, feeling, wrapDay }),
  markDayDisruption: (date, reason, useExcuseShield, deferPendingToTomorrow) =>
    invoke("mark_day_disruption_cmd", {
      date,
      reason,
      useExcuseShield,
      deferPendingToTomorrow
    }),

  listHabitGroups: (date, includeArchived) =>
    invoke("list_habit_groups_cmd", { date, includeArchived }),
  upsertHabitGroup: (input) => invoke("upsert_habit_group_cmd", { input }),
  deleteHabitGroup: (id) => invoke("delete_habit_group_cmd", { id }),
  logHabitDelta: (groupId, optionId, deltaCount, date, note) =>
    invoke("log_habit_delta_cmd", { groupId, optionId, deltaCount, date, note }),
  listHabitBundles: () => invoke("list_habit_bundles_cmd"),
  upsertHabitBundle: (id, name, items) => invoke("upsert_habit_bundle_cmd", { id, name, items }),
  deleteHabitBundle: (id) => invoke("delete_habit_bundle_cmd", { id }),
  executeHabitBatch: (items, date, note) =>
    invoke("execute_habit_batch_cmd", { items, date, note }),
  listHabitLogs: (limit) => invoke("list_habit_logs_cmd", { limit }),

  listRewards: () => invoke("list_rewards_cmd"),
  upsertReward: (input) => invoke("upsert_reward_cmd", { input }),
  deleteReward: (id) => invoke("delete_reward_cmd", { id }),
  redeemReward: (rewardId) => invoke("redeem_reward_cmd", { rewardId }),
  listRedemptions: (limit) => invoke("list_redemptions_cmd", { limit }),
  getCoinBalance: () => invoke("get_coin_balance_cmd"),
  listCoinLedger: (limit) => invoke("list_coin_ledger_cmd", { limit }),

  listQuickNotes: (query, sectionId, limit) =>
    invoke("list_quick_notes_cmd", { query, sectionId, limit }),
  createQuickNote: (contentMd, attachmentIds, sectionId) =>
    invoke("create_quick_note_cmd", { contentMd, attachmentIds, sectionId }),
  updateQuickNote: (id, contentMd, attachmentIds, sectionId) =>
    invoke("update_quick_note_cmd", { id, contentMd, attachmentIds, sectionId }),
  deleteQuickNote: (id) => invoke("delete_quick_note_cmd", { id }),
  advanceNoteReview: (id, mute) => invoke("advance_note_review_cmd", { id, mute }),
  listEbbinghausReview: (forDate) => invoke("list_ebbinghaus_review_cmd", { forDate }),
  getDailyJournal: (entryDate) => invoke("get_daily_journal_cmd", { entryDate }),
  saveDailyJournal: (entryDate, contentMd, aiAssisted) =>
    invoke("save_daily_journal_cmd", { entryDate, contentMd, aiAssisted }),
  listDailyJournals: (limit) => invoke("list_daily_journals_cmd", { limit }),
  storeAttachment: (bytes, mimeType, fileName) =>
    invoke("store_attachment_cmd", { input: { bytes, mimeType, fileName } }),
  listAttachments: (ids) => invoke("list_attachments_cmd", { ids }),

  getInsightsOverview: () => invoke("get_insights_overview_cmd"),
  updateWeeklySeason: (targetCoreTasks, bonusCoins) =>
    invoke("update_weekly_season_cmd", { targetCoreTasks, bonusCoins }),
  claimWeeklySeasonBonus: () => invoke("claim_weekly_season_bonus_cmd"),
  exportDataV2: () => invoke("export_data_v2_cmd"),
  importDataV2: (jsonPayload) => invoke("import_data_v2_cmd", { jsonPayload }),

  aiProposeDayPlan: (planDate, mode, userPrompt) =>
    invoke("ai_propose_day_plan_cmd", { planDate, mode, userPrompt }),
  aiParseHabitBatch: (userText) => invoke("ai_parse_habit_batch_cmd", { userText }),
  aiDraftDailyJournal: (entryDate) => invoke("ai_draft_daily_journal_cmd", { entryDate }),
  aiGeneratePeriodReview: (periodType) => invoke("ai_generate_period_review_cmd", { periodType })
};

export const dataClient: DataClient = tauriClient;
