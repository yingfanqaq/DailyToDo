import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import type { AgentEvent, SyncEvent } from "../types";
import type { DataClient } from "./client";

export const tauriClient: DataClient = {
  getSettings: () => invoke("get_settings"),
  saveSettings: (input) => invoke("save_settings", { input }),
  getAiConfig: () => invoke("get_ai_config_cmd"),
  saveAiConfig: (input) => invoke("save_ai_config_cmd", { input }),
  testAiConnection: (input) => invoke("test_ai_connection", { input }),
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
  aiPetLines: (input) => invoke("ai_pet_lines_cmd", { input }),
  aiDraftDailyJournal: (entryDate) => invoke("ai_draft_daily_journal_cmd", { entryDate }),
  aiGeneratePeriodReview: (periodType) => invoke("ai_generate_period_review_cmd", { periodType }),

  ensureDayInitialized: (date, force) => invoke("ensure_day_initialized_cmd", { date, force }),
  previewDayPlan: (date, energy, capacityMinutes) =>
    invoke("preview_day_plan_cmd", { date, energy, capacityMinutes }),
  applyDayPlan: (date, energy, capacityMinutes) =>
    invoke("apply_day_plan_cmd", { date, energy, capacityMinutes }),
  pullDeferred: (date, autoKey) => invoke("pull_deferred_cmd", { date, autoKey }),
  routineHealth: () => invoke("routine_health_cmd"),
  listForecasts: () => invoke("list_forecasts_cmd"),
  completeTaskEx: (taskId, done, note, actualMinutes, makeReview, completedParts) =>
    invoke("complete_task_ex_cmd", { taskId, done, note, actualMinutes, makeReview, completedParts }),
  completeTaskGroup: (taskIds, done) => invoke("complete_task_group_cmd", { taskIds, done }),
  startFocus: (taskId) => invoke("start_focus_cmd", { taskId }),
  saveFocus: (taskId, minutesByDay) => invoke("save_focus_cmd", { taskId, minutesByDay }),
  getActiveTimer: () => invoke("get_active_timer_cmd"),
  setActiveTimer: (timer) => invoke("set_active_timer_cmd", { timer }),
  logTime: (input) => invoke("log_time_cmd", { input }),
  listTimeLogs: (start, end, goalId) => invoke("list_time_logs_cmd", { start, end, goalId }),
  deleteTimeLog: (id) => invoke("delete_time_log_cmd", { id }),
  weekBudget: (date) => invoke("week_budget_cmd", { date }),
  setWeekTarget: (goalId, date, targetMinutes, reason) =>
    invoke("set_week_target_cmd", { goalId, date, targetMinutes, reason }),
  pauseRoutine: (goalId, untilDate) => invoke("pause_routine_cmd", { goalId, untilDate }),
  importStudyPlan: () => invoke("import_study_plan_cmd"),

  reviewQueue: (date) => invoke("review_queue_cmd", { date }),
  listReviewItems: (includeInactive) => invoke("list_review_items_cmd", { includeInactive }),
  rateReview: (id, rating) => invoke("rate_review_cmd", { id, rating }),
  makeReviewFromTask: (taskId) => invoke("make_review_from_task_cmd", { taskId }),
  addReview: (title, contentMd, minutes, firstDue) =>
    invoke("add_review_cmd", { title, contentMd, minutes, firstDue }),
  updateReview: (id, title, contentMd, hint) => invoke("update_review_cmd", { id, title, contentMd, hint }),
  setReviewStatus: (id, status) => invoke("set_review_status_cmd", { id, status }),
  deleteReview: (id) => invoke("delete_review_cmd", { id }),

  listMemories: () => invoke("list_memories_cmd"),
  upsertMemory: (input) => invoke("upsert_memory_cmd", { input }),
  deleteMemory: (id) => invoke("delete_memory_cmd", { id }),
  listStickers: () => invoke("list_stickers_cmd"),
  companionState: () => invoke("companion_state_cmd"),
  companionBuy: (key) => invoke("companion_buy_cmd", { key }),
  companionWear: (key) => invoke("companion_wear_cmd", { key }),
  companionPat: () => invoke("companion_pat_cmd"),
  getAgentState: () => invoke("get_agent_state_cmd"),
  saveAgentState: (input) => invoke("save_agent_state_cmd", { input }),

  agentSend: (threadId, message, purpose) => invoke("agent_send_cmd", { threadId, message, purpose }),
  agentStop: (runId) => invoke("agent_stop_cmd", { runId }),
  agentPortrait: () => invoke("agent_portrait_cmd"),
  agentCatchUp: () => invoke("agent_catch_up_cmd"),
  agentConfirmations: () => invoke("agent_confirmations_cmd"),
  agentDecide: (runId, index, minutes) => invoke("agent_decide_cmd", { runId, index, minutes }),
  agentUndo: (runId) => invoke("agent_undo_cmd", { runId }),
  agentListThreads: () => invoke("agent_list_threads_cmd"),
  agentCreateThread: (title) => invoke("agent_create_thread_cmd", { title }),
  agentDeleteThread: (id) => invoke("agent_delete_thread_cmd", { id }),
  agentMessages: (threadId, limit) => invoke("agent_messages_cmd", { threadId, limit }),
  agentRuns: (threadId, limit) => invoke("agent_runs_cmd", { threadId, limit }),
  refreshBrief: (date) => invoke("refresh_brief_cmd", { date }),
  agentWeeklyPlan: (force) => invoke("agent_weekly_plan_cmd", { force }),
  agentReflect: () => invoke("agent_reflect_cmd"),
  onAgentEvent: async (handler) => {
    const unlisten = await listen<AgentEvent>("agent://event", (e) => handler(e.payload));
    return unlisten;
  }
};

