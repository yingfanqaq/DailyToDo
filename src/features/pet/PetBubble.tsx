import type { ReactNode } from "react";
import { motion, type MotionValue, useTransform } from "framer-motion";
import { EyeOff, Home, Moon, X, ZoomIn, ZoomOut } from "lucide-react";
import { type Figure, girlOf } from "../../components/duo/cast";
import { type Who, parseRuby } from "../../components/duo/lines";
import { useCouple } from "../../components/duo/useOutfit";
import { useAppStore } from "../../stores/useAppStore";
import type { PetChoice } from "./petBrain";
import { type PetLayout } from "./petLayout";

/** Keep the tail aimed at the speaker and hide it when the bubble moves below them. */
export function PetBubble({ layout, children }: { layout: MotionValue<PetLayout>; children: ReactNode }) {
  const maxHeight = useTransform(layout, (p) => p.bubbleMaxH);
  const left = useTransform(layout, (p) => (p.tailX ?? 0) - 7);
  const display = useTransform(layout, (p) => p.tailX === null ? "none" : "block");
  return (
    <div className="pet-bubble">
      <motion.div className="overflow-y-auto px-4 py-3" style={{ maxHeight }}>
        {children}
      </motion.div>
      <motion.span aria-hidden className="pet-bubble-tail" style={{ left, display }} />
    </div>
  );
}

/** Who asks, a few words of Japanese, the question, and answers to tap. */
export function PetAsk({ who, ja, text, choices, onChoose }: { who: Who; ja: string; text: string; choices: PetChoice[]; onChoose: (choice: PetChoice) => void }) {
  const couple = useCouple();
  return (
    <div aria-live="polite">
      <p className="flex items-baseline gap-2 pr-44">
        <span className={`shrink-0 font-round text-xs font-bold ${who === "mimi" ? "text-terracotta" : "text-sage"}`}>{girlOf(couple, who).name}</span>
        <span lang="ja" className="duo-line text-sm text-ink-muted">
          {parseRuby(ja).map((part, i) =>
            part.reading ? (
              <ruby key={i}>
                {part.text}
                <rt>{part.reading}</rt>
              </ruby>
            ) : (
              <span key={i}>{part.text}</span>
            )
          )}
        </span>
      </p>
      <p className="mt-0.5 text-sm leading-relaxed text-ink">{text}</p>
      {choices.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {choices.map((c, i) => (
            <button
              key={c.label}
              type="button"
              onClick={() => onChoose(c)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition active:scale-95 ${i === 0 ? "bg-sage text-white hover:brightness-105" : "bg-subtle text-ink hover:bg-sage-soft"}`}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Window-level controls in the corner of the open bubble. */
export function PetTools({ onHome, other, onFigure, onZoomOut, onZoomIn, onQuiet, onHide, onClose }: {
  onHome: () => void;
  /** The figure she could change into, if there is one. */
  other?: Figure;
  onFigure: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onQuiet: () => void;
  onHide: () => void;
  onClose: () => void;
}) {
  const tools = [
    { label: "缩小宠物", icon: ZoomOut, run: onZoomOut },
    { label: "放大宠物", icon: ZoomIn, run: onZoomIn },
    { label: "打开 DailyTodo", icon: Home, run: onHome },
    { label: "安静一小时", icon: Moon, run: onQuiet },
    { label: "隐藏桌面宠物（可在侧边栏或设置里重新显示）", icon: EyeOff, run: onHide },
    { label: "关闭", icon: X, run: onClose }
  ];
  return (
    <div className="absolute right-2 top-2 flex gap-0.5">
      {other && (
        <button type="button" aria-label={`换成 ${other.toUpperCase()} 形象`} title={`换成 ${other.toUpperCase()} 形象`} onClick={onFigure} className="rounded-full px-1.5 font-round text-[11px] font-bold text-lavender hover:bg-subtle">
          {other.toUpperCase()}
        </button>
      )}
      {tools.map(({ label, icon: Icon, run }) => (
        <button key={label} type="button" aria-label={label} title={label} onClick={run} className="rounded-full p-1.5 text-ink-muted hover:bg-subtle hover:text-ink">
          <Icon className="h-3.5 w-3.5" />
        </button>
      ))}
    </div>
  );
}

/** The latest message of the app (what was done, with undo), since there is no room for a stack. */
export function PetNote() {
  const toast = useAppStore((s) => s.toasts[s.toasts.length - 1]);
  const dismiss = useAppStore((s) => s.dismissToast);
  if (!toast) return null;
  const act = (run?: () => void | Promise<void>) => () => {
    void run?.();
    dismiss(toast.id);
  };
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className={`min-w-0 flex-1 leading-relaxed ${toast.tone === "error" ? "text-dangerink" : toast.tone === "success" ? "text-sage" : "text-ink"}`}>{toast.message}</span>
      {toast.onUndo && (
        <button type="button" onClick={act(toast.onUndo)} className="shrink-0 rounded-full bg-subtle px-2.5 py-1 font-medium text-ink hover:bg-hairline">
          {toast.undoLabel ?? "撤销"}
        </button>
      )}
      {toast.onAction && (
        <button type="button" onClick={act(toast.onAction)} className="shrink-0 rounded-full bg-subtle px-2.5 py-1 font-medium text-ink hover:bg-hairline">
          {toast.actionLabel}
        </button>
      )}
    </div>
  );
}
