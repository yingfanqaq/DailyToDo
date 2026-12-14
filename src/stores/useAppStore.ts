import { create } from "zustand";
import { dataClient } from "../api/tauriTransport";
import type {
  AiConfig,
  AppSettings,
  DayPlanBundle,
  EbbinghausItem,
  Goal,
  HabitBundle,
  HabitGroup,
  InsightsOverview,
  OverlayState,
  QuickNote,
  RewardItem,
  Section,
  ShortcutBinding,
  TabKey
} from "../types";
import { todayYmd } from "../utils/format";

export interface ToastItem {
  id: string;
  message: string;
  tone: "info" | "success" | "error";
  undoLabel?: string;
  onUndo?: () => void | Promise<void>;
}

interface AppStoreState {
  initialized: boolean;
  activeTab: TabKey;
  planDate: string;
  todayDate: string;
  quickCaptureOpen: boolean;
  quickCaptureMode: "note" | "habit";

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

  toasts: ToastItem[];
  lightboxSrc: string | null;

  setActiveTab: (tab: TabKey) => void;
  setPlanDate: (date: string) => Promise<void>;
  openQuickCapture: (mode?: "note" | "habit") => void;
  closeQuickCapture: () => void;
  openLightbox: (src: string) => void;
  closeLightbox: () => void;

  pushToast: (toast: Omit<ToastItem, "id">) => void;
  dismissToast: (id: string) => void;

  bootstrap: () => Promise<void>;
  refreshDay: (date?: string) => Promise<void>;
  refreshGoalsAndSections: () => Promise<void>;
  refreshHabitsAndMall: () => Promise<void>;
  refreshNotesAndReview: () => Promise<void>;
  refreshInsights: () => Promise<void>;
  refreshSettingsAll: () => Promise<void>;
  setCoinBalance: (bal: number) => void;
  setDayBundle: (bundle: DayPlanBundle) => void;
  setOverlay: (overlay: OverlayState) => void;
  setSettings: (settings: AppSettings) => void;
  setUserProfile: (profile: string) => void;
}

const DEFAULT_SETTINGS: AppSettings = {
  timezone: "Asia/Shanghai",
  mitBonusRate: 0.25,
  defaultMitStake: 10,
  weeklyExcusedLimit: 2,
  defaultEstMinutes: 30,
  defaultTaskPoints: 15,
  themeMode: "light",
  fontScale: 1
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

export const useAppStore = create<AppStoreState>((set, get) => ({
  initialized: false,
  activeTab: "today",
  planDate: todayYmd(),
  todayDate: todayYmd(),
  quickCaptureOpen: false,
  quickCaptureMode: "note",

  settings: DEFAULT_SETTINGS,
  aiConfig: { baseUrl: "https://api.deepseek.com", apiKey: "", model: "deepseek-chat" },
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

  toasts: [],
  lightboxSrc: null,

  setActiveTab: (tab) => {
    set({ activeTab: tab });
    if (tab === "insights") {
      void get().refreshInsights();
    } else if (tab === "habits") {
      void get().refreshHabitsAndMall();
    } else if (tab === "notes") {
      void get().refreshNotesAndReview();
    }
  },

  setPlanDate: async (date) => {
    set({ planDate: date });
    await get().refreshDay(date);
  },

  openQuickCapture: (mode = "note") => set({ quickCaptureOpen: true, quickCaptureMode: mode }),
  closeQuickCapture: () => set({ quickCaptureOpen: false }),
  openLightbox: (src) => set({ lightboxSrc: src }),
  closeLightbox: () => set({ lightboxSrc: null }),

  pushToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id }] }));
    window.setTimeout(() => {
      get().dismissToast(id);
    }, toast.onUndo ? 4500 : 2800);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  setCoinBalance: (bal) => set({ coinBalance: bal }),
  setDayBundle: (bundle) =>
    set({
      dayBundle: bundle,
      todayDate: bundle.todayDate,
      coinBalance: bundle.coinBalance,
      sections: bundle.sections
    }),
  setOverlay: (overlay) => set({ overlay }),
  setSettings: (settings) => set({ settings }),
  setUserProfile: (userProfile) => set({ userProfile }),

  bootstrap: async () => {
    try {
      const [
        settings,
        aiConfig,
        userProfile,
        overlay,
        shortcuts,
        dayBundle,
        goals,
        habitGroups,
        habitBundles,
        rewards,
        ebbinghaus
      ] = await Promise.all([
        dataClient.getSettings(),
        dataClient.getAiConfig(),
        dataClient.getUserProfile(),
        dataClient.getOverlayState(),
        dataClient.listShortcuts(),
        dataClient.getDayPlan(),
        dataClient.listGoals(false),
        dataClient.listHabitGroups(),
        dataClient.listHabitBundles(),
        dataClient.listRewards(),
        dataClient.listEbbinghausReview()
      ]);

      set({
        initialized: true,
        settings,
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
        ebbinghaus
      });
    } catch (err) {
      set({ initialized: true });
      get().pushToast({
        tone: "error",
        message: `初始化失败：${err instanceof Error ? err.message : String(err)}`
      });
    }
  },

  refreshDay: async (date) => {
    const target = date ?? get().planDate;
    try {
      const bundle = await dataClient.getDayPlan(target);
      set({
        dayBundle: bundle,
        planDate: bundle.planDate,
        todayDate: bundle.todayDate,
        coinBalance: bundle.coinBalance,
        sections: bundle.sections
      });
    } catch (err) {
      get().pushToast({
        tone: "error",
        message: err instanceof Error ? err.message : String(err)
      });
    }
  },

  refreshGoalsAndSections: async () => {
    try {
      const [sections, goals] = await Promise.all([
        dataClient.listSections(false),
        dataClient.listGoals(false)
      ]);
      set({ sections, goals });
    } catch (err) {
      get().pushToast({
        tone: "error",
        message: err instanceof Error ? err.message : String(err)
      });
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
      get().pushToast({
        tone: "error",
        message: err instanceof Error ? err.message : String(err)
      });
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
      get().pushToast({
        tone: "error",
        message: err instanceof Error ? err.message : String(err)
      });
    }
  },

  refreshInsights: async () => {
    try {
      const insights = await dataClient.getInsightsOverview();
      set({ insights, coinBalance: insights.coinBalance });
    } catch (err) {
      get().pushToast({
        tone: "error",
        message: err instanceof Error ? err.message : String(err)
      });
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
    set({ settings, aiConfig, userProfile, shortcuts, overlay });
  }
}));
