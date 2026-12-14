export type TabKey = "today" | "plan" | "habits" | "notes" | "insights" | "settings";
export type FeelingType = "easy" | "steady" | "strained" | "fatigued";
export type TaskTier = "core" | "bonus";
export type TaskStatus = "pending" | "done" | "deferred" | "dropped";

export interface AppSettings {
  timezone: string;
  mitBonusRate: number;
  defaultMitStake: number;
  weeklyExcusedLimit: number;
  defaultEstMinutes: number;
  defaultTaskPoints: number;
  themeMode: "light" | "dark";
  fontScale: number;
}

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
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
