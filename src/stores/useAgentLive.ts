import { create } from "zustand";
import type { AgentEvent } from "../types";

/** One finished or running step of the agent (thinking, tool call, interim text). */
export interface LiveStep {
  id: string;
  kind: "thinking" | "tool" | "text";
  name?: string;
  text: string;
  seconds?: number;
  ok?: boolean;
  done?: boolean;
}

/**
 * The run being watched, plus what the user is typing meanwhile. Kept out of the app
 * store because it changes many times a second and only a few components show it.
 */
interface AgentLiveState {
  /** Purpose of the foreground run; null while idle. */
  purpose: string | null;
  runId: string | null;
  threadId: string | null;
  steps: LiveStep[];
  /** The reply and reasoning of the current model call, as far as they have arrived. */
  text: string;
  thinking: string;
  stepStartedAt: number;
  stopping: boolean;
  draft: string;
  /** Sent while the agent was busy; goes out when it is done. */
  queued: { text: string; inline: boolean } | null;
  /** A run nobody asked for just now (weekly plan, reflection). */
  background: { runId: string; purpose: string } | null;

  setDraft: (draft: string) => void;
  begin: (purpose: string, threadId: string | null) => void;
  end: () => void;
}

const IDLE = { purpose: null, runId: null, threadId: null, steps: [], text: "", thinking: "", stepStartedAt: 0, stopping: false };

export const useAgentLive = create<AgentLiveState>((set) => ({
  ...IDLE,
  draft: "",
  queued: null,
  background: null,
  setDraft: (draft) => set({ draft }),
  begin: (purpose, threadId) => set({ ...IDLE, purpose, threadId, stepStartedAt: Date.now() }),
  end: () => set(IDLE)
}));

/** Applies a progress event. Returns whether it belongs to the run being watched. */
export function applyAgentEvent(e: AgentEvent): boolean {
  const live = useAgentLive.getState();
  const runId = e.kind === "finished" ? e.run.id : e.runId;
  if (e.kind === "runStarted") {
    const sameThread = !live.threadId || !e.threadId || live.threadId === e.threadId;
    if (live.purpose === e.purpose && !live.runId && sameThread) {
      useAgentLive.setState({ runId, threadId: e.threadId ?? live.threadId });
      return true;
    }
    if (e.purpose === "planning" || e.purpose === "reflection") useAgentLive.setState({ background: { runId, purpose: e.purpose } });
    return false;
  }
  if ((e.kind === "finished" || e.kind === "failed") && live.background?.runId === runId) useAgentLive.setState({ background: null });
  if (runId !== live.runId) return false;

  const seconds = Math.round((Date.now() - live.stepStartedAt) / 1000);
  const push = (step: LiveStep) => [...live.steps, step].slice(-12);
  const id = `${runId}-${live.steps.length}-${Date.now()}`;
  switch (e.kind) {
    case "stepStarted":
      useAgentLive.setState({ text: "", thinking: "", stepStartedAt: Date.now() });
      break;
    case "delta":
      useAgentLive.setState({ text: live.text + e.text, thinking: live.thinking + e.reasoning });
      break;
    case "thinking":
      useAgentLive.setState({ thinking: "", steps: push({ id, kind: "thinking", text: e.text, seconds, done: true }) });
      break;
    case "assistantMessage":
      useAgentLive.setState({ text: "", steps: push({ id, kind: "text", text: e.content, done: true }) });
      break;
    case "toolCall":
      useAgentLive.setState({ steps: push({ id: e.callId, kind: "tool", name: e.name, text: e.arguments }) });
      break;
    case "toolResult": {
      const result: LiveStep = { id: e.callId, kind: "tool", name: e.name, text: e.summary, ok: e.ok, done: true };
      const known = live.steps.some((s) => s.id === e.callId);
      useAgentLive.setState({ steps: known ? live.steps.map((s) => (s.id === e.callId ? result : s)) : push(result) });
      break;
    }
  }
  return true;
}
