/** Getting somewhere on two legs that can be seen from all sides. */
import type { Self } from "../rig/making";
import { curve, smooth } from "../rig/pose";
import { type Arm, type Move, PER_METRE, SIDE } from "./hands";
import { on, type Sketch } from "./pose";

export function foot(phase: number, stride: number, lift: number) {
  const p = phase - Math.floor(phase);
  if (p < 0.56) {
    const k = p / 0.56;
    return { z: stride * (1 - 2 * k), y: 0, p: curve(k, [[0, -14], [0.16, 0], [0.62, 0], [1, 36]]) };
  }
  const k = (p - 0.56) / 0.44;
  return { z: -stride + 2 * stride * smooth(k), y: Math.sin(k * Math.PI) ** 0.9 * lift, p: curve(k, [[0, 36], [0.35, 26], [0.8, -10], [1, -14]]) };
}

/** What tells people apart from behind. */
export interface Gait {
  /** Seconds for two steps, how far the feet go to the front, and how high. */
  length: number;
  reach: number;
  lift?: number;
  bounce?: number;
  /** Arms against the legs, 1 = as usual; negative goes with them. */
  swing?: number;
  hips?: number;
  sway?: number;
  /** Bent forward, and how low she holds her head. */
  lean?: number;
  nod?: number;
  /** What her arms do instead of swinging, and anything else. */
  carry?: (t: number, me: Self) => Sketch;
  /** Model hip height divided by the reference height in the shared pose library. */
  legScale?: number;
  /** Wrist distance from the centre as it passes the widest part of the skirt. */
  wristRadius?: number;
}

export const walking = ({ length, reach, lift = 0.075, bounce = 1, swing = 1, hips = 1, sway = 1, lean = 2, nod = 1, carry, legScale, wristRadius }: Gait): Move => ({
  length,
  stride: ((2 * reach) / 0.56) * PER_METRE,
  draw: (t, me) => {
    const { dir } = me;
    const p = t / length;
    const step = Math.sin(p * Math.PI * 2);
    const half = Math.cos(p * Math.PI * 2);
    const arms = legScale ? -Math.cos(p * Math.PI * 2 - 0.22) * swing : Math.sin(p * Math.PI * 2 + 0.35) * swing;
    const arm = (s: number): Arm => {
      if (!wristRadius) return { ...SIDE, x: 0.3, y: 1.05 + 0.02 * Math.abs(s), z: 0.05 + 0.14 * s, fx: 0.3, fy: -0.9, fz: 0.25 };
      // Follow the hip as it turns and let the hand swing back in beyond the pleats.
      const z = 0.06 + 0.19 * s;
      return {
        ...SIDE, x: wristRadius - 0.525 * z * z, y: 0.986 + 0.04 * Math.abs(s), z, hips: 0.65,
        ex: 0.18, ey: -0.4, ez: -1, fx: 0.13, fy: -1, fz: 0.17 + 0.26 * s, k: 0.83
      };
    };
    const going: Sketch = {
      yaw: dir * 66,
      hy: -0.026 + 0.012 * bounce * Math.cos(p * Math.PI * 4 - 0.6),
      hw: -7 * hips * step,
      hr: 3 * hips * half,
      bp: lean,
      bw: 12 * hips * step,
      br: -2.5 * sway * half,
      nw: -dir * 30 - 5 * step,
      nr: 2.1 * sway * half,
      np: nod + 1.2 * Math.cos(p * Math.PI * 4 - 0.3),
      gaze: 0.6,
      breath: 0.5,
      L: arm(-arms),
      R: arm(arms),
      legs: { x: -0.03, t: 2 },
      l: foot(p + 0.5, reach, lift),
      r: foot(p, reach, lift)
    };
    if (legScale) {
      // Each leg is planted for 56% of a stride. Reach full height at the
      // middle of that interval and lower the hips between weight transfers.
      const support = Math.cos((p - 0.28) * Math.PI * 4);
      going.hy = (-0.01635 + 0.016 * support) / legScale;
      going.hr = 1.2 * hips * half;
      going.legs = { x: -0.012, t: 3 };
    }
    return carry ? on(going, carry(t, me)) : going;
  }
});
