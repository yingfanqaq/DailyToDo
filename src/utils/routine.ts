import type { Cadence, Curriculum, Goal, RoutineSpec } from "../types";
import { formatMinutes } from "./format";

const WD = ["一", "二", "三", "四", "五", "六", "日"];

export function emptySpec(): RoutineSpec {
  return {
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
}

export function normalizeSpec(spec: Partial<RoutineSpec> | undefined | null): RoutineSpec {
  const base = emptySpec();
  if (!spec) return { ...base, cadence: { type: "flexible" } };
  return {
    ...base,
    ...spec,
    cadence: (spec.cadence as Cadence) ?? { type: "flexible" },
    review: { ...base.review, ...(spec.review ?? {}) },
    preferredWeekdays: spec.preferredWeekdays ?? [],
    variants: spec.variants ?? [],
    substitutes: spec.substitutes ?? [],
    prompts: spec.prompts ?? [],
    tags: spec.tags ?? []
  };
}

export function cadenceLabel(spec: RoutineSpec): string {
  const c = spec.cadence;
  switch (c.type) {
    case "daily":
      return "每天";
    case "weekdays":
      return `每周${c.days.map((d) => WD[d - 1]).join("、")}`;
    case "weeklyBudget":
      return `每周 ${formatMinutes(spec.weeklyBudgetMinutes ?? 0)}`;
    case "everyNDays":
      return `每 ${c.min}–${c.max} 天一次`;
    default:
      return "有空再做";
  }
}

export function durationLabel(goal: Goal): string {
  const s = goal.spec;
  if (s.cadence.type === "weeklyBudget") {
    const a = s.sessionMinMinutes;
    const b = s.sessionMaxMinutes;
    return a && b ? `每次 ${a}–${b} 分钟` : `每次约 ${goal.defaultEstMinutes} 分钟`;
  }
  if (s.minMinutes && s.maxMinutes) return `${s.minMinutes}–${s.maxMinutes} 分钟`;
  return formatMinutes(goal.defaultEstMinutes);
}

export function curriculumProgress(c: Curriculum | null): string | null {
  if (!c) return null;
  if (c.mode === "counter") {
    const t = (c.counterTemplate || "第{n}课")
      .replace("{n}", String(Math.max(1, c.counterNext)))
      .replace("{p}", String(Math.max(1, c.counterPartNext)));
    return `下一个：${t}`;
  }
  if (c.mode === "cycle") return `${c.items.length} 项轮换（按${c.cycleUnit === "day" ? "天" : "周"}）`;
  const done = c.items.filter((i) => c.doneKeys.includes(i.key)).length;
  return `进度 ${done}/${c.items.length}`;
}

export const EFFORT_LABELS = ["", "轻松（被动输入）", "普通", "费脑（主动输出）"];
