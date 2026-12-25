import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRightCircle,
  Check,
  ChevronDown,
  ClipboardCopy,
  Clock,
  MoreHorizontal,
  Pencil,
  Play,
  Repeat,
  Trash2,
  X
} from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { MarkdownView } from "../../components/PaperUI";
import { useDismiss } from "../../hooks/useDismiss";
import { useAppStore } from "../../stores/useAppStore";
import type { ReviewRating, Section, TaskItem, TaskSlot, TaskTier } from "../../types";
import { copyText } from "../../utils/clipboard";
import { addDaysYmd, formatMinutes } from "../../utils/format";
import { useShallow } from "zustand/react/shallow";

interface TaskRowProps {
  task: TaskItem;
  sections: Section[];
  compact?: boolean;
  /** The day being viewed (for multi-day progress). */
  viewDate?: string;
  /** Changes when the list is reordered: rows glide then, not whenever the page above them grows. */
  order?: string;
  onChanged: () => Promise<void>;
}

const RATINGS: Array<{ key: ReviewRating; label: string; tone: string }> = [
  { key: "again", label: "忘了", tone: "bg-dangerink-soft text-dangerink" },
  { key: "hard", label: "模糊", tone: "bg-amberink-soft text-amberink" },
  { key: "good", label: "记得", tone: "bg-sage-soft text-sage" },
  { key: "easy", label: "秒答", tone: "bg-lavender-soft text-lavender" }
];

const TIER_RING: Record<string, string> = {
  core: "border-terracotta",
  review: "border-lavender",
  routine: "border-sage",
  bonus: "border-ink-muted/50"
};
const TIER_FILL: Record<string, string> = {
  core: "bg-terracotta",
  review: "bg-lavender",
  routine: "bg-sage",
  bonus: "bg-ink-muted"
};

function dayIndex(task: TaskItem, viewDate: string): { n: number; total: number } | null {
  if (!task.dueDate) return null;
  const start = new Date(task.planDate).getTime();
  const end = new Date(task.dueDate).getTime();
  const cur = new Date(viewDate).getTime();
  const total = Math.round((end - start) / 86400000) + 1;
  const n = Math.min(total, Math.max(1, Math.round((cur - start) / 86400000) + 1));
  return { n, total };
}

