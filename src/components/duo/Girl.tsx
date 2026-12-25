import { useId, useRef } from "react";
import type { MascotMood } from "../../types";
import { baseOf, girlOf, isModel, isSolo } from "./cast";
import { type Expression, Face } from "./Face";
import { useGaze } from "./gaze";
import type { Who } from "./lines";
import { liveLook } from "./rig/live";
import { lookOf } from "./rig/rigs";
import { type HeadRig, MIDDLE, type Piece } from "./rig/skin";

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
function Cut({ picture, piece, x = 0, y = 0, turn = 0, alpha }: { picture: string; piece?: Piece; x?: number; y?: number; turn?: number; alpha?: number }) {
  if (!piece) return null;
  const [u0, v0, u1, v1, left, top, w, h] = piece;
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`} opacity={alpha}>
      <svg x={left} y={top} width={w} height={h} viewBox={`${u0} ${v0} ${u1 - u0} ${v1 - v0}`} preserveAspectRatio="none">
        <image href={picture} width="1" height="1" preserveAspectRatio="none" />
      </svg>
    </g>
  );
}

/** A face from its layers, as `faceOf` in the puppet has it. */
function LiveFace({ art, picture, pieces, expression }: { art: string; picture: string; pieces: NonNullable<HeadRig["live"]>; expression: Expression }) {
  const { lids, lips, blush } = liveLook(art, expression);
  const sides = ["L", "R"] as const;
  return (
    <>
      <Cut picture={picture} piece={pieces.base} />
      <Cut picture={picture} piece={pieces.blush} alpha={Math.min(1, blush) * Math.min(1, 2 - blush)} />
      {blush > 1 && <Cut picture={picture} piece={pieces.flush} alpha={blush - 1} />}
      {sides.map((side) => (
        <g key={side}>
          {lids === "open" && <Cut picture={picture} piece={pieces[`ball${side}`]} />}
          {lids === "open" && <Cut picture={picture} piece={pieces[`iris${side}`]} />}
          <Cut picture={picture} piece={pieces[`${lids}${side}`]} />
        </g>
      ))}
      <Cut picture={picture} piece={pieces[lips]} />
    </>
  );
}

/** What lies over her hair: brows, the strand on top, ribbons. */
function LiveCrown({ art, picture, pieces, expression }: { art: string; picture: string; pieces: NonNullable<HeadRig["live"]>; expression: Expression }) {
  const { y: up, tilt } = liveLook(art, expression);
  return (
    <>
      {(["L", "R"] as const).map((side) => {
        const [u0, v0, u1, v1, x, y, w, h] = pieces[`brow${side}`];
        return <Cut key={side} picture={picture} piece={[u0, v0, u1, v1, -w / 2, -h / 2, w, h]} x={x + w / 2} y={y + h / 2 - up} turn={side === "L" ? -tilt : tilt} />;
      })}
      <Cut picture={picture} piece={pieces.ahoge} />
      <Cut picture={picture} piece={pieces.bowL} />
      <Cut picture={picture} piece={pieces.bowR} />
    </>
  );
}

/** A girl standing still, body and face, with the middle of the face at (0, 0): for small pictures. */
export function Girl({ couple, who, outfit, expression }: { couple?: string; who: Who; outfit: string; expression: Expression }) {
  const { head, body, headPicture, bodyPicture } = lookOf(couple, who, outfit);
  const [out, top] = body.shoulder;
  const [hip, thigh] = body.hip;
  const { live } = head;
  const { art } = girlOf(couple, who);
  return (
    <g transform={`scale(${SCALE}) translate(-512 -430)`} pointerEvents="none">
      <Cut picture={headPicture} piece={head.back} />
      <Cut picture={headPicture} piece={live?.tailL} />
      <Cut picture={headPicture} piece={live?.tailR} />
      <Cut picture={bodyPicture} piece={body.legL} x={MIDDLE - hip} y={thigh} />
      <Cut picture={bodyPicture} piece={body.legR} x={MIDDLE + hip} y={thigh} />
      <Cut picture={bodyPicture} piece={body.torso} />
      <Cut picture={bodyPicture} piece={body.armL} x={MIDDLE - out} y={top} turn={13} />
      <Cut picture={bodyPicture} piece={body.armR} x={MIDDLE + out} y={top} turn={-13} />
      {live && <LiveFace art={art} picture={headPicture} pieces={live} expression={expression} />}
      <Cut picture={headPicture} piece={head.front} />
      <Cut picture={bodyPicture} piece={body.hat} />
      {live ? <LiveCrown art={art} picture={headPicture} pieces={live} expression={expression} /> : <Face couple={couple} who={who} expression={expression} />}
    </g>
  );
}

/** Pictures of the model, for where she is too small to be worth a stage of her own. */
const STILLS = import.meta.glob(["../../assets/duo/mahoro/{card,face}-*.webp", "../../assets/duo/built/{card,face}-*.webp"], { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const cardOf = (couple: string | undefined, name: "hello" | "heart") => STILLS[isSolo(couple) ? `../../assets/duo/mahoro/card-${name}.webp` : `../../assets/duo/built/card-${baseOf(couple)}-${name}.webp`];
const faceOf = (couple: string | undefined, who: Who, face: Expression) => STILLS[isSolo(couple) ? `../../assets/duo/mahoro/face-${face}.webp` : `../../assets/duo/built/face-${girlOf(couple, who).art}-${face}.webp`];

/** The two side by side in a wide card, for banners and shop entries. */
export function Pair({ couple, outfit, faces, className = "" }: { couple?: string; outfit: string; faces: Record<Who, Expression>; className?: string }) {
  if (isModel(couple)) {
    const happy = faces.mimi === "joy";
    return (
      <span className={`block overflow-hidden rounded-row bg-terracotta-soft ${className}`} aria-hidden>
        <img src={cardOf(couple, happy ? "heart" : "hello")} alt="" draggable={false} className="block w-full" style={{ aspectRatio: "190 / 124" }} />
      </span>
    );
  }
  if (isSolo(couple)) {
    return (
      <svg viewBox="0 0 190 124" className={`rounded-row bg-terracotta-soft ${className}`} aria-hidden>
        <g transform="translate(95 74) scale(0.66)">
          <Girl couple={couple} who="mimi" outfit={outfit} expression={faces.mimi} />
        </g>
      </svg>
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
        {isModel(couple) && isSolo(couple) ? (
          <image href={faceOf(couple, "mimi", faces.mimi)} x="4" y="6" width="112" height="112" />
        ) : isModel(couple) && size < 40 ? (
          <image href={faceOf(couple, "sheena", faces.sheena)} x="4" y="8" width="112" height="112" />
        ) : isModel(couple) ? (
          <>
            <image href={faceOf(couple, "sheena", faces.sheena)} x="-9" y="14" width="92" height="92" />
            <image href={faceOf(couple, "mimi", faces.mimi)} x="37" y="24" width="92" height="92" />
          </>
        ) : isSolo(couple) ? (
          <g transform="translate(60 70) scale(0.62)">
            <Girl couple={couple} who="mimi" outfit={outfit} expression={faces.mimi} />
          </g>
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
