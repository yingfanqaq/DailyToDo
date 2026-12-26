import { type PointerEvent, useEffect, useRef } from "react";
import { type MotionValue } from "framer-motion";
import type { Expression } from "../../components/duo/Face";
import { girlOf } from "../../components/duo/cast";
import { Body } from "../../components/duo/Body";
import { MARKS } from "../../components/duo/marks";
import type { Performer } from "../../components/duo/rig/performer";
import { GROUND } from "../../components/duo/rig/skin";

/** She is small and there all day, so she makes do with fewer frames than in the main window. */
const RATES: [number, number] = [15, 30];
const ASLEEP: [number, number] = [8, 30];

/** One girl on the desktop, who walks about by herself; `x` is where she stands when she is home. */
export function PetFigure({ actor, couple, x, walk, scale, outfit, expression, talking, hearts, onTouch, onGrab, onRub }: {
  actor: Performer;
  couple?: string;
  x: number;
  walk: MotionValue<number>;
  scale: number;
  outfit: string;
  expression: Expression;
  talking: boolean;
  hearts: Array<{ id: number; x: number }>;
  onTouch: () => void;
  onGrab: () => void;
  onRub: () => void;
}) {
  const place = useRef<HTMLDivElement>(null);
  const touch = useRef<HTMLButtonElement>(null);
  const above = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const rub = useRef({ travel: 0, at: 0, x: 0 });

  // What can be touched goes along with her, and is no taller than she is right now.
  const follow = useRef<((a: Performer) => void) | null>(null);
  useEffect(() => {
    let at = "";
    follow.current = (a) => {
      const x = (a.x * scale).toFixed(1);
      const height = `${Math.round((GROUND - a.top) * scale)}px`;
      if (at === x + height) return;
      at = x + height;
      walk.set(a.x);
      if (place.current) place.current.style.transform = `translateX(${x}px)`;
      if (touch.current) touch.current.style.height = height;
      if (above.current) above.current.style.bottom = height;
    };
  }, [scale, walk]);

  const move = (e: PointerEvent) => {
    if (press.current && e.buttons === 1) {
      if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 5) {
        press.current = null;
        onGrab();
      }
      return;
    }
    if (e.buttons !== 0) return;
    // Rubbing back and forth over a head pats it, and ruffles her hair.
    const now = Date.now();
    const r = rub.current;
    const dx = now - r.at > 500 ? 0 : e.clientX - r.x;
    r.travel = dx === 0 ? 0 : r.travel + Math.abs(dx);
    r.at = now;
    r.x = e.clientX;
    actor.nudge(-dx * 3, 0);
    if (r.travel < 220) return;
    r.travel = 0;
    onRub();
  };

  return (
    <div ref={place} className="absolute bottom-0" style={{ left: x }}>
      <Body actor={actor} couple={couple} outfit={outfit} expression={expression} talking={talking} scale={scale} shadow rates={expression === "asleep" ? ASLEEP : RATES} frameRef={follow} />
      <button
        ref={touch}
        type="button"
        data-solid
        aria-label={`叫${girlOf(couple, actor.who).name}`}
        className="pet-figure"
        style={{ width: 560 * scale, height: 1380 * scale }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          press.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerCancel={() => { press.current = null; }}
        onPointerMove={move}
        onClick={(e) => {
          // After a drag there is no press left, so letting go is not a click; keys have none either.
          if (press.current || e.detail === 0) onTouch();
          press.current = null;
        }}
      />
      <div ref={above} className="pointer-events-none absolute left-0 whitespace-nowrap font-round font-bold">
        {MARKS[actor.name] && <span className="duo-mark absolute bottom-0 left-4 text-base text-lavender">{MARKS[actor.name]}</span>}
        {hearts.map((h) => (
          <span key={h.id} className="duo-float absolute bottom-0 text-lg text-terracotta" style={{ left: h.x }}>
            ♡
          </span>
        ))}
      </div>
    </div>
  );
}
