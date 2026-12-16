import { type ClipboardEvent, useState } from "react";
import { Check, Feather, Send, Sparkles, X } from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { AttachmentImage } from "../../components/AttachmentImage";
import { useAppStore } from "../../stores/useAppStore";
import type { AiHabitBatchResponse, AttachmentInfo } from "../../types";
import { formatCoinsDelta } from "../../utils/format";

export function QuickCaptureModal() {
  const {
    quickCaptureOpen,
    quickCaptureMode,
    closeQuickCapture,
    openQuickCapture,
    todayDate,
    refreshNotesAndReview,
    refreshHabitsAndMall,
    setCoinBalance,
    pushToast
  } = useAppStore();

  const [noteText, setNoteText] = useState("");
  const [attachments, setAttachments] = useState<AttachmentInfo[]>([]);
  const [habitText, setHabitText] = useState("");
  const [habitMatches, setHabitMatches] = useState<AiHabitBatchResponse | null>(null);
  const [busy, setBusy] = useState(false);

  if (!quickCaptureOpen) return null;

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void file.arrayBuffer().then(async (buf) => {
            const info = await dataClient.storeAttachment(
              Array.from(new Uint8Array(buf)),
              file.type || "image/png",
              file.name || "quick.png"
            );
            setAttachments((prev) => [...prev, info]);
          });
        }
      }
    }
  };

  const handleSaveNote = async () => {
    if (!noteText.trim() && attachments.length === 0) return;
    setBusy(true);
    try {
      await dataClient.createQuickNote(
        noteText.trim(),
        attachments.map((a) => a.id),
        null
      );
      setNoteText("");
      setAttachments([]);
      await refreshNotesAndReview();
      pushToast({ tone: "success", message: "已存入速记流" });
      closeQuickCapture();
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleParseHabit = async () => {
    if (!habitText.trim()) return;
    setBusy(true);
    try {
      const res = await dataClient.aiParseHabitBatch(habitText.trim());
      setHabitMatches(res);
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleCommitHabit = async () => {
    if (!habitMatches || habitMatches.matches.length === 0) return;
    setBusy(true);
    try {
      const [applied, bal, cnt] = await dataClient.executeHabitBatch(
        habitMatches.matches.map((m) => ({
          groupId: m.groupId,
          optionId: m.optionId,
          count: m.count
        })),
        todayDate,
        "快捷浮条补录"
      );
      setCoinBalance(bal);
      setHabitText("");
      setHabitMatches(null);
      await refreshHabitsAndMall();
      pushToast({
        tone: "success",
        message: `已记录 ${cnt} 项习惯（${formatCoinsDelta(applied)} 金币）`
      });
      closeQuickCapture();
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-6 pt-20 backdrop-blur-[2px]"
      onClick={closeQuickCapture}
    >
      <div
        className="paper-card w-full max-w-lg space-y-3 p-4 shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="inline-flex rounded-lg border border-hairline bg-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => openQuickCapture("note")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                quickCaptureMode === "note" ? "bg-surface text-ink shadow-sm" : "text-ink-muted"
              }`}
            >
              <Feather className="h-3.5 w-3.5 text-sage" />
              随手速记
            </button>
            <button
              type="button"
              onClick={() => openQuickCapture("habit")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                quickCaptureMode === "habit" ? "bg-surface text-ink shadow-sm" : "text-ink-muted"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-terracotta" />
              一句话快录习惯
            </button>
          </div>
          <button
            type="button"
            onClick={closeQuickCapture}
            className="rounded-lg p-1 text-ink-muted hover:bg-subtle"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {quickCaptureMode === "note" ? (
          <>
            <textarea
              autoFocus
              rows={4}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              onPaste={handlePaste}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void handleSaveNote();
                } else if (e.key === "Escape") {
                  closeQuickCapture();
                }
              }}
              placeholder="记下一条灵感或句子，可直接 Cmd+V 贴图（Cmd+Enter 保存）..."
              className="w-full rounded-xl border border-hairline bg-canvas/70 p-3 text-sm text-ink focus:border-sage focus:outline-none"
            />
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((a) => (
                  <AttachmentImage
                    key={a.id}
                    attachment={a}
                    alt="附件"
                    className="h-16 w-20 rounded-lg border border-hairline object-cover"
                  />
                ))}
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveNote()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sage px-4 py-1.5 text-xs font-medium text-white"
              >
                <Send className="h-3.5 w-3.5" />
                保存 (Cmd+Enter)
              </button>
            </div>
          </>
        ) : (
          <>
            <textarea
              autoFocus
              rows={2}
              value={habitText}
              onChange={(e) => setHabitText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void handleParseHabit();
                } else if (e.key === "Escape") {
                  closeQuickCapture();
                }
              }}
              placeholder="例如：喝了2杯水、做了3组腿、12点前睡（Cmd+Enter AI 识别）..."
              className="w-full rounded-xl border border-hairline bg-canvas/70 p-3 text-sm text-ink focus:border-terracotta focus:outline-none"
            />
            {habitMatches && habitMatches.matches.length > 0 && (
              <div className="flex flex-wrap gap-1.5 rounded-lg bg-sage-soft/50 p-2.5 text-xs">
                {habitMatches.matches.map((m, i) => (
                  <span key={i} className="rounded bg-surface px-2 py-0.5 text-ink">
                    {m.groupName} ×{m.count} ({formatCoinsDelta(m.pointsDelta)})
                  </span>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              {habitMatches && habitMatches.matches.length > 0 ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCommitHabit()}
                  className="inline-flex items-center gap-1 rounded-xl bg-sage px-4 py-1.5 text-xs font-medium text-white"
                >
                  <Check className="h-3.5 w-3.5" />
                  确认全部入账
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleParseHabit()}
                  className="inline-flex items-center gap-1 rounded-xl bg-terracotta px-4 py-1.5 text-xs font-medium text-white"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {busy ? "识别中..." : "AI 识别习惯"}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
