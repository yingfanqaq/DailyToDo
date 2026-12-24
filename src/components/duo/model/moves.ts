import type { MotionName, Prop, Self, Timing } from "../rig/motions";
import { clamp, curve, smooth, wave } from "../rig/pose";
import { between, on, type Sketch } from "./pose";

/** Pixels of the drawings per metre, so that built and drawn figures share stage and window. */
export const PER_METRE = 1090;

/** Something in her hands: which hand or both, how wide (metres), and where from the palm. */
export interface Carried {
  what: Prop;
  hand: "L" | "R" | "both";
  wide: number;
  turn?: number;
  off?: [x: number, y: number, z: number];
}

export interface Move extends Timing {
  draw: (t: number, me: Self) => Sketch;
  carried?: (t: number) => Carried | null;
  /** 0..1, closes one eye. */
  wink?: (t: number) => number;
}

type Arm = NonNullable<Sketch["L"]>;

const hold = (t: number, length: number, rise = 0.4, fall = 0.45) => smooth(t / rise) * smooth((length - t) / fall);
/** 0 to 1 and back, `n` times between `from` and `to`. */
const beats = (t: number, from: number, to: number, n: number) => (t < from || t > to ? 0 : (1 - Math.cos(((t - from) / (to - from)) * n * Math.PI * 2)) / 2);

// --- hands ---------------------------------------------------------------------------------

const FIST = { i: 0.95, m: 1, o: 1, t: 0.9 };
const FLAT = { i: 0.04, m: 0.06, o: 0.1, t: 0.05 };
const EASY = { i: 0.2, m: 0.3, o: 0.38, t: 0.2 };
/** Two fingers up. */
const PEACE = { i: 0, m: 0, o: 1, t: 1, spread: 1.6 };

/** By her side, clear of the skirt, fingers a little spread as on a stage. */
const SIDE: Arm = { x: 0.35, y: 1.05, z: 0.05, k: 0.55, fx: 0.55, fy: -0.8, fz: 0.12, px: -0.75, py: -0.5, pz: 0, ...EASY };
/** Folded in front of her. */
const FOLDED: Arm = { x: 0.055, y: 1.13, z: 0.255, ex: 1, ey: -0.1, ez: -0.35, k: 0.9, fx: -0.62, fy: -0.75, fz: 0.1, px: -0.15, py: -0.2, pz: -1, ...EASY };
/** On her hip. */
const HIP: Arm = { x: 0.185, y: 1.2, z: 0.045, ex: 1, ey: 0.1, ez: -0.35, k: 1, fx: -0.5, fy: -0.35, fz: 0.75, px: -0.85, py: -0.1, pz: -0.55, i: 0.2, m: 0.25, o: 0.3, t: 0.1, hips: 0.7 };
/** Up beside her head, palm to the front. */
const RAISED: Arm = { x: 0.34, y: 1.62, z: 0.14, ex: 0.8, ey: -1, ez: -0.1, k: 1, fx: 0.12, fy: 1, fz: 0.05, px: 0, py: 0, pz: 1, ...FLAT, spread: 0.6 };
/** At her chest, over the ribbon. */
const HEART: Arm = { x: 0.06, y: 1.36, z: 0.24, ex: 0.9, ey: -0.7, ez: -0.2, k: 1, fx: -0.75, fy: 0.6, fz: 0.1, px: -0.1, py: 0, pz: -1, ...EASY };
/** A finger to her chin. */
const CHIN: Arm = { x: 0.085, y: 1.475, z: 0.205, ex: 0.7, ey: -1, ez: 0, k: 1, fx: -0.35, fy: 0.9, fz: -0.25, px: -0.4, py: -0.2, pz: -1, i: 0.15, m: 0.9, o: 1, t: 0.6, head: 0.6 };
/** With the microphone at her mouth. */
const MIC: Arm = { x: 0.1, y: 1.475, z: 0.225, ex: 0.8, ey: -0.9, ez: 0, k: 1, fx: -0.7, fy: 0.35, fz: 0.3, px: -0.5, py: 0, pz: -0.8, ...FIST, head: 0.5 };

