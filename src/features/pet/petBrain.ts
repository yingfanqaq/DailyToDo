import type { Who } from "../../components/duo/lines";
import type { DayPlanBundle, TabKey, TaskItem } from "../../types";
import { formatMinutes } from "../../utils/format";
import type { NudgeAction } from "../../utils/nudges";

export type PetChoice =
  | NudgeAction
  | { kind: "done"; label: string; task: { id: string } }
  /** Suggests a different task. */
  | { kind: "another"; label: string }
  | { kind: "resume" | "stop" | "close"; label: string }
  /** Answers how the user feels; `low` asks for a lighter day. */
  | { kind: "energy"; label: string; low: boolean }
  | { kind: "open"; label: string; tab: TabKey };

/** Something a figure asks, with one-tap answers. */
export interface PetQuestion {
  /** What it is about, including the day or task. */
  id: string;
  who: Who;
  /** A few words of Japanese, with readings, then the question itself. */
  ja: string;
  text: string;
  choices: PetChoice[];
}

export interface PetContext {
  bundle: DayPlanBundle | null;
  timer: { taskId: string; title: string; minutes: number; running: boolean } | null;
  /** Local hour; hours after midnight that still belong to the day count on from 24. */
  hour: number;
  canAsk: boolean;
  /** Tasks the user passed over with "another one". */
  skipped: string[];
  /** The day for which they already said how they feel. */
  energyAsked: string | null;
  /** Plan changes waiting for a yes. */
  waiting: number;
}

const EVENING = 21;
const TIERS = ["core", "review", "routine", "bonus"];

const left = (t: TaskItem) => Math.max(5, t.estMinutes - (t.actualMinutes ?? 0));

/** What to suggest next: deadlines first, then by tier, in the order of the plan. */
export function nextTask(bundle: DayPlanBundle, skipped: string[]): TaskItem | null {
  const open = bundle.tasks.filter((t) => t.status === "pending");
  // Everything passed over: start again from the top.
  const fresh = open.filter((t) => !skipped.includes(t.id));
  const rank = (t: TaskItem) => (t.dueDate && t.dueDate <= bundle.todayDate ? -1 : TIERS.indexOf(t.tier));
  return [...(fresh.length ? fresh : open)].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** What a figure asks when it is clicked. */
export function petQuestion({ bundle, timer, hour, canAsk, skipped, energyAsked, waiting }: PetContext): PetQuestion {
  if (waiting > 0) {
    return { id: "waiting", who: "sheena", ja: "{確認|かくにん}、お{願|ねが}い。", text: "有一条改动等你点头，看看下面这张卡片？", choices: [] };
  }
  if (timer) {
    const spent = formatMinutes(Math.max(1, timer.minutes));
    const done: PetChoice = { kind: "done", label: "做完了", task: { id: timer.taskId } };
    return timer.running
      ? {
          id: `timing:${timer.taskId}`,
          who: "sheena",
          ja: "{調子|ちょうし}はどう？",
          text: `「${timer.title}」已经 ${spent} 了，还顺利吗？`,
          choices: [{ kind: "close", label: "继续加油" }, done, { kind: "pause", label: "歇一会儿" }]
        }
      : {
          id: `paused:${timer.taskId}`,
          who: "mimi",
          ja: "{続|つづ}き、する？",
          text: `「${timer.title}」停在 ${spent}，接着来吗？`,
          choices: [{ kind: "resume", label: "接着来" }, done, { kind: "stop", label: "先记到这里" }]
        };
  }
  if (!bundle || bundle.tasks.length === 0) {
    return {
      id: "empty",
      who: "mimi",
      ja: "なにする？",
      text: "今天还空着，想做点什么？",
      choices: [
        { kind: "fill", label: "加一条", text: "+ " },
        { kind: "open", label: "打开今天", tab: "today" }
      ]
    };
  }
  const day = bundle.todayDate;
  const done = bundle.tasks.filter((t) => t.status === "done").length;
  const next = nextTask(bundle, skipped);
  if (!next) {
    return {
      id: `all-done:${day}`,
      who: "mimi",
      ja: "{全部|ぜんぶ}できたね！",
      text: `今天的 ${done} 件都做完啦，去盖个章收工？`,
      choices: [
        { kind: "wrap", label: "去收工" },
        { kind: "fill", label: "再加一条", text: "+ " }
      ]
    };
  }
  if (hour >= EVENING && canAsk) {
    return {
      id: `evening:${day}`,
      who: "sheena",
      ja: "{今日|きょう}はどうだった？",
      text: done > 0 ? `已经勾了 ${done} 件。还做了什么？说一句，我来勾。` : "今天做了哪些？说一句，我来勾。",
      choices: [
        { kind: "fill", label: "说一句", text: "今天做完了：" },
        { kind: "open", label: "自己勾", tab: "today" }
      ]
    };
  }
  if (hour < 12 && done === 0 && canAsk && energyAsked !== day) {
    return {
      id: `energy:${day}`,
      who: "mimi",
      ja: "おはよう！{元気|げんき}？",
      text: "今天状态怎么样？",
      choices: [
        { kind: "energy", label: "精神满满", low: false },
        { kind: "energy", label: "一般般", low: false },
        { kind: "energy", label: "有点累", low: true }
      ]
    };
  }
  return {
    id: `next:${next.id}`,
    who: next.tier === "core" ? "sheena" : "mimi",
    ja: next.tier === "core" ? "{次|つぎ}、これにする？" : "これ、やってみる？",
    text: `接下来做「${next.title}」？大约 ${formatMinutes(left(next))}。`,
    choices: [
      { kind: "start", label: "开始计时", task: next },
      { kind: "another", label: "换一个" },
      { kind: "done", label: "已经做完了", task: next }
    ]
  };
}

export type Chatter = "lively" | "normal" | "quiet";

/** Minutes between two things they say on their own. */
const GAP: Record<Chatter, { plan: number; chat: number }> = {
  lively: { plan: 25, chat: 12 },
  normal: { plan: 50, chat: 35 },
  quiet: { plan: Infinity, chat: Infinity }
};

/** Whether now is a moment to speak up unasked. */
export function maySpeak(
  about: "plan" | "chat" | "urgent",
  s: { now: number; lastPlanAt: number; lastChatAt: number; snoozedUntil: number; awayMs: number; timing: boolean; open: boolean; chatter: Chatter }
): boolean {
  // Nobody there, already talking, or asked to be quiet.
  if (s.open || s.awayMs > 2 * 60_000 || s.now < s.snoozedUntil || s.chatter === "quiet") return false;
  const since = (at: number) => (s.now - at) / 60_000;
  if (about === "urgent") return since(s.lastPlanAt) >= 10;
  if (s.timing) return false;
  const gap = GAP[s.chatter];
  return about === "plan" ? since(s.lastPlanAt) >= gap.plan : since(Math.max(s.lastPlanAt, s.lastChatAt)) >= gap.chat;
}
