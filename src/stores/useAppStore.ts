import { create } from "zustand";
import {
  checkServerAuth,
  CLIENT_ID,
  HttpAuthError,
  isRemoteHttpMode,
  isWebServerMode
} from "../api/httpTransport";
import { dataClient } from "../api/tauriTransport";
import { coupleName, matchingName } from "../components/duo/cast";
import type {
  ActiveFocusTimer,
  AgentEvent,
  AgentConfirmation,
  AgentMessageRecord,
  AgentRunRecord,
  AgentThread,
  AiConfig,
  AppSettings,
  CompanionState,
  CompleteTaskResult,
  DayPlanBundle,
  EbbinghausItem,
  Goal,
  HabitBundle,
  HabitGroup,
  InsightsOverview,
  MascotMood,
  Memory,
  OverlayState,
  Portrait,
  QuickNote,
  ReviewQueue,
  RewardItem,
  RoutineForecast,
  RoutineHealth,
  Section,
  ShortcutBinding,
  Sticker,
  SyncEvent,
  TabKey,
  TaskItem,
  WeekBudgetOverview
} from "../types";
import { formatCoins, todayYmd } from "../utils/format";
import { playSfx } from "../utils/sfx";
import { applyAgentEvent, useAgentLive } from "./useAgentLive";

export interface ToastItem {
  id: string;
  message: string;
  tone: "info" | "success" | "error";
  undoLabel?: string;
  onUndo?: () => void | Promise<void>;
  actionLabel?: string;
  onAction?: () => void;
}

export type FocusTimer = ActiveFocusTimer;

export type Celebration =
  | { id: string; kind: "coins"; amount: number; x: number; y: number }
  | { id: string; kind: "sticker"; sticker: Sticker }
  | { id: string; kind: "allCore" }
  | { id: string; kind: "bond"; level: number };

interface AppStoreState {
  initialized: boolean;
  authLocked: boolean;
  activeTab: TabKey;
  planDate: string;
  todayDate: string;
  quickCaptureOpen: boolean;
  quickCaptureMode: "note" | "code" | "habit";
  stickerBookOpen: boolean;

  settings: AppSettings;
  aiConfig: AiConfig;
  userProfile: string;
  overlay: OverlayState;
  shortcuts: ShortcutBinding[];
  coinBalance: number;

  sections: Section[];
  goals: Goal[];
  dayBundle: DayPlanBundle | null;
  habitGroups: HabitGroup[];
  habitBundles: HabitBundle[];
  rewards: RewardItem[];
  quickNotes: QuickNote[];
  ebbinghaus: EbbinghausItem[];
  insights: InsightsOverview | null;
  weekBudget: WeekBudgetOverview | null;
  reviewQueue: ReviewQueue | null;
  memories: Memory[];
  stickers: Sticker[];

  // agent
  threads: AgentThread[];
  activeThreadId: string | null;
  messages: AgentMessageRecord[];
  messagesLoading: boolean;
  agentRunning: boolean;
  lastRun: AgentRunRecord | null;
  confirmations: AgentConfirmation[];
  deciding: boolean;
  refreshConfirmations: () => Promise<void>;
  decide: (card: AgentConfirmation, index: number | null, minutes: number | null) => Promise<void>;
  inlineReply: { question: string; text: string; run: AgentRunRecord | null; error?: string } | null;
  agentTab: "chat" | "memory";
  portrait: Portrait | null;
  routineHealth: RoutineHealth[];
  forecasts: RoutineForecast[];

  timer: FocusTimer | null;
  timerBusy: boolean;
  celebrations: Celebration[];
  companion: CompanionState | null;
  wardrobeOpen: boolean;
  moodPulse: { mood: MascotMood; until: number } | null;

  toasts: ToastItem[];
  lightboxSrc: string | null;

  setActiveTab: (tab: TabKey) => void;
  setAuthLocked: (locked: boolean) => void;
  setPlanDate: (date: string) => Promise<void>;
  openQuickCapture: (mode?: "note" | "code" | "habit") => void;
  closeQuickCapture: () => void;
  setStickerBookOpen: (open: boolean) => void;
  setWardrobeOpen: (open: boolean) => void;
  refreshCompanion: () => Promise<void>;
  dressCompanion: (key: string, buy: boolean) => Promise<boolean>;
  patCompanion: () => Promise<void>;
  openLightbox: (src: string) => void;
  closeLightbox: () => void;

  pushToast: (toast: Omit<ToastItem, "id">) => void;
  dismissToast: (id: string) => void;
  pulseMood: (mood: MascotMood, ms?: number) => void;
  celebrate: (c: Omit<Celebration, "id"> & Record<string, unknown>) => void;
  dropCelebration: (id: string) => void;

  /** `background: false` leaves the AI jobs of a new day to another window. */
  bootstrap: (opts?: { background?: boolean }) => Promise<void>;
  syncFromServer: () => Promise<void>;
  handleSyncEvent: (ev: SyncEvent) => void;
  refreshDay: (date?: string) => Promise<void>;
  initDay: (date?: string, force?: boolean) => Promise<void>;
  refreshGoalsAndSections: () => Promise<void>;
  refreshHabitsAndMall: () => Promise<void>;
  refreshNotesAndReview: () => Promise<void>;
  refreshInsights: () => Promise<void>;
  refreshSettingsAll: () => Promise<void>;
  refreshBlueprint: () => Promise<void>;
  refreshReviews: () => Promise<void>;
  refreshMemories: () => Promise<void>;
  refreshStickers: () => Promise<void>;
  setCoinBalance: (bal: number) => void;
  setDayBundle: (bundle: DayPlanBundle) => void;
  setOverlay: (overlay: OverlayState) => void;
  setSettings: (settings: AppSettings) => void;
  setUserProfile: (profile: string) => void;
  setAiConfig: (cfg: AiConfig) => void;