// --- standing and going ----------------------------------------------------------------------

/** On a stage even when nothing happens: weight on one leg, slowly over to the other. */
function stand(t: number): Sketch {
  const s = curve(((t + 5) % 20), [[0, -1], [8, -1], [10, 1], [18, 1], [20, -1]]);
  const slow = wave(t, 0.11);
  const breath = 0.5 + 0.5 * wave(t, 0.23);
  return {
    hx: 0.022 * s,
    hr: -2.6 * s,
    hw: 3 * s,
    br: 3.6 * s,
    bw: -2 * s,
    np: 1.5 + wave(t, 0.07),
    nr: -2.4 * s + 1.4 * slow,
    breath,
    L: { ...SIDE, y: 1.05 + 0.006 * breath, z: 0.05 + 0.012 * slow },
    R: { ...SIDE, y: 1.05 + 0.006 * breath, z: 0.05 - 0.012 * slow },
    legs: { x: -0.018, t: 7 },
    // The free leg rests a little ahead.
    l: { z: 0.035 * clamp(s), p: 5 * clamp(s), k: -0.1 },
    r: { z: 0.035 * clamp(-s), p: 5 * clamp(-s), k: -0.1 }
  };
}

function foot(phase: number, stride: number, lift: number) {
  const p = phase - Math.floor(phase);
  if (p < 0.56) {
    const k = p / 0.56;
    return { z: stride * (1 - 2 * k), y: 0, p: curve(k, [[0, -14], [0.16, 0], [0.62, 0], [1, 36]]) };
  }
  const k = (p - 0.56) / 0.44;
  return { z: -stride + 2 * stride * smooth(k), y: Math.sin(k * Math.PI) ** 0.9 * lift, p: curve(k, [[0, 36], [0.35, 26], [0.8, -10], [1, -14]]) };
}

const WALK = { length: 0.98, reach: 0.17 };
const SKIP = { length: 0.84, reach: 0.21 };
const strideOf = ({ reach }: { reach: number }) => ((2 * reach) / 0.56) * PER_METRE;

function walk(t: number, { dir }: Self): Sketch {
  const p = t / WALK.length;
  const swing = Math.sin(p * Math.PI * 2 + 0.35);
  const arm = (s: number): Arm => ({ ...SIDE, x: 0.3, y: 1.05 + 0.02 * Math.abs(s), z: 0.05 + 0.14 * s, fx: 0.3, fy: -0.9, fz: 0.25 });
  return {
    yaw: dir * 66,
    hy: -0.026 + 0.012 * Math.cos(p * Math.PI * 4 - 0.6),
    hw: -7 * Math.sin(p * Math.PI * 2),
    hr: 3 * Math.cos(p * Math.PI * 2),
    bp: 2,
    bw: 12 * Math.sin(p * Math.PI * 2),
    br: -2.5 * Math.cos(p * Math.PI * 2),
    nw: -dir * 30 - 5 * Math.sin(p * Math.PI * 2),
    nr: 1.5 * Math.cos(p * Math.PI * 2),
    np: 1,
    gaze: 0.6,
    breath: 0.5,
    L: arm(-swing),
    R: arm(swing),
    legs: { x: -0.03, t: 2 },
    l: foot(p + 0.5, WALK.reach, 0.075),
    r: foot(p, WALK.reach, 0.075)
  };
}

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

/** Down on the floor, the skirt spread around her. */
function sitting(t: number): Sketch {
  const lap: Arm = { x: 0.06, y: 1.1, z: 0.26, ex: 1, ey: 0, ez: -0.5, k: 1, fx: -0.55, fy: -0.35, fz: 0.75, px: -0.1, py: -1, pz: -0.3, ...EASY, hips: 1 };
  return {
    hy: -0.86,
    hx: 0.012 * wave(t, 0.08),
    bp: 2,
    br: 2 * wave(t, 0.08),
    np: 2,
    nr: 4 * wave(t, 0.09, 0.2),
    breath: 0.5 + 0.5 * wave(t, 0.22),
    L: lap,
    R: { ...lap, x: 0.03, y: 1.115, z: 0.27 },
    legs: { x: 0.01, y: -0.04, z: -0.3, p: 120, k: 0.2 }
  };
}

