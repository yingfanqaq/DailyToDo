import { useEffect, useState } from "react";
import { Check, FileCode2, RotateCcw, Sparkles } from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { useAppStore } from "../../stores/useAppStore";

interface MarkdownPlanPanelProps {
  planDate: string;
  externalInsert?: { token: number; snippet: string } | null;
  onApplied: () => Promise<void>;
  onSwitchToCards?: () => void;
}

export function MarkdownPlanPanel({
  planDate,
  externalInsert,
  onApplied,
  onSwitchToCards
}: MarkdownPlanPanelProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const setDayBundle = useAppStore((s) => s.setDayBundle);

  const [text, setText] = useState("");
  const [originalText, setOriginalText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadMarkdown = async () => {
    setLoading(true);
    try {
      const md = await dataClient.getDayMarkdown(planDate);
      setText(md);
      setOriginalText(md);
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMarkdown();
  }, [planDate]);

  useEffect(() => {
    if (!externalInsert?.snippet) return;
    setText((prev) => {
      const trimmed = prev.trimEnd();
      return trimmed ? `${trimmed}\n\n${externalInsert.snippet}` : externalInsert.snippet;
    });
  }, [externalInsert?.token]);

  const isDirty = text !== originalText;

  const handleApply = async (exitToCards = false) => {
    setSaving(true);
    try {
      const summary = await dataClient.applyDayMarkdown(planDate, text);
      setDayBundle(summary.bundle);
      const canonical = await dataClient.getDayMarkdown(planDate);
      setText(canonical);
      setOriginalText(canonical);
      await onApplied();

      const parts: string[] = [];
      if (summary.createdCount > 0) parts.push(`新增 ${summary.createdCount}`);
      if (summary.updatedCount > 0) parts.push(`更新 ${summary.updatedCount}`);
      if (summary.removedCount > 0) parts.push(`移除 ${summary.removedCount}`);
      if (summary.createdSections.length > 0) {
        parts.push(`新建板块：${summary.createdSections.join("、")}`);
      }
      pushToast({
        tone: "success",
        message: parts.length > 0 ? `已同步手账（${parts.join(" · ")}）` : "手账已是最新"
      });
      if (exitToCards && onSwitchToCards) {
        onSwitchToCards();
      }
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="paper-card flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5">
        <div className="flex items-center gap-2">
          <FileCode2 className="h-4 w-4 text-terracotta" />
          <span className="font-serif text-sm font-semibold text-ink">
            Markdown 大纲模式（1:1 映射手账卡片）
          </span>
          {isDirty && (
            <span className="rounded-full bg-amberink-soft px-2 py-0.5 text-[11px] font-medium text-amberink">
              未保存改动
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
          <span className="rounded bg-subtle px-1.5 py-0.5 font-mono">## 板块名</span>
          <span className="rounded bg-subtle px-1.5 py-0.5 font-mono">- [ ] ★ 主线 (30m, +20)</span>
          <span className="rounded bg-subtle px-1.5 py-0.5 font-mono">{"  - [ ] 子步骤 (6m)"}</span>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-ink-muted">正在生成今日 Markdown 大纲...</div>
      ) : (
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "s") {
              e.preventDefault();
              void handleApply(false);
            }
          }}
          rows={15}
          spellCheck={false}
          placeholder={`## 英语\n- [ ] ★ 精听 1 篇播客 (35m, +20)\n  - [ ] 纯盲听 (6m)\n  - [ ] 对照纯英文稿精听 (8m)\n- [ ] 背 20 个单词\n\n## 日语\n- [ ] 多邻国 1 part`}
          className="w-full resize-y rounded-xl border border-hairline bg-canvas/70 p-4 font-mono text-[13.5px] leading-7 text-ink focus:border-terracotta focus:outline-none"
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          <Sparkles className="h-3.5 w-3.5 text-sage" />
          <span>支持自由新增 `## 板块`、省略时长/分值；已完成任务改字绝不重复发分。</span>
        </div>
        <div className="flex items-center gap-2">
          {isDirty && (
            <button
              type="button"
              onClick={() => setText(originalText)}
              className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              还原
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleApply(false)}
            className="inline-flex items-center gap-1 rounded-lg border border-sage/40 bg-sage-soft px-3 py-1.5 text-xs font-medium text-sage hover:bg-sage hover:text-white disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            {saving ? "同步中..." : "保存并同步 (Cmd+S)"}
          </button>
          {onSwitchToCards && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleApply(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-sage px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              保存并切回手账视图
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
