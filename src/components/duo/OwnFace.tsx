import { useId } from "react";
import type { Girl } from "./cast";
import { Blush, drift, type Expression, Sweat, useBlink } from "./Face";
import { type Lips, lookOn, type Parts, temperOf } from "./features";
import { MIDDLE, type Piece } from "./rig/skin";

/** The drawings are small, so eyes and mouth are a little larger than life. */
const EYES = 1.14;
const MOUTH = 1.2;
/** Lips that don't move by themselves; while she talks, others take their place. */
const QUIET: Lips[] = ["rest", "smile", "upset"];

function Part({ picture, piece }: { picture: string; piece?: Piece }) {
  if (!piece) return null;
  const [u0, v0, u1, v1, left, top, w, h] = piece;
  return (
    <svg x={left} y={top} width={w} height={h} viewBox={`${u0} ${v0} ${u1 - u0} ${v1 - v0}`} preserveAspectRatio="none">
      <image href={picture} width="1" height="1" preserveAspectRatio="none" />
    </svg>
  );
}

/** A girl's face from her own eyes, brows and lips; in the space of the drawings, like `Face`. */
export function OwnFace({ girl, parts, expression, talking }: { girl: Girl; parts: Parts; expression: Expression; talking: boolean }) {
  const id = useId().replace(/:/g, "");
  const look = lookOn(girl.art, expression);
  const { brow, blush: usual } = temperOf(girl.art);
  const { eye, size, mouth, white, pieces, picture } = parts;
  const [x, y] = eye;
  const blush = look.blush ?? usual;
  const lips = talking && QUIET.includes(look.mouth) ? "talk" : look.mouth;
  const lids = useBlink(look.eyes === "open" || look.eyes === "half" || look.eyes === "wide");
  // As far as the iris can go without leaving the white.
  const reach = size[0] * 0.15;
  const tilt = brow.tilt + (look.brow ?? 0);
  return (
    <g transform={`translate(${MIDDLE} ${y})`}>
      <Blush id={id} blush={blush} x={x + 8} y={size[1] * 0.5 + 26} wide={0.82} />
      <g className="duo-gaze" style={drift(5)}>
        <g ref={lids} className="duo-blink">
          {([-1, 1] as const).map((side) => {
            const lid = look.eyes === "wink" ? (side > 0 ? "arc" : "open") : look.eyes === "wide" ? "open" : look.eyes;
            const seen = lid === "open" || lid === "half";
            return (
              <g key={side} transform={`translate(${side * x} 0) scale(${EYES})`}>
                {seen && (
                  <>
                    <clipPath id={`${id}-eye${side}`}>
                      <path transform={`scale(${side} 1)`} d={white[lid]} />
                    </clipPath>
                    <path transform={`scale(${side} 1)`} d={white[lid]} fill="#fdf9fb" />
                    <g clipPath={`url(#${id}-eye${side})`}>
                      <g className="duo-gaze" style={look.look ? { transform: `translate(${look.look[0] * reach}px, ${look.look[1] * reach * 0.5}px)` } : drift(reach * 0.8)}>
                        <g transform={look.eyes === "wide" ? "scale(0.78)" : undefined}>
                          <Part picture={picture} piece={pieces.iris} />
                        </g>
                      </g>
                    </g>
                  </>
                )}
                <g transform={`scale(${side} 1)`}>
                  <Part picture={picture} piece={pieces[lid]} />
                </g>
              </g>
            );
          })}
        </g>
        <g fill="none" stroke={girl.eyes.brow} strokeWidth={brow.thick} strokeLinecap="round">
          {([-1, 1] as const).map((side) => (
            <path
              key={side}
              transform={`scale(${side} 1) translate(${x} ${-(size[1] * EYES) / 2 - brow.lift}) rotate(${tilt})`}
              d={`M${-brow.long / 2} 0 Q${brow.long * 0.1} ${-brow.arch * 2} ${brow.long / 2} 0`}
            />
          ))}
        </g>
        <g transform={`translate(0 ${mouth - y}) scale(${MOUTH})`}>
          <g className={talking ? "duo-talk" : ""}>
            <Part picture={picture} piece={pieces[lips]} />
          </g>
        </g>
      </g>
      {look.sweat && <Sweat x={x + size[0] * 0.5 + 6} />}
    </g>
  );
}