const nod = (t: number, at: number, depth = 11) => depth * beats(t, at, at + 0.5, 1);

/** 鹿乃まほろ's own movements: a singer who is on stage all day, and a little proud of it. */
export const MOVES: Partial<Record<MotionName, Move>> = {
  stand: { length: 40, calm: true, draw: stand },
  walk: { length: WALK.length, stride: strideOf(WALK), draw: walk },
  skip: { length: SKIP.length, stride: strideOf(SKIP), face: { mimi: "beam" }, draw: skip },

  /** A jump with both feet, landing on her toes. */
  hop: {
    length: 1.1,
    once: true,
    face: { mimi: "joy" },
    draw: (t) => {
      const y = curve(t, [[0.24, 0], [0.48, 0.17], [0.72, 0]]);
      const low = curve(t, [[0, 0], [0.2, 1], [0.32, 0], [0.7, 0], [0.82, 0.8], [1.08, 0]]);
      const arms = curve(t, [[0, 0], [0.2, -0.25], [0.46, 1], [0.8, 0.5], [1.08, 0]]);
      return on(stand(t), {
        y,
        hy: -0.012 - 0.1 * low,
        bp: 8 * low,
        np: -6 * arms + 4 * low,
        arms: { x: 0.35 + 0.1 * arms, y: 1.05 + 0.32 * arms, z: 0.05 + 0.08 * arms, fx: 0.7, fy: -0.8 + 1.2 * arms, ...FLAT },
        legs: { x: -0.02, z: -0.08 * smooth(y / 0.1), p: 30 * smooth(y / 0.08) + 6 * low },
        r: { z: -0.2 * smooth(y / 0.12), y: 0.1 * smooth(y / 0.12) }
      });
    }
  },

  /** Up on her toes, the whole arm. */
  wave: {
    length: 2.6,
    once: true,
    face: { mimi: "beam" },
    draw: (t) => {
      const k = hold(t, 2.6, 0.45, 0.5);
      const s = Math.sin(t * 11) * smooth((t - 0.3) / 0.3);
      return on(between(stand(t), { ...stand(t), R: { ...RAISED, x: 0.33 + 0.07 * s, fx: 0.1 + 0.42 * s } }, k), {
        hr: 2.5 * k,
        br: -5 * k,
        nr: 7 * k,
        bw: -5 * k,
        l: { p: 12 * k, z: -0.03 * k }
      });
    }
  },

  /** Explaining, with an open hand. */
  tell: {
    length: 3.2,
    once: true,
    face: { mimi: "beam" },
    draw: (t) => {
      const k = hold(t, 3.2, 0.4, 0.5);
      const beat = beats(t, 0.5, 2.7, 3);
      const open: Arm = { x: 0.27, y: 1.33 + 0.05 * beat, z: 0.24, ex: 0.7, ey: -1, ez: -0.3, k: 1, fx: 0.35, fy: 0.45, fz: 0.7, px: -0.2, py: 1, pz: 0.1, i: 0.05, m: 0.15, o: 0.25, t: 0.05 };
      return on(between(stand(t), { ...stand(t), L: HIP, R: open }, k), { np: 2 + 4 * beat * k, nr: 4 * k, bw: 4 * k });
    }
  },

  stretch: {
    length: 3.8,
    once: true,
    face: { mimi: "soft" },
    draw: (t) => {
      const k = hold(t, 3.8, 0.9, 0.7);
      const sway = curve(t, [[0.9, 0], [1.6, 1], [2.4, -1], [3.1, 0]]);
      const up: Arm = { x: 0.055, y: 2.0, z: 0.05, ex: 1, ey: 0, ez: -0.5, k: 1, fx: -0.5, fy: 0.6, fz: 0, px: 0, py: 1, pz: 0.1, i: 0.4, m: 0.4, o: 0.4, t: 0.3 };
      return on(between(stand(t), { ...stand(t), L: up, R: { ...up, y: 2.012 } }, k), { bp: -6 * k, br: 9 * sway, nr: 5 * sway, np: -6 * k, breath: k, legs: { p: 20 * k, x: -0.018 } });
    }
  },

  yawn: {
    length: 3.2,
    once: true,
    face: { mimi: "asleep" },
    draw: (t) => {
      const k = hold(t, 3.2, 0.8, 0.7);
      const cover: Arm = { x: 0.075, y: 1.54, z: 0.21, ex: 0.7, ey: -1, ez: 0, k: 1, fx: -0.75, fy: 0.65, fz: 0, px: -0.1, py: -0.1, pz: -1, ...FLAT, i: 0.15, m: 0.15, o: 0.2, head: 1 };
      return on(between(stand(t), { ...stand(t), R: cover, L: { ...FOLDED, y: 1.22, x: 0 } }, k), { np: -9 * k, nr: 5 * k, bp: -3 * k, breath: 1.6 * k });
    }
  },

  /** What a new dress deserves: once around, then hand on hip. */
  pose: {
    length: 4,
    once: true,
    face: { mimi: "beam" },
    draw: (t) => {
      const turn = smooth(t / 1.15);
      const k = smooth((t - 0.95) / 0.4) * smooth((4 - t) / 0.5);
      const spin = Math.sin(clamp(t / 1.15) * Math.PI);
      return on(between(stand(t), { ...stand(t), L: HIP, R: { ...RAISED, x: 0.2, y: 1.6, z: 0.22, fx: -0.18, fy: 1, ...PEACE, head: 1 } }, k), {
        yaw: 360 * turn + 8 * k,
        hx: 0.03 * k,
        hr: -4 * k,
        br: 6 * k,
        nr: 8 * k,
        nw: -8 * k,
        ...(spin > 0.02 && k < 0.02 && { arms: { x: 0.35 + 0.14 * spin, y: 1.05 + 0.2 * spin, z: 0.05, fx: 0.8, fy: -0.5 + 0.5 * spin, ...FLAT } }),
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
    draw: (t) => {
      const spin = Math.sin(clamp(t / 1.5) * Math.PI);
      return on(stand(t), {
        yaw: 360 * smooth(t / 1.5),
        y: 0.02 * spin,
        np: -3 * spin,
        arms: { x: 0.35 + 0.15 * spin, y: 1.05 + 0.3 * spin, z: 0.04, fx: 0.8, fy: -0.6 + 0.9 * spin, ...FLAT },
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
    draw: (t) => on(sitting(t), { bp: 9 + 1.5 * wave(t, 0.16), np: 20 + 3 * wave(t, 0.16, 0.1), nr: 11, gaze: 0, breath: 0.5 + 0.5 * wave(t, 0.16) })
  },

  /** Both fists up, twice. */
  cheer: {
    length: 2.4,
    once: true,
    face: { mimi: "joy" },
    draw: (t) => {
      const k = hold(t, 2.4, 0.3, 0.5);
      const punch = beats(t, 0.25, 1.85, 2);
      const up: Arm = { x: 0.23 + 0.04 * punch, y: 1.62 + 0.3 * punch, z: 0.13 - 0.06 * punch, ex: 1, ey: -0.6, ez: 0, k: 1, fx: 0.05, fy: 1, fz: 0, px: -0.6, py: 0, pz: 0.8, ...FIST };
      return on(between(stand(t), { ...stand(t), L: up, R: up }, k), {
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
    draw: (t) => {
      const k = hold(t, 2.2, 0.35, 0.45);
      const apart = 0.5 + 0.5 * Math.cos((t - 0.35) * 21);
      const hand: Arm = { x: 0.035 + 0.09 * apart, y: 1.36, z: 0.25, ex: 1, ey: -0.6, ez: -0.2, k: 1, fx: -0.05, fy: 0.85, fz: 0.5, px: -1, py: 0, pz: 0, ...FLAT, i: 0.1, m: 0.1, o: 0.14 };
      return on(between(stand(t), { ...stand(t), L: hand, R: hand }, k), { np: 3 * k + 3 * apart * k, nr: 5 * Math.sin(t * 3.4) * k, hy: -0.012 - 0.012 * apart * k });
    }
  },

  think: {
    length: 4.2,
    rounds: 2,
    face: { mimi: "ponder" },
    draw: (t) => on(stand(t), { L: { ...HEART, x: -0.02, y: 1.24, z: 0.22, fx: -0.95, fy: 0.05, px: 0, py: -1, pz: -0.3 }, R: { ...CHIN, i: 0.1 + 0.25 * beats(t, 0, 4.2, 3) }, nr: 8 + 2 * wave(t, 0.24), np: -4, gaze: 0.5, bw: -4 })
  },

  /** Both hands to her cheeks, turning away a little. */
  shy: {
    length: 3.2,
    once: true,
    face: { mimi: "shy" },
    draw: (t) => {
      const k = hold(t, 3.2, 0.5, 0.6);
      const cheek: Arm = { x: 0.13, y: 1.545, z: 0.15, ex: 0.6, ey: -1, ez: 0.2, k: 1, fx: -0.2, fy: 0.95, fz: -0.1, px: -0.75, py: 0, pz: -0.6, ...FLAT, i: 0.12, m: 0.14, o: 0.2, t: 0.1, head: 1 };
      return on(between(stand(t), { ...stand(t), L: cheek, R: cheek }, k), {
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
    draw: (t) => {
      const k = hold(t, 3.2, 0.35, 0.5);
      const huff = beats(t, 0.4, 0.9, 1);
      return on(between(stand(t), { ...stand(t), L: HIP, R: HIP }, k), { bw: 12 * k, nw: 20 * k, np: -6 * k, nr: -4 * k, hy: -0.012 - 0.02 * huff, bp: -4 * k, breath: 1.4 * huff, gaze: 1 - 0.8 * k });
    }
  },

  /** Eyes closed, one hand over her heart, humming to herself. */
  hum: {
    length: 5.2,
    rounds: 2,
    face: { mimi: "sing" },
    draw: (t) => {
      const s = wave(t, 1 / 2.6);
      return on(stand(0), {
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
    draw: (t) => {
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
      return on(between(stand(0), { ...stand(0), L: free, R: MIC }, k), {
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
    draw: (t) => {
      const write = wave(t, 2.2) * smooth(wave(t, 0.25) * 4 + 2);
      return on(stand(t), {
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

  read: {
    length: 24,
    calm: true,
    face: { mimi: "smile" },
    eyes: () => [0, 0.75],
    draw: (t) => {
      const book: Arm = { x: 0.09, y: 1.24, z: 0.26, ex: 1, ey: -0.6, ez: -0.2, k: 1, fx: -0.25, fy: 0.8, fz: 0.45, px: -0.5, py: 0.25, pz: -0.8, i: 0.25, m: 0.25, o: 0.3, t: 0.5 };
      return on(stand(t), { np: 15 + 1.5 * wave(t, 0.1), nr: 3 * wave(t, 0.06), bp: 2, gaze: 0.3, L: book, R: { ...book, x: 0.09 - 0.12 * beats(t, 11, 12, 1), y: 1.24 + 0.05 * beats(t, 11, 12, 1) } });
    },
    carried: () => ({ what: "book", hand: "both", wide: 0.27, off: [0, 0.045, 0.02] })
  },
  study: {
    length: 24,
    calm: true,
    face: { mimi: "smile" },
    eyes: () => [0, 0.75],
    draw: (t, me) => moveOf("read").draw(t, me),
    carried: () => ({ what: "book", hand: "both", wide: 0.27, off: [0, 0.045, 0.02] })
  },
  drowse: {
    length: 8,
    calm: true,
    face: { mimi: "calm" },
    draw: (t) => {
      const sink = curve(t, [[0, 0], [4.6, 1], [5, 1], [5.35, -0.15], [6.2, 0], [8, 0]]);
      return on(stand(t), { np: 4 + 17 * sink, nr: 5 + 5 * sink, bp: 3 + 4 * sink, gaze: 0.5 - 0.5 * clamp(sink), hy: -0.02 - 0.012 * clamp(sink), arms: FOLDED, R: { x: 0.02, y: 1.115, z: 0.27 } });
    }
  },

  eat: {
    length: 4.6,
    once: true,
    face: { mimi: "soft" },
    draw: (t) => {
      const k = hold(t, 4.6, 0.45, 0.5);
      const bite = beats(t, 0.9, 1.5, 1) + beats(t, 2.4, 3, 1);
      const hand: Arm = { x: 0.055, y: 1.41 + 0.075 * bite, z: 0.25 - 0.02 * bite, ex: 1, ey: -0.6, ez: -0.1, k: 1, fx: -0.4, fy: 0.85, fz: 0.2, px: -0.7, py: 0, pz: -0.7, i: 0.35, m: 0.35, o: 0.4, t: 0.5, head: 0.5 };
      return on(between(stand(t), { ...stand(t), L: hand, R: hand }, k), { np: 5 * k + 6 * bite, nr: 5 * Math.sin(t * 2.6) * k, gaze: 1 - 0.7 * k });
    },
    carried: (t) => (t > 0.3 && t < 4.1 ? { what: t > 1.2 ? "bitten" : "onigiri", hand: "both", wide: 0.12, off: [0, 0.055, 0.0] } : null)
  },

  cocoa: {
    length: 4.8,
    once: true,
    face: { mimi: "soft" },
    draw: (t) => {
      const k = hold(t, 4.8, 0.45, 0.5);
      const sip = beats(t, 1.4, 3, 1);
      const hand: Arm = { x: 0.06, y: 1.34 + 0.13 * sip, z: 0.25 - 0.03 * sip, ex: 1, ey: -0.6, ez: -0.1, k: 1, fx: -0.5, fy: 0.5, fz: 0.5, px: -0.8, py: 0, pz: -0.5, i: 0.45, m: 0.45, o: 0.5, t: 0.4, head: 0.4 };
      return on(between(stand(t), { ...stand(t), L: hand, R: hand }, k), { np: 5 * k - 4 * sip, nr: 3 * k, breath: k, gaze: 1 - 0.6 * k });
    },
    carried: (t) => (t > 0.3 && t < 4.3 ? { what: "cocoa", hand: "both", wide: 0.13, off: [0, 0.045, 0.0] } : null)
  },

  /** With her rabbit, swaying. */
  cuddle: {
    length: 24,
    calm: true,
    draw: (t) => {
      const s = wave(t, 0.16);
      const hug: Arm = { x: 0.03, y: 1.27, z: 0.24, ex: 1, ey: -0.5, ez: -0.2, k: 1, fx: -0.9, fy: 0.15, fz: 0.2, px: -0.1, py: 0, pz: -1, i: 0.3, m: 0.3, o: 0.3, t: 0.2 };
      return on(stand(0), { hx: 0.018 * s, br: 3.5 * s, nr: 6 + 4 * s, np: 6, breath: 0.5 + 0.5 * wave(t, 0.2), L: hug, R: { ...hug, y: 1.2 } });
    },
    carried: () => ({ what: "rabbit", hand: "both", wide: 0.26, off: [0, 0.09, 0.0] })
  },

  /** Hand over her eyes, once along the horizon. */
  look: {
    length: 3.4,
    once: true,
    face: { mimi: "smile" },
    draw: (t) => {
      const k = hold(t, 3.4, 0.4, 0.5);
      const pan = curve(t, [[0.4, 0], [1, -1], [1.5, -1], [2.4, 1], [2.8, 1], [3.3, 0]]);
      const shade: Arm = { x: 0.15, y: 1.76, z: 0.19, ex: 1, ey: -0.4, ez: 0.1, k: 1, fx: -0.95, fy: 0.12, fz: 0.15, px: 0, py: -0.9, pz: 0.25, ...FLAT, i: 0.08, m: 0.08, o: 0.12, head: 1 };
      return on(between(stand(t), { ...stand(t), R: shade, L: HIP }, k), { bw: 16 * pan, nw: 22 * pan, br: 4 * pan, hx: 0.02 * pan, bp: 6 * k, gaze: 1 - k, legs: { x: -0.018, t: 7, p: 10 * k } });
    }
  },

  /** Down to look at you from below. */
  peek: {
    length: 3,
    once: true,
    face: { mimi: "beam" },
    draw: (t) => {
      const k = hold(t, 3, 0.45, 0.5);
      const behind: Arm = { x: 0.05, y: 1.12, z: -0.2, ex: 1, ey: 0.2, ez: -0.4, k: 0.8, fx: -0.6, fy: -0.7, fz: -0.1, px: 0, py: 0, pz: -1, ...EASY };
      return on(between(stand(t), { ...stand(t), L: behind, R: behind }, k), { hp: 14 * k, bp: 10 * k, hz: -0.06 * k, np: -20 * k, nr: 11 * k, bw: 5 * k, r: { z: -0.06 * k, p: 16 * k } });
    }
  },

  /** Smooths one of the long tails. */
  tuck: {
    length: 3.6,
    once: true,
    face: { mimi: "calm" },
    draw: (t) => {
      const k = hold(t, 3.6, 0.5, 0.5);
      const down = curve(t, [[0.5, 0], [1.6, 1], [1.9, 0.1], [3, 1]]);
      const comb: Arm = { x: 0.24 + 0.03 * down, y: 1.58 - 0.32 * down, z: 0.09 + 0.03 * down, ex: 0.5, ey: -1, ez: -0.3, k: 1, fx: 0.15, fy: 0.55 - 0.8 * down, fz: -0.45, px: 0.6, py: 0, pz: -0.8, i: 0.3, m: 0.32, o: 0.36, t: 0.35, head: 0.4 };
      return on(between(stand(t), { ...stand(t), R: comb, L: { ...HEART, y: 1.24, x: 0.02, fy: 0.1 } }, k), { nr: 11 * k, nw: 9 * k, np: 4 * k, br: -3 * k, gaze: 1 - 0.6 * k });
    }
  },

  /** Rocks from heel to toe, hands behind her back. */
  rock: {
    length: 3.2,
    rounds: 1,
    face: { mimi: "beam" },
    draw: (t) => {
      const k = hold(t, 3.2, 0.45, 0.45);
      const s = Math.sin(t * Math.PI * 1.25);
      const behind: Arm = { x: 0.05, y: 1.12, z: -0.2, ex: 1, ey: 0.2, ez: -0.4, k: 0.8, fx: -0.6, fy: -0.7, fz: -0.1, px: 0, py: 0, pz: -1, ...EASY };
      return on(between(stand(0), { ...stand(0), L: behind, R: behind }, k), { br: 4 * s * k, nr: 7 * s * k, bw: 7 * s * k, np: -2 * k, legs: { x: -0.018, t: 7, p: (11 + 11 * s) * k } });
    }
  },

  nod: { length: 1.4, once: true, face: { mimi: "beam" }, draw: (t) => on(stand(t), { np: nod(t, 0.1, 14) + nod(t, 0.62, 10), bp: nod(t, 0.1, 3), hy: -0.012 - 0.01 * beats(t, 0.1, 1.1, 2) }) },

  startle: {
    length: 1.6,
    once: true,
    face: { mimi: "surprise" },
    draw: (t) => {
      const k = curve(t, [[0, 0], [0.12, 1], [0.8, 0.8], [1.5, 0]]);
      const hands: Arm = { x: 0.2, y: 1.45, z: 0.2, ex: 1, ey: -0.8, ez: -0.2, k: 1, fx: 0.2, fy: 0.95, fz: 0, px: 0, py: 0, pz: 1, ...FLAT, spread: 1.2 };
      return on(between(stand(t), { ...stand(t), L: hands, R: hands }, k), { y: curve(t, [[0, 0], [0.14, 0.07], [0.32, 0]]), bp: -7 * k, np: -4 * k, hy: -0.012 - 0.03 * k, legs: { x: 0, p: 12 * k, t: 2 } });
    }
  },

  lifted: {
    length: 1.7,
    face: { mimi: "surprise" },
    draw: (t) => {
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
    draw: (t) => {
      const low = curve(t, [[0, 0.1], [0.14, 1], [0.42, 0.35], [0.56, 0.42], [1, 0]]);
      return on(stand(t), { hy: -0.012 - 0.16 * low, bp: 16 * low, hp: 5 * low, np: 4 * low, arms: { x: 0.35 + 0.1 * low, y: 1.05 + 0.18 * low, z: 0.05 + 0.1 * low, fx: 0.8, fy: -0.4, ...FLAT }, legs: { x: 0.01 * low, t: 7, k: 0.1 } });
    }
  },

  /** A heart for you, made with both hands. */
  hug: {
    length: 3.6,
    once: true,
    face: { mimi: "soft" },
    draw: (t) => {
      const k = hold(t, 3.6, 0.5, 0.5);
      const push = 0.03 * beats(t, 0.7, 2.7, 2);
      const half: Arm = { x: 0.075, y: 1.4, z: 0.23 + push, ex: 1, ey: -0.55, ez: -0.2, k: 1, fx: -0.42, fy: 0.9, fz: 0.1, px: -0.55, py: -0.6, pz: 0.3, i: 0.62, m: 0.66, o: 0.7, t: 0 };
      return on(between(stand(t), { ...stand(t), L: half, R: half }, k), { nr: 7 * Math.sin(t * 2.4) * k, np: 3 * k, br: 3 * Math.sin(t * 2.4) * k, r: { z: -0.05 * k, p: 16 * k } });
    }
  },
  hold: {
    length: 3,
    once: true,
    face: { mimi: "beam" },
    draw: (t) => {
      const k = hold(t, 3, 0.45, 0.5);
      return on(between(stand(t), { ...stand(t), R: { x: 0.25, y: 1.36, z: 0.32, ex: 0.7, ey: -1, ez: -0.2, k: 1, fx: 0.3, fy: 0.55, fz: 0.75, px: -0.1, py: 0.8, pz: 0.5, ...FLAT, i: 0.05, m: 0.1, o: 0.16 }, L: FOLDED }, k), { bp: 5 * k, np: -2 * k, nr: 5 * k });
    }
  },

  bow: {
    length: 2.3,
    once: true,
    face: { mimi: "soft" },
    draw: (t) => {
      const k = curve(t, [[0, 0], [0.65, 1], [1.25, 1], [2.1, 0]]);
      const ready = smooth(t / 0.3) * smooth((2.3 - t) / 0.4);
      return on(between(stand(t), { ...stand(t), L: FOLDED, R: { ...FOLDED, y: 1.115, z: 0.27, x: 0.02 } }, ready), { hp: 20 * k, bp: 18 * k, np: 8 * k, hz: -0.07 * k, gaze: 1 - k });
    }
  },

  /** Two fingers beside her eye, and a wink. */
  peace: {
    length: 2.8,
    once: true,
    face: { mimi: "beam" },
    wink: (t) => smooth((t - 0.55) / 0.12) * smooth((2.2 - t) / 0.18),
    draw: (t) => {
      const k = hold(t, 2.8, 0.38, 0.5);
      return on(between(stand(t), { ...stand(t), R: { ...RAISED, x: 0.2, y: 1.6, z: 0.22, fx: -0.18, fy: 1, ...PEACE, head: 1 }, L: HIP }, k), { hx: 0.028 * k, hr: -4 * k, br: 6 * k, nr: 11 * k, nw: -5 * k, bp: 3 * k, l: { p: 14 * k, z: -0.04 * k } });
    }
  }
};

/** Not everything the drawn girls do has been built; then she strikes a pose. */
export const moveOf = (name: MotionName): Move => MOVES[name] ?? (MOVES.pose as Move);
