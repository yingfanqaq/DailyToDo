import type { MotionName, Self } from "../rig/motions";
import { gestureOf, mug, straighten } from "../rig/gestures";
import { readerAt, readingGaze } from "../rig/reading";
import { HIP as DRAWN_HIP } from "../rig/signature";
import { clamp, curve, smooth, wave } from "../rig/pose";
import { foot, walking } from "./going";
import { type Arm, type Move, PER_METRE, beats, CHIN, EASY, FIST, FLAT, FOLDED, HEART, HIP, hold, MIC, PEACE, RAISED, SIDE } from "./hands";
import { between, on, type Sketch } from "./pose";
import { arc, REPERTOIRE } from "./repertoire";
import { TOGETHER } from "./together";
import { stand, waysOf } from "./ways";

export { type Carried, type Move, PER_METRE } from "./hands";

const way = (me: Self) => me.to || 1;

// --- standing and going ----------------------------------------------------------------------

const SKIP = { length: 0.84, reach: 0.21 };

/** Light on her feet, arms out. */
function skip(t: number, { dir }: Self): Sketch {
  const p = t / SKIP.length;
  const up = Math.abs(Math.sin(p * Math.PI * 2)) ** 0.8;
  const swing = Math.sin(p * Math.PI * 2 + 0.4);
  const arm = (s: number): Arm => ({ ...SIDE, x: 0.42, y: 1.14 + 0.05 * s, z: 0.02 + 0.15 * s, fx: 0.8, fy: -0.3, fz: 0.3, ...FLAT });
  return {
    yaw: dir * 58,
    y: 0.055 * up,
    hy: -0.03,
    hw: -8 * Math.sin(p * Math.PI * 2),
    bp: 3,
    bw: 13 * Math.sin(p * Math.PI * 2),
    nw: -dir * 30,
    nr: 4 * Math.sin(p * Math.PI * 2),
    gaze: 0.6,
    breath: 0.6,
    L: arm(-swing),
    R: arm(swing),
    legs: { x: -0.03, t: 2 },
    l: foot(p + 0.5, SKIP.reach, 0.13),
    r: foot(p, SKIP.reach, 0.13)
  };
}

/** On her knees, the feet under her. */
function kneeling(t: number, me: Self): Sketch {
  const skirt = waysOf(me.art).lap;
  const pose = gestureOf(me.art ?? me.who).lap(t);
  const lap: Arm = { z: skirt?.z ?? 0.255, ex: 1, ey: 0, ez: -0.4, k: 0.52, fx: -0.25, fy: -0.12, fz: 0.96, px: -0.1, py: -1, pz: -0.2, ...EASY, hips: 1 };
  if (skirt) Object.assign(lap, { ex: 0.35, ey: -0.72, ez: -0.55, fy: -0.32 });
  return {
    x: -me.to * (skirt?.clearance ?? 0),
    hy: skirt ? -0.733 : -0.71,
    kneel: 1,
    hx: 0.008 * wave(t, 0.08),
    yaw: way(me) * 10 + 28 * (pose.turn ?? 0),
    bp: 1,
    br: (pose.bend ?? 0) + 2 * wave(t, 0.08),
    np: 3 + 20 * (pose.headNod ?? 0),
    nr: (pose.headTilt ?? 0) + 2 * wave(t, 0.09, 0.2),
    nw: 32 * (pose.headTurn ?? 0),
    breath: 0.5 + 0.5 * wave(t, 0.22),
    L: { ...lap, x: (pose.L?.x ?? 94) / 1000, y: skirt?.left ?? 1.04 + (962 - (pose.L?.y ?? 962)) / 1750 },
    R: { ...lap, x: (pose.R?.x ?? 91) / 1000, y: skirt?.right ?? 1.04 + (968 - (pose.R?.y ?? 968)) / 1750 },
    legs: { x: -0.015, y: 0.035, z: -0.34, p: 154, k: -0.05 }
  };
}

/** Down on the floor, the skirt spread around her. */
function sitting(t: number, me: Self): Sketch {
  if (me.art !== "mahoro3d") return kneeling(t, me);
  const hum = wave(t, 0.11);
  const tiltPhrase = beats(t % 9.5, 2.2, 5.8, 1);
  const lap: Arm = {
    x: 0.105 + 0.006 * hum,
    y: 1.12 + 0.008 * tiltPhrase,
    z: 0.31,
    ex: 1,
    ey: 0,
    ez: -0.5,
    k: 0.65,
    fx: -0.42,
    fy: -0.15,
    fz: 0.82,
    px: -0.1,
    py: -1,
    pz: -0.3,
    ...EASY,
    hips: 1
  };
  return {
    hy: -0.735,
    kneel: 1,
    hx: 0.014 * hum,
    bp: 2 + 1.4 * tiltPhrase,
    br: 2.6 * hum,
    np: 2 + 2.5 * wave(t, 0.22) - 2 * tiltPhrase,
    nr: 4.5 * wave(t, 0.09, 0.2) + 5.5 * tiltPhrase * (wave(t, 0.05) >= 0 ? 1 : -1),
    nw: 4 * wave(t, 0.07, 0.35),
    breath: 0.5 + 0.5 * wave(t, 0.22),
    L: lap,
    R: { ...lap, x: 0.09 - 0.006 * hum, y: 1.13 + 0.006 * hum },
    legs: { x: -0.015, y: 0.035, z: -0.34, p: 154, k: -0.05 }
  };
}

const nod = (t: number, at: number, depth = 11) => depth * beats(t, at, at + 0.5, 1);

