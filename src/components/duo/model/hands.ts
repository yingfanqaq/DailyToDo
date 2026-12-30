/** What movements of the built figures are made of: ways to hold a hand. */
import type { Prop, Self, Timing } from "../rig/making";
import { smooth } from "../rig/pose";
import type { Sketch } from "./pose";

/** Pixels of the drawings per metre, so that built and drawn figures share stage and window. */
export const PER_METRE = 1090;

/** Centre spacing in the same units as the director, including room for the pleated hems. */
export function schoolSpacing(couple: string | undefined) {
  if (couple === "sakura") return 0.378 * PER_METRE;
  if (couple === "watanare") return 0.482 * PER_METRE;
}

/** Something in her hands: which hand or both, how wide (metres), and where from the palm. */
export interface Carried {
  what: Prop;
  hand: "L" | "R" | "both";
  /** Worn instead of held: goes with the head or the chest, `off` is its place in the T-pose. */
  worn?: "head" | "chest";
  wide: number;
  turn?: number;
  off?: [x: number, y: number, z: number];
}

export interface Move extends Timing {
  draw: (t: number, me: Self) => Sketch;
  carried?: (t: number, me: Self) => Carried | null;
}

export type Arm = NonNullable<Sketch["L"]>;

export const hold = (t: number, length: number, rise = 0.4, fall = 0.45) => smooth(t / rise) * smooth((length - t) / fall);
/** 0 to 1 and back, `n` times between `from` and `to`. */
export const beats = (t: number, from: number, to: number, n: number) => (t < from || t > to ? 0 : (1 - Math.cos(((t - from) / (to - from)) * n * Math.PI * 2)) / 2);

// --- hands ---------------------------------------------------------------------------------

export const FIST = { i: 0.95, m: 1, o: 1, t: 0.9 };
export const FLAT = { i: 0.04, m: 0.06, o: 0.1, t: 0.05 };
export const EASY = { i: 0.2, m: 0.3, o: 0.38, t: 0.2 };
/** Two fingers up. */
export const PEACE = { i: 0, m: 0, o: 1, t: 1, spread: 1.6 };

/** By her side, clear of the skirt, fingers a little spread as on a stage. */
export const SIDE: Arm = { x: 0.35, y: 1.05, z: 0.05, k: 0.55, fx: 0.55, fy: -0.8, fz: 0.12, px: -0.75, py: -0.5, pz: 0, ...EASY };
/** Folded in front of her. */
export const FOLDED: Arm = { x: 0.055, y: 1.13, z: 0.255, ex: 1, ey: -0.1, ez: -0.35, k: 0.9, fx: -0.62, fy: -0.75, fz: 0.1, px: -0.15, py: -0.2, pz: -1, ...EASY };
/** On her hip. */
export const HIP: Arm = { x: 0.185, y: 1.2, z: 0.045, ex: 1, ey: 0.1, ez: -0.35, k: 1, fx: -0.5, fy: -0.35, fz: 0.75, px: -0.85, py: -0.1, pz: -0.55, i: 0.2, m: 0.25, o: 0.3, t: 0.1, hips: 0.7 };
/** Up beside her head, palm to the front. */
export const RAISED: Arm = { x: 0.34, y: 1.62, z: 0.14, ex: 0.8, ey: -1, ez: -0.1, k: 0.62, fx: 0.12, fy: 1, fz: 0.05, px: 0, py: 0, pz: 1, ...FLAT, spread: 0.6 };
/** At her chest, over the ribbon. */
export const HEART: Arm = { x: 0.06, y: 1.36, z: 0.24, ex: 0.9, ey: -0.7, ez: -0.2, k: 1, fx: -0.75, fy: 0.6, fz: 0.1, px: -0.1, py: 0, pz: -1, ...EASY };
/** A finger to her chin. */
export const CHIN: Arm = { x: 0.085, y: 1.475, z: 0.205, ex: 0.7, ey: -1, ez: 0, k: 1, fx: -0.35, fy: 0.9, fz: -0.25, px: -0.4, py: -0.2, pz: -1, i: 0.15, m: 0.9, o: 1, t: 0.6, head: 0.6 };
/** With the microphone at her mouth. */
export const MIC: Arm = { x: 0.1, y: 1.475, z: 0.225, ex: 0.8, ey: -0.9, ez: 0, k: 1, fx: -0.7, fy: 0.35, fz: 0.3, px: -0.5, py: 0, pz: -0.8, ...FIST, head: 0.5 };
