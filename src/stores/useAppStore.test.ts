import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dataClient } from "../api/tauriTransport";
import { useAgentLive } from "./useAgentLive";
import { useAppStore } from "./useAppStore";

vi.mock("../api/tauriTransport", () => ({
  dataClient: {
    startFocus: vi.fn(),
    agentDecide: vi.fn(),
    agentSend: vi.fn(),
    agentUndo: vi.fn(),
    getSettings: vi.fn(),
    agentMessages: vi.fn().mockResolvedValue([]),
    listMemories: vi.fn().mockResolvedValue([]),
    agentConfirmations: vi.fn().mockResolvedValue([]),
    saveFocus: vi.fn(),
    completeTaskEx: vi.fn(),
    completeTaskGroup: vi.fn(),
    getDayPlan: vi.fn(),
    listGoals: vi.fn(),
    listSections: vi.fn(),
    agentListThreads: vi.fn().mockResolvedValue([]),
    reviewQueue: vi.fn().mockResolvedValue({ date: "2026-12-15", due: [], upcoming: [], totalActive: 0 }),
    listEbbinghausReview: vi.fn().mockResolvedValue([]),
    companionState: vi.fn(async () => wardrobe(1)),
    companionBuy: vi.fn(),
    companionPat: vi.fn(async () => wardrobe(2))
  }
}));

function wardrobe(bondLevel: number, wearing = "uniform"): import("../types").CompanionState {
  return { outfits: [], couples: [], couple: "kimishinu", wearing, bondPoints: 60, bondLevel, levelStart: 0, nextLevel: 60, coinBalance: 8 };
}

const task = { id: "abc", title: "常规", meta: {}, status: "pending" } as import("../types").TaskItem;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout });
  vi.setSystemTime(new Date("2026-12-14T15:50:00Z"));
  useAppStore.setState({ timer: null, toasts: [], celebrations: [] });
  vi.mocked(dataClient.completeTaskEx).mockResolvedValue({ task, awardedPoints: 0, coinBalance: 0 } as import("../types").CompleteTaskResult);
  vi.mocked(dataClient.getDayPlan).mockResolvedValue({ planDate: "2026-12-15", todayDate: "2026-12-15", tasks: [] } as unknown as import("../types").DayPlanBundle);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it("does not reset a running session and flushes it once before completion", async () => {
  // Day turns over at midnight here, so the session is split across two days.
  useAppStore.setState({ settings: { ...useAppStore.getState().settings, dayStartHour: 0 } });
  const store = useAppStore.getState();
  await store.startTimer(task);
  vi.advanceTimersByTime(10 * 60000);
  await store.startTimer(task);
  vi.advanceTimersByTime(15 * 60000);
  await store.completeTask(task, true);
  expect(dataClient.saveFocus).toHaveBeenCalledWith("abc", { "2026-12-14": 10, "2026-12-15": 15 });
  expect(vi.mocked(dataClient.saveFocus).mock.invocationCallOrder[0])
    .toBeLessThan(vi.mocked(dataClient.completeTaskEx).mock.invocationCallOrder[0]);
  expect(useAppStore.getState().timer).toBeNull();
  await store.stopTimer(true);
  expect(dataClient.saveFocus).toHaveBeenCalledTimes(1);
});

it("keeps a late-night session on the evening it started when the day starts at 4:00", async () => {
  useAppStore.setState({ settings: { ...useAppStore.getState().settings, dayStartHour: 4 } });
  const store = useAppStore.getState();
  await store.startTimer(task); // 23:50 in Shanghai
  vi.advanceTimersByTime(25 * 60000); // 00:15
  await store.completeTask(task, true);
  expect(dataClient.saveFocus).toHaveBeenCalledWith("abc", { "2026-12-14": 25 });
});

it("keeps unsaved time available after a failed write", async () => {
  const store = useAppStore.getState();
  await store.startTimer(task);
  vi.advanceTimersByTime(3 * 60000);
  vi.mocked(dataClient.saveFocus).mockRejectedValueOnce(new Error("offline"));
  await store.completeTask(task, true);
  expect(dataClient.completeTaskEx).not.toHaveBeenCalled();
  expect(useAppStore.getState().timer?.accumulatedMs).toBe(180000);
  await store.stopTimer(true);
  expect(useAppStore.getState().timer).toBeNull();
});

