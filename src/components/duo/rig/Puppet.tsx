import { type MutableRefObject, useEffect, useMemo, useRef, useState } from "react";
import { type Expression, Face } from "../Face";
import { useGaze } from "../gaze";
import { Actor } from "./actor";
import { join } from "./clock";
import { type Frame, type Layer, onArrival, Painter } from "./gl";
import { LiveFace } from "./live";
import type { Performer } from "./performer";
import { dress, PROPS_PICTURE } from "./rigs";
import { GROUND, MIDDLE, type Skin } from "./skin";

/** The area of the drawing a canvas shows: room for raised arms, jumps and swinging hair. */
const FRAME: Frame = [-120, -190, 1264, 1750];
/** Frames per second while she stands about, and while she moves. */
const RATES: [calm: number, lively: number] = [30, 60];
/** How fast her eyes catch up with the pointer (1/s); her head comes after them. */
const GLANCE = 14;
const calmly = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** What lies over her hair. */
const CROWN = ["browL", "browR", "ahoge", "bowL", "bowR"] as const;

/** The layers of a face taken apart, from the skin up. */
function faceOf(own: LiveFace, skin: Skin, head: string): Layer[] {
  const eye = (side: "L" | "R"): Layer[] =>
    own.lids[side] === "open" ? [[`ball${side}`, head], [`iris${side}`, head, 1, skin.clipOf(side)], [`lid${side}`, head]] : [[`lid${side}`, head]];
  const { blush } = own;
  return [["base", head], ["blush", head, Math.min(1, blush) * Math.min(1, 2 - blush)], ...(blush > 1 ? ([["flush", head, Math.min(1, blush - 1)]] as Layer[]) : []), ...eye("L"), ...eye("R"), ["mouth", head]];
}

/** Her movements for as long as the component lives. */
export function useActor(make: () => Actor): Actor {
  const ref = useRef<Actor | null>(null);
  ref.current ??= make();
  return ref.current;
}

/**
 * A girl who can move: her body drawn from the mesh on two canvases, with the drawn face in
 * between, so that hands can go in front of it. She stands on the bottom middle of the
 * element around her; `scale` is screen pixels per pixel of the drawing.
 */
