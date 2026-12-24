import { type KeyboardEvent, type PointerEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useWidth } from "../../hooks/useWidth";
import type { MascotMood } from "../../types";
import { playSfx } from "../../utils/sfx";
import type { Expression } from "./Face";
import { Body } from "./Body";
import { coupleName, girlOf, isModel, placed, placesOf } from "./cast";
import { MOOD_FACES } from "./Girl";
import { type Cue, type Line, type Moment, type Who, hoursOf, linesFor } from "./lines";
import { movesFor } from "./rig/cues";
import type { MotionName } from "./rig/motions";
import { PER_METRE } from "./model/moves";
import { GROUND } from "./rig/skin";
import { Director } from "./rig/stage";
import { castOf } from "./rig/troupe";

/** What they do while nothing happens. The window shows them down to the waist, so nobody sits. */
const BASES: Record<MascotMood, MotionName> = { happy: "stand", focused: "study", thinking: "think", worried: "stand", sleepy: "drowse", celebrate: "hum" };
/** Where they stand in the picture (300×240): the middle of each girl and of her face. */
const PLACES: Record<Who, [x: number, y: number]> = { sheena: [84, 122], mimi: [213, 132] };
/** Units of the picture per pixel of the drawings. */
const SCALE = 0.262;
/** A model stands in the middle and closer: units per metre, and how high the lower edge of the picture is. */
const CLOSE = { metre: 280, floor: 1.13, eyes: 1.7 };
const CLOSE_VIEW: [number, number, number, number] = [-150 / CLOSE.metre, CLOSE.floor - 0.01, 150 / CLOSE.metre, CLOSE.floor + 240 / CLOSE.metre];

const LINE_MS = 4400;
const TALK_GAP_MS = 2600;

interface Floater {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
}

/** Something that happened outside the picture; `n` goes up each time it happens. */
export interface Trigger {
  n: number;
  cue: Cue;
}

/**
 * The couple of the day at their window. They follow the pointer, look at each other when it rests,
 * and answer when touched; what they say goes to `onSay` (null when they are done).
 */
