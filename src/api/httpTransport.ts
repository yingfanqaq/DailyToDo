import { convertFileSrc } from "@tauri-apps/api/core";
import type {
  AgentEvent,
  AttachmentInfo,
  RemoteServerConfig,
  SyncEvent
} from "../types";
import type { DataClient } from "./client";

export const MASKED_API_KEY = "__STORED_ON_SERVER__";
const REMOTE_SERVER_KEY = "dailytodo.remoteServer";
const DEV_SERVER_KEY = "dailytodo.devServer";

export const CLIENT_ID: string =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export class HttpAuthError extends Error {
  readonly status = 401;
  constructor(message = "登录已失效，请重新输入访问口令") {
    super(message);
    this.name = "HttpAuthError";
  }
}

export function cleanBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function getRemoteServerConfig(): RemoteServerConfig {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage?.getItem(REMOTE_SERVER_KEY) : null;
    if (!raw) return { enabled: false, baseUrl: "", token: "" };
    const parsed = JSON.parse(raw) as Partial<RemoteServerConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      baseUrl: typeof parsed.baseUrl === "string" ? cleanBaseUrl(parsed.baseUrl) : "",
      token: typeof parsed.token === "string" ? parsed.token.trim() : ""
    };
  } catch {
    return { enabled: false, baseUrl: "", token: "" };
  }
}

export function isWebServerMode(): boolean {
  if (typeof window === "undefined" || isTauriRuntime()) return false;
  if (import.meta.env.MODE === "test") return false;
  const search = window.location?.search ?? "";
  if (search.includes("demo=1")) return false;
  if (import.meta.env.PROD) return true;
  if (search.includes("server=1")) return true;
  try {
    return window.localStorage?.getItem(DEV_SERVER_KEY) === "1";
  } catch {
    return false;
  }
}

export function isRemoteHttpMode(): boolean {
  if (isTauriRuntime()) {
    const cfg = getRemoteServerConfig();
    return Boolean(cfg.enabled && cfg.baseUrl.trim());
  }
  return isWebServerMode();
}

export function activeHttpConnection(): { baseUrl: string; token: string } | null {
  if (isTauriRuntime()) {
    const cfg = getRemoteServerConfig();
    if (!cfg.enabled || !cfg.baseUrl.trim()) return null;
    return { baseUrl: cleanBaseUrl(cfg.baseUrl), token: cfg.token.trim() };
  }
  if (isWebServerMode()) {
    return { baseUrl: "", token: "" };
  }
  return null;
}

// ── Reactive listeners for transport switches, 401 auth lock, and SSE events ──

const transportListeners = new Set<() => void>();
const authRequiredListeners = new Set<() => void>();
const agentListeners = new Set<(e: AgentEvent) => void>();
const syncListeners = new Set<(e: SyncEvent) => void>();

export function onTransportChange(handler: () => void): () => void {
  transportListeners.add(handler);
  return () => transportListeners.delete(handler);
}

export function onAuthRequired(handler: () => void): () => void {
  authRequiredListeners.add(handler);
  return () => authRequiredListeners.delete(handler);
}

function notifyAuthRequired() {
  stopEventStream();
  authRequiredListeners.forEach((fn) => fn());
}

export function setRemoteServerConfig(cfg: RemoteServerConfig): void {
  const normalized: RemoteServerConfig = {
    enabled: Boolean(cfg.enabled),
    baseUrl: cleanBaseUrl(cfg.baseUrl),
    token: cfg.token.trim()
  };
  try {
    window.localStorage?.setItem(REMOTE_SERVER_KEY, JSON.stringify(normalized));
  } catch {
    // storage unavailable
  }
  clearAttachmentCache();
  restartEventStream();
  transportListeners.forEach((fn) => fn());
}

// ── Shared SSE Stream (Cookie EventSource or Bearer fetch-stream) ──

let activeStreamCleanup: (() => void) | null = null;
let streamGeneration = 0;

function stopEventStream() {
  streamGeneration += 1;
  activeStreamCleanup?.();
  activeStreamCleanup = null;
}