export function Puppet({ actor, couple, outfit, expression, talking = false, scale, shadow = false, rates = RATES, frameRef }: {
  actor: Actor;
  /** Which couple she is one of; the first one if left out. */
  couple?: string;
  outfit: string;
  expression: Expression;
  talking?: boolean;
  scale: number;
  shadow?: boolean;
  rates?: [calm: number, lively: number];
  /** Runs after each drawn frame, for whatever has to go along with her. */
  frameRef?: MutableRefObject<((actor: Performer) => void) | null>;
}) {
  const { who } = actor;
  const worn = useMemo(() => dress(couple, who, outfit), [couple, who, outfit]);
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const face = useRef<SVGSVGElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const live = useRef({ talking, rates, scale, expression });
  live.current = { talking, rates, scale, expression };
  const [failed, setFailed] = useState(false);

  const eyes = useRef<SVGGElement>(null);
  useGaze(eyes, { x: actor.self.to * 0.85, y: 0.06 }, (x, y) => {
    actor.look = { x, y };
  });

  useEffect(() => {
    const { skin, head, body } = worn;
    /** Her own face, if she was taken apart; everyone else has one drawn in between the canvases. */
    const own = skin.head.live ? new LiveFace(actor.art) : null;
    if (own) skin.live = own;
    const f = front.current?.getContext("2d");
    if (!back.current || !f) return;
    const canvas = back.current;
    let painter: Painter;
    try {
      painter = new Painter(canvas, skin, FRAME);
    } catch {
      return setFailed(true);
    }
    let empty = true;
    let shown = "";
    let high = -1;
    let last = 0;
    const gaze = { x: 0, y: 0 };
    /** How far her eyes still have to go. */
    const astray = () => {
      const [x, y] = actor.glance ?? [actor.look.x, actor.look.y];
      return { x: x - gaze.x, y: y - gaze.y };
    };

    /** Her shadow stays on the ground and gets smaller when she jumps. */
    const lower = () => {
      const up = Math.min(1, Math.max(0, actor.height / -260));
      if (!shade.current || up === high) return;
      high = up;
      shade.current.style.transform = `translateX(-50%) scale(${1 - 0.4 * up})`;
      shade.current.style.opacity = String(1 - 0.75 * up);
    };
    const draw = () => {
      const { L, R } = actor.arms;
      const { held } = actor;
      const cape = skin.body.cape;
      const arm = (side: "L" | "R"): Layer[] => [
        [`bag${side}`, body],
        [`arm${side}`, body]
      ];
      const props: Layer[] = held && PROPS_PICTURE ? [["prop", PROPS_PICTURE]] : [];
      const behind = (z: number) => z < -0.5 || (cape && z < 0.5);
      const before = (z: number) => !behind(z) && z < 0.5;
      const under: Layer[] = [
        ["back", head],
        ["tailL", head],
        ["tailR", head],
        ...(behind(L) ? arm("L") : []),
        ...(behind(R) ? arm("R") : []),
        ["legL", body],
        ["legR", body],
        ["torso", body],
        ...(held && !held.over ? props : []),
        ...(before(L) ? arm("L") : []),
        ...(before(R) ? arm("R") : []),
        ...(own ? faceOf(own, skin, head) : []),
        ["front", head],
        ["hat", body],
        ...CROWN.map((part): Layer => [part, head])
      ];
      const over: Layer[] = [...(held?.over ? props : []), ...(L > 0.5 ? arm("L") : []), ...(R > 0.5 ? arm("R") : [])];
      painter.pose();
      if (own) {
        painter.paint([...under, ...over]);
        lower();
        frameRef?.current?.(actor);
        return;
      }
      // What is in front of her face is rare, so it is copied from the same canvas.
      const covering = over.length > 0 && painter.paint(over);
      if (covering || !empty) f.clearRect(0, 0, f.canvas.width, f.canvas.height);
      if (covering) f.drawImage(canvas, 0, 0);
      empty = !covering;
      painter.paint(under);
      // Moving the face as a whole is cheap; anything that changes inside has it painted again.
      const [xx, xy, yx, yy, dx, dy] = skin.face;
      const { scale } = live.current;
      if (face.current) face.current.style.transform = `matrix(${[xx, xy, yx, yy].map((v) => v.toFixed(4)).join()}, ${(dx * scale).toFixed(2)}, ${(dy * scale).toFixed(2)})`;
      const looks = `${gaze.x.toFixed(2)} ${gaze.y.toFixed(2)}`;
      if (looks !== shown) {
        shown = looks;
        eyes.current?.style.setProperty("--gx", gaze.x.toFixed(2));
        eyes.current?.style.setProperty("--gy", gaze.y.toFixed(2));
      }
      lower();
      frameRef?.current?.(actor);
    };

    if (calmly()) {
      // One still picture, as soon as there is something to draw.
      const still = () => {
        own?.step(0, live.current.expression, { x: 0, y: 0 }, false);
        actor.step(0, skin, false);
        draw();
      };
      still();
      const stop = onArrival(still);
      return () => {
        stop();
        painter.close();
      };
    }
    const run = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, now - last) / 1000);
      last = now;
      own?.step(dt, actor.mood ?? live.current.expression, gaze, live.current.talking, actor.wink);
      actor.step(dt, skin, live.current.talking);
      const { x, y } = astray();
      const catchUp = 1 - Math.exp(-GLANCE * dt);
      gaze.x += x * catchUp;
      gaze.y += y * catchUp;
      draw();
    };
    last = performance.now();
    const rate = () => {
      const [calm, lively] = live.current.rates;
      if (!actor.calm || live.current.talking) return lively;
      const { x, y } = astray();
      return Math.hypot(x, y) > 0.04 ? Math.max(calm, 30) : calm;
    };
    const leave = join({ run, rate });
    return () => {
      leave();
      painter.close();
    };
  }, [actor, worn, frameRef]);

  const [x, y, w, h] = FRAME;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = { width: Math.round(w * scale * dpr), height: Math.round(h * scale * dpr) };
  const box = { left: `calc(50% + ${(x - MIDDLE) * scale}px)`, bottom: (GROUND - (y + h)) * scale, width: w * scale, height: h * scale } as const;
  const drawn = !worn.skin.head.live;
  if (failed) return null;
  return (
    <>
      {shadow && (
        <div
          ref={shade}
          className="pointer-events-none absolute left-1/2 rounded-[50%]"
          style={{ width: 430 * scale, height: 52 * scale, bottom: -26 * scale, background: "rgb(20 16 30 / 0.2)", transform: "translateX(-50%)" }}
        />
      )}
      <canvas ref={back} {...size} className="pointer-events-none absolute max-w-none" style={box} />
      <svg
        ref={face}
        viewBox={FRAME.join(" ")}
        className="pointer-events-none absolute max-w-none overflow-visible"
        style={{ ...box, transformOrigin: `${-x * scale}px ${-y * scale}px`, willChange: "transform" }}
        aria-hidden
      >
        <g ref={eyes} className="duo-puppet">
          {drawn && <Face couple={couple} who={who} expression={expression} talking={talking} />}
        </g>
      </svg>
      <canvas ref={front} {...(drawn ? size : { width: 1, height: 1 })} className="pointer-events-none absolute max-w-none" style={box} />
    </>
  );
}
