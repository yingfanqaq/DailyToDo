/** What makes a built girl herself: how she stands, walks and smiles. What she does when is in `rig/manners.ts`. */
import { inner, outer, type Self, sideOf } from "../rig/making";
import type { MotionName } from "../rig/motions";
import { clamp, curve, smooth, wave } from "../rig/pose";
import type { Looks } from "./faces";
import { walking } from "./going";
import { type Arm, FOLDED, HIP, type Move, PER_METRE, SIDE } from "./hands";
import { on, type Sketch } from "./pose";

export interface Ways {
  /** How high her eyes are, in metres. */
  eyes: number;
  /** Height of the wrists on the folded skirt, and the extra space for half of the hem. */
  lap?: { left: number; right: number; z: number; clearance: number };
  stance: (t: number, me: Self) => Sketch;
  looks?: Partial<Looks>;
  moves?: Partial<Record<MotionName, Move>>;
}

export function reachesSleeve(me: Self) {
  return me.art === "yu" && me.to !== 0 && (me.beside?.() ?? me.close ?? 0) < 0.408 * PER_METRE;
}

/** On a stage even when nothing happens: weight on one leg, slowly over to the other. */
function singer(t: number): Sketch {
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

/** Weight `sway` to either side of `hip` (1 is all of it on one leg), with a pose on top. */
function rest(t: number, { hz, sway, hip = 0, deep = 0.24 }: { hz: number; sway: number; hip?: number; deep?: number }, pose: Sketch): Sketch {
  const s = clamp(hip + sway * wave(t, hz), -1, 1);
  const breath = 0.5 + 0.5 * wave(t, deep);
  return on(
    {
      hx: 0.024 * s,
      hr: -2.8 * s,
      hw: 2 * s,
      br: 3.8 * s,
      bw: -1.4 * s,
      nr: -2 * s,
      np: 1.5,
      breath,
      arms: { ...SIDE, y: 1.05 + 0.006 * breath },
      legs: { x: -0.022, t: 6 },
      l: { z: 0.03 * clamp(s), p: 5 * clamp(s), k: -0.1 },
      r: { z: 0.03 * clamp(-s), p: 5 * clamp(-s), k: -0.1 }
    },
    pose
  );
}

/** In the pocket of her blazer. */
const POCKET: Arm = { x: 0.225, y: 1.085, z: 0.1, ex: 1, ey: 0, ez: -0.7, k: 0.9, fx: -0.3, fy: -0.95, fz: 0.15, px: -1, py: 0, pz: 0, i: 0.3, m: 0.35, o: 0.4, t: 0.3, hips: 0.6 };
/** Straight down, and not a finger out of line. */
const STIFF: Arm = { x: 0.265, y: 1.035, z: 0.055, k: 0.7, fx: 0.02, fy: -1, fz: 0.06, px: -1, py: 0, pz: 0, i: 0.55, m: 0.6, o: 0.65, t: 0.5 };
/** One hand in the other in front of her chest. */
const CLASPED: Arm = { x: 0.02, y: 1.3, z: 0.255, ex: 1, ey: -0.5, ez: -0.3, k: 1, fx: -0.55, fy: 0.55, fz: 0.2, px: -0.5, py: -0.2, pz: -0.8, i: 0.55, m: 0.6, o: 0.65, t: 0.4 };

const WAYS: Record<string, Ways> = {
  mahoro3d: { eyes: 1.7, stance: singer },

  // Everything is a bit of an effort.
  shimamura: {
    eyes: 1.54,
    stance: (t, me) => rest(t, { hz: 0.05, sway: 0.75, deep: 0.17 }, { hy: -0.02, bp: 5, np: 5 + 1.5 * wave(t, 0.06), nr: 3 * wave(t, 0.045, 0.3) + 2 * me.to, arms: POCKET }),
    looks: {
      smile: { shape: { half: 0.55, smile: 0.7 }, blush: 0.35 },
      beam: { shape: { half: 0.25, smile: 1, laugh: 0.12, browHigh: 0.25 }, blush: 0.5 },
      joy: { shut: 1, shape: { smile: 0.9, laugh: 0.3, browHigh: 0.4 }, blush: 0.7 },
      calm: { shape: { half: 1, smile: 0.25 }, blush: 0.3 },
      ponder: { shape: { half: 0.8, flat: 0.6, browHigh: 0.3 }, blush: 0.3, look: [0.4, -0.7] },
      pout: { shape: { half: 0.7, upset: 0.6, browLow: 0.6 }, blush: 0.5, look: [-0.7, 0.1] },
      surprise: { shape: { wide: 0.6, browHigh: 0.8, o: 0.45, pupil: 0.3 }, blush: 0.4 },
      shy: { shape: { half: 0.45, smile: 0.55, browSad: 0.5 }, blush: 1.1, look: [-0.75, 0.25] }
    },
    moves: { walk: walking({ length: 1.16, reach: 0.135, lift: 0.045, bounce: 0.6, hips: 1.3, sway: 2, lean: 5, nod: 7, carry: () => ({ arms: POCKET }) }) }
  },
  // Every joint knows that 岛村 might be looking.
  adachi: {
    eyes: 1.54,
    stance: (t, me) => {
      const peep = smooth(wave(t, 0.09) * 3 - 1.4);
      return rest(t, { hz: 0.16, sway: 0.2, deep: 0.34 }, { hy: -0.008, bp: -1.5, np: 5 - 2 * peep, nw: me.to * (-13 + 34 * peep), nr: -3 * me.to * (1 - peep), gaze: 1 - 0.7 * peep, L: { ...STIFF, i: 0.5 + 0.25 * wave(t, 0.7) }, R: { ...STIFF, i: 0.5 + 0.25 * wave(t, 0.7, 0.4) }, legs: { x: -0.036, t: -6 } });
    },
    looks: {
      smile: { shape: { smile: 0.4, browSad: 0.35 }, blush: 0.6 },
      beam: { shape: { smile: 0.8, laugh: 0.2, browSad: 0.45, wide: 0.3 }, blush: 0.9 },
      joy: { shut: 1, shape: { laugh: 0.55, browSad: 0.6 }, blush: 1.2 },
      calm: { shape: { flat: 0.3, half: 0.35, browLow: 0.15 }, blush: 0.35 },
      soft: { shape: { half: 0.5, smile: 0.7, browSad: 0.4 }, blush: 0.9 },
      ponder: { shape: { flat: 0.7, browCross: 0.25, half: 0.2 }, blush: 0.4, look: [0.5, 0.5] },
      worried: { shape: { browSad: 1.1, upset: 0.8, wide: 0.3, pupil: 0.3 }, blush: 0.7 },
      shy: { shape: { browSad: 1, wide: 0.35, upset: 0.35, open: 0.12 }, blush: 1.7, look: [-0.9, 0.35] },
      pout: { shape: { browCross: 0.7, upset: 0.9, half: 0.25 }, blush: 0.8, look: [0.8, 0.2] },
      surprise: { shape: { wide: 1.2, browHigh: 0.9, browSad: 0.4, pupil: 1, wow: 0.6 }, blush: 1.4 }
    },
    // Same arm, same leg.
    moves: { walk: walking({ length: 0.94, reach: 0.155, lift: 0.085, bounce: 0.4, swing: -1.5, hips: 0.3, sway: 0.3, lean: 0, nod: 0 }) }
  },

  // Looks after everyone, hands folded, always a little turned towards 优.
  haruka: {
    eyes: 1.41043,
    lap: { left: 1.097, right: 1.089, z: 0.295, clearance: 0.065 },
    stance: (t, { to }) => {
      const folded = { ...FOLDED, ex: 0.68, ey: -1, ez: -0.66, fy: -0.52, fx: -0.9, fz: 0.04, k: 0.92, i: 0.12, m: 0.18, o: 0.25 };
      return rest(t, { hz: 0.09, sway: to ? 0.088 : 0.16, hip: -0.46 }, {
        breath: 0.5 + (to ? 0.2 : 0.5) * wave(t, 0.24),
        hy: -0.004, bw: 9 * to, br: 4 * to, nw: 5 * to, nr: 3 * to + wave(t, 0.08), np: 3, gaze: 0.42,
        L: { ...folded, x: 0.055, y: 1.186, z: 0.28 },
        R: { ...folded, x: 0.056, y: 1.164, z: 0.25, fy: -0.44 },
        legs: { x: -0.023, t: 3 }, r: { z: 0.062, p: 5, t: -7 }
      });
    },
    looks: {
      smile: { shape: { smile: 0.8, browSad: 0.15 }, blush: 0.5 },
      beam: { shape: { smile: 0.7, laugh: 0.45, browHigh: 0.35 }, blush: 0.7 },
      calm: { shape: { half: 0.45, smile: 0.6 }, blush: 0.45 },
      worried: { shape: { browSad: 1, upset: 0.5, half: 0.15 }, blush: 0.4 },
      pout: { shape: { browCross: 0.45, browSad: 0.3, upset: 0.9 }, blush: 0.9, look: [-0.5, 0.2] }
    },
    moves: { walk: walking({ length: 1.04, reach: 0.135, lift: 0.052, legScale: 0.826, wristRadius: 0.256, swing: 0.61, sway: 1.2, lean: 1.5, nod: 2 }) }
  },
  // Never both feet on the ground for long.
  yu: {
    eyes: 1.39001,
    lap: { left: 1.089, right: 1.085, z: 0.295, clearance: 0.065 },
    stance: (t, me) => {
      const near = reachesSleeve(me);
      const gap = near && me.close ? ((me.beside?.() ?? me.close) - me.close) / PER_METRE : 0;
      const swing = wave(t, 0.32);
      const loose = { ...SIDE, x: 0.226 + 0.006 * swing, y: 0.978, z: 0.078 + 0.026 * swing,
        ex: 0.11, ey: -0.34, ez: -1, fx: 0.09, fy: -1, fz: 0.14, k: 0.92, px: -1, py: -0.07, pz: -0.28 };
      return rest(t, { hz: 0.19, sway: near ? 0.06 : 0.15, hip: -0.48 }, {
        breath: 0.5 + (near ? 0.275 : 0.5) * wave(t, 0.3),
        hy: -0.003, br: 5 * me.to, bw: 5 * me.to, np: -3, nr: 3 * me.to + 1.5 * swing, nw: 6 * me.to, gaze: 0.44,
        [inner(me)]: near ? { x: 0.192 + 0.9 * gap, y: 1.268, z: 0.228, ex: 0.06, ey: -1, ez: -0.6, k: 1,
          fx: 0.89, fy: -0.32, fz: 0.11, px: 0, py: -0.92, pz: -0.44, i: 0.23, m: 0.28, o: 0.35, t: 0.31 } : loose,
        [outer(me)]: loose, legs: { x: -0.01, t: 4, p: 0 }, l: { p: 0, z: 0 }, r: { x: 0.005, p: 0, t: 3, z: -0.021 }
      });
    },
    looks: {
      smile: { shape: { smile: 0.7, laugh: 0.3, browHigh: 0.4 }, blush: 0.55 },
      beam: { shape: { laugh: 0.9, browHigh: 0.7, wide: 0.3 }, blush: 0.7 },
      joy: { shut: 1, shape: { laugh: 1.15, browHigh: 1 }, blush: 1 },
      calm: { shape: { half: 0.3, smile: 0.8 }, blush: 0.5 },
      pout: { shape: { browCross: 0.8, upset: 1.2, wide: 0.2 }, blush: 1.1 },
      surprise: { shape: { wide: 1.1, browHigh: 1.1, wow: 0.8, pupil: 0.5 }, blush: 0.5 }
    },
    moves: { walk: walking({ length: 0.84, reach: 0.15, lift: 0.077, legScale: 0.815, wristRadius: 0.274, swing: 0.96, sway: 1.38, lean: 2.2, nod: -2 }) }
  },

  // Every street is a runway.
  mai: {
    eyes: 1.53118,
    lap: { left: 1.093, right: 1.109, z: 0.295, clearance: 0.066 },
    stance: (t, me) => rest(t, { hz: 0.06, sway: 0.14, hip: -0.78 * sideOf(me) }, {
      hy: -0.003, bw: 7 * me.to, br: 4 * me.to, nw: 7 * me.to, nr: 3 * me.to + wave(t, 0.08),
      np: 2 + 4 * Math.abs(me.to), bp: -1, gaze: 0.4,
      [outer(me)]: { ...HIP, x: 0.164, y: 1.15, z: 0.06, ex: 0.61, ey: -0.35, ez: -0.78, fx: -0.21, fy: -0.61, fz: 0.77, px: -1, py: 0.1, pz: -0.23, i: 0.12, m: 0.17, o: 0.22 },
      [inner(me)]: { ...SIDE, x: 0.282, y: 0.956, z: 0.145, fx: 0.115, fy: -1, fz: 0.18, k: 0.92, ex: 0.15, ez: -0.9 },
      legs: { x: -0.014, t: 6 }, [me.to < 0 ? "l" : "r"]: { z: 0.088, x: -0.009, t: 12, p: 6 }
    }),
    looks: {
      smile: { shape: { smile: 0.85, half: 0.18, browLow: 0.15 }, blush: 0.35 },
      beam: { shape: { smile: 0.9, laugh: 0.35, browHigh: 0.35 }, blush: 0.5 },
      soft: { shape: { half: 0.55, smile: 0.95 }, blush: 0.7 },
      calm: { shape: { half: 0.5, smile: 0.45 }, blush: 0.3 },
      pout: { shape: { browLow: 0.6, browCross: 0.4, upset: 0.7, half: 0.3 }, blush: 0.6, look: [0.6, 0.1] },
      surprise: { shape: { wide: 0.7, browHigh: 0.9, o: 0.5 }, blush: 0.5 }
    },
    moves: { walk: walking({ length: 1.06, reach: 0.18, lift: 0.057, legScale: 0.9, wristRadius: 0.274, swing: 0.81, hips: 1.2, sway: 1.12, lean: -1, nod: -1.5 }) }
  },
  // Playing a cheerful girl at full strain; the battery is at four percent.
  renako: {
    eyes: 1.40567,
    lap: { left: 1.125, right: 1.122, z: 0.375, clearance: 0.078 },
    stance: (t, me) => {
      const grip = { ...CLASPED, ex: 0.53, ey: -1, ez: -0.59, fx: -0.65, fy: 0.86, fz: 0.08, px: -0.33, i: 0.23, m: 0.33, o: 0.38 };
      const lift = 0.004 * wave(t, 0.44);
      return rest(t, { hz: 0.21, hip: 0.44, sway: 0.22, deep: 0.36 }, {
        hy: -0.004, bp: 2, br: 2 * me.to, bw: 6 * me.to, np: -1 - 7 * Math.abs(me.to),
        nw: 7 * me.to + 2.5 * wave(t, 0.13), nr: 4 * me.to + 1.4 * wave(t, 0.21), gaze: 0.41,
        L: { ...grip, x: 0.041, y: 1.31 + lift, z: 0.263, fy: 0.69, fz: 0.14 },
        R: { ...grip, x: 0.041, y: 1.333 + lift, z: 0.203, pz: 0.75, fx: -0.58 },
        legs: { x: -0.022, t: -5 }, l: { z: 0.053, p: 5, k: -0.04 }
      });
    },
    looks: {
      smile: { shape: { smile: 0.75, browSad: 0.6, laugh: 0.12 }, blush: 0.6 },
      beam: { shape: { laugh: 0.75, browSad: 0.75 }, blush: 0.8 },
      joy: { shut: 1, shape: { laugh: 0.95, browSad: 0.5 }, blush: 0.9 },
      calm: { shape: { half: 0.6, flat: 0.5, browSad: 0.3 }, blush: 0.35 },
      worried: { shape: { browSad: 1.1, upset: 0.9, wide: 0.35, pupil: 0.5 }, blush: 0.5 },
      shy: { shape: { browSad: 1, wide: 0.3, open: 0.3, upset: 0.3 }, blush: 1.6, look: [-0.85, 0.4] },
      pout: { shape: { browCross: 0.8, upset: 1, half: 0.3 }, blush: 0.9 },
      surprise: { shape: { wide: 1.2, browHigh: 1, pupil: 1, wow: 0.9 }, blush: 0.9 }
    },
    // Small quick steps, and one eye on every exit.
    moves: { walk: walking({ length: 0.85, reach: 0.112, lift: 0.051, legScale: 0.815, wristRadius: 0.326, swing: 0.68, hips: 0.64, sway: 0.88, lean: 3.2, nod: 3, carry: (t, { dir }) => ({ nw: -dir * 21 + 14 * wave(t, 1 / 1.7) }) }) }
  }
};

export const waysOf = (art: string | undefined): Ways => WAYS[art ?? ""] ?? WAYS.mahoro3d;
/** Standing there, as only she does. */
export const stand = (t: number, me: Self): Sketch => waysOf(me.art).stance(t, me);