export function TaskRow({ task, sections, compact = false, viewDate, order, onChanged }: TaskRowProps) {
  const { completeTask, startTimer, timer, goals, pushToast, todayDate } = useAppStore(
    useShallow((s) => ({
      completeTask: s.completeTask,
      startTimer: s.startTimer,
      timer: s.timer,
      goals: s.goals,
      pushToast: s.pushToast,
      todayDate: s.todayDate
    }))
  );
  const [expanded, setExpanded] = useState(false);
  const [menu, setMenu] = useState(false);
  const [askActual, setAskActual] = useState(false);
  const [chooseParts, setChooseParts] = useState<"default" | "review" | null>(null);
  const [parts, setParts] = useState(task.meta.partKeys?.length ?? 1);
  const [actual, setActual] = useState(String(task.actualMinutes ?? task.estMinutes));
  const [rating, setRating] = useState(false);
  const [editing, setEditing] = useState(false);
  const checkRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenu(false), []);
  useDismiss(menuRef, menu, closeMenu);

  const isDone = task.status === "done";
  const multipleParts = (task.meta.partKeys?.length ?? 0) > 1;
  const goal = useMemo(() => goals.find((g) => g.id === task.goalId), [goals, task.goalId]);
  const prompts = task.meta.replacementOf ? [] : goal?.spec?.prompts ?? [];
  const progress = viewDate ? dayIndex(task, viewDate) : null;
  const doneSteps = task.steps.filter((s) => s.done).length;
  const timing = timer?.taskId === task.id;

  const origin = () => {
    const r = checkRef.current?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : undefined;
  };

  const toggle = async (actualMinutes?: number) => {
    if (!isDone && multipleParts && actualMinutes === undefined) {
      setChooseParts("default");
      return;
    }
    if (!isDone && task.tier === "review" && task.reviewItemId && actualMinutes === undefined) {
      setRating(true);
      return;
    }
    await completeTask(task, !isDone, { actualMinutes: actualMinutes ?? null, origin: origin(),
      completedParts: multipleParts && !isDone ? parts : undefined });
  };

  const rate = async (r: ReviewRating) => {
    if (!task.reviewItemId) return;
    try {
      const o = origin();
      if (timing && !(await useAppStore.getState().stopTimer(true))) return;
      await dataClient.rateReview(task.reviewItemId, r);
      setRating(false);
      await onChanged();
      useAppStore.getState().celebrate({ kind: "coins", amount: task.points, x: o?.x ?? 0, y: o?.y ?? 0 });
      pushToast({ tone: "success", message: r === "again" ? "没关系，明天再见它一次 🔁" : "复习完成，下次见～" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      setMenu(false);
      await onChanged();
      if (ok) pushToast({ tone: "info", message: ok });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const copyPrompt = async (content: string, label: string) => {
    try {
      await copyText(content);
      pushToast({ tone: "success", message: `已复制提示词「${label}」` });
    } catch {
      pushToast({ tone: "error", message: "复制失败，可以在蓝图里手动复制" });
    }
  };

  const hasDetail = task.steps.length > 0 || Boolean(task.meta?.detail) || Boolean(task.note) || Boolean(task.meta?.reason) || Boolean(task.meta?.content);

  return (
    <motion.div
      layout="position"
      layoutDependency={order}
      transition={{ type: "spring", stiffness: 420, damping: 38 }}
      className={`group rounded-row border transition-colors ${timing ? "border-terracotta/50 bg-surface" : isDone ? "border-transparent bg-subtle/50" : "border-hairline bg-surface hover:border-sage/40"}`}
    >
      <div className={`flex items-start gap-3 ${compact ? "px-2.5 py-2" : "px-3 py-2.5"}`}>
        <motion.button
          ref={checkRef}
          type="button"
          whileTap={{ scale: 0.8 }}
          onClick={() => void toggle()}
          aria-label={isDone ? `撤回完成：${task.title}` : `完成：${task.title}`}
          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${TIER_RING[task.tier] ?? TIER_RING.routine} ${
            isDone ? TIER_FILL[task.tier] ?? TIER_FILL.routine : "bg-transparent hover:bg-subtle"
          }`}
        >
          <AnimatePresence>
            {isDone && (
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: "spring", stiffness: 500, damping: 18 }}>
                <Check className="h-3.5 w-3.5 text-white" strokeWidth={3.2} />
              </motion.span>
            )}
          </AnimatePresence>
        </motion.button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => hasDetail && setExpanded((v) => !v)}
            onDoubleClick={() => setEditing(true)}
            title="双击编辑"
            className="block w-full text-left"
          >
            <span className={`text-[0.95rem] leading-snug transition-colors duration-300 ${isDone ? "text-ink-muted line-through decoration-ink-muted/40" : "text-ink"} ${task.tier === "core" ? "font-semibold" : ""}`}>
              {task.title}
            </span>
          </button>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
            <span className="inline-flex items-center gap-1 font-round num">
              <Clock className="h-3 w-3" />
              {task.actualMinutes != null && task.actualMinutes !== task.estMinutes
                ? `${formatMinutes(task.actualMinutes)} / 预计 ${formatMinutes(task.estMinutes)}`
                : formatMinutes(task.estMinutes)}
            </span>
            {task.slot === "fragment" && <span className="rounded-full bg-ramune-soft px-1.5 py-px text-ramune">碎片时间</span>}
            {task.meta.deferred && !isDone && <span className="text-amberink">{task.meta.deferred}</span>}
            {isDone && task.meta.completedParts && <span>已看 {task.meta.completedParts} 个视频</span>}
            {progress && (
              <span className="rounded-full bg-amberink-soft px-1.5 py-px text-amberink">
                多日 第 {progress.n}/{progress.total} 天
              </span>
            )}
            {task.meta?.lite && <span className="rounded-full bg-lavender-soft px-1.5 py-px text-lavender">轻量版</span>}
            {task.meta?.overdue && <span className="rounded-full bg-dangerink-soft px-1.5 py-px text-dangerink">补上之前的</span>}
            {task.steps.length > 0 && (
              <span className="num">
                步骤 {doneSteps}/{task.steps.length}
              </span>
            )}
            {hasDetail && (
              <button type="button" onClick={() => setExpanded((v) => !v)} className="inline-flex items-center hover:text-ink" aria-label="展开详情">
                <ChevronDown className={`h-3 w-3 transition-transform ${expanded ? "rotate-180" : ""}`} />
              </button>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {!isDone && prompts.length > 0 && (
            <button
              type="button"
              title={`复制提示词：${prompts[0].label}`}
              onClick={() => void copyPrompt(prompts[0].content, prompts[0].label)}
              className="rounded-full p-1.5 text-ink-muted hover:bg-subtle hover:text-ink"
            >
              <ClipboardCopy className="h-4 w-4" />
            </button>
          )}
          {!isDone && (
            <button
              type="button"
              aria-label={`计时：${task.title}`}
              title={timing ? (timer.startedAt ? "正在计时" : "继续计时") : "开始专注计时"}
              disabled={timing && timer.startedAt > 0}
              onClick={() => void startTimer(task)}
              className={`rounded-full p-1.5 ${timing ? "bg-terracotta-soft text-terracotta" : "text-ink-muted hover:bg-subtle hover:text-ink"}`}
            >
              <Play className="h-4 w-4" />
            </button>
          )}
          <div ref={menuRef} className="relative">
            <button type="button" aria-label="更多操作" aria-expanded={menu} onClick={() => setMenu((v) => !v)} className="rounded-full p-1.5 text-ink-muted hover:bg-subtle hover:text-ink">
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {menu && (
              <div className="absolute right-0 z-20 mt-1 w-44 rounded-row border border-hairline bg-surface p-1 text-sm shadow-float">
                {!isDone && (
                  <MenuItem icon={Clock} label="填实际用时并完成" onClick={() => {
                    setActual(String(task.actualMinutes ?? task.estMinutes));
                    setParts(task.meta.partKeys?.length ?? 1);
                    setAskActual(true);
                    setMenu(false);
                  }} />
                )}
                {!isDone && goal && !goal.spec.review.enabled && goal.spec.review.hint && !task.reviewItemId && (
                  <MenuItem icon={Repeat} label="完成并加入复习" onClick={() => {
                    setMenu(false);
                    if (multipleParts) setChooseParts("review");
                    else void completeTask(task, true, { makeReview: true, origin: origin() });
                  }} />
                )}
                {isDone && task.tier !== "review" && (
                  <MenuItem icon={Repeat} label="加入复习" onClick={() => void act(() => dataClient.makeReviewFromTask(task.id), "已加入复习池，明天见 🔁")} />
                )}
                {!isDone && (
                  <MenuItem
                    icon={ArrowRightCircle}
                    label="挪到明天"
                    onClick={() => void act(() => dataClient.deferOrDropTask(task.id, "move_to_date", addDaysYmd(viewDate ?? todayDate, 1), "手动挪到明天"), "挪到明天啦")}
                  />
                )}
                {!isDone && <MenuItem icon={X} label="今天先放下" onClick={() => void act(() => dataClient.deferOrDropTask(task.id, "drop", undefined, "手动放下"), "放下了，不扣分")} />}
                <MenuItem icon={Pencil} label="编辑" onClick={() => { setEditing(true); setMenu(false); }} />
                {!timing && <MenuItem icon={Trash2} label="删除" danger onClick={() => void act(() => dataClient.deleteTask(task.id), "已删除")} />}
              </div>
            )}
          </div>
        </div>
      </div>

      {chooseParts && multipleParts && !isDone && (
        <div className="flex flex-wrap items-center gap-2 border-t border-hairline px-3 py-2 text-xs">
          看完了几个视频？
          {task.meta.partKeys?.map((key, i) => (
            <button key={key} type="button" className="rounded-full bg-sage-soft px-3 py-1 font-semibold text-sage"
              onClick={() => {
                setChooseParts(null);
                void completeTask(task, true, { completedParts: i + 1, makeReview: chooseParts === "review" ? true : null, origin: origin() });
              }}>{i + 1} 个</button>
          ))}
          <button type="button" onClick={() => setChooseParts(null)}>取消</button>
        </div>
      )}

      {rating && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-hairline px-3 py-2">
          <span className="mr-1 text-xs text-ink-muted">这张卡记得怎么样？</span>
          {RATINGS.map((r) => (
            <button key={r.key} type="button" onClick={() => void rate(r.key)} className={`rounded-full px-3 py-1 text-xs font-semibold ${r.tone}`}>
              {r.label}
            </button>
          ))}
          <button type="button" onClick={() => setRating(false)} className="ml-auto text-xs text-ink-muted hover:text-ink">
            取消
          </button>
        </div>
      )}

      {askActual && (
        <form
          className="flex items-center gap-2 border-t border-hairline px-3 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            const m = Number(actual);
            if (m > 0) void toggle(m).then(() => setAskActual(false));
          }}
        >
          <span className="text-xs text-ink-muted">实际用了</span>
          <input
            autoFocus
            inputMode="numeric"
            value={actual}
            onChange={(e) => setActual(e.target.value.replace(/[^\d]/g, ""))}
            className="w-20 rounded-lg border border-hairline bg-canvas px-2 py-1 font-round text-sm num focus:border-sage focus:outline-none"
          />
          <span className="text-xs text-ink-muted">分钟</span>
          {multipleParts && task.meta.partKeys && (
            <select aria-label="看完的视频数" value={parts} onChange={(e) => setParts(Number(e.target.value))}>
              {task.meta.partKeys.map((k, i) => <option key={k} value={i + 1}>{i + 1} 个视频</option>)}
            </select>
          )}
          <button type="submit" className="ml-auto rounded-full bg-sage px-3 py-1 text-xs font-semibold text-white">
            完成
          </button>
          <button type="button" onClick={() => setAskActual(false)} className="text-xs text-ink-muted">
            取消
          </button>
        </form>
      )}

      <AnimatePresence initial={false}>
        {expanded && hasDetail && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="space-y-2 border-t border-hairline px-3 py-2.5 pl-12">
              {task.steps.length > 0 && (
                <ul className="space-y-1">
                  {task.steps.map((s) => (
                    <li key={s.id}>
                      <label className="flex cursor-pointer items-start gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={s.done}
                          onChange={(e) => void act(() => dataClient.toggleTaskStep(task.id, s.id, e.target.checked))}
                          className="mt-1 accent-[var(--accent-sage)]"
                        />
                        <span className={s.done ? "text-ink-muted line-through" : "text-ink"}>
                          {s.title}
                          {s.estMinutes ? <span className="ml-1 text-xs text-ink-muted num">{s.estMinutes}m</span> : null}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              {typeof task.meta?.content === "string" && task.meta.content && <MarkdownView content={task.meta.content} className="text-xs" />}
              {typeof task.meta?.detail === "string" && task.meta.detail && <MarkdownView content={task.meta.detail} className="text-xs text-ink-muted" />}
              {task.note && <p className="text-xs text-ink">📝 {task.note}</p>}
              {prompts.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {prompts.map((p) => (
                    <button key={p.label} type="button" onClick={() => void copyPrompt(p.content, p.label)} className="rounded-full bg-subtle px-2 py-0.5 text-xs text-ink hover:bg-hairline">
                      📋 {p.label}
                    </button>
                  ))}
                </div>
              )}
              {typeof task.meta?.reason === "string" && task.meta.reason && <p className="text-[11px] text-ink-muted">为什么今天有它：{task.meta.reason}</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editing && <TaskEditSheet task={task} sections={sections} onClose={() => setEditing(false)} onSaved={onChanged} />}
      </AnimatePresence>
    </motion.div>
  );
}

function MenuItem({ icon: Icon, label, onClick, danger }: { icon: typeof Clock; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs ${danger ? "text-dangerink hover:bg-dangerink-soft" : "text-ink hover:bg-subtle"}`}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}

export function TaskEditSheet({
  task,
  sections,
  onClose,
  onSaved
}: {
  task: TaskItem;
  sections: Section[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const pushToast = useAppStore((s) => s.pushToast);
  const [title, setTitle] = useState(task.title);
  const [sectionId, setSectionId] = useState(task.sectionId);
  const [tier, setTier] = useState<TaskTier>(task.tier);
  const [est, setEst] = useState(String(task.estMinutes));
  const [planDate, setPlanDate] = useState(task.planDate);
  const [dueDate, setDueDate] = useState(task.dueDate ?? "");
  const [slot, setSlot] = useState<TaskSlot>(task.slot);
  const [note, setNote] = useState(task.note ?? "");

  const save = async () => {
    try {
      await dataClient.upsertTask({
        id: task.id,
        planDate,
        goalId: task.goalId,
        sectionId,
        tier,
        title: title.trim() || task.title,
        estMinutes: Math.max(1, Number(est) || task.estMinutes),
        points: task.points,
        steps: task.steps,
        note: note.trim() || null,
        sortOrder: task.sortOrder,
        dueDate: dueDate || null,
        slot
      });
      await onSaved();
      onClose();
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const field = "w-full rounded-lg border border-hairline bg-canvas px-3 py-1.5 text-sm text-ink focus:border-sage focus:outline-none";
  // Rendered on <body>: inside an animated row, "fixed" would mean fixed to the row.
  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="pt-safe pb-safe fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-3 sm:p-4"
      onClick={onClose}
    >
      <motion.form
        initial={{ y: 14, scale: 0.96 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 8, scale: 0.98 }}
        transition={{ type: "spring", stiffness: 420, damping: 32 }}
        className="paper-card max-h-[88dvh] w-full max-w-md space-y-3 overflow-y-auto p-4 sm:p-5"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h3 className="font-serif text-lg font-bold text-ink">编辑任务</h3>
        <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} className={field} aria-label="标题" />
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-ink-muted">
            板块
            <select value={sectionId} onChange={(e) => setSectionId(e.target.value)} className={field}>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-ink-muted">
            层级
            <select value={tier} onChange={(e) => setTier(e.target.value as TaskTier)} className={field}>
              <option value="core">★ 主线</option>
              <option value="routine">常规</option>
              <option value="bonus">余力</option>
              <option value="review">复习</option>
            </select>
          </label>
          <label className="text-xs text-ink-muted">
            预计分钟
            <input inputMode="numeric" value={est} onChange={(e) => setEst(e.target.value.replace(/[^\d]/g, ""))} className={field} />
          </label>
          <label className="text-xs text-ink-muted">
            时段
            <select value={slot} onChange={(e) => setSlot(e.target.value as TaskSlot)} className={field}>
              <option value="focus">专注时间</option>
              <option value="fragment">碎片时间</option>
            </select>
          </label>
          <label className="text-xs text-ink-muted">
            开始日期
            <input type="date" value={planDate} onChange={(e) => setPlanDate(e.target.value)} className={field} />
          </label>
          <label className="text-xs text-ink-muted">
            多日截止（可选）
            <input type="date" value={dueDate} min={planDate} onChange={(e) => setDueDate(e.target.value)} className={field} />
          </label>
        </div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="备注 / 收获（会出现在复习卡上）" className={field} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-full px-4 py-1.5 text-sm text-ink-muted hover:bg-subtle">
            取消
          </button>
          <button type="submit" className="rounded-full bg-sage px-4 py-1.5 text-sm font-semibold text-white">
            保存
          </button>
        </div>
      </motion.form>
    </motion.div>,
    document.body
  );
}

/** v2 name kept for the overlay card. */
export const TaskRowCard = TaskRow;