function dispatchStreamPacket(eventName: string, rawData: string) {
  if (!rawData) return;
  try {
    const parsed = JSON.parse(rawData) as
      | { stream: "agent"; payload: AgentEvent }
      | { stream: "sync"; method: string; clientId: string };
    if (eventName === "agent" || parsed.stream === "agent") {
      if ("payload" in parsed && parsed.payload) {
        agentListeners.forEach((fn) => fn(parsed.payload));
      }
    } else if (eventName === "sync" || parsed.stream === "sync") {
      if ("method" in parsed && parsed.clientId !== CLIENT_ID) {
        syncListeners.forEach((fn) => fn({ method: parsed.method, clientId: parsed.clientId }));
      }
    }
  } catch {
    // ignore malformed keepalive/event payloads
  }
}

function ensureEventStream() {
  if (agentListeners.size === 0 && syncListeners.size === 0) {
    stopEventStream();
    return;
  }
  if (activeStreamCleanup) return;
  const conn = activeHttpConnection();
  if (!conn) return;

  const myGen = ++streamGeneration;
  const url = `${conn.baseUrl}/api/events`;

  // Same-origin Cookie mode → native EventSource
  if (!conn.token && !conn.baseUrl && typeof EventSource !== "undefined") {
    const es = new EventSource(url, { withCredentials: true });
    es.addEventListener("agent", (ev) => dispatchStreamPacket("agent", (ev as MessageEvent<string>).data));
    es.addEventListener("sync", (ev) => dispatchStreamPacket("sync", (ev as MessageEvent<string>).data));
    es.onerror = () => {
      if (myGen !== streamGeneration) return;
      void checkServerAuth("", "").then((res) => {
        if (myGen === streamGeneration && res.reachable && !res.authenticated) {
          notifyAuthRequired();
        }
      });
    };
    activeStreamCleanup = () => es.close();
    return;
  }

  // Bearer / Cross-origin mode → abortable fetch ReadableStream SSE parser
  const ctrl = new AbortController();
  let stopped = false;
  let retryTimer: number | null = null;

  const connect = async (delayMs: number) => {
    if (stopped || myGen !== streamGeneration) return;
    try {
      const headers: Record<string, string> = { Accept: "text/event-stream" };
      if (conn.token) headers.Authorization = `Bearer ${conn.token}`;
      const res = await fetch(url, {
        method: "GET",
        headers,
        credentials: conn.token ? "omit" : "include",
        signal: ctrl.signal
      });
      if (res.status === 401) {
        notifyAuthRequired();
        return;
      }
      if (!res.ok || !res.body) {
        throw new Error(`SSE HTTP ${res.status}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let nextDelay = 1500;
      while (!stopped && myGen === streamGeneration) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
        let splitIdx = buf.indexOf("\n\n");
        while (splitIdx !== -1) {
          const block = buf.slice(0, splitIdx);
          buf = buf.slice(splitIdx + 2);
          let eventName = "message";
          const dataLines: string[] = [];
          for (const line of block.split("\n")) {
            if (!line || line.startsWith(":")) continue;
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
          }
          if (dataLines.length > 0) {
            dispatchStreamPacket(eventName, dataLines.join("\n"));
          }
          splitIdx = buf.indexOf("\n\n");
        }
      }
      if (!stopped && myGen === streamGeneration) {
        retryTimer = window.setTimeout(() => void connect(nextDelay), nextDelay);
      }
    } catch {
      if (stopped || myGen !== streamGeneration) return;
      const nextDelay = Math.min(delayMs * 2, 15000);
      retryTimer = window.setTimeout(() => void connect(nextDelay), delayMs);
    }
  };

  void connect(1500);
  activeStreamCleanup = () => {
    stopped = true;
    ctrl.abort();
    if (retryTimer !== null) window.clearTimeout(retryTimer);
  };
}

export function restartEventStream(): void {
  stopEventStream();
  ensureEventStream();
}

export function onSyncEvent(handler: (e: SyncEvent) => void): () => void {
  syncListeners.add(handler);
  ensureEventStream();
  return () => {
    syncListeners.delete(handler);
    if (agentListeners.size === 0 && syncListeners.size === 0) stopEventStream();
  };
}

// ── Auth & Health Helpers ──

export interface ServerAuthStatus {
  reachable: boolean;
  authenticated: boolean;
  authRequired: boolean;
  version?: string;
  error?: string;
}

export async function checkServerAuth(baseUrl = "", token = ""): Promise<ServerAuthStatus> {
  const base = cleanBaseUrl(baseUrl);
  try {
    const healthRes = await fetch(`${base}/api/health`, {
      method: "GET",
      credentials: token ? "omit" : "include"
    });
    if (!healthRes.ok) {
      return { reachable: false, authenticated: false, authRequired: true, error: `服务返回 ${healthRes.status}` };
    }
    const health = (await healthRes.json().catch(() => ({}))) as { version?: string };
    const headers: Record<string, string> = {};
    if (token.trim()) headers.Authorization = `Bearer ${token.trim()}`;
    const meRes = await fetch(`${base}/api/auth/me`, {
      method: "GET",
      headers,
      credentials: token.trim() ? "omit" : "include"
    });
    const me = (await meRes.json().catch(() => ({}))) as { authenticated?: boolean; authRequired?: boolean };
    return {
      reachable: true,
      authenticated: meRes.ok && Boolean(me.authenticated),
      authRequired: me.authRequired ?? true,
      version: health.version
    };
  } catch (err) {
    return {
      reachable: false,
      authenticated: false,
      authRequired: true,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

export async function loginToServer(token: string, baseUrl = ""): Promise<void> {
  const base = cleanBaseUrl(baseUrl);
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ token: token.trim() })
  });
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok) {
    throw new Error(body.error || `登录失败 (${res.status})`);
  }
  restartEventStream();
}

export async function logoutFromServer(baseUrl = ""): Promise<void> {
  const base = cleanBaseUrl(baseUrl);
  stopEventStream();
  clearAttachmentCache();
  await fetch(`${base}/api/auth/logout`, {
    method: "POST",
    credentials: "include"
  }).catch(() => undefined);
}

/** Signs out every device logged in to this server (sessions are revoked server-side). */
export async function logoutAllDevices(baseUrl = ""): Promise<void> {
  const base = cleanBaseUrl(baseUrl);
  const res = await fetch(`${base}/api/auth/logout-all`, { method: "POST", credentials: "include" });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `操作失败 (${res.status})`);
  }
  stopEventStream();
  clearAttachmentCache();
}

// ── Attachment URL resolution across Local Tauri / PWA Cookie / Tauri Remote Bearer ──

const attachmentBlobCache = new Map<string, string>();

export function clearAttachmentCache(): void {
  for (const url of attachmentBlobCache.values()) {
    URL.revokeObjectURL(url);
  }
  attachmentBlobCache.clear();
}

export async function resolveAttachmentSrc(att: AttachmentInfo): Promise<string | null> {
  const conn = activeHttpConnection();
  if (!conn) {
    return isTauriRuntime() ? convertFileSrc(att.absPath) : null;
  }
  const directUrl = `${conn.baseUrl}/api/attachments/${encodeURIComponent(att.id)}`;
  if (!conn.token) {
    return directUrl;
  }
  const cacheKey = `${conn.baseUrl}|${att.id}`;
  const cached = attachmentBlobCache.get(cacheKey);
  if (cached) return cached;
  try {
    const res = await fetch(directUrl, {
      headers: { Authorization: `Bearer ${conn.token}` },
      credentials: "omit"
    });
    if (res.status === 401) {
      notifyAuthRequired();
      return null;
    }
    if (!res.ok) return null;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    attachmentBlobCache.set(cacheKey, objUrl);
    return objUrl;
  } catch {
    return null;
  }
}

// ── Core HTTP RPC Caller ──

async function rpcCall<T>(method: string, params?: Record<string, unknown>): Promise<T> {
  const conn = activeHttpConnection();
  if (!conn) throw new Error("未配置远端服务连接");

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Client-Id": CLIENT_ID
  };
  if (conn.token) {
    headers.Authorization = `Bearer ${conn.token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${conn.baseUrl}/api/rpc/${encodeURIComponent(method)}`, {
      method: "POST",
      headers,
      credentials: conn.token ? "omit" : "include",
      body: JSON.stringify(params ?? {})
    });
  } catch (err) {
    throw new Error(`无法连接同步服务器：${err instanceof Error ? err.message : String(err)}`);
  }

  if (res.status === 401) {
    notifyAuthRequired();
    throw new HttpAuthError();
  }

  const body = (await res.json().catch(() => null)) as { data?: T; error?: string } | null;
  if (!res.ok) {
    throw new Error(body?.error || `请求失败 (${res.status})`);
  }
  return (body ? body.data : undefined) as T;
}

export const httpClient: DataClient = {
  getSettings: () => rpcCall("get_settings"),
  saveSettings: (input) => rpcCall("save_settings", { input }),
  getAiConfig: () => rpcCall("get_ai_config_cmd"),
  saveAiConfig: (input) => rpcCall("save_ai_config_cmd", { input }),
  testAiConnection: (input) => rpcCall("test_ai_connection", { input }),
  getUserProfile: () => rpcCall("get_user_profile"),
  saveUserProfile: (profile) => rpcCall("save_user_profile", { profile }),
  listShortcuts: () => rpcCall("list_shortcuts"),
  saveShortcuts: (bindings) => rpcCall("save_shortcuts", { bindings }),
  getOverlayState: () => rpcCall("get_overlay_state_cmd"),
  toggleOverlay: (enabled) => rpcCall("toggle_overlay_cmd", { enabled }),
  updateOverlay: (input) => rpcCall("update_overlay_cmd", { input }),
  saveWindowMetrics: () => rpcCall("save_window_metrics_cmd"),
  getLaunchOnLogin: () => rpcCall("get_launch_on_login"),
  setLaunchOnLogin: (enabled) => rpcCall("set_launch_on_login", { enabled }),

  listSections: (includeArchived) => rpcCall("list_sections_cmd", { includeArchived }),
  upsertSection: (input) => rpcCall("upsert_section_cmd", { input }),
  deleteSection: (id) => rpcCall("delete_section_cmd", { id }),
  reorderSections: (orderedIds) => rpcCall("reorder_sections_cmd", { orderedIds }),

  listGoals: (includeArchived) => rpcCall("list_goals_cmd", { includeArchived }),
  upsertGoal: (input) => rpcCall("upsert_goal_cmd", { input }),
  deleteGoal: (id) => rpcCall("delete_goal_cmd", { id }),
  syncTaskStepsToGoal: (taskId) => rpcCall("sync_task_steps_to_goal_cmd", { taskId }),

  getDayPlan: (date) => rpcCall("get_day_plan_cmd", { date }),
  getDayMarkdown: (date) => rpcCall("get_day_markdown_cmd", { date }),
  applyDayMarkdown: (date, markdown) => rpcCall("apply_day_markdown_cmd", { date, markdown }),
  upsertTask: (input) => rpcCall("upsert_task_cmd", { input }),
  toggleTaskComplete: (taskId, done, note) =>
    rpcCall("toggle_task_complete_cmd", { taskId, done, note }),
  toggleTaskStep: (taskId, stepId, done) =>
    rpcCall("toggle_task_step_cmd", { taskId, stepId, done }),
  deleteTask: (taskId) => rpcCall("delete_task_cmd", { taskId }),
  deferOrDropTask: (taskId, action, targetDate, reason) =>
    rpcCall("defer_or_drop_task_cmd", { taskId, action, targetDate, reason }),
  lockDayPlan: (date, stakeCoins) => rpcCall("lock_day_plan_cmd", { date, stakeCoins }),
  setDayFeeling: (date, feeling, wrapDay) =>
    rpcCall("set_day_feeling_cmd", { date, feeling, wrapDay }),
  markDayDisruption: (date, reason, useExcuseShield, deferPendingToTomorrow) =>
    rpcCall("mark_day_disruption_cmd", {
      date,
      reason,
      useExcuseShield,
      deferPendingToTomorrow
    }),

  listHabitGroups: (date, includeArchived) =>
    rpcCall("list_habit_groups_cmd", { date, includeArchived }),
  upsertHabitGroup: (input) => rpcCall("upsert_habit_group_cmd", { input }),
  deleteHabitGroup: (id) => rpcCall("delete_habit_group_cmd", { id }),
  logHabitDelta: (groupId, optionId, deltaCount, date, note) =>
    rpcCall("log_habit_delta_cmd", { groupId, optionId, deltaCount, date, note }),
  listHabitBundles: () => rpcCall("list_habit_bundles_cmd"),
  upsertHabitBundle: (id, name, items) => rpcCall("upsert_habit_bundle_cmd", { id, name, items }),
  deleteHabitBundle: (id) => rpcCall("delete_habit_bundle_cmd", { id }),
  executeHabitBatch: (items, date, note) =>
    rpcCall("execute_habit_batch_cmd", { items, date, note }),
  listHabitLogs: (limit) => rpcCall("list_habit_logs_cmd", { limit }),

  listRewards: () => rpcCall("list_rewards_cmd"),
  upsertReward: (input) => rpcCall("upsert_reward_cmd", { input }),
  deleteReward: (id) => rpcCall("delete_reward_cmd", { id }),
  redeemReward: (rewardId) => rpcCall("redeem_reward_cmd", { rewardId }),
  listRedemptions: (limit) => rpcCall("list_redemptions_cmd", { limit }),
  getCoinBalance: () => rpcCall("get_coin_balance_cmd"),
  listCoinLedger: (limit) => rpcCall("list_coin_ledger_cmd", { limit }),

  listQuickNotes: (query, sectionId, limit) =>
    rpcCall("list_quick_notes_cmd", { query, sectionId, limit }),
  createQuickNote: (contentMd, attachmentIds, sectionId) =>
    rpcCall("create_quick_note_cmd", { contentMd, attachmentIds, sectionId }),
  updateQuickNote: (id, contentMd, attachmentIds, sectionId) =>
    rpcCall("update_quick_note_cmd", { id, contentMd, attachmentIds, sectionId }),
  deleteQuickNote: (id) => rpcCall("delete_quick_note_cmd", { id }),
  advanceNoteReview: (id, mute) => rpcCall("advance_note_review_cmd", { id, mute }),
  listEbbinghausReview: (forDate) => rpcCall("list_ebbinghaus_review_cmd", { forDate }),
  getDailyJournal: (entryDate) => rpcCall("get_daily_journal_cmd", { entryDate }),
  saveDailyJournal: (entryDate, contentMd, aiAssisted) =>
    rpcCall("save_daily_journal_cmd", { entryDate, contentMd, aiAssisted }),
  listDailyJournals: (limit) => rpcCall("list_daily_journals_cmd", { limit }),
  storeAttachment: (bytes, mimeType, fileName) =>
    rpcCall("store_attachment_cmd", { input: { bytes, mimeType, fileName } }),
  listAttachments: (ids) => rpcCall("list_attachments_cmd", { ids }),

  getInsightsOverview: () => rpcCall("get_insights_overview_cmd"),
  updateWeeklySeason: (targetCoreTasks, bonusCoins) =>
    rpcCall("update_weekly_season_cmd", { targetCoreTasks, bonusCoins }),
  claimWeeklySeasonBonus: () => rpcCall("claim_weekly_season_bonus_cmd"),
  exportDataV2: () => rpcCall("export_data_v2_cmd"),
  importDataV2: (jsonPayload) => rpcCall("import_data_v2_cmd", { jsonPayload }),

  aiProposeDayPlan: (planDate, mode, userPrompt) =>
    rpcCall("ai_propose_day_plan_cmd", { planDate, mode, userPrompt }),
  aiParseHabitBatch: (userText) => rpcCall("ai_parse_habit_batch_cmd", { userText }),
  aiPetLines: (input) => rpcCall("ai_pet_lines_cmd", { input }),
  aiDraftDailyJournal: (entryDate) => rpcCall("ai_draft_daily_journal_cmd", { entryDate }),
  aiGeneratePeriodReview: (periodType) => rpcCall("ai_generate_period_review_cmd", { periodType }),

  ensureDayInitialized: (date, force) => rpcCall("ensure_day_initialized_cmd", { date, force }),
  previewDayPlan: (date, energy, capacityMinutes) =>
    rpcCall("preview_day_plan_cmd", { date, energy, capacityMinutes }),
  applyDayPlan: (date, energy, capacityMinutes) =>
    rpcCall("apply_day_plan_cmd", { date, energy, capacityMinutes }),
  pullDeferred: (date, autoKey) => rpcCall("pull_deferred_cmd", { date, autoKey }),
  routineHealth: () => rpcCall("routine_health_cmd"),
  listForecasts: () => rpcCall("list_forecasts_cmd"),
  completeTaskEx: (taskId, done, note, actualMinutes, makeReview, completedParts) =>
    rpcCall("complete_task_ex_cmd", { taskId, done, note, actualMinutes, makeReview, completedParts }),
  completeTaskGroup: (taskIds, done) => rpcCall("complete_task_group_cmd", { taskIds, done }),
  startFocus: (taskId) => rpcCall("start_focus_cmd", { taskId }),
  saveFocus: (taskId, minutesByDay) => rpcCall("save_focus_cmd", { taskId, minutesByDay }),
  getActiveTimer: () => rpcCall("get_active_timer_cmd"),
  setActiveTimer: (timer) => rpcCall("set_active_timer_cmd", { timer }),
  logTime: (input) => rpcCall("log_time_cmd", { input }),
  listTimeLogs: (start, end, goalId) => rpcCall("list_time_logs_cmd", { start, end, goalId }),
  deleteTimeLog: (id) => rpcCall("delete_time_log_cmd", { id }),
  weekBudget: (date) => rpcCall("week_budget_cmd", { date }),
  setWeekTarget: (goalId, date, targetMinutes, reason) =>
    rpcCall("set_week_target_cmd", { goalId, date, targetMinutes, reason }),
  pauseRoutine: (goalId, untilDate) => rpcCall("pause_routine_cmd", { goalId, untilDate }),
  importStudyPlan: () => rpcCall("import_study_plan_cmd"),

  reviewQueue: (date) => rpcCall("review_queue_cmd", { date }),
  listReviewItems: (includeInactive) => rpcCall("list_review_items_cmd", { includeInactive }),
  rateReview: (id, rating) => rpcCall("rate_review_cmd", { id, rating }),
  makeReviewFromTask: (taskId) => rpcCall("make_review_from_task_cmd", { taskId }),
  addReview: (title, contentMd, minutes, firstDue) =>
    rpcCall("add_review_cmd", { title, contentMd, minutes, firstDue }),
  updateReview: (id, title, contentMd, hint) => rpcCall("update_review_cmd", { id, title, contentMd, hint }),
  setReviewStatus: (id, status) => rpcCall("set_review_status_cmd", { id, status }),
  deleteReview: (id) => rpcCall("delete_review_cmd", { id }),

  listMemories: () => rpcCall("list_memories_cmd"),
  upsertMemory: (input) => rpcCall("upsert_memory_cmd", { input }),
  deleteMemory: (id) => rpcCall("delete_memory_cmd", { id }),
  listStickers: () => rpcCall("list_stickers_cmd"),
  companionState: () => rpcCall("companion_state_cmd"),
  companionBuy: (key) => rpcCall("companion_buy_cmd", { key }),
  companionWear: (key) => rpcCall("companion_wear_cmd", { key }),
  companionPat: () => rpcCall("companion_pat_cmd"),
  getAgentState: () => rpcCall("get_agent_state_cmd"),
  saveAgentState: (input) => rpcCall("save_agent_state_cmd", { input }),

  agentSend: (threadId, message, purpose) => rpcCall("agent_send_cmd", { threadId, message, purpose }),
  agentStop: (runId) => rpcCall("agent_stop_cmd", { runId }),
  agentPortrait: () => rpcCall("agent_portrait_cmd"),
  agentCatchUp: () => rpcCall("agent_catch_up_cmd"),
  agentConfirmations: () => rpcCall("agent_confirmations_cmd"),
  agentDecide: (runId, index, minutes) => rpcCall("agent_decide_cmd", { runId, index, minutes }),
  agentUndo: (runId) => rpcCall("agent_undo_cmd", { runId }),
  agentListThreads: () => rpcCall("agent_list_threads_cmd"),
  agentCreateThread: (title) => rpcCall("agent_create_thread_cmd", { title }),
  agentDeleteThread: (id) => rpcCall("agent_delete_thread_cmd", { id }),
  agentMessages: (threadId, limit) => rpcCall("agent_messages_cmd", { threadId, limit }),
  agentRuns: (threadId, limit) => rpcCall("agent_runs_cmd", { threadId, limit }),
  refreshBrief: (date) => rpcCall("refresh_brief_cmd", { date }),
  agentWeeklyPlan: (force) => rpcCall("agent_weekly_plan_cmd", { force }),
  agentReflect: () => rpcCall("agent_reflect_cmd"),
  onAgentEvent: async (handler) => {
    agentListeners.add(handler);
    ensureEventStream();
    return () => {
      agentListeners.delete(handler);
      if (agentListeners.size === 0 && syncListeners.size === 0) stopEventStream();
    };
  }
};