it("leaves a timed task alone when a replacement is selected", async () => {
  const store = useAppStore.getState();
  await store.startTimer(task);
  await store.decide({
    runId: "r", threadId: "t", question: "替换？", minutes: 20, askMinutes: true, stale: false,
    choices: [{ label: "替换并完成", detail: "A → B", taskId: task.id }]
  }, 0, 20);
  expect(dataClient.agentDecide).not.toHaveBeenCalled();
  expect(useAppStore.getState().timer?.taskId).toBe(task.id);
});

it("celebrates the Anki group once and only undoes this click's changes", async () => {
  const store = useAppStore.getState();
  const tasks = [task, { ...task, id: "jp" }];
  const saved = tasks.map((t) => ({ task: t, awardedPoints: 5, coinBalance: 10 } as import("../types").CompleteTaskResult));
  saved[0].sticker = { emoji: "🦊", name: "小狐狸" } as import("../types").Sticker;
  vi.mocked(dataClient.completeTaskGroup).mockResolvedValueOnce(saved).mockResolvedValueOnce([]);
  await store.startTimer(task);
  vi.advanceTimersByTime(5 * 60000);
  await store.completeAnki(tasks, true);
  const { toasts, celebrations, timer } = useAppStore.getState();
  expect(timer).toBeNull();
  expect(dataClient.saveFocus).toHaveBeenCalledOnce();
  expect(toasts).toHaveLength(1);
  expect(toasts[0].message).toContain("小狐狸");
  expect(celebrations).toMatchObject([{ kind: "coins", amount: 10 }]);
  await toasts[0].onUndo!();
  expect(dataClient.completeTaskGroup).toHaveBeenLastCalledWith(["abc", "jp"], false);

  vi.mocked(dataClient.completeTaskGroup).mockResolvedValueOnce([saved[1]]).mockResolvedValueOnce([]);
  await store.completeAnki([{ ...task, status: "done" }, tasks[1]], true);
  const partial = useAppStore.getState().toasts;
  await partial[partial.length - 1].onUndo!();
  expect(dataClient.completeTaskGroup).toHaveBeenLastCalledWith(["jp"], false);
});

it("allows dismissing a confirmation card even while agentRunning is true", async () => {
  const card = {
    runId: "stale-1",
    threadId: "t1",
    question: "替换？",
    minutes: null,
    askMinutes: true,
    stale: true,
    choices: []
  };
  useAppStore.setState({ agentRunning: true, deciding: false, confirmations: [card] });
  vi.mocked(dataClient.agentDecide).mockResolvedValueOnce({
    id: "stale-1",
    threadId: "t1",
    purpose: "chat",
    model: "flash",
    status: "cancelled",
    finalMessage: "已取消，没有修改计划。",
    actions: [],
    undoable: false,
    tokensIn: 0,
    tokensOut: 0,
    error: null,
    createdAt: "",
    updatedAt: ""
  });
  await useAppStore.getState().decide(card, null, null);
  expect(dataClient.agentDecide).toHaveBeenCalledWith("stale-1", null, null);
  expect(useAppStore.getState().confirmations).toHaveLength(0);
  useAppStore.setState({ agentRunning: false });
});

const reply = (id: string, over: Partial<import("../types").AgentRunRecord> = {}) => ({
  id, threadId: "t1", purpose: "chat", model: "flash", status: "done", finalMessage: `答复 ${id}`, actions: [], undoable: false,
  tokensIn: 0, tokensOut: 0, error: null, createdAt: "", updatedAt: "", ...over
}) as import("../types").AgentRunRecord;

it("refreshes preferences after a chat command and undo even when streaming events were missed", async () => {
  const hidden = { ...useAppStore.getState().settings, desktopPet: "off" as const };
  useAppStore.setState({ settings: hidden, agentRunning: false, deciding: false, confirmations: [] });
  vi.mocked(dataClient.getSettings).mockResolvedValueOnce({ ...hidden, desktopPet: "both" }).mockResolvedValueOnce(hidden);
  vi.mocked(dataClient.agentSend).mockResolvedValueOnce(reply("pref", {
    actions: [{ tool: "update_app_settings", ok: true, summary: "显示桌宠" }], undoable: true
  }));
  vi.mocked(dataClient.agentUndo).mockResolvedValueOnce({ runId: "pref", applied: true, skippedConflicts: 0 });
  await useAppStore.getState().sendToAgent("唤出桌宠");
  expect(useAppStore.getState().settings.desktopPet).toBe("both");
  await useAppStore.getState().undoRun("pref");
  expect(useAppStore.getState().settings.desktopPet).toBe("off");
});