import {
  CLIENT_ID,
  httpClient,
  isRemoteHttpMode,
  isTauriRuntime,
  isWebServerMode
} from "./httpTransport";
import { mockClient } from "./mockTransport";

const DESKTOP_ONLY_METHODS = new Set<keyof DataClient>([
  "listShortcuts",
  "saveShortcuts",
  "getOverlayState",
  "toggleOverlay",
  "updateOverlay",
  "saveWindowMetrics",
  "getLaunchOnLogin",
  "setLaunchOnLogin"
]);

const LOCAL_CHANGE = "app://changed";
/** Calls that leave the data as it is. */
const READS = /^(get|list|test|preview|export|on[A-Z])|^(agent(Portrait|Confirmations|Messages|Runs|ListThreads)|reviewQueue|routineHealth|weekBudget|companionState|aiPetLines)$/;

/** The app has two windows (the planner and the figures): after a change, one tells the other. */
function announced(key: keyof DataClient) {
  const call = tauriClient[key] as ((...args: unknown[]) => Promise<unknown>) | undefined;
  if (!call || READS.test(key) || DESKTOP_ONLY_METHODS.has(key)) return call;
  return async (...args: unknown[]) => {
    const result = await call(...args);
    void emit(LOCAL_CHANGE, { method: key, clientId: CLIENT_ID } satisfies SyncEvent);
    return result;
  };
}

/** Changes made in another window while the data is local; with a server, its sync events cover this. */
export function onLocalChange(handler: (e: SyncEvent) => void): () => void {
  const listening = listen<SyncEvent>(LOCAL_CHANGE, (e) => handler(e.payload));
  return () => void listening.then((stop) => stop());
}

/**
 * Dynamic transport proxy:
 * - Tauri desktop + remote sync enabled: desktop-only window/shortcut/autostart calls stay local,
 *   while all data, agent, timer, and attachment calls talk to the VPS `dailytodo-server`.
 * - Tauri desktop + local mode: all calls go to local Tauri IPC + local SQLite.
 * - Browser served from `dailytodo-server` (iPhone PWA / web): all calls go to same-origin HTTP/SSE.
 * - Plain `vite dev` / Vitest: in-memory demo `mockClient`.
 */
export const dataClient: DataClient = new Proxy({} as DataClient, {
  get(_target, prop: string) {
    const key = prop as keyof DataClient;
    if (isTauriRuntime()) {
      if (isRemoteHttpMode() && !DESKTOP_ONLY_METHODS.has(key)) {
        return httpClient[key];
      }
      return announced(key);
    }
    return isWebServerMode() ? httpClient[key] : mockClient[key];
  }
});
