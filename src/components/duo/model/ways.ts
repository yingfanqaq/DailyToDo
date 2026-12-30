/** What makes a built girl herself: how she stands, walks and smiles. What she does when is in `rig/manners.ts`. */
import { inner, outer, type Self, sideOf } from "../rig/making";
import type { MotionName } from "../rig/motions";
import { clamp, curve, smooth, wave } from "../rig/pose";
import type { Looks } from "./faces";
import { walking } from "./going";
import { type Arm, CHIN, FLAT, FOLDED, HEART, HIP, hold, type Move, PER_METRE, RAISED, SIDE } from "./hands";
import { between, on, type Sketch } from "./pose";

export interface Ways {
  /** How high her eyes are, in metres. */
  eyes: number;
  /** Height of the wrists on the folded skirt, and the extra space for half of the hem. */
  lap?: { left: number; right: number; z: number; clearance: number };
  stance: (t: number, me: Self) => Sketch;
  looks?: Partial<Looks>;
  moves?: Partial<Record<MotionName, Move>>;
}

export function reachesSleeve(me: Self, wasReaching = false) {
  if (me.art !== "yu" || me.to === 0) return false;
  const dist = me.beside?.() ?? me.close ?? 0;
  // Hysteresis avoids rapid toggling near the spacing threshold.
  return dist < (wasReaching ? 0.435 : 0.408) * PER_METRE;
}

