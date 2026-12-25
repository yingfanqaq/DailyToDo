import { describe, expect, it } from "vitest";
import type { DayPlanBundle, Portrait, RoutineForecast, RoutineHealth, TaskItem } from "../types";
import { type NudgeContext, nudges } from "./nudges";

const task = (over: Partial<TaskItem>) => ({ id: "a", title: "单词", tier: "routine", status: "pending", estMinutes: 20, actualMinutes: null, dueDate: null, ...over }) as TaskItem;
const ctx = (tasks: TaskItem[], over: Partial<NudgeContext> = {}): NudgeContext => ({
  bundle: { planDate: "2026-12-23", todayDate: "2026-12-23", tasks, dayPlan: {} } as unknown as DayPlanBundle,
  portrait: null, health: [], forecasts: [], timing: null, hour: 10, canAsk: true, ...over
});
const ids = (c: NudgeContext) => nudges(c).map((n) => n.id.split(":")[0]);

describe("nudges", () => {
  it("stays quiet on a normal morning and on other days", () => {
    expect(ids(ctx([task({})]))).toEqual([]);
    const other = ctx([task({})], { hour: 23 });
    other.bundle.planDate = "2026-12-24";
    expect(ids(other)).toEqual([]);
  });
  it("welcomes the user back with the smallest task, without bringing up a backlog", () => {
    const [first] = nudges(ctx([task({ estMinutes: 60, title: "论文" }), task({ id: "b" })], { portrait: { idleDays: 4 } as Portrait }));
    expect(first.id).toBe("welcome-back:2026-12-23");
    expect(first.text).toContain("不用补");
    expect(first.actions[0]).toMatchObject({ kind: "start", task: { id: "b" } });
  });
  it("offers to tick things off in the evening, also after midnight", () => {
    expect(ids(ctx([task({}), task({ id: "b", status: "done" })], { hour: 25 }))).toEqual(["evening-checkin", "wrap"]);
    expect(ids(ctx([task({})], { hour: 22, canAsk: false }))).toEqual([]);
  });
  it("puts a long focus session first", () => {
    expect(ids(ctx([task({})], { hour: 22, timing: { title: "论文", minutes: 95 } }))[0]).toBe("long-focus");
  });
  it("brings up a drifting routine once a week", () => {
    const health = [{ goalId: "g", title: "阅读", droppedStreak: 4, status: "stalled" }] as RoutineHealth[];
    expect(nudges(ctx([task({})], { health })).map((n) => n.id)).toEqual(["drifting:g:2026-12-21"]);
  });
  it("warns once a week about a course that will miss its date, and only then", () => {
    const late = { goalId: "g", title: "单词", left: 30, slots: 20, units: 8, known: true, finish: "2027-05-20", target: "2027-04-30", unfinished: 9, status: "late", options: ["每周多排 1 次，期限不变"] } as RoutineForecast;
    const [n] = nudges(ctx([task({})], { forecasts: [late] }));
    expect(n.id).toBe("forecast:g:2026-12-21");
    expect(n.text).toContain("到 4月30日还会差 9 节");
    expect(n.actions[0]).toMatchObject({ kind: "ask", text: expect.stringContaining("我同意了再改") });
    expect(ids(ctx([task({})], { forecasts: [{ ...late, status: "tight" }] }))).toEqual([]);
    expect(ids(ctx([task({})], { forecasts: [late], canAsk: false }))).toEqual([]);
  });
});
