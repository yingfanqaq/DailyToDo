import { useEffect, useMemo, useRef, useState } from "react";
import { Brain, CalendarRange, Check, List, MessageSquarePlus, Moon, Pin, PinOff, Plus, RotateCcw, Send, Trash2, X } from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { Mascot } from "../../components/Mascot";
import { EmptyPaper } from "../../components/PaperUI";
import { useMascotMood } from "../../hooks/useMascotMood";
import { useAppStore } from "../../stores/useAppStore";
import type { AgentMessageRecord, AgentRunRecord, AgentState, Memory } from "../../types";
import { AssistantBubble, LiveSteps, RunChanges, TOOL_LABELS } from "./AgentBits";
import { ConfirmationCards } from "./ConfirmationCards";

const SUGGESTIONS = [
  "BBC 听完了，用了 45 分钟，学到 a far cry from",
  "这三天精读一篇 3DGS 论文顺便跑代码",
  "我这周听了 5 小时刘洪波，下周怎么安排？",
  "新标日我已经学到第 5 课了",
  "接下来两周每天加 20 个 GRE 单词",
  "今天有点累，帮我减减负"
];

export function AgentView() {
  const [tab, setTab] = useState<"chat" | "memory">("chat");
  const { settings } = useAppStore();
  return (
    <div className="mx-auto flex h-full max-w-5xl flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-ink">{settings.mascotName}</h1>
          <p className="text-sm text-ink-muted">随时聊计划、记进度或复盘，所有改动都可一键撤销。</p>
        </div>
        <div className="inline-flex rounded-full bg-subtle p-1 text-sm">
          {(["chat", "memory"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`rounded-full px-4 py-1.5 ${tab === k ? "bg-surface font-semibold text-ink shadow-pop" : "text-ink-muted"}`}
            >
              {k === "chat" ? "对话" : "人格与记忆"}
            </button>
          ))}
        </div>
      </header>
      {tab === "chat" ? <ChatPanel /> : <MemoryPanel />}
    </div>
  );
}