  completeTask: (
    task: Pick<TaskItem, "id" | "title">,
    done: boolean,
    opts?: { actualMinutes?: number | null; note?: string | null; makeReview?: boolean | null; completedParts?: number; origin?: { x: number; y: number } }
  ) => Promise<CompleteTaskResult | null>;
  ankiBusy: boolean;
  completeAnki: (tasks: TaskItem[], done: boolean) => Promise<void>;

  // agent
  loadThreads: () => Promise<void>;
  selectThread: (id: string | null) => Promise<void>;
  newThread: () => Promise<void>;
  sendToAgent: (message: string, opts?: { inline?: boolean; purpose?: string }) => Promise<AgentRunRecord | null>;
  /** Weekly planning on request, shown live in its own thread. */
  planWeek: () => Promise<void>;
  stopAgent: () => Promise<void>;
  setAgentTab: (tab: "chat" | "memory") => void;
  refreshPortrait: () => Promise<void>;
  /** Tells the user what a reflection run remembered, if anything. */
  announceMemories: (run: AgentRunRecord) => void;
  handleAgentEvent: (e: AgentEvent) => void;
  undoRun: (runId: string) => Promise<void>;
  clearInlineReply: () => void;

  // timer
  startTimer: (task: TaskItem) => Promise<void>;
  pauseTimer: () => void;
  resumeTimer: () => void;
  stopTimer: (save: boolean, silent?: boolean) => Promise<boolean>;

  backgroundAi: () => Promise<void>;
}

const DEFAULT_SETTINGS: AppSettings = {
  timezone: "Asia/Shanghai",
  mitBonusRate: 0.25,
  defaultMitStake: 10,
  weeklyExcusedLimit: 2,
  defaultEstMinutes: 30,
  defaultTaskPoints: 15,
  themeMode: "light",
  fontScale: 1,
  capacityMinutes: Array(7).fill(540),
  reviewBudgetMinutes: 30,
  autoPlan: true,
  autoBrief: true,
  autoReflect: true,
  surpriseLevel: 1,
  mascotName: coupleName(undefined),
  companionStyle: "roommates",
  musicQuery: "鹿乃",
  soundVolume: 45,
  desktopPet: "both",
  homeFigure: "3d",
  petFigure: "2d",
  homePairFigure: "2d",
  petPairFigure: "2d",
  petAiLines: false,
  petChatter: "normal",
  petScale: 1,
  adaptiveCapacity: true,
  dayStartHour: 4
};

const DEFAULT_OVERLAY: OverlayState = {
  enabled: false,
  alwaysOnTop: true,
  locked: false,
  x: 80,
  y: 80,
  width: 380,
  height: 620,
  opacity: 0.96
};

const TIMER_KEY = "dailytodo.focusTimer";

function loadTimer(): FocusTimer | null {
  try {
    const raw = window.localStorage.getItem(TIMER_KEY);
    return raw ? (JSON.parse(raw) as FocusTimer) : null;
  } catch {
    return null;
  }
}

function saveTimer(t: FocusTimer | null) {
  try {
    if (t) window.localStorage.setItem(TIMER_KEY, JSON.stringify(t));
    else window.localStorage.removeItem(TIMER_KEY);
  } catch {
    // storage unavailable: timer just won't survive a reload
  }
}

export function timerElapsedMs(t: FocusTimer | null, now = Date.now()): number {
  if (!t) return 0;
  return t.accumulatedMs + (t.startedAt > 0 ? now - t.startedAt : 0);
}

// Find midnight by calendar day rather than assuming all days are 24 hours.
// Days follow the planner's day-start hour, so a session past midnight stays on "today".
function pauseAt(t: FocusTimer, zone: string, now: number, dayStartHour = 0): FocusTimer {
  const dayOf = (ms: number) => todayYmd(zone, new Date(ms), dayStartHour);
  const elapsed = { ...t.elapsedByDay };
  if (!t.elapsedByDay && t.accumulatedMs) elapsed[dayOf(t.startedAt || now)] = t.accumulatedMs;
  let from = t.startedAt;
  while (from > 0 && from < now) {
    const day = dayOf(from);
    let end = now;
    if (dayOf(now - 1) !== day) {
      let lo = from;
      while (end - lo > 1) {
        const mid = Math.floor((lo + end) / 2);
        if (dayOf(mid) === day) lo = mid;
        else end = mid;
      }
    }
    elapsed[day] = (elapsed[day] ?? 0) + end - from;
    from = end;
  }
  return { ...t, accumulatedMs: timerElapsedMs(t, now), startedAt: 0, elapsedByDay: elapsed };
}

const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err));
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
let syncDebounceTimer: number | null = null;
let dayRefreshTimer: number | null = null;
const WEEKLY_THREAD_PREFIX = "每周规划";

