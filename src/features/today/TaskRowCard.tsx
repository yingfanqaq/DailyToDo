import { useState } from "react";
import {
  ArrowRightCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Coins,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  X
} from "lucide-react";
import { dataClient } from "../../api/tauriTransport";
import { useAppStore } from "../../stores/useAppStore";
import type { PlaybookStep, Section, TaskItem } from "../../types";
import { addDaysYmd, formatCoins, formatMinutes } from "../../utils/format";

interface TaskRowCardProps {
  task: TaskItem;
  sections: Section[];
  compact?: boolean;
  onChanged: () => Promise<void>;
}

export function TaskRowCard({ task, sections, compact = false, onChanged }: TaskRowCardProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const setCoinBalance = useAppStore((s) => s.setCoinBalance);

  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);
  const [draftSectionId, setDraftSectionId] = useState(task.sectionId);
  const [draftTier, setDraftTier] = useState(task.tier);
  const [draftEst, setDraftEst] = useState(String(task.estMinutes));
  const [draftPoints, setDraftPoints] = useState(String(task.points));
  const [draftNote, setDraftNote] = useState(task.note ?? "");
  const [draftSteps, setDraftSteps] = useState<PlaybookStep[]>(task.steps);
  const [newStepTitle, setNewStepTitle] = useState("");
  const [newStepMins, setNewStepMins] = useState("");

  const isDone = task.status === "done";
  const doneSteps = task.steps.filter((s) => s.done).length;

  const openEdit = () => {
    setDraftTitle(task.title);
    setDraftSectionId(task.sectionId);
    setDraftTier(task.tier);
    setDraftEst(String(task.estMinutes));
    setDraftPoints(String(task.points));
    setDraftNote(task.note ?? "");
    setDraftSteps(task.steps);
    setEditing(true);
  };

  const handleToggleDone = async () => {
    try {
      const nextDone = !isDone;
      const res = await dataClient.toggleTaskComplete(task.id, nextDone);
      setCoinBalance(res.coinBalance);
      await onChanged();
      if (nextDone) {
        const extras: string[] = [];
        if (res.awardedPoints > 0) extras.push(`+${formatCoins(res.awardedPoints)} 金币`);
        if (res.mitBonusAwarded > 0) extras.push(`主线全勤 +${formatCoins(res.mitBonusAwarded)}`);
        if (res.mitStakeRefunded > 0) extras.push(`退还押注 +${formatCoins(res.mitStakeRefunded)}`);
        pushToast({
          tone: "success",
          message: `已完成「${task.title}」${extras.length ? `（${extras.join(" · ")}）` : ""}`,
          undoLabel: "撤销",
          onUndo: async () => {
            await dataClient.toggleTaskComplete(task.id, false);
            await onChanged();
          }
        });
      }
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleToggleStep = async (step: PlaybookStep) => {
    try {
      await dataClient.toggleTaskStep(task.id, step.id, !step.done);
      await onChanged();
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveEdit = async () => {
    if (!draftTitle.trim()) return;
    try {
      await dataClient.upsertTask({
        id: task.id,
        planDate: task.planDate,
        goalId: task.goalId,
        sectionId: draftSectionId,
        tier: draftTier,
        title: draftTitle.trim(),
        estMinutes: Math.max(1, Number(draftEst) || 30),
        points: Math.max(0, Number(draftPoints) || 0),
        steps: draftSteps,
        note: draftNote.trim() || null,
        sortOrder: task.sortOrder
      });
      setEditing(false);
      await onChanged();
      pushToast({ tone: "info", message: "任务已更新" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSyncStepsBack = async () => {
    try {
      await dataClient.syncTaskStepsToGoal(task.id);
      await useAppStore.getState().refreshGoalsAndSections();
      pushToast({ tone: "success", message: "已将这套步骤同步更新到目标方法模板" });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleMoveTomorrow = async () => {
    try {
      const tomorrow = addDaysYmd(task.planDate, 1);
      await dataClient.deferOrDropTask(task.id, "move_to_date", tomorrow, "手动移至明天");
      await onChanged();
      pushToast({ tone: "info", message: `已移至 ${tomorrow}` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDelete = async () => {
    try {
      await dataClient.deleteTask(task.id);
      await onChanged();
      pushToast({ tone: "info", message: `已移除「${task.title}」` });
    } catch (err) {
      pushToast({ tone: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  if (editing) {
    return (
      <div className="rounded-xl border border-terracotta/40 bg-subtle/60 p-3.5 space-y-3">
        <div className="flex flex-wrap gap-2">
          <input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder="具体任务名称"
            className="flex-1 min-w-[200px] rounded-lg border border-hairline bg-surface px-3 py-1.5 text-sm text-ink focus:border-terracotta focus:outline-none"
            autoFocus
          />
          <select
            value={draftSectionId}
            onChange={(e) => setDraftSectionId(e.target.value)}
            className="rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setDraftTier(draftTier === "core" ? "bonus" : "core")}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              draftTier === "core"
                ? "border-terracotta/50 bg-terracotta-soft text-terracotta"
                : "border-hairline bg-surface text-ink-muted"
            }`}
          >
            <Star className="h-3.5 w-3.5" fill={draftTier === "core" ? "currentColor" : "none"} />
            {draftTier === "core" ? "今日主线" : "余力加分"}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 text-ink-muted">
            预计(分钟)
            <input
              type="number"
              min={1}
              value={draftEst}
              onChange={(e) => setDraftEst(e.target.value)}
              className="w-16 rounded-md border border-hairline bg-surface px-2 py-1 text-ink tabular-nums"
            />
          </label>
          <label className="flex items-center gap-1.5 text-ink-muted">
            金币
            <input
              type="number"
              min={0}
              step="1"
              value={draftPoints}
              onChange={(e) => setDraftPoints(e.target.value)}
              className="w-16 rounded-md border border-hairline bg-surface px-2 py-1 text-ink tabular-nums"
            />
          </label>
          <input
            value={draftNote}
            onChange={(e) => setDraftNote(e.target.value)}
            placeholder="可选心得 / 备注..."
            className="flex-1 min-w-[160px] rounded-md border border-hairline bg-surface px-2.5 py-1 text-ink"
          />
        </div>

        {/* Inline editable Playbook steps */}
        <div className="space-y-1.5 rounded-lg border border-hairline bg-surface/70 p-2.5">
          <div className="text-xs font-medium text-ink-muted">执行步骤（可选，方法论型任务适用）</div>
          {draftSteps.map((st, idx) => (
            <div key={st.id} className="flex items-center gap-1.5 text-xs">
              <span className="w-4 text-ink-muted tabular-nums">{idx + 1}.</span>
              <input
                value={st.title}
                onChange={(e) =>
                  setDraftSteps((prev) =>
                    prev.map((item) => (item.id === st.id ? { ...item, title: e.target.value } : item))
                  )
                }
                className="flex-1 rounded border border-hairline bg-surface px-2 py-1 text-ink"
              />
              <input
                type="number"
                placeholder="分钟"
                value={st.estMinutes ?? ""}
                onChange={(e) =>
                  setDraftSteps((prev) =>
                    prev.map((item) =>
                      item.id === st.id
                        ? { ...item, estMinutes: e.target.value ? Number(e.target.value) : null }
                        : item
                    )
                  )
                }
                className="w-14 rounded border border-hairline bg-surface px-1.5 py-1 text-ink tabular-nums"
              />
              <button
                type="button"
                onClick={() => setDraftSteps((prev) => prev.filter((item) => item.id !== st.id))}
                className="p-1 text-ink-muted hover:text-dangerink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <div className="flex items-center gap-1.5 pt-1">
            <input
              value={newStepTitle}
              onChange={(e) => setNewStepTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newStepTitle.trim()) {
                  e.preventDefault();
                  setDraftSteps((prev) => [
                    ...prev,
                    {
                      id: `tmp-${Date.now()}`,
                      title: newStepTitle.trim(),
                      estMinutes: newStepMins ? Number(newStepMins) : null,
                      done: false
                    }
                  ]);
                  setNewStepTitle("");
                  setNewStepMins("");
                }
              }}
              placeholder="新增步骤（回车添加）..."
              className="flex-1 rounded border border-hairline bg-surface px-2 py-1 text-xs text-ink"
            />
            <input
              type="number"
              value={newStepMins}
              onChange={(e) => setNewStepMins(e.target.value)}
              placeholder="分钟"
              className="w-14 rounded border border-hairline bg-surface px-1.5 py-1 text-xs text-ink"
            />
            <button
              type="button"
              onClick={() => {
                if (!newStepTitle.trim()) return;
                setDraftSteps((prev) => [
                  ...prev,
                  {
                    id: `tmp-${Date.now()}`,
                    title: newStepTitle.trim(),
                    estMinutes: newStepMins ? Number(newStepMins) : null,
                    done: false
                  }
                ]);
                setNewStepTitle("");
                setNewStepMins("");
              }}
              className="rounded border border-hairline bg-subtle px-2 py-1 text-xs text-ink hover:bg-hairline"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="rounded-lg border border-hairline bg-surface px-3 py-1 text-xs text-ink-muted hover:text-ink"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void handleSaveEdit()}
            className="rounded-lg bg-sage px-3.5 py-1 text-xs font-medium text-white hover:opacity-90"
          >
            保存修改
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`group rounded-xl border transition-colors ${
        isDone
          ? "border-hairline/70 bg-subtle/40"
          : task.tier === "core"
            ? "border-terracotta/30 bg-surface hover:border-terracotta/55"
            : "border-hairline bg-surface hover:border-ink-muted/40"
      } ${compact ? "px-2.5 py-2" : "px-3.5 py-2.5"}`}
    >
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          onClick={() => void handleToggleDone()}
          aria-label={isDone ? "取消完成" : "标记完成"}
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-all ${
            isDone
              ? "border-sage bg-sage text-white"
              : task.tier === "core"
                ? "border-terracotta/70 bg-terracotta-soft/40 hover:bg-terracotta-soft"
                : "border-ink-muted/50 bg-surface hover:border-sage"
          }`}
        >
          {isDone && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            {task.tier === "core" && (
              <Star
                className="h-3.5 w-3.5 shrink-0 text-terracotta"
                fill="currentColor"
                aria-label="今日主线"
              />
            )}
            <span
              className={`text-sm leading-snug ${
                isDone ? "line-through text-ink-muted" : "font-medium text-ink"
              }`}
            >
              {task.title}
            </span>
            {task.steps.length > 0 && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="inline-flex items-center gap-0.5 rounded-full bg-subtle px-2 py-0.5 text-[11px] text-ink-muted hover:text-ink tabular-nums"
              >
                {expanded ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
                步骤 {doneSteps}/{task.steps.length}
              </button>
            )}
          </div>

          {!compact && (
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-ink-muted tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {formatMinutes(task.estMinutes)}
              </span>
              <span className="inline-flex items-center gap-1 text-amberink">
                <Coins className="h-3 w-3" />+{formatCoins(task.points)}
              </span>
              {task.note && <span className="truncate max-w-[260px] italic">“{task.note}”</span>}
            </div>
          )}
        </div>

        {!compact && (
          <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
            <button
              type="button"
              onClick={openEdit}
              title="原地编辑"
              className="rounded-md p-1.5 text-ink-muted hover:bg-subtle hover:text-ink"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            {!isDone && (
              <button
                type="button"
                onClick={() => void handleMoveTomorrow()}
                title="移到明天"
                className="rounded-md p-1.5 text-ink-muted hover:bg-subtle hover:text-ink"
              >
                <ArrowRightCircle className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleDelete()}
              title="删除"
              className="rounded-md p-1.5 text-ink-muted hover:bg-dangerink-soft hover:text-dangerink"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Expandable Playbook Checklist */}
      {expanded && task.steps.length > 0 && (
        <div className="mt-2.5 ml-7 space-y-1.5 border-l-2 border-hairline pl-3">
          {task.steps.map((step) => (
            <label
              key={step.id}
              className="flex cursor-pointer items-center justify-between gap-2 text-xs text-ink hover:text-sage"
            >
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={step.done}
                  onChange={() => void handleToggleStep(step)}
                  className="h-3.5 w-3.5 rounded accent-sage"
                />
                <span className={step.done ? "line-through text-ink-muted" : ""}>{step.title}</span>
              </span>
              {step.estMinutes && (
                <span className="text-[11px] text-ink-muted tabular-nums">{step.estMinutes}m</span>
              )}
            </label>
          ))}
          {task.goalId && !compact && (
            <button
              type="button"
              onClick={() => void handleSyncStepsBack()}
              className="mt-1 inline-flex items-center gap-1 text-[11px] text-ink-muted hover:text-terracotta"
            >
              <RefreshCw className="h-3 w-3" />
              同步这套步骤回目标方法模板
            </button>
          )}
        </div>
      )}
    </div>
  );
}
