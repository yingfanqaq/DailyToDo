import { expect, it } from "vitest";
import { parseRuby } from "../../components/duo/lines";
import type { DayPlanBundle, TaskItem } from "../../types";
import { maySpeak, nextTask, type PetContext, petQuestion } from "./petBrain";

const task = (id: string, over: Partial<TaskItem> = {}) => ({ id, title: id, tier: "routine", status: "pending", estMinutes: 30, meta: {}, ...over }) as TaskItem;
const day = (...tasks: TaskItem[]) => ({ planDate: "2026-12-24", todayDate: "2026-12-24", tasks }) as unknown as DayPlanBundle;
const ctx = (over: Partial<PetContext> = {}): PetContext => ({
  bundle: day(task("词汇"), task("论文", { tier: "core" })),
  timer: null,
  hour: 15,
  canAsk: true,
  skipped: [],
  energyAsked: null,
  waiting: 0,
  ...over
});
const kinds = (c: PetContext) => petQuestion(c).choices.map((x) => x.kind);

it("suggests deadlines before core tasks before the rest, and moves on when asked", () => {
  const bundle = day(task("词汇"), task("论文", { tier: "core" }), task("投稿", { tier: "bonus", dueDate: "2026-12-24" }));
  expect(nextTask(bundle, [])?.id).toBe("投稿");
  expect(nextTask(bundle, ["投稿"])?.id).toBe("论文");
  expect(nextTask(bundle, ["投稿", "论文", "词汇"])?.id).toBe("投稿");
  expect(nextTask(day(task("词汇", { status: "done" })), [])).toBeNull();
});

it("asks about what is going on right now", () => {
  expect(petQuestion(ctx()).text).toContain("论文");
  expect(kinds(ctx())).toEqual(["start", "another", "done"]);
  expect(petQuestion(ctx({ waiting: 1, timer: { taskId: "a", title: "a", minutes: 3, running: true } })).id).toBe("waiting");
  expect(kinds(ctx({ timer: { taskId: "论文", title: "论文", minutes: 25, running: true } }))).toEqual(["close", "done", "pause"]);
  expect(kinds(ctx({ timer: { taskId: "论文", title: "论文", minutes: 25, running: false } }))).toEqual(["resume", "done", "stop"]);
  expect(petQuestion(ctx({ bundle: day() })).id).toBe("empty");
  expect(petQuestion(ctx({ bundle: day(task("词汇", { status: "done" })) })).id).toContain("all-done");
});

it("asks how the morning feels once, and in the evening what got done", () => {
  expect(petQuestion(ctx({ hour: 9 })).id).toContain("energy");
  expect(petQuestion(ctx({ hour: 9, energyAsked: "2026-12-24" })).id).toContain("next");
  expect(petQuestion(ctx({ hour: 9, energyAsked: "2026-12-23" })).id).toContain("energy");
  expect(petQuestion(ctx({ hour: 22 })).id).toContain("evening");
  expect(petQuestion(ctx({ hour: 25 })).id).toContain("evening");
  // Both need the agent.
  expect(petQuestion(ctx({ hour: 22, canAsk: false })).id).toContain("next");
  expect(petQuestion(ctx({ hour: 9, canAsk: false })).id).toContain("next");
});

it("gives every kanji a reading", () => {
  const all = [
    ctx(), ctx({ bundle: day() }), ctx({ waiting: 1 }), ctx({ hour: 9 }), ctx({ hour: 22 }), ctx({ bundle: day(task("a")) }),
    ctx({ bundle: day(task("a", { status: "done" })) }),
    ctx({ timer: { taskId: "a", title: "a", minutes: 1, running: true } }), ctx({ timer: { taskId: "a", title: "a", minutes: 1, running: false } })
  ];
  for (const c of all) expect(parseRuby(petQuestion(c).ja).filter((p) => !p.reading).map((p) => p.text).join("")).not.toMatch(/[\u4e00-\u9fff]/);
});

it("keeps quiet while the user focuses, is away, talks to them or asked for silence", () => {
  const now = 1e12;
  const min = 60_000;
  const s = { now, lastPlanAt: now - 60 * min, lastChatAt: now - 60 * min, snoozedUntil: 0, awayMs: 0, timing: false, open: false, chatter: "normal" as const };
  expect(maySpeak("plan", s)).toBe(true);
  expect(maySpeak("chat", s)).toBe(true);
  expect(maySpeak("plan", { ...s, lastPlanAt: now - 30 * min })).toBe(false);
  expect(maySpeak("chat", { ...s, lastPlanAt: now - 20 * min })).toBe(false);
  expect(maySpeak("plan", { ...s, timing: true })).toBe(false);
  // A session that ran on for too long is worth interrupting.
  expect(maySpeak("urgent", { ...s, timing: true })).toBe(true);
  for (const quiet of [{ open: true }, { awayMs: 5 * min }, { snoozedUntil: now + 1 }, { chatter: "quiet" as const }]) {
    for (const about of ["plan", "chat", "urgent"] as const) expect(maySpeak(about, { ...s, ...quiet })).toBe(false);
  }
});
