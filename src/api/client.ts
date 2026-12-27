import type {
  ActiveFocusTimer,
  AiConfig,
  AiHabitBatchResponse,
  AiPlanResponse,
  AiReviewRecord,
  AppSettings,
  AttachmentInfo,
  CoinLedgerEntry,
  CompanionState,
  CompleteTaskResult,
  DailyJournal,
  DayPlan,
  DayPlanBundle,
  EbbinghausItem,
  Goal,
  GoalInput,
  HabitBundle,
  HabitBundleItem,
  HabitCheckinResult,
  HabitGroup,
  HabitGroupInput,
  HabitLog,
  InsightsOverview,
  MarkdownApplySummary,
  OverlayState,
  QuickNote,
  RedemptionLog,
  RewardInput,
  RewardItem,
  Section,
  SectionInput,
  ShortcutBinding,
  TaskInput,
  TaskItem,
  WeeklySeason,
  AgentEvent,
  AgentConfirmation,
  AgentMessageRecord,
  AgentRunRecord,
  AgentState,
  AgentThread,
  ApplyDraftResult,
  DayBrief,
  DayPlanDraft,
  Memory,
  MemoryInput,
  Portrait,
  PresetImportResult,
  ReviewItem,
  ReviewQueue,
  ReviewRating,
  RoutineForecast,
  RoutineHealth,
  RoutineWeek,
  Sticker,
  TimeLog,
  TimeLogInput,
  UndoResult,
  WeekBudgetOverview
} from "../types";

/**
 * Unified DataClient interface decoupled from Tauri IPC so Phase 2 iPhone PWA
 * can drop in an HTTPS transport with zero changes to feature views or stores.
 */
export interface DataClient {
  getSettings(): Promise<AppSettings>;
  saveSettings(input: AppSettings): Promise<AppSettings>;
  getAiConfig(): Promise<AiConfig>;
  saveAiConfig(input: AiConfig): Promise<AiConfig>;
  testAiConnection(input?: AiConfig): Promise<string>;
  getUserProfile(): Promise<string>;
  saveUserProfile(profile: string): Promise<string>;
  listShortcuts(): Promise<ShortcutBinding[]>;
  saveShortcuts(bindings: ShortcutBinding[]): Promise<ShortcutBinding[]>;
  getOverlayState(): Promise<OverlayState>;
  toggleOverlay(enabled: boolean): Promise<OverlayState>;
  updateOverlay(input: OverlayState): Promise<OverlayState>;
  saveWindowMetrics(): Promise<void>;
  getLaunchOnLogin(): Promise<boolean>;
  setLaunchOnLogin(enabled: boolean): Promise<boolean>;

  listSections(includeArchived?: boolean): Promise<Section[]>;
  upsertSection(input: SectionInput): Promise<Section>;
  deleteSection(id: string): Promise<void>;
  reorderSections(orderedIds: string[]): Promise<void>;

  listGoals(includeArchived?: boolean): Promise<Goal[]>;
  upsertGoal(input: GoalInput): Promise<Goal>;
  deleteGoal(id: string): Promise<void>;
  syncTaskStepsToGoal(taskId: string): Promise<Goal>;

  getDayPlan(date?: string): Promise<DayPlanBundle>;
  getDayMarkdown(date: string): Promise<string>;
  applyDayMarkdown(date: string, markdown: string): Promise<MarkdownApplySummary>;
  upsertTask(input: TaskInput): Promise<TaskItem>;
  toggleTaskComplete(taskId: string, done: boolean, note?: string): Promise<CompleteTaskResult>;
  toggleTaskStep(taskId: string, stepId: string, done: boolean): Promise<TaskItem>;
  deleteTask(taskId: string): Promise<number>;
  deferOrDropTask(
    taskId: string,
    action: "move_to_date" | "return_to_pool" | "drop",
    targetDate?: string,
    reason?: string
  ): Promise<void>;
  lockDayPlan(date: string, stakeCoins: number): Promise<DayPlanBundle>;
  setDayFeeling(date: string, feeling: string | null, wrapDay?: boolean): Promise<DayPlan>;
  markDayDisruption(
    date: string,
    reason: string,
    useExcuseShield: boolean,
    deferPendingToTomorrow: boolean
  ): Promise<DayPlanBundle>;

