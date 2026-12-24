import { useEffect, useId, useMemo, useRef } from "react";
import { type EyeColors, type Girl, girlOf } from "./cast";
import { partsOf } from "./features";
import type { Who } from "./lines";
import { OwnFace } from "./OwnFace";

/** What a face can show; the scene maps moods and reactions onto these. */
export type Expression = "smile" | "beam" | "joy" | "calm" | "soft" | "worried" | "ponder" | "asleep" | "shy" | "pout" | "sing" | "surprise";

type Eyes = "open" | "wide" | "half" | "arc" | "closed";
type Mouth = "smile" | "beam" | "laugh" | "tiny" | "hum" | "frown" | "puff" | "giggle" | "oh" | "song";

interface Look {
  eyes: Eyes;
  /** One mouth for both, or the calmer girl's and the livelier one's own. */
  mouth: Mouth | [sheena: Mouth, mimi: Mouth];
  /** Lifts the inner ends of the brows (worried) or drops them (cross). */
  brow: number;
  /** Above 1 it spreads over the whole face. */
  blush: number;
  /** Looks there instead of at the pointer. */
  look?: [x: number, y: number];
}

const FACES: Record<Expression, Look> = {
  smile: { eyes: "open", mouth: "smile", brow: 0, blush: 0.6 },
  beam: { eyes: "open", mouth: "beam", brow: 0, blush: 0.7 },
  joy: { eyes: "arc", mouth: "laugh", brow: 0, blush: 1 },
  calm: { eyes: "half", mouth: "smile", brow: 0, blush: 0.55 },
  soft: { eyes: "arc", mouth: "smile", brow: 0, blush: 0.9 },
  worried: { eyes: "open", mouth: "frown", brow: 15, blush: 0.4 },
  ponder: { eyes: "open", mouth: ["tiny", "hum"], brow: 3, blush: 0.5, look: [4, -11] },
  asleep: { eyes: "closed", mouth: ["smile", "tiny"], brow: 0, blush: 0.8 },
  shy: { eyes: "open", mouth: ["giggle", "frown"], brow: 10, blush: 1.3, look: [-12, 3] },
  pout: { eyes: "half", mouth: "puff", brow: -17, blush: 1 },
  sing: { eyes: "closed", mouth: "song", brow: 4, blush: 0.8 },
  surprise: { eyes: "wide", mouth: "oh", brow: 0, blush: 0.6 }
};

/**
 * Where the face sits on the 1024×1536 drawing. The light falls from the left girl's side, so
 * `light` puts the highlight left or right in both eyes instead of mirroring it.
 */
const PLACE: Record<Who, { x: number; y: number; light: 1 | -1 }> = { sheena: { x: 511, y: 434, light: 1 }, mimi: { x: 512, y: 455, light: -1 } };

const INK = "#1c1626";
const LINE = "#55303a";
const SALMON = "#dd817c";

