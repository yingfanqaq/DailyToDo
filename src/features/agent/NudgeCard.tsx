import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useNudge } from "../../hooks/useNudge";
import { useAgentLive } from "../../stores/useAgentLive";
import { useAppStore } from "../../stores/useAppStore";
import type { NudgeAction } from "../../utils/nudges";
import { focusAsk, useAsk } from "./AskBar";

/** What the companion brings up on its own, with one-tap ways to act on it. */
export function NudgeCard({ onLighten, onWrap }: { onLighten: () => void; onWrap: () => void }) {
  const { nudge, dismiss } = useNudge();
  const busy = useAppStore((s) => s.agentRunning);
  const ask = useAsk(true);

  const act = (a: NudgeAction) => {
    const { startTimer, pauseTimer } = useAppStore.getState();
    if (a.kind === "start") void startTimer(a.task);
    else if (a.kind === "pause") pauseTimer();
    else if (a.kind === "lighten") onLighten();
    else if (a.kind === "wrap") onWrap();
    else if (a.kind === "ask") ask(a.text);
    else {
      useAgentLive.getState().setDraft(a.text);
      focusAsk();
    }
    if (nudge) dismiss(nudge.id);
  };

  return (
    <AnimatePresence mode="popLayout" initial={false}>
      {nudge && !busy && (
        <motion.div
          key={nudge.id}
          initial={{ opacity: 0, y: 8, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.97 }}
          transition={{ type: "spring", stiffness: 420, damping: 30 }}
          className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel bg-sage-soft px-4 py-2.5"
          aria-live="polite"
        >
          <p className="min-w-[12rem] flex-1 text-sm leading-relaxed text-ink">{nudge.text}</p>
          <div className="flex items-center gap-1.5">
            {nudge.actions.map((a, i) => (
              <button
                key={a.label}
                type="button"
                onClick={() => act(a)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition active:scale-95 ${i === 0 ? "bg-sage text-white hover:brightness-105" : "bg-surface text-ink hover:bg-subtle"}`}
              >
                {a.label}
              </button>
            ))}
            <button type="button" aria-label="知道了" title="知道了" onClick={() => dismiss(nudge.id)} className="rounded-full p-1 text-ink-muted hover:bg-surface hover:text-ink">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