  listHabitGroups(date?: string, includeArchived?: boolean): Promise<HabitGroup[]>;
  upsertHabitGroup(input: HabitGroupInput): Promise<HabitGroup>;
  deleteHabitGroup(id: string): Promise<void>;
  logHabitDelta(
    groupId: string,
    optionId: string,
    deltaCount: number,
    date?: string,
    note?: string
  ): Promise<HabitCheckinResult>;
  listHabitBundles(): Promise<HabitBundle[]>;
  upsertHabitBundle(id: string | undefined, name: string, items: HabitBundleItem[]): Promise<HabitBundle>;
  deleteHabitBundle(id: string): Promise<void>;
  executeHabitBatch(
    items: HabitBundleItem[],
    date?: string,
    note?: string
  ): Promise<[number, number, number]>;
  listHabitLogs(limit?: number): Promise<HabitLog[]>;

  listRewards(): Promise<RewardItem[]>;
  upsertReward(input: RewardInput): Promise<RewardItem>;
  deleteReward(id: string): Promise<void>;
  redeemReward(rewardId: string): Promise<[RedemptionLog, number]>;
  listRedemptions(limit?: number): Promise<RedemptionLog[]>;
  getCoinBalance(): Promise<number>;
  listCoinLedger(limit?: number): Promise<CoinLedgerEntry[]>;

  listQuickNotes(query?: string, sectionId?: string, limit?: number): Promise<QuickNote[]>;
  createQuickNote(
    contentMd: string,
    attachmentIds: string[],
    sectionId?: string | null
  ): Promise<QuickNote>;
  updateQuickNote(
    id: string,
    contentMd: string,
    attachmentIds: string[],
    sectionId?: string | null
  ): Promise<QuickNote>;
  deleteQuickNote(id: string): Promise<void>;
  advanceNoteReview(id: string, mute: boolean): Promise<void>;
  listEbbinghausReview(forDate?: string): Promise<EbbinghausItem[]>;
  getDailyJournal(entryDate: string): Promise<DailyJournal | null>;
  saveDailyJournal(entryDate: string, contentMd: string, aiAssisted?: boolean): Promise<DailyJournal>;
  listDailyJournals(limit?: number): Promise<DailyJournal[]>;
  storeAttachment(bytes: number[], mimeType?: string, fileName?: string): Promise<AttachmentInfo>;
  listAttachments(ids: string[]): Promise<AttachmentInfo[]>;

  getInsightsOverview(): Promise<InsightsOverview>;
  updateWeeklySeason(targetCoreTasks: number, bonusCoins: number): Promise<WeeklySeason>;
  claimWeeklySeasonBonus(): Promise<[WeeklySeason, number]>;
  exportDataV2(): Promise<string>;
  importDataV2(jsonPayload: string): Promise<void>;

  aiProposeDayPlan(planDate: string, mode: "plan" | "disruption", userPrompt: string): Promise<AiPlanResponse>;
  aiParseHabitBatch(userText: string): Promise<AiHabitBatchResponse>;
  aiPetLines(input: { couple: string; who: "sheena" | "mimi"; automatic: boolean }): Promise<Array<{ ja: string; zh: string }>>;
  aiDraftDailyJournal(entryDate: string): Promise<string>;
  aiGeneratePeriodReview(periodType: "week" | "month"): Promise<AiReviewRecord>;