/** The same cues as on paper, with actual wrist targets and palms for the models. */
function hello(t: number, me: Self): Sketch {
  // Leave the space between the girls free. Wave on the outside, with the
  // other arm resting against the blouse or holding the edge of a lapel.
  const base = stand(t, me);
  const k = hold(t, 2.8, 0.53, 0.48);
  const waveAt = (L: Arm, R: Arm, tilt: number, nod: number) =>
    between(base, { ...base, bw: 0, nw: 0, nr: tilt, np: nod, gaze: 0.2, L, R }, k);
  const heart = { ...HEART, x: 0.084, y: 1.327, z: 0.263, ex: 0.4, ez: -0.6 };
  switch (me.art) {
    case "haruka":
      return waveAt({ ...RAISED, x: 0.285, y: 1.49, z: 0.25, fx: 0.22 * wave(t, 1.32), i: 0.08 }, heart, 5, 2 + 8 * beats(t, 0.4, 1.25, 1));
    case "yu":
      return waveAt({ ...heart, y: 1.22, fx: -0.85, fy: -0.25 }, {
        ...RAISED, x: 0.299 + 0.025 * wave(t, 1.67), y: 1.504 + 0.01 * wave(t, 0.91), z: 0.25,
        ex: 0.505, ey: -1, ez: -0.28, fx: 0.37 * wave(t, 1.67, 0.09), fz: 0.15,
        i: 0.085, m: 0.126, o: 0.188, t: 0.24, spread: 0.37
      }, -4, -2);
    case "mai":
      return waveAt({ ...RAISED, x: 0.335, y: 1.554, fx: 0.19 + 0.23 * wave(t, 0.94), spread: 0.36 }, { ...heart, y: 1.18, z: 0.238, fx: -0.96, fy: -0.2 }, 3.5, 1.8);
    case "renako":
      return waveAt({ ...heart, x: 0.069, z: 0.32, i: 0.48, m: 0.56, o: 0.67 }, { ...RAISED, x: 0.249, y: 1.513 + 0.018 * wave(t, 2), z: 0.29, fx: 0.46 * wave(t, 2.06), spread: 0.7 }, 4, -2);
  }
  const pose = gestureOf(me.art ?? me.who).hello(t);
  const hand = (arm: typeof pose.L): Arm => {
    if (!arm || arm.z === -1) return SIDE;
    if (arm.cradle) return { ...HEART, y: 1.36 + (840 - (arm.y ?? 840)) / 800 };
    if (arm === DRAWN_HIP) return HIP;
    const a = (arm.a ?? 0) * Math.PI / 180;
    const b = a + (arm.e ?? 0) * Math.PI / 180;
    const palm = b + (arm.w ?? 0) * Math.PI / 180;
    return {
      ...RAISED, x: 0.18 + 0.23 * Math.sin(a) + 0.22 * Math.sin(b), y: 1.48 - 0.24 * Math.cos(a) - 0.24 * Math.cos(b),
      z: 0.18, fx: Math.sin(palm), fy: -Math.cos(palm), fz: 0.08, spread: 0.35
    };
  };
  return on(base, {
    L: hand(pose.L), R: hand(pose.R), hx: (pose.hipX ?? 0) / 900, hy: -0.012 - (pose.hipY ?? 0) / 900,
    y: -(pose.y ?? 0) / 1000, bw: (pose.turn ?? 0) * 25, br: pose.bend ?? 0, nr: pose.headTilt ?? 0,
    np: 24 * (pose.headNod ?? 0), nw: 37 * (pose.headTurn ?? 0),
    l: { y: -(pose.l?.y ?? 0) / 650, x: (pose.l?.x ?? 0) / 700, t: pose.l?.t ?? 6 },
    r: { y: -(pose.r?.y ?? 0) / 650, x: (pose.r?.x ?? 0) / 700, t: pose.r?.t ?? 6 }
  });
}

const readBook = (seated: boolean): Move => ({
  length: 12, calm: true, face: { mimi: "smile" }, follow: readingGaze,
  draw(t, me) {
    const { x, y, roll, left, right, nod, tilt, turn } = readerAt(t, me);
    const hand = (side: number, down: number): Arm => ({
      x: 0.13 + side * x / 1000, y: 1.26 + (870 - y - down - side * 1.85 * roll) / 1000, z: 0.31,
      ex: 0.55, ey: -0.8, ez: -0.25, k: 0.54, fx: -0.3, fy: 0.8, fz: 0.24, px: -0.5, py: 0.25, pz: -0.8,
      i: 0.25, m: 0.25, o: 0.3, t: 0.5
    });
    return on(seated ? sitting(t, me) : stand(t, me), {
      np: 7 + 19 * nod, nw: turn * 35, nr: tilt, bp: 2, gaze: 0.2, L: hand(-1, left), R: hand(1, right)
    });
  },
  carried: (t, me) => ({ what: "book", hand: "both", wide: 0.27, turn: readerAt(t, me).roll, off: [0, 0.045, -0.042] })
});

