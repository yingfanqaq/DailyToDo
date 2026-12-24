import { beforeEach, expect, it } from "vitest";
import type { AgentRunRecord } from "../types";
import { applyAgentEvent, useAgentLive } from "./useAgentLive";

beforeEach(() => {
  useAgentLive.setState({ background: null, queued: null, draft: "" });
  useAgentLive.getState().end();
});

it("follows the run it is watching and starts the text over when a call is retried", () => {
  useAgentLive.getState().begin("chat", "t1");
  expect(applyAgentEvent({ kind: "runStarted", runId: "r", threadId: "t1", purpose: "chat", model: "m" })).toBe(true);
  applyAgentEvent({ kind: "stepStarted", runId: "r" });
  applyAgentEvent({ kind: "delta", runId: "r", text: "断掉的", reasoning: "" });
  applyAgentEvent({ kind: "stepStarted", runId: "r" });
  applyAgentEvent({ kind: "delta", runId: "r", text: "你", reasoning: "" });
  applyAgentEvent({ kind: "delta", runId: "r", text: "好", reasoning: "" });
  expect(useAgentLive.getState().text).toBe("你好");
});

it("turns a tool call into its result in place", () => {
  useAgentLive.getState().begin("chat", "t1");
  applyAgentEvent({ kind: "runStarted", runId: "r", threadId: "t1", purpose: "chat", model: "m" });
  applyAgentEvent({ kind: "toolCall", runId: "r", callId: "c", name: "get_day", arguments: "{}" });
  applyAgentEvent({ kind: "toolResult", runId: "r", callId: "c", name: "get_day", ok: true, summary: "看了今天", changed: false });
  expect(useAgentLive.getState().steps).toMatchObject([{ id: "c", text: "看了今天", ok: true, done: true }]);
});

it("ignores other runs but remembers one working in the background", () => {
  useAgentLive.getState().begin("chat", "t1");
  expect(applyAgentEvent({ kind: "runStarted", runId: "phone", threadId: "t2", purpose: "chat", model: "m" })).toBe(false);
  expect(applyAgentEvent({ kind: "delta", runId: "phone", text: "别处的回复", reasoning: "" })).toBe(false);
  expect(useAgentLive.getState().text).toBe("");
  applyAgentEvent({ kind: "runStarted", runId: "w", threadId: null, purpose: "reflection", model: "m" });
  expect(useAgentLive.getState().background).toEqual({ runId: "w", purpose: "reflection" });
  applyAgentEvent({ kind: "finished", run: { id: "w" } as AgentRunRecord });
  expect(useAgentLive.getState().background).toBeNull();
});
