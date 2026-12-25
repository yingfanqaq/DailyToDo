import { type FormEvent, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, Brain, CalendarRange, Check, Eye, List, MessageSquarePlus, Moon, Pencil, Pin, PinOff, Plus, RotateCcw, Send, Trash2, X } from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { themOf } from "../../components/duo/cast";
import { DuoStage } from "../../components/duo/DuoStage";
import type { Line } from "../../components/duo/lines";
import { SpokenLine } from "../../components/duo/SpokenLine";
import { useCouple } from "../../components/duo/useOutfit";
import { Mascot } from "../../components/Mascot";
import { EmptyPaper } from "../../components/PaperUI";
import { useMascotMood } from "../../hooks/useMascotMood";
import { useStickToBottom } from "../../hooks/useStickToBottom";
import { useAgentLive } from "../../stores/useAgentLive";
import { useAppStore } from "../../stores/useAppStore";
import type { AgentMessageRecord, AgentRunRecord, AgentState, Memory } from "../../types";
import { formatFriendlyDate, todayYmd } from "../../utils/format";
import { AssistantBubble, LiveRun, QueuedNote, RunChanges, TOOL_LABELS } from "./AgentBits";
import { focusAsk, isSendKey, RetryButton, StopButton, useAsk } from "./AskBar";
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
  const tab = useAppStore((s) => s.agentTab);
  const setTab = useAppStore((s) => s.setAgentTab);
  const settings = useAppStore((s) => s.settings);
  const couple = useCouple();
  return (
    <div className="mx-auto flex h-full min-h-0 max-w-5xl flex-col gap-3 md:gap-4">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 md:items-end md:gap-3">
        <div>
          <h1 className="font-serif text-xl font-bold text-ink md:text-2xl">{settings.mascotName}</h1>
          <p className="hidden text-sm text-ink-muted sm:block">随时聊计划、记进度或复盘，所有改动都可一键撤销。</p>
        </div>
        <div className="inline-flex rounded-full bg-subtle p-1 text-sm">
          {(["chat", "memory"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`relative rounded-full px-4 py-1.5 transition-colors ${tab === k ? "font-semibold text-ink" : "text-ink-muted hover:text-ink"}`}
            >
              {tab === k && <motion.span layoutId="agent-tab" className="absolute inset-0 rounded-full bg-surface shadow-pop" transition={{ type: "spring", stiffness: 480, damping: 36 }} />}
              <span className="relative">{k === "chat" ? "对话" : settings.companionStyle === "mochi" ? "它眼中的你" : `${themOf(couple)}眼中的你`}</span>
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
    todayDate,
    threads,
    activeThreadId,
    messages,
    messagesLoading,
    agentRunning,
    settings,
    aiConfig,
    loadThreads,
    selectThread,
    newThread,
    planWeek,
    undoRun,
    pushToast,
    lastRun
  } = useAppStore();
  const mood = useMascotMood();
  const [line, setLine] = useState<Line | null>(null);
  const [runs, setRuns] = useState<AgentRunRecord[]>([]);
  const [reflecting, setReflecting] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const setDraft = useAgentLive((s) => s.setDraft);
  const liveRunId = useAgentLive((s) => s.runId);
  const liveThread = useAgentLive((s) => s.threadId);
  const planning = useAgentLive((s) => s.purpose === "planning" || s.background?.purpose === "planning");
  const ask = useAsk(false);
  const live = agentRunning && liveThread === activeThreadId;
  const { scroller, content, onScroll, atEnd, toEnd } = useStickToBottom(activeThreadId);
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
  }, [activeThreadId, messages.length, agentRunning, lastRun?.status, lastRun?.id]);

  const runById = useMemo(() => new Map(runs.map((r) => [r.id, r])), [runs]);
  // the last assistant message of each run carries its change list
  const lastOfRun = useMemo(() => {
    const m = new Map<string, string>();
    for (const msg of messages) if (msg.runId && msg.role === "assistant") m.set(msg.runId, msg.id);
    return m;
  }, [messages]);

  const noKey = !aiConfig.apiKey.trim();
  const items = useMemo(
    () => chatItems(messages, live ? liveRunId : null, (iso) => todayYmd(settings.timezone, new Date(iso), settings.dayStartHour)),
    [messages, live, liveRunId, settings.timezone, settings.dayStartHour]
  );
  const send = useCallback(
    (text: string) => {
      const sent = ask(text);
      if (sent) toEnd("smooth");
      return sent;
    },
    [ask, toEnd]
  );

  const reflect = async () => {
    setReflecting(true);
    try {
      const run = await dataClient.agentReflect();
      const n = run.actions.filter((a) => a.ok && (a.tool === "remember" || a.tool === "forget" || a.tool === "update_agent_state")).length;
      pushToast({ tone: "success", message: n > 0 ? `已更新 ${n} 条记忆 / 备忘` : run.finalMessage || "今天没有需要特别记住的" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setReflecting(false);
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
          <button type="button" disabled={agentRunning || planning || noKey} onClick={() => void planWeek()} className="flex w-full items-center gap-2 rounded-row px-3 py-2 text-left text-xs text-ink hover:bg-subtle disabled:opacity-50">
            <CalendarRange className="h-4 w-4 text-sage" />
            {planning ? "规划中…" : "帮我规划这一周"}
          </button>
          <button type="button" disabled={reflecting || noKey} onClick={() => void reflect()} className="flex w-full items-center gap-2 rounded-row px-3 py-2 text-left text-xs text-ink hover:bg-subtle disabled:opacity-50">
            <Moon className="h-4 w-4 text-lavender" />
            {reflecting ? "沉淀中…" : "沉淀今天的规律"}
          </button>
        </div>
      </aside>

      <section className="paper-card flex min-h-0 flex-1 flex-col overflow-hidden md:min-h-[520px]">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline px-3 py-2 md:hidden">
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
              disabled={agentRunning || planning || noKey}
              onClick={() => void planWeek()}
              title="帮我规划这一周"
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
        <div className="relative min-h-0 flex-1">
          <div ref={scroller} onScroll={onScroll} className="absolute inset-0 overflow-y-auto">
            <div ref={content} className="space-y-4 px-4 py-5 md:px-6">
              {messages.length === 0 && !live && !messagesLoading && (
                <div className="flex flex-col items-center gap-3 py-8 text-center">
                  {settings.companionStyle === "mochi" ? <Mascot mood={mood} size={96} /> : <DuoStage onSay={setLine} className="w-60" />}
                  <div className="flex min-h-[5.5rem] items-center">
                    {line ? <SpokenLine line={line} /> : <p className="font-serif text-lg font-bold text-ink">想让{settings.mascotName}帮你做点什么？</p>}
                  </div>
                  <div className="flex max-w-xl flex-wrap justify-center gap-2">
                    {SUGGESTIONS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setDraft(s);
                          focusAsk();
                        }}
                        className="rounded-full bg-subtle px-3 py-1.5 text-xs text-ink-muted transition hover:bg-sage-soft hover:text-ink active:scale-95"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {items.map((it) =>
                it.kind === "day" ? (
                  <p key={it.id} className="flex items-center gap-3 text-[11px] text-ink-muted before:h-px before:flex-1 before:bg-hairline after:h-px after:flex-1 after:bg-hairline">
                    {formatFriendlyDate(it.day, todayDate)}
                  </p>
                ) : it.kind === "tools" ? (
                  <ToolChips key={it.id} names={it.names} />
                ) : (
                  <MessageRow
                    key={it.m.id}
                    m={it.m}
                    run={it.m.runId && (it.m.role === "user" || lastOfRun.get(it.m.runId) === it.m.id) ? runById.get(it.m.runId) : undefined}
                    onUndo={undoRun}
                    onRetry={send}
                  />
                )
              )}
              {live && (
                <div className="flex items-start gap-2">
                  <Mascot mood="thinking" size={34} />
                  <div className="min-w-0 max-w-[85%] rounded-panel rounded-tl-md bg-subtle/70 px-3.5 py-2.5">
                    <LiveRun />
                  </div>
                </div>
              )}
              <ConfirmationCards threadId={activeThreadId} />
              <QueuedNote />
            </div>
          </div>
          <AnimatePresence>
            {!atEnd && (
              <motion.button
                type="button"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                onClick={() => toEnd("smooth")}
                className="absolute bottom-3 left-1/2 -ml-11 inline-flex w-[5.5rem] items-center justify-center gap-1 rounded-full border border-hairline bg-surface py-1.5 text-xs text-ink shadow-float"
              >
                <ArrowDown className="h-3.5 w-3.5" />
                到最新
              </motion.button>
            )}
          </AnimatePresence>
        </div>
        <Composer noKey={noKey} onSend={send} />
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
                disabled={agentRunning || planning || noKey}
                onClick={() => {
                  setMobileDrawerOpen(false);
                  void planWeek();
                }}
                className="flex items-center justify-center gap-1.5 rounded-row bg-subtle px-3 py-2 text-xs font-medium text-ink disabled:opacity-50"
              >
                <CalendarRange className="h-4 w-4 text-sage" />
                {planning ? "规划中…" : "规划这一周"}
              </button>
              <button
                type="button"
                disabled={reflecting || noKey}
                onClick={() => {
                  setMobileDrawerOpen(false);
                  void reflect();
                }}
                className="flex items-center justify-center gap-1.5 rounded-row bg-subtle px-3 py-2 text-xs font-medium text-ink disabled:opacity-50"
              >
                <Moon className="h-4 w-4 text-lavender" />
                {reflecting ? "沉淀中…" : "沉淀今日规律"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

type ChatItem =
  | { kind: "day"; id: string; day: string }
  | { kind: "tools"; id: string; names: string[] }
  | { kind: "message"; m: AgentMessageRecord };

/** Messages as shown: day dividers, silent tool calls folded together, the live run's own steps left out. */
function chatItems(messages: AgentMessageRecord[], liveRunId: string | null, dayOf: (iso: string) => string): ChatItem[] {
  const items: ChatItem[] = [];
  let day = "";
  for (const m of messages) {
    if (m.role === "tool" || m.role === "system") continue;
    if (liveRunId && m.runId === liveRunId && m.role === "assistant") continue;
    const d = dayOf(m.createdAt);
    if (d !== day) items.push({ kind: "day", id: `day-${d}`, day: d });
    day = d;
    const calls = m.toolCalls ?? [];
    const last = items[items.length - 1];
    if (m.role === "user" || m.content.trim() || calls.length === 0) items.push({ kind: "message", m });
    else if (last?.kind === "tools") last.names.push(...calls.map((c) => c.name));
    else items.push({ kind: "tools", id: m.id, names: calls.map((c) => c.name) });
  }
  return items;
}

function ToolChips({ names }: { names: string[] }) {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return (
    <div className="flex flex-wrap gap-1.5 pl-10">
      {[...counts].map(([name, n]) => (
        <span key={name} className="rounded-full bg-subtle px-2 py-0.5 text-[11px] text-ink-muted">
          {TOOL_LABELS[name] ?? name}
          {n > 1 && <span className="num"> ×{n}</span>}
        </span>
      ))}
    </div>
  );
}

/** The input keeps its own state, so typing never re-renders the conversation. */
function Composer({ noKey, onSend }: { noKey: boolean; onSend: (text: string) => boolean }) {
  const draft = useAgentLive((s) => s.draft);
  const setDraft = useAgentLive((s) => s.setDraft);
  const running = useAppStore((s) => s.agentRunning);
  const stopAgent = useAppStore((s) => s.stopAgent);
  const mascotName = useAppStore((s) => s.settings.mascotName);
  const box = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 180)}px`;
  }, [draft]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (onSend(draft)) setDraft("");
  };
  return (
    <form className="flex items-end gap-2 border-t border-hairline bg-surface px-3 py-3" onSubmit={submit}>
      <textarea
        ref={box}
        data-ask
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (isSendKey(e)) {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape" && running) void stopAgent();
        }}
        rows={1}
        placeholder={noKey ? "先在设置里填 API Key" : running ? `${mascotName}在忙，先写下来，忙完接着办（Esc 停下）` : `跟${mascotName}说点什么（Enter 发送，Shift+Enter 换行）`}
        className="min-h-[42px] flex-1 resize-none rounded-panel border border-hairline bg-canvas px-4 py-2.5 text-sm leading-relaxed text-ink focus:border-sage focus:outline-none"
        aria-label="消息"
      />
      {running && !draft.trim() ? (
        <div className="flex h-[42px] items-center">
          <StopButton />
        </div>
      ) : (
        <button type="submit" disabled={!draft.trim()} className="inline-flex h-[42px] items-center gap-1 rounded-full bg-sage px-4 text-sm font-semibold text-white transition hover:brightness-105 active:scale-95 disabled:opacity-40">
          <Send className="h-4 w-4" />
          {running ? "排队" : "发送"}
        </button>
      )}
    </form>
  );
}

const MessageRow = memo(function MessageRow({
  m,
  run,
  onUndo,
  onRetry
}: {
  m: AgentMessageRecord;
  run?: AgentRunRecord;
  onUndo: (id: string) => Promise<void>;
  onRetry: (text: string) => boolean;
}) {
  if (m.role === "user") {
    return (
      <div className="space-y-2">
        <motion.div initial={m.id.startsWith("local-") ? { opacity: 0, y: 10 } : false} animate={{ opacity: 1, y: 0 }} className="flex justify-end">
          <div className="max-w-[80%] whitespace-pre-wrap rounded-panel rounded-tr-md bg-sage-soft px-3.5 py-2 text-sm text-ink">{m.content}</div>
        </motion.div>
        {run?.status === "error" && (
          <div className="ml-10 max-w-[85%] rounded-panel border border-dangerink/30 px-3.5 py-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-2 text-dangerink">
              {run.error || "这次没有成功"}
              <RetryButton onClick={() => onRetry(m.content)} />
            </div>
            <RunChanges run={run} onUndo={(id) => void onUndo(id)} />
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2">
      <Mascot mood="happy" size={34} />
      <div className="min-w-0 max-w-[85%] rounded-panel rounded-tl-md bg-subtle/70 px-3.5 py-2.5">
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
        {run && run.status !== "error" && <RunChanges run={run} onUndo={(id) => void onUndo(id)} />}
        {run && run.tokensIn > 0 && <TokenLine run={run} />}
      </div>
    </div>
  );
});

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
  const { memories, refreshMemories, pushToast, settings, portrait } = useAppStore();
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
        这些就是{settings.mascotName}对你的全部了解，每次对话和规划都会参考。哪里不对，直接改掉就行。
      </p>

      <section className="paper-card p-4">
        <h2 className="flex items-center gap-2 font-serif text-base font-bold text-ink">
          <Eye className="h-4 w-4 text-sage" />
          从记录里看到的
        </h2>
        {portrait && portrait.facts.length > 0 ? (
          <ul className="mt-2 grid gap-x-6 gap-y-2.5 md:grid-cols-2">
            {portrait.facts.map((f, i) => (
              <motion.li key={`${f.key}-${i}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                <p className="text-sm text-ink">{f.text}</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">{f.basis}</p>
              </motion.li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink-muted">记录还不够多，再用几天就能看出你的节奏了。</p>
        )}
      </section>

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
              placeholder="描述你希望助手怎么说话、怎么配合你"
              className="w-full rounded-row border border-hairline bg-canvas px-3 py-2 text-sm leading-relaxed text-ink focus:border-sage focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs text-ink-muted">
            <span className="font-medium text-ink">近期工作备忘</span>
            <textarea
              rows={4}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder="跨天的短期关注点（如这周特殊安排、待跟进事项），对话和复盘时也会自动维护"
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
        <EmptyPaper title="还没有长期记忆" subtitle="聊天时会自动记下常用简称、习惯和方法，你也可以手动添加。" />
      ) : (
        groups.map(({ k, label, items }) => (
          <section key={k}>
            <h2 className="mb-2 px-1 font-serif text-base font-bold text-ink">{label}</h2>
            <ul className="space-y-1.5">
              {items.map((m) => (
                <MemoryRow key={m.id} m={m} onSave={save} onDelete={() => void dataClient.deleteMemory(m.id).then(refreshMemories)} />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

function MemoryRow({ m, onSave, onDelete }: { m: Memory; onSave: (m: Memory) => Promise<void>; onDelete: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const finish = async () => {
    const content = cancelled.current ? null : draft?.trim();
    cancelled.current = false;
    if (content && content !== m.content) await onSave({ ...m, content });
    setDraft(null);
  };
  return (
    <li className="group flex items-start gap-2 rounded-row border border-hairline bg-surface px-3 py-2">
      {draft === null ? (
        <button type="button" onClick={() => setDraft(m.content)} title="点一下就能改" className="flex-1 text-left text-sm text-ink">
          {m.content}
          <Pencil className="ml-1.5 inline h-3 w-3 text-ink-muted opacity-50 transition-opacity md:opacity-0 md:group-hover:opacity-100" />
        </button>
      ) : (
        <textarea
          autoFocus
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void finish()}
          onKeyDown={(e) => {
            cancelled.current = e.key === "Escape";
            if (cancelled.current || isSendKey(e)) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          aria-label="修改记忆"
          className="flex-1 resize-none rounded-lg border border-sage bg-canvas px-2 py-1 text-sm text-ink focus:outline-none"
        />
      )}
      <span className="shrink-0 text-[11px] text-ink-muted">
        {m.source === "chat" ? "聊天" : m.source === "reflection" ? "沉淀" : m.source === "preset" ? "预设" : "手动"}
        {m.useCount > 0 ? `｜用过 ${m.useCount} 次` : ""}
      </span>
      <button
        type="button"
        title={m.pinned ? "取消置顶" : "置顶：每次都带上"}
        onClick={() => void onSave({ ...m, pinned: !m.pinned })}
        className={`rounded-full p-1 ${m.pinned ? "text-terracotta" : "text-ink-muted hover:text-ink"}`}
      >
        {m.pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
      </button>
      <button type="button" aria-label="删除记忆" onClick={onDelete} className="rounded-full p-1 text-ink-muted hover:text-dangerink">
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}
