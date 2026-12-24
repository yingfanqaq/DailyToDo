import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { X } from "lucide-react";
import { type ToastItem, useAppStore } from "../stores/useAppStore";
import { CodeBlock } from "./CodeBlock";

export function PaperCard({
  children,
  className = ""
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`paper-card p-4 ${className}`}>{children}</div>;
}

export function SectionDot({ color, size = 8 }: { color: string; size?: number }) {
  return (
    <span
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, backgroundColor: color }}
    />
  );
}

export function StampBadge({
  children,
  tone = "muted",
  className = ""
}: {
  children: React.ReactNode;
  tone?: "sage" | "terracotta" | "amber" | "danger" | "muted";
  className?: string;
}) {
  const toneStyles: Record<string, string> = {
    sage: "text-sage bg-sage-soft border-sage/30",
    terracotta: "text-terracotta bg-terracotta-soft border-terracotta/30",
    amber: "text-amberink bg-amberink-soft border-amberink/30",
    danger: "text-dangerink bg-dangerink-soft border-dangerink/30",
    muted: "text-ink-muted bg-subtle border-hairline"
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneStyles[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function MarkdownView({
  content,
  className = ""
}: {
  content: string;
  className?: string;
}) {
  return (
    <div className={`journal-prose text-sm text-ink break-words ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({ children }) {
            return <>{children}</>;
          },
          code({ className: codeClass, children, ...rest }) {
            const match = /language-([\w+-]+)/.exec(codeClass || "");
            const text = String(children ?? "");
            const isBlock = Boolean(match) || text.includes("\n");
            if (isBlock) {
              return <CodeBlock code={text} language={match?.[1]} />;
            }
            return (
              <code
                className="rounded bg-subtle px-1 py-0.5 font-mono text-[0.85em] text-ink"
                {...rest}
              >
                {children}
              </code>
            );
          }
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export function EmptyPaper({
  title,
  subtitle,
  action
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-hairline bg-subtle/40 px-6 py-10 text-center">
      <p className="font-serif text-base font-medium text-ink">{title}</p>
      {subtitle && <p className="mt-1 max-w-md text-xs text-ink-muted">{subtitle}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ToastStack({
  toasts,
  onDismiss,
  raised = false
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  /** Something else sits in the corner: stay above it. */
  raised?: boolean;
}) {
  const timing = useAppStore((s) => s.timer !== null);
  return (
    <div className={`pointer-events-none fixed right-4 z-50 flex max-w-sm flex-col gap-2 ${timing ? "bottom-36" : "bottom-20"} ${raised || timing ? "md:bottom-24" : "md:bottom-4"}`}>
      <AnimatePresence initial={false}>
      {toasts.map((t) => {
        const tone =
          t.tone === "error"
            ? "border-dangerink/40 bg-surface text-dangerink"
            : t.tone === "success"
              ? "border-sage/40 bg-surface text-sage"
              : "border-hairline bg-surface text-ink";
        return (
          <motion.div
            key={t.id}
            layout="position"
            initial={{ opacity: 0, x: 40, scale: 0.95 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40 }}
            transition={{ type: "spring", stiffness: 460, damping: 34 }}
            className={`pointer-events-auto flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm shadow-float ${tone}`}
          >
            <span className="leading-snug">{t.message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {t.onUndo && (
                <button
                  type="button"
                  onClick={() => {
                    void t.onUndo?.();
                    onDismiss(t.id);
                  }}
                  className="rounded-md bg-subtle px-2 py-0.5 text-xs font-medium text-ink hover:bg-hairline"
                >
                  {t.undoLabel ?? "撤销"}
                </button>
              )}
              {t.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    t.onAction?.();
                    onDismiss(t.id);
                  }}
                  className="rounded-md bg-subtle px-2 py-0.5 text-xs font-medium text-ink hover:bg-hairline"
                >
                  {t.actionLabel ?? "查看"}
                </button>
              )}
              <button
                type="button"
                onClick={() => onDismiss(t.id)}
                className="text-ink-muted hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        );
      })}
      </AnimatePresence>
    </div>
  );
}

export function LightboxModal({
  src,
  onClose
}: {
  src: string | null;
  onClose: () => void;
}) {
  if (!src) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute right-5 top-5 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
      >
        <X className="h-5 w-5" />
      </button>
      <img
        src={src}
        alt="附件预览"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[88vh] max-w-[90vw] rounded-xl object-contain shadow-2xl"
      />
    </div>
  );
}