// Outlines traced from the reference: the eye right of the picture around its iris, mirrored for the left one.
const OPEN = {
  white: "M-37 -31C-30.7 -40.3 -33.4 -37.4 -21 -41C-8.7 -44.6 -12.2 -44.7 2 -42.5C16.2 -40.3 11.7 -42.7 24 -34C36.4 -25.3 33.6 -28 41 -15C48.4 -2 47 -5 47.5 7C48 19 48.8 14.3 42.5 23C36.2 31.7 39.1 29.2 27.5 34.5C15.9 39.8 19.1 38.6 6 39.6C-7.1 40.6 -2.6 41.2 -14 37.8C-25.4 34.4 -22.1 37.5 -30 29C-37.9 20.5 -35.5 23.8 -39 11C-42.5 -1.8 -41.6 1.8 -41 -11.5C-40.4 -24.8 -43.3 -21.7 -37 -31Z",
  lash: "M-49 -21C-49 -21 -47.3 -29.5 -40 -38C-32.7 -46.5 -36.5 -43.4 -26 -48C-15.5 -52.6 -19.4 -51.4 -6.7 -52.5C6 -53.6 2.1 -53.9 14 -51.5C25.9 -49.1 21.2 -50.2 31 -45C40.8 -39.8 37.1 -42.6 45 -35C52.9 -27.4 50.1 -30.5 56 -21C61.9 -11.5 61 -14.5 63.5 -5C66 4.5 65.6 1.7 64 9C62.4 16.3 64.4 12.9 58.6 18C52.8 23.1 45.6 25 45.6 25C45.6 25 47.7 17.7 46.2 6C44.7 -5.7 46.6 -1.2 41 -12C35.4 -22.8 36.7 -20.4 28.5 -28C20.3 -35.6 24 -32.5 15 -36C6 -39.5 9.7 -38 0 -39C-9.7 -40 -6.1 -40.6 -15.6 -39C-25.1 -37.4 -22.3 -37.8 -30 -34C-37.7 -30.2 -34 -31.1 -40 -27C-46 -22.9 -49 -21 -49 -21Z",
  tips: "M21 -49 L29 -56 L31 -44 Z M54 -21 L68 -18 L60 -8 Z M60 -4 L70 2 L61 9 Z"
};
const HALF = {
  white: "M-39 -8C-39 -8 -35 -10.6 -22 -12.5C-9 -14.4 -13.2 -14.3 2 -14C17.2 -13.7 13.7 -15 26 -11.5C38.4 -8 34 -9.2 41 -3C48 3.2 48 8 48 8C48 8 49.5 13.6 43 22C36.5 30.4 39.2 28.9 27.5 34.5C15.8 40.1 19.1 38.6 6 39.6C-7.1 40.6 -2.6 41.2 -14 37.8C-25.4 34.4 -22.4 37.2 -30 29C-37.6 20.8 -35.1 23.7 -38 12C-40.9 0.3 -39 -8 -39 -8Z",
  lash: "M-51 -5C-51 -5 -47.7 -11.3 -36 -17.5C-24.3 -23.7 -28.6 -21.8 -14 -24.5C0.6 -27.2 -5.2 -27.1 10 -26C25.2 -24.9 20.1 -26.4 34 -21C47.9 -15.6 42.9 -16.6 54 -9C65.1 -1.4 69 3 69 3C69 3 65.1 3.9 60 8C54.9 12.1 57.1 11.9 53 16C48.9 20.1 47 21 47 21C47 21 49 15.6 45.5 8C42 0.4 44.7 2.9 36 -3C27.3 -8.9 30 -7.3 18 -10.5C6 -13.7 11.3 -12.7 -2 -13C-15.3 -13.3 -12 -13.2 -24 -11.5C-36 -9.8 -31.5 -9.6 -40 -7.5C-48.5 -5.4 -51 -5 -51 -5Z",
  tips: "M44 -16 L58 -17 L55 -7 Z"
};
const ARC = "M-47 13C-47 13 -44.8 4 -34 -6C-23.2 -16 -26.9 -14.1 -13 -18.5C0.9 -22.9 -4.2 -22.4 10 -20C24.2 -17.6 20.3 -18.6 32 -11C43.7 -3.4 37.5 -2 47 4C56.5 10 62 8 62 8C62 8 58.7 11.6 53 13C47.3 14.4 50 15.3 44 12.5C38 9.7 41.6 9.5 34 4C26.4 -1.5 29.5 -0.9 20 -5C10.5 -9.1 14.1 -8.2 4 -9C-6.1 -9.8 -1.2 -10.8 -12 -7.5C-22.8 -4.2 -18.9 -5 -30 1.5C-41.1 8 -47 13 -47 13Z";
const SHUT = "M-47 -1C-47 -1 -41.3 4.4 -28 9C-14.7 13.6 -20.2 12.9 -5 13.5C10.2 14.1 5.8 15.3 20 11C34.2 6.7 26.7 6.6 40 0C53.3 -6.6 62 -10 62 -10C62 -10 60.6 -5.6 54 2C47.4 9.6 51.8 7.2 41 14C30.2 20.8 34.2 20.2 20 23.5C5.8 26.8 11.2 26.7 -4 24.5C-19.2 22.3 -14.4 24.6 -28 16.5C-41.6 8.4 -47 -1 -47 -1Z";
const BEAM = "M-28 0C-28 0 -22.9 1.2 -14 1.5C-5.1 1.8 -8.9 1.8 0 1C8.9 0.2 5.1 0.6 14 -1C22.9 -2.6 28 -4 28 -4C28 -4 29.1 1.6 25 12C20.9 22.4 22 20.3 15 29C8 37.7 9.3 36.5 3 39.5C-3.3 42.5 1 42.8 -5 38.5C-11 34.2 -10 34.4 -16 26C-22 17.6 -20.2 20.2 -24 12C-27.8 3.8 -28 0 -28 0Z";
const LAUGH = "M-35 -2C-35 -2 -29.1 0.4 -18 1.5C-6.9 2.6 -11.4 2.1 0 1.5C11.4 0.9 6.9 1.6 18 -.5C29.1 -2.6 35 -5 35 -5C35 -5 37.2 1.3 35 14C32.8 26.7 35 23.6 28 35C21 46.4 23.8 44.9 13 50C2.2 55.1 5.1 54.8 -6 51C-17.1 47.2 -13.8 48.5 -22 38C-30.2 27.6 -27.9 30.7 -32 18C-36.1 5.3 -35 -2 -35 -2Z";

