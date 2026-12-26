import dayjs from "dayjs";
import type { FeelingType, Section, TaskItem } from "../types";

// Timer splitting and the live clock repeatedly format the same configured zone.
let clock: { zone: string; formatter: Intl.DateTimeFormat } | undefined;

export function localClock(timezone?: string, at = new Date()): string {
  try {
    const zone = timezone && timezone !== "system" ? timezone : undefined;
    const formatter = zone && clock?.zone === zone ? clock.formatter : new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
      hourCycle: "h23"
    });
    if (zone && clock?.zone !== zone) clock = { zone, formatter };
    const parts = formatter.formatToParts(at);
    const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
  } catch {
    return dayjs(at).format("YYYY-MM-DD HH:mm");
  }
}

/**
 * Calendar date in `timezone`. With `dayStartHour` (0–8) the day turns over at that hour
 * instead of midnight, matching the backend's planner day.
 */
export function todayYmd(timezone?: string, at = new Date(), dayStartHour = 0): string {
  const start = Math.min(8, Math.max(0, Math.floor(dayStartHour || 0)));
  const wall = localClock(timezone, at);
  const day = wall.slice(0, 10);
  return Number(wall.slice(11, 13)) < start ? addDaysYmd(day, -1) : day;
}

export function addDaysYmd(baseYmd: string, deltaDays: number): string {
  return dayjs(baseYmd).add(deltaDays, "day").format("YYYY-MM-DD");
}

export function formatFriendlyDate(ymd: string, today: string): string {
  const d = dayjs(ymd);
  const weekNames = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const wk = weekNames[d.day()] ?? "";
  if (ymd === today) return `今天 · ${d.format("M月D日")} ${wk}`;
  if (ymd === addDaysYmd(today, 1)) return `明天 · ${d.format("M月D日")} ${wk}`;
  if (ymd === addDaysYmd(today, -1)) return `昨天 · ${d.format("M月D日")} ${wk}`;
  return `${d.format("M月D日")} ${wk}`;
}

export function formatDateTimeShort(iso: string, timezone?: string): string {
  return localClock(timezone, new Date(iso)).slice(5);
}

export function daysUntil(deadlineYmd: string | null, today: string): number | null {
  if (!deadlineYmd) return null;
  return dayjs(deadlineYmd).startOf("day").diff(dayjs(today).startOf("day"), "day");
}

export function formatCoins(value: number): string {
  const r = Math.round(value * 100) / 100;
  if (Object.is(r, -0) || r === 0) return "0";
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/\.?0+$/, "");
}

export function formatCoinsDelta(value: number): string {
  if (value > 0) return `+${formatCoins(value)}`;
  return formatCoins(value);
}

export function formatMinutes(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export const FEELING_META: Record<
  FeelingType,
  { emoji: string; label: string; hint: string; toneClass: string }
> = {
  easy: {
    emoji: "🌿",
    label: "轻松有余",
    hint: "游刃有余，还有富余精力",
    toneClass: "text-sage bg-sage-soft border-sage/30"
  },
  steady: {
    emoji: "☀️",
    label: "节奏刚好",
    hint: "充实顺畅，是可持续的好节奏",
    toneClass: "text-amberink bg-amberink-soft border-amberink/30"
  },
  strained: {
    emoji: "😮‍💨",
    label: "勉强撑完",
    hint: "今天有点紧绷，明天可以适当减量",
    toneClass: "text-terracotta bg-terracotta-soft border-terracotta/30"
  },
  fatigued: {
    emoji: "🫠",
    label: "疲惫乏味",
    hint: "精力耗尽或提不起劲，建议明天换口味恢复",
    toneClass: "text-dangerink bg-dangerink-soft border-dangerink/30"
  }
};

export interface LoadAssessment {
  totalTasks: number;
  coreCount: number;
  totalMinutes: number;
  status: "light" | "balanced" | "heavy";
  message: string;
}

export function evaluateDayLoad(
  tasks: TaskItem[],
  avgCount7d: number,
  avgMinutes7d: number
): LoadAssessment {
  const active = tasks.filter((t) => t.status === "pending" || t.status === "done");
  const coreCount = active.filter((t) => t.tier === "core").length;
  const totalMinutes = active.reduce((sum, t) => sum + t.estMinutes, 0);

  if (active.length === 0) {
    return {
      totalTasks: 0,
      coreCount: 0,
      totalMinutes: 0,
      status: "light",
      message: "还没有安排任务，可以从左侧挑几项，或直接告诉 AI 今天的可用时间。"
    };
  }

  const countOver = active.length > Math.max(4, Math.ceil(avgCount7d + 1.2));
  const minOver = totalMinutes > Math.max(240, avgMinutes7d * 1.35);
  const coreOver = coreCount > 3;

  if (coreOver) {
    return {
      totalTasks: active.length,
      coreCount,
      totalMinutes,
      status: "heavy",
      message: `今日主线已有 ${coreCount} 件（建议留 2~3 件核心），其余挪进余力加分会更稳。`
    };
  }
  if (countOver || minOver) {
    return {
      totalTasks: active.length,
      coreCount,
      totalMinutes,
      status: "heavy",
      message: `当前排了 ${active.length} 件（约 ${formatMinutes(totalMinutes)}），高于近 7 天实际均值（${avgCount7d} 件 / ${formatMinutes(Math.round(avgMinutes7d))}），注意别太满。`
    };
  }
  if (totalMinutes <= 90 && active.length <= 2) {
    return {
      totalTasks: active.length,
      coreCount,
      totalMinutes,
      status: "light",
      message: `轻装节奏（约 ${formatMinutes(totalMinutes)}），很适合忙碌日或恢复期。`
    };
  }
  return {
    totalTasks: active.length,
    coreCount,
    totalMinutes,
    status: "balanced",
    message: `节奏适中：${coreCount} 件主线，共约 ${formatMinutes(totalMinutes)}（近 7 天均值 ${formatMinutes(Math.round(avgMinutes7d))}）。`
  };
}

export function groupTasksBySection(
  sections: Section[],
  tasks: TaskItem[]
): Array<{ section: Section; tasks: TaskItem[] }> {
  const active = tasks.filter((t) => t.status === "pending" || t.status === "done");
  const byId = new Map<string, TaskItem[]>();
  for (const t of active) {
    const arr = byId.get(t.sectionId) ?? [];
    arr.push(t);
    byId.set(t.sectionId, arr);
  }
  const groups: Array<{ section: Section; tasks: TaskItem[] }> = [];
  const visited = new Set<string>();
  for (const sec of sections) {
    const items = byId.get(sec.id);
    if (items && items.length > 0) {
      visited.add(sec.id);
      groups.push({ section: sec, tasks: items });
    }
  }
  const orphans: TaskItem[] = [];
  for (const [sid, items] of byId.entries()) {
    if (!visited.has(sid)) orphans.push(...items);
  }
  if (orphans.length > 0) {
    groups.push({
      section: {
        id: "__orphan__",
        name: "未分类",
        color: "#7A6F64",
        unit: "次",
        defaultEstMinutes: 30,
        defaultPoints: 15,
        isArchived: false,
        sortOrder: 999,
        createdAt: "",
        updatedAt: ""
      },
      tasks: orphans
    });
  }
  return groups;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : null;
  if (!el) return false;
  if (el.closest('[contenteditable="true"]')) return true;
  return Boolean(el.closest("input, textarea, select"));
}
