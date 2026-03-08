import {
  type ClipboardEvent as ReactClipboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import { api } from "./api";
import RichEditor from "./components/RichEditor";
import {
  applyClipboardEventPayload,
  buildImageHtml,
  copyImageSourceToClipboard,
  extractFirstImageBlobFromHtml,
  extractSelectionClipboardPayload,
  normalizeHtmlImageSources,
  writeCombinedClipboardInUserGesture,
  writeClipboardPayload
} from "./utils/clipboard";
import {
  clearClipboardDebugLogs,
  formatClipboardDebugLogs,
  logClipboardDebug,
  subscribeClipboardDebug,
  type ClipboardDebugEntry
} from "./utils/clipboardDebug";
import type {
  AppSettings,
  DailyJournalEntry,
  DailyJournalReviewItem,
  DailyTask,
  Habit,
  HabitHistoryItem,
  ListLayoutConfig,
  OverlayState,
  PauseDayResult,
  QuickNote,
  RedemptionLog,
  RewardItem,
  ShortcutBinding,
  TaskPenaltyHistoryItem,
  TaskRetentionMode,
  TaskTemplate,
  ThemeConfig
} from "./types";

type TabKey = "dashboard" | "habits" | "tasks" | "rewards" | "notes" | "journal" | "settings";

type TaskCreateMode = "task" | "template";

type SaveMode = "replace" | "merge";

type SortScope = "habit" | "task" | "reward";
type JournalSearchMode = "all" | "range" | "day";
type ActionNoteDialogKind = "task" | "habit";

type ActionNoteDialogState = {
  kind: ActionNoteDialogKind;
  targetId: string;
  targetLabel: string;
  note: string;
};

const THEME_PRESETS: Record<string, ThemeConfig> = {
  fresh: {
    presetId: "fresh",
    primaryColor: "#1f7a7a",
    accentColor: "#f59e0b",
    bgTint: "#f4f7f5",
    opacity: 0.94,
    radiusScale: 1,
    fontScale: 1,
    shadowLevel: 2
  },
  focus: {
    presetId: "focus",
    primaryColor: "#0b4d7a",
    accentColor: "#ef4444",
    bgTint: "#f3f6fb",
    opacity: 0.9,
    radiusScale: 0.95,
    fontScale: 1,
    shadowLevel: 2
  },
  warm: {
    presetId: "warm",
    primaryColor: "#92400e",
    accentColor: "#16a34a",
    bgTint: "#fcf8f3",
    opacity: 0.93,
    radiusScale: 1.1,
    fontScale: 1.03,
    shadowLevel: 1
  }
};

const DEFAULT_SETTINGS: AppSettings = {
  defaultRetentionDays: 3,
  historyRetentionDays: 30,
  pointsDebtFloor: -50,
  timezone: "Asia/Shanghai",
  missedTaskPenaltyRate: 0.5
};

const DEFAULT_OVERLAY: OverlayState = {
  enabled: false,
  alwaysOnTop: true,
  locked: false,
  x: 80,
  y: 80,
  width: 460,
  height: 740,
  opacity: 0.92
};

const DEFAULT_THEME: ThemeConfig = THEME_PRESETS.fresh;
const DEFAULT_LAYOUT: ListLayoutConfig = {
  habitOrder: [],
  taskOrder: [],
  rewardOrder: []
};

const todayYmd = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const shortcutLabels: Record<string, string> = {
  show_points: "显示当前积分",
  open_habits: "打开习惯页",
  open_tasks: "打开任务页",
  open_rewards: "打开商城页",
  new_task: "新建任务",
  new_habit: "新建习惯",
  complete_task: "完成当前任务",
  redeem_reward: "兑换当前商品",
  toggle_overlay: "切换悬浮窗",
  focus_app: "聚焦应用",
  quick_new_task: "全局快速加任务",
  quick_checkin: "全局快速打卡",
  quick_redeem: "全局快速兑换",
  quick_panel: "全局快捷面板"
};

const shortcutOrder: Record<string, number> = {
  show_points: 0,
  open_habits: 1,
  open_tasks: 2,
  open_rewards: 3,
  new_task: 4,
  new_habit: 5,
  complete_task: 6,
  redeem_reward: 7,
  toggle_overlay: 8,
  focus_app: 9,
  quick_new_task: 10,
  quick_checkin: 11,
  quick_redeem: 12,
  quick_panel: 13
};

function normalizeGlobalAccelerator(input: string): string {
  return input
    .split("+")
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => {
      const lower = token.toLowerCase();
      if (lower === "cmd") return "Command";
      if (lower === "ctrl") return "Control";
      if (lower === "option") return "Alt";
      if (lower === "esc") return "Escape";
      return token.length === 1 ? token.toUpperCase() : token;
    })
    .join("+");
}

function parseShortcut(accelerator: string) {
  const tokens = accelerator
    .split("+")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);

  const expects = {
    meta: false,
    ctrl: false,
    alt: false,
    shift: false,
    key: ""
  };

  for (const token of tokens) {
    if (token === "cmd" || token === "meta") expects.meta = true;
    else if (token === "ctrl" || token === "control") expects.ctrl = true;
    else if (token === "option" || token === "alt") expects.alt = true;
    else if (token === "shift") expects.shift = true;
    else expects.key = token;
  }

  return expects;
}

function shortcutMatches(event: KeyboardEvent, accelerator: string): boolean {
  const parsed = parseShortcut(accelerator);
  const key = event.key.toLowerCase();

  const normalizedKey = key === " " ? "space" : key;
  const expectedKey = parsed.key === "return" ? "enter" : parsed.key;

  if (!expectedKey) return false;
  if (normalizedKey !== expectedKey) return false;

  if (event.metaKey !== parsed.meta) return false;
  if (event.ctrlKey !== parsed.ctrl) return false;
  if (event.altKey !== parsed.alt) return false;
  if (event.shiftKey !== parsed.shift) return false;

  return true;
}

function applyTheme(theme: ThemeConfig) {
  const root = document.documentElement;
  root.style.setProperty("--primary", theme.primaryColor);
  root.style.setProperty("--accent", theme.accentColor);
  root.style.setProperty("--bg-tint", theme.bgTint);
  root.style.setProperty("--app-opacity", String(theme.opacity));
  root.style.setProperty("--radius-scale", String(theme.radiusScale));
  root.style.setProperty("--font-scale", String(theme.fontScale));
  root.style.setProperty("--shadow-level", String(theme.shadowLevel));
}

function formatDate(value: string) {
  return value.replace(/T.*/, "");
}

function formatDateTime(value: string | null): string {
  if (!value) return "-";
  return value.replace("T", " ").replace(/([+-]\d{2}:\d{2}|Z)$/, "");
}

function formatPoints(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  if (Object.is(rounded, -0)) return "0";
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2).replace(/\.?0+$/, "");
}

function taskSourceText(sourceType: string): string {
  return sourceType === "template" ? "预设模板" : "临时任务";
}

function taskStatusText(status: string): string {
  return status === "done" ? "已完成" : "已过期";
}

function taskEventBadge(sourceType: string): string {
  return sourceType === "task_penalty" ? "PENALTY" : "PAUSE";
}

function taskEventTitle(sourceType: string): string {
  return sourceType === "task_penalty" ? "扣分记录" : "暂停日影响记录";
}

function formatPointsDelta(value: number): string {
  if (value > 0) return `+${formatPoints(value)}`;
  return formatPoints(value);
}

function isEditableTarget(target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : null;
  if (!element) return false;
  if (element.closest(".ProseMirror")) return true;
  if (element.closest("[contenteditable='true']")) return true;
  const editableTag = element.closest("input, textarea, select");
  return Boolean(editableTag);
}

function htmlToPlainText(html: string): string {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
}

function journalPreviewHtml(contentHtml?: string | null): string {
  const raw = contentHtml?.trim() ?? "";
  return raw ? raw : "<p>（空记录）</p>";
}

function sortByLayout<T extends { id: string }>(items: T[], order: string[]): T[] {
  if (items.length <= 1) return items;
  const rank = new Map<string, number>();
  order.forEach((id, index) => rank.set(id, index));
  return [...items].sort((a, b) => {
    const ar = rank.get(a.id);
    const br = rank.get(b.id);
    if (ar === undefined && br === undefined) return 0;
    if (ar === undefined) return 1;
    if (br === undefined) return -1;
    return ar - br;
  });
}

function toOptionalNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function toDecimalOrDefault(value: string, fallback = 0): number {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.round(parsed * 100) / 100;
}

function FieldHint({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <div className="hint-field" data-hint={hint}>
      {children}
    </div>
  );
}

function SortableListItem({
  scope,
  itemId,
  className,
  onClick,
  onSortMouseDown,
  children
}: {
  scope: SortScope;
  itemId: string;
  className?: string;
  onClick?: () => void;
  onSortMouseDown: (event: ReactMouseEvent<HTMLLIElement>, scope: SortScope, id: string) => void;
  children: ReactNode;
}) {
  return (
    <li
      className={["sortable-row", className ?? ""].join(" ").trim()}
      data-sort-scope={scope}
      data-sort-id={itemId}
      onClick={onClick}
      onMouseDown={(event) => onSortMouseDown(event, scope, itemId)}
    >
      {children}
    </li>
  );
}