/** Gallant prince/knight bow for Ouzuka Mai: hand on heart, free arm swept gracefully outward. */
const PRINCE_BOW: Move = {
  length: 2.5,
  once: true,
  face: { sheena: "soft", mimi: "soft" },
  draw: (t, me) => {
    const k = curve(t, [[0, 0], [0.65, 1], [1.45, 1], [2.35, 0]]);
    const base = stand(t, me);
    const flourish: Arm = {
      ...SIDE,
      x: 0.46,
      y: 1.18,
      z: 0.12,
      ex: 0.75,
      ey: -0.5,
      ez: -0.4,
      k: 0.56,
      fx: 0.75,
      fy: -0.25,
      fz: 0.45,
      px: 0,
      py: 0.85,
      pz: 0.45,
      ...FLAT,
      spread: 0.4
    };
    const heart: Arm = { ...HEART, x: 0.065, y: 1.35, z: 0.24, k: 0.56 };
    const s = sideOf(me);
    // Keep the sweeping flourish on the free outer side and hand-over-heart on the inner side so Mai never bumps Renako.
    return on(between(base, { ...base, [inner(me)]: heart, [outer(me)]: flourish }, k), {
      hp: 10 * k,
      bp: 14 * k,
      np: 7 * k,
      nr: 3 * s * k,
      hz: -0.04 * k,
      gaze: 1 - 0.65 * k,
      [s > 0 ? "r" : "l"]: { z: -0.06 * k, p: 14 * k }
    });
  }
};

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
    eyes: 1.39026,
    lap: { left: 1.08, right: 1.072, z: 0.31, clearance: 0.067 },
    stance: (t, { to, outfit }) => {
      const wide = outfit === "kimono" || outfit === "tea" || outfit === "winter" || outfit === "fawn";
      const folded = { ...FOLDED, ex: 0.95, ey: -0.6, ez: -0.38, fy: -0.5, fx: -0.87, k: 0.65, i: 0.16, m: 0.21, o: 0.28 };
      const lift = 0.004 * wave(t, 0.24);
      return rest(t, { hz: 0.09, sway: to ? 0.088 : 0.16, hip: -0.46 }, {
        breath: 0.5 + (to ? 0.2 : 0.5) * wave(t, 0.24),
        hy: -0.004, bw: 7 * to, br: 3 * to, nw: 5 * to, nr: 3 * to + wave(t, 0.08), np: 2, gaze: 0.42,
        L: { ...folded, x: 0.09, y: 1.174 + lift, z: wide ? 0.292 : 0.254, fz: -0.1 },
        R: { ...folded, x: 0.09, y: 1.14 + lift, z: wide ? 0.257 : 0.226, fy: -0.41, fz: 0.04 },
        legs: { x: -0.023, t: 3 }, r: { z: 0.062, p: 5, t: -7 }
      });
    },
    looks: {
      smile: { shape: { smile: 0.85, browSad: 0.12 }, blush: 0.55 },
      beam: { shape: { smile: 0.46, laugh: 0.62, browHigh: 0.36, wide: 0.14 }, blush: 0.8 },
      joy: { shut: 1, shape: { laugh: 0.85, browHigh: 0.56 }, blush: 0.95 },
      calm: { shape: { half: 0.62, smile: 0.28, browLow: 0.08 }, blush: 0.36 },
      soft: { shape: { half: 0.45, smile: 0.95, browSad: 0.18 }, blush: 0.85 },
      worried: { shape: { tear: 0.85, browSad: 1, upset: 0.9, half: 0.18 }, blush: 0.53 },
      cry: { shape: { tear: 1, browSad: 1.08, upset: 0.92, open: 0.29, wide: 0.2 }, blush: 0.96 },
      ponder: { shape: { half: 0.28, browHigh: 0.38, flat: 0.65, o: 0.18 }, blush: 0.43, look: [0.48, -0.63] },
      asleep: { nap: 1, shape: { smile: 0.23, o: 0.08 }, blush: 0.52 },
      shy: { shape: { browSad: 0.85, smile: 0.35, open: 0.15 }, blush: 1.45, look: [-0.6, 0.35] },
      pout: { shape: { puff: 0.9, upset: 0.95, browCross: 0.55, browSad: 0.35 }, blush: 1.05, look: [0.65, 0.08] },
      sing: { nap: 1, shape: { smile: 0.62, open: 0.54, browHigh: 0.28 }, blush: 0.72 },
      surprise: { shape: { o: 0.85, wide: 0.9, browHigh: 0.95, pupil: 0.32 }, blush: 0.58 }
    },
    moves: { walk: walking({ length: 1.04, reach: 0.135, lift: 0.052, legScale: 0.826, wristRadius: 0.256, swing: 0.61, sway: 1.2, lean: 1.5, nod: 2 }) }
  },
  // Never both feet on the ground for long.
  yu: {
    eyes: 1.30192,
    lap: { left: 1.082, right: 1.075, z: 0.308, clearance: 0.064 },
    stance: (t, me) => {
      const near = reachesSleeve(me);
      const gap = near && me.close ? ((me.beside?.() ?? me.close) - me.close) / PER_METRE : 0;
      const swing = wave(t, 0.32);
      const wide = me.outfit === "tea" || me.outfit === "kimono" || me.outfit === "winter" || me.outfit === "fawn";
      const loose = { ...SIDE, x: (wide ? 0.346 : 0.281) + 0.007 * swing, y: 0.978, z: 0.115 + 0.02 * swing,
        ex: 0.22, ey: -0.34, ez: -1, fx: 0.16, fy: -1, fz: 0.23, k: 0.76, px: -1, py: -0.07, pz: -0.28 };
      return rest(t, { hz: 0.19, sway: near ? 0.06 : 0.15, hip: -0.48 }, {
        breath: 0.5 + (near ? 0.275 : 0.5) * wave(t, 0.3),
        hy: -0.003, br: 5 * me.to, bw: 5 * me.to, np: -3, nr: 3 * me.to + 1.5 * swing, nw: 6 * me.to, gaze: 0.44,
        [inner(me)]: near ? { x: 0.192 + 0.9 * gap, y: 1.268, z: 0.228, ex: 0.35, ey: -0.9, ez: -0.5, k: 0.52,
          fx: 0.42, fy: 0.55, fz: 0.68, px: -0.45, py: -0.65, pz: -0.58, i: 0.23, m: 0.28, o: 0.35, t: 0.31 } : loose,
        [outer(me)]: loose, legs: { x: -0.01, t: 4, p: 0 }, l: { p: 3 + 3 * Math.max(0, swing), z: 0.012 }, r: { x: 0.005, p: 2, t: 3, z: -0.021 }
      });
    },
    looks: {
      smile: { shape: { smile: 0.76, laugh: 0.41, browHigh: 0.32 }, blush: 0.58 },
      beam: { shape: { smile: 0.34, laugh: 0.75, browHigh: 0.65, wide: 0.17 }, blush: 0.75 },
      joy: { shut: 1, shape: { laugh: 1, browHigh: 0.95 }, blush: 1.05 },
      calm: { shape: { half: 0.52, smile: 0.38, browLow: 0.12 }, blush: 0.33 },
      soft: { shut: 1, shape: { smile: 0.93, browSad: 0.18, browHigh: 0.2 }, blush: 0.86 },
      worried: { shape: { tear: 0.85, browSad: 1.1, upset: 0.95, half: 0.15 }, blush: 0.54 },
      cry: { shape: { tear: 1, browSad: 1.12, upset: 1, open: 0.38, wide: 0.26 }, blush: 0.98 },
      ponder: { shape: { o: 0.35, flat: 0.5, browHigh: 0.6, puff: 0.16 }, blush: 0.4, look: [-0.55, -0.55] },
      asleep: { nap: 1, shape: { smile: 0.15, o: 0.14, browLow: 0.13 }, blush: 0.48 },
      shy: { shape: { browSad: 0.85, browCross: 0.25, half: 0.27, upset: 0.25, open: 0.22 }, blush: 1.5, look: [0.75, 0.25] },
      pout: { shape: { puff: 0.75, upset: 1, browCross: 0.85, half: 0.17 }, blush: 1.1, look: [0.55, 0.08] },
      sing: { nap: 1, shape: { smile: 0.65, open: 0.58, browHigh: 0.45 }, blush: 0.76 },
      surprise: { shape: { winceL: 1, winceR: 1, browHigh: 0.85, browSad: 0.43, wow: 0.85 }, blush: 0.83 }
    },
    moves: {
      walk: walking({ length: 0.84, reach: 0.15, lift: 0.077, legScale: 0.788, wristRadius: 0.274, swing: 0.96, sway: 1.38, lean: 2.2, nod: -2 }),
      wave: {
        length: 2.8, once: true, face: { mimi: "beam" },
        draw: (t, me) => {
          const base = stand(t, me);
          const hello = { ...RAISED, x: 0.342 + 0.028 * wave(t, 1.67), y: 1.515 + 0.012 * wave(t, 0.91), z: 0.25,
            ex: 0.52, ey: -1, ez: -0.28, k: 0.53, fx: 0.4 * wave(t, 1.67, 0.09), fz: 0.18,
            i: 0.085, m: 0.126, o: 0.188, t: 0.24, spread: 0.37 };
          const chest = { ...HEART, x: 0.112, y: 1.247, z: 0.252, ex: 0.52, ey: -0.7, ez: -0.4, k: 0.48, fx: -0.69, fy: 0.08, fz: 0.32 };
          return between(base, { ...base, [inner(me)]: chest, [outer(me)]: hello, bw: 0, nw: 0, nr: -5, np: -2, gaze: 0.2 }, hold(t, 2.8, 0.53, 0.48));
        }
      },
      think: {
        length: 4.2, rounds: 2, face: { mimi: "ponder" },
        draw: (t, me) => on(stand(t, me), {
          L: { ...HEART, x: 0.035, y: 1.235, z: 0.253, k: 0.49, fx: -0.86, fy: 0.08, fz: 0.15 },
          R: { ...CHIN, x: 0.096, y: 1.477, z: 0.21, k: 0.54, fx: -0.41, fy: 0.86, fz: -0.12, i: 0.14 + 0.09 * wave(t, 0.72) },
          nr: 9 + 2 * wave(t, 0.24), np: -4, bw: -4, gaze: 0.5
        })
      }
    }
  },

  // Every street is a runway.
  mai: {
    eyes: 1.48474,
    lap: { left: 1.108, right: 1.103, z: 0.336, clearance: 0.069 },
    stance: (t, me) => {
      // Wide sleeves / full skirts (kimono, tea, winter, fawn) need extra outer clearance so wrists never clip fabric.
      const wide = me.outfit === "kimono" || me.outfit === "tea" || me.outfit === "winter" || me.outfit === "fawn";
      return rest(t, { hz: 0.06, sway: 0.14, hip: -0.78 * sideOf(me) }, {
        hy: -0.003, bw: 7 * me.to, br: 4 * me.to, nw: 7 * me.to, nr: 3 * me.to + wave(t, 0.08),
        np: 2 + 4 * Math.abs(me.to), bp: -1, gaze: 0.4,
        [outer(me)]: wide
          ? { ...SIDE, x: 0.36, y: 0.99, z: 0.14, ex: 0.42, ey: -0.45, ez: -0.72, fx: 0.14, fy: -0.96, fz: 0.22, k: 0.65, i: 0.14, m: 0.2, o: 0.26 }
          : { ...HIP, x: 0.31, y: 1.015, z: 0.195, ex: 0.68, ey: -0.38, ez: -0.65, fx: -0.24, fy: -0.95, fz: 0.23, k: 0.62, px: -1, py: 0.15, pz: -0.2, i: 0.12, m: 0.17, o: 0.22 },
        [inner(me)]: { ...SIDE, x: wide ? 0.355 : 0.324, y: 0.956, z: 0.145, fx: 0.06, fy: -1, fz: 0.18, k: 0.72, ex: 0.3, ez: -0.75 },
        legs: { x: -0.014, t: 6 }, [me.to < 0 ? "l" : "r"]: { z: 0.088, x: -0.009, t: 12, p: 6 }
      });
    },
    looks: {
      smile: { shape: { half: 0.14, smile: 0.9 }, blush: 0.42 },
      beam: { shape: { smile: 0.65, laugh: 0.55, half: 0.19, browHigh: 0.35 }, blush: 0.62 },
      joy: { shut: 1, shape: { laugh: 0.95, browHigh: 0.8 }, blush: 0.85 },
      calm: { shape: { half: 0.64, smile: 0.38 }, blush: 0.29 },
      soft: { shape: { half: 0.48, smile: 0.95, browSad: 0.18 }, blush: 0.72, look: [0.24, 0.12] },
      worried: { shape: { browSad: 0.86, half: 0.28, upset: 0.65, open: 0.14 }, blush: 0.36 },
      cry: { shape: { tear: 1, browSad: 1, upset: 0.98, open: 0.24 }, blush: 0.95 },
      ponder: { shape: { half: 0.32, browHigh: 0.42, flat: 0.7, o: 0.15 }, blush: 0.34, look: [0.58, -0.68] },
      asleep: { nap: 1, shape: { smile: 0.28, o: 0.08 }, blush: 0.48 },
      shy: { shape: { browSad: 0.75, smile: 0.25, upset: 0.2 }, blush: 1.35, look: [-0.65, 0.25] },
      pout: { shape: { half: 0.42, browCross: 0.55, browLow: 0.45, upset: 0.8 }, blush: 0.65, look: [0.65, 0.05] },
      sing: { nap: 1, shape: { smile: 0.55, open: 0.52, browHigh: 0.32 }, blush: 0.68 },
      surprise: { shape: { wide: 0.85, browHigh: 0.9, o: 0.6, pupil: 0.4 }, blush: 0.46 }
    },
    moves: {
      walk: walking({ length: 1.06, reach: 0.18, lift: 0.057, legScale: 0.9, wristRadius: 0.274, swing: 0.81, hips: 1.2, sway: 1.12, lean: -1, nod: -1.5 }),
      bow: PRINCE_BOW,
      curtsy: PRINCE_BOW
    }
  },
  // Playing a cheerful girl at full strain; the battery is at four percent.
  renako: {
    eyes: 1.39281,
    lap: { left: 1.102, right: 1.098, z: 0.304, clearance: 0.064 },
    stance: (t, me) => {
      const grip = { ...CLASPED, ex: 0.53, ey: -1, ez: -0.59, fx: -0.65, fy: 0.86, fz: 0.08, k: 0.56, px: -0.33, i: 0.23, m: 0.33, o: 0.38 };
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
      smile: { shape: { smile: 0.85, browSad: 0.22 }, blush: 0.58 },
      beam: { shape: { laugh: 0.92, browHigh: 0.6, wide: 0.18 }, blush: 0.86 },
      joy: { shut: 1, shape: { laugh: 0.98, browHigh: 0.78 }, blush: 0.9 },
      calm: { shape: { half: 0.57, smile: 0.36 }, blush: 0.38 },
      soft: { shut: 1, shape: { smile: 0.96, browHigh: 0.28 }, blush: 0.74 },
      worried: { shape: { winceL: 1, winceR: 1, browCross: 0.6, browSad: 0.7, wow: 1 }, blush: 1.4 },
      cry: { shape: { tear: 1, browSad: 1.1, upset: 1, open: 0.25 }, blush: 0.98 },
      ponder: { shape: { browHigh: 0.38, half: 0.21, flat: 0.52, o: 0.25 }, blush: 0.42, look: [0.55, -0.68] },
      asleep: { nap: 1, shape: { smile: 0.2, o: 0.1 }, blush: 0.56 },
      shy: { shape: { browSad: 0.95, upset: 0.35, open: 0.28 }, blush: 1.65, look: [-0.85, 0.35] },
      pout: { shape: { browCross: 0.82, upset: 0.84, half: 0.38 }, blush: 0.88 },
      sing: { nap: 1, shape: { smile: 0.48, browHigh: 0.48, open: 0.4 }, blush: 0.72 },
      surprise: { shape: { wide: 1.1, browHigh: 1, pupil: 0.9, wow: 0.95 }, blush: 0.95 }
    },
    // Small quick steps, and one eye on every exit.
    moves: { walk: walking({ length: 0.85, reach: 0.112, lift: 0.051, legScale: 0.815, wristRadius: 0.326, swing: 0.68, hips: 0.64, sway: 0.88, lean: 3.2, nod: 3, carry: (t, { dir }) => ({ nw: -dir * 21 + 14 * wave(t, 1 / 1.7) }) }) }
  }
};

export const waysOf = (art: string | undefined): Ways => WAYS[art ?? ""] ?? WAYS.mahoro3d;
/** Standing there, as only she does. */
export const stand = (t: number, me: Self): Sketch => waysOf(me.art).stance(t, me);
