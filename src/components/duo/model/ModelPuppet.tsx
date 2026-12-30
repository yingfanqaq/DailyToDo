import { type MutableRefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Expression } from "../Face";
import { useGaze } from "../gaze";
import { join } from "../rig/clock";
import type { Performer } from "../rig/performer";
import type { ModelActor } from "./actor";
import { loadModel } from "./asset";
import { Figure, type View } from "./figure";
import { PER_METRE } from "./moves";

/** Room for raised arms, jumps and the long tails of her hair. */
const VIEW: View = [-0.95, -0.12, 0.95, 2.36];
/** The others are smaller, and have shorter hair. */
const NARROW: View = [-0.75, -0.12, 0.75, 2.24];
const RATES: [calm: number, lively: number] = [30, 60];
let canvases = 0;
const calmly = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface ModelPuppetProps {
  actor: ModelActor;
  expression: Expression;
  talking?: boolean;
  /** Screen pixels per pixel of the drawings, as for the drawn girls. */
  scale: number;
  shadow?: boolean;
  /** Which part of her to show; the canvas is only as large as that. */
  view?: View;
  outfit?: string;
  rates?: [calm: number, lively: number];
  /** Runs after each drawn frame, for whatever has to go along with her. */
  frameRef?: MutableRefObject<((actor: Performer) => void) | null>;
  onReady?: () => void;
}

/** The girl who was built: stands on the bottom middle of the element around her, like the drawn ones. */
export default function ModelPuppet({ actor, expression, talking = false, scale, shadow = false, view = actor.art === "mahoro3d" ? VIEW : NARROW, outfit = "uniform", rates = RATES, frameRef, onReady }: ModelPuppetProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const eyes = useRef<SVGSVGElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const live = useRef({ expression, talking, rates, outfit, onReady });
  live.current = { expression, talking, rates, outfit, onReady };
  const dress = useRef<((outfit: string) => void) | null>(null);
  const [failed, setFailed] = useState(false);
  const still = useRef<(() => void) | null>(null);

  useGaze(eyes, actor.restingLook, (x, y) => {
    actor.look = { x, y };
  });

  const [left, bottom, right, top] = view;
  const metre = scale * PER_METRE;
  const maxDpr = typeof window !== "undefined" && window.innerWidth < 768 ? 1.5 : 2;
  const dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
  const size = { width: Math.round((right - left) * metre * dpr), height: Math.round((top - bottom) * metre * dpr) };
  // A canvas gives its context away only once: whatever starts over below needs a new one.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fresh = useMemo(() => ++canvases, [actor, left, bottom, right, top, size.width, size.height]);

  useEffect(() => {
    let gone = false;
    let stop = () => {};
    void loadModel(actor.art).then(
      (model) => {
        if (gone || !canvas.current) return;
        let figure: Figure;
        try {
          figure = new Figure(model, canvas.current, [left, bottom, right, top]);
        } catch {
          return setFailed(true);
        }
        dress.current = (o) => {
          actor.self.outfit = o;
          figure.dress(o);
        };
        actor.self.outfit = live.current.outfit;
        figure.dress(live.current.outfit);
        let high = -1;
        const draw = (dt: number) => {
          actor.step(dt, live.current.expression, live.current.talking);
          figure.step(actor, dt);
          figure.render();
          const up = Math.min(1, Math.max(0, actor.height / -260));
          if (shade.current && up !== high) {
            high = up;
            shade.current.style.transform = `translateX(-50%) scale(${1 - 0.4 * up})`;
            shade.current.style.opacity = String(1 - 0.75 * up);
          }
          frameRef?.current?.(actor);
        };
        if (calmly()) {
          still.current = () => {
            draw(0);
            figure.settle();
            figure.render();
          };
          still.current();
          stop = () => figure.close();
          live.current.onReady?.();
          return;
        }
        let last = performance.now();
        draw(0);
        figure.settle();
        const leave = join({
          run: (now) => {
            const dt = Math.min(0.1, Math.max(0, now - last) / 1000);
            last = now;
            draw(dt);
          },
          rate: () => {
            const [calm, lively] = live.current.rates;
            return !actor.calm || live.current.talking ? lively : calm;
          }
        });
        stop = () => {
          leave();
          figure.close();
        };
        live.current.onReady?.();
      },
      () => setFailed(true)
    );
    return () => {
      gone = true;
      still.current = null;
      dress.current = null;
      stop();
    };
    // A canvas that changes its size starts over; that happens when the window does.
  }, [actor, left, bottom, right, top, size.width, size.height, frameRef]);

  useEffect(() => dress.current?.(outfit), [outfit]);
  // With reduced motion nothing runs, so a new face has to be asked for.
  useEffect(() => still.current?.(), [expression, outfit]);

  if (failed) return null;
  return (
    <>
      {shadow && (
        <div
          ref={shade}
          className="pointer-events-none absolute left-1/2 rounded-[50%]"
          style={{ width: 0.5 * metre, height: 0.07 * metre, bottom: -0.035 * metre, background: "rgb(20 16 30 / 0.2)", transform: "translateX(-50%)" }}
        />
      )}
      <canvas
        key={fresh}
        ref={canvas}
        {...size}
        className="pointer-events-none absolute max-w-none"
        style={{ left: `calc(50% + ${left * metre}px)`, bottom: bottom * metre, width: (right - left) * metre, height: (top - bottom) * metre }}
      />
      <svg ref={eyes} className="pointer-events-none absolute h-px w-px" style={{ left: "50%", bottom: actor.eyeline * metre }} aria-hidden />
    </>
  );
}