export default function App() {
  const contentRef = useRef<HTMLElement | null>(null);
  const pointerSortStateRef = useRef<{
    scope: SortScope;
    sourceId: string;
    active: boolean;
    targetId: string | null;
    position: "before" | "after";
  } | null>(null);
  const pointerSortCleanupRef = useRef<(() => void) | null>(null);

  const [activeTab, setActiveTab] = useState<TabKey>("dashboard");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("");
  const [statusKey, setStatusKey] = useState(0);

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [overlay, setOverlay] = useState<OverlayState>(DEFAULT_OVERLAY);
  const [theme, setTheme] = useState<ThemeConfig>(DEFAULT_THEME);
  const [launchOnLogin, setLaunchOnLogin] = useState(false);
  const [savingLaunchOnLogin, setSavingLaunchOnLogin] = useState(false);

  const [points, setPoints] = useState(0);
  const [dashboard, setDashboard] = useState({
    pendingTasks: 0,
    carryOverTasks: 0,
    completedToday: 0,
    habitCount: 0,
    rewardCount: 0
  });

  const [habits, setHabits] = useState<Habit[]>([]);
  const [habitHistory, setHabitHistory] = useState<HabitHistoryItem[]>([]);
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [tasks, setTasks] = useState<DailyTask[]>([]);
  const [history, setHistory] = useState<DailyTask[]>([]);
  const [taskPenaltyHistory, setTaskPenaltyHistory] = useState<TaskPenaltyHistoryItem[]>([]);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [redemptionLogs, setRedemptionLogs] = useState<RedemptionLog[]>([]);
  const [layoutConfig, setLayoutConfig] = useState<ListLayoutConfig>(DEFAULT_LAYOUT);

  const [quickNotes, setQuickNotes] = useState<QuickNote[]>([]);
  const [quickNoteQuery, setQuickNoteQuery] = useState("");
  const [showQuickNoteCreator, setShowQuickNoteCreator] = useState(false);
  const [quickNoteCreateDraft, setQuickNoteCreateDraft] = useState("");
  const [quickNoteInlineEditId, setQuickNoteInlineEditId] = useState<string | null>(null);
  const [quickNoteInlineDraft, setQuickNoteInlineDraft] = useState("");
  const [selectedPreviewImageSrc, setSelectedPreviewImageSrc] = useState<string | null>(null);
  const [clipboardLogs, setClipboardLogs] = useState<ClipboardDebugEntry[]>([]);

  const [journalToday, setJournalToday] = useState<DailyJournalEntry | null>(null);
  const [journalTodayDraft, setJournalTodayDraft] = useState("");
  const [journalReview, setJournalReview] = useState<DailyJournalReviewItem[]>([]);
  const [journalHistory, setJournalHistory] = useState<DailyJournalEntry[]>([]);
  const [journalHistoryQuery, setJournalHistoryQuery] = useState("");
  const [journalSearchMode, setJournalSearchMode] = useState<JournalSearchMode>("all");
  const [journalHistoryDate, setJournalHistoryDate] = useState("");
  const [journalRangeStart, setJournalRangeStart] = useState("");
  const [journalRangeEnd, setJournalRangeEnd] = useState("");
  const [journalHistoryCollapsed, setJournalHistoryCollapsed] = useState(true);
  const [journalReviewEditDate, setJournalReviewEditDate] = useState<string | null>(null);
  const [journalReviewEditDraft, setJournalReviewEditDraft] = useState("");
  const [journalHistoryEditId, setJournalHistoryEditId] = useState<string | null>(null);
  const [journalHistoryEditDraft, setJournalHistoryEditDraft] = useState("");

  const [habitQuery, setHabitQuery] = useState("");
  const [habitHistoryQuery, setHabitHistoryQuery] = useState("");
  const [taskQuery, setTaskQuery] = useState("");
  const [taskHistoryQuery, setTaskHistoryQuery] = useState("");
  const [isTaskDayPaused, setIsTaskDayPaused] = useState(false);
  const [rewardQuery, setRewardQuery] = useState("");
  const [dropIndicator, setDropIndicator] = useState<{
    scope: SortScope;
    id: string;
    position: "before" | "after";
  } | null>(null);

  const [shortcuts, setShortcuts] = useState<ShortcutBinding[]>([]);
  const [shortcutDrafts, setShortcutDrafts] = useState<Record<string, ShortcutBinding>>({});

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedHabitId, setSelectedHabitId] = useState<string | null>(null);
  const [selectedRewardId, setSelectedRewardId] = useState<string | null>(null);

  const [showQuickPanel, setShowQuickPanel] = useState(false);
  const [showPointsPanel, setShowPointsPanel] = useState(false);
  const [actionNoteDialog, setActionNoteDialog] = useState<ActionNoteDialogState | null>(null);

  const [habitForm, setHabitForm] = useState({
    name: "",
    pointsPerCheckin: "",
    dailyLimitCount: ""
  });
  const [habitEditId, setHabitEditId] = useState<string | null>(null);
  const [habitEditForm, setHabitEditForm] = useState({
    name: "",
    pointsPerCheckin: "",
    dailyLimitCount: "",
    isArchived: false
  });

  const [taskCreateMode, setTaskCreateMode] = useState<TaskCreateMode>("task");
  const [taskForm, setTaskForm] = useState({
    title: "",
    points: "",
    retentionMode: "expire_today" as TaskRetentionMode,
    retentionDaysOverride: ""
  });
  const [taskEditId, setTaskEditId] = useState<string | null>(null);
  const [taskEditForm, setTaskEditForm] = useState({
    title: "",
    points: "",
    retentionMode: "expire_today" as TaskRetentionMode,
    retentionDaysOverride: ""
  });
  const [templateEditId, setTemplateEditId] = useState<string | null>(null);
  const [templateEditForm, setTemplateEditForm] = useState({
    title: "",
    points: "",
    retentionMode: "expire_today" as TaskRetentionMode,
    retentionDaysOverride: "",
    isActive: true
  });

  const [rewardForm, setRewardForm] = useState({
    name: "",
    costPoints: "",
    limitType: "unlimited" as "unlimited" | "window",
    windowDays: "7",
    maxRedeemInWindow: "1"
  });
  const [rewardEditId, setRewardEditId] = useState<string | null>(null);
  const [rewardEditForm, setRewardEditForm] = useState({
    name: "",
    costPoints: "",
    limitType: "unlimited" as "unlimited" | "window",
    windowDays: "7",
    maxRedeemInWindow: "1"
  });

  const [importMode, setImportMode] = useState<SaveMode>("replace");

  const orderedHabits = useMemo(
    () => sortByLayout(habits, layoutConfig.habitOrder),
    [habits, layoutConfig.habitOrder]
  );
  const orderedTasks = useMemo(
    () => sortByLayout(tasks, layoutConfig.taskOrder),
    [tasks, layoutConfig.taskOrder]
  );
  const orderedRewards = useMemo(
    () => sortByLayout(rewards, layoutConfig.rewardOrder),
    [rewards, layoutConfig.rewardOrder]
  );

  const filteredHabits = useMemo(() => {
    const q = habitQuery.trim().toLowerCase();
    if (!q) return orderedHabits;
    return orderedHabits.filter((habit) => habit.name.toLowerCase().includes(q));
  }, [orderedHabits, habitQuery]);

  const filteredHabitHistory = useMemo(() => {
    const q = habitHistoryQuery.trim().toLowerCase();
    if (!q) return habitHistory;
    return habitHistory.filter((entry) => {
      const haystack = [
        entry.habitName,
        entry.habitId,
        entry.note ?? "",
        entry.createdAt
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [habitHistory, habitHistoryQuery]);

  const filteredTasks = useMemo(() => {
    const q = taskQuery.trim().toLowerCase();
    if (!q) return orderedTasks;
    return orderedTasks.filter((task) => {
      const haystack = `${task.title} ${task.originDate}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [orderedTasks, taskQuery]);

  const filteredRewards = useMemo(() => {
    const q = rewardQuery.trim().toLowerCase();
    if (!q) return orderedRewards;
    return orderedRewards.filter((item) => item.name.toLowerCase().includes(q));
  }, [orderedRewards, rewardQuery]);

  const filteredTaskHistory = useMemo(() => {
    const q = taskHistoryQuery.trim().toLowerCase();
    if (!q) return history;
    return history.filter((task) => {
      const haystack = [
        task.title,
        task.status,
        task.sourceType,
        task.taskDate,
        task.expiresAtDate,
        task.completedAt ?? "",
        task.completionNote ?? ""
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [history, taskHistoryQuery]);

  const mergedTaskHistory = useMemo(() => {
    const q = taskHistoryQuery.trim().toLowerCase();
    const doneExpiredItems = filteredTaskHistory.map((task) => ({
      id: `task:${task.id}`,
      kind: "task" as const,
      sortAt: task.completedAt ?? task.createdAt,
      task
    }));
    const penaltyItems = taskPenaltyHistory
      .filter((entry) => {
        if (!q) return true;
        const haystack = [
          entry.sourceType,
          entry.taskTitle,
          entry.taskId,
          entry.penaltyDate,
          entry.note ?? "",
          entry.createdAt
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      })
      .map((entry) => ({
        id: `penalty:${entry.id}`,
        kind: "penalty" as const,
        sortAt: entry.createdAt,
        entry
      }));

    return [...doneExpiredItems, ...penaltyItems].sort((a, b) => b.sortAt.localeCompare(a.sortAt));
  }, [filteredTaskHistory, taskHistoryQuery, taskPenaltyHistory]);

  const rewardNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of rewards) {
      map.set(item.id, item.name);
    }
    return map;
  }, [rewards]);

  const filteredQuickNotes = useMemo(() => {
    const q = quickNoteQuery.trim().toLowerCase();
    if (!q) return quickNotes;
    return quickNotes.filter((note) => {
      const haystack = `${note.contentText}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [quickNotes, quickNoteQuery]);

  const filteredJournalHistory = useMemo(() => {
    const q = journalHistoryQuery.trim().toLowerCase();
    return journalHistory.filter((entry) => {
      if (journalSearchMode === "range") {
        if (journalRangeStart && entry.entryDate < journalRangeStart) return false;
        if (journalRangeEnd && entry.entryDate > journalRangeEnd) return false;
      } else if (journalSearchMode === "day" && journalHistoryDate && entry.entryDate !== journalHistoryDate) {
        return false;
      }
      if (!q) return true;
      const haystack = `${entry.contentText} ${entry.entryDate}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [
    journalHistory,
    journalHistoryDate,
    journalHistoryQuery,
    journalSearchMode,
    journalRangeEnd,
    journalRangeStart
  ]);

  const carryOverTasks = useMemo(
    () => filteredTasks.filter((task) => task.originDate < todayYmd()),
    [filteredTasks]
  );

  const todayTasks = useMemo(
    () => filteredTasks.filter((task) => task.originDate >= todayYmd()),
    [filteredTasks]
  );

  const sortedShortcutDrafts = useMemo(
    () =>
      Object.values(shortcutDrafts).sort((a, b) => {
        const scopeOrder = a.scope === b.scope ? 0 : a.scope === "in_app" ? -1 : 1;
        if (scopeOrder !== 0) return scopeOrder;
        return (shortcutOrder[a.actionId] ?? 999) - (shortcutOrder[b.actionId] ?? 999);
      }),
    [shortcutDrafts]
  );

  const clipboardLogText = useMemo(
    () => formatClipboardDebugLogs(clipboardLogs),
    [clipboardLogs]
  );

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const unsubscribe = subscribeClipboardDebug(setClipboardLogs);
    logClipboardDebug("app", "clipboard_debug_ready", {
      hasNavigatorClipboard: typeof navigator !== "undefined" && Boolean(navigator.clipboard),
      hasClipboardItem: typeof window !== "undefined" && "ClipboardItem" in window
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const onUnload = () => {
      api.saveWindowMetrics().catch(() => undefined);
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);

  useEffect(() => {
    const drafts: Record<string, ShortcutBinding> = {};
    for (const item of shortcuts) {
      drafts[`${item.scope}:${item.actionId}`] = { ...item };
    }
    setShortcutDrafts(drafts);
  }, [shortcuts]);

  useEffect(() => {
    return () => {
      pointerSortCleanupRef.current?.();
      pointerSortCleanupRef.current = null;
      document.body.classList.remove("sorting-active");
    };
  }, []);

  useEffect(() => {
    setSelectedPreviewImageSrc(null);
  }, [activeTab, quickNoteInlineEditId]);

  const loadAll = async (options?: { showLoading?: boolean; preserveScroll?: boolean }) => {
    const showLoading = options?.showLoading ?? false;
    const preserveScroll = options?.preserveScroll ?? false;
    const previousScroll = preserveScroll
      ? {
          top: contentRef.current?.scrollTop ?? 0,
          left: contentRef.current?.scrollLeft ?? 0
        }
      : null;

    if (showLoading) {
      setLoading(true);
    }
    setError(null);

    try {
      await api.runDailyReset();
      const [
        settingsRes,
        overlayRes,
        themeRes,
        summaryRes,
        layoutRes,
        habitsRes,
        habitHistoryRes,
        templatesRes,
        tasksRes,
        historyRes,
        penaltyHistoryRes,
        rewardsRes,
        redemptionLogsRes,
        shortcutsRes,
        quickNotesRes,
        journalTodayRes,
        journalReviewRes,
        journalHistoryRes,
        pausedTodayRes
      ] = await Promise.all([
        api.getSettings(),
        api.getOverlayState(),
        api.getThemeConfig(),
        api.getDashboardSummary(),
        api.getListLayoutConfig(),
        api.listHabits(),
        api.listHabitHistory(undefined, 500),
        api.listTaskTemplates(),
        api.listTodayTasks(),
        api.listTaskHistory(500),
        api.listTaskPenaltyHistory(undefined, 500),
        api.listRewardItems(),
        api.listRedemptionLogs(120),
        api.listShortcutBindings(),
        api.listQuickNotes(undefined, 5000),
        api.getTodayDailyJournalEntry(),
        api.listDailyJournalReview(),
        api.listDailyJournalHistory(undefined, undefined, 5000),
        api.isTaskDayPaused()
      ]);

      setSettings({
        ...DEFAULT_SETTINGS,
        ...settingsRes,
        missedTaskPenaltyRate: settingsRes.missedTaskPenaltyRate ?? DEFAULT_SETTINGS.missedTaskPenaltyRate
      });
      setOverlay(overlayRes);
      setTheme(themeRes);
      setPoints(summaryRes.currentPoints);
      setDashboard(summaryRes);
      setLayoutConfig(layoutRes);
      setHabits(habitsRes);
      setHabitHistory(habitHistoryRes);
      setTemplates(templatesRes);
      setTasks(tasksRes);
      setHistory(historyRes);
      setTaskPenaltyHistory(penaltyHistoryRes);
      setRewards(rewardsRes);
      setRedemptionLogs(redemptionLogsRes);
      setShortcuts(shortcutsRes);
      setQuickNotes(quickNotesRes);
      setJournalToday(journalTodayRes);
      setJournalTodayDraft(journalTodayRes.contentHtml || "");
      setJournalReview(journalReviewRes);
      setJournalHistory(journalHistoryRes);
      if (journalReviewEditDate && !journalReviewRes.some((item) => item.targetDate === journalReviewEditDate)) {
        setJournalReviewEditDate(null);
        setJournalReviewEditDraft("");
      }
      if (journalHistoryEditId && !journalHistoryRes.some((entry) => entry.id === journalHistoryEditId)) {
        setJournalHistoryEditId(null);
        setJournalHistoryEditDraft("");
      }
      setIsTaskDayPaused(pausedTodayRes);

      try {
        setLaunchOnLogin(await api.getLaunchOnLoginEnabled());
      } catch {
        setLaunchOnLogin(false);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
    } finally {
      if (showLoading) {
        setLoading(false);
      }
      if (previousScroll) {
        window.requestAnimationFrame(() => {
          const content = contentRef.current;
          if (!content) return;
          content.scrollTop = previousScroll.top;
          content.scrollLeft = previousScroll.left;
        });
      }
    }
  };

  useEffect(() => {
    void loadAll({ showLoading: true });
  }, []);

  useEffect(() => {
    if (!journalToday) return;
    const currentHtml = journalToday.contentHtml || "";
    if (journalTodayDraft === currentHtml) return;

    const timer = window.setTimeout(() => {
      const entryDate = journalToday.entryDate;
      const draft = journalTodayDraft;
      void (async () => {
        try {
          const saved = await api.saveDailyJournalEntry({
            entryDate,
            contentHtml: draft,
            contentText: htmlToPlainText(draft)
          });
          setJournalToday(saved);
          setJournalHistory(await api.listDailyJournalHistory(undefined, undefined, 5000));
        } catch {
          // auto-save failure should not block editing flow
        }
      })();
    }, 900);

    return () => window.clearTimeout(timer);
  }, [journalToday, journalTodayDraft]);

  const showStatus = (message: string) => {
    setStatus(message);
    setStatusKey((value) => value + 1);
    window.setTimeout(() => {
      setStatus((current) => (current === message ? "" : current));
    }, 2000);
  };

  const beginEditHabit = (habit: Habit) => {
    setSelectedHabitId(habit.id);
    setHabitEditId(habit.id);
    setHabitEditForm({
      name: habit.name,
      pointsPerCheckin: formatPoints(habit.pointsPerCheckin),
      dailyLimitCount: habit.dailyLimitCount ? String(habit.dailyLimitCount) : "",
      isArchived: habit.isArchived
    });
  };

  const saveHabitEdit = async () => {
    if (!habitEditId) return;
    await api.updateHabit({
      id: habitEditId,
      name: habitEditForm.name,
      pointsPerCheckin: toDecimalOrDefault(habitEditForm.pointsPerCheckin, 0),
      dailyLimitCount: toOptionalNumber(habitEditForm.dailyLimitCount),
      isArchived: habitEditForm.isArchived
    });
    setHabitEditId(null);
    await loadAll({ preserveScroll: true });
    showStatus("习惯修改已保存。");
  };

  const beginEditTask = (task: DailyTask) => {
    setSelectedTaskId(task.id);
    setTaskEditId(task.id);
    setTaskEditForm({
      title: task.title,
      points: formatPoints(task.points),
      retentionMode: task.retentionMode as TaskRetentionMode,
      retentionDaysOverride: task.retentionDays ? String(task.retentionDays) : ""
    });
  };

  const saveTaskEdit = async () => {
    if (!taskEditId) return;
    await api.updateDailyTask({
      id: taskEditId,
      title: taskEditForm.title,
      points: toDecimalOrDefault(taskEditForm.points, 0),
      retentionMode: taskEditForm.retentionMode,
      retentionDaysOverride: taskEditForm.retentionMode === "retain_k_days"
        ? toOptionalNumber(taskEditForm.retentionDaysOverride)
        : null
    });
    setTaskEditId(null);
    await loadAll({ preserveScroll: true });
    showStatus("任务修改已保存。");
  };

  const beginEditTemplate = (template: TaskTemplate) => {
    setTemplateEditId(template.id);
    setTemplateEditForm({
      title: template.title,
      points: formatPoints(template.points),
      retentionMode: template.retentionMode as TaskRetentionMode,
      retentionDaysOverride: template.retentionDaysOverride ? String(template.retentionDaysOverride) : "",
      isActive: template.isActive
    });
  };

  const saveTemplateEdit = async () => {
    if (!templateEditId) return;
    await api.updateTaskTemplate({
      id: templateEditId,
      title: templateEditForm.title,
      points: toDecimalOrDefault(templateEditForm.points, 0),
      retentionMode: templateEditForm.retentionMode,
      retentionDaysOverride: templateEditForm.retentionMode === "retain_k_days"
        ? toOptionalNumber(templateEditForm.retentionDaysOverride)
        : null,
      isActive: templateEditForm.isActive
    });
    setTemplateEditId(null);
    await loadAll({ preserveScroll: true });
    showStatus("预设模板修改已保存。");
  };

  const beginEditReward = (item: RewardItem) => {
    setSelectedRewardId(item.id);
    setRewardEditId(item.id);
    setRewardEditForm({
      name: item.name,
      costPoints: formatPoints(item.costPoints),
      limitType: item.limitType,
      windowDays: item.windowDays ? String(item.windowDays) : "7",
      maxRedeemInWindow: item.maxRedeemInWindow ? String(item.maxRedeemInWindow) : "1"
    });
  };

  const saveRewardEdit = async () => {
    if (!rewardEditId) return;
    await api.updateRewardItem({
      id: rewardEditId,
      name: rewardEditForm.name,
      costPoints: toDecimalOrDefault(rewardEditForm.costPoints, 0),
      limitType: rewardEditForm.limitType,
      windowDays: rewardEditForm.limitType === "window" ? toOptionalNumber(rewardEditForm.windowDays) : null,
      maxRedeemInWindow:
        rewardEditForm.limitType === "window" ? toOptionalNumber(rewardEditForm.maxRedeemInWindow) : null
    });
    setRewardEditId(null);
    await loadAll({ preserveScroll: true });
    showStatus("商品修改已保存。");
  };

  const completeTaskById = async (taskId: string | null, note?: string) => {
    const id = taskId ?? orderedTasks[0]?.id;
    if (!id) return;
    await api.completeDailyTask(id, note?.trim() ? note.trim() : undefined);
    setSelectedTaskId(null);
    await loadAll({ preserveScroll: true });
    showStatus("任务完成，积分已增加。");
  };

  const pauseTodayTaskFlow = async () => {
    try {
      const result: PauseDayResult = await api.pauseTaskDay();
      await loadAll({ preserveScroll: true });
      if (result.alreadyPaused) {
        showStatus(`今天(${result.pauseDate})已是暂停日。`);
      } else {
        showStatus(
          `已暂停 ${result.pauseDate}：无积分完成${result.completedWithoutPoints}项，顺延跨天${result.deferredCarryOverTasks}项。`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const checkinHabitById = async (habitId: string | null, note?: string) => {
    const id = habitId ?? orderedHabits.find((habit) => !habit.isArchived)?.id;
    if (!id) return;
    await api.checkinHabit(id, note?.trim() ? note.trim() : undefined);
    setSelectedHabitId(id);
    await loadAll({ preserveScroll: true });
    showStatus("习惯打卡成功。");
  };

  const redeemById = async (rewardId: string | null) => {
    const id = rewardId ?? orderedRewards[0]?.id;
    if (!id) return;
    await api.redeemReward(id);
    setSelectedRewardId(id);
    await loadAll({ preserveScroll: true });
    showStatus("兑换成功，已扣除积分。");
  };

  const openTaskActionNoteDialog = (taskId: string | null) => {
    const id = taskId ?? orderedTasks[0]?.id;
    if (!id) return;
    const task = orderedTasks.find((item) => item.id === id);
    setShowQuickPanel(false);
    setActionNoteDialog({
      kind: "task",
      targetId: id,
      targetLabel: task?.title ?? "任务",
      note: ""
    });
  };

  const openHabitActionNoteDialog = (habitId: string | null) => {
    const id = habitId ?? orderedHabits.find((habit) => !habit.isArchived)?.id;
    if (!id) return;
    const habit = orderedHabits.find((item) => item.id === id);
    setShowQuickPanel(false);
    setActionNoteDialog({
      kind: "habit",
      targetId: id,
      targetLabel: habit?.name ?? "习惯",
      note: ""
    });
  };

  const submitActionNoteDialog = async () => {
    if (!actionNoteDialog) return;
    try {
      const note = actionNoteDialog.note.trim();
      if (actionNoteDialog.kind === "task") {
        await completeTaskById(actionNoteDialog.targetId, note);
      } else {
        await checkinHabitById(actionNoteDialog.targetId, note);
      }
      setActionNoteDialog(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const reorderSection = async (
    scope: SortScope,
    sourceId: string,
    targetId: string,
    position: "before" | "after"
  ) => {
    const currentOrder =
      scope === "habit"
        ? orderedHabits.map((item) => item.id)
        : scope === "task"
          ? orderedTasks.map((item) => item.id)
          : orderedRewards.map((item) => item.id);
    const nextOrder = [...currentOrder];
    const sourceIndex = nextOrder.indexOf(sourceId);
    const targetIndex = nextOrder.indexOf(targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;
    if (sourceId === targetId) return;

    const [moved] = nextOrder.splice(sourceIndex, 1);
    const adjustedTarget = sourceIndex < targetIndex ? targetIndex - 1 : targetIndex;
    const insertIndex = position === "before" ? adjustedTarget : adjustedTarget + 1;
    nextOrder.splice(insertIndex, 0, moved);
    if (nextOrder.join("|") === currentOrder.join("|")) return;

    const nextLayout: ListLayoutConfig =
      scope === "habit"
        ? { ...layoutConfig, habitOrder: nextOrder }
        : scope === "task"
          ? { ...layoutConfig, taskOrder: nextOrder }
          : { ...layoutConfig, rewardOrder: nextOrder };

    setLayoutConfig(nextLayout);
    await api.saveListLayoutConfig(nextLayout);
  };

  const handleSortMouseDown = (
    event: ReactMouseEvent<HTMLLIElement>,
    scope: SortScope,
    sourceId: string
  ) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, input, select, textarea, a, label, [contenteditable='true'], [data-no-drag='true']")) {
      return;
    }

    const startX = event.clientX;
    const startY = event.clientY;

    pointerSortCleanupRef.current?.();
    pointerSortCleanupRef.current = null;
    pointerSortStateRef.current = {
      scope,
      sourceId,
      active: false,
      targetId: null,
      position: "before"
    };

    const onMouseMove = (moveEvent: MouseEvent) => {
      const state = pointerSortStateRef.current;
      if (!state) return;

      const dx = Math.abs(moveEvent.clientX - startX);
      const dy = Math.abs(moveEvent.clientY - startY);
      if (!state.active && dx + dy < 6) return;

      if (!state.active) {
        state.active = true;
        document.body.classList.add("sorting-active");
      }

      moveEvent.preventDefault();

      const content = contentRef.current;
      if (content) {
        const bounds = content.getBoundingClientRect();
        const threshold = 36;
        if (moveEvent.clientY < bounds.top + threshold) {
          content.scrollBy({ top: -14, behavior: "auto" });
        } else if (moveEvent.clientY > bounds.bottom - threshold) {
          content.scrollBy({ top: 14, behavior: "auto" });
        }
      }

      const hit = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY) as HTMLElement | null;
      const row = hit?.closest("li[data-sort-scope][data-sort-id]") as HTMLLIElement | null;
      if (!row) {
        state.targetId = null;
        setDropIndicator(null);
        return;
      }
      const targetScope = row.dataset.sortScope as SortScope | undefined;
      const targetId = row.dataset.sortId;
      if (!targetId || targetScope !== state.scope) {
        state.targetId = null;
        setDropIndicator(null);
        return;
      }

      const rect = row.getBoundingClientRect();
      const position: "before" | "after" =
        moveEvent.clientY < rect.top + rect.height / 2 ? "before" : "after";
      state.targetId = targetId;
      state.position = position;
      setDropIndicator({ scope: state.scope, id: targetId, position });
    };

    const finish = () => {
      const state = pointerSortStateRef.current;
      if (!state) return;

      pointerSortCleanupRef.current?.();
      pointerSortCleanupRef.current = null;
      pointerSortStateRef.current = null;
      document.body.classList.remove("sorting-active");
      setDropIndicator(null);

      if (!state.active || !state.targetId || state.targetId === state.sourceId) return;

      void reorderSection(state.scope, state.sourceId, state.targetId, state.position)
        .then(() => showStatus("排序已更新。"))
        .catch((err) => setError(err instanceof Error ? err.message : String(err)));
    };

    const onMouseUp = () => {
      finish();
    };

    const onWindowBlur = () => {
      finish();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") {
        finish();
      }
    };

    const onEscape = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape") {
        finish();
      }
    };

    pointerSortCleanupRef.current = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("keydown", onEscape);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("keydown", onEscape);
  };

  const beginEditQuickNote = (note: QuickNote) => {
    setShowQuickNoteCreator(false);
    setQuickNoteInlineEditId(note.id);
    setQuickNoteInlineDraft(note.contentHtml);
    setSelectedPreviewImageSrc(null);
  };

  const cancelQuickNoteInlineEdit = () => {
    setQuickNoteInlineEditId(null);
    setQuickNoteInlineDraft("");
    setSelectedPreviewImageSrc(null);
  };

  const newQuickNote = () => {
    setShowQuickNoteCreator(true);
    setQuickNoteInlineEditId(null);
    setQuickNoteInlineDraft("");
    setQuickNoteCreateDraft("");
    setSelectedPreviewImageSrc(null);
  };

  const saveQuickNoteCreate = async () => {
    try {
      await api.createQuickNote({
        title: "",
        contentHtml: quickNoteCreateDraft,
        contentText: htmlToPlainText(quickNoteCreateDraft)
      });
      setQuickNoteCreateDraft("");
      setShowQuickNoteCreator(false);
      setQuickNoteInlineEditId(null);
      setQuickNoteInlineDraft("");
      setQuickNotes(await api.listQuickNotes(undefined, 5000));
      showStatus("记录已新增。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveQuickNoteInline = async (noteId: string) => {
    try {
      await api.updateQuickNote({
        id: noteId,
        title: "",
        contentHtml: quickNoteInlineDraft,
        contentText: htmlToPlainText(quickNoteInlineDraft)
      });
      cancelQuickNoteInlineEdit();
      setQuickNotes(await api.listQuickNotes(undefined, 5000));
      showStatus("记录已更新。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const removeQuickNote = async (noteId: string) => {
    try {
      await api.deleteQuickNote(noteId);
      if (quickNoteInlineEditId === noteId) {
        cancelQuickNoteInlineEdit();
      }
      setQuickNotes(await api.listQuickNotes(undefined, 5000));
      showStatus("记录已删除。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const copyClipboardDebugReport = async () => {
    const report = formatClipboardDebugLogs(clipboardLogs);
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(report);
      } else {
        throw new Error("当前环境不支持 navigator.clipboard.writeText");
      }
      showStatus("复制调试日志已复制。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const clearClipboardDebugReport = () => {
    clearClipboardDebugLogs();
    showStatus("复制调试日志已清空。");
  };

  const copyPreviewImageSource = async (source: string) => {
    if (!source.trim()) return;
    logClipboardDebug("preview", "copy_image_start", {
      sourceLength: source.length,
      sourceHead: source.slice(0, 64)
    });
    try {
      await copyImageSourceToClipboard(source);
      logClipboardDebug("preview", "copy_image_success", {
        sourceLength: source.length
      });
      showStatus("图片已复制。");
    } catch (err) {
      logClipboardDebug("preview", "copy_image_failed", {
        error: err instanceof Error ? err.message : String(err)
      }, "error");
      showStatus("复制图片失败，请重试。");
    }
  };

  const handlePreviewCopy = (event: ReactClipboardEvent<HTMLElement>) => {
    const selection = window.getSelection();
    const selectedText = selection?.toString() ?? "";
    const payload = extractSelectionClipboardPayload(selection);
    const htmlLength = payload?.html.length ?? 0;
    const htmlHasImage = payload ? /<img[\s>]/i.test(payload.html) : false;
    logClipboardDebug("preview", "copy_event", {
      selectionTextLength: selectedText.length,
      selectedImage: Boolean(selectedPreviewImageSrc),
      hasClipboardData: Boolean(event.clipboardData),
      hasPayload: Boolean(payload),
      payloadHtmlLength: htmlLength,
      payloadHasImage: htmlHasImage
    });

    if (payload) {
      event.preventDefault();
      const eventApplied = applyClipboardEventPayload(event.clipboardData, payload);
      logClipboardDebug("preview", "copy_event_payload", {
        eventApplied,
        payloadHtmlLength: payload.html.length,
        payloadTextLength: payload.text.length,
        payloadHasImage: /<img[\s>]/i.test(payload.html)
      });

      void (async () => {
        let normalizedHtml = payload.html;
        if (payload.html) {
          try {
            normalizedHtml = await normalizeHtmlImageSources(payload.html);
          } catch (err) {
            logClipboardDebug("preview", "copy_html_normalize_failed", {
              error: err instanceof Error ? err.message : String(err)
            }, "warn");
            normalizedHtml = payload.html;
          }
        }

        const wroteCombinedInGesture = await writeCombinedClipboardInUserGesture({
          html: normalizedHtml,
          text: payload.text
        });
        if (wroteCombinedInGesture) {
          logClipboardDebug("preview", "copy_use_combined_gesture_path", {
            htmlLength: normalizedHtml.length,
            textLength: payload.text.length
          });
          return;
        }
        try {
          const hasImage = /<img[\s>]/i.test(normalizedHtml);
          const imageBlob = hasImage
            ? await extractFirstImageBlobFromHtml(normalizedHtml)
            : null;
          await writeClipboardPayload({
            text: payload.text,
            html: normalizedHtml || undefined,
            imageBlob: imageBlob ?? undefined,
            preferCombinedRichWrite: Boolean(hasImage && imageBlob && normalizedHtml)
          });
          logClipboardDebug("preview", "copy_system_write_success", {
            normalizedHtmlLength: normalizedHtml.length,
            normalizedHasImage: /<img[\s>]/i.test(normalizedHtml),
            mirroredImage: Boolean(imageBlob)
          });
        } catch (err) {
          logClipboardDebug("preview", "copy_system_write_failed", {
            error: err instanceof Error ? err.message : String(err)
          }, "error");
        }
      })();
      return;
    }

    if (selectedText.trim()) return;

    if (!selectedPreviewImageSrc) return;
    event.preventDefault();
    const wrote = applyClipboardEventPayload(event.clipboardData, {
      html: buildImageHtml(selectedPreviewImageSrc),
      text: ""
    });
    if (!wrote) {
      logClipboardDebug("preview", "copy_event_datatransfer_missing", {}, "warn");
      void copyPreviewImageSource(selectedPreviewImageSrc);
    }
  };

  const handlePreviewContentClick = (event: ReactMouseEvent<HTMLElement>) => {
    const container = event.currentTarget;
    container.querySelectorAll("img.preview-selected").forEach((node) => {
      node.classList.remove("preview-selected");
    });
    container.focus();

    const target = event.target as HTMLElement;
    const image = target.closest("img");
    if (!image) {
      logClipboardDebug("preview", "click_clear_image_selection", {});
      setSelectedPreviewImageSrc(null);
      return;
    }

    const src = image.getAttribute("src")?.trim() || "";
    if (!src) {
      logClipboardDebug("preview", "click_image_without_src", {}, "warn");
      setSelectedPreviewImageSrc(null);
      return;
    }

    image.classList.add("preview-selected");
    logClipboardDebug("preview", "click_select_image", {
      sourceLength: src.length
    });
    setSelectedPreviewImageSrc(src);
  };

  const handlePreviewContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    const image = target.closest("img");
    if (!image) return;

    const src = image.getAttribute("src")?.trim() || "";
    if (!src) return;

    logClipboardDebug("preview", "contextmenu_on_image", {
      sourceLength: src.length,
      useNativeContextMenu: true
    });
    setSelectedPreviewImageSrc(src);
  };

  const saveTodayJournal = async () => {
    try {
      const entryDate = journalToday?.entryDate ?? todayYmd();
      const saved = await api.saveDailyJournalEntry({
        entryDate,
        contentHtml: journalTodayDraft,
        contentText: htmlToPlainText(journalTodayDraft)
      });
      setJournalToday(saved);
      setJournalTodayDraft(journalTodayDraft);
      setJournalReview(await api.listDailyJournalReview());
      setJournalHistory(await api.listDailyJournalHistory(undefined, undefined, 5000));
      showStatus("每日总结已保存。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const beginEditJournalReview = (item: DailyJournalReviewItem) => {
    setJournalReviewEditDate(item.targetDate);
    setJournalReviewEditDraft(item.entry?.contentHtml || "");
  };

  const cancelJournalReviewEdit = () => {
    setJournalReviewEditDate(null);
    setJournalReviewEditDraft("");
  };

  const saveJournalReviewEdit = async (targetDate: string) => {
    if (!journalReviewEditDate || journalReviewEditDate !== targetDate) return;
    try {
      const saved = await api.saveDailyJournalEntry({
        entryDate: targetDate,
        contentHtml: journalReviewEditDraft,
        contentText: htmlToPlainText(journalReviewEditDraft)
      });

      const [nextHistory, nextReview] = await Promise.all([
        api.listDailyJournalHistory(undefined, undefined, 5000),
        api.listDailyJournalReview()
      ]);
      setJournalHistory(nextHistory);
      setJournalReview(nextReview);

      if (journalToday?.entryDate === saved.entryDate) {
        setJournalToday(saved);
        setJournalTodayDraft(saved.contentHtml || "");
      }

      cancelJournalReviewEdit();
      showStatus(`已保存 ${saved.entryDate} 的复习记录。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const beginEditJournalHistory = (entry: DailyJournalEntry) => {
    setJournalHistoryEditId(entry.id);
    setJournalHistoryEditDraft(entry.contentHtml || "");
  };

  const cancelJournalHistoryEdit = () => {
    setJournalHistoryEditId(null);
    setJournalHistoryEditDraft("");
  };

  const saveJournalHistoryEdit = async (entry: DailyJournalEntry) => {
    if (journalHistoryEditId !== entry.id) return;
    try {
      const saved = await api.saveDailyJournalEntry({
        entryDate: entry.entryDate,
        contentHtml: journalHistoryEditDraft,
        contentText: htmlToPlainText(journalHistoryEditDraft)
      });

      const [nextHistory, nextReview] = await Promise.all([
        api.listDailyJournalHistory(undefined, undefined, 5000),
        api.listDailyJournalReview()
      ]);
      setJournalHistory(nextHistory);
      setJournalReview(nextReview);

      if (journalToday?.entryDate === saved.entryDate) {
        setJournalToday(saved);
        setJournalTodayDraft(saved.contentHtml || "");
      }

      cancelJournalHistoryEdit();
      showStatus(`已保存 ${saved.entryDate} 的历史记录。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const toggleOverlay = async () => {
    try {
      if (overlay.enabled) {
        await api.disableOverlayWindow();
        let latest = await api.getOverlayState();
        if (latest.enabled || latest.alwaysOnTop) {
          latest = await api.updateOverlayState({
            ...latest,
            enabled: false,
            alwaysOnTop: false,
            width: Math.max(latest.width, 320),
            height: Math.max(latest.height, 360)
          });
        }
        setOverlay(latest);
        if (latest.enabled) {
          showStatus("退出悬浮未生效，请重试一次。");
        } else {
          showStatus("已退出悬浮窗模式。");
        }
      } else {
        await api.enableOverlayWindow();
        const latest = await api.getOverlayState();
        setOverlay(latest);
        showStatus("悬浮窗模式已开启。");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleShortcutAction = async (actionId: string) => {
    try {
      switch (actionId) {
        case "show_points":
          setShowPointsPanel(true);
          showStatus(`当前积分: ${formatPoints(points)}`);
          break;
        case "open_habits":
          setActiveTab("habits");
          break;
        case "open_tasks":
          setActiveTab("tasks");
          break;
        case "open_rewards":
          setActiveTab("rewards");
          break;
        case "new_task":
        case "quick_new_task":
          setActiveTab("tasks");
          setTaskCreateMode("task");
          break;
        case "new_habit":
          setActiveTab("habits");
          break;
        case "complete_task":
          openTaskActionNoteDialog(selectedTaskId);
          break;
        case "redeem_reward":
        case "quick_redeem":
          await redeemById(selectedRewardId);
          break;
        case "quick_checkin":
          openHabitActionNoteDialog(selectedHabitId);
          break;
        case "focus_app": {
          const win = getCurrentWindow();
          await win.show();
          await win.setFocus();
          break;
        }
        case "quick_panel":
          setShowQuickPanel(true);
          break;
        case "toggle_overlay":
          await toggleOverlay();
          break;
        default:
          break;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (actionNoteDialog) return;
      if (event.defaultPrevented) return;
      const key = event.key.toLowerCase();
      const withMeta = event.metaKey || event.ctrlKey;
      if (withMeta && key === "c" && selectedPreviewImageSrc && !isEditableTarget(event.target)) {
        const selectedText = window.getSelection()?.toString() ?? "";
        if (!selectedText.trim()) {
          logClipboardDebug("preview", "keydown_copy_selected_image", {
            withMeta,
            selectedImage: true,
            selectedTextLength: selectedText.length
          });
          event.preventDefault();
          if (typeof document.execCommand === "function") {
            document.execCommand("copy");
            logClipboardDebug("preview", "keydown_exec_command_copy", { used: true });
          } else {
            logClipboardDebug("preview", "keydown_exec_command_unavailable", {}, "warn");
            void copyPreviewImageSource(selectedPreviewImageSrc);
          }
          return;
        }
      }
      if (isEditableTarget(event.target)) return;
      if (withMeta && ["c", "x", "v", "a"].includes(key)) {
        return;
      }
      const inAppShortcuts = shortcuts.filter((item) => item.scope === "in_app" && item.enabled);
      const matched = inAppShortcuts.find((item) => shortcutMatches(event, item.accelerator));
      if (!matched) return;
      event.preventDefault();
      void handleShortcutAction(matched.actionId);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    actionNoteDialog,
    shortcuts,
    selectedTaskId,
    selectedRewardId,
    selectedHabitId,
    orderedTasks,
    orderedRewards,
    orderedHabits,
    overlay,
    points,
    selectedPreviewImageSrc
  ]);

  useEffect(() => {
    let disposed = false;

    const setupGlobal = async () => {
      try {
        await unregisterAll();
        const globalShortcuts = shortcuts.filter((item) => item.scope === "global" && item.enabled);
        for (const shortcut of globalShortcuts) {
          const accelerator = normalizeGlobalAccelerator(shortcut.accelerator);
          await register(accelerator, () => {
            if (disposed) return;
            void handleShortcutAction(shortcut.actionId);
          });
        }
      } catch {
        // no-op: some shortcuts may conflict with system-level bindings
      }
    };

    void setupGlobal();

    return () => {
      disposed = true;
      void unregisterAll();
    };
  }, [shortcuts, selectedTaskId, selectedRewardId, selectedHabitId, orderedTasks, orderedRewards, orderedHabits, overlay, points]);

  const saveSettings = async () => {
    try {
      const updated = await api.updateSettings({
        defaultRetentionDays: settings.defaultRetentionDays,
        historyRetentionDays: settings.historyRetentionDays,
        pointsDebtFloor: settings.pointsDebtFloor,
        timezone: settings.timezone,
        missedTaskPenaltyRate: settings.missedTaskPenaltyRate
      });
      setSettings(updated);
      showStatus("设置已保存。");
      await loadAll({ showLoading: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveLaunchOnLoginSetting = async () => {
    setSavingLaunchOnLogin(true);
    try {
      setLaunchOnLogin(await api.setLaunchOnLoginEnabled(launchOnLogin));
      showStatus("开机启动设置已保存。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingLaunchOnLogin(false);
    }
  };

  const saveTheme = async () => {
    try {
      const updated = await api.saveThemeConfig(theme);
      setTheme(updated);
      showStatus("主题已保存。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const resetTheme = async () => {
    try {
      const updated = await api.resetThemeConfig();
      setTheme(updated);
      showStatus("主题已恢复默认。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveOverlay = async () => {
    try {
      const updated = await api.updateOverlayState(overlay);
      setOverlay(updated);
      showStatus("悬浮窗参数已更新。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveShortcut = async (binding: ShortcutBinding) => {
    try {
      await api.saveShortcutBinding(binding);
      const all = await api.listShortcutBindings();
      setShortcuts(all);
      showStatus("快捷键已保存。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const resetShortcuts = async () => {
    try {
      const all = await api.resetShortcutBindings();
      setShortcuts(all);
      showStatus("快捷键已恢复默认。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportData = async () => {
    try {
      const raw = await api.exportData();
      const blob = new Blob([raw], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `dailytodo-backup-${todayYmd()}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      showStatus("数据导出成功。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportData = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      await api.importData(text, importMode);
      await loadAll({ showLoading: true });
      showStatus("数据导入成功。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (loading) {
    return (
      <div className="loading-shell">
        <h1>DailyTodo</h1>
        <p>正在加载你的本地数据...</p>
      </div>
    );
  }

  return (
    <div className={`app-shell ${overlay.enabled ? "overlay-mode" : ""}`}>
      <div className="bg-shape shape-a" />
      <div className="bg-shape shape-b" />

      <header className="app-header card">
        <div>
          <h1>DailyTodo</h1>
          <p>本地离线 · 你的个人任务系统</p>
        </div>
        <button className="points-highlight" onClick={() => setShowPointsPanel(true)}>
          <span>当前积分</span>
          <strong>{formatPoints(points)}</strong>
          <small>快捷键: Cmd+0</small>
        </button>
        <div className="header-actions">
          <button onClick={() => void toggleOverlay()}>{overlay.enabled ? "退出悬浮" : "开启悬浮"}</button>
          <button onClick={() => void loadAll({ showLoading: true })}>刷新</button>
        </div>
      </header>

      <main className="layout">
        <aside className="sidebar card">
          {(["dashboard", "habits", "tasks", "rewards", "notes", "journal", "settings"] as TabKey[]).map((tab) => (
            <button
              key={tab}
              className={tab === activeTab ? "active" : ""}
              onClick={() => setActiveTab(tab)}
            >
              {tab === "dashboard" && "仪表盘"}
              {tab === "habits" && "习惯"}
              {tab === "tasks" && "每日任务"}
              {tab === "rewards" && "积分商城"}
              {tab === "notes" && "随手记录"}
              {tab === "journal" && "每日总结"}
              {tab === "settings" && "设置"}
            </button>
          ))}
        </aside>

        <section
          className="content card"
          ref={(element) => {
            contentRef.current = element;
          }}
        >
          {activeTab === "dashboard" && (
            <div className="tab-grid">
              <div className="metric-card">
                <strong>{dashboard.pendingTasks}</strong>
                <span>待完成任务</span>
              </div>
              <div className="metric-card">
                <strong>{dashboard.carryOverTasks}</strong>
                <span>跨天保留任务</span>
              </div>
              <div className="metric-card">
                <strong>{dashboard.completedToday}</strong>
                <span>今日完成</span>
              </div>
              <div className="metric-card">
                <strong>{dashboard.habitCount}</strong>
                <span>习惯数量</span>
              </div>

              <div className="panel card-inner">
                <h3>今日任务速览</h3>
                <ul className="simple-list">
                  {orderedTasks.slice(0, 8).map((task) => (
                    <li
                      key={task.id}
                      className={task.id === selectedTaskId ? "selected" : ""}
                      onClick={() => setSelectedTaskId(task.id)}
                    >
                      <span>
                        {task.originDate < todayYmd() ? `[${task.originDate}] ` : ""}
                        {task.title}
                      </span>
                      <span>{formatPointsDelta(task.points)}</span>
                    </li>
                  ))}
                  {orderedTasks.length === 0 && <li className="empty">今天还没有待办任务</li>}
                </ul>
                <div className="row-actions">
                  <button onClick={() => openTaskActionNoteDialog(selectedTaskId)}>完成选中任务</button>
                </div>
              </div>

              <div className="panel card-inner">
                <h3>习惯速打卡</h3>
                <ul className="simple-list">
                  {orderedHabits
                    .filter((habit) => !habit.isArchived)
                    .slice(0, 8)
                    .map((habit) => (
                      <li
                        key={habit.id}
                        className={habit.id === selectedHabitId ? "selected" : ""}
                        onClick={() => setSelectedHabitId(habit.id)}
                      >
                        <span>{habit.name}</span>
                        <span>{formatPointsDelta(habit.pointsPerCheckin)}</span>
                      </li>
                    ))}
                  {orderedHabits.length === 0 && <li className="empty">先添加一个习惯</li>}
                </ul>
                <div className="row-actions">
                  <button onClick={() => openHabitActionNoteDialog(selectedHabitId)}>打卡选中习惯</button>
                </div>
              </div>
            </div>
          )}

          {activeTab === "habits" && (
            <div className="tab-section">
              <h2>习惯</h2>
              <p className="helper-text">
                说明: “停用”表示暂时不参与打卡推荐，但数据会保留，后续可重新启用。支持搜索与上下拖动排序。
              </p>
              <input
                placeholder="搜索习惯名称"
                value={habitQuery}
                onChange={(event) => setHabitQuery(event.target.value)}
              />
              <form
                className="form-grid"
                onSubmit={(event) => {
                  event.preventDefault();
                  void (async () => {
                    try {
                      await api.createHabit({
                        name: habitForm.name,
                        pointsPerCheckin: toDecimalOrDefault(habitForm.pointsPerCheckin, 0),
                        dailyLimitCount: toOptionalNumber(habitForm.dailyLimitCount)
                      });
                      setHabitForm({ name: "", pointsPerCheckin: "", dailyLimitCount: "" });
                      await loadAll({ preserveScroll: true });
                      showStatus("习惯已创建。");
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    }
                  })();
                }}
              >
                <FieldHint hint="习惯名称: 用于显示和搜索。\n建议: 6~40 字，避免和其他习惯重名。">
                  <input
                    placeholder="习惯名称"
                    value={habitForm.name}
                    onChange={(event) => setHabitForm((prev) => ({ ...prev, name: event.target.value }))}
                    required
                  />
                </FieldHint>
                <FieldHint hint="每次积分: 支持小数与负数。\n规范: 可为空，保存时空值按 0 处理。">
                  <input
                    type="number"
                    step="0.01"
                    placeholder="可填正负积分"
                    value={habitForm.pointsPerCheckin}
                    onChange={(event) =>
                      setHabitForm((prev) => ({ ...prev, pointsPerCheckin: event.target.value }))
                    }
                  />
                </FieldHint>
                <FieldHint hint="每日上限: 限制同一习惯每天最多打卡次数。\n规范: 留空=不限，填写时必须 >= 1。">
                  <input
                    type="number"
                    min={1}
                    placeholder="每日上限(可空)"
                    value={habitForm.dailyLimitCount}
                    onChange={(event) =>
                      setHabitForm((prev) => ({ ...prev, dailyLimitCount: event.target.value }))
                    }
                  />
                </FieldHint>
                <button type="submit">添加习惯</button>
              </form>

              {habitEditId && (
                <div className="panel card-inner">
                  <h3>编辑习惯</h3>
                  <div className="form-grid">
                    <input
                      placeholder="习惯名称"
                      value={habitEditForm.name}
                      onChange={(event) =>
                        setHabitEditForm((prev) => ({ ...prev, name: event.target.value }))
                      }
                    />
                    <input
                      type="number"
                      step="0.01"
                      placeholder="可填正负积分"
                      value={habitEditForm.pointsPerCheckin}
                      onChange={(event) =>
                        setHabitEditForm((prev) => ({
                          ...prev,
                          pointsPerCheckin: event.target.value
                        }))
                      }
                    />
                    <input
                      type="number"
                      min={1}
                      placeholder="每日上限(可空)"
                      value={habitEditForm.dailyLimitCount}
                      onChange={(event) =>
                        setHabitEditForm((prev) => ({ ...prev, dailyLimitCount: event.target.value }))
                      }
                    />
                    <label className="inline-check">
                      停用
                      <input
                        type="checkbox"
                        checked={habitEditForm.isArchived}
                        onChange={(event) =>
                          setHabitEditForm((prev) => ({ ...prev, isArchived: event.target.checked }))
                        }
                      />
                    </label>
                  </div>
                  <div className="row-actions">
                    <button onClick={() => void saveHabitEdit()}>保存修改</button>
                    <button
                      className="ghost"
                      onClick={() => {
                        setHabitEditId(null);
                      }}
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}

              <ul className="entity-list">
                {filteredHabits.map((habit) => (
                  <SortableListItem
                    key={habit.id}
                    scope="habit"
                    itemId={habit.id}
                    className={[
                      habit.id === selectedHabitId ? "selected" : "",
                      dropIndicator?.scope === "habit" && dropIndicator.id === habit.id
                        ? dropIndicator.position === "before"
                          ? "drop-before"
                          : "drop-after"
                        : ""
                    ].join(" ").trim()}
                    onClick={() => setSelectedHabitId(habit.id)}
                    onSortMouseDown={handleSortMouseDown}
                  >
                        <div>
                          <strong>
                            <span className="drag-handle" title="拖动排序">
                              ↕
                            </span>
                            {habit.name}
                          </strong>
                          <p>
                            {formatPointsDelta(habit.pointsPerCheckin)} 分 / 次
                            {habit.dailyLimitCount ? ` · 每日上限 ${habit.dailyLimitCount} 次` : " · 不限次"}
                            {habit.isArchived ? " · 已停用" : ""}
                          </p>
                        </div>
                        <div className="row-actions">
                          <button
                            onClick={(event) => {
                              event.stopPropagation();
                              openHabitActionNoteDialog(habit.id);
                            }}
                            disabled={habit.isArchived}
                          >
                            打卡
                          </button>
                          <button
                            className="ghost"
                            onClick={(event) => {
                              event.stopPropagation();
                              beginEditHabit(habit);
                            }}
                          >
                            编辑
                          </button>
                          <button
                            onClick={(event) => {
                              event.stopPropagation();
                              const next = !habit.isArchived;
                              void api
                                .updateHabit({
                                  id: habit.id,
                                  name: habit.name,
                                  pointsPerCheckin: habit.pointsPerCheckin,
                                  dailyLimitCount: habit.dailyLimitCount,
                                  isArchived: next
                                })
                                .then(() => loadAll({ preserveScroll: true }))
                                .catch((err) => setError(err instanceof Error ? err.message : String(err)));
                            }}
                          >
                            {habit.isArchived ? "启用" : "停用"}
                          </button>
                          <button
                            className="danger"
                            onClick={(event) => {
                              event.stopPropagation();
                              void api
                                .deleteHabit(habit.id)
                                .then(() => loadAll({ preserveScroll: true }))
                                .catch((err) => setError(err instanceof Error ? err.message : String(err)));
                            }}
                          >
                            删除
                          </button>
                        </div>
                  </SortableListItem>
                ))}
                {filteredHabits.length === 0 && <li className="empty">没有匹配的习惯</li>}
              </ul>

              <div className="panel card-inner">
                <div className="history-toolbar">
                  <h3>习惯打卡历史</h3>
                  <input
                    className="history-search-input"
                    placeholder="搜索习惯历史（名称/备注/时间）"
                    value={habitHistoryQuery}
                    onChange={(event) => setHabitHistoryQuery(event.target.value)}
                  />
                </div>
                <ul className="entity-list compact history-list history-scroll task-history-scroll">
                  {filteredHabitHistory.map((entry) => (
                    <li key={entry.id}>
                      <div>
                        <strong>{entry.habitName}</strong>
                        <p className="history-meta">
                          积分变化: {formatPointsDelta(entry.delta)} · 时间: {formatDateTime(entry.createdAt)}
                        </p>
                        <p className="history-meta">
                          备注: {entry.note?.trim() ? entry.note : "-"} · 习惯ID: {entry.habitId}
                        </p>
                      </div>
                      <span className="history-badge habit">HABIT</span>
                    </li>
                  ))}
                  {filteredHabitHistory.length === 0 && <li className="empty">暂无习惯历史记录</li>}
                </ul>
              </div>
            </div>
          )}

          {activeTab === "tasks" && (
            <div className="tab-section">
              <h2>每日任务</h2>
              <p className="helper-text">
                支持搜索与上下拖动排序，聚焦输入框可查看字段规范提示。
                {isTaskDayPaused ? " 今日已启用任务暂停日：任务冻结且不计倒计时/扣分。" : ""}
              </p>
              <input
                placeholder="搜索任务标题或日期"
                value={taskQuery}
                onChange={(event) => setTaskQuery(event.target.value)}
              />
              <form
                className="form-grid"
                onSubmit={(event) => {
                  event.preventDefault();
                  void (async () => {
                    try {
                      if (taskCreateMode === "template") {
                        await api.createTaskTemplate({
                          title: taskForm.title,
                          points: toDecimalOrDefault(taskForm.points, 0),
                          retentionMode: taskForm.retentionMode,
                          retentionDaysOverride: taskForm.retentionMode === "retain_k_days"
                            ? toOptionalNumber(taskForm.retentionDaysOverride)
                            : null,
                          isActive: true
                        });
                        showStatus("预设任务模板已添加。");
                      } else {
                        await api.createTask({
                          title: taskForm.title,
                          points: toDecimalOrDefault(taskForm.points, 0),
                          sourceType: "ad_hoc",
                          retentionMode: taskForm.retentionMode,
                          retentionDaysOverride: taskForm.retentionMode === "retain_k_days"
                            ? toOptionalNumber(taskForm.retentionDaysOverride)
                            : null
                        });
                        showStatus("任务已添加到今日列表。");
                      }
                      setTaskForm({
                        title: "",
                        points: "",
                        retentionMode: "expire_today",
                        retentionDaysOverride: ""
                      });
                      await loadAll({ preserveScroll: true });
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    }
                  })();
                }}
              >
                <FieldHint hint="创建类型: 临时任务仅加入当天；预设模板会按天自动生成。\n建议: 重复性事务选模板。">
                  <select
                    value={taskCreateMode}
                    onChange={(event) => setTaskCreateMode(event.target.value as TaskCreateMode)}
                  >
                    <option value="task">添加当天临时任务</option>
                    <option value="template">添加每日预设模板</option>
                  </select>
                </FieldHint>
                <FieldHint hint="标题: 任务在列表里的显示名称。\n建议: 用动词开头，避免含糊命名。">
                  <input
                    placeholder={taskCreateMode === "template" ? "模板标题" : "任务标题"}
                    value={taskForm.title}
                    onChange={(event) => setTaskForm((prev) => ({ ...prev, title: event.target.value }))}
                    required
                  />
                </FieldHint>
                <FieldHint hint="积分: 完成后增减的积分，支持小数。\n规范: 可为空，保存时空值按 0 处理。">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={taskForm.points}
                    onChange={(event) => setTaskForm((prev) => ({ ...prev, points: event.target.value }))}
                  />
                </FieldHint>
                <FieldHint hint="保留策略: 当天清除=次日过期；保留 k 天=跨天继续显示。">
                  <select
                    value={taskForm.retentionMode}
                    onChange={(event) =>
                      setTaskForm((prev) => ({
                        ...prev,
                        retentionMode: event.target.value as TaskRetentionMode
                      }))
                    }
                  >
                    <option value="expire_today">当天清除</option>
                    <option value="retain_k_days">最多保留 k 天</option>
                  </select>
                </FieldHint>
                {taskForm.retentionMode === "retain_k_days" && (
                <FieldHint hint={`保留天数 k: 不填则用全局默认 ${settings.defaultRetentionDays} 天。\n规范: 必须是 >= 0 的整数，0 表示当天清除。`}>
                  <input
                    type="number"
                    min={0}
                    placeholder={`k天(默认${settings.defaultRetentionDays})`}
                    value={taskForm.retentionDaysOverride}
                    onChange={(event) =>
                      setTaskForm((prev) => ({ ...prev, retentionDaysOverride: event.target.value }))
                      }
                    />
                  </FieldHint>
                )}
                <button type="submit">保存</button>
              </form>

              {taskEditId && (
                <div className="panel card-inner">
                  <h3>编辑选中任务</h3>
                  <div className="form-grid">
                    <input
                      placeholder="任务标题"
                      value={taskEditForm.title}
                      onChange={(event) =>
                        setTaskEditForm((prev) => ({ ...prev, title: event.target.value }))
                      }
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={taskEditForm.points}
                      onChange={(event) =>
                        setTaskEditForm((prev) => ({ ...prev, points: event.target.value }))
                      }
                    />
                    <select
                      value={taskEditForm.retentionMode}
                      onChange={(event) =>
                        setTaskEditForm((prev) => ({
                          ...prev,
                          retentionMode: event.target.value as TaskRetentionMode
                        }))
                      }
                    >
                      <option value="expire_today">当天清除</option>
                      <option value="retain_k_days">最多保留 k 天</option>
                    </select>
                    {taskEditForm.retentionMode === "retain_k_days" && (
                      <input
                        type="number"
                        min={0}
                        placeholder={`k天(默认${settings.defaultRetentionDays})`}
                        value={taskEditForm.retentionDaysOverride}
                        onChange={(event) =>
                          setTaskEditForm((prev) => ({ ...prev, retentionDaysOverride: event.target.value }))
                        }
                      />
                    )}
                  </div>
                  <div className="row-actions">
                    <button onClick={() => void saveTaskEdit()}>保存任务修改</button>
                    <button
                      className="danger"
                      onClick={() =>
                        void api
                          .deleteDailyTask(taskEditId)
                          .then(() => loadAll({ preserveScroll: true }))
                          .then(() => {
                            setTaskEditId(null);
                            showStatus("任务已删除。");
                          })
                          .catch((err) => setError(err instanceof Error ? err.message : String(err)))
                      }
                    >
                      删除任务
                    </button>
                    <button className="ghost" onClick={() => setTaskEditId(null)}>
                      取消
                    </button>
                  </div>
                </div>
              )}

              <div className="columns">
                <div className="panel card-inner">
                  <h3>今日任务</h3>
                  <ul className="entity-list compact">
                    {todayTasks.map((task) => (
                      <SortableListItem
                        key={task.id}
                        scope="task"
                        itemId={task.id}
                        className={[
                          task.id === selectedTaskId ? "selected" : "",
                          dropIndicator?.scope === "task" && dropIndicator.id === task.id
                            ? dropIndicator.position === "before"
                              ? "drop-before"
                              : "drop-after"
                            : ""
                        ].join(" ").trim()}
                        onClick={() => setSelectedTaskId(task.id)}
                        onSortMouseDown={handleSortMouseDown}
                      >
                            <div>
                              <strong>
                                <span className="drag-handle" title="拖动排序">
                                  ↕
                                </span>
                                {task.title}
                              </strong>
                              <p>{formatPointsDelta(task.points)} 分</p>
                            </div>
                            <div className="row-actions">
                              <button
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openTaskActionNoteDialog(task.id);
                                }}
                              >
                                完成
                              </button>
                              <button
                                className="ghost"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  beginEditTask(task);
                                }}
                              >
                                编辑
                              </button>
                            </div>
                      </SortableListItem>
                    ))}
                    {todayTasks.length === 0 && <li className="empty">暂无今日任务</li>}
                  </ul>
                </div>
                <div className="panel card-inner">
                  <h3>跨天保留任务</h3>
                  <ul className="entity-list compact">
                    {carryOverTasks.map((task) => (
                      <SortableListItem
                        key={task.id}
                        scope="task"
                        itemId={task.id}
                        className={[
                          task.id === selectedTaskId ? "selected" : "",
                          dropIndicator?.scope === "task" && dropIndicator.id === task.id
                            ? dropIndicator.position === "before"
                              ? "drop-before"
                              : "drop-after"
                            : ""
                        ].join(" ").trim()}
                        onClick={() => setSelectedTaskId(task.id)}
                        onSortMouseDown={handleSortMouseDown}
                      >
                            <div>
                              <strong>
                                <span className="drag-handle" title="拖动排序">
                                  ↕
                                </span>
                                [{task.originDate}] {task.title}
                              </strong>
                              <p>{formatPointsDelta(task.points)} 分</p>
                            </div>
                            <div className="row-actions">
                              <button
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openTaskActionNoteDialog(task.id);
                                }}
                              >
                                完成
                              </button>
                              <button
                                className="ghost"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  beginEditTask(task);
                                }}
                              >
                                编辑
                              </button>
                            </div>
                      </SortableListItem>
                    ))}
                    {carryOverTasks.length === 0 && <li className="empty">没有跨天任务</li>}
                  </ul>
                </div>
              </div>

              <div className="row-actions">
                <button onClick={() => openTaskActionNoteDialog(selectedTaskId)}>完成选中任务</button>
                <button
                  className={isTaskDayPaused ? "ghost" : ""}
                  onClick={() => void pauseTodayTaskFlow()}
                >
                  {isTaskDayPaused ? "今日已暂停" : "暂停今日任务流"}
                </button>
              </div>

              <div className="panel card-inner">
                <h3>预设模板管理</h3>
                {templateEditId && (
                  <div className="form-grid form-edit">
                    <input
                      placeholder="模板标题"
                      value={templateEditForm.title}
                      onChange={(event) =>
                        setTemplateEditForm((prev) => ({ ...prev, title: event.target.value }))
                      }
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={templateEditForm.points}
                      onChange={(event) =>
                        setTemplateEditForm((prev) => ({ ...prev, points: event.target.value }))
                      }
                    />
                    <select
                      value={templateEditForm.retentionMode}
                      onChange={(event) =>
                        setTemplateEditForm((prev) => ({
                          ...prev,
                          retentionMode: event.target.value as TaskRetentionMode
                        }))
                      }
                    >
                      <option value="expire_today">当天清除</option>
                      <option value="retain_k_days">最多保留 k 天</option>
                    </select>
                    {templateEditForm.retentionMode === "retain_k_days" && (
                      <input
                        type="number"
                        min={0}
                        placeholder={`k天(默认${settings.defaultRetentionDays})`}
                        value={templateEditForm.retentionDaysOverride}
                        onChange={(event) =>
                          setTemplateEditForm((prev) => ({
                            ...prev,
                            retentionDaysOverride: event.target.value
                          }))
                        }
                      />
                    )}
                    <label className="inline-check">
                      启用
                      <input
                        type="checkbox"
                        checked={templateEditForm.isActive}
                        onChange={(event) =>
                          setTemplateEditForm((prev) => ({ ...prev, isActive: event.target.checked }))
                        }
                      />
                    </label>
                    <div className="row-actions">
                      <button onClick={() => void saveTemplateEdit()}>保存模板</button>
                      <button className="ghost" onClick={() => setTemplateEditId(null)}>
                        取消
                      </button>
                    </div>
                  </div>
                )}
                <ul className="entity-list compact">
                  {templates.map((template) => (
                    <li key={template.id}>
                      <div>
                        <strong>{template.title}</strong>
                        <p>
                          {formatPointsDelta(template.points)} 分 · {template.retentionMode === "expire_today" ? "当天清除" : "保留k天"}
                          {template.retentionDaysOverride !== null ? `(${template.retentionDaysOverride})` : "(跟随全局k)"}
                          {template.isActive ? " · 已启用" : " · 已停用"}
                        </p>
                      </div>
                      <div className="row-actions">
                        <button className="ghost" onClick={() => beginEditTemplate(template)}>
                          编辑
                        </button>
                        <button
                          onClick={() =>
                            void api
                              .updateTaskTemplate({
                                id: template.id,
                                title: template.title,
                                points: template.points,
                                retentionMode: template.retentionMode,
                                retentionDaysOverride: template.retentionDaysOverride,
                                isActive: !template.isActive
                              })
                              .then(() => loadAll({ preserveScroll: true }))
                              .catch((err) => setError(err instanceof Error ? err.message : String(err)))
                          }
                        >
                          {template.isActive ? "停用" : "启用"}
                        </button>
                        <button
                          className="danger"
                          onClick={() =>
                            void api
                              .deleteTaskTemplate(template.id)
                              .then(() => loadAll({ preserveScroll: true }))
                              .catch((err) => setError(err instanceof Error ? err.message : String(err)))
                          }
                        >
                          删除
                        </button>
                      </div>
                    </li>
                  ))}
                  {templates.length === 0 && <li className="empty">暂无预设模板</li>}
                </ul>
              </div>

              <div className="panel card-inner">
                <div className="history-toolbar">
                  <h3>任务历史（完成/过期/扣分/暂停影响）</h3>
                  <input
                    className="history-search-input"
                    placeholder="搜索任务历史（标题/日期/状态/备注/暂停）"
                    value={taskHistoryQuery}
                    onChange={(event) => setTaskHistoryQuery(event.target.value)}
                  />
                </div>
                <ul className="entity-list compact history-list history-scroll task-history-scroll">
                  {mergedTaskHistory.map((item) =>
                    item.kind === "task" ? (
                      <li key={item.id}>
                        <div>
                          <strong>{item.task.title}</strong>
                          <p className="history-meta">
                            状态: {taskStatusText(item.task.status)} · 来源: {taskSourceText(item.task.sourceType)} · 分值: {formatPointsDelta(item.task.points)}
                          </p>
                          <p className="history-meta">
                            任务日期: {item.task.taskDate} · 到期日期: {item.task.expiresAtDate} · 完成时间: {formatDateTime(item.task.completedAt)}
                          </p>
                          <p className="history-meta">
                            备注: {item.task.completionNote?.trim() ? item.task.completionNote : "-"}
                          </p>
                        </div>
                        <span className={`history-badge ${item.task.status === "done" ? "done" : "expired"}`}>
                          {item.task.status === "done" ? "DONE" : "EXPIRED"}
                        </span>
                      </li>
                    ) : (
                      <li key={item.id}>
                        <div>
                          <strong>{item.entry.taskTitle}</strong>
                          <p className="history-meta">
                            {taskEventTitle(item.entry.sourceType)}日期: {item.entry.penaltyDate || "-"} · 积分变化: {formatPointsDelta(item.entry.delta)}
                          </p>
                          <p className="history-meta">
                            记录时间: {formatDateTime(item.entry.createdAt)} · 任务ID: {item.entry.taskId === "__pause_day__" ? "-" : item.entry.taskId}
                          </p>
                          <p className="history-meta">
                            备注: {item.entry.note?.trim() ? item.entry.note : "-"}
                          </p>
                        </div>
                        <span className={`history-badge ${item.entry.sourceType === "task_penalty" ? "penalty" : "habit"}`}>
                          {taskEventBadge(item.entry.sourceType)}
                        </span>
                      </li>
                    )
                  )}
                  {mergedTaskHistory.length === 0 && <li className="empty">暂无任务历史记录</li>}
                </ul>
              </div>
            </div>
          )}

          {activeTab === "rewards" && (
            <div className="tab-section">
              <h2>积分商城</h2>
              <p className="helper-text">支持搜索与上下拖动排序，聚焦输入框可查看字段规范提示。</p>
              <input
                placeholder="搜索商品名称"
                value={rewardQuery}
                onChange={(event) => setRewardQuery(event.target.value)}
              />
              <form
                className="form-grid"
                onSubmit={(event) => {
                  event.preventDefault();
                  void (async () => {
                    try {
                      await api.createRewardItem({
                        name: rewardForm.name,
                        costPoints: toDecimalOrDefault(rewardForm.costPoints, 0),
                        limitType: rewardForm.limitType,
                        windowDays: rewardForm.limitType === "window" ? toOptionalNumber(rewardForm.windowDays) : null,
                        maxRedeemInWindow:
                          rewardForm.limitType === "window"
                            ? toOptionalNumber(rewardForm.maxRedeemInWindow)
                            : null
                      });
                      setRewardForm({
                        name: "",
                        costPoints: "",
                        limitType: "unlimited",
                        windowDays: "7",
                        maxRedeemInWindow: "1"
                      });
                      await loadAll({ preserveScroll: true });
                      showStatus("商品已添加。");
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    }
                  })();
                }}
              >
                <FieldHint hint="商品名称: 用于兑换列表展示。\n建议: 清晰描述兑换内容。">
                  <input
                    placeholder="商品名称"
                    value={rewardForm.name}
                    onChange={(event) => setRewardForm((prev) => ({ ...prev, name: event.target.value }))}
                    required
                  />
                </FieldHint>
                <FieldHint hint="价格积分: 兑换该商品扣除的积分，支持小数。\n规范: 可为空，保存时空值按 0 处理。">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={rewardForm.costPoints}
                    onChange={(event) =>
                      setRewardForm((prev) => ({ ...prev, costPoints: event.target.value }))
                    }
                  />
                </FieldHint>
                <FieldHint hint="限购方式: 永久不限购 或 按周期限购。">
                  <select
                    value={rewardForm.limitType}
                    onChange={(event) =>
                      setRewardForm((prev) => ({
                        ...prev,
                        limitType: event.target.value as "unlimited" | "window"
                      }))
                    }
                  >
                    <option value="unlimited">永久不限购</option>
                    <option value="window">按周期限购</option>
                  </select>
                </FieldHint>
                {rewardForm.limitType === "window" && (
                  <>
                    <FieldHint hint="周期天数 N: 统计近 N 天内的兑换次数。\n规范: 必须是 >= 1 的整数。">
                      <input
                        type="number"
                        min={1}
                        value={rewardForm.windowDays}
                        onChange={(event) =>
                          setRewardForm((prev) => ({ ...prev, windowDays: event.target.value }))
                        }
                        placeholder="周期天数N"
                      />
                    </FieldHint>
                    <FieldHint hint="上限份数 M: 每个周期内最多可兑换 M 次。\n规范: 必须是 >= 1 的整数。">
                      <input
                        type="number"
                        min={1}
                        value={rewardForm.maxRedeemInWindow}
                        onChange={(event) =>
                          setRewardForm((prev) => ({ ...prev, maxRedeemInWindow: event.target.value }))
                        }
                        placeholder="每周期最多M份"
                      />
                    </FieldHint>
                  </>
                )}
                <button type="submit">添加商品</button>
              </form>

              {rewardEditId && (
                <div className="panel card-inner">
                  <h3>编辑商品</h3>
                  <div className="form-grid">
                    <input
                      placeholder="商品名称"
                      value={rewardEditForm.name}
                      onChange={(event) =>
                        setRewardEditForm((prev) => ({ ...prev, name: event.target.value }))
                      }
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={rewardEditForm.costPoints}
                      onChange={(event) =>
                        setRewardEditForm((prev) => ({ ...prev, costPoints: event.target.value }))
                      }
                    />
                    <select
                      value={rewardEditForm.limitType}
                      onChange={(event) =>
                        setRewardEditForm((prev) => ({
                          ...prev,
                          limitType: event.target.value as "unlimited" | "window"
                        }))
                      }
                    >
                      <option value="unlimited">永久不限购</option>
                      <option value="window">按周期限购</option>
                    </select>
                    {rewardEditForm.limitType === "window" && (
                      <>
                        <input
                          type="number"
                          min={1}
                          placeholder="周期天数N"
                          value={rewardEditForm.windowDays}
                          onChange={(event) =>
                            setRewardEditForm((prev) => ({ ...prev, windowDays: event.target.value }))
                          }
                        />
                        <input
                          type="number"
                          min={1}
                          placeholder="每周期最多M份"
                          value={rewardEditForm.maxRedeemInWindow}
                          onChange={(event) =>
                            setRewardEditForm((prev) => ({
                              ...prev,
                              maxRedeemInWindow: event.target.value
                            }))
                          }
                        />
                      </>
                    )}
                  </div>
                  <div className="row-actions">
                    <button onClick={() => void saveRewardEdit()}>保存商品修改</button>
                    <button className="ghost" onClick={() => setRewardEditId(null)}>
                      取消
                    </button>
                  </div>
                </div>
              )}

              <ul className="entity-list">
                {filteredRewards.map((item) => (
                  <SortableListItem
                    key={item.id}
                    scope="reward"
                    itemId={item.id}
                    className={[
                      item.id === selectedRewardId ? "selected" : "",
                      dropIndicator?.scope === "reward" && dropIndicator.id === item.id
                        ? dropIndicator.position === "before"
                          ? "drop-before"
                          : "drop-after"
                        : ""
                    ].join(" ").trim()}
                    onClick={() => setSelectedRewardId(item.id)}
                    onSortMouseDown={handleSortMouseDown}
                  >
                        <div>
                          <strong>
                            <span className="drag-handle" title="拖动排序">
                              ↕
                            </span>
                            {item.name}
                          </strong>
                          <p>
                            价格 {formatPoints(item.costPoints)} 分 ·
                            {item.limitType === "unlimited"
                              ? " 永久不限购"
                              : ` ${item.windowDays}天内最多${item.maxRedeemInWindow}份`}
                          </p>
                        </div>
                        <div className="row-actions">
                          <button onClick={() => void redeemById(item.id)}>兑换</button>
                          <button className="ghost" onClick={() => beginEditReward(item)}>
                            编辑
                          </button>
                          <button
                            className="danger"
                            onClick={() =>
                              void api
                                .deleteRewardItem(item.id)
                                .then(() => loadAll({ preserveScroll: true }))
                                .catch((err) => setError(err instanceof Error ? err.message : String(err)))
                            }
                          >
                            删除
                          </button>
                        </div>
                  </SortableListItem>
                ))}
                {filteredRewards.length === 0 && <li className="empty">暂无商品</li>}
              </ul>

              <div className="panel card-inner">
                <h3>兑换历史</h3>
                <ul className="entity-list compact history-list">
                  {redemptionLogs.slice(0, 80).map((log) => (
                    <li key={log.id}>
                      <div>
                        <strong>{rewardNameMap.get(log.rewardItemId) ?? "已删除商品"}</strong>
                        <p className="history-meta">
                          扣分: -{formatPoints(log.costPoints)} · 时间: {formatDateTime(log.redeemedAt)}
                        </p>
                      </div>
                    </li>
                  ))}
                  {redemptionLogs.length === 0 && <li className="empty">暂无兑换记录</li>}
                </ul>
              </div>
            </div>
          )}

          {activeTab === "notes" && (
            <div className="tab-section">
              <h2>随手记录</h2>
              <p className="helper-text">支持搜索、编辑、粘贴图片并拖动右下角缩放。粗体/斜体快捷键: Cmd+B / Cmd+I。</p>
              <div className="row-actions">
                <input
                  placeholder="搜索正文"
                  value={quickNoteQuery}
                  onChange={(event) => setQuickNoteQuery(event.target.value)}
                />
                <button onClick={newQuickNote}>+ 新建记录</button>
                {showQuickNoteCreator && (
                  <button
                    className="ghost"
                    onClick={() => {
                      setShowQuickNoteCreator(false);
                      setQuickNoteCreateDraft("");
                    }}
                  >
                    取消新建
                  </button>
                )}
              </div>

              {showQuickNoteCreator && (
                <div className="panel card-inner note-editor-panel">
                  <RichEditor
                    editorKey="quick-note-create"
                    value={quickNoteCreateDraft}
                    onChange={setQuickNoteCreateDraft}
                    placeholder="输入内容，支持富文本和图片..."
                  />
                  <div className="row-actions">
                    <button onClick={() => void saveQuickNoteCreate()}>保存新记录</button>
                    <button
                      className="ghost"
                      onClick={() => {
                        setShowQuickNoteCreator(false);
                        setQuickNoteCreateDraft("");
                      }}
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}

              <ul className="entity-list note-list">
                {filteredQuickNotes.map((note) => {
                  const isEditing = note.id === quickNoteInlineEditId;
                  return (
                    <li
                      key={note.id}
                      className={isEditing ? "selected note-editing" : ""}
                    >
                      <div className="note-content-wrap">
                        <strong>{formatDateTime(note.updatedAt)}</strong>
                        {isEditing ? (
                          <RichEditor
                            editorKey={`quick-note-inline-${note.id}`}
                            value={quickNoteInlineDraft}
                            onChange={setQuickNoteInlineDraft}
                            placeholder="编辑记录..."
                          />
                        ) : (
                          <div
                            className="note-preview"
                            tabIndex={0}
                            onClick={handlePreviewContentClick}
                            onCopy={handlePreviewCopy}
                            onContextMenu={handlePreviewContextMenu}
                            dangerouslySetInnerHTML={{
                              __html: note.contentHtml.trim() ? note.contentHtml : "<p>（空）</p>"
                            }}
                          />
                        )}
                      </div>
                      <div className="row-actions note-actions">
                        {isEditing ? (
                          <>
                            <button onClick={() => void saveQuickNoteInline(note.id)}>保存</button>
                            <button className="ghost" onClick={cancelQuickNoteInlineEdit}>
                              取消
                            </button>
                          </>
                        ) : (
                          <button className="ghost" onClick={() => beginEditQuickNote(note)}>
                            编辑
                          </button>
                        )}
                        <button className="danger" onClick={() => void removeQuickNote(note.id)}>
                          删除
                        </button>
                      </div>
                    </li>
                  );
                })}
                {filteredQuickNotes.length === 0 && <li className="empty">暂无记录</li>}
              </ul>
            </div>
          )}

          {activeTab === "journal" && (
            <div className="tab-section">
              <h2>每日总结</h2>
              <p className="helper-text">
                每天会自动补齐当天/缺失天的空记录；你长期不打开软件后，下次打开会自动补空并刷新每日任务与扣分逻辑。编辑器支持 Markdown 实时渲染、拖拽图片和图文复制，历史记录也可直接编辑。
              </p>

              <div className="journal-grid">
                <div className="journal-main">
                  <div className="panel card-inner">
                    <h3>当天记录 · {journalToday?.entryDate ?? todayYmd()}</h3>
                    <RichEditor
                      editorKey={`daily-journal-${journalToday?.entryDate ?? todayYmd()}`}
                      value={journalTodayDraft}
                      onChange={setJournalTodayDraft}
                      placeholder="写下今天的记录..."
                    />
                    <div className="row-actions">
                      <button onClick={() => void saveTodayJournal()}>保存今日记录</button>
                    </div>
                  </div>

                  <div className="panel card-inner">
                    <h3>待复习记录</h3>
                    <ul className="entity-list compact review-list">
                      {journalReview.map((item) => {
                        const isEditing = journalReviewEditDate === item.targetDate;
                        return (
                          <li
                            key={`${item.scheduleKey}:${item.targetDate}`}
                            className={isEditing ? "selected journal-history-editing" : ""}
                          >
                            <div>
                              <strong>{item.label} · {item.targetDate}</strong>
                              {isEditing ? (
                                <>
                                  <RichEditor
                                    editorKey={`daily-journal-review-${item.targetDate}`}
                                    value={journalReviewEditDraft}
                                    onChange={setJournalReviewEditDraft}
                                    placeholder={`编辑 ${item.targetDate} 的复习记录...`}
                                  />
                                  <div className="row-actions note-actions">
                                    <button onClick={() => void saveJournalReviewEdit(item.targetDate)}>保存</button>
                                    <button className="ghost" onClick={cancelJournalReviewEdit}>
                                      取消
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div
                                    className="note-preview journal-preview"
                                    tabIndex={0}
                                    onClick={handlePreviewContentClick}
                                    onCopy={handlePreviewCopy}
                                    onContextMenu={handlePreviewContextMenu}
                                    dangerouslySetInnerHTML={{
                                      __html: journalPreviewHtml(item.entry?.contentHtml)
                                    }}
                                  />
                                  <div className="row-actions note-actions">
                                    <button className="ghost" onClick={() => beginEditJournalReview(item)}>
                                      编辑
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>

                <div className="panel card-inner journal-history-panel">
                  <div className="row-actions">
                    <h3>历史记录</h3>
                    <button
                      className="ghost"
                      onClick={() => setJournalHistoryCollapsed((value) => !value)}
                    >
                      {journalHistoryCollapsed ? "展开" : "折叠"}
                    </button>
                  </div>

                  <div className="journal-search-shell">
                    <div className="journal-search-mode">
                      <button
                        className={journalSearchMode === "all" ? "ghost active" : "ghost"}
                        onClick={() => setJournalSearchMode("all")}
                      >
                        全部时间
                      </button>
                      <button
                        className={journalSearchMode === "range" ? "ghost active" : "ghost"}
                        onClick={() => setJournalSearchMode("range")}
                      >
                        时间范围
                      </button>
                      <button
                        className={journalSearchMode === "day" ? "ghost active" : "ghost"}
                        onClick={() => setJournalSearchMode("day")}
                      >
                        指定某天
                      </button>
                    </div>

                    <div className="journal-search-fields">
                      <input
                        placeholder="搜索历史内容（关键词）"
                        value={journalHistoryQuery}
                        onChange={(event) => setJournalHistoryQuery(event.target.value)}
                      />

                      {journalSearchMode === "range" && (
                        <>
                          <input
                            type="date"
                            value={journalRangeStart}
                            onChange={(event) => setJournalRangeStart(event.target.value)}
                          />
                          <span className="journal-range-sep">到</span>
                          <input
                            type="date"
                            value={journalRangeEnd}
                            onChange={(event) => setJournalRangeEnd(event.target.value)}
                          />
                        </>
                      )}

                      {journalSearchMode === "day" && (
                        <input
                          type="date"
                          value={journalHistoryDate}
                          onChange={(event) => setJournalHistoryDate(event.target.value)}
                        />
                      )}

                      {(journalHistoryDate || journalHistoryQuery || journalRangeStart || journalRangeEnd) && (
                        <button
                          className="ghost"
                          onClick={() => {
                            setJournalSearchMode("all");
                            setJournalHistoryDate("");
                            setJournalHistoryQuery("");
                            setJournalRangeStart("");
                            setJournalRangeEnd("");
                          }}
                        >
                          清空筛选
                        </button>
                      )}
                    </div>
                  </div>

                  {!journalHistoryCollapsed && (
                    <ul className="entity-list compact history-scroll">
                      {filteredJournalHistory.map((entry) => {
                        const isEditing = journalHistoryEditId === entry.id;
                        return (
                          <li key={entry.id} className={isEditing ? "selected journal-history-editing" : ""}>
                            <div>
                              <strong>{entry.entryDate}</strong>
                              {isEditing ? (
                                <>
                                  <RichEditor
                                    editorKey={`daily-journal-history-${entry.id}`}
                                    value={journalHistoryEditDraft}
                                    onChange={setJournalHistoryEditDraft}
                                    placeholder={`编辑 ${entry.entryDate} 的历史记录...`}
                                  />
                                  <div className="row-actions note-actions">
                                    <button onClick={() => void saveJournalHistoryEdit(entry)}>保存</button>
                                    <button className="ghost" onClick={cancelJournalHistoryEdit}>
                                      取消
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div
                                    className="note-preview journal-preview"
                                    tabIndex={0}
                                    onClick={handlePreviewContentClick}
                                    onCopy={handlePreviewCopy}
                                    onContextMenu={handlePreviewContextMenu}
                                    dangerouslySetInnerHTML={{
                                      __html: journalPreviewHtml(entry.contentHtml)
                                    }}
                                  />
                                  <div className="row-actions note-actions">
                                    <button className="ghost" onClick={() => beginEditJournalHistory(entry)}>
                                      编辑
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          </li>
                        );
                      })}
                      {filteredJournalHistory.length === 0 && <li className="empty">无匹配历史</li>}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === "settings" && (
            <div className="tab-section settings-grid">
              <div className="panel card-inner">
                <h3>基础规则</h3>
                <label>
                  默认保留k天
                  <input
                    type="number"
                    min={0}
                    value={settings.defaultRetentionDays}
                    onChange={(event) =>
                      setSettings((prev) => ({
                        ...prev,
                        defaultRetentionDays: Number(event.target.value)
                      }))
                    }
                  />
                </label>
                <label>
                  历史保留天数
                  <input
                    type="number"
                    min={1}
                    value={settings.historyRetentionDays}
                    onChange={(event) =>
                      setSettings((prev) => ({
                        ...prev,
                        historyRetentionDays: Number(event.target.value)
                      }))
                    }
                  />
                </label>
                <label>
                  积分透支下限
                  <input
                    type="number"
                    max={0}
                    value={settings.pointsDebtFloor}
                    onChange={(event) =>
                      setSettings((prev) => ({
                        ...prev,
                        pointsDebtFloor: Number(event.target.value)
                      }))
                    }
                  />
                </label>
                <label>
                  未完成任务扣分比例 (0~1)
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.missedTaskPenaltyRate}
                    onChange={(event) =>
                      setSettings((prev) => ({
                        ...prev,
                        missedTaskPenaltyRate: Number(event.target.value)
                      }))
                    }
                  />
                </label>
                <label>
                  时区
                  <select
                    value={settings.timezone}
                    onChange={(event) =>
                      setSettings((prev) => ({
                        ...prev,
                        timezone: event.target.value
                      }))
                    }
                  >
                    <option value="Asia/Shanghai">Asia/Shanghai (推荐)</option>
                    <option value="system">系统时区</option>
                    <option value="UTC">UTC</option>
                  </select>
                </label>
                <button onClick={() => void saveSettings()}>保存基础规则</button>
              </div>

              <div className="panel card-inner">
                <h3>系统集成</h3>
                <label>
                  开机启动
                  <input
                    type="checkbox"
                    checked={launchOnLogin}
                    onChange={(event) => setLaunchOnLogin(event.target.checked)}
                  />
                </label>
                <button disabled={savingLaunchOnLogin} onClick={() => void saveLaunchOnLoginSetting()}>
                  {savingLaunchOnLogin ? "保存中..." : "保存开机启动设置"}
                </button>
              </div>

              <div className="panel card-inner">
                <h3>悬浮窗</h3>
                <label>
                  启用悬浮
                  <input
                    type="checkbox"
                    checked={overlay.enabled}
                    onChange={(event) =>
                      setOverlay((prev) => ({ ...prev, enabled: event.target.checked }))
                    }
                  />
                </label>
                <label>
                  永远置顶
                  <input
                    type="checkbox"
                    checked={overlay.alwaysOnTop}
                    onChange={(event) =>
                      setOverlay((prev) => ({ ...prev, alwaysOnTop: event.target.checked }))
                    }
                  />
                </label>
                <label>
                  锁定窗口尺寸
                  <input
                    type="checkbox"
                    checked={overlay.locked}
                    onChange={(event) =>
                      setOverlay((prev) => ({ ...prev, locked: event.target.checked }))
                    }
                  />
                </label>
                <label>
                  悬浮透明度 ({overlay.opacity.toFixed(2)})
                  <input
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.01}
                    value={overlay.opacity}
                    onChange={(event) =>
                      setOverlay((prev) => ({ ...prev, opacity: Number(event.target.value) }))
                    }
                  />
                </label>
                <button onClick={() => void saveOverlay()}>保存悬浮窗配置</button>
              </div>

              <div className="panel card-inner">
                <h3>主题与样式</h3>
                <label>
                  主题预设
                  <select
                    value={theme.presetId ?? "custom"}
                    onChange={(event) => {
                      const presetId = event.target.value;
                      if (presetId === "custom") {
                        setTheme((prev) => ({ ...prev, presetId: null }));
                        return;
                      }
                      setTheme({ ...THEME_PRESETS[presetId], presetId });
                    }}
                  >
                    <option value="fresh">清新</option>
                    <option value="focus">专注</option>
                    <option value="warm">暖色</option>
                    <option value="custom">自定义</option>
                  </select>
                </label>
                <label>
                  主色
                  <input
                    type="color"
                    value={theme.primaryColor}
                    onChange={(event) =>
                      setTheme((prev) => ({ ...prev, primaryColor: event.target.value, presetId: null }))
                    }
                  />
                </label>
                <label>
                  辅助色
                  <input
                    type="color"
                    value={theme.accentColor}
                    onChange={(event) =>
                      setTheme((prev) => ({ ...prev, accentColor: event.target.value, presetId: null }))
                    }
                  />
                </label>
                <label>
                  背景色
                  <input
                    type="color"
                    value={theme.bgTint}
                    onChange={(event) =>
                      setTheme((prev) => ({ ...prev, bgTint: event.target.value, presetId: null }))
                    }
                  />
                </label>
                <label>
                  全局透明度 ({theme.opacity.toFixed(2)})
                  <input
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.01}
                    value={theme.opacity}
                    onChange={(event) =>
                      setTheme((prev) => ({ ...prev, opacity: Number(event.target.value), presetId: null }))
                    }
                  />
                </label>
                <label>
                  圆角倍率 ({theme.radiusScale.toFixed(2)})
                  <input
                    type="range"
                    min={0.8}
                    max={1.4}
                    step={0.01}
                    value={theme.radiusScale}
                    onChange={(event) =>
                      setTheme((prev) => ({ ...prev, radiusScale: Number(event.target.value), presetId: null }))
                    }
                  />
                </label>
                <label>
                  字体倍率 ({theme.fontScale.toFixed(2)})
                  <input
                    type="range"
                    min={0.9}
                    max={1.2}
                    step={0.01}
                    value={theme.fontScale}
                    onChange={(event) =>
                      setTheme((prev) => ({ ...prev, fontScale: Number(event.target.value), presetId: null }))
                    }
                  />
                </label>
                <label>
                  阴影等级 ({theme.shadowLevel})
                  <input
                    type="range"
                    min={0}
                    max={3}
                    step={1}
                    value={theme.shadowLevel}
                    onChange={(event) =>
                      setTheme((prev) => ({ ...prev, shadowLevel: Number(event.target.value), presetId: null }))
                    }
                  />
                </label>
                <div className="row-actions">
                  <button onClick={() => void saveTheme()}>保存主题</button>
                  <button onClick={() => void resetTheme()}>恢复默认</button>
                </div>
              </div>

              <div className="panel card-inner">
                <h3>快捷键</h3>
                <ul className="shortcut-list">
                  {sortedShortcutDrafts.map((binding) => (
                    <li key={`${binding.scope}:${binding.actionId}`}>
                      <div>
                        <strong>{shortcutLabels[binding.actionId] ?? binding.actionId}</strong>
                        <small>{binding.scope === "global" ? "全局" : "应用内"}</small>
                      </div>
                      <input
                        value={binding.accelerator}
                        onChange={(event) =>
                          setShortcutDrafts((prev) => ({
                            ...prev,
                            [`${binding.scope}:${binding.actionId}`]: {
                              ...binding,
                              accelerator: event.target.value
                            }
                          }))
                        }
                      />
                      <label className="inline-check">
                        启用
                        <input
                          type="checkbox"
                          checked={binding.enabled}
                          onChange={(event) =>
                            setShortcutDrafts((prev) => ({
                              ...prev,
                              [`${binding.scope}:${binding.actionId}`]: {
                                ...binding,
                                enabled: event.target.checked
                              }
                            }))
                          }
                        />
                      </label>
                      <button onClick={() => void saveShortcut(binding)}>保存</button>
                    </li>
                  ))}
                </ul>
                <button onClick={() => void resetShortcuts()}>恢复默认快捷键</button>
              </div>

              <div className="panel card-inner">
                <h3>复制调试日志</h3>
                <p className="helper-text">复现复制问题后，把这里的日志复制给我分析。</p>
                <div className="row-actions">
                  <button className="ghost" onClick={clearClipboardDebugReport}>清空日志</button>
                  <button onClick={() => void copyClipboardDebugReport()}>复制日志文本</button>
                </div>
                <small>当前条数: {clipboardLogs.length}</small>
                <pre className="clipboard-debug-log">{clipboardLogText}</pre>
              </div>

              <div className="panel card-inner">
                <h3>备份与导入</h3>
                <div className="row-actions">
                  <button onClick={() => void handleExportData()}>导出 JSON</button>
                </div>
                <label>
                  导入模式
                  <select value={importMode} onChange={(event) => setImportMode(event.target.value as SaveMode)}>
                    <option value="replace">覆盖导入</option>
                    <option value="merge">合并导入</option>
                  </select>
                </label>
                <input
                  type="file"
                  accept="application/json"
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    void handleImportData(file);
                    event.currentTarget.value = "";
                  }}
                />
              </div>
            </div>
          )}
        </section>
      </main>

      {showPointsPanel && (
        <div className="modal-mask" onClick={() => setShowPointsPanel(false)}>
          <div className="modal card points-modal" onClick={(event) => event.stopPropagation()}>
            <h3>当前积分</h3>
            <strong>{formatPoints(points)}</strong>
            <p>可用快捷键: `Cmd+0`（应用内） / `Ctrl+Option+0`（全局）</p>
            <button onClick={() => setShowPointsPanel(false)}>关闭</button>
          </div>
        </div>
      )}

      {showQuickPanel && (
        <div className="modal-mask" onClick={() => setShowQuickPanel(false)}>
          <div className="modal card" onClick={(event) => event.stopPropagation()}>
            <h3>全局快捷面板</h3>
            <button onClick={() => void handleShortcutAction("show_points")}>显示当前积分</button>
            <button onClick={() => void handleShortcutAction("quick_new_task")}>快速新增任务</button>
            <button onClick={() => void handleShortcutAction("quick_checkin")}>快速习惯打卡</button>
            <button onClick={() => void handleShortcutAction("quick_redeem")}>快速兑换商品</button>
            <button onClick={() => void handleShortcutAction("toggle_overlay")}>切换悬浮窗</button>
            <button onClick={() => setShowQuickPanel(false)}>关闭</button>
          </div>
        </div>
      )}

      {actionNoteDialog && (
        <div className="modal-mask" onClick={() => setActionNoteDialog(null)}>
          <form
            className="modal card action-note-modal"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              void submitActionNoteDialog();
            }}
          >
            <h3>{actionNoteDialog.kind === "task" ? "完成任务" : "习惯打卡"}</h3>
            <p className="helper-text">目标: {actionNoteDialog.targetLabel}</p>
            <input
              autoFocus
              placeholder="备注（可空，按 Enter 可直接提交）"
              value={actionNoteDialog.note}
              onChange={(event) =>
                setActionNoteDialog((current) => (current ? { ...current, note: event.target.value } : current))
              }
            />
            <div className="row-actions">
              <button type="submit">{actionNoteDialog.kind === "task" ? "完成" : "打卡"}</button>
              <button type="button" className="ghost" onClick={() => setActionNoteDialog(null)}>
                取消
              </button>
            </div>
          </form>
        </div>
      )}

      {status && (
        <div key={statusKey} className="status-toast">
          {status}
        </div>
      )}
      {error && (
        <div className="error-toast" onClick={() => setError(null)}>
          {error}
        </div>
      )}
    </div>
  );
}
