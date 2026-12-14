import type {
  AiConfig,
  AiHabitBatchResponse,
  AiPlanResponse,
  AiReviewRecord,
  AppSettings,
  AttachmentInfo,
  CoinLedgerEntry,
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
  WeeklySeason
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
  testAiConnection(): Promise<string>;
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
  aiDraftDailyJournal(entryDate: string): Promise<string>;
  aiGeneratePeriodReview(periodType: "week" | "month"): Promise<AiReviewRecord>;
}
