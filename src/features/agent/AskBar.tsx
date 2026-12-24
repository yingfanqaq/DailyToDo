import { type KeyboardEvent, useCallback, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CornerDownLeft, Plus, RotateCcw, Send, Sparkles, Square, X } from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { MarkdownView } from "../../components/PaperUI";
import { useAgentLive } from "../../stores/useAgentLive";
import { useAppStore } from "../../stores/useAppStore";
import { addDaysYmd, formatMinutes } from "../../utils/format";
import { parseQuickAdd } from "../../utils/quickAdd";
import { LiveRun, QueuedNote, RunChanges } from "./AgentBits";

const QUICK_PROMPTS = [
  { label: "我完成了…", text: "我完成了" },
  { label: "直接加一条", text: "+ " },
  { label: "今天只有 3 小时", text: "今天临时只有 3 个小时，帮我重新排一下", send: true },
  { label: "今天有点累", text: "今天有点累，帮我减减负", send: true }
];

/** Focuses the visible ask bar (or chat input), wherever it is. */
export function focusAsk() {
  window.requestAnimationFrame(() => {
    const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>("[data-ask]");
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });
}

/**
 * True for an Enter that means "send". While a Chinese IME is composing, Enter only
 * confirms the text; WebKit reports that key after composition has ended, as 229.
 */
export function isSendKey(e: KeyboardEvent): boolean {
  return e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229;
}

/** Sends to the agent, or points at the settings when no API key is set. */
export function useAsk(inline: boolean) {
  return useCallback((text: string): boolean => {
    const { aiConfig, settings, sendToAgent, pushToast, setActiveTab } = useAppStore.getState();
    if (!text.trim()) return false;
    if (!aiConfig.apiKey.trim()) {
      pushToast({
        tone: "info",
        message: `先在「设置 → AI 模型」填上 API Key，${settings.mascotName}才能动手`,
        actionLabel: "去设置",
        onAction: () => setActiveTab("settings")
      });
      return false;
    }
    void sendToAgent(text, { inline });
    return true;
  }, [inline]);
}

/** One line to the companion: ask anything, or start with "+" to add a task on the spot. */
export function AskBar({ date, compact = false }: { date: string; compact?: boolean }) {
  const mascotName = useAppStore((s) => s.settings.mascotName);
  const sections = useAppStore((s) => s.sections);
  const running = useAppStore((s) => s.agentRunning);
  const pushToast = useAppStore((s) => s.pushToast);
  const draft = useAgentLive((s) => s.draft);
  const setDraft = useAgentLive((s) => s.setDraft);
  const [adding, setAdding] = useState(false);
  const ask = useAsk(true);

  const quick = parseQuickAdd(draft, sections);
  const section = quick?.section ?? sections[0];
  const planDate = quick?.tomorrow ? addDaysYmd(date, 1) : date;

  const add = async () => {
    if (!quick?.title || !section || adding) return;
    setAdding(true);
    try {
      const task = await dataClient.upsertTask({
        planDate,
        sectionId: section.id,
        tier: quick.core ? "core" : "routine",
        title: quick.title,
        estMinutes: quick.estMinutes ?? section.defaultEstMinutes,
        points: section.defaultPoints,
        steps: []
      });
      setDraft("");
      await useAppStore.getState().refreshDay();
      pushToast({
        tone: "success",
        message: `「${task.title}」加到${quick.tomorrow ? "第二天" : "这一天"}了`,
        undoLabel: "撤销",
        onUndo: async () => {
          await dataClient.deleteTask(task.id);
          await useAppStore.getState().refreshDay();
        }
      });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setAdding(false);
    }
  };

  const submit = () => {
    if (quick) void add();
    else if (ask(draft)) setDraft("");
  };

  return (
    <div>
      <form
        className="ask-bar flex items-center gap-2 rounded-full border-2 border-sage/30 bg-canvas px-4 py-1.5 focus-within:border-sage"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {quick ? <Plus className="h-4 w-4 shrink-0 text-terracotta" /> : <Sparkles className="h-4 w-4 shrink-0 text-sage" />}
        <input
          data-ask
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={running ? `${mascotName}在忙，先写下来，忙完接着办` : `跟${mascotName}说，或用「+」直接加任务`}
          className="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none"
          aria-label={`跟${mascotName}说`}
        />
        {running && !draft.trim() ? (
          <StopButton />
        ) : (
          <button
            type="submit"
            disabled={adding || (quick ? !quick.title : !draft.trim())}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sage px-3.5 py-1.5 text-xs font-semibold text-white transition hover:brightness-105 active:scale-95 disabled:opacity-40"
          >
            {quick ? <CornerDownLeft className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
            {quick ? "添加" : running ? "排队" : "发送"}
          </button>
        )}
      </form>
      {quick ? (
        <p className="mt-2 flex flex-wrap items-center gap-1.5 px-1 text-xs text-ink-muted" aria-live="polite">
          <span className="rounded-full bg-sage-soft px-2 py-0.5 text-sage">{section?.name ?? "未分类"}</span>
          <span className="rounded-full bg-subtle px-2 py-0.5 num">{formatMinutes(quick.estMinutes ?? section?.defaultEstMinutes ?? 30)}</span>
          {quick.core && <span className="rounded-full bg-terracotta-soft px-2 py-0.5 text-terracotta">主线</span>}
          {quick.tomorrow && <span className="rounded-full bg-amberink-soft px-2 py-0.5 text-amberink">明天</span>}
          <span>可以写 45分钟、#板块、明天，单独一个 ! 是主线</span>
        </p>
      ) : (
        !compact && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => {
                  if (q.send) ask(q.text);
                  else {
                    setDraft(q.text);
                    focusAsk();
                  }
                }}
                className="rounded-full bg-subtle px-3 py-1 text-xs text-ink-muted transition hover:bg-sage-soft hover:text-ink active:scale-95"
              >
                {q.label}
              </button>
            ))}
          </div>
        )
      )}
      <InlineReply />
    </div>
  );
}

