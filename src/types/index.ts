export type TabKey =
  | "today"
  | "agent"
  | "blueprint"
  | "review"
  | "habits"
  | "notes"
  | "insights"
  | "settings";
export type FeelingType = "easy" | "steady" | "strained" | "fatigued";
export type TaskTier = "core" | "routine" | "bonus" | "review";
export type TaskSlot = "focus" | "fragment";
export type MascotMood = "happy" | "focused" | "worried" | "sleepy" | "celebrate" | "thinking";
export type TaskStatus = "pending" | "done" | "deferred" | "dropped";

/** What the assistant is called unless the user picks a name. */

export interface AppSettings {
  timezone: string;
  mitBonusRate: number;
  defaultMitStake: number;
  weeklyExcusedLimit: number;
  defaultEstMinutes: number;
  defaultTaskPoints: number;
  themeMode: "light" | "dark";
  fontScale: number;
  /** Focus capacity per weekday Mon..Sun (minutes). */
  capacityMinutes: number[];
  reviewBudgetMinutes: number;
  autoPlan: boolean;
  autoBrief: boolean;
  autoReflect: boolean;
  surpriseLevel: number;
  mascotName: string;
  /** "roommates": a couple with Japanese lines; "mochi": only the rice cake. */
  companionStyle: "roommates" | "mochi";
  /** What the music button searches for; empty hides it. */
  musicQuery: string;
  /** Sound effects, 0 (off) to 100. */
  soundVolume: number;
  /** Who stands on the desktop (desktop app only). */
  desktopPet: "both" | "sheena" | "mimi" | "off";
  /** 鹿乃 as a 3D model or as a 2D drawing, in the main window and on the desktop. */
  homeFigure: "3d" | "2d";
  petFigure: "3d" | "2d";
  /** The same for couples that come as models. */
  homePairFigure: "3d" | "2d";
  petPairFigure: "3d" | "2d";
  petAiLines: boolean;
  /** How often they speak up on their own; "quiet" is never. */
  petChatter: "lively" | "normal" | "quiet";
  /** Desktop pet scale multiplier (0.55–1.5, default 1.0). */
  petScale: number;
  /** Size today to what recent days actually finished (when they fell well short of plan). */
  adaptiveCapacity: boolean;
  /** Hour (0–8) at which a new planner day starts; before it, it's still "yesterday". */
  dayStartHour: number;
}

export interface ModelProfile {
  id: string;
  label: string;
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  thinking: boolean;
  effort: "low" | "high" | "max" | string;
  temperature: number | null;
}

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  profiles: ModelProfile[];
  routing: Record<string, string>;
}

export interface OverlayState {
  enabled: boolean;
  alwaysOnTop: boolean;
  locked: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
}

export interface ShortcutBinding {
  actionId: string;
  scope: "in_app" | "global";
  accelerator: string;
  enabled: boolean;
}

