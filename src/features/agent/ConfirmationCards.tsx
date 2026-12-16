import { useState } from "react";
import { Check, ChevronRight, CircleHelp } from "lucide-react";
import { useAppStore } from "../../stores/useAppStore";
import type { AgentConfirmation } from "../../types";

export function ConfirmationCards({ threadId }: { threadId?: string | null }) {
  const cards = useAppStore((s) => s.confirmations);
  const visible = threadId === undefined ? cards : cards.filter((c) => c.threadId === threadId);
  if (!visible.length) return null;
  return (
    <div className="space-y-3" aria-live="polite">
      {visible.map((card) => <ConfirmationCard key={card.runId} card={card} />)}
    </div>
  );
}

function ConfirmationCard({ card }: { card: AgentConfirmation }) {
  const [minutes, setMinutes] = useState(card.minutes?.toString() ?? "");
  const busy = useAppStore((s) => s.deciding || s.agentRunning);
  const decide = useAppStore((s) => s.decide);
  const valid = !card.askMinutes || (/^\d+$/.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= 1440);
  const showQuestion = useAppStore((s) => s.activeTab === "today" || s.messages[s.messages.length - 1]?.runId !== card.runId);
  return (
    <section className="rounded-panel border border-sage/30 bg-surface p-4 shadow-sm" aria-label="团子待确认">
      <div className="flex items-center gap-2">
        <CircleHelp size={17} className="text-sage" />
        <h3 className="text-sm font-semibold text-sage">等你确认</h3>
        <span className="text-xs text-ink-muted">尚未修改</span>
        <button type="button" disabled={busy} className="ml-auto rounded-full px-3 py-1 text-xs text-ink-muted hover:bg-subtle"
          onClick={() => void decide(card, null, null)}>取消，不修改</button>
      </div>
      {showQuestion && <p className="mt-2 text-sm leading-6 text-ink">{card.question}</p>}
      {card.stale ? (
        <p className="mt-2 text-sm text-amberink">目标任务已变动或已跨天，请点右上角「取消，不修改」后重新告诉团子。</p>
      ) : (
        <fieldset disabled={busy} className="mt-3 min-w-0 space-y-2 disabled:opacity-60">
          {card.askMinutes && (
            <label className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              实际用时
              <input aria-label="实际用时（分钟）" type="text" inputMode="numeric" value={minutes}
                onChange={(e) => setMinutes(e.target.value)} placeholder="请填写"
                className="w-20 rounded-row border border-hairline bg-canvas px-2 py-1.5 text-center text-sm text-ink num" />
              分钟
              {!valid && <span className="text-amberink">请填 1–1440 的整数</span>}
            </label>
          )}
          {card.choices.map((option, i) => (
            <button type="button" key={i} disabled={!valid} aria-label={option.label}
              onClick={() => void decide(card, i, card.askMinutes ? Number(minutes) : null)}
              className="group flex w-full items-center gap-3 rounded-row border border-hairline bg-canvas px-3 py-2.5 text-left enabled:hover:border-sage/60 enabled:hover:bg-sage-soft disabled:cursor-not-allowed">
              <span className="min-w-0 flex-1 break-words">
                <span className="block text-sm font-semibold text-ink">{option.label}</span>
                <span className="mt-0.5 block whitespace-pre-wrap text-xs leading-5 text-ink-muted">{option.detail}</span>
              </span>
              {card.choices.length === 1 ? <Check size={17} className="text-sage" /> : <ChevronRight size={16} className="text-sage" />}
            </button>
          ))}
        </fieldset>
      )}
    </section>
  );
}
