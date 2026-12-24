import { Coins, Expand, Feather, Lock, Sparkles, Unlock } from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { SectionDot } from "../../components/PaperUI";
import { useAppStore } from "../../stores/useAppStore";
import { formatCoins, groupTasksBySection } from "../../utils/format";
import { AskBar } from "../agent/AskBar";
import { ConfirmationCards } from "../agent/ConfirmationCards";
import { TaskRowCard } from "../today/TaskRow";

export function OverlayCard() {
  const {
    dayBundle,
    overlay,
    coinBalance,
    refreshDay,
    setOverlay,
    openQuickCapture,
    pushToast
  } = useAppStore();

  const activeTasks = (dayBundle?.tasks ?? []).filter(
    (t) => t.status === "pending" || t.status === "done"
  );
  const groups = dayBundle ? groupTasksBySection(dayBundle.sections, activeTasks) : [];

  const handleExitOverlay = async () => {
    try {
      const next = await dataClient.toggleOverlay(false);
      setOverlay(next);
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleToggleLock = async () => {
    try {
      const next = await dataClient.updateOverlay({ ...overlay, locked: !overlay.locked });
      setOverlay(next);
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div
      className="flex h-full flex-col bg-canvas text-ink"
      style={{ opacity: overlay.opacity }}
    >
      {/* Compact Header */}
      <header className="flex items-center justify-between border-b border-hairline bg-surface px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="font-serif text-sm font-bold text-ink">今日手账</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-amberink-soft px-2 py-0.5 text-[11px] font-medium text-amberink tabular-nums">
            <Coins className="h-3 w-3" />
            {formatCoins(coinBalance)}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleToggleLock()}
            title={overlay.locked ? "解锁窗口尺寸" : "锁定窗口尺寸"}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle hover:text-ink"
          >
            {overlay.locked ? <Lock className="h-3.5 w-3.5 text-terracotta" /> : <Unlock className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => void handleExitOverlay()}
            title="回到完整主窗口"
            className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle hover:text-ink"
          >
            <Expand className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Task List */}
      <main className="flex-1 space-y-3 overflow-y-auto p-3">
        {groups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-hairline px-3 py-8 text-center text-xs text-ink-muted">
            今日暂无任务，展开主窗口去规划今天吧。
          </div>
        ) : (
          groups.map(({ section, tasks }) => (
            <div key={section.id} className="space-y-1.5">
              <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-ink-muted">
                <SectionDot color={section.color} size={7} />
                {section.name}
              </div>
              <div className="space-y-1.5">
                {tasks.map((t) => (
                  <TaskRowCard
                    key={t.id}
                    task={t}
                    sections={dayBundle?.sections ?? []}
                    compact
                    onChanged={() => refreshDay(dayBundle?.planDate)}
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </main>

      {dayBundle && (
        <div className="max-h-[50%] space-y-2 overflow-y-auto border-t border-hairline bg-surface px-3 pt-2.5">
          <AskBar date={dayBundle.planDate} compact />
          <ConfirmationCards />
        </div>
      )}

      {/* Bottom Quick Actions */}
      <footer className="flex items-center justify-between gap-2 bg-surface px-3 py-2 text-xs">
        <button
          type="button"
          onClick={() => openQuickCapture("note")}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-hairline bg-canvas py-1.5 text-ink hover:bg-subtle"
        >
          <Feather className="h-3.5 w-3.5 text-sage" />
          随手记
        </button>
        <button
          type="button"
          onClick={() => openQuickCapture("habit")}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-hairline bg-canvas py-1.5 text-ink hover:bg-subtle"
        >
          <Sparkles className="h-3.5 w-3.5 text-terracotta" />
          快录习惯
        </button>
      </footer>
    </div>
  );
}
