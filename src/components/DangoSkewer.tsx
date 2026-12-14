import { motion } from "framer-motion";
import type { TaskItem } from "../types";

const BALL_COLORS = ["var(--dango-pink)", "var(--dango-white)", "var(--dango-green)"];

/**
 * 三色团子: today's (max three) core tasks as dango on a skewer.
 * A ball fills in when its task is done; empty slots stay as dashed outlines.
 */
export function DangoSkewer({ core, size = 150 }: { core: TaskItem[]; size?: number }) {
  // finished ones slide to the top, so the skewer fills pink → white → green
  const ordered = [...core].sort((a, b) => Number(b.status === "done") - Number(a.status === "done"));
  const slots = [0, 1, 2].map((i) => ordered[i] ?? null);
  const done = core.filter((t) => t.status === "done").length;
  const label = core.length === 0 ? "今天还没有主线" : `主线 ${done}/${core.length}`;
  return (
    <div className="flex flex-col items-center gap-1" role="img" aria-label={label}>
      <svg viewBox="0 0 64 150" width={size * 0.43} height={size}>
        <line x1="32" y1="4" x2="32" y2="146" stroke="#c9a46a" strokeWidth="4" strokeLinecap="round" />
        {slots.map((task, i) => {
          const cy = 26 + i * 40;
          const filled = task?.status === "done";
          return (
            <g key={i}>
              <title>{task ? `${task.title}${filled ? "（已完成）" : ""}` : "空位：今天没有更多主线"}</title>
              {filled ? (
                <motion.circle
                  key={`${task?.id}-done`}
                  cx="32"
                  cy={cy}
                  r="18"
                  fill={BALL_COLORS[i]}
                  stroke="var(--ink-primary)"
                  strokeOpacity="0.8"
                  strokeWidth="2.4"
                  initial={{ scale: 0.4 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 420, damping: 12 }}
                  style={{ transformOrigin: `32px ${cy}px` }}
                />
              ) : (
                <circle
                  cx="32"
                  cy={cy}
                  r="18"
                  fill={task ? "var(--bg-surface)" : "transparent"}
                  stroke="var(--ink-muted)"
                  strokeOpacity={task ? 0.6 : 0.3}
                  strokeWidth="2"
                  strokeDasharray={task ? "0" : "4 4"}
                />
              )}
              {filled && <ellipse cx="25" cy={cy - 7} rx="4.5" ry="2.6" fill="#fff" opacity="0.8" />}
            </g>
          );
        })}
      </svg>
      <span className="font-round text-xs font-semibold text-ink-muted num">{label}</span>
    </div>
  );
}
