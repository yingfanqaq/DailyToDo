import { type ClipboardEvent, useState } from "react";
import { Check, Code2, Feather, ImagePlus, Maximize2, Minimize2, Send, Sparkles, X } from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { AttachmentImage } from "../../components/AttachmentImage";
import { CodeEditor } from "../../components/CodeBlock";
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
  const [codeLang, setCodeLang] = useState("python");
  const [codeTitle, setCodeTitle] = useState("");
  const [codeBody, setCodeBody] = useState("");
  const [habitText, setHabitText] = useState("");
  const [habitMatches, setHabitMatches] = useState<AiHabitBatchResponse | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!quickCaptureOpen) return null;

  const handleAttachFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const info = await dataClient.storeAttachment(
        Array.from(new Uint8Array(buf)),
        file.type || "image/png",
        file.name || "quick.png"
      );
      setAttachments((prev) => [...prev, info]);
    } catch (err) {
      pushToast({ tone: "error", message: `保存图片失败：${err instanceof Error ? err.message : String(err)}` });
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleAttachFile(file);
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

  const handleSaveCode = async () => {
    if (!codeBody.trim()) return;
    setBusy(true);
    try {
      const header = codeTitle.trim() ? `**${codeTitle.trim()}**\n\n` : "";
      const md = `${header}\`\`\`${codeLang}\n${codeBody.replace(/\n+$/, "")}\n\`\`\``;
      await dataClient.createQuickNote(md, [], null);
      setCodeTitle("");
      setCodeBody("");
      await refreshNotesAndReview();
      pushToast({ tone: "success", message: "代码片段已存入速记流" });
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
      className={
        expanded
          ? "pt-safe pb-safe fixed inset-0 z-50 flex flex-col bg-surface p-4"
          : "pt-safe pb-safe fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-3 backdrop-blur-[2px] sm:p-6 sm:pt-20"
      }
      onClick={expanded ? undefined : closeQuickCapture}
    >
      <div
        className={
          expanded
            ? "mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-3"
            : `paper-card flex max-h-[88dvh] w-full flex-col gap-3 overflow-y-auto p-3.5 shadow-float sm:p-4 ${
                quickCaptureMode === "code" ? "max-w-xl" : "max-w-lg"
              }`
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-hairline bg-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => openQuickCapture("note")}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 font-medium ${
                quickCaptureMode === "note" ? "bg-surface text-ink shadow-sm" : "text-ink-muted"
              }`}
            >
              <Feather className="h-3.5 w-3.5 text-sage" />
              随手速记
            </button>
            <button
              type="button"
              onClick={() => openQuickCapture("code")}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 font-medium ${
                quickCaptureMode === "code" ? "bg-surface text-ink shadow-sm" : "text-ink-muted"
              }`}
            >
              <Code2 className="h-3.5 w-3.5 text-lavender" />
              随手记代码
            </button>
            <button
              type="button"
              onClick={() => openQuickCapture("habit")}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 font-medium ${
                quickCaptureMode === "habit" ? "bg-surface text-ink shadow-sm" : "text-ink-muted"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-terracotta" />
              快录习惯
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              title={expanded ? "还原弹窗" : "全屏展开"}
              aria-label={expanded ? "还原弹窗" : "全屏展开"}
              className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle hover:text-ink"
            >
              {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={closeQuickCapture}
              aria-label="关闭"
              className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {quickCaptureMode === "note" ? (
          <>
            <textarea
              autoFocus
              rows={expanded ? undefined : 4}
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
              className={`rounded-xl border border-hairline bg-canvas/70 p-3 text-sm text-ink focus:border-sage focus:outline-none ${
                expanded ? "min-h-[140px] flex-1 resize-none" : "w-full resize-y"
              }`}
            />
            {attachments.length > 0 && (
              <div className="flex shrink-0 flex-wrap gap-2">
                {attachments.map((a, idx) => (
                  <div key={`${a.id}-${idx}`} className="relative">
                    <AttachmentImage
                      attachment={a}
                      alt="附件"
                      className="h-16 w-20 rounded-lg border border-hairline object-cover"
                    />
                    <button
                      type="button"
                      aria-label="移除图片"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute -right-1.5 -top-1.5 rounded-full bg-dangerink p-0.5 text-white shadow-sm hover:opacity-90"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex shrink-0 items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-hairline bg-canvas px-3 py-1.5 text-xs text-ink-muted hover:text-ink">
                <ImagePlus className="h-3.5 w-3.5" />
                添加图片
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleAttachFile(f);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveNote()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sage px-4 py-1.5 text-xs font-medium text-white"
              >
                <Send className="h-3.5 w-3.5" />
                保存<span className="hidden sm:inline"> (Cmd+Enter)</span>
              </button>
            </div>
          </>
        ) : quickCaptureMode === "code" ? (
          <>
            <input
              value={codeTitle}
              onChange={(e) => setCodeTitle(e.target.value)}
              placeholder="可选：标题或备注（如 DINO MultiCropWrapper）"
              className="shrink-0 w-full rounded-xl border border-hairline bg-canvas/70 px-3 py-2 text-xs text-ink focus:border-sage focus:outline-none"
            />
            <CodeEditor
              fillHeight={expanded}
              value={codeBody}
              onChange={setCodeBody}
              language={codeLang}
              onLanguageChange={setCodeLang}
              onSubmit={() => void handleSaveCode()}
              onEscape={closeQuickCapture}
            />
            <div className="flex shrink-0 justify-end">
              <button
                type="button"
                disabled={busy || !codeBody.trim()}
                onClick={() => void handleSaveCode()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sage px-4 py-1.5 text-xs font-medium text-white disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                保存代码<span className="hidden sm:inline"> (Cmd+Enter)</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <textarea
              autoFocus
              rows={3}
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
            <div className="mt-auto flex justify-end gap-2">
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