/** Moves with the gaze; `k` is how far, in the drawing's own pixels. */
export const drift = (k: number) => ({ transform: `translate(calc(var(--gx, 0) * ${k}px), calc(var(--gy, 0) * ${k * 0.7}px))` });

function OpenEye({ side, kind, glow, light, look, cross, id }: { side: -1 | 1; kind: "open" | "wide" | "half"; glow: string; light: 1 | -1; look?: [number, number]; cross: boolean; id: string }) {
  const flip = `scale(${side} 1)${cross ? " rotate(-9)" : ""}`;
  const shape = kind === "half" ? HALF : OPEN;
  return (
    <g>
      <clipPath id={`${id}-eye${side}`}>
        <path transform={flip} d={shape.white} />
      </clipPath>
      <path transform={flip} d={shape.white} fill="#fdf9fb" />
      <g clipPath={`url(#${id}-eye${side})`}>
        <g className="duo-gaze" style={look ? { transform: `translate(${look[0]}px, ${look[1]}px)` } : drift(9)}>
          <g transform={kind === "wide" ? "scale(0.84)" : undefined}>
            <ellipse rx="33.5" ry="38" fill={INK} />
            <ellipse cy="-0.5" rx="29.5" ry="34.5" fill={`url(#${id}-iris)`} />
            <ellipse cx={light} cy="-1" rx="15.5" ry="18" fill="none" stroke={glow} strokeWidth="2.4" opacity="0.22" />
            <circle cx={light * 2.5} cy="26.5" r="10" fill={glow} />
            <path d="M-15 -21 Q-2 -32 15 -23 L10 -17 Q0 -23 -9 -16 Z" fill="#a08fd6" opacity="0.62" />
            <ellipse cx={light} cy="-1.5" rx="8" ry="9.8" fill={INK} />
            <circle cx={light * -8.5} cy="-13.5" r="6.8" fill="#fff" />
            <path d={`M${light * 22} -4 H${light * 34}`} stroke="#fff" strokeWidth="2.8" strokeLinecap="round" />
          </g>
        </g>
        <path transform={flip} d={shape.lash} fill="#7668a0" opacity="0.28" style={{ translate: "0 7px" }} />
      </g>
      <g transform={flip} fill={INK}>
        <path d={shape.lash} />
        <path d={shape.tips} />
        <path d="M-24 36.5 Q-6 44 14 40.5 M24 37.5 L29 34.5" fill="none" stroke={LINE} strokeWidth="2" strokeLinecap="round" opacity="0.5" />
        {kind !== "half" && <path d="M-18 -60 C-2 -66 20 -65 38 -55" fill="none" stroke={LINE} strokeWidth="1.8" strokeLinecap="round" opacity="0.4" />}
      </g>
    </g>
  );
}