export interface Section {
  id: string;
  name: string;
  color: string;
  unit: string;
  defaultEstMinutes: number;
  defaultPoints: number;
  isArchived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SectionInput {
  id?: string;
  name: string;
  color: string;
  unit: string;
  defaultEstMinutes: number;
  defaultPoints: number;
  isArchived?: boolean;
  sortOrder?: number;
}

export interface PlaybookStep {
  id: string;
  title: string;
  estMinutes: number | null;
  done: boolean;
}

export interface Goal {
  id: string;
  title: string;
  kind: "goal" | "routine";
  sectionId: string;
  deadlineDate: string | null;
  defaultEstMinutes: number;
  defaultPoints: number;
  playbookSteps: PlaybookStep[];
  notes: string;
  isArchived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  spec: RoutineSpec;
}

export interface GoalInput {
  id?: string;
  title: string;
  kind: "goal" | "routine";
  sectionId: string;
  deadlineDate: string | null;
  defaultEstMinutes: number;
  defaultPoints: number;
  playbookSteps: PlaybookStep[];
  notes: string;
  isArchived?: boolean;
  sortOrder?: number;
  spec?: RoutineSpec | null;
}

export interface DayPlan {
  id: string;
  planDate: string;
  status: "unplanned" | "active" | "wrapped";
  mitStakeCoins: number;
  mitStakeSettled: boolean;
  mitBonusAwarded: boolean;
  feeling: FeelingType | null;
  excusedDisruption: boolean;
  disruptionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskItem {
  id: string;
  planDate: string;
  goalId: string | null;
  sectionId: string;
  tier: TaskTier;
  title: string;
  estMinutes: number;
  points: number;
  steps: PlaybookStep[];
  status: TaskStatus;
  completedAt: string | null;
  note: string | null;
  rescheduleReason: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  dueDate: string | null;
  actualMinutes: number | null;
  source: "manual" | "auto" | "agent" | "review";
  autoKey: string | null;
  reviewItemId: string | null;
  slot: TaskSlot;
  userTouched: boolean;
  doneDate: string | null;
  meta: TaskMeta;
}

export interface TaskMeta {
  partKeys?: string[];
  completedParts?: number;
  deferred?: string;
  reason?: string;
  curriculumKey?: string;
  curriculumTitle?: string;
  detail?: string;
  hasPrompts?: boolean;
  lite?: boolean;
  overdue?: boolean;
  /** Days since this routine was last worked on (set when ≥ 3). */
  staleDays?: number;
  /** Pulled back from 今天先不排 by the user. */
  pulledBack?: boolean;
  reviewStage?: number;
  content?: string;
  [k: string]: unknown;
}

export interface TaskInput {
  id?: string;
  planDate: string;
  goalId?: string | null;
  sectionId: string;
  tier: TaskTier;
  title: string;
  estMinutes: number;
  points: number;
  steps: PlaybookStep[];
  note?: string | null;
  sortOrder?: number;
  dueDate?: string | null;
  slot?: TaskSlot | null;
  source?: string | null;
  meta?: TaskMeta | null;
}

export interface DayFeelingPoint {
  date: string;
  feeling: FeelingType;
}

export interface LoadCalibration {
  avgCompletedCount7d: number;
  avgCompletedMinutes7d: number;
  recentFeelings: DayFeelingPoint[];
  burnoutWarning: string | null;
}

export interface DayPlanBundle {
  effort: { focus: number; fragment: number; review: number; bonus: number };
  planDate: string;
  todayDate: string;
  dayPlan: DayPlan;
  tasks: TaskItem[];
  sections: Section[];
  yesterdayPending: TaskItem[];
  calibration: LoadCalibration;
  weeklyExcusedUsed: number;
  weeklyExcusedLimit: number;
  coinBalance: number;
  brief: DayBrief | null;
  weekBudgets: BudgetStatus[];
  capacityMinutes: number;
  reviewBacklog: number;
  stickerCount: number;
  /** Routine sessions left out of today; not tasks until pulled back. */
  deferredItems: DraftItem[];
  /** Why today's capacity is smaller than the weekday setting, if it is. */
  loadNote: string | null;
}

export interface MarkdownApplySummary {
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  removedCount: number;
  createdSections: string[];
  bundle: DayPlanBundle;
}

export interface CompleteTaskResult {
  task: TaskItem;
  awardedPoints: number;
  mitBonusAwarded: number;
  mitStakeRefunded: number;
  coinBalance: number;
  reviewItem: ReviewItem | null;
  sticker: Sticker | null;
  allCoreDone: boolean;
}

export interface HabitOption {
  id: string;
  groupId: string;
  label: string;
  points: number;
  dailyLimit: number | null;
  sortOrder: number;
  todayCount: number;
}

export interface HabitGroup {
  id: string;
  name: string;
  mode: "counter" | "tiered";
  sectionId: string | null;
  isArchived: boolean;
  sortOrder: number;
  options: HabitOption[];
  createdAt: string;
  updatedAt: string;
}

export interface HabitGroupInput {
  id?: string;
  name: string;
  mode: "counter" | "tiered";
  sectionId: string | null;
  isArchived?: boolean;
  options: Array<{
    id?: string;
    label: string;
    points: number;
    dailyLimit: number | null;
  }>;
}

export interface HabitBundleItem {
  groupId: string;
  optionId: string;
  count: number;
}

export interface HabitBundle {
  id: string;
  name: string;
  items: HabitBundleItem[];
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface HabitLog {
  id: string;
  logDate: string;
  groupId: string;
  groupName: string;
  optionId: string;
  optionLabel: string;
  count: number;
  pointsDelta: number;
  note: string | null;
  createdAt: string;
}

export interface HabitCheckinResult {
  appliedDelta: number;
  coinBalance: number;
  todayCount: number;
}

export interface RewardItem {
  id: string;
  name: string;
  costPoints: number;
  limitType: "unlimited" | "window";
  windowDays: number | null;
  maxRedeemInWindow: number | null;
  sortOrder: number;
  redeemedInWindow: number;
  createdAt: string;
  updatedAt: string;
}

export interface RewardInput {
  id?: string;
  name: string;
  costPoints: number;
  limitType: "unlimited" | "window";
  windowDays: number | null;
  maxRedeemInWindow: number | null;
}

export interface RedemptionLog {
  id: string;
  rewardId: string;
  rewardNameSnapshot: string;
  costPoints: number;
  redeemedAt: string;
}

export interface CoinLedgerEntry {
  id: string;
  sourceType: string;
  sourceId: string;
  rawDelta: number;
  appliedDelta: number;
  note: string | null;
  createdAt: string;
}

export interface AttachmentInfo {
  id: string;
  relPath: string;
  absPath: string;
  mimeType: string;
  sha256: string;
  sizeBytes: number;
  createdAt: string;
}

export interface QuickNote {
  id: string;
  contentMd: string;
  attachmentIds: string[];
  sectionId: string | null;
  reviewStage: number;
  nextReviewDate: string | null;
  reviewMuted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DailyJournal {
  id: string;
  entryDate: string;
  contentMd: string;
  aiAssisted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EbbinghausItem {
  kind: "note" | "journal";
  id: string;
  sourceDate: string;
  stageLabel: string;
  reviewStage: number;
  contentMd: string;
  attachmentIds: string[];
  sectionId: string | null;
}

export interface SectionAchievement {
  sectionId: string;
  sectionName: string;
  color: string;
  unit: string;
  completedTasks: number;
  totalMinutes: number;
  habitCheckins: number;
}

export interface HeatmapDay {
  date: string;
  completedCount: number;
  coreCompleted: number;
  coreTotal: number;
  feeling: FeelingType | null;
  excused: boolean;
}

export interface ComfortBucket {
  label: string;
  daysCount: number;
  avgCompletionRate: number;
  comfortableRate: number;
  strainedRate: number;
}

export interface WeeklySeason {
  id: string;
  weekStart: string;
  targetCoreTasks: number;
  completedCoreTasks: number;
  bonusCoins: number;
  claimedAt: string | null;
}

export interface AiReviewRecord {
  id: string;
  periodType: "week" | "month";
  periodKey: string;
  contentMd: string;
  createdAt: string;
}

export interface InsightsOverview {
  coinBalance: number;
  totalTasksCompleted: number;
  totalMinutesInvested: number;
  currentStreakDays: number;
  longestStreakDays: number;
  sectionAchievements: SectionAchievement[];
  heatmap: HeatmapDay[];
  comfortZone: ComfortBucket[];
  weeklySeason: WeeklySeason;
  aiReviews: AiReviewRecord[];
}

export interface AiPlanProposalTask {
  sectionName: string;
  title: string;
  tier: TaskTier;
  estMinutes: number;
  points: number;
  steps: PlaybookStep[];
  goalId: string | null;
}

export interface AiPlanProposal {
  id: string;
  label: string;
  rationale: string;
  estimatedMinutes: number;
  tasks: AiPlanProposalTask[];
}

export interface AiPlanResponse {
  calibrationNote: string | null;
  proposals: AiPlanProposal[];
  memorySuggestion: string | null;
}

export interface AiHabitMatch {
  groupId: string;
  groupName: string;
  optionId: string;
  optionLabel: string;
  count: number;
  pointsDelta: number;
  reason: string;
}

export interface AiHabitBatchResponse {
  matches: AiHabitMatch[];
  unmatchedNote: string | null;
}


// ═════════════════════════ v3 ═════════════════════════

export type Cadence =
  | { type: "daily" }
  | { type: "weekdays"; days: number[] }
  | { type: "weeklyBudget" }
  | { type: "everyNDays"; min: number; max: number }
  | { type: "flexible" };

export interface WeekdayVariant {
  days: number[];
  title: string;
  estMinutes: number | null;
  steps: string[];
  detail: string;
}

export interface LiteVariant {
  title: string;
  estMinutes: number;
  steps: string[];
}

export interface Substitute {
  goalId: string;
  title: string;
  ratio: number;
}

export interface CurriculumItem {
  key: string;
  title: string;
  detail: string;
  startDate: string | null;
  endDate: string | null;
  estMinutes: number | null;
}

export interface Curriculum {
  mode: "sequence" | "dated" | "cycle" | "counter" | string;
  items: CurriculumItem[];
  doneKeys: string[];
  cycleUnit: string;
  anchorDate: string | null;
  counterTemplate: string;
  counterNext: number;
  counterParts: number;
  counterPartNext: number;
  partsPerSession?: number;
  counterMax: number | null;
}

export interface PromptSnippet {
  label: string;
  content: string;
}

export interface ReviewPolicy {
  enabled: boolean;
  minutes: number | null;
  hint: string;
}

export interface RoutineSpec {
  cadence: Cadence;
  minMinutes: number | null;
  maxMinutes: number | null;
  weeklyBudgetMinutes: number | null;
  weeklyFloorMinutes: number | null;
  sessionMinMinutes: number | null;
  sessionMaxMinutes: number | null;
  preferredWeekdays: number[];
  variants: WeekdayVariant[];
  lite: LiteVariant | null;
  effort: number;
  priority: number;
  slot: TaskSlot | string;
  substitutes: Substitute[];
  curriculum: Curriculum | null;
  prompts: PromptSnippet[];
  review: ReviewPolicy;
  pausedUntil: string | null;
  startDate: string | null;
  endDate: string | null;
  tags: string[];
  detail: string;
}

export interface TimeLog {
  id: string;
  logDate: string;
  goalId: string | null;
  sectionId: string | null;
  taskId: string | null;
  minutes: number;
  note: string | null;
  source: string;
  createdAt: string;
}

export interface TimeLogInput {
  date?: string | null;
  goalId?: string | null;
  sectionId?: string | null;
  taskId?: string | null;
  minutes: number;
  note?: string | null;
  source?: string | null;
}

export interface RoutineWeek {
  id: string;
  goalId: string;
  weekStart: string;
  baseMinutes: number;
  carryInMinutes: number;
  targetMinutes: number;
  status: string;
  reason: string;
  decidedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type BudgetState = "normal" | "reduced" | "boosted" | "paused" | "substituted" | "projected";

export interface BudgetStatus {
  unitProgress?: string | null;
  goalId: string;
  title: string;
  sectionId: string;
  weekStart: string;
  baseMinutes: number;
  floorMinutes: number;
  carryInMinutes: number;
  targetMinutes: number;
  actualMinutes: number;
  remainingMinutes: number;
  status: BudgetState | string;
  reason: string;
  decidedBy: string;
  effort: number;
}

export interface WeekBudgetOverview {
  weekStart: string;
  items: BudgetStatus[];
  prevWeekCompletion: number | null;
  notes: string[];
}

export interface ReviewItem {
  id: string;
  title: string;
  contentMd: string;
  hint: string;
  sourceTaskId: string | null;
  goalId: string | null;
  sectionId: string | null;
  baseMinutes: number;
  fixedMinutes: number | null;
  stage: number;
  ease: number;
  intervalDays: number;
  nextDueDate: string | null;
  lastReviewedDate: string | null;
  lapses: number;
  status: "active" | "graduated" | "muted" | string;
  createdDate: string;
  suggestedMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewQueue {
  date: string;
  due: ReviewItem[];
  upcoming: ReviewItem[];
  totalActive: number;
}

export type ReviewRating = "again" | "hard" | "good" | "easy";

export interface DraftItem {
  autoKey: string;
  goalId: string | null;
  reviewItemId: string | null;
  sectionId: string;
  title: string;
  tier: TaskTier;
  estMinutes: number;
  slot: TaskSlot;
  steps: PlaybookStep[];
  dueDate: string | null;
  reason: string;
  priority: number;
  meta: TaskMeta;
  dayShareMinutes: number;
  minMinutes: number | null;
  maxMinutes: number | null;
}

export interface DayPlanDraft {
  date: string;
  items: DraftItem[];
  capacityMinutes: number;
  focusMinutes: number;
  fragmentMinutes: number;
  fixedFocusMinutes: number;
  energy: string;
  notes: string[];
  skipped: string[];
  reviewBacklog: number;
  deferred: DraftItem[];
  loadNote: string | null;
  capacityManual: boolean;
}

export interface RoutineHealth {
  goalId: string;
  title: string;
  planned: number;
  done: number;
  droppedStreak: number;
  lastDone: string | null;
  status: "ok" | "slipping" | "stalled";
}

/** When a course will be finished at its real pace. */
export interface RoutineForecast {
  goalId: string;
  title: string;
  total: number;
  left: number;
  slots: number;
  units: number;
  /** False while there is too little to go by: `finish` then assumes no session is missed. */
  known: boolean;
  finish: string | null;
  target: string | null;
  unfinished: number;
  status: "late" | "tight" | "ok" | "open";
  options: string[];
}

export interface ApplyDraftResult {
  created: number;
  updated: number;
  removed: number;
  kept: number;
  draft: DayPlanDraft;
}

export interface Memory {
  id: string;
  kind: "alias" | "skill" | "preference" | "fact" | "pattern" | "goal" | "constraint" | string;
  content: string;
  importance: number;
  pinned: boolean;
  source: string;
  useCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentState {
  persona: string;
  workingNotes: string;
  updatedAt: string;
}

export interface MemoryInput {
  id?: string | null;
  kind: string;
  content: string;
  importance?: number | null;
  pinned?: boolean | null;
}

export interface Sticker {
  id: string;
  stickerKey: string;
  emoji: string;
  name: string;
  rarity: "common" | "rare" | "legendary" | string;
  reason: string;
  createdAt: string;
}

export interface DayBrief {
  planDate: string;
  contentMd: string;
  mood: MascotMood | string;
  source: "ai" | "local" | string;
  createdAt: string;
}

export interface AgentThread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentToolCallRecord {
  id: string;
  name: string;
  arguments: string;
}

export interface AgentMessageRecord {
  id: string;
  threadId: string;
  runId: string | null;
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  reasoning: string | null;
  toolCalls: AgentToolCallRecord[];
  toolCallId: string | null;
  toolName: string | null;
  createdAt: string;
}

export interface AgentActionSummary {
  tool: string;
  summary: string;
  ok: boolean;
}

export interface AgentConfirmation {
  runId: string;
  threadId: string;
  question: string;
  minutes: number | null;
  askMinutes: boolean;
  choices: Array<{ label: string; detail: string; taskId?: string | null }>;
  stale: boolean;
}

export interface AgentRunRecord {
  id: string;
  threadId: string | null;
  purpose: string;
  model: string;
  status: "running" | "pending" | "cancelled" | "done" | "error" | "undone";
  finalMessage: string;
  actions: AgentActionSummary[];
  undoable: boolean;
  tokensIn: number;
  tokensOut: number;
  /** Input tokens served from the provider's prompt cache. */
  tokensCached?: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AgentEvent =
  | { kind: "runStarted"; runId: string; threadId?: string | null; purpose: string; model: string }
  /** A model call begins or starts over: partial output shown so far is obsolete. */
  | { kind: "stepStarted"; runId: string }
  | { kind: "delta"; runId: string; text: string; reasoning: string }
  | { kind: "thinking"; runId: string; text: string }
  | { kind: "assistantMessage"; runId: string; content: string }
  | { kind: "toolCall"; runId: string; callId: string; name: string; arguments: string }
  | { kind: "toolResult"; runId: string; callId: string; name: string; ok: boolean; summary: string; changed: boolean }
  | { kind: "finished"; run: AgentRunRecord }
  | { kind: "failed"; runId: string; message: string };

/** An outfit, or a couple who can keep the user company. */
export interface CompanionItem {
  key: string;
  name: string;
  blurb: string;
  cost: number;
  /** Bond level needed before it can be bought. */
  level: number;
  owned: boolean;
}

export interface CompanionState {
  outfits: CompanionItem[];
  /** Who can come, and the key of the couple that is here. */
  couples: CompanionItem[];
  couple: string;
  /** An outfit key, or "auto" to dress by hour and season. */
  wearing: string;
  bondPoints: number;
  bondLevel: number;
  levelStart: number;
  /** null at the top level. */
  nextLevel: number | null;
  coinBalance: number;
}

/** What the user's own records show about how they work. */
export interface Portrait {
  activeDays: number;
  lastActive: string | null;
  /** Full days without a record since then. */
  idleDays: number;
  facts: Array<{ key: string; text: string; basis: string }>;
}

export interface UndoResult {
  runId: string;
  applied: boolean;
  skippedConflicts: number;
}

export interface PresetImportResult {
  createdRoutines: number;
  updatedRoutines: number;
  createdSections: number;
  memoriesAdded: number;
}

export interface ActiveFocusTimer {
  taskId: string;
  title: string;
  startedAt: number;
  accumulatedMs: number;
  elapsedByDay?: Record<string, number>;
  reviewItemId?: string | null;
  partCount?: number;
}

export interface RemoteServerConfig {
  enabled: boolean;
  baseUrl: string;
  token: string;
}

export interface SyncEvent {
  method: string;
  clientId: string;
}