export function DuoScene({ mood, moment, outfit, trigger, onSay, onPat }: {
  mood: MascotMood;
  moment: Moment;
  outfit: string;
  trigger?: Trigger;
  onSay?: (line: Line | null) => void;
  onPat?: () => void;
}) {
  const uid = useId().replace(/:/g, "");
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const { couple } = moment;
  const model = isModel(couple);
  const director = useMemo(() => new Director({ cast: castOf(couple), apart: 490, close: 490 }), [couple]);
  const { sheena, mimi } = director.stage.cast;
  const [, setMotions] = useState(0);

  const [faces, setFaces] = useState<Partial<Record<Who, Expression>>>({});
  const [speaker, setSpeaker] = useState<Who | null>(null);
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const timers = useRef<number[]>([]);
  const nextId = useRef(0);
  const taps = useRef<{ who: Who | null; count: number; at: number }>({ who: null, count: 0, at: 0 });
  const stroke = useRef({ travel: 0, at: 0, x: 0 });
  const latest = useRef({ onSay, moment });
  latest.current = { onSay, moment };

  const clearTimers = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  const speak = useCallback(
    (cue: Cue, about: Who, react: Partial<Record<Who, Expression>>) => {
      const who = placed(latest.current.moment.couple, about);
      clearTimers();
      setFaces(react);
      director.cue(movesFor(cue, who, director.stage.cast));
      const lines = linesFor(cue, who, latest.current.moment);
      const say = (line: Line) => {
        latest.current.onSay?.(line);
        setSpeaker(line.who);
        timers.current.push(window.setTimeout(() => setSpeaker(null), 1500));
      };
      lines.forEach((line, i) => {
        if (i === 0) say(line);
        else timers.current.push(window.setTimeout(() => say(line), i * TALK_GAP_MS));
      });
      timers.current.push(
        window.setTimeout(() => {
          setFaces({});
          latest.current.onSay?.(null);
        }, (lines.length - 1) * TALK_GAP_MS + LINE_MS)
      );
    },
    [clearTimers, director]
  );

  // Faces go with movements.
  useEffect(() => {
    const actors = [sheena, mimi];
    for (const actor of actors) if (actor) actor.onMotion = () => setMotions((n) => n + 1);
    return () => actors.forEach((actor) => actor && (actor.onMotion = null));
  }, [sheena, mimi]);

  const base = outfit === "pajama" && mood !== "focused" ? "cuddle" : BASES[mood];
  useEffect(() => {
    sheena?.settle(base);
    mimi?.settle(base);
  }, [sheena, mimi, base]);

  // Now and then something of their own.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.hidden || Math.random() < 0.4) return;
      void director.improvise(mood === "focused" ? "focus" : mood === "sleepy" ? "sleepy" : "any");
    }, 9000);
    return () => window.clearInterval(id);
  }, [director, mood]);

  // A session starts, or the last core task is done: they have something to say about it.
  const lastMood = useRef(mood);
  useEffect(() => {
    if (mood !== lastMood.current && mood === "focused") speak("focus", "sheena", {});
    if (mood !== lastMood.current && mood === "celebrate") speak("allDone", "mimi", {});
    lastMood.current = mood;
  }, [mood, speak]);

  const lastTrigger = useRef(trigger?.n);
  useEffect(() => {
    if (!trigger || trigger.n === lastTrigger.current) return;
    lastTrigger.current = trigger.n;
    const react: Partial<Record<Cue, Partial<Record<Who, Expression>>>> = {
      song: { sheena: "soft", mimi: "sing" },
      outfit: { sheena: "shy", mimi: "joy" },
      done: { sheena: "soft", mimi: "joy" },
      levelUp: { sheena: "joy", mimi: "joy" }
    };
    speak(trigger.cue, "mimi", react[trigger.cue] ?? {});
  }, [trigger, speak]);

  /** Lets marks rise from the pointer, or from a point in the picture. */
  const float = (from: { clientX: number; clientY: number } | { x: number; y: number }, marks: string[], color: string) => {
    let point = "clientX" in from ? { x: 150, y: 60 } : from;
    const box = frame.current?.getBoundingClientRect();
    if ("clientX" in from && from.clientX && box) {
      point = { x: ((from.clientX - box.left) / box.width) * 300, y: ((from.clientY - box.top) / box.height) * 240 };
    }
    const { x, y } = point;
    const fresh = marks.map((text, i) => ({ id: nextId.current++, x: x + (i - (marks.length - 1) / 2) * 20, y: y - 12 - (i % 2) * 9, text, color }));
    setFloaters((f) => [...f, ...fresh].slice(-9));
    window.setTimeout(() => setFloaters((f) => f.filter((o) => !fresh.includes(o))), 1300);
  };

  const touch = (who: Who, e: { clientX: number; clientY: number }) => {
    const other = placed(couple, who === "mimi" ? "sheena" : "mimi");
    const now = Date.now();
    const same = taps.current.who === who && now - taps.current.at < 2500;
    taps.current = { who, count: same ? taps.current.count + 1 : 1, at: now };
    const jealous = taps.current.count >= 4;
    playSfx(jealous ? "huff" : "pat");
    director.stage.cast[who]?.nudge(e.clientX % 2 ? 90 : -90, -160);
    onPat?.();
    if (jealous) {
      taps.current = { who: null, count: 0, at: 0 };
      float({ x: other === "sheena" ? 128 : model ? 190 : 250, y: 70 }, ["💢"], "#d9485f");
      speak("jealous", other, { [who]: who === "mimi" ? "joy" : "surprise", [other]: "pout" });
      return;
    }
    float(e, ["♡", "♡"], who === "mimi" ? "#f0607f" : "#2f9a86");
    // Now and then a pat turns into a small exchange between the two.
    if (Math.random() < 0.3) return speak("talk", who, { sheena: "soft", mimi: "beam" });
    speak("pat", who, who === "mimi" ? { mimi: "joy", sheena: "calm" } : { sheena: "shy", mimi: "beam" });
  };

  /** Rubbing back and forth over a head counts as patting it. */
  const strokeHead = (who: Who, e: PointerEvent) => {
    const now = Date.now();
    const s = stroke.current;
    const dx = now - s.at > 500 ? 0 : e.clientX - s.x;
    s.travel = dx === 0 ? 0 : s.travel + Math.abs(dx);
    director.stage.cast[who]?.nudge(-dx * 3, 0);
    s.at = now;
    s.x = e.clientX;
    if (s.travel < 320) return;
    s.travel = 0;
    playSfx("pat");
    onPat?.();
    float(e, ["♡", "♡", "♡"], "#f0607f");
    speak("pat", who, { [who]: "soft" });
  };

  /** A tap on the sky: they look out and chat. */
  const chat = (e: { clientX: number; clientY: number }) => {
    playSfx("tap");
    float(e, ["✿"], "#3e9e6a");
    speak("talk", "mimi", { sheena: "smile", mimi: "beam" });
  };

  const { hour, month } = moment;
  const sky =
    hoursOf(hour) === "morning" ? ["#ffd9dc", "#fff1d6"] : hour >= 11 && hour < 17 ? ["#8cc4f3", "#e8f5fd"] : hour >= 17 && hour < 19 ? ["#ffc3b0", "#dcc3f0"] : ["#2b2a55", "#6a5a9e"];
  const night = hour >= 19 || hour < 5;

  return (
    <div ref={frame} className="duo-scene" role="group" aria-label={coupleName(couple)}>
      <svg viewBox="0 0 300 240" className="absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id={`${uid}-sky`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={sky[0]} />
            <stop offset="1" stopColor={sky[1]} />
          </linearGradient>
        </defs>
        <rect width="300" height="240" fill={`url(#${uid}-sky)`} onClick={chat} />
        <Backdrop night={night} moon={model ? 64 : 150} />
      </svg>
      <Season month={month} />
      {width > 0 &&
        [sheena, mimi].map((actor) => {
          if (!actor) return null;
          const { who } = actor;
          const [x, feet, scale] = model ? [150, 240 + CLOSE.floor * CLOSE.metre, CLOSE.metre / PER_METRE] : [PLACES[who][0], PLACES[who][1] + (GROUND - 430) * SCALE, SCALE];
          return (
            <div key={who} className="absolute h-0 w-0" style={{ left: (x / 300) * width, top: (feet / 300) * width }}>
              <Body actor={actor} couple={couple} outfit={outfit} expression={faces[who] ?? actor.face ?? MOOD_FACES[mood][who]} talking={speaker === who} scale={(scale / 300) * width} view={CLOSE_VIEW} />
            </div>
          );
        })}
      <svg viewBox="0 0 300 240" className="pointer-events-none absolute inset-0 h-full w-full">
        {placesOf(couple).map((who) => (
          <g
            key={who}
            role="button"
            tabIndex={0}
            aria-label={`摸摸${girlOf(couple, who).name}`}
            className="duo-touch"
            onClick={(e) => touch(who, e)}
            onPointerMove={(e) => strokeHead(who, e)}
            onKeyDown={(e: KeyboardEvent<SVGGElement>) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              touch(who, { clientX: 0, clientY: 0 });
            }}
            transform={model ? `translate(150 ${240 - (CLOSE.eyes - CLOSE.floor) * CLOSE.metre}) scale(0.8 1.1)` : `translate(${PLACES[who].join(" ")})`}
          >
            {/* what can be touched: head and body, not the drawing's empty corners */}
            <path d="M-84 -10 C-84 -110 84 -110 84 -10 C84 40 60 52 40 56 L52 130 H-52 L-40 56 C-60 52 -84 40 -84 -10 Z" fill="none" pointerEvents="all" />
          </g>
        ))}
        {mood === "sleepy" && <Marks marks={["z", "z", "Z"]} x={262} y={44} color="#b4a8ff" />}
        {mood === "focused" && <Marks marks={["♪", "♫", "♪"]} x={150} y={40} color="#7a66e8" />}
        {mood === "thinking" && <Marks marks={["?", "…"]} x={30} y={40} color="#7e6f84" />}
        {mood === "celebrate" && <Marks marks={["♥", "♥", "♥"]} x={150} y={44} color="#ff6f92" />}
        {floaters.map((f) => (
          <text key={f.id} className="duo-float" x={f.x} y={f.y} fill={f.color} fontSize="20" fontWeight="700" textAnchor="middle">
            {f.text}
          </text>
        ))}
        <rect x="1.5" y="1.5" width="297" height="237" rx="28.5" fill="none" stroke="var(--border-hairline)" strokeWidth="3" />
      </svg>
    </div>
  );
}