function MouthShape({ kind, fang }: { kind: Mouth; fang: boolean }) {
  const line = { fill: "none", stroke: LINE, strokeWidth: 3.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  const inside = { fill: SALMON, stroke: LINE, strokeWidth: 3, strokeLinejoin: "round" } as const;
  const tooth = { fill: "#fff", stroke: LINE, strokeWidth: 2, strokeLinejoin: "round" } as const;
  switch (kind) {
    case "beam":
      return (
        <g>
          <path d={BEAM} {...inside} />
          {fang && <path d="M-24 1.4 C-22 8 -19 10.5 -16.5 10 C-14 9 -13 5 -13 1.8 Z" {...tooth} />}
        </g>
      );
    case "laugh":
      return (
        <g>
          <path d={LAUGH} {...inside} />
          {fang && <path d="M-30 0 C-28 8 -24.5 11.5 -21.5 11 C-18.5 10 -17 5 -17 1.6 Z" {...tooth} />}
        </g>
      );
    case "smile":
      return <path d="M-19 5 C-10 14 10 14 19 4" {...line} />;
    case "giggle":
      return <path d="M-14 5 C-5 8 5 8 14 4 C12 14 6 18 0 18 C-6 18 -12 14 -14 5 Z" {...inside} />;
    case "tiny":
      return <ellipse cy="12" rx="6" ry="6.5" {...inside} />;
    case "hum":
      return <path d="M-4 2 C10 0 12 8 5 12 C-1 15 -1 19 2 23" {...line} />;
    case "frown":
      return <path d="M-15 15 C-8 5 8 5 15 15" {...line} />;
    case "puff":
      return <path d="M-13 2 C-8 8 -8 15 -14 22 M-9.5 12 C-3 10 3 10 9.5 12 M13 2 C8 8 8 15 14 22" {...line} />;
    case "oh":
      return <ellipse cy="16" rx="11" ry="14" {...inside} />;
    case "song":
      return <ellipse cy="19" rx="17" ry="23" {...inside} />;
  }
}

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
  return parts ? <OwnFace girl={girl} parts={parts} expression={expression} talking={talking} /> : <DrawnFace girl={girl} who={who} expression={expression} talking={talking} />;
}

/** The first two: traced from the reference. */
function DrawnFace({ girl, who, expression, talking }: { girl: Girl; who: Who; expression: Expression; talking: boolean }) {
  const id = useId().replace(/:/g, "");
  const { x, y, light } = PLACE[who];
  const { iris, glow, brow, open = 1 }: EyeColors = girl.eyes;
  const face = FACES[expression];
  const { eyes, mouth, blush } = face;
  const own = typeof mouth === "string" ? mouth : mouth[who === "sheena" ? 0 : 1];
  const shut = eyes === "arc" || eyes === "closed";
  const lids = useBlink(!shut);
  return (
    <g transform={`translate(${x} ${y})`}>
      <defs>
        <linearGradient id={`${id}-iris`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.04" stopColor={iris[0]} />
          <stop offset="0.32" stopColor={iris[1]} />
          <stop offset="0.58" stopColor={iris[2]} />
          <stop offset="0.9" stopColor={iris[3]} />
        </linearGradient>
      </defs>
      <g className="duo-gaze" style={drift(7)}>
        <Blush id={id} blush={blush} x={99} y={64} />
        <g ref={lids} className="duo-blink">
          {([-1, 1] as const).map((side) => (
            <g key={side} transform={`translate(${side * 91} ${(1 - open) * 30}) scale(1 ${shut ? 1 : open})`}>
              {shut ? <path transform={`scale(${side} 1)`} d={eyes === "arc" ? ARC : SHUT} fill={INK} /> : <OpenEye side={side} kind={eyes} glow={glow} light={light} look={face.look} cross={face.brow < 0} id={id} />}
            </g>
          ))}
        </g>
        <g fill="none" stroke={brow} strokeWidth="3.4" strokeLinecap="round">
          {([-1, 1] as const).map((s) => (
            <path key={s} transform={`scale(${s} 1)`} d={`M54 ${-90 - face.brow} Q86 ${-103 - face.brow * 0.3} 122 ${-88 + face.brow * 0.5}`} />
          ))}
        </g>
        <circle cx={light * -2} cy="47" r="2.3" fill={LINE} />
        <g transform="translate(0 74)">
          <g className={talking ? "duo-talk" : ""}>
            <MouthShape kind={talking && own === "smile" ? "giggle" : own} fang={Boolean(girl.fang)} />
          </g>
        </g>
      </g>
      {expression === "worried" && <Sweat x={134} />}
    </g>
  );
}
