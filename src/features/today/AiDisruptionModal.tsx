import { useState } from "react";
import { ShieldCheck, Sparkles, Umbrella, X } from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { useAppStore } from "../../stores/useAppStore";
import type { AiPlanProposal, AiPlanResponse, DayPlanBundle } from "../../types";
import { formatMinutes } from "../../utils/format";

interface AiDisruptionModalProps {
  bundle: DayPlanBundle;
  onClose: () => void;
  onApplied: () => Promise<void>;
}

export function AiDisruptionModal({ bundle, onClose, onApplied }: AiDisruptionModalProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const setDayBundle = useAppStore((s) => s.setDayBundle);

  const [reason, setReason] = useState("");
  const [useShield, setUseShield] = useState(
    bundle.weeklyExcusedUsed < bundle.weeklyExcusedLimit || bundle.dayPlan.excusedDisruption
  );
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResponse, setAiResponse] = useState<AiPlanResponse | null>(null);
  const [applying, setApplying] = useState(false);

  const remainingShields = Math.max(0, bundle.weeklyExcusedLimit - bundle.weeklyExcusedUsed);

  const handleAskAi = async () => {
    if (!reason.trim()) {
      pushToast({ tone: "info", message: "请先简单说说遇到了什么临时变化" });
      return;
    }
    setAiLoading(true);
    try {
      const resp = await dataClient.aiProposeDayPlan(bundle.planDate, "disruption", reason.trim());
      setAiResponse(resp);
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setAiLoading(false);
    }
  };

  const applyProposal = async (proposal: AiPlanProposal) => {
    setApplying(true);
    try {
      // Preserve completed tasks, replace pending with proposal items using Markdown reconciler
      const doneTasks = bundle.tasks.filter((t) => t.status === "done");
      const secById = new Map(bundle.sections.map((s) => [s.id, s.name]));
      const grouped = new Map<string, string[]>();

      for (const dt of doneTasks) {
        const sname = secById.get(dt.sectionId) ?? "未分类";
        const arr = grouped.get(sname) ?? [];
        const star = dt.tier === "core" ? "★ " : "";
        arr.push(`- [x] ${star}${dt.title} (${dt.estMinutes}m, +${dt.points})`);
        grouped.set(sname, arr);
      }

      for (const pt of proposal.tasks) {
        // Avoid duplicating an already-done task if AI echoed it
        if (doneTasks.some((d) => d.title.trim() === pt.title.trim())) continue;
        const arr = grouped.get(pt.sectionName) ?? [];
        const star = pt.tier === "core" ? "★ " : "";
        arr.push(`- [ ] ${star}${pt.title} (${pt.estMinutes}m, +${pt.points})`);
        for (const st of pt.steps) {
          arr.push(`  - [ ] ${st.title}${st.estMinutes ? ` (${st.estMinutes}m)` : ""}`);
        }
        grouped.set(pt.sectionName, arr);
      }

      const md = Array.from(grouped.entries())
        .map(([sec, lines]) => `## ${sec}\n${lines.join("\n")}`)
        .join("\n\n");

      await dataClient.applyDayMarkdown(bundle.planDate, md);
      const updated = await dataClient.markDayDisruption(
        bundle.planDate,
        reason.trim() || proposal.label,
        useShield,
        false
      );
      setDayBundle(updated);
      await onApplied();
      pushToast({ tone: "success", message: `已按「${proposal.label}」优雅调整今日计划` });
      onClose();
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setApplying(false);
    }
  };

  const handleQuickDeferAll = async () => {
    setApplying(true);
    try {
      const updated = await dataClient.markDayDisruption(
        bundle.planDate,
        reason.trim() || "临时有变",
        useShield,
        true
      );
      setDayBundle(updated);
      await onApplied();
      pushToast({ tone: "success", message: "未完成任务已平滑顺延至明天，已完成成果完整保留" });
      onClose();
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="paper-card max-h-[85vh] w-full max-w-2xl overflow-y-auto p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-serif text-lg font-semibold text-ink">
              <Umbrella className="h-5 w-5 text-terracotta" />
              计划赶不上变化？优雅调整今天
            </h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              生活总会插曲（聚餐、急事、太累）。白天做完的依然算数，未做完的平滑重排即可。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-ink-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {["晚上临时聚餐", "临时有急事要处理", "今天状态太累了", "下午被会议打断"].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setReason(preset)}
              className="rounded-full border border-hairline bg-subtle/70 px-3 py-1 text-xs text-ink-muted hover:border-terracotta/50 hover:text-ink"
            >
              {preset}
            </button>
          ))}
        </div>

        <textarea
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="例如：晚上突然要聚餐，下午只剩 1.5 小时，想保一下论文进度，其他挪明天..."
          className="w-full rounded-xl border border-hairline bg-canvas/70 px-3.5 py-2.5 text-sm text-ink focus:border-terracotta focus:outline-none"
        />

        <label className="flex items-center justify-between rounded-xl border border-hairline bg-subtle/50 px-3.5 py-2.5 text-xs">
          <span className="flex items-center gap-2 text-ink">
            <ShieldCheck className="h-4 w-4 text-sage" />
            <span>
              启用本周「生活意外豁免」（保护连胜{bundle.dayPlan.mitStakeCoins > 0 ? "并退还主线押注" : ""}，本周剩余{" "}
              <strong className="tabular-nums">{remainingShields}</strong>/{bundle.weeklyExcusedLimit} 次）
            </span>
          </span>
          <input
            type="checkbox"
            checked={useShield}
            disabled={remainingShields === 0 && !bundle.dayPlan.excusedDisruption}
            onChange={(e) => setUseShield(e.target.checked)}
            className="h-4 w-4 accent-sage"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={applying}
            onClick={() => void handleQuickDeferAll()}
            className="rounded-xl border border-hairline bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-subtle"
          >
            不用 AI · 剩余待办一键全挪明天
          </button>
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => void handleAskAi()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-terracotta px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {aiLoading ? "DeepSeek 正在权衡方案..." : "让 AI 给我 2~3 套调整方案"}
          </button>
        </div>

        {aiResponse && (
          <div className="space-y-3 border-t border-hairline pt-3">
            {aiResponse.calibrationNote && (
              <p className="rounded-lg bg-amberink-soft px-3 py-2 text-xs text-amberink">
                {aiResponse.calibrationNote}
              </p>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {aiResponse.proposals.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-xl border border-hairline bg-canvas/70 p-3.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-serif text-sm font-semibold text-ink">{p.label}</span>
                      <span className="text-xs text-ink-muted tabular-nums">
                        约 {formatMinutes(p.estimatedMinutes)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">{p.rationale}</p>
                    <ul className="mt-2.5 space-y-1 text-xs text-ink">
                      {p.tasks.map((t, i) => (
                        <li key={i} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            <span className="text-ink-muted">[{t.sectionName}]</span>{" "}
                            {t.tier === "core" ? "★ " : ""}
                            {t.title}
                          </span>
                          <span className="shrink-0 text-[11px] text-ink-muted tabular-nums">
                            {t.estMinutes}m
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    disabled={applying}
                    onClick={() => void applyProposal(p)}
                    className="mt-3 w-full rounded-lg bg-sage py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    采用此方案
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
