import { useId, useRef } from "react";
import type { MascotMood } from "../../types";
import { isModel } from "./cast";
import { type Expression, Face } from "./Face";
import { useGaze } from "./gaze";
import type { Who } from "./lines";
import { lookOf } from "./rig/rigs";
import { MIDDLE, type Piece } from "./rig/skin";

/** Units of our pictures per pixel of the 1024×1536 drawings. */
const SCALE = 0.262;

export const MOOD_FACES: Record<MascotMood, Record<Who, Expression>> = {
  happy: { sheena: "smile", mimi: "beam" },
  focused: { sheena: "soft", mimi: "sing" },
  thinking: { sheena: "ponder", mimi: "ponder" },
  worried: { sheena: "smile", mimi: "worried" },
  sleepy: { sheena: "calm", mimi: "asleep" },
  celebrate: { sheena: "joy", mimi: "joy" }
};

/** One piece cut out of its picture; `x`, `y` is the joint it hangs from. */
function Cut({ picture, piece, x = 0, y = 0, turn = 0 }: { picture: string; piece?: Piece; x?: number; y?: number; turn?: number }) {
  if (!piece) return null;
  const [u0, v0, u1, v1, left, top, w, h] = piece;
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <svg x={left} y={top} width={w} height={h} viewBox={`${u0} ${v0} ${u1 - u0} ${v1 - v0}`} preserveAspectRatio="none">
        <image href={picture} width="1" height="1" preserveAspectRatio="none" />
      </svg>
    </g>
  );
}

/** A girl standing still, body and face, with the middle of the face at (0, 0): for small pictures. */
export function Girl({ couple, who, outfit, expression }: { couple?: string; who: Who; outfit: string; expression: Expression }) {
  const { head, body, headPicture, bodyPicture } = lookOf(couple, who, outfit);
  const [out, top] = body.shoulder;
  const [hip, thigh] = body.hip;
  return (
    <g transform={`scale(${SCALE}) translate(-512 -430)`} pointerEvents="none">
      <Cut picture={headPicture} piece={head.back} />
      <Cut picture={bodyPicture} piece={body.legL} x={MIDDLE - hip} y={thigh} />
      <Cut picture={bodyPicture} piece={body.legR} x={MIDDLE + hip} y={thigh} />
      <Cut picture={bodyPicture} piece={body.torso} />
      <Cut picture={bodyPicture} piece={body.armL} x={MIDDLE - out} y={top} turn={13} />
      <Cut picture={bodyPicture} piece={body.armR} x={MIDDLE + out} y={top} turn={-13} />
      <Cut picture={headPicture} piece={head.front} />
      <Cut picture={bodyPicture} piece={body.hat} />
      <Face couple={couple} who={who} expression={expression} />
    </g>
  );
}

/** Pictures of the model, for where she is too small to be worth a stage of her own. */
const STILLS = import.meta.glob("../../assets/duo/mahoro/*.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const still = (name: string) => STILLS[`../../assets/duo/mahoro/${name}.webp`];

/** The two side by side in a wide card, for banners and shop entries. */
export function Pair({ couple, outfit, faces, className = "" }: { couple?: string; outfit: string; faces: Record<Who, Expression>; className?: string }) {
  if (isModel(couple)) {
    const happy = faces.mimi === "joy";
    return (
      <span className={`block overflow-hidden rounded-row bg-terracotta-soft ${className}`} aria-hidden>
        <img src={still(happy ? "card-heart" : "card-hello")} alt="" draggable={false} className="block w-full" style={{ aspectRatio: "190 / 124" }} />
      </span>
    );
  }
  return (
    <svg viewBox="0 0 190 124" className={`rounded-row bg-terracotta-soft ${className}`} aria-hidden>
      <g transform="translate(56 74) scale(0.72)">
        <Girl couple={couple} who="sheena" outfit={outfit} expression={faces.sheena} />
      </g>
      <g transform="translate(132 78) scale(0.72)">
        <Girl couple={couple} who="mimi" outfit={outfit} expression={faces.mimi} />
      </g>
    </svg>
  );
}

/** A round portrait: both of them, or only the left one where there is no room for two. */
export function Portrait({ mood, couple, outfit, size }: { mood: MascotMood; couple?: string; outfit: string; size: number }) {
  const id = useId().replace(/:/g, "");
  const ref = useRef<SVGSVGElement>(null);
  useGaze(ref);
  const faces = MOOD_FACES[mood];
  return (
    <svg ref={ref} viewBox="0 0 120 120" width={size} height={size}>
      <clipPath id={id}>
        <circle cx="60" cy="60" r="58" />
      </clipPath>
      <circle cx="60" cy="60" r="58" fill="var(--accent-terracotta-soft)" />
      <g clipPath={`url(#${id})`}>
        {isModel(couple) ? (
          <image href={still(`face-${faces.mimi}`)} x="4" y="6" width="112" height="112" />
        ) : size < 40 ? (
          <g transform="translate(60 68) scale(0.78)">
            <Girl couple={couple} who="sheena" outfit={outfit} expression={faces.sheena} />
          </g>
        ) : (
          <>
            <g transform="translate(39 65) scale(0.56)">
              <Girl couple={couple} who="sheena" outfit={outfit} expression={faces.sheena} />
            </g>
            <g transform="translate(80 72) scale(0.56)">
              <Girl couple={couple} who="mimi" outfit={outfit} expression={faces.mimi} />
            </g>
          </>
        )}
      </g>
      <circle cx="60" cy="60" r="58" fill="none" stroke="var(--border-hairline)" strokeWidth="3" />
    </svg>
  );
}
