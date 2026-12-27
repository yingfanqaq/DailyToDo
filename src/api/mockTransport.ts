/**
 * In-memory demo backend used when the UI runs in a plain browser
 * (`npm run dev` outside Tauri). Lets you click around the whole app with
 * realistic sample data; nothing is persisted.
 */
import type { DataClient } from "./client";
import { COUPLES, coupleName, DEFAULT_COUPLE } from "../components/duo/cast";
import { todayYmd } from "../utils/format";
import type {
  ActiveFocusTimer,
  AgentEvent,
  AgentConfirmation,
  AgentMessageRecord,
  AgentRunRecord,
  AgentState,
  AgentThread,
  AppSettings,
  BudgetStatus,
  DayPlanBundle,
  DraftItem,
  Goal,
  Memory,
  ReviewItem,
  RoutineSpec,
  Section,
  Sticker,
  TaskItem
} from "../types";

const now = () => new Date().toISOString();
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = todayYmd("Asia/Shanghai");
const addDays = (s: string, n: number) => {
  const d = new Date(`${s}T00:00:00`);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
let seq = 1;
const id = () => `demo-${(seq++).toString(16).padStart(4, "0")}-${Math.random().toString(16).slice(2, 10)}`;

const sections: Section[] = [
  ["科研", "#F0607F"],
  ["英语", "#3E9E6A"],
  ["日语", "#7A66E8"],
  ["开发与刷题", "#1F93CC"]
].map(([name, color], i) => ({
  id: `sec-${i}`,
  name,
  color,
  unit: "次",
  defaultEstMinutes: 30,
  defaultPoints: 15,
  isArchived: false,
  sortOrder: i,
  createdAt: now(),
  updatedAt: now()
}));
const [SCI, EN, JP, DEV] = sections.map((s) => s.id);

const baseSpec: RoutineSpec = {
  cadence: { type: "daily" },
  minMinutes: null,
  maxMinutes: null,
  weeklyBudgetMinutes: null,
  weeklyFloorMinutes: null,
  sessionMinMinutes: null,
  sessionMaxMinutes: null,
  preferredWeekdays: [],
  variants: [],
  lite: null,
  effort: 2,
  priority: 3,
  slot: "focus",
  substitutes: [],
  curriculum: null,
  prompts: [],
  review: { enabled: false, minutes: null, hint: "" },
  pausedUntil: null,
  startDate: null,
  endDate: null,
  tags: [],
  detail: ""
};

function goal(gid: string, title: string, sectionId: string, est: number, spec: Partial<RoutineSpec>): Goal {
  return {
    id: gid,
    title,
    kind: "routine",
    sectionId,
    deadlineDate: null,
    defaultEstMinutes: est,
    defaultPoints: 15,
    playbookSteps: [],
    notes: "",
    isArchived: false,
    sortOrder: 0,
    createdAt: now(),
    updatedAt: now(),
    spec: { ...baseSpec, ...spec }
  };
}

const goals: Goal[] = [
  goal("g-papers", "论文精读（含代码）", SCI, 330, { minMinutes: 300, maxMinutes: 360, effort: 3, priority: 5, review: { enabled: true, minutes: 15, hint: "复述核心贡献 + 关键公式" } }),
  goal("g-hand", "手写实现", SCI, 60, {
    cadence: { type: "everyNDays", min: 2, max: 3 },
    effort: 3,
    priority: 4,
    curriculum: { mode: "sequence", items: [{ key: "S13", title: "S13 Alpha Blending 手推 & 反向传播", detail: "", startDate: null, endDate: null, estMinutes: null }], doneKeys: [], cycleUnit: "week", anchorDate: null, counterTemplate: "", counterNext: 0, counterParts: 0, counterPartNext: 0, counterMax: null }
  }),
  goal("g-notes", "3DGS 基础笔记阅读", SCI, 90, { minMinutes: 60, maxMinutes: 120, priority: 4 }),
  goal("g-bbc", "BBC 六分钟英语 · 精听 1 篇", EN, 40, {
    minMinutes: 30,
    maxMinutes: 50,
    effort: 3,
    priority: 4,
    prompts: [{ label: "BBC 摘表达 + 跟读片段", content: "下面是一期 BBC 6 Minute English 的英文视频……" }],
    review: { enabled: true, minutes: 5, hint: "晚间朗读回忆这一期摘录的表达" },
    lite: { title: "BBC 轻量版 · 盲听 1 遍 + 跟读 1 分钟", estMinutes: 15, steps: [] }
  }),
  goal("g-wanglu", "王陆语料库 · 听写一轮", EN, 60, { cadence: { type: "weeklyBudget" }, weeklyBudgetMinutes: 90, weeklyFloorMinutes: 45, sessionMinMinutes: 45, sessionMaxMinutes: 90, effort: 3, priority: 4 }),
  goal("g-course", "顾家北写作课 / 刘洪波阅读课", EN, 90, { cadence: { type: "weeklyBudget" }, weeklyBudgetMinutes: 210, weeklyFloorMinutes: 60, sessionMinMinutes: 60, sessionMaxMinutes: 120, effort: 1, substitutes: [{ goalId: "g-practice", title: "雅思实战练习", ratio: 0.7 }] }),
  goal("g-reading", "阅读练习", EN, 30, { cadence: { type: "weekdays", days: [1, 2, 3, 4, 5] }, effort: 3, priority: 4, review: { enabled: true, minutes: 8, hint: "" } }),
  goal("g-bsj", "byte size Japanese · 泛听 1–2 期", JP, 20, { slot: "fragment", effort: 1, priority: 2, prompts: [{ label: "日语教练拆解（防剧透）", content: "你是一位擅长提升中高级学习者……" }] }),
  goal("g-shin", "新标日中级", JP, 60, { cadence: { type: "weeklyBudget" }, weeklyBudgetMinutes: 240, sessionMinMinutes: 30, sessionMaxMinutes: 60, curriculum: { mode: "counter", items: [], doneKeys: [], cycleUnit: "week", anchorDate: null, counterTemplate: "第{n}课 · 视频{p}/4", counterNext: 3, counterParts: 4, counterPartNext: 2, partsPerSession: 2, counterMax: null } }),
  goal("g-lc", "算法题", DEV, 50, { cadence: { type: "weeklyBudget" }, weeklyBudgetMinutes: 150, sessionMinMinutes: 45, sessionMaxMinutes: 60, effort: 3, priority: 4, review: { enabled: true, minutes: 15, hint: "不看代码重写一遍" } }),
  goal("g-practice", "雅思实战 · 机考打字写作", EN, 60, { cadence: { type: "weeklyBudget" }, weeklyBudgetMinutes: 60, effort: 3 }),
  goal("g-anki-en", "科研生词 → Anki（英语）", EN, 10, { tags: ["preset:anki_en"], slot: "fragment" }),
  goal("g-anki-jp", "科研生词 → Anki（日语）", JP, 10, { tags: ["preset:anki_jp"], slot: "fragment" })
];

function task(t: Partial<TaskItem> & { title: string; sectionId: string }): TaskItem {
  return {
    id: id(),
    planDate: today,
    goalId: null,
    tier: "routine",
    estMinutes: 30,
    points: 15,
    steps: [],
    status: "pending",
    completedAt: null,
    note: null,
    rescheduleReason: null,
    sortOrder: 0,
    createdAt: now(),
    updatedAt: now(),
    dueDate: null,
    actualMinutes: null,
    source: "auto",
    autoKey: null,
    reviewItemId: null,
    slot: "focus",
    userTouched: false,
    doneDate: null,
    meta: {},
    ...t
  };
}

let tasks: TaskItem[] = [
  task({ title: "论文精读（含代码）", sectionId: SCI, goalId: "g-papers", tier: "core", estMinutes: 240, meta: { reason: "每日常规（进行中的多日任务覆盖了一部分）" } }),
  task({ title: "手写实现 · S13 Alpha Blending 手推 & 反向传播", sectionId: SCI, goalId: "g-hand", tier: "core", estMinutes: 60, dueDate: addDays(today, 1), meta: { reason: "每 2–3 天一次，窗口到明天", curriculumKey: "S13" } }),
  task({
    title: "BBC 六分钟英语 · 精听 1 篇",
    sectionId: EN,
    goalId: "g-bbc",
    tier: "core",
    estMinutes: 40,
    status: "done",
    actualMinutes: 45,
    doneDate: today,
    steps: [
      { id: "s1", title: "纯盲听一遍：抓话题 + 开头 Quiz 问题", estMinutes: 7, done: true },
      { id: "s2", title: "对照纯英文稿精听，区分两种没听懂", estMinutes: 15, done: true },
      { id: "s3", title: "AI 摘录表达 + 影子跟读", estMinutes: 15, done: true }
    ],
    meta: { hasPrompts: true }
  }),
  task({ title: "复习 · LC 128 最长连续序列", sectionId: DEV, tier: "review", estMinutes: 15, reviewItemId: "r1", source: "auto", meta: { reason: "第 2 次复习（间隔 3 天）", content: "排序去重后数连续段；或用 HashSet 只从序列起点开始数 → O(n)" }, steps: [{ id: "h1", title: "不看代码重写一遍", estMinutes: null, done: false }] }),
  task({ title: "复习 · BBC 精听 · 表达朗读", sectionId: EN, tier: "review", estMinutes: 5, reviewItemId: "r2", meta: { reason: "第 1 次复习（间隔 1 天）" } }),
  task({ title: "精读 LGM 论文 + 跑代码", sectionId: SCI, goalId: "g-papers", tier: "routine", estMinutes: 600, planDate: addDays(today, -1), dueDate: addDays(today, 1), source: "agent", actualMinutes: 210 }),
  task({ title: "3DGS 基础笔记阅读", sectionId: SCI, goalId: "g-notes", estMinutes: 90 }),
  task({ title: "阅读练习 · 长难句 8 句", sectionId: EN, goalId: "g-reading", estMinutes: 30, status: "done", doneDate: today }),
  task({ title: "常考词汇 / 短语 / 语法 文档 · 常考短语.md", sectionId: EN, estMinutes: 30 }),
  task({ title: "不背单词 · 10 个新词", sectionId: EN, estMinutes: 15 }),
  task({ title: "科研生词 → Anki（英语）", sectionId: EN, goalId: "g-anki-en", estMinutes: 10, slot: "fragment" }),
  task({ title: "科研生词 → Anki（日语）", sectionId: JP, goalId: "g-anki-jp", estMinutes: 10, slot: "fragment" }),
  task({ title: "byte size Japanese · 精听 + 口语 1 期", sectionId: JP, estMinutes: 20, meta: { hasPrompts: true } }),
  task({ title: "byte size Japanese · 泛听 1–2 期", sectionId: JP, goalId: "g-bsj", estMinutes: 20, slot: "fragment" }),
  task({ title: "偏头鱼猫 N1 单词课 · 第12课", sectionId: JP, estMinutes: 30 }),
  task({ title: "新标日中级 · 第3课 · 视频2/4 + 第3课 · 视频3/4", sectionId: JP, goalId: "g-shin", estMinutes: 60, meta: { partKeys: ["n3p2", "n3p3"] } }),
  task({ title: "算法题 · W1 LC 15 三数之和", sectionId: DEV, goalId: "g-lc", tier: "bonus", estMinutes: 50, meta: { reason: "本周目标 150 分钟（今天偏满，标为余力）" } })
];

const budgets: BudgetStatus[] = [
  { goalId: "g-wanglu", title: "王陆语料库 · 听写一轮", sectionId: EN, weekStart: today, baseMinutes: 90, floorMinutes: 45, carryInMinutes: 0, targetMinutes: 90, actualMinutes: 0, remainingMinutes: 90, status: "normal", reason: "按基础预算", decidedBy: "system", effort: 3 },
  { goalId: "g-course", title: "顾家北写作课 / 刘洪波阅读课", sectionId: EN, weekStart: today, baseMinutes: 210, floorMinutes: 60, carryInMinutes: 90, targetMinutes: 120, actualMinutes: 60, remainingMinutes: 60, status: "reduced", reason: "之前多做了 90 分钟 → 本周减到 120 分钟", decidedBy: "system", effort: 1 },
  { goalId: "g-shin", title: "新标日中级", sectionId: JP, weekStart: today, baseMinutes: 240, floorMinutes: 60, carryInMinutes: 0, targetMinutes: 240, actualMinutes: 60, remainingMinutes: 180, status: "normal", reason: "按基础预算", decidedBy: "system", effort: 2 },
  { goalId: "g-lc", title: "算法题", sectionId: DEV, weekStart: today, baseMinutes: 150, floorMinutes: 60, carryInMinutes: -30, targetMinutes: 180, actualMinutes: 55, remainingMinutes: 125, status: "boosted", reason: "之前欠了 30 分钟（已减免一半）→ 本周补 30 分钟", decidedBy: "system", effort: 3 }
];

const reviews: ReviewItem[] = [
  { id: "r1", title: "复习 · LC 128 最长连续序列", contentMd: "HashSet，只从序列起点开始数 → O(n)", hint: "不看代码重写一遍，复述关键思路", sourceTaskId: null, goalId: "g-lc", sectionId: DEV, baseMinutes: 50, fixedMinutes: 15, stage: 1, ease: 2, intervalDays: 3, nextDueDate: today, lastReviewedDate: null, lapses: 0, status: "active", createdDate: today, suggestedMinutes: 15, createdAt: now(), updatedAt: now() },
  { id: "r2", title: "复习 · BBC 精听 · 表达朗读", contentMd: "a far cry from — 与……相去甚远\nget the hang of — 掌握窍门", hint: "晚间朗读回忆这一期摘录的表达", sourceTaskId: null, goalId: "g-bbc", sectionId: EN, baseMinutes: 40, fixedMinutes: 5, stage: 0, ease: 2, intervalDays: 1, nextDueDate: today, lastReviewedDate: null, lapses: 0, status: "active", createdDate: today, suggestedMinutes: 5, createdAt: now(), updatedAt: now() },
  { id: "r3", title: "复习 · S12 体渲染积分", contentMd: "", hint: "合上代码，手推核心公式", sourceTaskId: null, goalId: "g-hand", sectionId: SCI, baseMinutes: 60, fixedMinutes: 15, stage: 2, ease: 2.1, intervalDays: 7, nextDueDate: addDays(today, 2), lastReviewedDate: null, lapses: 1, status: "active", createdDate: today, suggestedMinutes: 15, createdAt: now(), updatedAt: now() }
];

const memories: Memory[] = [
  ["goal", "雅思长线备考，目标总分 7.5：听力 8 / 阅读 8 / 写作 6.5 / 口语 6.5。", true, "preset"],
  ["constraint", "雅思是机考：听力边听边打字，从第一天起就当场拼对完整答案。", true, "preset"],
  ["preference", "听课（被动输入）比自己做题轻松；听课超额而其他任务落下时，宁可换成做题。", true, "preset"],
  ["pattern", "BBC 精听实际常用 45 分钟左右，比预计多 5 分钟。", false, "reflection"],
  ["preference", "读带代码的论文喜欢拆成 3 天。", false, "chat"]
].map(([kind, content, pinned, source]) => ({
  id: id(),
  kind: kind as string,
  content: content as string,
  importance: 4,
  pinned: pinned as boolean,
  source: source as string,
  useCount: 3,
  lastUsedAt: null,
  createdAt: now(),
  updatedAt: now()
}));

const stickers: Sticker[] = [
  ["dango", "🍡", "三色团子", "common"],
  ["sakura", "🌸", "樱花雨", "rare"],
  ["matcha", "🍵", "抹茶拿铁", "common"]
].map(([k, e, n, r]) => ({ id: id(), stickerKey: k, emoji: e, name: n, rarity: r, reason: "随机掉落", createdAt: now() }));

let settings: AppSettings = {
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
  mascotName: coupleName(DEFAULT_COUPLE),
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

const draft = (title: string, sectionId: string, goalId: string, estMinutes: number, staleDays?: number, slot: "focus" | "fragment" = "focus"): DraftItem => ({
  autoKey: `routine:${goalId}:${today}`,
  goalId,
  reviewItemId: null,
  sectionId,
  title,
  tier: "routine",
  estMinutes,
  slot,
  steps: [],
  dueDate: null,
  reason: "每日常规",
  priority: 3,
  meta: staleDays ? { staleDays } : {},
  dayShareMinutes: estMinutes,
  minMinutes: null,
  maxMinutes: null
});
let deferredItems: DraftItem[] = [
  draft("3DGS 基础笔记阅读", SCI, "g-notes", 60, 4),
  draft("阅读练习 · 剑 4–9 一篇文章（不限时）", EN, "g-reading", 40, 3),
  draft("雅思实战 · 机考打字写作", EN, "g-practice", 45)
];

let coins = 128;
let activeTimer: ActiveFocusTimer | null = null;
let agentState: AgentState = {
  persona: "说话自然、克制、直接，像熟悉对方节奏的朋友兼规划搭档。不卖萌、不堆砌客套话。",
  workingNotes: "",
  updatedAt: ""
};
const threads: AgentThread[] = [{ id: "t1", title: "BBC 听完了", createdAt: now(), updatedAt: now() }];
const messages: AgentMessageRecord[] = [];
const runs: AgentRunRecord[] = [];
const confirmations = new Map<string, AgentConfirmation>();
const outfits = [
  { key: "uniform", name: "制服", blurb: "她们自己的那一身", cost: 0, level: 1, owned: true },
  { key: "pajama", name: "睡衣派对", blurb: "抱着玩偶，准备睡觉", cost: 120, level: 1, owned: false },
  { key: "winter", name: "冬日围巾", blurb: "毛呢大衣和厚厚的围巾", cost: 160, level: 2, owned: false },
  { key: "fawn", name: "小鹿斗篷", blurb: "带鹿角的斗篷，胸前挂着耳机，想唱歌", cost: 200, level: 3, owned: false },
  { key: "tea", name: "兔子茶会", blurb: "蓝裙子和白兔先生的下午茶", cost: 260, level: 5, owned: false },
  { key: "kimono", name: "新春和服", blurb: "一起去初诣", cost: 320, level: 6, owned: false }
];
const couples = Object.entries(COUPLES).map(([key, { work, free }]) => ({ key, name: coupleName(key), blurb: work, cost: free ? 0 : 100, level: 1, owned: Boolean(free) }));
let couple = DEFAULT_COUPLE;
let wearing = "uniform";
/** Puts on an outfit, or calls a couple in. */
const choose = (key: string) => {
  if (key in COUPLES) couple = key;
  else wearing = key;
};
let bond = 292;
const companionNow = () => {
  const levels = [0, 60, 150, 300, 500, 750, 1050, 1400, 1800, 2300];
  const level = levels.filter((need) => bond >= need).length;
  return { outfits: outfits.map((o) => ({ ...o })), couples: couples.map((c) => ({ ...c })), couple, wearing, bondPoints: bond, bondLevel: level, levelStart: levels[level - 1], nextLevel: levels[level] ?? null, coinBalance: coins };
};
const listeners = new Set<(e: AgentEvent) => void>();
const emit = (e: AgentEvent) => listeners.forEach((l) => l(e));
const stopped = new Set<string>();
/** Types a reply out the way a streamed one arrives; returns what got through before a stop. */
const typeOut = async (runId: string, text: string) => {
  let shown = "";
  for (let i = 0; i < text.length && !stopped.has(runId); i += 3) {
    const piece = text.slice(i, i + 3);
    shown += piece;
    emit({ kind: "delta", runId, text: piece, reasoning: "" });
    await sleep(45);
  }
  return shown;
};

const capacity = new Map<string, number>();
function bundle(date = today): DayPlanBundle {
  const effort = { focus: 0, fragment: 0, bonus: 0, review: 0 };
  for (const t of tasks.filter((t) => (t.doneDate ?? t.planDate) === date)) {
    const minutes = t.actualMinutes ?? (t.status === "done" ? t.estMinutes : 0);
    effort[t.slot === "fragment" ? "fragment" : t.tier === "bonus" ? "bonus" : "focus"] += minutes;
    if (t.tier === "review") effort.review += minutes;
  }
  return {
    effort,
    planDate: date,
    todayDate: today,
    dayPlan: { id: "dp", planDate: date, status: "active", mitStakeCoins: 0, mitStakeSettled: false, mitBonusAwarded: false, feeling: null, excusedDisruption: false, disruptionNote: null, createdAt: now(), updatedAt: now() },
    tasks: date === today ? [...tasks] : [],
    sections,
    yesterdayPending: [],
    calibration: { avgCompletedCount7d: 9.4, avgCompletedMinutes7d: 560, recentFeelings: [], burnoutWarning: null },
    weeklyExcusedUsed: 0,
    weeklyExcusedLimit: 2,
    coinBalance: coins,
    brief: {
      planDate: date,
      contentMd: "早呀～今天专注时间约 10 小时，节奏偏满但能拿下 ✨\n主线：论文精读、S13 手推反向传播、BBC 精听（已完成，好快！）\n刘洪波上周多听了 90 分钟，这周课程自动减到 2 小时，省下的时间留给做题 🍡",
      mood: "happy",
      source: "ai",
      createdAt: now()
    },
    weekBudgets: budgets,
    capacityMinutes: capacity.get(date) ?? settings.capacityMinutes[(new Date(date).getUTCDay() + 6) % 7],
    reviewBacklog: 1,
    stickerCount: stickers.length,
    deferredItems: date === today ? deferredItems : [],
    loadNote: null
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const impl: Partial<DataClient> = {
  getSettings: async () => settings,
  aiPetLines: async () => { throw new Error("演示模式不连接模型"); },
  saveSettings: async (s) => (settings = s),
  testAiConnection: async () => "演示模式未访问模型服务",
  saveAiConfig: async (cfg) => cfg,
  startFocus: async () => {},
  saveFocus: async (taskId, byDay) => {
    const task = tasks.find((t) => t.id === taskId)!;
    task.actualMinutes = (task.actualMinutes ?? 0) + Object.values(byDay).reduce((a, b) => a + b, 0);
  },
  getActiveTimer: async () => activeTimer,
  setActiveTimer: async (timer) => {
    activeTimer = timer;
    return activeTimer;
  },
  applyDayPlan: async (date = today, _energy, cap) => {
    if (cap !== undefined) capacity.set(date, cap);
    else capacity.delete(date);
    return { created: 0, updated: 0, removed: 0, kept: tasks.length, draft: await impl.previewDayPlan!(date) };
  },
  getAiConfig: async () => ({
    baseUrl: "https://api.deepseek.com",
    apiKey: "sk-demo",
    model: "deepseek-flash",
    profiles: [
      { id: "flash", label: "DeepSeek Flash", provider: "openai_compat", baseUrl: "", apiKey: "", model: "deepseek-flash", thinking: false, effort: "low", temperature: 0.4 },
      { id: "pro", label: "DeepSeek V4 Pro", provider: "openai_compat", baseUrl: "", apiKey: "", model: "deepseek-v4-pro", thinking: true, effort: "high", temperature: null }
    ],
    routing: {}
  }),
  getUserProfile: async () => "雅思 7.5 + N1 + 3DGS 科研",
  getOverlayState: async () => ({ enabled: false, alwaysOnTop: true, locked: false, x: 0, y: 0, width: 380, height: 620, opacity: 1 }),
  listShortcuts: async () => [],
  listSections: async () => sections,
  listGoals: async () => goals,
  getDayPlan: async (date) => bundle(date),
  ensureDayInitialized: async (date) => bundle(date),
  getCoinBalance: async () => coins,
  completeTaskEx: async (taskId, done, _note, actualMinutes, _makeReview, parts) => {
    const t = tasks.find((x) => x.id === taskId)!;
    t.status = done ? "done" : "pending";
    t.doneDate = done ? today : null;
    t.meta.completedParts = done ? parts : undefined;
    if (done) t.actualMinutes = actualMinutes ?? t.actualMinutes ?? (parts ? 30 * parts : t.estMinutes);
    coins += done ? t.points : -t.points;
    const core = tasks.filter((x) => x.tier === "core");
    const all = done && core.every((x) => x.status === "done");
    return {
      task: t,
      awardedPoints: done ? t.points : 0,
      mitBonusAwarded: all ? 20 : 0,
      mitStakeRefunded: 0,
      coinBalance: coins,
      reviewItem: null,
      sticker: done && Math.random() < 0.3 ? { id: id(), stickerKey: "fox", emoji: "🦊", name: "小狐狸", rarity: "rare", reason: "随机掉落", createdAt: now() } : null,
      allCoreDone: all
    };
  },
  completeTaskGroup: async (taskIds, done) => {
    const changed = taskIds.filter((id) => tasks.some((t) => t.id === id && (t.status === "done") !== done));
    return Promise.all(changed.map((id) => impl.completeTaskEx!(id, done)));
  },
  toggleTaskComplete: async (taskId, done) => impl.completeTaskEx!(taskId, done),
  toggleTaskStep: async (taskId, stepId, done) => {
    const t = tasks.find((x) => x.id === taskId)!;
    t.steps = t.steps.map((s) => (s.id === stepId ? { ...s, done } : s));
    return t;
  },
  rateReview: async (rid) => {
    tasks = tasks.map((t) => (t.reviewItemId === rid ? { ...t, status: "done" } : t));
    const r = reviews.find((x) => x.id === rid)!;
    r.stage += 1;
    r.nextDueDate = addDays(today, 7);
    return r;
  },
  reviewQueue: async () => ({ date: today, due: reviews.filter((r) => (r.nextDueDate ?? "") <= today), upcoming: reviews.filter((r) => (r.nextDueDate ?? "") > today), totalActive: 23 }),
  listEbbinghausReview: async () => [],
  weekBudget: async () => ({ weekStart: today, items: budgets, prevWeekCompletion: 0.78, notes: [] }),
  previewDayPlan: async (date) => ({
    date: date ?? today,
    items: tasks.filter((t) => t.planDate === today).map((t) => ({
      autoKey: t.id,
      goalId: t.goalId,
      reviewItemId: t.reviewItemId,
      sectionId: t.sectionId,
      title: t.title,
      tier: t.tier,
      estMinutes: t.estMinutes,
      slot: t.slot,
      steps: [],
      dueDate: t.dueDate,
      reason: t.meta.reason ?? "每日常规",
      priority: 3,
      meta: {},
      dayShareMinutes: t.estMinutes,
      minMinutes: null,
      maxMinutes: null
    })),
    capacityMinutes: 660,
    focusMinutes: 640,
    fragmentMinutes: 60,
    fixedFocusMinutes: 200,
    energy: "normal",
    notes: [],
    skipped: ["「王陆语料库 · 听写一轮」本周还剩 90 分钟，下一次在周四"],
    reviewBacklog: 1,
    deferred: deferredItems,
    loadNote: null,
    capacityManual: false
  }),
  pullDeferred: async (date, autoKey) => {
    const it = deferredItems.find((d) => d.autoKey === autoKey);
    if (!it) throw new Error("这一项已经不在「今天先不排」里了");
    deferredItems = deferredItems.filter((d) => d.autoKey !== autoKey);
    const t = task({ title: it.title, sectionId: it.sectionId, goalId: it.goalId, estMinutes: it.estMinutes, slot: it.slot, planDate: date, meta: { reason: it.reason, pulledBack: true } });
    tasks.push(t);
    return t;
  },
  routineHealth: async () => [
    { goalId: "g-notes", title: "3DGS 基础笔记阅读", planned: 4, done: 0, droppedStreak: 4, lastDone: null, status: "stalled" },
    { goalId: "g-reading", title: "阅读练习", planned: 5, done: 1, droppedStreak: 3, lastDone: addDays(today, -4), status: "slipping" },
    { goalId: "g-bbc", title: "BBC 六分钟英语 · 精听 1 篇", planned: 4, done: 4, droppedStreak: 0, lastDone: today, status: "ok" }
  ],
  listForecasts: async () => [
    { goalId: "g-shinhyo", title: "新标日中级", total: 50, left: 38, slots: 16, units: 9, known: true, finish: addDays(today, 118), target: addDays(today, 76), unfinished: 14, status: "late", options: ["把期限往后挪 42 天", "每周多排 3 次，期限不变", "只学最要紧的 24 节，跳过 14 节"] },
    { goalId: "g-leetcode", title: "算法题", total: 36, left: 33, slots: 2, units: 1, known: false, finish: addDays(today, 80), target: null, unfinished: 0, status: "open", options: [] }
  ],
  listMemories: async () => memories,
  upsertMemory: async (m) => {
    const ex = memories.find((x) => x.id === m.id);
    if (ex) Object.assign(ex, { content: m.content, pinned: m.pinned ?? ex.pinned });
    else memories.unshift({ id: id(), kind: m.kind, content: m.content, importance: 3, pinned: Boolean(m.pinned), source: "user", useCount: 0, lastUsedAt: null, createdAt: now(), updatedAt: now() });
    return memories[0];
  },
  listStickers: async () => stickers,
  companionState: async () => companionNow(),
  companionBuy: async (key) => {
    const item = [...outfits, ...couples].find((o) => o.key === key)!;
    if (coins < item.cost) throw new Error(`还差 ${item.cost - coins} 金币`);
    coins -= item.cost;
    item.owned = true;
    choose(key);
    return companionNow();
  },
  companionWear: async (key) => {
    choose(key);
    return companionNow();
  },
  companionPat: async () => {
    bond += 2;
    return companionNow();
  },
  getAgentState: async () => ({ ...agentState }),
  saveAgentState: async (input) => {
    agentState = {
      persona: input.persona.trim() || agentState.persona,
      workingNotes: input.workingNotes.trim(),
      updatedAt: now()
    };
    return { ...agentState };
  },
  agentListThreads: async () => threads,
  agentMessages: async (threadId) => messages.filter((m) => m.threadId === threadId),
  agentRuns: async (threadId) => runs.filter((r) => !threadId || r.threadId === threadId),
  agentConfirmations: async () => [...confirmations.values()],
  agentDecide: async (runId, index, minutes) => {
    const card = confirmations.get(runId);
    const run = runs.find((r) => r.id === runId);
    if (!card || !run) throw new Error("这条建议已处理");
    const target = tasks.find((t) => t.goalId === "g-bsj")!;
    if (index !== null) {
      if (index === 0) {
        target.title = card.choices[0].detail;
        target.status = "done";
        target.actualMinutes = minutes;
      } else {
        tasks.push(task({ title: card.choices[0].detail, sectionId: JP, tier: "bonus",
          status: "done", actualMinutes: minutes, estMinutes: minutes ?? 30 }));
      }
      run.actions = [{ tool: index ? "add_task" : "complete_task", summary: card.choices[index].label, ok: true }];
    }
    run.status = index === null ? "cancelled" : "done";
    run.finalMessage = index === null ? "已取消，没有修改计划。" : `已记录 ${minutes} 分钟。`;
    confirmations.delete(runId);
    messages.push({ id: id(), threadId: card.threadId, runId, role: "assistant", content: run.finalMessage,
      reasoning: null, toolCalls: [], toolCallId: null, toolName: null, createdAt: now() });
    return { ...run };
  },
  agentCreateThread: async () => {
    const t = { id: id(), title: "新对话", createdAt: now(), updatedAt: now() };
    threads.unshift(t);
    return t;
  },
  upsertTask: async (input) => {
    const { id: taskId, meta, ...fields } = input;
    const known = tasks.find((t) => t.id === taskId);
    if (known) return Object.assign(known, fields);
    const added = task({ ...fields, source: "manual" } as Partial<TaskItem> & { title: string; sectionId: string });
    tasks.push(added);
    return added;
  },
  deleteTask: async (taskId) => {
    const before = tasks.length;
    tasks = tasks.filter((t) => t.id !== taskId);
    return before - tasks.length;
  },
  onAgentEvent: async (h) => {
    listeners.add(h);
    return () => listeners.delete(h);
  },
  agentSend: async (threadId, message) => {
    const runId = id();
    const target = tasks.find((t) => t.status === "pending" && message.includes(t.title.slice(0, 3))) ?? tasks.find((t) => t.status === "pending" && t.tier !== "review");
    messages.push({ id: id(), threadId: threadId ?? "t1", runId, role: "user", content: message, reasoning: null, toolCalls: [], toolCallId: null, toolName: null, createdAt: now() });
    emit({ kind: "runStarted", runId, threadId: threadId ?? "t1", purpose: "chat", model: "deepseek-flash" });
    emit({ kind: "stepStarted", runId });
    const podcast = message.match(/听了\s*(.+?)\s*[播博]客/);
    const listening = tasks.find((task) => task.goalId === "g-bsj" && task.status === "pending");
    if (podcast && listening) {
      const title = `${podcast[1]} 播客`;
      const question = `要把今天的「${listening.title}」换成「${title}」并完成吗？`;
      const thread = threadId ?? "t1";
      confirmations.set(runId, { runId, threadId: thread, question, askMinutes: true, stale: false,
        minutes: Number(message.match(/(\d+)\s*分钟/)?.[1]) || null,
        choices: [{ label: "替换并完成", detail: title, taskId: listening.id }, { label: "另记为计划外完成", detail: "保留原任务" }] });
      const run: AgentRunRecord = { id: runId, threadId: thread, purpose: "chat", model: "demo",
        status: "pending", finalMessage: question, actions: [], undoable: false, tokensIn: 0, tokensOut: 0,
        error: null, createdAt: now(), updatedAt: now() };
      runs.unshift(run);
      messages.push({ id: id(), threadId: thread, runId, role: "assistant", content: question,
        reasoning: null, toolCalls: [], toolCallId: null, toolName: null, createdAt: now() });
      return run;
    }
    await sleep(500);
    emit({ kind: "toolCall", runId, callId: "c1", name: "get_day", arguments: "{}" });
    await sleep(400);
    emit({ kind: "toolResult", runId, callId: "c1", name: "get_day", ok: true, summary: "查看今天的计划（3/16 完成）", changed: false });
    await sleep(300);
    emit({ kind: "toolCall", runId, callId: "c2", name: "complete_task", arguments: "{}" });
    await sleep(600);
    if (target) {
      target.status = "done";
      target.actualMinutes = 45;
    }
    const summary = `✅ 完成「${target?.title ?? "任务"}」· 45 分钟 · +15 🪙 · 已加入复习`;
    emit({ kind: "toolResult", runId, callId: "c2", name: "complete_task", ok: true, summary, changed: true });
    emit({ kind: "stepStarted", runId });
    await sleep(400);
    const reply = `搞定！「${target?.title ?? "任务"}」记为 45 分钟，比预计多 5 分钟，我顺手放进明天的复习里了 🎧`;
    const shown = await typeOut(runId, reply);
    const run: AgentRunRecord = {
      id: runId,
      threadId: threadId ?? "t1",
      purpose: "chat",
      model: "deepseek-flash",
      status: stopped.has(runId) ? "cancelled" : "done",
      finalMessage: shown,
      actions: [{ tool: "complete_task", summary, ok: true }],
      undoable: true,
      tokensIn: 3200,
      tokensOut: 120,
      error: null,
      createdAt: now(),
      updatedAt: now()
    };
    runs.unshift(run);
    messages.push({ id: id(), threadId: run.threadId!, runId, role: "assistant", content: "", reasoning: null, toolCalls: [{ id: "c2", name: "complete_task", arguments: "{}" }], toolCallId: null, toolName: null, createdAt: now() });
    messages.push({ id: id(), threadId: run.threadId!, runId, role: "assistant", content: run.finalMessage, reasoning: null, toolCalls: [], toolCallId: null, toolName: null, createdAt: now() });
    emit({ kind: "finished", run });
    return run;
  },
  agentStop: async (runId) => {
    stopped.add(runId);
    return true;
  },
  agentPortrait: async () => ({
    activeDays: 19,
    lastActive: addDays(today, -1),
    idleDays: 0,
    facts: [
      { key: "rhythm", text: "最近 28 天里有 19 天留下了记录", basis: "按有完成或计时的日子算" },
      { key: "checkin_hours", text: "习惯在 22–1 点集中打勾", basis: "41 次打勾里有 33 次在这个时段" },
      { key: "duration", text: "论文类任务常比预计多花三成时间", basis: "12 次有预计、有实际用时的记录" }
    ]
  }),
  agentCatchUp: async () => null,
  agentUndo: async (runId) => {
    const r = runs.find((x) => x.id === runId);
    if (r) {
      r.status = "undone";
      r.undoable = false;
    }
    return { runId, applied: true, skippedConflicts: 0 };
  },
  refreshBrief: async (date) => bundle(date).brief!,
  agentWeeklyPlan: async () => null,
  getDailyJournal: async () => null,
  listHabitGroups: async () => [],
  listHabitBundles: async () => [],
  listRewards: async () => [],
  getLaunchOnLogin: async () => false,
  getInsightsOverview: async () => ({
    coinBalance: coins,
    totalTasksCompleted: 214,
    totalMinutesInvested: 9120,
    currentStreakDays: 12,
    longestStreakDays: 21,
    sectionAchievements: [],
    heatmap: [],
    comfortZone: [],
    weeklySeason: { id: "ws", weekStart: today, targetCoreTasks: 12, completedCoreTasks: 5, bonusCoins: 50, claimedAt: null },
    aiReviews: []
  })
};

/** Anything not implemented above resolves to an empty-ish value. */
export const mockClient = new Proxy(impl, {
  get(target, prop: string) {
    if (prop in target) return (target as Record<string, unknown>)[prop];
    return async () => (prop.startsWith("list") ? [] : null);
  }
}) as DataClient;