/** 鹿乃まほろ's own movements: a singer who is on stage all day, and a little proud of it. */
export const MOVES: Partial<Record<MotionName, Move>> = {
  ...REPERTOIRE,
  stand: { length: 40, calm: true, draw: stand },
  curious: {
    length: 2.4,
    once: true,
    face: { sheena: "ponder", mimi: "smile" },
    draw: (t, me) => {
      const k = hold(t, 2.4, 0.32, 0.5);
      const tilt = way(me) * curve(t, [[0, 0], [0.48, 1], [1, 1], [1.45, -0.6], [1.9, -0.6], [2.4, 0]]);
      const ear = { ...RAISED, x: 0.19, y: 1.61, z: 0.09, k: 0.55, head: 1, px: -0.45, spread: 0.3 };
      const base = stand(t, me);
      return on(between(base, { ...base, [me.to < 0 ? "R" : "L"]: ear }, k), {
        hx: -0.02 * tilt, br: 4 * tilt, nr: 14 * tilt, bp: 7 * k, np: -9 * k
      });
    }
  },
  collar: {
    length: 3,
    once: true,
    face: { sheena: "calm", mimi: "soft" },
    draw: (t, me) => {
      const { k, L, R } = straighten(t, me);
      const base = stand(t, me);
      const hand = (side: "L" | "R", h: typeof L) => {
        if (!h) return base[side];
        const cuff = { ...HEART, x: 0.05 + h.x / 900, y: 1.41 - h.y / 1000, z: 0.19, fx: -0.4, fy: 0.75 };
        return between(base, { ...base, [side]: cuff }, h.k)[side];
      };
      return on(base, {
        L: hand("L", L), R: hand("R", R),
        np: 17 * k + nod(t, 2.25, 8), bp: 5 * k, gaze: 1 - k
      });
    }
  },
  paws: {
    length: 2.5,
    once: true,
    face: { sheena: "soft", mimi: "beam" },
    wink: (t) => hold(t - 1.42, 0.48, 0.09, 0.14),
    draw: (t, me) => {
      const k = hold(t, 2.5, 0.35, 0.4);
      const beat = wave(t - 0.35, 1.15) * k;
      const paw = (s: number): Arm => ({ ...HEART, ...FIST, x: 0.15 + 0.025 * s, y: 1.43 + 0.09 * s, z: 0.26, fx: 0.05, fy: 0.3, fz: 0.95, py: -1, pz: 0 });
      const base = stand(t, me);
      return on(between(base, { ...base, L: paw(-beat), R: paw(beat) }, k), {
        hx: 0.035 * beat, hy: -0.012 - 0.035 * (k - Math.abs(beat)), br: 3 * beat, nr: -9 * beat, bp: 5 * k
      });
    }
  },
  balance: {
    length: 3.6,
    once: true,
    face: { sheena: "smile", mimi: "joy" },
    mood: (t) => t > 1.8 && t < 2.3 ? "surprise" : undefined,
    draw: (t, me) => {
      const k = hold(t, 3.6, 0.55, 0.6);
      const up = hold(t - 0.48, 2.57, 0.45, 0.42);
      const sway = curve(t, [[0.5, 0], [1.4, -1], [2, 1], [2.34, -0.52], [2.65, 0.2], [3, 0]]);
      const wing = (s: number): Arm => ({ ...SIDE, ...FLAT, x: 0.61, y: 1.38 + 0.1 * s, z: 0.04, fx: 1, fy: 0.18 * s, px: 0, py: -1, k: 1 });
      const base = stand(t, me);
      return on(between(base, { ...base, L: wing(sway), R: wing(-sway) }, k), {
        hx: -0.075 * way(me) * k, hz: -0.04 * up, hp: 9 * up, np: -9 * up, hr: 4 * sway, br: -9 * sway, nr: 7 * sway,
        [me.to < 0 ? "l" : "r"]: { x: 0.08 * up, y: 0.17 * up, z: -0.28 * up, p: 38 * up }
      });
    }
  },
  walk: walking({ length: 0.98, reach: 0.17 }),
  skip: { length: SKIP.length, stride: ((2 * SKIP.reach) / 0.56) * PER_METRE, face: { mimi: "beam" }, draw: skip },

  /** A jump with both feet, landing on her toes. */
  hop: {
    length: 1.1,
    once: true,
    face: { mimi: "joy" },
    draw: (t, me) => {
      const y = curve(t, [[0.24, 0], [0.48, 0.17], [0.72, 0]]);
      const low = curve(t, [[0, 0], [0.2, 1], [0.32, 0], [0.7, 0], [0.82, 0.8], [1.08, 0]]);
      const arms = curve(t, [[0, 0], [0.2, -0.25], [0.46, 1], [0.8, 0.5], [1.08, 0]]);
      return on(stand(t, me), {
        y,
        hy: -0.012 - 0.1 * low,
        bp: 8 * low,
        np: -6 * arms + 4 * low,
        arms: { x: 0.35 + 0.1 * arms, y: 1.05 + 0.32 * arms, z: 0.05 + 0.08 * arms, k: 0.52, fx: 0.7, fy: -0.8 + 1.2 * arms, ...FLAT },
        legs: { x: -0.02, z: -0.08 * smooth(y / 0.1), p: 30 * smooth(y / 0.08) + 6 * low },
        r: { z: -0.2 * smooth(y / 0.12), y: 0.1 * smooth(y / 0.12) }
      });
    }
  },

  wave: {
    length: 2.8,
    once: true,
    face: { mimi: "beam" },
    draw: hello
  },

  /** Explaining, with an open hand. */
  tell: {
    length: 3.2,
    once: true,
    face: { mimi: "beam" },
    draw: (t, me) => {
      const k = hold(t, 3.2, 0.4, 0.5);
      const beat = beats(t, 0.5, 2.7, 3);
      const open: Arm = { x: 0.27, y: 1.33 + 0.05 * beat, z: 0.24, ex: 0.7, ey: -1, ez: -0.3, k: 1, fx: 0.35, fy: 0.45, fz: 0.7, px: -0.2, py: 1, pz: 0.1, i: 0.05, m: 0.15, o: 0.25, t: 0.05 };
      return on(between(stand(t, me), { ...stand(t, me), L: HIP, R: open }, k), { np: 2 + 4 * beat * k, nr: 4 * k, bw: 4 * k });
    }
  },

  stretch: {
    length: 3.8,
    once: true,
    face: { mimi: "soft" },
    draw: (t, me) => {
      const k = hold(t, 3.8, 0.95, 0.8);
      const sway = curve(t, [[0.9, 0], [1.6, 1], [2.4, -1], [3.1, 0]]);
      const up: Arm = {
        x: 0.125,
        y: 1.97,
        z: 0.09,
        ex: 1,
        ey: 0,
        ez: -0.25,
        k: 0.56,
        fx: -0.34,
        fy: 0.92,
        fz: 0.12,
        px: -0.25,
        py: 0.88,
        pz: 0.4,
        i: 0.4,
        m: 0.4,
        o: 0.4,
        t: 0.3
      };
      return on(arc(stand(t, me), { L: up, R: { ...up, y: 1.982 } }, k, true), {
        bp: -6 * k, br: 9 * sway, nr: 5 * sway, np: -6 * k, breath: k, legs: { p: 20 * k, x: -0.018 }
      });
    }
  },

  yawn: {
    length: 3.2,
    once: true,
    face: { mimi: "asleep" },
    draw: (t, me) => {
      const k = hold(t, 3.2, 0.8, 0.7);
      const cover: Arm = { x: 0.075, y: 1.54, z: 0.21, ex: 0.7, ey: -1, ez: 0, k: 1, fx: -0.75, fy: 0.65, fz: 0, px: -0.1, py: -0.1, pz: -1, ...FLAT, i: 0.15, m: 0.15, o: 0.2, head: 1 };
      return on(between(stand(t, me), { ...stand(t, me), R: cover, L: { ...FOLDED, y: 1.22, x: 0 } }, k), { np: -9 * k, nr: 5 * k, bp: -3 * k, breath: 1.6 * k });
    }
  },

  /** What a new dress deserves: once around, then hand on hip. */
  pose: {
    length: 4,
    once: true,
    face: { mimi: "beam" },
    draw: (t, me) => {
      const turn = smooth(t / 1.15);
      const k = smooth((t - 0.95) / 0.45) * smooth((4 - t) / 0.55);
      const spin = Math.sin(clamp(t / 1.15) * Math.PI);
      const base = stand(t, me);
      const flared: Arm = {
        ...SIDE,
        x: 0.35 + 0.14 * spin,
        y: 1.05 + 0.2 * spin,
        z: 0.05,
        k: 0.45 + 0.18 * spin,
        fx: 0.8,
        fy: -0.5 + 0.5 * spin,
        fz: 0.12,
        ...FLAT
      };
      const spun = between(base, { ...base, L: flared, R: flared }, spin);
      const end = {
        L: { ...HIP, k: 0.52 },
        R: { ...RAISED, x: 0.21, y: 1.6, z: 0.225, fx: -0.18, fy: 0.96, fz: 0.18, k: 0.54, ...PEACE, head: 1 }
      };
      return on(arc(spun, end, k), {
        yaw: 360 * turn + 8 * k,
        hx: 0.03 * k,
        hr: -4 * k,
        br: 6 * k,
        nr: 8 * k,
        nw: -8 * k,
        legs: { x: -0.02, p: 14 * spin },
        r: { z: 0.07 * k, x: 0.02 * k, t: 18 * k, p: 8 * k }
      });
    }
  },

  /** Around on her toes; the skirt does the rest. */
  twirl: {
    length: 1.9,
    once: true,
    face: { mimi: "joy" },
    draw: (t, me) => {
      const spin = Math.sin(clamp(t / 1.5) * Math.PI);
      return on(stand(t, me), {
        yaw: 360 * smooth(t / 1.5),
        y: 0.02 * spin,
        np: -3 * spin,
        arms: { x: 0.35 + 0.15 * spin, y: 1.05 + 0.3 * spin, z: 0.04, k: 0.52, fx: 0.8, fy: -0.6 + 0.9 * spin, ...FLAT },
        legs: { x: -0.03, p: 24 * spin },
        r: { y: 0.06 * spin, z: -0.07 * spin }
      });
    }
  },

  sit: { length: 60, calm: true, draw: sitting },
  sleep: {
    length: 60,
    calm: true,
    face: { mimi: "asleep" },
    draw: (t, me) => on(sitting(t, me), { bp: 9 + 1.5 * wave(t, 0.16), np: 20 + 3 * wave(t, 0.16, 0.1), nr: 11, gaze: 0, breath: 0.5 + 0.5 * wave(t, 0.16) })
  },

  /** Both fists up, twice. */
  cheer: {
    length: 2.4,
    once: true,
    face: { mimi: "joy" },
    draw: (t, me) => {
      const k = hold(t, 2.4, 0.3, 0.5);
      const punch = beats(t, 0.25, 1.85, 2);
      const up: Arm = { x: 0.23 + 0.04 * punch, y: 1.62 + 0.3 * punch, z: 0.13 - 0.06 * punch, ex: 1, ey: -0.6, ez: 0, k: 0.54, fx: 0.05, fy: 1, fz: 0, px: -0.6, py: 0, pz: 0.8, ...FIST };
      return on(between(stand(t, me), { ...stand(t, me), L: up, R: up }, k), {
        y: 0.06 * punch * k,
        hy: -0.012 - 0.05 * (1 - punch) * k,
        np: -7 * punch,
        nr: 4 * Math.sin(t * 4) * k,
        legs: { x: -0.01, p: 26 * punch },
        r: { z: -0.1 * punch * k, y: 0.07 * punch * k }
      });
    }
  },

  clap: {
    length: 2.2,
    once: true,
    face: { mimi: "joy" },
    draw: (t, me) => {
      const k = hold(t, 2.2, 0.35, 0.45);
      const apart = 0.5 + 0.5 * Math.cos((t - 0.35) * 21);
      const hand: Arm = { x: 0.035 + 0.09 * apart, y: 1.36, z: 0.25, ex: 1, ey: -0.6, ez: -0.2, k: 0.58, fx: -0.05, fy: 0.85, fz: 0.5, px: -1, py: 0, pz: 0, ...FLAT, i: 0.1, m: 0.1, o: 0.14 };
      if (waysOf(me.art).lap) {
        // Contact is set by the thickness of the palms, including in solo mode.
        const contact = me.art === "mai" ? 0.033 : me.art === "renako" ? 0.034 : 0.036;
        hand.x = contact + 0.09 * apart;
        hand.ex = 0.35;
        hand.ey = -1;
        hand.ez = -0.48;
        hand.i = 0.09;
        hand.m = 0.125;
        hand.o = 0.185;
        hand.t = 0.21;
      }
      return on(between(stand(t, me), { ...stand(t, me), L: hand, R: hand }, k), { np: 3 * k + 3 * apart * k, nr: 5 * Math.sin(t * 3.4) * k, hy: -0.012 - 0.012 * apart * k });
    }
  },

  think: {
    length: 4.2,
    rounds: 2,
    face: { mimi: "ponder" },
    draw: (t, me) => on(stand(t, me), { L: { ...HEART, x: -0.02, y: 1.24, z: 0.22, fx: -0.95, fy: 0.05, px: 0, py: -1, pz: -0.3 }, R: { ...CHIN, i: 0.1 + 0.25 * beats(t, 0, 4.2, 3) }, nr: 8 + 2 * wave(t, 0.24), np: -4, gaze: 0.5, bw: -4 })
  },

  /** Both hands to her cheeks, turning away a little. */
  shy: {
    length: 3.2,
    once: true,
    face: { mimi: "shy" },
    draw: (t, me) => {
      const k = hold(t, 3.2, 0.55, 0.62);
      const cheek: Arm = {
        x: 0.158,
        y: 1.515,
        z: 0.21,
        ex: 0.75,
        ey: -1,
        ez: -0.12,
        k: 0.52,
        fx: -0.35,
        fy: 0.9,
        fz: 0.12,
        px: -0.78,
        py: 0.1,
        pz: -0.58,
        ...FLAT,
        i: 0.12,
        m: 0.14,
        o: 0.2,
        t: 0.1,
        head: 1
      };
      return on(arc(stand(t, me), { L: cheek, R: cheek }, k), {
        bw: (-10 + 6 * Math.sin(t * 4.2)) * k,
        nw: (-8 + 4 * Math.sin(t * 4.2)) * k,
        np: 9 * k,
        nr: -7 * k,
        gaze: 1 - k,
        legs: { t: 7 - 14 * k, x: -0.018 },
        hy: -0.012 - 0.02 * k
      });
    }
  },

  /** Hands on her hips, looking away. */
  pout: {
    length: 3.2,
    once: true,
    face: { mimi: "pout" },
    draw: (t, me) => {
      const k = hold(t, 3.2, 0.35, 0.5);
      const huff = beats(t, 0.4, 0.9, 1);
      return on(between(stand(t, me), { ...stand(t, me), L: HIP, R: HIP }, k), { bw: 12 * k, nw: 20 * k, np: -6 * k, nr: -4 * k, hy: -0.012 - 0.02 * huff, bp: -4 * k, breath: 1.4 * huff, gaze: 1 - 0.8 * k });
    }
  },

  /** Eyes closed, one hand over her heart, humming to herself. */
  hum: {
    length: 5.2,
    rounds: 2,
    face: { mimi: "sing" },
    draw: (t, me) => {
      const s = wave(t, 1 / 2.6);
      return on(stand(0, me), {
        hx: 0.024 * s,
        hr: -3 * s,
        br: 5 * s,
        nr: 6 * wave(t, 1 / 2.6, -0.06),
        np: 2 - 3 * wave(t, 1 / 5.2),
        breath: 0.5 + 0.5 * wave(t, 1 / 2.6, 0.2),
        L: { ...SIDE, x: 0.36, y: 1.08 + 0.02 * s, z: 0.06 },
        R: { ...HEART, y: 1.37 + 0.008 * s },
        legs: { x: -0.018, t: 7, p: 0 },
        l: { p: 8 * clamp(s) },
        r: { p: 8 * clamp(-s) }
      });
    }
  },

  /** A real number: microphone, steps, and an arm to the audience. */
  dance: {
    length: 7.2,
    rounds: 1,
    face: { mimi: "beam" },
    wink: (t) => smooth((t - 5.5) / 0.12) * smooth((6.3 - t) / 0.15),
    draw: (t, me) => {
      const beat = t / 0.6;
      const side = Math.sin((beat * Math.PI) / 2);
      const bounce = Math.abs(Math.sin(beat * Math.PI));
      const k = hold(t, 7.2, 0.4, 0.5);
      // Two bars of steps, a turn, and a hand reaching out.
      const reach = smooth((t - 2.4) / 0.35) * smooth((3.9 - t) / 0.3);
      const spin = smooth((t - 4) / 0.9);
      const end = smooth((t - 5) / 0.35) * smooth((7.0 - t) / 0.3);
      const free: Arm = {
        ...SIDE,
        x: 0.36 + 0.07 * bounce + 0.06 * end,
        y: 1.18 + 0.12 * side + 0.22 * reach + 0.62 * end,
        z: 0.1 + 0.22 * reach,
        ex: 0.7,
        ey: -0.8,
        ez: -0.4,
        k: 1,
        fx: 0.7 - 0.4 * reach - 0.5 * end,
        fy: 0.1 + 0.2 * side + 0.8 * end,
        fz: 0.2 + 0.7 * reach,
        px: 0.1 - 0.4 * end,
        py: -0.8 + 1.5 * reach + 0.6 * end,
        pz: 0.2 + 0.7 * end,
        ...FLAT,
        ...(end > 0.5 && { m: 0.9, o: 1, t: 0.7 })
      };
      return on(between(stand(0, me), { ...stand(0, me), L: free, R: MIC }, k), {
        yaw: 360 * spin,
        x: 0.05 * side * (1 - spin) * k,
        hx: 0.03 * side * k,
        hy: -0.012 - 0.035 * (1 - bounce) * k,
        hr: -4 * side * k,
        br: 6 * side * k - 5 * end,
        nr: -5 * side * k + 8 * end,
        np: -3 * reach - 5 * end,
        gaze: 0.6,
        breath: 0.5,
        legs: { x: -0.005, t: 8, p: 10 * bounce * k },
        l: { y: 0.05 * clamp(side) * bounce, z: 0.05 * reach },
        r: { y: 0.05 * clamp(-side) * bounce, z: -0.05 * reach }
      });
    },
    carried: (t) => (t > 0.35 && t < 6.8 ? { what: "mic", hand: "R", wide: 0.075, turn: 24, off: [-0.01, 0.05, 0.03] } : null)
  },

  /** Notes in one hand, pencil in the other. */
  memo: {
    length: 4,
    rounds: 2,
    face: { mimi: "smile" },
    draw: (t, me) => {
      const write = wave(t, 2.2) * smooth(wave(t, 0.25) * 4 + 2);
      return on(stand(t, me), {
        np: 14 - 10 * beats(t, 2.6, 4, 1),
        nr: 3,
        bp: 3,
        gaze: 0.4,
        L: { x: 0.08, y: 1.27, z: 0.27, ex: 1, ey: -0.5, ez: -0.2, k: 1, fx: -0.2, fy: 0.7, fz: 0.5, px: -0.2, py: 0.6, pz: -0.8, i: 0.3, m: 0.3, o: 0.35, t: 0.5 },
        R: { x: 0.09 + 0.008 * write, y: 1.33, z: 0.3, ex: 1, ey: -0.4, ez: -0.2, k: 1, fx: -0.7, fy: -0.15, fz: 0.4, px: -0.4, py: -0.7, pz: -0.4, i: 0.55, m: 0.7, o: 0.85, t: 0.6 }
      });
    },
    carried: () => ({ what: "memo", hand: "L", wide: 0.15, turn: -4, off: [0.04, 0.03, 0.03] })
  },

  read: readBook(true),
  study: readBook(false),
  drowse: {
    length: 8,
    calm: true,
    face: { mimi: "calm" },
    draw: (t, me) => {
      const sink = curve(t, [[0, 0], [4.6, 1], [5, 1], [5.35, -0.15], [6.2, 0], [8, 0]]);
      return on(stand(t, me), { np: 4 + 17 * sink, nr: 5 + 5 * sink, bp: 3 + 4 * sink, gaze: 0.5 - 0.5 * clamp(sink), hy: -0.02 - 0.012 * clamp(sink), arms: FOLDED, R: { x: 0.02, y: 1.115, z: 0.27 } });
    }
  },

  eat: {
    length: 4.6,
    once: true,
    face: { mimi: "soft" },
    draw: (t, me) => {
      const k = hold(t, 4.6, 0.45, 0.5);
      const bite = beats(t, 0.9, 1.5, 1) + beats(t, 2.4, 3, 1);
      const hand: Arm = { x: 0.055, y: 1.41 + 0.075 * bite, z: 0.25 - 0.02 * bite, ex: 1, ey: -0.6, ez: -0.1, k: 1, fx: -0.4, fy: 0.85, fz: 0.2, px: -0.7, py: 0, pz: -0.7, i: 0.35, m: 0.35, o: 0.4, t: 0.5, head: 0.5 };
      return on(between(stand(t, me), { ...stand(t, me), L: hand, R: hand }, k), { np: 5 * k + 6 * bite, nr: 5 * Math.sin(t * 2.6) * k, gaze: 1 - 0.7 * k });
    },
    carried: (t) => (t > 0.3 && t < 4.1 ? { what: t > 1.2 ? "bitten" : "onigiri", hand: "both", wide: 0.12, off: [0, 0.055, 0.0] } : null)
  },

  cocoa: {
    length: 6,
    once: true,
    face: { mimi: "soft" },
    draw: (t, me) => {
      const { k, x, y, sip, support } = mug(t, me);
      const hand = { y: 1.47 - (y - 582) / 1050, z: 0.25 - 0.03 * sip, ex: 1, ey: -0.6, ez: -0.1, k: 1, fx: -0.5, fy: 0.5, fz: 0.5, px: -0.8, py: 0, pz: -0.5, i: 0.45, m: 0.45, o: 0.5, t: 0.4, head: 0.4 };
      const base = stand(t, me);
      const L = support === "free" ? base.L : { ...hand, x: 0.08 - x / 1000, y: hand.y - (support === "base" ? 0.06 : 0) };
      const R = { ...hand, x: 0.08 + x / 1000 };
      return on(between(base, { ...base, L, R }, k), { np: 5 * k - 4 * sip, nr: 3 * k, breath: k, gaze: 1 - 0.6 * k });
    },
    carried: (t, me) => {
      const { support, k } = mug(t, me);
      const single = support === "free";
      return k > 0.45 ? { what: "cocoa", hand: single ? "R" : "both", wide: 0.13, off: [single ? -0.037 : 0, 0.045, 0] } : null;
    }
  },

  /** With her rabbit, swaying. */
  cuddle: {
    length: 24,
    calm: true,
    draw: (t, me) => {
      const s = wave(t, 0.16);
      const hug: Arm = { x: 0.03, y: 1.27, z: 0.24, ex: 1, ey: -0.5, ez: -0.2, k: 1, fx: -0.9, fy: 0.15, fz: 0.2, px: -0.1, py: 0, pz: -1, i: 0.3, m: 0.3, o: 0.3, t: 0.2 };
      return on(stand(0, me), { hx: 0.018 * s, br: 3.5 * s, nr: 6 + 4 * s, np: 6, breath: 0.5 + 0.5 * wave(t, 0.2), L: hug, R: { ...hug, y: 1.2 } });
    },
    carried: () => ({ what: "rabbit", hand: "both", wide: 0.26, off: [0, 0.09, 0.0] })
  },

  /** Hand over her eyes, once along the horizon. */
  look: {
    length: 3.4,
    once: true,
    face: { mimi: "smile" },
    draw: (t, me) => {
      const k = hold(t, 3.4, 0.4, 0.5);
      const pan = curve(t, [[0.4, 0], [1, -1], [1.5, -1], [2.4, 1], [2.8, 1], [3.3, 0]]);
      const shade: Arm = { x: 0.15, y: 1.76, z: 0.19, ex: 1, ey: -0.4, ez: 0.1, k: 0.54, fx: -0.95, fy: 0.12, fz: 0.15, px: 0, py: -0.9, pz: 0.25, ...FLAT, i: 0.08, m: 0.08, o: 0.12, head: 1 };
      return on(between(stand(t, me), { ...stand(t, me), R: shade, L: HIP }, k), { bw: 16 * pan, nw: 22 * pan, br: 4 * pan, hx: 0.02 * pan, bp: 6 * k, gaze: 1 - k, legs: { x: -0.018, t: 7, p: 10 * k } });
    }
  },

  /** Down to look at you from below. */
  peek: {
    length: 3,
    once: true,
    face: { mimi: "beam" },
    draw: (t, me) => {
      const k = hold(t, 3, 0.45, 0.5);
      const behind: Arm = { x: 0.05, y: 1.12, z: -0.2, ex: 1, ey: 0.2, ez: -0.4, k: 0.8, fx: -0.6, fy: -0.7, fz: -0.1, px: 0, py: 0, pz: -1, ...EASY };
      return on(between(stand(t, me), { ...stand(t, me), L: behind, R: behind }, k), { hp: 14 * k, bp: 10 * k, hz: -0.06 * k, np: -20 * k, nr: 11 * k, bw: 5 * k, r: { z: -0.06 * k, p: 16 * k } });
    }
  },

  /** Smooths one of the long tails. */
  tuck: {
    length: 3.6,
    once: true,
    face: { mimi: "calm" },
    draw: (t, me) => {
      const k = hold(t, 3.6, 0.56, 0.56);
      const down = curve(t, [[0.5, 0], [1.6, 1], [1.95, 0.12], [3, 1]]);
      const comb: Arm = {
        x: 0.278 + 0.03 * down,
        y: 1.55 - 0.28 * down,
        z: 0.155 + 0.025 * down,
        ex: 0.85,
        ey: -0.82,
        ez: -0.25,
        k: 0.48,
        fx: -0.24 + 0.16 * down,
        fy: 0.72 - 1.12 * down,
        fz: 0.34,
        px: -0.72,
        py: 0.08,
        pz: -0.62,
        i: 0.3,
        m: 0.32,
        o: 0.36,
        t: 0.35,
        head: 0.35
      };
      return on(arc(stand(t, me), { R: comb, L: { ...HEART, y: 1.24, x: 0.04, fx: -0.82, fy: 0.15, fz: 0.48, k: 0.52 } }, k), {
        nr: 11 * k, nw: 9 * k, np: 4 * k, br: -3 * k, gaze: 1 - 0.6 * k
      });
    }
  },

  /** Rocks from heel to toe, hands behind her back. */
  rock: {
    length: 3.2,
    rounds: 1,
    face: { mimi: "beam" },
    draw: (t, me) => {
      const k = hold(t, 3.2, 0.45, 0.45);
      const s = Math.sin(t * Math.PI * 1.25);
      const behind: Arm = { x: 0.05, y: 1.12, z: -0.2, ex: 1, ey: 0.2, ez: -0.4, k: 0.8, fx: -0.6, fy: -0.7, fz: -0.1, px: 0, py: 0, pz: -1, ...EASY };
      return on(between(stand(0, me), { ...stand(0, me), L: behind, R: behind }, k), { br: 4 * s * k, nr: 7 * s * k, bw: 7 * s * k, np: -2 * k, legs: { x: -0.018, t: 7, p: (11 + 11 * s) * k } });
    }
  },

  nod: { length: 1.4, once: true, face: { mimi: "beam" }, draw: (t, me) => on(stand(t, me), { np: nod(t, 0.1, 14) + nod(t, 0.62, 10), bp: nod(t, 0.1, 3), hy: -0.012 - 0.01 * beats(t, 0.1, 1.1, 2) }) },

  startle: {
    length: 1.6,
    once: true,
    face: { mimi: "surprise" },
    draw: (t, me) => {
      const k = curve(t, [[0, 0], [0.28, 1], [0.82, 0.82], [1.55, 0]]);
      const hands: Arm = {
        x: 0.225,
        y: 1.46,
        z: 0.22,
        ex: 0.86,
        ey: -0.9,
        ez: -0.15,
        k: 0.5,
        fx: -0.12,
        fy: 0.94,
        fz: 0.28,
        px: 0.12,
        py: -0.14,
        pz: 0.95,
        ...FLAT,
        spread: 1.2
      };
      return on(arc(stand(t, me), { L: hands, R: hands }, k), {
        y: curve(t, [[0, 0], [0.22, 0.055], [0.46, 0]]), bp: -6 * k, np: -4 * k, hy: -0.012 - 0.026 * k, legs: { x: 0, p: 12 * k, t: 2 }
      });
    }
  },

  lifted: {
    length: 1.7,
    face: { mimi: "surprise" },
    draw: (t, me) => {
      const kick = wave(t, 1 / 0.85);
      const arm = (s: number): Arm => ({ ...SIDE, x: 0.46, y: 1.42 + 0.08 * s, z: 0.08, k: 1, fx: 0.8, fy: 0.3 + 0.3 * s, fz: 0.1, px: 0, py: -1, pz: 0.2, ...FLAT, spread: 0.8 });
      return {
        y: 0.14,
        bp: 4,
        br: 3 * wave(t, 1 / 1.7),
        np: 7,
        nr: 5 * wave(t, 1 / 1.7, 0.1),
        breath: 0.6,
        L: arm(kick),
        R: arm(-kick),
        legs: { x: -0.01, t: 4 },
        l: { z: 0.14 * kick, y: 0.08 + 0.06 * Math.abs(kick), p: 30 - 14 * kick },
        r: { z: -0.14 * kick, y: 0.08 + 0.06 * Math.abs(kick), p: 30 + 14 * kick }
      };
    }
  },

  land: {
    length: 1.05,
    once: true,
    draw: (t, me) => {
      const low = curve(t, [[0, 0.1], [0.14, 1], [0.42, 0.35], [0.56, 0.42], [1, 0]]);
      return on(stand(t, me), { hy: -0.012 - 0.16 * low, bp: 16 * low, hp: 5 * low, np: 4 * low, arms: { x: 0.35 + 0.1 * low, y: 1.05 + 0.18 * low, z: 0.05 + 0.1 * low, fx: 0.8, fy: -0.4, ...FLAT }, legs: { x: 0.01 * low, t: 7, k: 0.1 } });
    }
  },

  /** A heart for you, made with both hands. */
  hug: {
    length: 3.6,
    once: true,
    face: { mimi: "soft" },
    draw: (t, me) => {
      const k = hold(t, 3.6, 0.5, 0.5);
      const push = 0.03 * beats(t, 0.7, 2.7, 2);
      const half: Arm = { x: 0.075, y: 1.4, z: 0.23 + push, ex: 1, ey: -0.55, ez: -0.2, k: 1, fx: -0.42, fy: 0.9, fz: 0.1, px: -0.55, py: -0.6, pz: 0.3, i: 0.62, m: 0.66, o: 0.7, t: 0 };
      return on(between(stand(t, me), { ...stand(t, me), L: half, R: half }, k), { nr: 7 * Math.sin(t * 2.4) * k, np: 3 * k, br: 3 * Math.sin(t * 2.4) * k, r: { z: -0.05 * k, p: 16 * k } });
    }
  },
  hold: {
    length: 3,
    once: true,
    face: { mimi: "beam" },
    draw: (t, me) => {
      const k = hold(t, 3, 0.45, 0.5);
      return on(between(stand(t, me), { ...stand(t, me), R: { x: 0.25, y: 1.36, z: 0.32, ex: 0.7, ey: -1, ez: -0.2, k: 1, fx: 0.3, fy: 0.55, fz: 0.75, px: -0.1, py: 0.8, pz: 0.5, ...FLAT, i: 0.05, m: 0.1, o: 0.16 }, L: FOLDED }, k), { bp: 5 * k, np: -2 * k, nr: 5 * k });
    }
  },

  bow: {
    length: 2.3,
    once: true,
    face: { mimi: "soft" },
    draw: (t, me) => {
      const k = curve(t, [[0, 0], [0.65, 1], [1.25, 1], [2.1, 0]]);
      const ready = smooth(t / 0.3) * smooth((2.3 - t) / 0.4);
      return on(between(stand(t, me), { ...stand(t, me), L: FOLDED, R: { ...FOLDED, y: 1.115, z: 0.27, x: 0.02 } }, ready), { hp: 20 * k, bp: 18 * k, np: 8 * k, hz: -0.07 * k, gaze: 1 - k });
    }
  },

  /** Two fingers beside her eye, and a wink. */
  peace: {
    length: 2.8,
    once: true,
    face: { mimi: "beam" },
    wink: (t) => smooth((t - 0.55) / 0.12) * smooth((2.2 - t) / 0.18),
    draw: (t, me) => {
      const k = hold(t, 2.8, 0.38, 0.5);
      return on(between(stand(t, me), { ...stand(t, me), R: { ...RAISED, x: 0.2, y: 1.6, z: 0.22, fx: -0.18, fy: 1, ...PEACE, head: 1 }, L: HIP }, k), { hx: 0.028 * k, hr: -4 * k, br: 6 * k, nr: 11 * k, nw: -5 * k, bp: 3 * k, l: { p: 14 * k, z: -0.04 * k } });
    }
  }
};

/** In her own way, or with someone, or as everybody does it. Not everything the drawn girls do has been built; then she strikes a pose. */
export const moveOf = (name: MotionName, art = "mahoro3d"): Move => waysOf(art).moves?.[name] ?? (art === "mahoro3d" ? undefined : TOGETHER[name]) ?? MOVES[name] ?? (MOVES.pose as Move);