  // ── v3: planning engine ──
  ensureDayInitialized: (date?: string, force?: boolean) => Promise<DayPlanBundle>;
  previewDayPlan: (date?: string, energy?: string, capacityMinutes?: number) => Promise<DayPlanDraft>;
  applyDayPlan: (date?: string, energy?: string, capacityMinutes?: number) => Promise<ApplyDraftResult>;
  /** Puts one item from 今天先不排 back on the day as a normal task. */
  pullDeferred: (date: string, autoKey: string) => Promise<TaskItem>;
  /** Planned vs done for each active routine over the last 14 days. */
  routineHealth: () => Promise<RoutineHealth[]>;
  listForecasts: () => Promise<RoutineForecast[]>;
  completeTaskEx: (
    taskId: string,
    done: boolean,
    note?: string | null,
    actualMinutes?: number | null,
    makeReview?: boolean | null,
    completedParts?: number
  ) => Promise<CompleteTaskResult>;
  completeTaskGroup: (taskIds: string[], done: boolean) => Promise<CompleteTaskResult[]>;
  startFocus(taskId: string): Promise<void>;
  saveFocus(taskId: string, minutesByDay: Record<string, number>): Promise<void>;
  getActiveTimer(): Promise<ActiveFocusTimer | null>;
  setActiveTimer(timer: ActiveFocusTimer | null): Promise<ActiveFocusTimer | null>;
  logTime: (input: TimeLogInput) => Promise<TimeLog>;
  listTimeLogs: (start: string, end: string, goalId?: string) => Promise<TimeLog[]>;
  deleteTimeLog: (id: string) => Promise<void>;
  weekBudget: (date?: string) => Promise<WeekBudgetOverview>;
  setWeekTarget: (goalId: string, date: string | undefined, targetMinutes: number, reason: string) => Promise<RoutineWeek>;
  pauseRoutine: (goalId: string, untilDate: string | null) => Promise<Goal>;
  importStudyPlan: () => Promise<PresetImportResult>;

  reviewQueue: (date?: string) => Promise<ReviewQueue>;
  listReviewItems: (includeInactive?: boolean) => Promise<ReviewItem[]>;
  rateReview: (id: string, rating: ReviewRating) => Promise<ReviewItem>;
  makeReviewFromTask: (taskId: string) => Promise<ReviewItem | null>;
  addReview: (title: string, contentMd?: string, minutes?: number | null, firstDue?: string | null) => Promise<ReviewItem>;
  updateReview: (id: string, title: string, contentMd: string, hint: string) => Promise<ReviewItem>;
  setReviewStatus: (id: string, status: string) => Promise<void>;
  deleteReview: (id: string) => Promise<void>;

  listMemories: () => Promise<Memory[]>;
  upsertMemory: (input: MemoryInput) => Promise<Memory>;
  deleteMemory: (id: string) => Promise<void>;
  listStickers: () => Promise<Sticker[]>;
  companionState: () => Promise<CompanionState>;
  companionBuy: (key: string) => Promise<CompanionState>;
  companionWear: (key: string) => Promise<CompanionState>;
  companionPat: () => Promise<CompanionState>;
  getAgentState: () => Promise<AgentState>;
  saveAgentState: (input: AgentState) => Promise<AgentState>;

  agentSend: (threadId: string | null, message: string, purpose?: string) => Promise<AgentRunRecord>;
  /** Stops a run in progress; false if it had already finished. */
  agentStop: (runId: string) => Promise<boolean>;
  agentPortrait: () => Promise<Portrait>;
  /** Reflects on the last active day if that evening was never closed. */
  agentCatchUp: () => Promise<AgentRunRecord | null>;
  agentConfirmations: () => Promise<AgentConfirmation[]>;
  agentDecide: (runId: string, index: number | null, minutes: number | null) => Promise<AgentRunRecord>;
  agentUndo: (runId: string) => Promise<UndoResult>;
  agentListThreads: () => Promise<AgentThread[]>;
  agentCreateThread: (title?: string) => Promise<AgentThread>;
  agentDeleteThread: (id: string) => Promise<void>;
  agentMessages: (threadId: string, limit?: number) => Promise<AgentMessageRecord[]>;
  agentRuns: (threadId?: string | null, limit?: number) => Promise<AgentRunRecord[]>;
  refreshBrief: (date?: string) => Promise<DayBrief>;
  agentWeeklyPlan: (force?: boolean) => Promise<AgentRunRecord | null>;
  agentReflect: () => Promise<AgentRunRecord>;
  onAgentEvent: (handler: (e: AgentEvent) => void) => Promise<() => void>;
}
