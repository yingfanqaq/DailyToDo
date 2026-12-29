import { type MutableRefObject, useEffect, useMemo, useRef, useState } from "react";
import { type Expression, Face, Tears } from "../Face";
import { useGaze } from "../gaze";
import { Actor } from "./actor";
import { join } from "./clock";
import { mug } from "./gestures";
import { type Frame, imageOf, type Layer, onArrival, Painter } from "./gl";
import { LiveFace } from "./live";
import { outer } from "./making";
import type { Performer } from "./performer";
import { debugPivots as defaultPivots, drawPivots, type HandPose, handPicture, handPose, handPoses, mouthAt } from "./puppetMotion.mjs";
import { dress, PROPS_PICTURE } from "./rigs";
import { GROUND, MIDDLE, type Skin } from "./skin";
import { EYES, type EyeDrive } from "../EyeRig";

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
export function Puppet({ actor, couple, outfit, expression, preferExpression = false, talking = false, scale, shadow = false, rates = RATES, frameRef, debugPivots = defaultPivots }: {
  actor: Actor;
  /** Which couple she is one of; the first one if left out. */
  couple?: string;
  outfit: string;
  expression: Expression;
  /** A face chosen by hand takes priority over the movement's own mood. */
  preferExpression?: boolean;
  talking?: boolean;
  scale: number;
  shadow?: boolean;
  /** Overlay both actual bone chains in drawing space. */
  debugPivots?: boolean;
  rates?: [calm: number, lively: number];
  /** Runs after each drawn frame, for whatever has to go along with her. */
  frameRef?: MutableRefObject<((actor: Performer) => void) | null>;
}) {
  const { who } = actor;
  const worn = useMemo(() => dress(couple, who, outfit), [couple, who, outfit]);
  const drawn = !worn.skin.head.live || !!EYES[actor.art]?.anchors;
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const guides = useRef<HTMLCanvasElement>(null);
  const face = useRef<SVGSVGElement>(null);
  const drive: EyeDrive = useRef(null);
  const shade = useRef<HTMLDivElement>(null);
  const live = useRef({ talking, rates, scale, expression, preferExpression });
  live.current = { talking, rates, scale, expression, preferExpression };
  const [failed, setFailed] = useState(false);
  const repaintStill = useRef<(() => void) | null>(null);

  useEffect(() => {
    repaintStill.current?.();
  }, [expression, scale]);

  // A still puppet has no animation tick to repaint a newly enabled guide.
  useEffect(() => {
    if (guides.current) drawPivots(guides.current, worn.skin.pivots, FRAME);
  }, [debugPivots, worn, scale]);

  const eyes = useRef<SVGGElement>(null);
  useGaze(eyes, { x: actor.self.to * (worn.skin.head.live ? 0.85 : 0.42), y: 0.06 }, (x, y) => {
    actor.look = { x, y };
  });

  useEffect(() => {
    const { skin, head, body, torso = body } = worn;
    const hands = {} as Record<HandPose, string>;
    for (const name of handPoses) {
      hands[name] = handPicture(actor.art, name);
      imageOf(hands[name]);
    }
    if (PROPS_PICTURE) imageOf(PROPS_PICTURE);
    // The two vector overlays on layered heads only need the base underneath the hair.
    skin.baseOnly = drawn && !!skin.head.live;
    const own = drawn ? null : new LiveFace(actor.art);
    if (own) skin.live = own;
    const f = front.current?.getContext("2d");
    if (!back.current || !f) return;
    // A reused slot may still contain the previous actor's hand or prop.
    f.clearRect(0, 0, f.canvas.width, f.canvas.height);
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
    let seconds = actor.who === "mimi" ? 0.91 : 0;
    const gaze = { x: 0, y: 0 };
    /** How far her eyes still have to go. */
    const astray = () => {
      const [x, y] = actor.glance ?? [actor.look.x, actor.look.y];
      return { x: x - gaze.x, y: y - gaze.y };
    };

    /** Her shadow stays on the ground and gets smaller when she jumps. */
    const lower = () => {
      if (guides.current) drawPivots(guides.current, skin.pivots, FRAME);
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
      const arm = (side: "L" | "R", section: "upper" | "lower" | "both"): Layer[] => {
        const limb = `arm${side}` as const;
        const layers: Layer[] = [];
        if (section !== "lower") layers.push([limb, body, 1, undefined, "upper"]);
        if (section !== "upper") {
          if (skin.parts[`bag${side}`]) layers.push([`bag${side}`, body]);
          // The palm extends under the cuff, hiding the cut end of the wrist.
          const free = actor.name === "cocoa" && side === "L" && mug(actor.motionTime, actor.self).support === "free";
          const pose = free ? "relaxed" : handPose(actor.name, side, outer(actor.self));
          layers.push([limb, hands[pose], 1, undefined, "hand"], [limb, body, 1, undefined, "forearm"]);
        }
        return layers;
      };
      const props: Layer[] = held && PROPS_PICTURE ? [["prop", PROPS_PICTURE, actor.propOpacity]] : [];
      const overHair = held?.over && held.what !== "book";
      const behind = (z: number) => z < -0.5 || (cape && z < 0.5);
      const aboveFace = (z: number) => !behind(z) && z > 0.5 && held?.what !== "lamp" && held?.what !== "book";
      const before = (z: number) => !behind(z) && !aboveFace(z);
      const underCape = (side: "L" | "R", z: number) => behind(z) ? arm(side, "both") : cape ? arm(side, "upper") : [];
      const under: Layer[] = [
        ["back", head],
        ["tailL", head],
        ["tailR", head],
        ...underCape("L", L),
        ...underCape("R", R),
        ["legL", body],
        ["legR", body],
        ["torso", torso],
        ...(!cape && !behind(L) ? arm("L", "upper") : []),
        ...(!cape && !behind(R) ? arm("R", "upper") : []),
        ...(!cape ? [["torso", torso, 1, undefined, "collar"] as Layer] : []),
        ...(!overHair ? props : []),
        ...(before(L) ? arm("L", "lower") : []),
        ...(before(R) ? arm("R", "lower") : []),
        ...(own ? faceOf(own, skin, head) : skin.baseOnly ? [["base", head] as Layer] : []),
        ["front", head],
        ...(skin.parts.hat ? [["hat", body] as Layer] : []),
        ...(own ? CROWN.map((part): Layer => [part, head]) : [])
      ];
      const over: Layer[] = [
        ...(overHair ? props : []),
        ...(aboveFace(L) ? arm("L", "lower") : []),
        ...(aboveFace(R) ? arm("R", "lower") : [])
      ];
      painter.pose();
      if (own && live.current.expression !== "cry") {
        painter.paint([...under, ...over]);
        lower();
        frameRef?.current?.(actor);
        return;
      }
      // What is in front of her face is rare, so it is copied from the same canvas.
      const covering = !own && over.length > 0 && painter.paint(over);
      if (covering || !empty) f.clearRect(0, 0, f.canvas.width, f.canvas.height);
      if (covering) f.drawImage(canvas, 0, 0);
      empty = !covering;
      const ready = painter.paint(own ? [...under, ...over] : under);
      if (face.current && face.current.style.visibility !== (ready ? "visible" : "hidden")) {
        face.current.style.visibility = ready ? "visible" : "hidden";
      }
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
        const [x, y] = actor.glance ?? [0, 0];
        own?.step(0, live.current.expression, { x, y }, false, 0, 1, -1, actor.name === "read" || actor.name === "study");
        actor.step(0, skin, false);
        drive.current?.(0, live.current.expression, 0, 1, -1, false, skin.faceTurn);
        draw();
      };
      repaintStill.current = still;
      still();
      const stop = onArrival(still);
      return () => {
        repaintStill.current = null;
        stop();
        painter.close();
      };
    }
    const run = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, now - last) / 1000);
      last = now;
      const eyeOpen = actor.driver.eyes(dt);
      seconds += dt;
      const expression = live.current.expression;
      const mood = live.current.preferExpression || expression === "cry" ? expression : actor.mood ?? expression;
      const jaw = actor.name === "cocoa" ? 0.42 * mug(actor.motionTime, actor.self).sip : mouthAt(actor.name, actor.motionTime, mood, seconds);
      actor.driver.params.ParamMouthOpenY = jaw;
      const reading = actor.name === "read" || actor.name === "study";
      own?.step(dt, mood, gaze, live.current.talking, actor.wink, eyeOpen, jaw, reading);
      const follow = (actor.name === "look" && actor.art === "adachi")
        || (reading && (skin.baseOnly || actor.art === "mai" || actor.art === "renako"));
      actor.step(dt, skin, live.current.talking);
      drive.current?.(dt, mood, actor.wink, eyeOpen, jaw, follow, skin.faceTurn);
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
  }, [actor, worn, outfit, frameRef, drawn]);

  const [x, y, w, h] = FRAME;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = { width: Math.round(w * scale * dpr), height: Math.round(h * scale * dpr) };
  const box = { left: `calc(50% + ${(x - MIDDLE) * scale}px)`, bottom: (GROUND - (y + h)) * scale, width: w * scale, height: h * scale } as const;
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
        style={{ ...box, visibility: "hidden", transformOrigin: `${-x * scale}px ${-y * scale}px`, willChange: "transform" }}
        aria-hidden
      >
        <g ref={eyes} className="duo-puppet">
          {drawn && <Face couple={couple} who={who} expression={expression} talking={talking} drive={drive} />}
          {expression === "cry" && <Tears art={actor.art} head={worn.skin.head} />}
        </g>
      </svg>
      <canvas ref={front} {...(drawn ? size : { width: 1, height: 1 })} className="pointer-events-none absolute max-w-none" style={box} />
      {debugPivots && <canvas ref={guides} data-pivots aria-hidden {...size} className="pointer-events-none absolute max-w-none" style={box} />}
    </>
  );
}
