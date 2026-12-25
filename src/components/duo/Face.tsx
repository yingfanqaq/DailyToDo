import { useEffect, useMemo, useRef } from "react";
import { girlOf } from "./cast";
import { partsOf } from "./features";
import type { Who } from "./lines";
import { OwnFace } from "./OwnFace";

/** What a face can show; the scene maps moods and reactions onto these. */
export type Expression = "smile" | "beam" | "joy" | "calm" | "soft" | "worried" | "ponder" | "asleep" | "shy" | "pout" | "sing" | "surprise";

/** Moves with the gaze; `k` is how far, in the drawing's own pixels. */
export const drift = (k: number) => ({ transform: `translate(calc(var(--gx, 0) * ${k}px), calc(var(--gy, 0) * ${k * 0.7}px))` });

/**
 * Blinks at odd moments, sometimes twice. Only the blink itself is animated: a loop that is
 * at rest most of the time would still have the drawing repainted in every frame.
 */
export function useBlink(open: boolean) {
  const ref = useRef<SVGGElement>(null);
  useEffect(() => {
    if (!open || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    const blink = () => {
      const again = Math.random() < 0.18;
      ref.current?.animate([{ transform: "scaleY(1)" }, { transform: "scaleY(0.1)" }, { transform: "scaleY(1)" }], { duration: 190, iterations: again ? 2 : 1, easing: "ease-in-out" });
      wait();
    };
    const wait = () => {
      timer = window.setTimeout(blink, 2200 + Math.random() * 4200);
    };
    wait();
    return () => window.clearTimeout(timer);
  }, [open]);
  return ref;
}

/** Red cheeks around (±x, y); a strong blush runs over the nose and gets its little strokes. */
export function Blush({ id, blush, x, y, wide = 1 }: { id: string; blush: number; x: number; y: number; wide?: number }) {
  const spread = Math.max(1, blush);
  return (
    <g className="duo-blush" style={{ opacity: Math.min(1, blush) }}>
      <defs>
        <radialGradient id={`${id}-blush`}>
          <stop offset="0" stopColor="#ff8f86" stopOpacity="0.62" />
          <stop offset="0.5" stopColor="#ff9a90" stopOpacity="0.34" />
          <stop offset="1" stopColor="#ffa79c" stopOpacity="0" />
        </radialGradient>
      </defs>
      {([-1, 1] as const).map((s) => (
        <ellipse key={s} cx={s * x} cy={y} rx={44 * spread * wide} ry={27 * spread * wide} fill={`url(#${id}-blush)`} />
      ))}
      {blush > 1 && (
        <g>
          <ellipse cy={y - 4} rx={x * 0.97} ry="26" fill={`url(#${id}-blush)`} />
          <path
            d={[-1, 1].flatMap((s) => [-14, 0, 14].map((o) => `M${s * x + o - 4} ${y + 4} l8 -13`)).join(" ")}
            stroke="#ef7b78"
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.6"
          />
        </g>
      )}
    </g>
  );
}

export const Sweat = ({ x }: { x: number }) => (
  <path className="duo-sweat" transform={`translate(${x - 134} 0)`} d="M150 -52 C164 -28 168 -12 154 -4 C138 0 132 -12 136 -26 Z" fill="#8fd3f5" stroke="#5fb1dc" strokeWidth="3" />
);

/** Eyes, brows, blush and mouth for the blank-faced drawings; goes in their 1024×1536 space. */
export function Face({ couple, who, expression, talking = false }: { couple?: string; who: Who; expression: Expression; talking?: boolean }) {
  const girl = girlOf(couple, who);
  const parts = useMemo(() => partsOf(girl.art), [girl.art]);
  return parts && <OwnFace girl={girl} parts={parts} expression={expression} talking={talking} />;
}
