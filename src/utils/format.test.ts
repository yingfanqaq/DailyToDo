import { describe, expect, it } from "vitest";
import type { Section, TaskItem } from "../types";
import { evaluateDayLoad, formatCoins, formatMinutes, groupTasksBySection, todayYmd } from "./format";
import { normalizeGlobalAccelerator } from "./shortcuts";

it("uses the configured day for rollover and thread selection", () => {
  const instant = new Date("2026-12-13T16:40:00Z");
  expect(todayYmd("Asia/Shanghai", instant)).toBe("2026-12-14");
  expect(todayYmd("America/Los_Angeles", instant)).toBe("2026-12-13");
});

it("keeps the small hours on the previous planner day", () => {
  const lateNight = new Date("2026-12-13T16:40:00Z"); // 00:40 in Shanghai on the 14th
  expect(todayYmd("Asia/Shanghai", lateNight, 4)).toBe("2026-12-13");
  expect(todayYmd("Asia/Shanghai", new Date("2026-12-13T20:05:00Z"), 4)).toBe("2026-12-14"); // 04:05
});

it("turns the planner day at 04:00 local time on both daylight-saving transitions", () => {
  const day = (iso: string) => todayYmd("America/Los_Angeles", new Date(iso), 4);
  expect(day("2026-03-08T10:59:00Z")).toBe("2026-03-07");
  expect(day("2026-03-08T11:00:00Z")).toBe("2026-03-08");
  expect(day("2026-11-01T11:59:00Z")).toBe("2026-10-31");
  expect(day("2026-11-01T12:00:00Z")).toBe("2026-11-01");
});

function makeTask(overrides: Partial<TaskItem>): TaskItem {
  return {
    id: "t1",
    planDate: "2026-12-12",
    goalId: null,
    sectionId: "sec-1",
    tier: "bonus",
    title: "测试任务",
    estMinutes: 30,
    points: 15,
    steps: [],
    status: "pending",
    completedAt: null,
    note: null,
    rescheduleReason: null,
    sortOrder: 0,
    createdAt: "",
    updatedAt: "",
    dueDate: null,
    actualMinutes: null,
    source: "manual",
    autoKey: null,
    reviewItemId: null,
    slot: "focus",
    userTouched: false,
    doneDate: null,
    meta: {},
    ...overrides
  };
}

describe("format & load calibration helpers", () => {
  it("flags heavy load when core tasks exceed 3", () => {
    const tasks = [1, 2, 3, 4].map((i) => makeTask({ id: `t${i}`, tier: "core", estMinutes: 30 }));
    const res = evaluateDayLoad(tasks, 3, 120);
    expect(res.status).toBe("heavy");
    expect(res.coreCount).toBe(4);
  });

  it("reports balanced load for 2 core + 1 bonus within 7d average", () => {
    const tasks = [
      makeTask({ id: "t1", tier: "core", estMinutes: 40 }),
      makeTask({ id: "t2", tier: "core", estMinutes: 45 }),
      makeTask({ id: "t3", tier: "bonus", estMinutes: 25 })
    ];
    const res = evaluateDayLoad(tasks, 3, 120);
    expect(res.status).toBe("balanced");
    expect(res.totalMinutes).toBe(110);
  });

  it("groups tasks cleanly by ordered sections", () => {
    const sections: Section[] = [
      {
        id: "en",
        name: "英语",
        color: "#4E7A5B",
        unit: "次",
        defaultEstMinutes: 30,
        defaultPoints: 20,
        isArchived: false,
        sortOrder: 0,
        createdAt: "",
        updatedAt: ""
      },
      {
        id: "jp",
        name: "日语",
        color: "#5B7B8C",
        unit: "课",
        defaultEstMinutes: 25,
        defaultPoints: 15,
        isArchived: false,
        sortOrder: 1,
        createdAt: "",
        updatedAt: ""
      }
    ];
    const tasks = [
      makeTask({ id: "1", sectionId: "jp", title: "多邻国" }),
      makeTask({ id: "2", sectionId: "en", title: "英语精听" })
    ];
    const grouped = groupTasksBySection(sections, tasks);
    expect(grouped.map((g) => g.section.name)).toEqual(["英语", "日语"]);
    expect(formatMinutes(95)).toBe("1h 35m");
    expect(formatCoins(-0)).toBe("0");
    expect(normalizeGlobalAccelerator("Ctrl+Option+n")).toBe("Control+Alt+N");
  });
});

import { cadenceLabel, curriculumProgress, emptySpec } from "./routine";

describe("routine helpers", () => {
  it("labels cadences in plain Chinese", () => {
    expect(cadenceLabel({ ...emptySpec(), cadence: { type: "weekdays", days: [1, 3, 5] } })).toBe("每周一、三、五");
    expect(cadenceLabel({ ...emptySpec(), cadence: { type: "everyNDays", min: 2, max: 3 } })).toBe("每 2–3 天一次");
    expect(cadenceLabel({ ...emptySpec(), cadence: { type: "weeklyBudget" }, weeklyBudgetMinutes: 90 })).toBe("每周 1h 30m");
  });
  it("shows counter curriculum progress", () => {
    expect(
      curriculumProgress({
        mode: "counter",
        items: [],
        doneKeys: [],
        cycleUnit: "week",
        anchorDate: null,
        counterTemplate: "第{n}课 · 视频{p}/4",
        counterNext: 3,
        counterParts: 4,
        counterPartNext: 2,
        counterMax: null
      })
    ).toBe("下一个：第3课 · 视频2/4");
  });
});
