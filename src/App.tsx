import {
  type ClipboardEvent as ReactClipboardEvent,
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import { api } from "./api";
import RichEditor from "./components/RichEditor";
import { FieldHint, SortableListItem, Lightbox } from "./components/SharedUI";
import { useLightbox } from "./hooks/useLightbox";
import { useStatusToast } from "./hooks/useStatusToast";
import { useDragSort } from "./hooks/useDragSort";
import {
  todayYmd,
  formatDate,
  formatDateTime,
  formatPoints,
  formatPointsDelta,
  taskSourceText,
  taskStatusText,
  taskEventBadge,
  taskEventTitle,
  htmlToPlainText,
  journalPreviewHtml,
  toOptionalNumber,
  toDecimalOrDefault,
  sortByLayout,
  isEditableTarget
} from "./utils/format";
import {
  shortcutLabels,
  getShortcutLabels,
  shortcutOrder,
  normalizeGlobalAccelerator,
  shortcutMatches,
  applyTheme,
  THEME_PRESETS
} from "./utils/shortcuts";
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
import { useI18n, localeLabels, localeList } from "./i18n";
import type { Locale } from "./i18n";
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

type JournalSearchMode = "all" | "range" | "day";
type ActionNoteDialogKind = "task" | "habit";

type ActionNoteDialogState = {
  kind: ActionNoteDialogKind;
  targetId: string;
  targetLabel: string;
  note: string;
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

export default function App() {
  const contentRef = useRef<HTMLElement | null>(null);

  const { status, statusKey, error, setError, showStatus, clearError } = useStatusToast();
  const lightbox = useLightbox();
  const { t, locale, setLocale } = useI18n();

  const [activeTab, setActiveTab] = useState<TabKey>("dashboard");
  const [loading, setLoading] = useState(true);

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

  const { dropIndicator, handleSortMouseDown } = useDragSort(
    layoutConfig,
    setLayoutConfig,
    (msg) => setError(msg)
  );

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
    showStatus(t("habit.saved"));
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
    showStatus(t("task.taskSaved"));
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
    showStatus(t("task.templateSaved"));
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
    showStatus(t("reward.saved"));
  };

  const completeTaskById = async (taskId: string | null, note?: string) => {
    const id = taskId ?? orderedTasks[0]?.id;
    if (!id) return;
    await api.completeDailyTask(id, note?.trim() ? note.trim() : undefined);
    setSelectedTaskId(null);
    await loadAll({ preserveScroll: true });
    showStatus(t("task.completeDone"));
  };

  const pauseTodayTaskFlow = async () => {
    try {
      const result: PauseDayResult = await api.pauseTaskDay();
      await loadAll({ preserveScroll: true });
      if (result.alreadyPaused) {
        showStatus(t("task.pauseAlready", { date: result.pauseDate }));
      } else {
        showStatus(
          t("task.pauseResult", { date: result.pauseDate, completed: String(result.completedWithoutPoints), deferred: String(result.deferredCarryOverTasks) })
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
    showStatus(t("habit.checkinSuccess"));
  };

  const redeemById = async (rewardId: string | null) => {
    const id = rewardId ?? orderedRewards[0]?.id;
    if (!id) return;
    await api.redeemReward(id);
    setSelectedRewardId(id);
    await loadAll({ preserveScroll: true });
    showStatus(t("reward.redeemed"));
  };

  const openTaskActionNoteDialog = (taskId: string | null) => {
    const id = taskId ?? orderedTasks[0]?.id;
    if (!id) return;
    const task = orderedTasks.find((item) => item.id === id);
    setShowQuickPanel(false);
    setActionNoteDialog({
      kind: "task",
      targetId: id,
      targetLabel: task?.title ?? t("actionNote.taskLabel"),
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
      targetLabel: habit?.name ?? t("actionNote.habitLabel"),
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
      showStatus(t("note.created"));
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
      showStatus(t("note.saved"));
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
      showStatus(t("note.deleted"));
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
        throw new Error(t("clipboard.unsupported"));
      }
      showStatus(t("settings.logCopied"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const clearClipboardDebugReport = () => {
    clearClipboardDebugLogs();
    showStatus(t("settings.logCleared"));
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
      showStatus(t("image.copied"));
    } catch (err) {
      logClipboardDebug("preview", "copy_image_failed", {
        error: err instanceof Error ? err.message : String(err)
      }, "error");
      showStatus(t("image.copyFailed"));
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

  const handlePreviewDoubleClick = (event: ReactMouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    const image = target.closest("img");
    if (!image) return;

    const src = image.getAttribute("src")?.trim() || "";
    if (src) {
      event.preventDefault();
      event.stopPropagation();
      lightbox.open(src);
    }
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
      showStatus(t("journal.todaySaved"));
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
      showStatus(t("journal.reviewSaved", { date: saved.entryDate }));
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
      showStatus(t("journal.historySaved", { date: saved.entryDate }));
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
          showStatus(t("overlay.exitFailed"));
        } else {
          showStatus(t("overlay.exited"));
        }
      } else {
        await api.enableOverlayWindow();
        const latest = await api.getOverlayState();
        setOverlay(latest);
        showStatus(t("overlay.entered"));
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
          showStatus(t("points.current", { points: formatPoints(points) }));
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
      showStatus(t("settings.basicSaved"));
      await loadAll({ showLoading: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveLaunchOnLoginSetting = async () => {
    setSavingLaunchOnLogin(true);
    try {
      setLaunchOnLogin(await api.setLaunchOnLoginEnabled(launchOnLogin));
      showStatus(t("settings.launchSaved"));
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
      showStatus(t("settings.themeSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const resetTheme = async () => {
    try {
      const updated = await api.resetThemeConfig();
      setTheme(updated);
      showStatus(t("settings.themeReset"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveOverlay = async () => {
    try {
      const updated = await api.updateOverlayState(overlay);
      setOverlay(updated);
      showStatus(t("settings.overlaySaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveShortcut = async (binding: ShortcutBinding) => {
    try {
      await api.saveShortcutBinding(binding);
      const all = await api.listShortcutBindings();
      setShortcuts(all);
      showStatus(t("settings.shortcutSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const resetShortcuts = async () => {
    try {
      const all = await api.resetShortcutBindings();
      setShortcuts(all);
      showStatus(t("settings.shortcutsReset"));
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
      showStatus(t("settings.exported"));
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
      showStatus(t("settings.imported"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (loading) {
    return (
      <div className="loading-shell">
        <h1>DailyTodo</h1>
        <p>{t("app.loading")}</p>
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
          <p>{t("app.subtitle")}</p>
        </div>
        <button className="points-highlight" onClick={() => setShowPointsPanel(true)}>
          <span>{t("app.currentPoints")}</span>
          <strong>{formatPoints(points)}</strong>
          <small>{t("app.shortcutHint")}</small>
        </button>
        <div className="header-actions">
          <button onClick={() => void toggleOverlay()}>{overlay.enabled ? t("app.exitOverlay") : t("app.enterOverlay")}</button>
          <button onClick={() => void loadAll({ showLoading: true })}>{t("app.refresh")}</button>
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
              {tab === "dashboard" && t("tab.dashboard")}
              {tab === "habits" && t("tab.habits")}
              {tab === "tasks" && t("tab.tasks")}
              {tab === "rewards" && t("tab.rewards")}
              {tab === "notes" && t("tab.notes")}
              {tab === "journal" && t("tab.journal")}
              {tab === "settings" && t("tab.settings")}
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
                <span>{t("dash.pendingTasks")}</span>
              </div>
              <div className="metric-card">
                <strong>{dashboard.carryOverTasks}</strong>
                <span>{t("dash.carryOverTasks")}</span>
              </div>
              <div className="metric-card">
                <strong>{dashboard.completedToday}</strong>
                <span>{t("dash.completedToday")}</span>
              </div>
              <div className="metric-card">
                <strong>{dashboard.habitCount}</strong>
                <span>{t("dash.habitCount")}</span>
              </div>

              <div className="panel card-inner">
                <h3>{t("dash.taskQuickLook")}</h3>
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
                  {orderedTasks.length === 0 && <li className="empty">{t("dash.noTasks")}</li>}
                </ul>
                <div className="row-actions">
                  <button onClick={() => openTaskActionNoteDialog(selectedTaskId)}>{t("dash.completeSelected")}</button>
                </div>
              </div>

              <div className="panel card-inner">
                <h3>{t("dash.habitQuickCheckin")}</h3>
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
                  {orderedHabits.length === 0 && <li className="empty">{t("dash.addHabitFirst")}</li>}
                </ul>
                <div className="row-actions">
                  <button onClick={() => openHabitActionNoteDialog(selectedHabitId)}>{t("dash.checkinSelected")}</button>
                </div>
              </div>
            </div>
          )}

          {activeTab === "habits" && (
            <div className="tab-section">
              <h2>{t("habit.title")}</h2>
              <p className="helper-text">
                {t("habit.desc")}
              </p>
              <input
                placeholder={t("habit.searchPlaceholder")}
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
                      showStatus(t("habit.created"));
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    }
                  })();
                }}
              >
                <FieldHint hint={t("habit.nameHint")}>
                  <input
                    placeholder={t("habit.namePlaceholder")}
                    value={habitForm.name}
                    onChange={(event) => setHabitForm((prev) => ({ ...prev, name: event.target.value }))}
                    required
                  />
                </FieldHint>
                <FieldHint hint={t("habit.pointsHint")}>
                  <input
                    type="number"
                    step="0.01"
                    placeholder={t("habit.pointsPlaceholder")}
                    value={habitForm.pointsPerCheckin}
                    onChange={(event) =>
                      setHabitForm((prev) => ({ ...prev, pointsPerCheckin: event.target.value }))
                    }
                  />
                </FieldHint>
                <FieldHint hint={t("habit.limitHint")}>
                  <input
                    type="number"
                    min={1}
                    placeholder={t("habit.limitPlaceholder")}
                    value={habitForm.dailyLimitCount}
                    onChange={(event) =>
                      setHabitForm((prev) => ({ ...prev, dailyLimitCount: event.target.value }))
                    }
                  />
                </FieldHint>
                <button type="submit">{t("habit.add")}</button>
              </form>

              {habitEditId && (
                <div className="panel card-inner">
                  <h3>{t("habit.editTitle")}</h3>
                  <div className="form-grid">
                    <input
                      placeholder={t("habit.namePlaceholder")}
                      value={habitEditForm.name}
                      onChange={(event) =>
                        setHabitEditForm((prev) => ({ ...prev, name: event.target.value }))
                      }
                    />
                    <input
                      type="number"
                      step="0.01"
                      placeholder={t("habit.pointsPlaceholder")}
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
                      placeholder={t("habit.limitPlaceholder")}
                      value={habitEditForm.dailyLimitCount}
                      onChange={(event) =>
                        setHabitEditForm((prev) => ({ ...prev, dailyLimitCount: event.target.value }))
                      }
                    />
                    <label className="inline-check">
                      {t("habit.archive")}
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
                    <button onClick={() => void saveHabitEdit()}>{t("habit.saveEdit")}</button>
                    <button
                      className="ghost"
                      onClick={() => {
                        setHabitEditId(null);
                      }}
                    >
                      {t("habit.cancel")}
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
                            <span className="drag-handle" title={t("habit.dragSort")}>
                              ↕
                            </span>
                            {habit.name}
                          </strong>
                          <p>
                            {t("habit.pointsPerCheckin", { delta: formatPointsDelta(habit.pointsPerCheckin) })}
                            {habit.dailyLimitCount ? ` · ${t("habit.dailyLimit", { count: String(habit.dailyLimitCount) })}` : ` · ${t("habit.noLimit")}`}
                            {habit.isArchived ? ` · ${t("habit.archived")}` : ""}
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
                            {t("habit.checkin")}
                          </button>
                          <button
                            className="ghost"
                            onClick={(event) => {
                              event.stopPropagation();
                              beginEditHabit(habit);
                            }}
                          >
                            {t("task.templateEdit")}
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
                            {habit.isArchived ? t("habit.enable") : t("habit.disable")}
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
                            {t("task.templateDelete")}
                          </button>
                        </div>
                  </SortableListItem>
                ))}
                {filteredHabits.length === 0 && <li className="empty">{t("habit.noMatch")}</li>}
              </ul>

              <div className="panel card-inner">
                <div className="history-toolbar">
                  <h3>{t("habit.historyTitle")}</h3>
                  <input
                    className="history-search-input"
                    placeholder={t("habit.historySearch")}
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
                          {t("habit.historyDelta", { delta: formatPointsDelta(entry.delta), time: formatDateTime(entry.createdAt) })}
                        </p>
                        <p className="history-meta">
                          {t("habit.historyNote", { note: entry.note?.trim() ? entry.note : "-", id: entry.habitId })}
                        </p>
                      </div>
                      <span className="history-badge habit">HABIT</span>
                    </li>
                  ))}
                  {filteredHabitHistory.length === 0 && <li className="empty">{t("habit.noHistory")}</li>}
                </ul>
              </div>
            </div>
          )}

          {activeTab === "tasks" && (
            <div className="tab-section">
              <h2>{t("task.title")}</h2>
              <p className="helper-text">
                {t("task.desc")}
                {isTaskDayPaused ? t("task.pauseNotice") : ""}
              </p>
              <input
                placeholder={t("task.searchPlaceholder")}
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
                        showStatus(t("task.templateAdded"));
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
                        showStatus(t("task.taskAdded"));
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
                <FieldHint hint={t("task.createTypeHint")}>
                  <select
                    value={taskCreateMode}
                    onChange={(event) => setTaskCreateMode(event.target.value as TaskCreateMode)}
                  >
                    <option value="task">{t("task.createAdHoc")}</option>
                    <option value="template">{t("task.createTemplate")}</option>
                  </select>
                </FieldHint>
                <FieldHint hint={t("task.titleHint")}>
                  <input
                    placeholder={taskCreateMode === "template" ? t("task.templateTitlePlaceholder") : t("task.taskTitlePlaceholder")}
                    value={taskForm.title}
                    onChange={(event) => setTaskForm((prev) => ({ ...prev, title: event.target.value }))}
                    required
                  />
                </FieldHint>
                <FieldHint hint={t("task.pointsHint")}>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={taskForm.points}
                    onChange={(event) => setTaskForm((prev) => ({ ...prev, points: event.target.value }))}
                  />
                </FieldHint>
                <FieldHint hint={t("task.retentionHint")}>
                  <select
                    value={taskForm.retentionMode}
                    onChange={(event) =>
                      setTaskForm((prev) => ({
                        ...prev,
                        retentionMode: event.target.value as TaskRetentionMode
                      }))
                    }
                  >
                    <option value="expire_today">{t("task.retentionExpire")}</option>
                    <option value="retain_k_days">{t("task.retentionKeep")}</option>
                  </select>
                </FieldHint>
                {taskForm.retentionMode === "retain_k_days" && (
                <FieldHint hint={t("task.retentionDaysHint", { days: String(settings.defaultRetentionDays) })}>
                  <input
                    type="number"
                    min={0}
                    placeholder={t("task.retentionDaysPlaceholder", { days: String(settings.defaultRetentionDays) })}
                    value={taskForm.retentionDaysOverride}
                    onChange={(event) =>
                      setTaskForm((prev) => ({ ...prev, retentionDaysOverride: event.target.value }))
                      }
                    />
                  </FieldHint>
                )}
                <button type="submit">{t("task.save")}</button>
              </form>

              {taskEditId && (
                <div className="panel card-inner">
                  <h3>{t("task.editTitle")}</h3>
                  <div className="form-grid">
                    <input
                      placeholder={t("task.taskTitlePlaceholder")}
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
                      <option value="expire_today">{t("task.retentionExpire")}</option>
                      <option value="retain_k_days">{t("task.retentionKeep")}</option>
                    </select>
                    {taskEditForm.retentionMode === "retain_k_days" && (
                      <input
                        type="number"
                        min={0}
                        placeholder={t("task.retentionDaysPlaceholder", { days: String(settings.defaultRetentionDays) })}
                        value={taskEditForm.retentionDaysOverride}
                        onChange={(event) =>
                          setTaskEditForm((prev) => ({ ...prev, retentionDaysOverride: event.target.value }))
                        }
                      />
                    )}
                  </div>
                  <div className="row-actions">
                    <button onClick={() => void saveTaskEdit()}>{t("task.saveEdit")}</button>
                    <button
                      className="danger"
                      onClick={() =>
                        void api
                          .deleteDailyTask(taskEditId)
                          .then(() => loadAll({ preserveScroll: true }))
                          .then(() => {
                            setTaskEditId(null);
                            showStatus(t("task.taskDeleted"));
                          })
                          .catch((err) => setError(err instanceof Error ? err.message : String(err)))
                      }
                    >
                      {t("task.deleteTask")}
                    </button>
                    <button className="ghost" onClick={() => setTaskEditId(null)}>
                      {t("task.cancel")}
                    </button>
                  </div>
                </div>
              )}

              <div className="columns">
                <div className="panel card-inner">
                  <h3>{t("task.todayTitle")}</h3>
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
                                <span className="drag-handle" title={t("habit.dragSort")}>
                                  ↕
                                </span>
                                {task.title}
                              </strong>
                              <p>{t("task.points", { delta: formatPointsDelta(task.points) })} </p>
                            </div>
                            <div className="row-actions">
                              <button
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openTaskActionNoteDialog(task.id);
                                }}
                              >
                                {t("task.complete")}
                              </button>
                              <button
                                className="ghost"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  beginEditTask(task);
                                }}
                              >
                                {t("task.edit")}
                              </button>
                            </div>
                      </SortableListItem>
                    ))}
                    {todayTasks.length === 0 && <li className="empty">{t("task.noToday")}</li>}
                  </ul>
                </div>
                <div className="panel card-inner">
                  <h3>{t("task.carryOverTitle")}</h3>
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
                                <span className="drag-handle" title={t("habit.dragSort")}>
                                  ↕
                                </span>
                                [{task.originDate}] {task.title}
                              </strong>
                              <p>{t("task.points", { delta: formatPointsDelta(task.points) })} </p>
                            </div>
                            <div className="row-actions">
                              <button
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openTaskActionNoteDialog(task.id);
                                }}
                              >
                                {t("task.complete")}
                              </button>
                              <button
                                className="ghost"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  beginEditTask(task);
                                }}
                              >
                                {t("task.edit")}
                              </button>
                            </div>
                      </SortableListItem>
                    ))}
                    {carryOverTasks.length === 0 && <li className="empty">{t("task.noCarryOver")}</li>}
                  </ul>
                </div>
              </div>

              <div className="row-actions">
                <button onClick={() => openTaskActionNoteDialog(selectedTaskId)}>{t("task.completeSelected")}</button>
                <button
                  className={isTaskDayPaused ? "ghost" : ""}
                  onClick={() => void pauseTodayTaskFlow()}
                >
                  {isTaskDayPaused ? t("task.alreadyPaused") : t("task.pauseToday")}
                </button>
              </div>

              <div className="panel card-inner">
                <h3>{t("task.templateMgmt")}</h3>
                {templateEditId && (
                  <div className="form-grid form-edit">
                    <input
                      placeholder={t("task.templateTitlePlaceholder")}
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
                      <option value="expire_today">{t("task.retentionExpire")}</option>
                      <option value="retain_k_days">{t("task.retentionKeep")}</option>
                    </select>
                    {templateEditForm.retentionMode === "retain_k_days" && (
                      <input
                        type="number"
                        min={0}
                        placeholder={t("task.retentionDaysPlaceholder", { days: String(settings.defaultRetentionDays) })}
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
                      {t("task.templateEnabled")}
                      <input
                        type="checkbox"
                        checked={templateEditForm.isActive}
                        onChange={(event) =>
                          setTemplateEditForm((prev) => ({ ...prev, isActive: event.target.checked }))
                        }
                      />
                    </label>
                    <div className="row-actions">
                      <button onClick={() => void saveTemplateEdit()}>{t("task.saveTemplate")}</button>
                      <button className="ghost" onClick={() => setTemplateEditId(null)}>
                        {t("task.cancel")}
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
                          {t("task.points", { delta: formatPointsDelta(template.points) })} · {template.retentionMode === "expire_today" ? t("task.templateRetainExpire") : t("task.templateRetainKeep")}
                          {template.retentionDaysOverride !== null ? `(${template.retentionDaysOverride})` : `(${t("task.templateFollowGlobal")})`}
                          {template.isActive ? ` · ${t("task.templateActive")}` : ` · ${t("task.templateInactive")}`}
                        </p>
                      </div>
                      <div className="row-actions">
                        <button className="ghost" onClick={() => beginEditTemplate(template)}>
                          {t("task.templateEdit")}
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
                          {template.isActive ? t("task.templateDisable") : t("task.templateEnable")}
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
                          {t("task.templateDelete")}
                        </button>
                      </div>
                    </li>
                  ))}
                  {templates.length === 0 && <li className="empty">{t("task.noTemplate")}</li>}
                </ul>
              </div>

              <div className="panel card-inner">
                <div className="history-toolbar">
                  <h3>{t("task.historyTitle")}</h3>
                  <input
                    className="history-search-input"
                    placeholder={t("task.historySearch")}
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
                            {t("task.historyStatus", { status: taskStatusText(item.task.status, t), source: taskSourceText(item.task.sourceType, t), points: formatPointsDelta(item.task.points) })}
                          </p>
                          <p className="history-meta">
                            {t("task.historyDate", { taskDate: item.task.taskDate, expiresDate: item.task.expiresAtDate, completedAt: formatDateTime(item.task.completedAt) })}
                          </p>
                          <p className="history-meta">
                            {t("task.historyNote", { note: item.task.completionNote?.trim() ? item.task.completionNote : "-" })}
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
                            {t("task.eventDate", { title: taskEventTitle(item.entry.sourceType, t), date: item.entry.penaltyDate || "-", delta: formatPointsDelta(item.entry.delta) })}
                          </p>
                          <p className="history-meta">
                            {t("task.eventTime", { time: formatDateTime(item.entry.createdAt), id: item.entry.taskId === "__pause_day__" ? "-" : item.entry.taskId })}
                          </p>
                          <p className="history-meta">
                            {t("task.eventNote", { note: item.entry.note?.trim() ? item.entry.note : "-" })}
                          </p>
                        </div>
                        <span className={`history-badge ${item.entry.sourceType === "task_penalty" ? "penalty" : "habit"}`}>
                          {taskEventBadge(item.entry.sourceType)}
                        </span>
                      </li>
                    )
                  )}
                  {mergedTaskHistory.length === 0 && <li className="empty">{t("task.noHistory")}</li>}
                </ul>
              </div>
            </div>
          )}

          {activeTab === "rewards" && (
            <div className="tab-section">
              <h2>{t("reward.title")}</h2>
              <p className="helper-text">{t("reward.desc")}</p>
              <input
                placeholder={t("reward.searchPlaceholder")}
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
                      showStatus(t("reward.created"));
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    }
                  })();
                }}
              >
                <FieldHint hint={t("reward.nameHint")}>
                  <input
                    placeholder={t("reward.namePlaceholder")}
                    value={rewardForm.name}
                    onChange={(event) => setRewardForm((prev) => ({ ...prev, name: event.target.value }))}
                    required
                  />
                </FieldHint>
                <FieldHint hint={t("reward.priceHint")}>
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
                <FieldHint hint={t("reward.limitHint")}>
                  <select
                    value={rewardForm.limitType}
                    onChange={(event) =>
                      setRewardForm((prev) => ({
                        ...prev,
                        limitType: event.target.value as "unlimited" | "window"
                      }))
                    }
                  >
                    <option value="unlimited">{t("reward.limitUnlimited")}</option>
                    <option value="window">{t("reward.limitWindow")}</option>
                  </select>
                </FieldHint>
                {rewardForm.limitType === "window" && (
                  <>
                    <FieldHint hint={t("reward.windowDaysHint")}>
                      <input
                        type="number"
                        min={1}
                        value={rewardForm.windowDays}
                        onChange={(event) =>
                          setRewardForm((prev) => ({ ...prev, windowDays: event.target.value }))
                        }
                        placeholder={t("reward.windowDaysPlaceholder")}
                      />
                    </FieldHint>
                    <FieldHint hint={t("reward.maxRedeemHint")}>
                      <input
                        type="number"
                        min={1}
                        value={rewardForm.maxRedeemInWindow}
                        onChange={(event) =>
                          setRewardForm((prev) => ({ ...prev, maxRedeemInWindow: event.target.value }))
                        }
                        placeholder={t("reward.maxRedeemPlaceholder")}
                      />
                    </FieldHint>
                  </>
                )}
                <button type="submit">{t("reward.add")}</button>
              </form>

              {rewardEditId && (
                <div className="panel card-inner">
                  <h3>{t("reward.editTitle")}</h3>
                  <div className="form-grid">
                    <input
                      placeholder={t("reward.namePlaceholder")}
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
                      <option value="unlimited">{t("reward.limitUnlimited")}</option>
                      <option value="window">{t("reward.limitWindow")}</option>
                    </select>
                    {rewardEditForm.limitType === "window" && (
                      <>
                        <input
                          type="number"
                          min={1}
                          placeholder={t("reward.windowDaysPlaceholder")}
                          value={rewardEditForm.windowDays}
                          onChange={(event) =>
                            setRewardEditForm((prev) => ({ ...prev, windowDays: event.target.value }))
                          }
                        />
                        <input
                          type="number"
                          min={1}
                          placeholder={t("reward.maxRedeemPlaceholder")}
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
                    <button onClick={() => void saveRewardEdit()}>{t("reward.saveEdit")}</button>
                    <button className="ghost" onClick={() => setRewardEditId(null)}>
                      {t("reward.cancel")}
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
                            <span className="drag-handle" title={t("habit.dragSort")}>
                              ↕
                            </span>
                            {item.name}
                          </strong>
                          <p>
                            {t("reward.price", { points: formatPoints(item.costPoints) })}
                            {item.limitType === "unlimited"
                              ? ` ${t("reward.unlimitedTag")}`
                              : ` ${t("reward.windowTag", { days: String(item.windowDays), max: String(item.maxRedeemInWindow) })}`}
                          </p>
                        </div>
                        <div className="row-actions">
                          <button onClick={() => void redeemById(item.id)}>{t("reward.redeem")}</button>
                          <button className="ghost" onClick={() => beginEditReward(item)}>
                            {t("reward.edit")}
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
                            {t("reward.delete")}
                          </button>
                        </div>
                  </SortableListItem>
                ))}
                {filteredRewards.length === 0 && <li className="empty">{t("reward.noMatch")}</li>}
              </ul>

              <div className="panel card-inner">
                <h3>{t("reward.historyTitle")}</h3>
                <ul className="entity-list compact history-list">
                  {redemptionLogs.slice(0, 80).map((log) => (
                    <li key={log.id}>
                      <div>
                        <strong>{rewardNameMap.get(log.rewardItemId) ?? t("reward.deletedItem")}</strong>
                        <p className="history-meta">
                          {t("reward.historyDelta", { points: formatPoints(log.costPoints), time: formatDateTime(log.redeemedAt) })}
                        </p>
                      </div>
                    </li>
                  ))}
                  {redemptionLogs.length === 0 && <li className="empty">{t("reward.noHistory")}</li>}
                </ul>
              </div>
            </div>
          )}

          {activeTab === "notes" && (
            <div className="tab-section">
              <h2>{t("note.title")}</h2>
              <p className="helper-text">{t("note.desc")}</p>
              <div className="row-actions">
                <input
                  placeholder={t("note.searchPlaceholder")}
                  value={quickNoteQuery}
                  onChange={(event) => setQuickNoteQuery(event.target.value)}
                />
                <button onClick={newQuickNote}>{t("note.new")}</button>
                {showQuickNoteCreator && (
                  <button
                    className="ghost"
                    onClick={() => {
                      setShowQuickNoteCreator(false);
                      setQuickNoteCreateDraft("");
                    }}
                  >
                    {t("note.cancelNew")}
                  </button>
                )}
              </div>

              {showQuickNoteCreator && (
                <div className="panel card-inner note-editor-panel">
                  <RichEditor
                    editorKey="quick-note-create"
                    value={quickNoteCreateDraft}
                    onChange={setQuickNoteCreateDraft}
                    placeholder={t("note.editorPlaceholder")}
                    onImageDoubleClick={lightbox.open}
                  />
                  <div className="row-actions">
                    <button onClick={() => void saveQuickNoteCreate()}>{t("note.saveNew")}</button>
                    <button
                      className="ghost"
                      onClick={() => {
                        setShowQuickNoteCreator(false);
                        setQuickNoteCreateDraft("");
                      }}
                    >
                      {t("note.cancel")}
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
                            placeholder={t("note.editorPlaceholder")}
                            onImageDoubleClick={lightbox.open}
                          />
                        ) : (
                          <div
                            className="note-preview"
                            tabIndex={0}
                            onClick={handlePreviewContentClick}
                            onDoubleClick={handlePreviewDoubleClick}
                            onCopy={handlePreviewCopy}
                            onContextMenu={handlePreviewContextMenu}
                            dangerouslySetInnerHTML={{
                              __html: note.contentHtml.trim() ? note.contentHtml : `<p>${t("note.emptyContent")}</p>`
                            }}
                          />
                        )}
                      </div>
                      <div className="row-actions note-actions">
                        {isEditing ? (
                          <>
                            <button onClick={() => void saveQuickNoteInline(note.id)}>{t("note.saveInline")}</button>
                            <button className="ghost" onClick={cancelQuickNoteInlineEdit}>
                              {t("note.cancelEdit")}
                            </button>
                          </>
                        ) : (
                          <button className="ghost" onClick={() => beginEditQuickNote(note)}>
                            {t("note.edit")}
                          </button>
                        )}
                        <button className="danger" onClick={() => void removeQuickNote(note.id)}>
                          {t("note.delete")}
                        </button>
                      </div>
                    </li>
                  );
                })}
                {filteredQuickNotes.length === 0 && <li className="empty">{t("note.noMatch")}</li>}
              </ul>
            </div>
          )}

          {activeTab === "journal" && (
            <div className="tab-section">
              <h2>{t("journal.title")}</h2>
              <p className="helper-text">
                {t("journal.desc")}
              </p>

              <div className="journal-grid">
                <div className="journal-main">
                  <div className="panel card-inner">
                    <h3>{t("journal.todayTitle", { date: journalToday?.entryDate ?? todayYmd() })}</h3>
                    <RichEditor
                      editorKey={`daily-journal-${journalToday?.entryDate ?? todayYmd()}`}
                      value={journalTodayDraft}
                      onChange={setJournalTodayDraft}
                      placeholder={t("journal.todayPlaceholder")}
                      onImageDoubleClick={lightbox.open}
                    />
                    <div className="row-actions">
                      <button onClick={() => void saveTodayJournal()}>{t("journal.saveToday")}</button>
                    </div>
                  </div>

                  <div className="panel card-inner">
                    <h3>{t("journal.reviewTitle")}</h3>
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
                                    placeholder={t("journal.reviewEditPlaceholder", { date: item.targetDate })}
                                    onImageDoubleClick={lightbox.open}
                                  />
                                  <div className="row-actions note-actions">
                                    <button onClick={() => void saveJournalReviewEdit(item.targetDate)}>{t("journal.reviewSave")}</button>
                                    <button className="ghost" onClick={cancelJournalReviewEdit}>
                                      {t("journal.reviewCancel")}
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div
                                    className="note-preview journal-preview"
                                    tabIndex={0}
                                    onClick={handlePreviewContentClick}
                                    onDoubleClick={handlePreviewDoubleClick}
                                    onCopy={handlePreviewCopy}
                                    onContextMenu={handlePreviewContextMenu}
                                    dangerouslySetInnerHTML={{
                                      __html: journalPreviewHtml(item.entry?.contentHtml, t)
                                    }}
                                  />
                                  <div className="row-actions note-actions">
                                    <button className="ghost" onClick={() => beginEditJournalReview(item)}>
                                      {t("journal.reviewEdit")}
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
                    <h3>{t("journal.historyTitle")}</h3>
                    <button
                      className="ghost"
                      onClick={() => setJournalHistoryCollapsed((value) => !value)}
                    >
                      {journalHistoryCollapsed ? t("journal.expand") : t("journal.collapse")}
                    </button>
                  </div>

                  <div className="journal-search-shell">
                    <div className="journal-search-mode">
                      <button
                        className={journalSearchMode === "all" ? "ghost active" : "ghost"}
                        onClick={() => setJournalSearchMode("all")}
                      >
                        {t("journal.searchAll")}
                      </button>
                      <button
                        className={journalSearchMode === "range" ? "ghost active" : "ghost"}
                        onClick={() => setJournalSearchMode("range")}
                      >
                        {t("journal.searchRange")}
                      </button>
                      <button
                        className={journalSearchMode === "day" ? "ghost active" : "ghost"}
                        onClick={() => setJournalSearchMode("day")}
                      >
                        {t("journal.searchDay")}
                      </button>
                    </div>

                    <div className="journal-search-fields">
                      <input
                        placeholder={t("journal.searchPlaceholder")}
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
                          <span className="journal-range-sep">{t("journal.rangeSep")}</span>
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
                          {t("journal.clearFilter")}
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
                                    placeholder={t("journal.historyEditPlaceholder", { date: entry.entryDate })}
                                    onImageDoubleClick={lightbox.open}
                                  />
                                  <div className="row-actions note-actions">
                                    <button onClick={() => void saveJournalHistoryEdit(entry)}>{t("journal.historySave")}</button>
                                    <button className="ghost" onClick={cancelJournalHistoryEdit}>
                                      {t("journal.historyCancel")}
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div
                                    className="note-preview journal-preview"
                                    tabIndex={0}
                                    onClick={handlePreviewContentClick}
                                    onDoubleClick={handlePreviewDoubleClick}
                                    onCopy={handlePreviewCopy}
                                    onContextMenu={handlePreviewContextMenu}
                                    dangerouslySetInnerHTML={{
                                      __html: journalPreviewHtml(entry.contentHtml, t)
                                    }}
                                  />
                                  <div className="row-actions note-actions">
                                    <button className="ghost" onClick={() => beginEditJournalHistory(entry)}>
                                      {t("journal.historyEdit")}
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          </li>
                        );
                      })}
                      {filteredJournalHistory.length === 0 && <li className="empty">{t("journal.noMatch")}</li>}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === "settings" && (
            <div className="tab-section settings-grid">
              <div className="panel card-inner">
                <h3>{t("settings.basicRules")}</h3>
                <label>
                  {t("settings.defaultRetention")}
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
                  {t("settings.historyRetention")}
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
                  {t("settings.debtFloor")}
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
                  {t("settings.penaltyRate")}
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
                  {t("settings.timezone")}
                  <select
                    value={settings.timezone}
                    onChange={(event) =>
                      setSettings((prev) => ({
                        ...prev,
                        timezone: event.target.value
                      }))
                    }
                  >
                    <option value="Asia/Shanghai">{t("settings.tzShanghai")}</option>
                    <option value="system">{t("settings.tzSystem")}</option>
                    <option value="UTC">UTC</option>
                  </select>
                </label>
                <button onClick={() => void saveSettings()}>{t("settings.saveBasic")}</button>
              </div>

              <div className="panel card-inner">
                <h3>{t("settings.system")}</h3>
                <label>
                  {t("settings.launchOnLogin")}
                  <input
                    type="checkbox"
                    checked={launchOnLogin}
                    onChange={(event) => setLaunchOnLogin(event.target.checked)}
                  />
                </label>
                <button disabled={savingLaunchOnLogin} onClick={() => void saveLaunchOnLoginSetting()}>
                  {savingLaunchOnLogin ? t("settings.saving") : t("settings.saveLaunch")}
                </button>
              </div>

              <div className="panel card-inner">
                <h3>{t("settings.overlay")}</h3>
                <label>
                  {t("settings.overlayEnable")}
                  <input
                    type="checkbox"
                    checked={overlay.enabled}
                    onChange={(event) =>
                      setOverlay((prev) => ({ ...prev, enabled: event.target.checked }))
                    }
                  />
                </label>
                <label>
                  {t("settings.overlayAlwaysOnTop")}
                  <input
                    type="checkbox"
                    checked={overlay.alwaysOnTop}
                    onChange={(event) =>
                      setOverlay((prev) => ({ ...prev, alwaysOnTop: event.target.checked }))
                    }
                  />
                </label>
                <label>
                  {t("settings.overlayLock")}
                  <input
                    type="checkbox"
                    checked={overlay.locked}
                    onChange={(event) =>
                      setOverlay((prev) => ({ ...prev, locked: event.target.checked }))
                    }
                  />
                </label>
                <label>
                  {t("settings.overlayOpacity")} ({overlay.opacity.toFixed(2)})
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
                <button onClick={() => void saveOverlay()}>{t("settings.saveOverlay")}</button>
              </div>

              <div className="panel card-inner">
                <h3>{t("settings.theme")}</h3>
                <label>
                  {t("settings.themePreset")}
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
                    <option value="fresh">{t("settings.themeFresh")}</option>
                    <option value="focus">{t("settings.themeFocus")}</option>
                    <option value="warm">{t("settings.themeWarm")}</option>
                    <option value="custom">{t("settings.themeCustom")}</option>
                  </select>
                </label>
                <label>
                  {t("settings.primaryColor")}
                  <input
                    type="color"
                    value={theme.primaryColor}
                    onChange={(event) =>
                      setTheme((prev) => ({ ...prev, primaryColor: event.target.value, presetId: null }))
                    }
                  />
                </label>
                <label>
                  {t("settings.accentColor")}
                  <input
                    type="color"
                    value={theme.accentColor}
                    onChange={(event) =>
                      setTheme((prev) => ({ ...prev, accentColor: event.target.value, presetId: null }))
                    }
                  />
                </label>
                <label>
                  {t("settings.bgColor")}
                  <input
                    type="color"
                    value={theme.bgTint}
                    onChange={(event) =>
                      setTheme((prev) => ({ ...prev, bgTint: event.target.value, presetId: null }))
                    }
                  />
                </label>
                <label>
                  {t("settings.globalOpacity")} ({theme.opacity.toFixed(2)})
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
                  {t("settings.radiusScale")} ({theme.radiusScale.toFixed(2)})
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
                  {t("settings.fontScale")} ({theme.fontScale.toFixed(2)})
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
                  {t("settings.shadowLevel")} ({theme.shadowLevel})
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
                  <button onClick={() => void saveTheme()}>{t("settings.saveTheme")}</button>
                  <button onClick={() => void resetTheme()}>{t("settings.resetTheme")}</button>
                </div>
              </div>

              <div className="panel card-inner">
                <h3>{t("settings.shortcuts")}</h3>
                <ul className="shortcut-list">
                  {sortedShortcutDrafts.map((binding) => (
                    <li key={`${binding.scope}:${binding.actionId}`}>
                      <div>
                        <strong>{getShortcutLabels(t)[binding.actionId] ?? binding.actionId}</strong>
                        <small>{binding.scope === "global" ? t("settings.scopeGlobal") : t("settings.scopeInApp")}</small>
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
                        {t("settings.enabled")}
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
                      <button onClick={() => void saveShortcut(binding)}>{t("settings.shortcutSave")}</button>
                    </li>
                  ))}
                </ul>
                <button onClick={() => void resetShortcuts()}>{t("settings.resetShortcuts")}</button>
              </div>

              <div className="panel card-inner">
                <h3>{t("settings.clipboardDebug")}</h3>
                <p className="helper-text">{t("settings.clipboardDebugDesc")}</p>
                <div className="row-actions">
                  <button className="ghost" onClick={clearClipboardDebugReport}>{t("settings.clearLog")}</button>
                  <button onClick={() => void copyClipboardDebugReport()}>{t("settings.copyLog")}</button>
                </div>
                <small>{t("settings.logCount", { count: String(clipboardLogs.length) })}</small>
                <pre className="clipboard-debug-log">{clipboardLogText}</pre>
              </div>

              <div className="panel card-inner">
                <h3>{t("settings.language")}</h3>
                <label>
                  {t("settings.langLabel")}
                  <select value={locale} onChange={(event) => setLocale(event.target.value as Locale)}>
                    {localeList.map((loc) => (
                      <option key={loc} value={loc}>{localeLabels[loc]}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="panel card-inner">
                <h3>{t("settings.backup")}</h3>
                <div className="row-actions">
                  <button onClick={() => void handleExportData()}>{t("settings.export")}</button>
                </div>
                <label>
                  {t("settings.importMode")}
                  <select value={importMode} onChange={(event) => setImportMode(event.target.value as SaveMode)}>
                    <option value="replace">{t("settings.importReplace")}</option>
                    <option value="merge">{t("settings.importMerge")}</option>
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
            <h3>{t("points.title")}</h3>
            <strong>{formatPoints(points)}</strong>
            <p>{t("points.shortcutHint")}</p>
            <button onClick={() => setShowPointsPanel(false)}>{t("points.close")}</button>
          </div>
        </div>
      )}

      {showQuickPanel && (
        <div className="modal-mask" onClick={() => setShowQuickPanel(false)}>
          <div className="modal card" onClick={(event) => event.stopPropagation()}>
            <h3>{t("quickPanel.title")}</h3>
            <button onClick={() => void handleShortcutAction("show_points")}>{t("quickPanel.showPoints")}</button>
            <button onClick={() => void handleShortcutAction("quick_new_task")}>{t("quickPanel.newTask")}</button>
            <button onClick={() => void handleShortcutAction("quick_checkin")}>{t("quickPanel.checkin")}</button>
            <button onClick={() => void handleShortcutAction("quick_redeem")}>{t("quickPanel.redeem")}</button>
            <button onClick={() => void handleShortcutAction("toggle_overlay")}>{t("quickPanel.toggleOverlay")}</button>
            <button onClick={() => setShowQuickPanel(false)}>{t("quickPanel.close")}</button>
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
            <h3>{actionNoteDialog.kind === "task" ? t("actionNote.taskTitle") : t("actionNote.habitTitle")}</h3>
            <p className="helper-text">{t("actionNote.target", { label: actionNoteDialog.targetLabel })}</p>
            <input
              autoFocus
              placeholder={t("actionNote.placeholder")}
              value={actionNoteDialog.note}
              onChange={(event) =>
                setActionNoteDialog((current) => (current ? { ...current, note: event.target.value } : current))
              }
            />
            <div className="row-actions">
              <button type="submit">{actionNoteDialog.kind === "task" ? t("actionNote.taskSubmit") : t("actionNote.habitSubmit")}</button>
              <button type="button" className="ghost" onClick={() => setActionNoteDialog(null)}>
                {t("actionNote.cancel")}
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

      {lightbox.imageSrc && (
        <Lightbox
          imageSrc={lightbox.imageSrc}
          zoom={lightbox.zoom}
          pan={lightbox.pan}
          onClose={lightbox.close}
          onWheel={lightbox.onWheel}
          onMouseDown={lightbox.onMouseDown}
          onMouseMove={lightbox.onMouseMove}
          onMouseUp={lightbox.onMouseUp}
          onMouseLeave={lightbox.onMouseLeave}
        />
      )}
    </div>
  );
}
