/** What makes a built girl herself: how she stands, walks and smiles. What she does when is in `rig/manners.ts`. */
import { inner, outer, type Self, sideOf } from "../rig/making";
import type { MotionName } from "../rig/motions";
import { clamp, curve, smooth, wave } from "../rig/pose";
import type { Looks } from "./faces";
import { walking } from "./going";
import { type Arm, FLAT, FOLDED, HIP, type Move, SIDE } from "./hands";
import { on, type Sketch } from "./pose";

export interface Ways {
  /** How high her eyes are, in metres. */
  eyes: number;
  stance: (t: number, me: Self) => Sketch;
  looks?: Partial<Looks>;
  moves?: Partial<Record<MotionName, Move>>;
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
    eyes: 1.54,
    stance: (t, me) => rest(t, { hz: 0.09, sway: 0.5 }, { bw: 5 * me.to, nw: 9 * me.to, nr: 4 * me.to + 1.5 * wave(t, 0.08), np: 3, L: { ...FOLDED, y: 1.12 }, R: { ...FOLDED, y: 1.1, x: 0.03, z: 0.27 }, legs: { x: -0.034, t: -2 } }),
    looks: {
      smile: { shape: { smile: 0.8, browSad: 0.15 }, blush: 0.5 },
      beam: { shape: { smile: 0.7, laugh: 0.45, browHigh: 0.35 }, blush: 0.7 },
      calm: { shape: { half: 0.45, smile: 0.6 }, blush: 0.45 },
      worried: { shape: { browSad: 1, upset: 0.5, half: 0.15 }, blush: 0.4 },
      pout: { shape: { browCross: 0.45, browSad: 0.3, upset: 0.9 }, blush: 0.9, look: [-0.5, 0.2] }
    },
    moves: { walk: walking({ length: 1.04, reach: 0.135, lift: 0.055, bounce: 0.8, sway: 1.2, lean: 1.5, nod: 2, carry: (t) => ({ L: { ...FOLDED, y: 1.12 + 0.006 * wave(t, 1.9) }, R: { ...FOLDED, y: 1.1 + 0.006 * wave(t, 1.9), x: 0.03, z: 0.27 } }) }) }
  },
  // Never both feet on the ground for long.
  yu: {
    eyes: 1.5,
    stance: (t) => {
      const up = Math.abs(wave(t, 0.72)) * smooth(wave(t, 0.11) * 3 + 0.5);
      return rest(t, { hz: 0.19, sway: 0.8, deep: 0.3 }, { y: 0.016 * up, hy: -0.012 - 0.018 * (1 - up), np: -2, nr: 5 * wave(t, 0.19, 0.1), arms: { ...SIDE, x: 0.4 + 0.03 * up, y: 1.1 + 0.05 * up, z: 0.06, fx: 0.85, fy: -0.35, ...FLAT }, legs: { x: -0.005, t: 13, p: 20 * up } });
    },
    looks: {
      smile: { shape: { smile: 0.7, laugh: 0.3, browHigh: 0.4 }, blush: 0.55 },
      beam: { shape: { laugh: 0.9, browHigh: 0.7, wide: 0.3 }, blush: 0.7 },
      joy: { shut: 1, shape: { laugh: 1.15, browHigh: 1 }, blush: 1 },
      calm: { shape: { half: 0.3, smile: 0.8 }, blush: 0.5 },
      pout: { shape: { browCross: 0.8, upset: 1.2, wide: 0.2 }, blush: 1.1 },
      surprise: { shape: { wide: 1.1, browHigh: 1.1, wow: 0.8, pupil: 0.5 }, blush: 0.5 }
    },
    moves: { walk: walking({ length: 0.74, reach: 0.15, lift: 0.12, bounce: 2, swing: 1.5, sway: 2, lean: 4, nod: -3 }) }
  },

  // Every street is a runway.
  mai: {
    eyes: 1.6,
    stance: (t, me) => rest(t, { hz: 0.06, sway: 0.18, hip: -0.8 * sideOf(me) }, { bw: 5 * me.to, nw: 6 * me.to, nr: 3.5 * me.to + 1.5 * wave(t, 0.08), np: -2, bp: -2, [outer(me)]: HIP, [inner(me)]: { ...SIDE, x: 0.33 }, [me.to < 0 ? "l" : "r"]: { z: 0.06, x: 0.02, t: 16, p: 4 } }),
    looks: {
      smile: { shape: { smile: 0.85, half: 0.18, browLow: 0.15 }, blush: 0.35 },
      beam: { shape: { smile: 0.9, laugh: 0.35, browHigh: 0.35 }, blush: 0.5 },
      soft: { shape: { half: 0.55, smile: 0.95 }, blush: 0.7 },
      calm: { shape: { half: 0.5, smile: 0.45 }, blush: 0.3 },
      pout: { shape: { browLow: 0.6, browCross: 0.4, upset: 0.7, half: 0.3 }, blush: 0.6, look: [0.6, 0.1] },
      surprise: { shape: { wide: 0.7, browHigh: 0.9, o: 0.5 }, blush: 0.5 }
    },
    moves: { walk: walking({ length: 1.06, reach: 0.2, lift: 0.07, bounce: 0.8, swing: 1, hips: 2, sway: 1.2, lean: -1, nod: -3 }) }
  },
  // Playing a cheerful girl at full strain; the battery is at four percent.
  renako: {
    eyes: 1.51,
    stance: (t, me) => rest(t, { hz: 0.3, sway: 0.25, deep: 0.42 }, { hy: -0.016, bp: 2, np: 3, nw: 14 * wave(t, 0.13) - 4 * me.to, nr: 2 * wave(t, 0.21), L: { ...CLASPED, x: 0.02 + 0.006 * wave(t, 1.1) }, R: { ...CLASPED, y: 1.27, x: 0.025 + 0.006 * wave(t, 1.1, 0.5) }, legs: { x: -0.034, t: -7 } }),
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
    moves: { walk: walking({ length: 0.62, reach: 0.095, lift: 0.055, hips: 0.5, sway: 0.7, lean: 6, nod: 4, carry: (t, { dir }) => ({ nw: -dir * 20 + 26 * wave(t, 1 / 1.24), L: CLASPED, R: { ...CLASPED, y: 1.27 } }) }) }
  }
};

export const waysOf = (art: string | undefined): Ways => WAYS[art ?? ""] ?? WAYS.mahoro3d;
/** Standing there, as only she does. */
export const stand = (t: number, me: Self): Sketch => waysOf(me.art).stance(t, me);