function ChatPanel() {
  const {
    threads,
    activeThreadId,
    messages,
    agentRunning,
    liveSteps,
    settings,
    aiConfig,
    loadThreads,
    selectThread,
    newThread,
    sendToAgent,
    undoRun,
    pushToast,
    setActiveTab,
    lastRun
  } = useAppStore();
  const mood = useMascotMood();
  const [text, setText] = useState("");
  const [runs, setRuns] = useState<AgentRunRecord[]>([]);
  const [busy, setBusy] = useState<"" | "week" | "reflect">("");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const activeThreadTitle = threads.find((t) => t.id === activeThreadId)?.title ?? "新对话";

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    if (!activeThreadId) {
      setRuns([]);
      return;
    }
    void dataClient.agentRuns(activeThreadId, 100).then(setRuns).catch(() => undefined);
  }, [activeThreadId, messages.length, lastRun?.status, lastRun?.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, liveSteps.length, agentRunning]);

  const runById = useMemo(() => new Map(runs.map((r) => [r.id, r])), [runs]);
  // the last assistant message of each run carries its change list
  const lastOfRun = useMemo(() => {
    const m = new Map<string, string>();
    for (const msg of messages) if (msg.runId && msg.role === "assistant") m.set(msg.runId, msg.id);
    return m;
  }, [messages]);

  const noKey = !aiConfig.apiKey.trim();
  const send = async (msg?: string) => {
    const t = (msg ?? text).trim();
    if (!t) return;
    if (noKey) {
      pushToast({ tone: "info", message: "先在设置里填上 API Key", actionLabel: "去设置", onAction: () => setActiveTab("settings") });
      return;
    }
    setText("");
    await sendToAgent(t);
  };

  const weekly = async () => {
    setBusy("week");
    try {
      const run = await dataClient.agentWeeklyPlan(true);
      if (run) {
        await selectThread(run.threadId);
        await loadThreads();
        await useAppStore.getState().refreshDay();
      }
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy("");
    }
  };

  const reflect = async () => {
    setBusy("reflect");
    try {
      const run = await dataClient.agentReflect();
      const n = run.actions.filter((a) => a.ok && (a.tool === "remember" || a.tool === "forget" || a.tool === "update_agent_state")).length;
      pushToast({ tone: "success", message: n > 0 ? `已更新 ${n} 条记忆 / 备忘` : run.finalMessage || "今天没有需要特别记住的" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[200px_1fr]">
      <aside className="hidden space-y-2 md:block">
        <button
          type="button"
          onClick={() => void newThread()}
          className="flex w-full items-center gap-2 rounded-row border border-dashed border-hairline px-3 py-2 text-sm text-ink-muted hover:border-sage hover:text-ink"
        >
          <MessageSquarePlus className="h-4 w-4" />
          新对话
        </button>
        <div className="space-y-0.5">
          {threads.map((t) => (
            <div key={t.id} className={`group flex items-center rounded-row ${t.id === activeThreadId ? "bg-sage-soft" : "hover:bg-subtle"}`}>
              <button type="button" onClick={() => void selectThread(t.id)} className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm text-ink">
                {t.title}
              </button>
              <button
                type="button"
                aria-label="删除对话"
                onClick={() => void dataClient.agentDeleteThread(t.id).then(loadThreads)}
                className="mr-1 hidden rounded-full p-1 text-ink-muted hover:text-dangerink group-hover:block"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
        <div className="space-y-1.5 border-t border-hairline pt-3">
          <button type="button" disabled={busy !== "" || noKey} onClick={() => void weekly()} className="flex w-full items-center gap-2 rounded-row px-3 py-2 text-left text-xs text-ink hover:bg-subtle disabled:opacity-50">
            <CalendarRange className="h-4 w-4 text-sage" />
            {busy === "week" ? "规划中…" : "让它规划这一周"}
          </button>
          <button type="button" disabled={busy !== "" || noKey} onClick={() => void reflect()} className="flex w-full items-center gap-2 rounded-row px-3 py-2 text-left text-xs text-ink hover:bg-subtle disabled:opacity-50">
            <Moon className="h-4 w-4 text-lavender" />
            {busy === "reflect" ? "沉淀中…" : "沉淀今天的规律"}
          </button>
        </div>
      </aside>

      <section className="paper-card flex min-h-[420px] flex-col overflow-hidden md:min-h-[520px]">
        <div className="flex items-center justify-between gap-2 border-b border-hairline px-3 py-2 md:hidden">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-subtle px-3 py-1 text-xs font-medium text-ink"
          >
            <List className="h-3.5 w-3.5 shrink-0 text-sage" />
            <span className="truncate max-w-[160px]">{activeThreadTitle}</span>
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={busy !== "" || noKey}
              onClick={() => void weekly()}
              title="让它规划这一周"
              className="rounded-full p-1.5 text-sage hover:bg-subtle disabled:opacity-40"
            >
              <CalendarRange className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void newThread()}
              className="inline-flex items-center gap-1 rounded-full border border-hairline px-2.5 py-1 text-xs text-ink-muted hover:text-ink"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              新对话
            </button>
          </div>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5 md:px-6">
          {messages.length === 0 && !agentRunning && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <Mascot mood={mood} size={96} />
              <p className="font-serif text-lg font-bold text-ink">想让{settings.mascotName}帮你做点什么？</p>
              <div className="flex max-w-xl flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" onClick={() => setText(s)} className="rounded-full bg-subtle px-3 py-1.5 text-xs text-ink-muted hover:bg-sage-soft hover:text-ink">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m) => (
            <MessageRow key={m.id} m={m} run={m.runId && lastOfRun.get(m.runId) === m.id ? runById.get(m.runId) : undefined} onUndo={(id) => void undoRun(id)} />
          ))}
          {agentRunning && (
            <div className="flex items-start gap-2">
              <Mascot mood="thinking" size={34} />
              <div className="rounded-panel rounded-tl-md bg-subtle/70 px-3.5 py-2.5">
                <LiveSteps steps={liveSteps} running />
              </div>
            </div>
          )}
          <ConfirmationCards threadId={activeThreadId} />
          <div ref={endRef} />
        </div>
        <form
          className="flex items-end gap-2 border-t border-hairline bg-surface px-3 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            rows={2}
            placeholder={noKey ? "先在设置里填 API Key" : `跟${settings.mascotName}说点什么（Enter 发送，Shift+Enter 换行）`}
            className="min-h-[44px] flex-1 resize-none rounded-row border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:border-sage focus:outline-none"
            disabled={agentRunning}
            aria-label="消息"
          />
          <button type="submit" disabled={agentRunning || !text.trim()} className="inline-flex h-10 items-center gap-1 rounded-full bg-sage px-4 text-sm font-semibold text-white disabled:opacity-40">
            <Send className="h-4 w-4" />
            发送
          </button>
        </form>
      </section>

      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/40 backdrop-blur-[1px] md:hidden"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="pb-safe flex max-h-[75vh] w-full flex-col gap-3 rounded-t-[24px] border-t border-hairline bg-surface p-4 shadow-float"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <p className="font-serif text-base font-bold text-ink">对话与快捷动作</p>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="rounded-full p-1.5 text-ink-muted hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileDrawerOpen(false);
                void newThread();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-row border border-dashed border-hairline px-3 py-2 text-sm text-ink-muted hover:border-sage hover:text-ink"
            >
              <MessageSquarePlus className="h-4 w-4 text-sage" />
              开始新对话
            </button>
            <div className="flex-1 space-y-1 overflow-y-auto">
              {threads.map((t) => (
                <div
                  key={t.id}
                  className={`flex items-center rounded-row ${t.id === activeThreadId ? "bg-sage-soft" : "bg-canvas/50"}`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      void selectThread(t.id);
                    }}
                    className="min-w-0 flex-1 truncate px-3 py-2.5 text-left text-sm text-ink"
                  >
                    {t.title}
                  </button>
                  <button
                    type="button"
                    aria-label="删除对话"
                    onClick={() => void dataClient.agentDeleteThread(t.id).then(loadThreads)}
                    className="mr-1.5 rounded-full p-1.5 text-ink-muted hover:text-dangerink"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-hairline pt-3">
              <button
                type="button"
                disabled={busy !== "" || noKey}
                onClick={() => {
                  setMobileDrawerOpen(false);
                  void weekly();
                }}
                className="flex items-center justify-center gap-1.5 rounded-row bg-subtle px-3 py-2 text-xs font-medium text-ink disabled:opacity-50"
              >
                <CalendarRange className="h-4 w-4 text-sage" />
                {busy === "week" ? "规划中…" : "规划这一周"}
              </button>
              <button
                type="button"
                disabled={busy !== "" || noKey}
                onClick={() => {
                  setMobileDrawerOpen(false);
                  void reflect();
                }}
                className="flex items-center justify-center gap-1.5 rounded-row bg-subtle px-3 py-2 text-xs font-medium text-ink disabled:opacity-50"
              >
                <Moon className="h-4 w-4 text-lavender" />
                {busy === "reflect" ? "沉淀中…" : "沉淀今日规律"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MessageRow({ m, run, onUndo }: { m: AgentMessageRecord; run?: AgentRunRecord; onUndo: (id: string) => void }) {
  if (m.role === "tool" || m.role === "system") return null;
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] whitespace-pre-wrap rounded-panel rounded-tr-md bg-sage-soft px-3.5 py-2 text-sm text-ink">{m.content}</div>
      </div>
    );
  }
  const calls = m.toolCalls ?? [];
  if (!m.content.trim() && calls.length > 0) {
    return (
      <div className="flex flex-wrap gap-1.5 pl-10">
        {calls.map((c) => (
          <span key={c.id} className="rounded-full bg-subtle px-2 py-0.5 text-[11px] text-ink-muted">
            🔧 {TOOL_LABELS[c.name] ?? c.name}
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2">
      <Mascot mood="happy" size={34} />
      <div className="max-w-[85%] rounded-panel rounded-tl-md bg-subtle/70 px-3.5 py-2.5">
        {m.reasoning && (
          <details className="mb-1 text-[11px] text-ink-muted">
            <summary className="cursor-pointer select-none">
              <Brain className="mr-1 inline h-3 w-3" />
              思考过程
            </summary>
            <p className="mt-1 whitespace-pre-wrap">{m.reasoning}</p>
          </details>
        )}
        <AssistantBubble text={m.content} />
        {run && <RunChanges run={run} onUndo={onUndo} />}
        {run && run.tokensIn > 0 && <TokenLine run={run} />}
      </div>
    </div>
  );
}

/** Cost hint for a run: how much of the input DeepSeek served from its prompt cache. */
function TokenLine({ run }: { run: AgentRunRecord }) {
  const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
  const cached = run.tokensCached ?? 0;
  const pct = run.tokensIn > 0 ? Math.round((cached / run.tokensIn) * 100) : 0;
  return (
    <p className="mt-1.5 text-[10px] text-ink-muted num" title="缓存命中的输入按约 1/10 计费">
      输入 {k(run.tokensIn)}
      {cached > 0 && ` · 缓存命中 ${pct}%`} · 输出 {k(run.tokensOut)}
    </p>
  );
}

const KIND_LABELS: Record<string, string> = {
  alias: "别名与代称",
  skill: "方法与技巧",
  preference: "偏好",
  pattern: "规律",
  constraint: "约束",
  goal: "目标",
  fact: "事实"
};

function MemoryPanel() {
  const { memories, refreshMemories, pushToast, settings } = useAppStore();
  const [kind, setKind] = useState("preference");
  const [content, setContent] = useState("");
  const [agentState, setAgentState] = useState<AgentState | null>(null);
  const [personaDraft, setPersonaDraft] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [savingState, setSavingState] = useState(false);

  useEffect(() => {
    void refreshMemories();
    void dataClient
      .getAgentState()
      .then((s) => {
        if (!s) return;
        setAgentState(s);
        setPersonaDraft(s.persona);
        setNotesDraft(s.workingNotes);
      })
      .catch(() => undefined);
  }, [refreshMemories]);

  const stateDirty =
    agentState !== null && (personaDraft !== agentState.persona || notesDraft !== agentState.workingNotes);

  const saveState = async (resetPersona = false) => {
    setSavingState(true);
    try {
      const saved = await dataClient.saveAgentState({
        persona: resetPersona ? "" : personaDraft,
        workingNotes: notesDraft,
        updatedAt: ""
      });
      setAgentState(saved);
      setPersonaDraft(saved.persona);
      setNotesDraft(saved.workingNotes);
      pushToast({ tone: "success", message: resetPersona ? "已恢复默认人格" : "已保存人格与工作备忘" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setSavingState(false);
    }
  };

  const save = async (m: Partial<Memory> & { kind: string; content: string }) => {
    try {
      await dataClient.upsertMemory({ id: m.id ?? null, kind: m.kind, content: m.content, importance: m.importance ?? null, pinned: m.pinned ?? null });
      await refreshMemories();
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const groups = useMemo(() => {
    const knownKeys = Object.keys(KIND_LABELS);
    const customKeys = Array.from(new Set(memories.map((m) => m.kind).filter((k) => !knownKeys.includes(k)))).sort();
    return [...knownKeys, ...customKeys]
      .map((k) => ({ k, label: KIND_LABELS[k] ?? k, items: memories.filter((m) => m.kind === k) }))
      .filter((g) => g.items.length > 0);
  }, [memories]);

  return (
    <div className="space-y-4 overflow-y-auto pb-8">
      <p className="text-sm text-ink-muted">
        {settings.mascotName}在对话与规划时会参考下面的人格设定、工作备忘和长期记忆，你和它都可以随时更新。
      </p>

      <section className="paper-card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-base font-bold text-ink">人格与工作备忘</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={savingState}
              onClick={() => void saveState(true)}
              className="inline-flex items-center gap-1 rounded-full border border-hairline px-2.5 py-1 text-xs text-ink-muted hover:text-ink disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" />
              恢复默认人格
            </button>
            <button
              type="button"
              disabled={savingState || !stateDirty}
              onClick={() => void saveState(false)}
              className="inline-flex items-center gap-1 rounded-full bg-sage px-3 py-1 text-xs font-semibold text-white disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              {savingState ? "保存中…" : "保存"}
            </button>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1 text-xs text-ink-muted">
            <span className="font-medium text-ink">人格与说话风格</span>
            <textarea
              rows={4}
              value={personaDraft}
              onChange={(e) => setPersonaDraft(e.target.value)}
              placeholder="描述你希望它怎么说话、怎么配合你"
              className="w-full rounded-row border border-hairline bg-canvas px-3 py-2 text-sm leading-relaxed text-ink focus:border-sage focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs text-ink-muted">
            <span className="font-medium text-ink">近期工作备忘</span>
            <textarea
              rows={4}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder="跨天的短期关注点（如这周特殊安排、待跟进事项），对话和复盘时它也会自动维护"
              className="w-full rounded-row border border-hairline bg-canvas px-3 py-2 text-sm leading-relaxed text-ink focus:border-sage focus:outline-none"
            />
          </label>
        </div>
      </section>

      <form
        className="paper-card flex flex-wrap items-center gap-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!content.trim()) return;
          void save({ kind, content: content.trim(), pinned: false }).then(() => setContent(""));
        }}
      >
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-row border border-hairline bg-canvas px-2 py-1.5 text-sm">
          {Object.entries(KIND_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <input
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="比如：晚上 10 点后不安排费脑的任务，或「鱼猫 = 偏头鱼猫 N1 单词课」"
          className="min-w-[200px] flex-1 rounded-row border border-hairline bg-canvas px-3 py-1.5 text-sm focus:border-sage focus:outline-none"
        />
        <button type="submit" className="inline-flex items-center gap-1 rounded-full bg-sage px-3 py-1.5 text-xs font-semibold text-white">
          <Plus className="h-3.5 w-3.5" />
          记住
        </button>
      </form>
      {groups.length === 0 ? (
        <EmptyPaper title="还没有长期记忆" subtitle="聊天时它会自动记下常用简称、习惯和方法，你也可以手动添加。" />
      ) : (
        groups.map(({ k, label, items }) => (
          <section key={k}>
            <h2 className="mb-2 px-1 font-serif text-base font-bold text-ink">{label}</h2>
            <ul className="space-y-1.5">
              {items.map((m) => (
                <li key={m.id} className="flex items-start gap-2 rounded-row border border-hairline bg-surface px-3 py-2">
                  <p className="flex-1 text-sm text-ink">{m.content}</p>
                  <span className="shrink-0 text-[11px] text-ink-muted">
                    {m.source === "chat" ? "聊天" : m.source === "reflection" ? "沉淀" : m.source === "preset" ? "预设" : "手动"}
                    {m.useCount > 0 ? `｜用过 ${m.useCount} 次` : ""}
                  </span>
                  <button
                    type="button"
                    title={m.pinned ? "取消置顶" : "置顶：每次都带上"}
                    onClick={() => void save({ ...m, pinned: !m.pinned })}
                    className={`rounded-full p-1 ${m.pinned ? "text-terracotta" : "text-ink-muted hover:text-ink"}`}
                  >
                    {m.pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    aria-label="删除记忆"
                    onClick={() => void dataClient.deleteMemory(m.id).then(refreshMemories)}
                    className="rounded-full p-1 text-ink-muted hover:text-dangerink"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
