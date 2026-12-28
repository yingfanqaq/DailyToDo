import { useEffect, useMemo, useRef } from "react";
import { girlOf } from "./cast";
import { partsOf } from "./features";
import type { Who } from "./lines";
import { OwnFace } from "./OwnFace";
import { EyeRig, EYES, type EyeDrive } from "./EyeRig";
import { faceFit, MIDDLE, type HeadRig } from "./rig/skin";

/** What a face can show; the scene maps moods and reactions onto these. */
export type Expression = "smile" | "beam" | "joy" | "calm" | "soft" | "worried" | "ponder" | "asleep" | "shy" | "pout" | "sing" | "surprise" | "cry";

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

/** The lower eyelid is the anchor, even on heads with a separate face atlas. */
export function Tears({ art, head }: { art: string; head: HeadRig }) {
  const study = EYES[art];
  const parts = partsOf(art);
  const ball = study?.anchors ? undefined : head.live?.ballL;
  if (!ball && (!study || (!parts && !study.anchors))) return null;
  const [spacing, , height] = faceFit(art);
  const x = ball ? MIDDLE - ball[4] - ball[6] / 2 + spacing : study.eye[0];
  const eyeY = study?.anchors?.[0] ?? parts?.eye[1] ?? 440;
  const y = ball ? ball[5] + ball[7] * (1 + height) / 2 : eyeY + study.eye[4] + study.eye[2] * (study.anchors ? .35 : .42);
  const size = art === "airi" || art === "mei" ? 0.77 : 1;
  const moving = typeof window !== "undefined" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (art === "renako") return (
    <g data-tears="" transform={`translate(${MIDDLE} ${y - 3})`}>
      {[-1, 1].map((s) => <g key={s} transform={`translate(${s * (x + 44)} 0) scale(${s} 1)`}>
        <path d="M-10 -6Q13 -9 16 4C19 15 -12 15 -10 -6Z" fill="#fffaff" fillOpacity=".94" stroke="#977a97" strokeWidth="2.3"/>
        <g transform="translate(17 23)">
          {moving && <>
            <animateTransform attributeName="transform" type="translate" values="7 8;19 20;27 48" dur={s < 0 ? "1.27s" : "1.06s"} repeatCount="indefinite" />
            <animate attributeName="opacity" values="0;1;.96;0" dur={s < 0 ? "1.27s" : "1.06s"} repeatCount="indefinite" />
          </>}
          <circle r="5.8" fill="#fff" stroke="#988498" strokeWidth="1.4"/>
        </g>
      </g>)}
    </g>
  );
  if (art === "mai") return (
    <g data-tears="" transform={`translate(${MIDDLE} ${y})`}>
      {[-1, 1].map((s) => <g key={s} transform={`translate(${s * x} 0) scale(${s} 1)`}>
        <path d="M-19 -7Q-6 0 23 -10L12 79L-17 84Z" fill="#fffdfb" opacity=".85"/>
        <path d="M-19 -6Q-23 -13 -3 -8Q12 -16 24 -11Q37 -3 14 1L-4 2Z" fill="#fff"/>
        <path d="M-12 9L-10 74M17 0L11 68" stroke="#b1d1e3" opacity=".61" strokeWidth="2"/>
      </g>)}
      <path d="M-67-21L67-21M-55-12L60-12M-42-3L35-3M-25 6L26 6" stroke="#8c5962" strokeWidth="2.5" opacity=".67"/>
    </g>
  );
  return (
    <g data-tears="" transform={`translate(${MIDDLE} ${y})`} stroke="#63a6d1" strokeWidth="1.65" strokeLinejoin="round">
      {[-1, 1].map((s) => <g key={s} transform={`translate(${s * x} 0) scale(${s * size} ${size})`}>
        <path d="M-23 -4Q-10 -12 3 -6Q13 -10 22 -6Q27 0 17 4Q10 8 10 17Q8 28 1 23Q-3 21-2 12Q-1 4-9 5Q-27 5-23-4Z" fill="#addefc" fillOpacity=".89" />
        <path d="M-16 -3Q-6 -6 3 -1M3 14V18" stroke="white" strokeWidth="4" strokeLinecap="round"/>
        <g transform="translate(9 43)">
          {moving && <>
            <animateTransform attributeName="transform" type="translate" values="5 12;8 28;14 57" dur={s < 0 ? "1.45s" : "1.82s"} repeatCount="indefinite" />
            <animate attributeName="opacity" values="0;.95;.95;0" keyTimes="0;.2;.72;1" dur={s < 0 ? "1.45s" : "1.82s"} repeatCount="indefinite" />
          </>}
          <path d="M0 -7Q-13 6-2 9Q10 10 0-7Z" fill="#98d7ff"/>
          <circle cx="-2" cy="3.5" r="2.5" fill="white" stroke="none"/>
        </g>
      </g>)}
    </g>
  );
}

/** Eyes, brows, blush and mouth for the blank-faced drawings; goes in their 1024×1536 space. */
export function Face({ couple, who, expression, talking = false, drive }: { couple?: string; who: Who; expression: Expression; talking?: boolean; drive?: EyeDrive }) {
  const girl = girlOf(couple, who);
  const parts = useMemo(() => partsOf(girl.art), [girl.art]);
  if (EYES[girl.art]) return <EyeRig key={girl.art} girl={girl} parts={parts} expression={expression} talking={talking} drive={drive} />;
  return parts && <OwnFace girl={girl} parts={parts} expression={expression} talking={talking} />;
}