function Marks({ marks, x, y, color }: { marks: string[]; x: number; y: number; color: string }) {
  return (
    <g fill={color} fontSize="17" fontWeight="700" textAnchor="middle" pointerEvents="none">
      {marks.map((m, i) => (
        <text key={i} className="duo-mark" x={x + i * 13 - 13} y={y - (i % 2) * 8} style={{ animationDelay: `${i * 0.8}s` }}>
          {m}
        </text>
      ))}
    </g>
  );
}

const SEASON = ["snow", "snow", "petal", "petal", "petal", "firefly", "firefly", "firefly", "leaf", "leaf", "leaf", "snow"] as const;

// Fixed positions, so they don't jump on every render.
const BITS = Array.from({ length: 11 }, (_, i) => ({ x: (i * 67 + 23) % 300, y: 60 + ((i * 41) % 150), delay: -((i * 1.7) % 9), size: 2.2 + ((i * 13) % 5) * 0.45, span: 8 + ((i * 5) % 6) }));

/**
 * Whatever the season lets fall. Each one is a picture of its own: those are moved by the
 * system, while anything that moves inside one drawing has all of it painted again.
 */
function Season({ month }: { month: number }) {
  const season = SEASON[(month - 1 + 12) % 12];
  return (
    <div className="pointer-events-none absolute inset-0">
      {BITS.map((b, i) => (
        <svg
          key={i}
          viewBox="-12 -12 24 24"
          className={`absolute ${season === "firefly" ? "duo-firefly" : "duo-fall"}`}
          style={{ left: `${(b.x - 12) / 3}%`, top: `${((season === "firefly" ? b.y : 0) - 12) / 2.4}%`, width: "8%", animationDelay: `${b.delay}s`, animationDuration: `${b.span}s` }}
        >
          {season === "snow" && <circle r={b.size} fill="#fff" opacity="0.9" />}
          {season === "petal" && <path d="M0 0 c4 -5 9 -2 7 3 c-2 4 -6 4 -7 -3 Z" fill="#ffb3c4" />}
          {season === "leaf" && <path d="M0 0 c5 -5 11 -2 9 4 c-3 5 -8 3 -9 -4 Z" fill="#e8965a" />}
          {season === "firefly" && <circle r={b.size} fill="#f7f7a1" />}
        </svg>
      ))}
    </div>
  );
}

/** Sky behind the window: moon and stars, or clouds. */
function Backdrop({ night, moon }: { night: boolean; moon: number }) {
  return (
    <g pointerEvents="none">
      {night ? (
        <g>
          <circle cx={moon} cy={moon < 100 ? 66 : 40} r="21" fill="#fff4cf" />
          <circle cx={moon} cy={moon < 100 ? 66 : 40} r="29" fill="#fff4cf" opacity="0.18" />
          {[[24, 30], [40, 62], [268, 30], [236, 20], [96, 14], [286, 96], [10, 104]].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 1.8 : 1.2} fill="#fff" opacity={0.5 + (i % 3) * 0.2} />
          ))}
        </g>
      ) : (
        <g fill="#fff" opacity="0.8">
          <path d="M8 52 a13 13 0 0 1 22 -9 a16 16 0 0 1 29 5 a10 10 0 0 1 -2 20 h-42 a10 10 0 0 1 -7 -16 Z" />
          <path d="M128 34 a10 10 0 0 1 17 -7 a12 12 0 0 1 22 4 a8 8 0 0 1 -2 15 h-31 a8 8 0 0 1 -6 -12 Z" />
        </g>
      )}
    </g>
  );
}