export const useAppStore = create<AppStoreState>((set, get) => {
  let preferencesRequest = 0;
  const refreshPreferences = async () => {
    const request = ++preferencesRequest;
    const previous = get().settings;
    try {
      const settings = { ...DEFAULT_SETTINGS, ...await dataClient.getSettings() };
      if (request === preferencesRequest && previous === get().settings && JSON.stringify(settings) !== JSON.stringify(previous)) {
        set({ settings });
      }
    } catch (err) {
      if (request === preferencesRequest) get().pushToast({ tone: "error", message: `刷新应用偏好失败：${errMsg(err)}` });
    }
  };

  /**
   * Runs the agent while the user watches. When it is done, the live view is swapped
   * for the saved messages in a single update, so nothing flashes or shows twice.
   */
  const runInForeground = async (purpose: string, threadId: string | null, start: () => Promise<AgentRunRecord | null>) => {
    useAgentLive.getState().begin(purpose, threadId);
    set({ agentRunning: true });
    let run: AgentRunRecord | null = null;
    let error: string | undefined;
    try {
      run = await start();
    } catch (err) {
      error = errMsg(err);
    }
    const ranIn = run?.threadId ?? useAgentLive.getState().threadId ?? threadId;
    const [messages] = await Promise.all([
      ranIn ? dataClient.agentMessages(ranIn, 300).catch(() => null) : null,
      get().refreshConfirmations().catch(() => undefined),
      run?.actions.some((a) => a.ok && a.tool === "update_app_settings") ? refreshPreferences() : null
    ]);
    // The user may have opened another conversation meanwhile; leave that alone.
    const watching = get().activeThreadId === ranIn || get().activeThreadId === threadId;
    set((s) => ({
      agentRunning: false,
      lastRun: run ?? s.lastRun,
      ...(watching ? { activeThreadId: ranIn, messages: messages ?? s.messages } : {})
    }));
    useAgentLive.getState().end();
    playSfx(error ? "deny" : "reply");
    void get().refreshCompanion();
    if (error) {
      get().pushToast({ tone: "error", message: error });
      get().pulseMood("worried");
    }
    void Promise.all([get().refreshDay(), get().refreshGoalsAndSections()]);
    void dataClient.agentListThreads().then((threads) => set({ threads })).catch(() => undefined);
    if (get().activeTab === "review") void get().refreshReviews();
    if (get().activeTab === "blueprint") void get().refreshBlueprint();
    if (run?.actions.some((a) => a.tool === "remember" || a.tool === "forget")) void get().refreshMemories();
    return { run, error };
  };

  /** Takes over a new wardrobe state, and celebrates when it brought a level. */
  const showCompanion = (next: CompanionState) => {
    const before = get().companion;
    const { settings } = get();
    const mascotName = matchingName(settings.mascotName, settings.companionStyle, next.couple);
    set(mascotName === settings.mascotName ? { companion: next } : { companion: next, settings: { ...settings, mascotName } });
    if (before && next.bondLevel > before.bondLevel && get().settings.companionStyle !== "mochi") get().celebrate({ kind: "bond", level: next.bondLevel });
  };

  return {
  initialized: false,
  authLocked: false,
  activeTab: "today",
  planDate: todayYmd(DEFAULT_SETTINGS.timezone),
  todayDate: todayYmd(DEFAULT_SETTINGS.timezone),
  quickCaptureOpen: false,
  quickCaptureMode: "note",
  stickerBookOpen: false,

  settings: DEFAULT_SETTINGS,
  aiConfig: { baseUrl: "https://api.deepseek.com", apiKey: "", model: "deepseek-flash", profiles: [], routing: {} },
  userProfile: "",
  overlay: DEFAULT_OVERLAY,
  shortcuts: [],
  coinBalance: 0,

  sections: [],
  goals: [],
  dayBundle: null,
  habitGroups: [],
  habitBundles: [],
  rewards: [],
  quickNotes: [],
  ebbinghaus: [],
  insights: null,
  weekBudget: null,
  reviewQueue: null,
  memories: [],
  stickers: [],

  threads: [],
  activeThreadId: null,
  messages: [],
  messagesLoading: false,
  agentRunning: false,
  lastRun: null,
  confirmations: [],
  deciding: false,
  inlineReply: null,
  agentTab: "chat",
  portrait: null,
  routineHealth: [],
  forecasts: [],

  timer: loadTimer(),
  timerBusy: false,
  celebrations: [],
  companion: null,
  wardrobeOpen: false,
  moodPulse: null,

  toasts: [],
  lightboxSrc: null,

  setActiveTab: (tab) => {
    set({ activeTab: tab });
    if (tab === "insights") void get().refreshInsights();
    else if (tab === "habits") void get().refreshHabitsAndMall();
    else if (tab === "notes") void get().refreshNotesAndReview();
    else if (tab === "blueprint") void get().refreshBlueprint();
    else if (tab === "review") void get().refreshReviews();
    else if (tab === "agent") {
      void get().loadThreads();
      void get().refreshMemories();
      void get().refreshPortrait();
    }
  },
  setAuthLocked: (locked) => set({ authLocked: locked }),

  setPlanDate: async (date) => {
    set({ planDate: date });
    await get().initDay(date);
  },

  openQuickCapture: (mode = "note") => set({ quickCaptureOpen: true, quickCaptureMode: mode }),
  closeQuickCapture: () => set({ quickCaptureOpen: false }),
  setStickerBookOpen: (open) => {
    set({ stickerBookOpen: open });
    if (open) void get().refreshStickers();
  },
  setWardrobeOpen: (open) => {
    set({ wardrobeOpen: open });
    playSfx(open ? "open" : "tap");
    if (open) void get().refreshCompanion();
  },
  refreshCompanion: async () => {
    // Only decoration depends on this; a failure is not worth a message.
    await dataClient.companionState().then(showCompanion).catch(() => undefined);
  },
  dressCompanion: async (key, buy) => {
    try {
      const next = await (buy ? dataClient.companionBuy(key) : dataClient.companionWear(key));
      showCompanion(next);
      set({ coinBalance: next.coinBalance });
      playSfx(buy ? "unlock" : "open");
      return true;
    } catch (err) {
      playSfx("deny");
      get().pushToast({ tone: "error", message: errMsg(err) });
      return false;
    }
  },
  patCompanion: async () => {
    await dataClient.companionPat().then(showCompanion).catch(() => undefined);
  },
  openLightbox: (src) => set({ lightboxSrc: src }),
  closeLightbox: () => set({ lightboxSrc: null }),

  pushToast: (toast) => {
    const id = uid();
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id }] }));
    window.setTimeout(() => get().dismissToast(id), toast.onUndo || toast.onAction || toast.tone === "error" ? 6000 : 3000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  pulseMood: (mood, ms = 2600) => set({ moodPulse: { mood, until: Date.now() + ms } }),
  celebrate: (c) => {
    if (get().settings.surpriseLevel <= 0 && c.kind !== "sticker") return;
    if (c.kind === "allCore") playSfx("allDone");
    if (c.kind === "sticker") playSfx("unlock");
    if (c.kind === "bond") playSfx("levelUp");
    set((s) => ({ celebrations: [...s.celebrations, { ...(c as Celebration), id: uid() }] }));
  },
  dropCelebration: (id) => set((s) => ({ celebrations: s.celebrations.filter((c) => c.id !== id) })),

  setCoinBalance: (bal) => set({ coinBalance: bal }),
  setDayBundle: (bundle) =>
    set({ dayBundle: bundle, todayDate: bundle.todayDate, coinBalance: bundle.coinBalance, sections: bundle.sections }),
  setOverlay: (overlay) => set({ overlay }),
  setSettings: (settings) => set({ settings }),
  setUserProfile: (userProfile) => set({ userProfile }),
  setAiConfig: (aiConfig) => set({ aiConfig }),

  bootstrap: async (opts) => {
    try {
      if (isWebServerMode()) {
        const auth = await checkServerAuth("", "");
        if (auth.reachable && !auth.authenticated) {
          set({ initialized: true, authLocked: true });
          return;
        }
      }
      const [
        settings,
        aiConfig,
        userProfile,
        overlay,
        shortcuts,
        goals,
        habitGroups,
        habitBundles,
        rewards,
        ebbinghaus,
        serverTimer
      ] = await Promise.all([
        dataClient.getSettings(),
        dataClient.getAiConfig(),
        dataClient.getUserProfile(),
        dataClient.getOverlayState(),
        dataClient.listShortcuts(),
        dataClient.listGoals(false),
        dataClient.listHabitGroups(),
        dataClient.listHabitBundles(),
        dataClient.listRewards(),
        dataClient.listEbbinghausReview(),
        dataClient.getActiveTimer ? dataClient.getActiveTimer().catch(() => null) : Promise.resolve(null)
      ]);
      const dayBundle = await dataClient.ensureDayInitialized();
      const nextTimer = isRemoteHttpMode() ? serverTimer : serverTimer ?? get().timer;
      saveTimer(nextTimer);
      set({
        initialized: true,
        authLocked: false,
        settings: { ...DEFAULT_SETTINGS, ...settings },
        aiConfig,
        userProfile,
        overlay,
        shortcuts,
        dayBundle,
        planDate: dayBundle.planDate,
        todayDate: dayBundle.todayDate,
        coinBalance: dayBundle.coinBalance,
        sections: dayBundle.sections,
        goals,
        habitGroups,
        habitBundles,
        rewards,
        ebbinghaus,
        timer: nextTimer
      });
      void get().loadThreads();
      void get().refreshPortrait();
      void get().refreshCompanion();
      if (opts?.background !== false) void get().backgroundAi();
    } catch (err) {
      if (err instanceof HttpAuthError) {
        if (isWebServerMode()) {
          set({ initialized: true, authLocked: true });
          return;
        }
        set({ initialized: true });
        get().pushToast({
          tone: "error",
          message: "远端同步服务器口令无效，请在设置里检查",
          actionLabel: "去设置",
          onAction: () => get().setActiveTab("settings")
        });
        return;
      }
      set({ initialized: true });
      get().pushToast({ tone: "error", message: `初始化失败：${errMsg(err)}` });
    }
  },

  syncFromServer: async () => {
    const state = get();
    if (!state.initialized || state.authLocked) return;
    try {
      const [bundle, serverTimer, saved] = await Promise.all([
        dataClient.getDayPlan(state.planDate),
        dataClient.getActiveTimer ? dataClient.getActiveTimer().catch(() => undefined) : Promise.resolve(undefined),
        dataClient.getSettings()
      ]);
      const settings = { ...DEFAULT_SETTINGS, ...saved };
      const patch: Partial<AppStoreState> = {
        dayBundle: bundle,
        planDate: bundle.planDate,
        todayDate: bundle.todayDate,
        coinBalance: bundle.coinBalance,
        sections: bundle.sections
      };
      if (serverTimer !== undefined && !get().timerBusy) {
        saveTimer(serverTimer);
        patch.timer = serverTimer;
      }
      if (JSON.stringify(settings) !== JSON.stringify(get().settings)) patch.settings = settings;
      set(patch);
      void get().refreshCompanion();
      const tab = get().activeTab;
      if (tab === "agent" && !get().agentRunning) {
        void get().loadThreads();
        void get().refreshMemories();
      } else if (tab === "blueprint") {
        void get().refreshBlueprint();
      } else if (tab === "review") {
        void get().refreshReviews();
      } else if (tab === "habits") {
        void get().refreshHabitsAndMall();
      } else if (tab === "notes") {
        void get().refreshNotesAndReview();
      } else if (tab === "insights") {
        void get().refreshInsights();
      } else if (get().confirmations.length) {
        void get().refreshConfirmations();
      }
    } catch (err) {
      if (err instanceof HttpAuthError && isWebServerMode()) {
        set({ authLocked: true });
      }
    }
  },

  handleSyncEvent: (ev) => {
    if (ev.clientId === CLIENT_ID) return;
    if (syncDebounceTimer !== null) window.clearTimeout(syncDebounceTimer);
    syncDebounceTimer = window.setTimeout(() => {
      syncDebounceTimer = null;
      void get().syncFromServer();
    }, 350);
  },

  backgroundAi: async () => {
    const { aiConfig, settings, dayBundle } = get();
    if (!aiConfig.apiKey.trim()) return;
    // First, so that the brief already knows what the last day taught.
    if (settings.autoReflect) {
      try {
        const run = await dataClient.agentCatchUp();
        if (run) get().announceMemories(run);
      } catch {
        // offline: tried again next launch
      }
    }
    if (settings.autoBrief && dayBundle && dayBundle.planDate === dayBundle.todayDate && dayBundle.brief?.source !== "ai") {
      try {
        const brief = await dataClient.refreshBrief(dayBundle.planDate);
        const cur = get().dayBundle;
        if (cur && cur.planDate === brief.planDate) set({ dayBundle: { ...cur, brief } });
      } catch {
        // offline: the local brief stays
      }
    }
    try {
      const run = await dataClient.agentWeeklyPlan(false);
      if (run && (run.status === "done" || run.status === "pending")) {
        await Promise.all([get().refreshDay(), get().loadThreads()]);
        get().pushToast({
          tone: "success",
          message: run.status === "pending" ? "本周调整正在等你确认" : `${settings.mascotName}做好了这周的规划 🗓️`,
          actionLabel: "去看看",
          onAction: () => {
            set({ activeThreadId: run.threadId });
            get().setActiveTab("agent");
          }
        });
      }
    } catch {
      // ignore: weekly plan will retry next launch
    }
  },

  refreshDay: async (date) => {
    const target = date ?? get().planDate;
    try {
      const bundle = await dataClient.getDayPlan(target);
      set({ dayBundle: bundle, planDate: bundle.planDate, todayDate: bundle.todayDate, coinBalance: bundle.coinBalance, sections: bundle.sections });
      if (get().confirmations.length) await get().refreshConfirmations();
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  initDay: async (date, force) => {
    const target = date ?? get().planDate;
    try {
      const bundle = await dataClient.ensureDayInitialized(target, force);
      set({ dayBundle: bundle, planDate: bundle.planDate, todayDate: bundle.todayDate, coinBalance: bundle.coinBalance, sections: bundle.sections });
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  refreshGoalsAndSections: async () => {
    try {
      const [sections, goals] = await Promise.all([dataClient.listSections(false), dataClient.listGoals(false)]);
      set({ sections, goals });
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  refreshHabitsAndMall: async () => {
    try {
      const [habitGroups, habitBundles, rewards, coinBalance] = await Promise.all([
        dataClient.listHabitGroups(get().todayDate),
        dataClient.listHabitBundles(),
        dataClient.listRewards(),
        dataClient.getCoinBalance()
      ]);
      set({ habitGroups, habitBundles, rewards, coinBalance });
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  refreshNotesAndReview: async () => {
    try {
      const [quickNotes, ebbinghaus] = await Promise.all([
        dataClient.listQuickNotes(undefined, undefined, 200),
        dataClient.listEbbinghausReview()
      ]);
      set({ quickNotes, ebbinghaus });
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  refreshInsights: async () => {
    try {
      const insights = await dataClient.getInsightsOverview();
      if (insights) set({ insights, coinBalance: insights.coinBalance });
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  refreshSettingsAll: async () => {
    const [settings, aiConfig, userProfile, shortcuts, overlay] = await Promise.all([
      dataClient.getSettings(),
      dataClient.getAiConfig(),
      dataClient.getUserProfile(),
      dataClient.listShortcuts(),
      dataClient.getOverlayState()
    ]);
    set({ settings: { ...DEFAULT_SETTINGS, ...settings }, aiConfig, userProfile, shortcuts, overlay });
  },

  refreshBlueprint: async () => {
    try {
      const [goals, sections, weekBudget] = await Promise.all([
        dataClient.listGoals(false),
        dataClient.listSections(false),
        dataClient.weekBudget(get().planDate)
      ]);
      set({ goals, sections, weekBudget });
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  refreshReviews: async () => {
    try {
      const [reviewQueue, ebbinghaus] = await Promise.all([dataClient.reviewQueue(get().todayDate), dataClient.listEbbinghausReview()]);
      set({ reviewQueue, ebbinghaus });
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  refreshMemories: async () => {
    try {
      set({ memories: await dataClient.listMemories() });
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  refreshPortrait: async () => {
    try {
      const [portrait, routineHealth, forecasts] = await Promise.all([dataClient.agentPortrait(), dataClient.routineHealth(), dataClient.listForecasts().catch(() => [])]);
      set({ portrait, routineHealth, forecasts });
    } catch {
      // non-critical: the companion just has less to say
    }
  },

  refreshStickers: async () => {
    try {
      set({ stickers: await dataClient.listStickers() });
    } catch {
      // non-critical
    }
  },

  ankiBusy: false,
  completeAnki: async (tasks, done) => {
    if (get().ankiBusy) return;
    set({ ankiBusy: true });
    try {
      const ids = tasks.filter((t) => (t.status === "done") !== done).map((t) => t.id);
      if (!ids.length) return;
      const timer = get().timer;
      if (done && timer && ids.includes(timer.taskId) && !(await get().stopTimer(true, true))) return;
      const results = await dataClient.completeTaskGroup(ids, done);
      await get().refreshDay();
      if (!done || !results.length) return;
      const points = results.reduce((sum, r) => sum + r.awardedPoints, 0);
      if (points > 0) get().celebrate({ kind: "coins", amount: points, x: window.innerWidth / 2, y: window.innerHeight / 2 });
      const rewards = points > 0 ? [`+${formatCoins(points)} 🪙`] : [];
      for (const { sticker } of results) if (sticker) rewards.push(`${sticker.emoji} ${sticker.name}`);
      get().pulseMood("happy");
      const changed = results.map((r) => r.task.id);
      get().pushToast({
        tone: "success",
        message: [`英日 Anki 完成 ${changed.length} 项`, ...rewards].join(" · "),
        undoLabel: "撤销",
        onUndo: async () => {
          try {
            await dataClient.completeTaskGroup(changed, false);
            await get().refreshDay();
          } catch (err) {
            get().pushToast({ tone: "error", message: errMsg(err) });
          }
        }
      });
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
      await get().refreshDay();
    } finally {
      set({ ankiBusy: false });
    }
  },

  completeTask: async (task, done, opts) => {
    // Show the tick at once; the server's answer (or the old state, on failure) follows.
    const showStatus = (status: TaskItem["status"]) =>
      set(({ dayBundle }) => ({
        dayBundle: dayBundle && { ...dayBundle, tasks: dayBundle.tasks.map((t) => (t.id === task.id ? { ...t, status } : t)) }
      }));
    const before = get().dayBundle?.tasks.find((t) => t.id === task.id)?.status;
    try {
      if (done && get().timer?.taskId === task.id && !(await get().stopTimer(true))) return null;
      showStatus(done ? "done" : "pending");
      playSfx(done ? "done" : "tap");
      const res = await dataClient.completeTaskEx(task.id, done, opts?.note ?? null, opts?.actualMinutes ?? null, opts?.makeReview ?? null, opts?.completedParts);
      await get().refreshDay();
      if (res.task.meta.curriculumKey) await get().refreshGoalsAndSections();
      set({ coinBalance: res.coinBalance });
      void get().refreshCompanion();
      if (done) {
        const origin = opts?.origin ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
        if (res.awardedPoints > 0) get().celebrate({ kind: "coins", amount: res.awardedPoints, x: origin.x, y: origin.y });
        if (res.allCoreDone) {
          get().celebrate({ kind: "allCore" });
          get().pulseMood("celebrate", 4000);
        } else {
          get().pulseMood("happy");
        }
        if (res.sticker) get().celebrate({ kind: "sticker", sticker: res.sticker });
        const extras: string[] = [];
        if (res.awardedPoints > 0) extras.push(`+${formatCoins(res.awardedPoints)} 🪙`);
        if (res.mitBonusAwarded > 0) extras.push(`主线全勤 +${formatCoins(res.mitBonusAwarded)}`);
        if (res.reviewItem) extras.push("已进复习池 🔁");
        get().pushToast({
          tone: "success",
          message: `完成「${task.title}」${extras.length ? ` · ${extras.join(" · ")}` : ""}`,
          undoLabel: "撤销",
          onUndo: async () => {
            await dataClient.completeTaskEx(task.id, false);
            await Promise.all([get().refreshDay(), get().refreshGoalsAndSections()]);
          }
        });
      }
      return res;
    } catch (err) {
      if (before) showStatus(before);
      get().pushToast({ tone: "error", message: errMsg(err) });
      return null;
    }
  },

  refreshConfirmations: async () => {
    const cards = await dataClient.agentConfirmations();
    set({ confirmations: cards });
  },

  decide: async (card, index, minutes) => {
    if (get().deciding) return;
    if (index !== null && get().agentRunning) return;
    const timer = get().timer;
    if (timer && index !== null && card.choices[index]?.taskId === timer.taskId) {
      get().pushToast({ tone: "info", message: `「${timer.title}」还在计时，请先结束计时，再核对用时。` });
      return;
    }
    set({ deciding: true });
    try {
      const run = await dataClient.agentDecide(card.runId, index, minutes);
      set((s) => ({
        lastRun: run,
        confirmations: s.confirmations.filter((item) => item.runId !== card.runId),
        inlineReply: s.activeTab === "today" || s.inlineReply?.run?.id === card.runId
          ? { question: s.inlineReply?.question ?? "", text: run.finalMessage, run } : s.inlineReply
      }));
      await Promise.all([get().refreshDay(), get().refreshGoalsAndSections(), get().loadThreads(), get().refreshReviews()]);
      if (run.actions.some((a) => a.tool === "remember" || a.tool === "forget")) await get().refreshMemories();
      get().pushToast({ tone: "success", message: index == null ? "已关闭，计划不变" : "已按你的选择更新" });
    } catch (err) {
      if (index === null) {
        set((s) => ({ confirmations: s.confirmations.filter((item) => item.runId !== card.runId) }));
      }
      get().pushToast({ tone: "error", message: errMsg(err) });
      await get().refreshConfirmations();
    } finally {
      set({ deciding: false });
    }
  },

  loadThreads: async () => {
    try {
      const [threads] = await Promise.all([dataClient.agentListThreads(), get().refreshConfirmations()]);
      set({ threads });
      const current = get().activeThreadId;
      // Keep the open thread; otherwise pick up the last conversation, whatever day it was.
      const latest = threads.find((t) => !t.title.startsWith(WEEKLY_THREAD_PREFIX));
      const target = current && threads.some((t) => t.id === current) ? current : latest?.id ?? null;
      await get().selectThread(target);
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  selectThread: async (id) => {
    // Reloading the open thread keeps what is on screen until the new list is there.
    if (id !== get().activeThreadId) set({ activeThreadId: id, messages: [], messagesLoading: id !== null });
    if (!id) return;
    try {
      const messages = await dataClient.agentMessages(id, 300);
      if (get().activeThreadId === id) set({ messages, messagesLoading: false });
    } catch (err) {
      set({ messagesLoading: false });
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  newThread: async () => {
    const t = await dataClient.agentCreateThread();
    set((s) => ({ threads: [t, ...s.threads] }));
    await get().selectThread(t.id);
  },

  sendToAgent: async (message, opts) => {
    const text = message.trim();
    if (!text || get().deciding) return null;
    if (get().agentRunning) {
      const { queued } = useAgentLive.getState();
      useAgentLive.setState({ queued: { text: queued ? `${queued.text}\n${text}` : text, inline: opts?.inline ?? false } });
      return null;
    }
    playSfx("send");
    const threadId = get().activeThreadId;
    const pending = get().confirmations.filter((card) => !card.stale && (opts?.inline || card.threadId === threadId));
    if (pending.length && /^(确认|确定|可以|好的?|同意|是的?|取消|算了|不用了)[。！!]*$/.test(text)) {
      if (pending.length === 1 && /^(取消|算了|不用了)/.test(text)) {
        await get().decide(pending[0], null, null);
      } else {
        get().pushToast({ tone: "info", message: "请在「等你确认」卡片里点选具体操作，当前计划还没有改动。" });
      }
      return null;
    }
    const optimistic: AgentMessageRecord = {
      id: `local-${uid()}`,
      threadId: threadId ?? "",
      runId: null,
      role: "user",
      content: text,
      reasoning: null,
      toolCalls: [],
      toolCallId: null,
      toolName: null,
      createdAt: new Date().toISOString()
    };
    set((s) => ({
      confirmations: threadId ? s.confirmations.filter((c) => c.threadId !== threadId) : s.confirmations,
      messages: [...s.messages, optimistic],
      inlineReply: opts?.inline ? { question: text, text: "", run: null } : s.inlineReply
    }));
    const { run, error } = await runInForeground(opts?.purpose ?? "chat", threadId, () => dataClient.agentSend(threadId, text, opts?.purpose));
    if (opts?.inline) set({ inlineReply: { question: text, text: run?.finalMessage ?? "", run, error } });
    if (run) get().pulseMood(run.actions.some((a) => a.ok && a.tool === "complete_task") ? "celebrate" : "happy");

    const { queued } = useAgentLive.getState();
    if (queued) {
      useAgentLive.setState({ queued: null });
      // After a card, an error or a stop the user decides what happens next.
      if (run?.status === "done") void get().sendToAgent(queued.text, { inline: queued.inline });
      else useAgentLive.setState(({ draft }) => ({ draft: [queued.text, draft].filter(Boolean).join("\n") }));
    }
    return run;
  },

  planWeek: async () => {
    if (get().agentRunning) return;
    set({ activeThreadId: null, messages: [], agentTab: "chat" });
    await runInForeground("planning", null, () => dataClient.agentWeeklyPlan(true));
  },

  stopAgent: async () => {
    const { runId, stopping } = useAgentLive.getState();
    if (!runId || stopping) return;
    useAgentLive.setState({ stopping: true });
    await dataClient.agentStop(runId).catch(() => useAgentLive.setState({ stopping: false }));
  },

  setAgentTab: (agentTab) => set({ agentTab }),

  announceMemories: (run) => {
    const n = run.actions.filter((a) => a.ok && (a.tool === "remember" || a.tool === "update_agent_state")).length;
    if (!n) return;
    void get().refreshMemories();
    get().pushToast({
      tone: "info",
      message: `${get().settings.mascotName}记住了 ${n} 件关于你的事`,
      actionLabel: "看看",
      onAction: () => {
        set({ agentTab: "memory" });
        get().setActiveTab("agent");
      }
    });
  },

  handleAgentEvent: (e) => {
    // Both desktop windows need the change, even when only one is watching the conversation.
    if (e.kind === "toolResult" && e.name === "update_app_settings") {
      applyAgentEvent(e);
      if (e.ok && e.changed) void refreshPreferences();
      return;
    }
    if (!applyAgentEvent(e)) return;
    if (e.kind === "runStarted" && e.threadId && !get().activeThreadId) set({ activeThreadId: e.threadId });
    if (e.kind === "toolResult" && e.changed) {
      // Let the plan change in front of the user, not only once the whole run is over.
      if (dayRefreshTimer !== null) window.clearTimeout(dayRefreshTimer);
      dayRefreshTimer = window.setTimeout(() => void get().refreshDay(), 120);
    }
  },

  undoRun: async (runId) => {
    try {
      const res = await dataClient.agentUndo(runId);
      await Promise.all([get().refreshDay(), get().refreshGoalsAndSections(), get().loadThreads(), refreshPreferences()]);
      const inline = get().inlineReply;
      if (inline?.run?.id === runId) set({ inlineReply: { ...inline, run: { ...inline.run, undoable: false, status: "undone" } } });
      if (get().lastRun?.id === runId) set({ lastRun: { ...get().lastRun!, undoable: false, status: "undone" } });
      get().pushToast({
        tone: "info",
        message: res.skippedConflicts > 0 ? `已撤销（${res.skippedConflicts} 处你之后改过的地方保留不动）` : "已撤销这次的全部改动 ↩️"
      });
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    }
  },

  clearInlineReply: () => set({ inlineReply: null }),

  startTimer: async (task) => {
    if (get().timerBusy) return;
    const cur = get().timer;
    if (cur && cur.taskId !== task.id) {
      get().pushToast({ tone: "info", message: `先结束「${cur.title}」的计时再开新的哦` });
      return;
    }
    if (cur) return get().resumeTimer();
    set({ timerBusy: true });
    try {
      await dataClient.startFocus(task.id);
      const t: FocusTimer = {
        taskId: task.id, title: task.title, startedAt: Date.now(), accumulatedMs: 0,
        reviewItemId: task.reviewItemId, partCount: task.meta.partKeys?.length
      };
      saveTimer(t);
      set({ timer: t });
      void dataClient.setActiveTimer?.(t)?.catch(() => undefined);
      playSfx("start");
      get().pulseMood("focused", 3000);
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
    } finally {
      set({ timerBusy: false });
    }
  },
  pauseTimer: () => {
    const t = get().timer;
    if (!t || t.startedAt === 0) return;
    const next = pauseAt(t, get().settings.timezone, Date.now(), get().settings.dayStartHour);
    saveTimer(next);
    set({ timer: next });
    void dataClient.setActiveTimer?.(next)?.catch(() => undefined);
  },
  resumeTimer: () => {
    const t = get().timer;
    if (!t || t.startedAt > 0 || get().timerBusy) return;
    const next = { ...t, startedAt: Date.now() };
    saveTimer(next);
    set({ timer: next });
    void dataClient.setActiveTimer?.(next)?.catch(() => undefined);
  },
  stopTimer: async (save, silent = false) => {
    const t = get().timer;
    if (!t || get().timerBusy) return false;
    if (!save) {
      saveTimer(null);
      set({ timer: null });
      void dataClient.setActiveTimer?.(null)?.catch(() => undefined);
      return true;
    }
    const paused = pauseAt(t, get().settings.timezone, Date.now(), get().settings.dayStartHour);
    set({ timer: paused, timerBusy: true });
    saveTimer(paused);
    try {
      const minutes = Math.round(paused.accumulatedMs / 60000);
      const byDay: Record<string, number> = {};
      let total = 0;
      for (const [day, ms] of Object.entries(paused.elapsedByDay ?? {})) {
        const delta = Math.round((total + ms) / 60000) - Math.round(total / 60000);
        if (delta > 0) byDay[day] = delta;
        total += ms;
      }
      if (minutes > 0) await dataClient.saveFocus(t.taskId, byDay);
      if (!silent) playSfx("stop");
      saveTimer(null);
      set({ timer: null });
      void dataClient.setActiveTimer?.(null)?.catch(() => undefined);
      if (silent) return true;
      await get().refreshDay();
      get().pushToast(minutes > 0
        ? { tone: "success", message: `⏱️ 「${t.title}」记录了 ${minutes} 分钟` }
        : { tone: "info", message: "不足半分钟，未写入计时记录" });
      return true;
    } catch (err) {
      get().pushToast({ tone: "error", message: errMsg(err) });
      return false;
    } finally {
      set({ timerBusy: false });
    }
  }
};
});
