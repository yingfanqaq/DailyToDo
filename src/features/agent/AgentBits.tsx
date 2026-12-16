import { motion } from "framer-motion";
import { Brain, Check, Loader2, RotateCcw, Wrench, X } from "lucide-react";
import type { AgentRunRecord } from "../../types";
import type { LiveStep } from "../../stores/useAppStore";
import { MarkdownView } from "../../components/PaperUI";

/** Human names for tools, shown while the agent works. */
export const TOOL_LABELS: Record<string, string> = {
  get_day: "翻看计划",
  list_routines: "查看常规计划",
  get_routine_detail: "查看常规详情",
  get_week_budget: "核对本周预算",
  get_history: "回看最近记录",
  search_tasks: "搜索任务",
  list_reviews: "查看复习卡",
  list_time_logs: "查询时间记录",
  list_habits: "查看习惯记录",
  get_recent_notes_and_journals: "查阅速记与日记",
  get_recent_chats: "回看历史对话",
  preview_day_plan: "预演排程",
  search_memory: "翻翻记忆",
  run_subagent: "委派子任务",
  ask_checkin: "发起确认",
  complete_task: "标记完成",
  uncomplete_task: "撤回完成",
  log_time: "记录投入时间",
  delete_time_log: "删除时间记录",
  add_task: "新增任务",
  update_task: "修改任务",
  delete_task: "删除任务",
  move_or_drop_task: "挪动任务",
  apply_day_plan: "重新排今天",
  upsert_routine: "调整常规计划",
  pause_routine: "暂停 / 恢复常规",
  set_week_target: "调整本周目标",
  set_curriculum_position: "调整课程进度",
  add_review: "新建复习卡",
  rate_review: "记录复习效果",
  set_day_feeling: "记录体感",
  create_quick_note: "写入速记",
  remember: "更新记忆",
  forget: "删除记忆",
  update_agent_state: "更新人格 / 备忘"
};

export function LiveSteps({ steps, running }: { steps: LiveStep[]; running: boolean }) {
  if (steps.length === 0 && !running) return null;
  return (
    <ul className="space-y-1.5">
      {steps.map((s) => (
        <motion.li
          key={s.id}
          initial={{ opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          className="flex items-start gap-2 text-xs text-ink-muted"
        >
          {s.kind === "thinking" ? (
            <Brain className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lavender" />
          ) : s.kind === "tool" ? (
            !s.done ? (
              <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-sage" />
            ) : s.ok === false ? (
              <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dangerink" />
            ) : (
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sage" />
            )
          ) : (
            <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" />
          )}
          <span className="min-w-0 break-words">
            {s.kind === "thinking" ? (
              <details>
                <summary className="cursor-pointer select-none">想了想…</summary>
                <span className="mt-1 block whitespace-pre-wrap text-[11px] leading-relaxed opacity-80">{s.text}</span>
              </details>
            ) : s.kind === "tool" ? (
              s.done ? s.text : `${TOOL_LABELS[s.name ?? ""] ?? s.name}…`
            ) : (
              s.text
            )}
          </span>
        </motion.li>
      ))}
      {running && steps.every((s) => s.done) && (
        <li className="flex items-center gap-2 text-xs text-ink-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-sage" />
          思考中
        </li>
      )}
    </ul>
  );
}

/** What a finished run changed, with the undo button. */
export function RunChanges({ run, onUndo }: { run: AgentRunRecord; onUndo: (id: string) => void }) {
  const changes = run.actions.filter((a) => a.ok);
  const failures = run.actions.filter((a) => !a.ok);
  if (changes.length === 0 && failures.length === 0) return null;
  return (
    <div className="mt-2 rounded-row border border-hairline bg-subtle/50 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink">
          {run.status === "undone" ? "这些改动已撤销" : `改动了 ${changes.length} 处`}
        </span>
        {run.undoable && run.status !== "undone" && changes.length > 0 && (
          <button
            type="button"
            onClick={() => onUndo(run.id)}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-ink-muted hover:bg-surface hover:text-ink"
          >
            <RotateCcw className="h-3 w-3" />
            全部撤销
          </button>
        )}
      </div>
      <ul className={`mt-1 space-y-0.5 text-xs ${run.status === "undone" ? "text-ink-muted line-through" : "text-ink"}`}>
        {changes.map((a, i) => (
          <li key={i}>{a.summary}</li>
        ))}
        {failures.map((a, i) => (
          <li key={`f${i}`} className="text-dangerink no-underline">
            {a.summary}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AssistantBubble({ text }: { text: string }) {
  return <MarkdownView content={text} className="text-[0.95rem]" />;
}