it("applies a setting requested from another window without reloading the plan", async () => {
  const settings = { ...useAppStore.getState().settings, desktopPet: "mimi" as const };
  vi.mocked(dataClient.getSettings).mockResolvedValueOnce(settings);
  useAppStore.getState().handleAgentEvent({
    kind: "toolResult", runId: "other", callId: "1", name: "update_app_settings", ok: true, changed: true, summary: ""
  });
  await Promise.resolve();
  expect(useAppStore.getState().settings.desktopPet).toBe("mimi");
  expect(dataClient.getDayPlan).not.toHaveBeenCalled();
});

it("shows a tick at once and takes it back when saving fails", async () => {
  const day = { planDate: "2026-12-15", todayDate: "2026-12-15", tasks: [task] } as unknown as import("../types").DayPlanBundle;
  useAppStore.setState({ dayBundle: day });
  let fail!: (e: Error) => void;
  vi.mocked(dataClient.completeTaskEx).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
  const pending = useAppStore.getState().completeTask(task, true);
  expect(useAppStore.getState().dayBundle?.tasks[0].status).toBe("done");
  fail(new Error("offline"));
  await pending;
  expect(useAppStore.getState().dayBundle?.tasks[0].status).toBe("pending");
  expect(useAppStore.getState().toasts).toMatchObject([{ tone: "error", message: "offline" }]);
});

it("keeps what is said while the agent is busy and sends it afterwards", async () => {
  useAppStore.setState({ agentRunning: false, deciding: false, confirmations: [], activeThreadId: "t1", messages: [] });
  let finish!: (run: import("../types").AgentRunRecord) => void;
  vi.mocked(dataClient.agentSend)
    .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce(reply("r2"));
  const { sendToAgent } = useAppStore.getState();
  const first = sendToAgent("做完了听力");
  await sendToAgent("还有单词");
  await sendToAgent("明天轻一点");
  expect(dataClient.agentSend).toHaveBeenCalledOnce();
  finish(reply("r1"));
  await first;
  await vi.waitFor(() => expect(useAppStore.getState().agentRunning).toBe(false));
  expect(vi.mocked(dataClient.agentSend).mock.calls.map((c) => c[1])).toEqual(["做完了听力", "还有单词\n明天轻一点"]);
});

it("hands a queued message back to the input when the run was stopped", async () => {
  useAppStore.setState({ agentRunning: false, deciding: false, confirmations: [], activeThreadId: "t1", messages: [] });
  useAgentLive.setState({ draft: "" });
  let finish!: (run: import("../types").AgentRunRecord) => void;
  vi.mocked(dataClient.agentSend).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const first = useAppStore.getState().sendToAgent("排一下今天");
  await useAppStore.getState().sendToAgent("算了先别排");
  finish(reply("r1", { status: "cancelled" }));
  await first;
  expect(dataClient.agentSend).toHaveBeenCalledOnce();
  expect(useAgentLive.getState()).toMatchObject({ draft: "算了先别排", queued: null });
});

it("celebrates a new bond level, but not the level found at start, and never for the mochi", async () => {
  const levels = () => useAppStore.getState().celebrations.map((c) => c.kind === "bond" && c.level);
  useAppStore.setState({ companion: null });
  await useAppStore.getState().refreshCompanion();
  expect(levels()).toEqual([]);
  await useAppStore.getState().patCompanion();
  expect(levels()).toEqual([2]);

  useAppStore.setState({ companion: wardrobe(1), celebrations: [], settings: { ...useAppStore.getState().settings, companionStyle: "mochi" } });
  await useAppStore.getState().patCompanion();
  expect(levels()).toEqual([]);
  useAppStore.setState({ settings: { ...useAppStore.getState().settings, companionStyle: "roommates" } });
});

it("takes over the balance after buying an outfit, and says why when it can't be bought", async () => {
  useAppStore.setState({ companion: wardrobe(1), coinBalance: 128 });
  vi.mocked(dataClient.companionBuy).mockResolvedValueOnce(wardrobe(1, "pajama")).mockRejectedValueOnce(new Error("还差 152 金币"));
  expect(await useAppStore.getState().dressCompanion("pajama", true)).toBe(true);
  expect(useAppStore.getState()).toMatchObject({ coinBalance: 8, companion: { wearing: "pajama" } });
  expect(await useAppStore.getState().dressCompanion("winter", true)).toBe(false);
  expect(useAppStore.getState().companion?.wearing).toBe("pajama");
  expect(useAppStore.getState().toasts.map((t) => t.message).join()).toContain("还差 152 金币");
});