export function StopButton() {
  const ready = useAgentLive((s) => s.runId !== null && !s.stopping);
  const stopping = useAgentLive((s) => s.stopping);
  const stopAgent = useAppStore((s) => s.stopAgent);
  return (
    <button
      type="button"
      disabled={!ready}
      onClick={() => void stopAgent()}
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-terracotta-soft px-3.5 py-1.5 text-xs font-semibold text-terracotta transition hover:brightness-95 active:scale-95 disabled:opacity-50"
    >
      <Square className="h-3 w-3 fill-current" />
      {stopping ? "正在停…" : "停下"}
    </button>
  );
}

/** The exchange started from an ask bar, shown right below it. */
function InlineReply() {
  const running = useAppStore((s) => s.agentRunning);
  const reply = useAppStore((s) => s.inlineReply);
  const clear = useAppStore((s) => s.clearInlineReply);
  const undoRun = useAppStore((s) => s.undoRun);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const inOverlay = useAppStore((s) => s.overlay.enabled);
  const ask = useAsk(true);
  // A pending run shows as a confirmation card instead.
  const visible = running || (reply !== null && reply.run?.status !== "pending");
  return (
    <AnimatePresence initial={false}>
      {visible && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 36 }}
          className="overflow-hidden"
        >
          <div className="mt-3 rounded-panel bg-subtle/60 px-4 py-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 space-y-2">
                {reply?.question && <p className="truncate text-xs text-ink-muted">你：{reply.question}</p>}
                {running && <LiveRun />}
                {!running && reply?.text && <MarkdownView content={reply.text} className="text-[0.95rem]" />}
                {!running && reply?.error && (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-dangerink">
                    {reply.error}
                    <RetryButton onClick={() => ask(reply.question)} />
                  </div>
                )}
                {!running && reply?.run && <RunChanges run={reply.run} onUndo={(id) => void undoRun(id)} />}
                <QueuedNote />
              </div>
              {!running && (
                <button type="button" aria-label="收起回复" onClick={clear} className="rounded-full p-1 text-ink-muted hover:bg-surface">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {!running && !inOverlay && reply?.run && (
              <button type="button" onClick={() => setActiveTab("agent")} className="mt-2 text-xs text-sage hover:underline">
                在对话里继续
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function RetryButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-hairline">
      <RotateCcw className="h-3 w-3" />
      再试一次
    </button>
  );
}
