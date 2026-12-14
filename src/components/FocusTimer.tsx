import { useEffect, useState } from "react";
import { Pause, Play, Square, X } from "lucide-react";
import { timerElapsedMs, useAppStore } from "../stores/useAppStore";

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Floating focus timer: survives reloads, logs real minutes onto the task. */
export function FocusTimerWidget() {
  const { timer, pauseTimer, resumeTimer, stopTimer } = useAppStore();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!timer) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [timer]);
  if (!timer) return null;
  const running = timer.startedAt > 0;
  return (
    <div className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border border-hairline bg-surface py-2 pl-4 pr-2 shadow-float md:left-auto md:right-6 md:translate-x-0">
      <span className={`h-2.5 w-2.5 rounded-full ${running ? "animate-pulse bg-terracotta" : "bg-ink-muted"}`} />
      <div className="min-w-0">
        <p className="max-w-[12rem] truncate text-xs text-ink-muted">{timer.title}</p>
        <p className="font-round text-lg font-bold leading-none text-ink num">{formatClock(timerElapsedMs(timer, now))}</p>
      </div>
      {running ? (
        <button type="button" aria-label="暂停计时" onClick={pauseTimer} className="rounded-full p-2 text-ink hover:bg-subtle">
          <Pause className="h-4 w-4" />
        </button>
      ) : (
        <button type="button" aria-label="继续计时" onClick={resumeTimer} className="rounded-full p-2 text-ink hover:bg-subtle">
          <Play className="h-4 w-4" />
        </button>
      )}
      <button
        type="button"
        onClick={() => void stopTimer(true)}
        className="inline-flex items-center gap-1 rounded-full bg-sage px-3 py-1.5 text-xs font-semibold text-white hover:brightness-105"
      >
        <Square className="h-3 w-3" />
        结束并记录
      </button>
      <button type="button" aria-label="放弃这次计时" onClick={() => void stopTimer(false)} className="rounded-full p-1.5 text-ink-muted hover:bg-subtle">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
