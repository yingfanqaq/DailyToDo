import { type ClipboardEvent, useEffect, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  BookOpen,
  CheckCircle2,
  EyeOff,
  ImagePlus,
  Pencil,
  Search,
  Send,
  Trash2,
  X
} from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { EmptyPaper, MarkdownView, PaperCard, SectionDot, StampBadge } from "../../components/PaperUI";
import { useAppStore } from "../../stores/useAppStore";
import type { AttachmentInfo, DailyJournal, QuickNote } from "../../types";
import { formatDateTimeShort } from "../../utils/format";

export function NotesReviewView() {
  const {
    settings,
    quickNotes,
    ebbinghaus,
    sections,
    refreshNotesAndReview,
    openLightbox,
    pushToast
  } = useAppStore();

  const [subTab, setSubTab] = useState<"notes" | "journals">("notes");
  const [journals, setJournals] = useState<DailyJournal[]>([]);
  const [attachmentsMap, setAttachmentsMap] = useState<Record<string, AttachmentInfo>>({});

  // Quick Note Composer
  const [draft, setDraft] = useState("");
  const [draftSectionId, setDraftSectionId] = useState("");
  const [draftAttachments, setDraftAttachments] = useState<AttachmentInfo[]>([]);
  const [saving, setSaving] = useState(false);

  // Filter & inline editing
  const [query, setQuery] = useState("");
  const [filterSection, setFilterSection] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");

  useEffect(() => {
    void refreshNotesAndReview();
    void dataClient
      .listDailyJournals(120)
      .then(setJournals)
      .catch(() => undefined);
  }, []);

  // Resolve attachment absolute paths for rendering thumbnails
  useEffect(() => {
    const allIds = Array.from(new Set(quickNotes.flatMap((n) => n.attachmentIds)));
    const missing = allIds.filter((id) => !attachmentsMap[id]);
    if (missing.length === 0) return;
    void dataClient
      .listAttachments(missing)
      .then((list) => {
        setAttachmentsMap((prev) => {
          const next = { ...prev };
          for (const a of list) next[a.id] = a;
          return next;
        });
      })
      .catch(() => undefined);
  }, [quickNotes]);

  const handleUploadFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const info = await dataClient.storeAttachment(
        Array.from(new Uint8Array(buf)),
        file.type || "image/png",
        file.name || "paste.png"
      );
      setAttachmentsMap((prev) => ({ ...prev, [info.id]: info }));
      setDraftAttachments((prev) => [...prev, info]);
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
          void handleUploadFile(file);
        }
      }
    }
  };

  const handleCreateNote = async () => {
    if (!draft.trim() && draftAttachments.length === 0) return;
    setSaving(true);
    try {
      await dataClient.createQuickNote(
        draft.trim(),
        draftAttachments.map((a) => a.id),
        draftSectionId || null
      );
      setDraft("");
      setDraftAttachments([]);
      await refreshNotesAndReview();
      pushToast({ tone: "success", message: "已存入速记流（明天自动进入艾宾浩斯回顾）" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (note: QuickNote) => {
    try {
      await dataClient.updateQuickNote(note.id, editDraft, note.attachmentIds, note.sectionId);
      setEditingNoteId(null);
      await refreshNotesAndReview();
      pushToast({ tone: "info", message: "速记已更新" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const filteredNotes = quickNotes.filter((n) => {
    if (filterSection && n.sectionId !== filterSection) return false;
    if (query.trim() && !n.contentMd.toLowerCase().includes(query.trim().toLowerCase())) return false;
    return true;
  });

  const secById = new Map(sections.map((s) => [s.id, s]));

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">
            NOTES & EBBINGHAUS REVIEW
          </p>
          <h2 className="mt-0.5 font-serif text-2xl font-bold text-ink">速记卡片流 & 记忆回顾</h2>
        </div>

        <div className="inline-flex rounded-xl border border-hairline bg-surface p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setSubTab("notes")}
            className={`rounded-lg px-3 py-1.5 font-medium ${
              subTab === "notes" ? "bg-subtle text-ink" : "text-ink-muted hover:text-ink"
            }`}
          >
            速记流 ({quickNotes.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("journals")}
            className={`rounded-lg px-3 py-1.5 font-medium ${
              subTab === "journals" ? "bg-subtle text-ink" : "text-ink-muted hover:text-ink"
            }`}
          >
            每日小结归档 ({journals.length})
          </button>
        </div>
      </div>

      {subTab === "notes" ? (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left 8 cols: Flomo Composer + Stream */}
          <div className="space-y-4 lg:col-span-8">
            <PaperCard className="space-y-3">
              <textarea
                rows={3}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    void handleCreateNote();
                  }
                }}
                placeholder="想到什么就记下来（支持标准 Markdown，直接 Cmd+V 粘贴截图，Cmd+Enter 保存）..."
                className="w-full resize-none rounded-xl border border-hairline bg-canvas/70 p-3 text-sm text-ink focus:border-terracotta focus:outline-none"
              />

              {draftAttachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {draftAttachments.map((att) => (
                    <div key={att.id} className="relative">
                      <img
                        src={convertFileSrc(att.absPath)}
                        alt="附件"
                        onClick={() => openLightbox(convertFileSrc(att.absPath))}
                        className="h-20 w-24 cursor-pointer rounded-lg border border-hairline object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setDraftAttachments((prev) => prev.filter((a) => a.id !== att.id))
                        }
                        className="absolute -right-1.5 -top-1.5 rounded-full bg-dangerink p-0.5 text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 py-1 text-xs text-ink-muted hover:text-ink">
                    <ImagePlus className="h-3.5 w-3.5" />
                    添加图片
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadFile(f);
                        e.currentTarget.value = "";
                      }}
                    />
                  </label>
                  <select
                    value={draftSectionId}
                    onChange={(e) => setDraftSectionId(e.target.value)}
                    className="rounded-lg border border-hairline bg-surface px-2 py-1 text-xs text-ink-muted"
                  >
                    <option value="">不选板块</option>
                    {sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleCreateNote()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sage px-4 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  记下来
                </button>
              </div>
            </PaperCard>

            {/* Search & Filter Bar */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-muted" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索速记内容..."
                  className="w-full rounded-xl border border-hairline bg-surface py-2 pl-8 pr-3 text-xs text-ink focus:border-terracotta focus:outline-none"
                />
              </div>
              <select
                value={filterSection}
                onChange={(e) => setFilterSection(e.target.value)}
                className="rounded-xl border border-hairline bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="">全部板块</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            {filteredNotes.length === 0 ? (
              <EmptyPaper
                title="还没有匹配的速记"
                subtitle="平时看论文、看漫画、背句子时的零星灵感都可以顺手记在这里，支持直接粘贴图片。"
              />
            ) : (
              <div className="space-y-3">
                {filteredNotes.map((note) => {
                  const sec = note.sectionId ? secById.get(note.sectionId) : null;
                  const isEditing = editingNoteId === note.id;
                  return (
                    <PaperCard key={note.id} className="group space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums">{formatDateTimeShort(note.createdAt, settings.timezone)}</span>
                          {sec && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-subtle px-2 py-0.5 text-ink">
                              <SectionDot color={sec.color} size={6} />
                              {sec.name}
                            </span>
                          )}
                          {note.nextReviewDate && !note.reviewMuted && (
                            <span className="text-sage">下次重温 {note.nextReviewDate}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(note.id);
                              setEditDraft(note.contentMd);
                            }}
                            className="rounded p-1 hover:bg-subtle hover:text-ink"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void dataClient.deleteQuickNote(note.id).then(refreshNotesAndReview)
                            }
                            className="rounded p-1 hover:bg-dangerink-soft hover:text-dangerink"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={4}
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            className="w-full rounded-lg border border-hairline bg-canvas/70 p-2.5 text-sm text-ink"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingNoteId(null)}
                              className="rounded-lg border border-hairline px-3 py-1 text-xs text-ink-muted"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveEdit(note)}
                              className="rounded-lg bg-sage px-3 py-1 text-xs font-medium text-white"
                            >
                              保存
                            </button>
                          </div>
                        </div>
                      ) : (
                        <MarkdownView content={note.contentMd} />
                      )}

                      {note.attachmentIds.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {note.attachmentIds.map((attId) => {
                            const info = attachmentsMap[attId];
                            if (!info) return null;
                            const src = convertFileSrc(info.absPath);
                            return (
                              <img
                                key={attId}
                                src={src}
                                alt="速记图片"
                                onClick={() => openLightbox(src)}
                                className="max-h-40 max-w-[220px] cursor-zoom-in rounded-lg border border-hairline object-cover transition-transform hover:scale-[1.02]"
                              />
                            );
                          })}
                        </div>
                      )}
                    </PaperCard>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right 4 cols: Due Ebbinghaus Queue */}
          <div className="lg:col-span-4">
            <PaperCard className="sticky top-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 font-serif text-sm font-semibold text-ink">
                  <BookOpen className="h-4 w-4 text-sage" />
                  今日待温习 ({ebbinghaus.length})
                </h3>
              </div>
              {ebbinghaus.length === 0 ? (
                <p className="text-xs text-ink-muted">今日艾宾浩斯队列已全部温习完毕。</p>
              ) : (
                <div className="space-y-2.5">
                  {ebbinghaus.map((item) => (
                    <div
                      key={`${item.kind}:${item.id}`}
                      className="rounded-xl border border-hairline bg-canvas/60 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <StampBadge tone="amber">{item.stageLabel}</StampBadge>
                        {item.kind === "note" && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                void dataClient
                                  .advanceNoteReview(item.id, false)
                                  .then(refreshNotesAndReview)
                              }
                              className="inline-flex items-center gap-0.5 rounded bg-sage-soft px-2 py-0.5 text-sage hover:bg-sage hover:text-white"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              已看
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void dataClient
                                  .advanceNoteReview(item.id, true)
                                  .then(refreshNotesAndReview)
                              }
                              className="rounded p-1 text-ink-muted hover:text-ink"
                              title="不再推送"
                            >
                              <EyeOff className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                      <MarkdownView content={item.contentMd} className="text-xs" />
                    </div>
                  ))}
                </div>
              )}
            </PaperCard>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {journals.length === 0 ? (
            <EmptyPaper
              title="还没有每日小结归档"
              subtitle="晚上在「今日手账」底部点一下自动生成草稿并保存，就会按日期沉淀在这里。"
            />
          ) : (
            journals.map((j) => (
              <PaperCard key={j.id} className="space-y-2">
                <div className="flex items-center justify-between text-xs text-ink-muted">
                  <strong className="font-serif text-sm text-ink">{j.entryDate}</strong>
                  {j.aiAssisted && <StampBadge tone="terracotta">AI 辅助润色</StampBadge>}
                </div>
                <MarkdownView content={j.contentMd} />
              </PaperCard>
            ))
          )}
        </div>
      )}
    </div>
  );
}
