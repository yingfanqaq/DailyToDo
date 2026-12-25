import type { DayPlanBundle, MascotMood, Portrait, RoutineForecast, RoutineHealth, TaskItem } from "../types";
import { forecastHeadline, forecastRequest } from "./forecast";
import { addDaysYmd, formatMinutes } from "./format";

export type NudgeAction =
  | { kind: "start"; label: string; task: TaskItem }
  | { kind: "ask"; label: string; text: string }
  /** Puts text in the input for the user to finish. */
  | { kind: "fill"; label: string; text: string }
  | { kind: "pause"; label: string }
  | { kind: "lighten"; label: string }
  | { kind: "wrap"; label: string };

export interface Nudge {
  /** Includes the day or week it is about, so dismissing it lasts exactly that long. */
  id: string;
  text: string;
  mood: MascotMood;
  actions: NudgeAction[];
}

export interface NudgeContext {
  bundle: DayPlanBundle;
  portrait: Portrait | null;
  health: RoutineHealth[];
  /** The most pressing first. */
  forecasts: RoutineForecast[];
  /** Minutes on the running timer; null when none is running. */
  timing: { title: string; minutes: number } | null;
  /** Local hour; hours after midnight that still belong to the day count on from 24. */
  hour: number;
  /** Whether the agent can be asked (an API key is set). */
  canAsk: boolean;
}

const EVENING = 21;

/** What the companion would bring up right now, most pressing first. */
export function nudges({ bundle, portrait, health, forecasts, timing, hour, canAsk }: NudgeContext): Nudge[] {
  const day = bundle.planDate;
  if (day !== bundle.todayDate) return [];
  const out: Nudge[] = [];
  const open = bundle.tasks.filter((t) => t.status === "pending");
  const done = bundle.tasks.filter((t) => t.status === "done");
  const left = (t: TaskItem) => Math.max(0, t.estMinutes - (t.actualMinutes ?? 0));
  const easiest = [...open].filter((t) => t.tier !== "bonus" && !t.dueDate).sort((a, b) => left(a) - left(b))[0];
  const startEasiest: NudgeAction[] = easiest ? [{ kind: "start", label: "开始计时", task: easiest }] : [];

  if (timing && timing.minutes >= 90) {
    out.push({
      id: `long-focus:${day}:${Math.floor(timing.minutes / 90)}`,
      text: `「${timing.title}」已经专注 ${formatMinutes(timing.minutes)} 了，起来走两步？`,
      mood: "worried",
      actions: [{ kind: "pause", label: "暂停一下" }]
    });
  }
  if (portrait && portrait.idleDays >= 2 && done.length === 0 && !timing && open.length > 0) {
    const first = easiest ? `今天先从「${easiest.title}」开始，${formatMinutes(left(easiest))} 就够。` : "今天挑一件喜欢的开始就好。";
    out.push({
      id: `welcome-back:${day}`,
      text: `隔了 ${portrait.idleDays} 天，回来就好，之前没做的不用补。${first}`,
      mood: "happy",
      actions: [...startEasiest, { kind: "lighten", label: "今天只排 3 小时" }]
    });
  }
  if (hour >= EVENING) {
    if (open.length > 0 && canAsk) {
      out.push({
        id: `evening-checkin:${day}`,
        text: done.length > 0 ? `已经勾了 ${done.length} 件。还有做完没勾的吗？说一句，我来勾。` : "今天做了哪些？说一句就行，我来勾。",
        mood: "happy",
        actions: [{ kind: "fill", label: "说一句", text: "今天做完了：" }]
      });
    }
    if (done.length > 0 && !bundle.dayPlan.feeling) {
      out.push({ id: `wrap:${day}`, text: `今天完成了 ${done.length} 件，盖个章收工吧。`, mood: "sleepy", actions: [{ kind: "wrap", label: "去收尾" }] });
    }
    return out;
  }
  const due = open.find((t) => t.dueDate && t.dueDate <= addDaysYmd(day, 1) && left(t) >= 30);
  if (due && !timing) {
    out.push({
      id: `due:${due.id}:${day}`,
      text: `「${due.title}」${due.dueDate === day ? "今天" : "明天"}截止，还差大约 ${formatMinutes(left(due))}。`,
      mood: "focused",
      actions: [{ kind: "start", label: "开始计时", task: due }]
    });
  }
  if (hour >= 14 && done.length === 0 && !timing && easiest) {
    out.push({
      id: `first-step:${day}`,
      text: `先做一件小的热热身？「${easiest.title}」，${formatMinutes(left(easiest))}。`,
      mood: "happy",
      actions: startEasiest
    });
  }
  const week = addDaysYmd(day, -((new Date(`${day}T00:00:00`).getDay() + 6) % 7));
  const late = forecasts.find((f) => f.status === "late");
  if (late && canAsk) {
    out.push({
      id: `forecast:${late.goalId}:${week}`,
      text: `${forecastHeadline(late)}。现在调还来得及。`,
      mood: "worried",
      actions: [{ kind: "ask", label: "一起调整", text: forecastRequest(late) }]
    });
  }
  const drifting = [...health].filter((h) => h.status !== "ok" && h.droppedStreak >= 3).sort((a, b) => b.droppedStreak - a.droppedStreak)[0];
  if (drifting && canAsk) {
    out.push({
      id: `drifting:${drifting.goalId}:${week}`,
      text: `「${drifting.title}」连着 ${drifting.droppedStreak} 次没做成，可能是排法不合适，不是你的问题。`,
      mood: "worried",
      actions: [
        {
          kind: "ask",
          label: "一起调整",
          text: `「${drifting.title}」最近连着 ${drifting.droppedStreak} 次都没做。帮我看看是降频、改短一点，还是先暂停？先说你的建议，我同意了再改。`
        }
      ]
    });
  }
  return out;
}
