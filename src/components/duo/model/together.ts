/** What the couples do that a singer on her own never had to: with each other, and because of each other. */
import { inner, outer, type Self, sideOf } from "../rig/making";
import type { MotionName } from "../rig/motions";
import { curve, smooth, wave } from "../rig/pose";
import { OWN } from "../rig/signature";
import { type Arm, EASY, FIST, FLAT, HEART, hold, type Move, SIDE } from "./hands";
import { between, on } from "./pose";
import { BEHIND, given, like, reaching, snack } from "./repertoire";
import { stand } from "./ways";

/** Which way her friend is, in the picture. */
const way = (me: Self) => me.to || 1;
/** Hand on the opposite upper arm. */
const ACROSS: Arm = { x: -0.095, y: 1.3, z: 0.225, ex: 1, ey: -0.35, ez: -0.35, k: 1, fx: -1, fy: 0.12, fz: -0.15, px: 0, py: -0.1, pz: -1, i: 0.25, m: 0.25, o: 0.3, t: 0.2 };
/** Flat over her eyes. */
const OVER: Arm = { x: 0.075, y: 1.6, z: 0.215, ex: 1, ey: -0.8, ez: 0, k: 1, fx: -0.28, fy: 0.95, fz: -0.1, px: -0.1, py: 0, pz: -1, ...FLAT, i: 0.08, m: 0.08, o: 0.12, head: 1 };

export const TOGETHER: Partial<Record<MotionName, Move>> = {
  // --- with her friend ----------------------------------------------------------------------------

  /** One of them holds on with both arms, the other one doesn't know where to put hers at first. */
  hug: {
    length: 4.4,
    once: true,
    face: { mimi: "joy", sheena: "shy" },
    eyes: (me) => [me.to * 0.8, 0.05],
    front: (me) => me.clings,
    draw: (t, me) => {
      const k = hold(t, 4.4, 0.55, 0.55);
      const to = way(me);
      const squeeze = curve(t, [[0.5, 0], [0.8, 1], [1.2, 0.6], [2.3, 0.6], [2.6, 1], [3, 0.6], [3.8, 0]]);
      const around: Arm = { x: 0.4, y: 1.36, z: 0.1, ex: 0.6, ey: -0.6, ez: 0.5, k: 1, fx: 0.55, fy: 0, fz: 0.4, px: -0.2, py: 0, pz: -1, ...EASY };
      const across: Arm = { x: -0.24, y: 1.31, z: 0.3, ex: 1, ey: -0.4, ez: 0.3, k: 1, fx: -0.95, fy: 0.05, fz: 0.2, px: 0, py: 0, pz: -1, ...EASY };
      if (me.clings) {
        return on(between(stand(t, me), { ...stand(t, me), [inner(me)]: around, [outer(me)]: across }, k), { x: to * (0.1 + 0.015 * squeeze) * k, yaw: to * 30 * k, br: to * 4 * k, nr: to * (15 + 3 * squeeze) * k, nw: to * 8 * k, np: 3 * k, hy: -0.012 - 0.012 * squeeze, gaze: 1 - k, [to > 0 ? "l" : "r"]: { p: 26 * k, z: -0.09 * k } });
      }
      const late = smooth((t - 1.1) / 0.5) * k;
      return on(between(stand(t, me), { ...stand(t, me), [inner(me)]: { ...SIDE, x: 0.36, y: 1.18, z: -0.02 }, [outer(me)]: { ...HEART, x: -0.04, y: 1.29 } }, late), { x: to * 0.05 * k, yaw: to * 12 * k, br: to * 2 * k, nr: to * (4 + 5 * late) * k, nw: -to * 6 * (k - late), np: 4 * k, gaze: 1 - k });
    }
  },

  /** Side by side, hand in hand. */
  hold: {
    length: 4.8,
    once: true,
    face: { mimi: "beam", sheena: "soft" },
    eyes: (me) => [me.to * 0.6, 0.05],
    draw: (t, me) => {
      const k = hold(t, 4.8, 0.5, 0.5);
      const to = way(me);
      const s = wave(t, 0.42);
      const hand: Arm = { x: 0.31, y: 1.075, z: 0.1 + 0.05 * s, ex: 0.4, ey: 0, ez: -1, k: 1, fx: 0.35, fy: -0.85, fz: 0.25, px: -0.6, py: 0, pz: me.who === "mimi" ? 0.7 : -0.7, i: 0.6, m: 0.65, o: 0.7, t: 0.4 };
      return on(between(stand(t, me), { ...stand(t, me), [inner(me)]: hand }, k), { hx: 0.02 * s * k, yaw: to * 9 * k, nw: to * 14 * k, nr: to * (4 + 2 * wave(t, 0.21)) * k, gaze: 1 - 0.5 * k });
    }
  },

  /** Leaning over to look into her friend's face. */
  peek: {
    length: 2.8,
    once: true,
    face: { mimi: "beam", sheena: "soft" },
    eyes: (me) => [me.to * 0.9, 0],
    draw: (t, me) => {
      const k = hold(t, 2.8, 0.5, 0.5);
      const to = way(me);
      return on(between(stand(t, me), { ...stand(t, me), L: BEHIND, R: BEHIND }, k), { yaw: to * 32 * k, hp: 10 * k, bp: 12 * k, br: to * 6 * k, np: -14 * k, nr: to * 13 * k, nw: to * 8 * k, hz: -0.05 * k, gaze: 1 - k, [to > 0 ? "l" : "r"]: { p: 24 * k, z: -0.09 * k } });
    }
  },

  /** Her head on her friend's shoulder. */
  nestle: like(OWN.nestle, (t, me) => {
    const k = hold(t, 4.8, 0.7, 0.6);
    const to = way(me);
    return on(between(stand(t, me), { ...stand(t, me), [inner(me)]: { ...SIDE, x: 0.3, y: 1.06, z: 0.03 }, [outer(me)]: { ...ACROSS, x: -0.17, y: 1.24, z: 0.24 } }, k), { x: to * 0.075 * k, yaw: to * 10 * k, br: to * 6 * k, nr: to * 22 * k, np: 7 * k, gaze: 1 - k, breath: 0.5 + 0.5 * wave(t, 0.22) });
  }),

  /** よしよし. */
  stroke: like(OWN.stroke, (t, me) => {
    const k = hold(t, 3.2, 0.5, 0.5);
    const to = way(me);
    const rub = wave(t, 1.25);
    const pat: Arm = { x: 0.47 + 0.025 * rub, y: 1.93, z: 0.14, ex: 0.3, ey: -1, ez: 0.2, k: 1, fx: 0.95, fy: 0.05 - 0.1 * rub, fz: 0.15, px: 0, py: -1, pz: 0.1, ...FLAT, i: 0.18, m: 0.18, o: 0.22, spread: 0.5 };
    return on(between(stand(t, me), { ...stand(t, me), [inner(me)]: pat }, k), { yaw: to * 16 * k, nw: to * 18 * k, nr: to * 6 * k, br: to * 2 * k, gaze: 1 - k, legs: { x: -0.02, t: 6, p: 14 * k } });
  }),

  /** Come on, come on. */
  tug: like(OWN.tug, (t, me) => {
    const k = hold(t, 2.4, 0.3, 0.45);
    const to = way(me);
    const pull = Math.max(0, wave(t, 1.35)) * k;
    const grab: Arm = { x: 0.4 - 0.05 * pull, y: 1.2, z: 0.16, ex: 0.4, ey: -0.8, ez: -0.4, k: 1, fx: 0.9, fy: -0.15, fz: 0.2, px: 0, py: -0.7, pz: -0.6, ...FIST, i: 0.7, m: 0.75, o: 0.8 };
    return on(between(stand(t, me), { ...stand(t, me), [inner(me)]: grab, [outer(me)]: { ...grab, x: -0.2 + 0.05 * pull, z: 0.28, fx: -0.9 } }, k), { yaw: to * 26 * k, x: -to * 0.03 * pull, hx: -to * 0.04 * pull, hy: -0.012 - 0.04 * pull, br: -to * 9 * pull, nw: to * 12 * k, nr: -to * 6 * pull, gaze: 1 - k, [to > 0 ? "l" : "r"]: { x: 0.06 * k, p: 8 * k } });
  }),

  /** A hand held out, a rose, and the other hand on her heart. */
  offer: like(OWN.offer, (t, me) => {
    const k = hold(t, 3.8, 0.55, 0.5);
    const to = way(me);
    const give: Arm = { x: 0.37, y: 1.33 + 0.008 * wave(t, 0.6), z: 0.3, ex: 0.5, ey: -1, ez: -0.3, k: 1, fx: 0.55, fy: 0.45, fz: 0.6, px: -0.6, py: 0.4, pz: -0.3, i: 0.5, m: 0.6, o: 0.7, t: 0.5 };
    return on(between(stand(t, me), { ...stand(t, me), [inner(me)]: give, [outer(me)]: HEART }, k), { yaw: to * 30 * k, hy: -0.012 - 0.05 * k, bp: 9 * k, np: 3 * k, nw: to * 10 * k, nr: to * 5 * k, gaze: 1 - k, [to > 0 ? "l" : "r"]: { z: -0.14 * k, p: 26 * k } });
  }, (t, me) => given(0.35, 3.45, { what: "rose", hand: inner(me), wide: 0.105, turn: 10 * way(me), off: [0.03 * way(me), 0.1, 0.03] })(t)),

  // --- because of her ------------------------------------------------------------------------------

  /** Fingertips against each other; a look at her friend, and quickly away again. */
  fidget: like(OWN.fidget, (t, me) => {
    const k = hold(t, 4.2, 0.45, 0.5);
    const to = way(me);
    const tap = 0.016 * (0.5 + 0.5 * wave(t, 1.7));
    const glance = curve(t, [[0.7, -0.35], [1.2, 0.8], [1.9, 0.8], [2.08, -0.8], [3.7, -0.5]]);
    const tip: Arm = { x: 0.045 + tap, y: 1.27, z: 0.265, ex: 1, ey: -0.6, ez: -0.2, k: 1, fx: -0.8, fy: 0.45, fz: 0.2, px: -0.4, py: -0.3, pz: -0.8, i: 0.15, m: 0.75, o: 0.85, t: 0.5 };
    return reaching(t, me, k, { L: tip, R: tip }, { nw: to * 26 * glance * k, np: (13 - 5 * Math.max(0, glance)) * k, nr: to * 4 * glance * k, hx: 0.01 * wave(t, 0.5) * k, gaze: 1 - k, legs: { x: -0.04 * k, t: 6 - 15 * k } });
  }),

  /** Behind both hands; after a while she looks whether it is over. */
  hide: like(OWN.hide, (t, me) => {
    const k = hold(t, 3.8, 0.35, 0.5);
    const peep = curve(t, [[1.7, 0], [2.1, 1], [2.9, 1], [3.1, 0.2]]);
    const shake = wave(t, 1.6) * (1 - peep);
    const hand = { ...OVER, y: OVER.y as number - 0.075 * peep, x: 0.075 + 0.02 * peep };
    return reaching(t, me, k, { L: hand, R: hand }, { hy: -0.012 - 0.05 * k, bp: 6 * k, np: (15 - 8 * peep) * k, nw: 8 * shake * k, gaze: 1 - k, legs: { x: -0.036 * k, t: 6 - 14 * k } });
  }),

  /** Everything at once and nothing in order. */
  panic: like(OWN.panic, (t, me) => {
    const k = hold(t, 2.6, 0.18, 0.45);
    const w = wave(t, 4.2);
    // Her friend is on one side; that hand stays close.
    const flail = (s: number, near = 0): Arm => ({ x: 0.33 + 0.04 * s - 0.1 * near, y: 1.5 + 0.15 * s - (0.14 + 0.07 * s) * near, z: 0.2 + 0.05 * near, ex: 1, ey: -0.6, ez: -0.2, k: 1, fx: (0.3 + 0.35 * s) * (1 - 0.8 * near), fy: 0.85, fz: 0.2, px: 0, py: 0, pz: 1, ...FLAT, spread: 1.4 });
    const near = me.to ? 1 : 0;
    return reaching(t, me, k, { [outer(me)]: flail(way(me) * w), [inner(me)]: flail(-way(me) * w, near) }, { y: 0.012 * Math.abs(w) * k, hy: -0.012 - 0.02 * k, bw: 9 * wave(t, 1.4) * k, nw: 26 * wave(t, 1.4) * k, nr: 6 * wave(t, 2.1) * k, gaze: 1 - k, l: { y: 0.04 * Math.max(0, w) * k, p: 18 * Math.max(0, w) * k }, r: { y: 0.04 * Math.max(0, -w) * k, p: 18 * Math.max(0, -w) * k } });
  }),

  /** As if the ceiling were interesting. */
  scratch: like(OWN.scratch, (t, me) => {
    const k = hold(t, 2.7, 0.4, 0.45);
    const s = sideOf(me);
    const neck: Arm = { x: 0.1 + 0.01 * wave(t, 3.4), y: 1.6 + 0.012 * wave(t, 3.4, 0.2), z: -0.09, ex: 1, ey: 0.25, ez: 0.1, k: 1, fx: -0.7, fy: 0.35, fz: -0.5, px: -0.2, py: 0, pz: 1, i: 0.35, m: 0.35, o: 0.4, t: 0.2, head: 0.6 };
    return reaching(t, me, k, { [outer(me)]: neck }, { nr: -8 * s * k, nw: -20 * s * k, np: -6 * k, br: -3 * s * k, gaze: 1 - k });
  }),

  /** Her head gets heavy, and heavier. */
  doze: like(OWN.doze, (t, me) => {
    const sink = curve(t, [[0, 0], [1.1, 0.5], [1.4, 0.35], [3.1, 1], [3.6, 1.05]]);
    const s = sideOf(me);
    return on(stand(t, me), { hy: -0.02 - 0.014 * sink, bp: 5 + 7 * sink, br: 4 * s * sink, np: 5 + 22 * sink, nr: 11 * s * sink, gaze: 0, breath: 0.5 + 0.5 * wave(t, 0.2) });
  }),

  /** Listening with her whole face in her hands. */
  dote: like(OWN.dote, (t, me) => {
    const k = hold(t, 3.8, 0.45, 0.5);
    const s = wave(t, 0.62);
    const cheek: Arm = { x: 0.105, y: 1.535, z: 0.185, ex: 0.7, ey: -1, ez: 0.1, k: 1, fx: 0.05, fy: 0.95, fz: -0.25, px: -0.5, py: 0.2, pz: -0.8, i: 0.3, m: 0.3, o: 0.34, t: 0.1, head: 1 };
    return reaching(t, me, k, { L: cheek, R: cheek }, { hx: 0.024 * s * k, br: 4 * s * k, nr: 7 * wave(t, 0.62, -0.1) * k, nw: way(me) * 13 * k, np: 3 * k, gaze: 0.4, l: { p: 14 * Math.max(0, s) * k }, r: { p: 14 * Math.max(0, -s) * k } });
  }),

  /** Arms folded, eyes elsewhere, and a foot that gives her away. */
  fold: like(OWN.fold, (t, me) => {
    const k = hold(t, 3.8, 0.45, 0.5);
    const s = sideOf(me);
    const tap = Math.max(0, wave(t, 1.5)) * k;
    return reaching(t, me, k, { L: { ...ACROSS, y: 1.32 }, R: { ...ACROSS, y: 1.27, z: 0.25 } }, { nw: -22 * s * k, np: -5 * k, nr: -4 * s * k, bw: -6 * s * k, gaze: 1 - 0.8 * k, [s > 0 ? "l" : "r"]: { p: -14 * tap, z: 0.03 * k, t: 14 } });
  }),

  /** Long hair, over the shoulder, once and for all. */
  flip: like(OWN.flip, (t, me) => {
    const k = hold(t, 2.3, 0.3, 0.5);
    const s = sideOf(me);
    const toss = curve(t, [[0, 0], [0.45, -1], [0.85, 1], [1.7, 0.6], [2.3, 0]]);
    const go = smooth((t - 0.45) / 0.4);
    const hand: Arm = { x: 0.12 + 0.3 * go, y: 1.52 + 0.06 * go, z: 0.04 + 0.05 * go, ex: 1, ey: -0.2, ez: -0.2, k: 1, fx: -0.4 + 1.3 * go, fy: 0.5 - 0.2 * go, fz: -0.4 + 0.4 * go, px: 0.3, py: 0, pz: 1 - 1.4 * go, ...FLAT, spread: 0.8 * go };
    return reaching(t, me, k, { [outer(me)]: hand }, { nw: 22 * s * toss, nr: 7 * s * toss, np: -7 * Math.max(0, toss), hx: -0.02 * s * k, br: 3 * s * k, gaze: 0.4 });
  }),

  // --- with something in their hands ---------------------------------------------------------------

  doughnut: snack("doughnut", 0.13),
  cupcake: snack("cupcake", 0.12),

  /** It does come back, most of the time. */
  boomerang: like(OWN.boomerang, (t, me) => {
    const k = hold(t, 4.8, 0.35, 0.5);
    const s = sideOf(me);
    const away = curve(t, [[0.85, 0], [1.7, 1], [2.8, 0.8], [3.4, 0]]);
    const wind = curve(t, [[0, 0], [0.5, 1], [0.85, -0.6], [1.4, 0]]);
    const caught = curve(t, [[3.3, 0], [3.42, 1], [3.9, 0]]);
    const hand: Arm = { x: 0.33 - 0.06 * wind, y: 1.5 + 0.1 * wind + 0.06 * caught - 0.24 * away, z: 0.12 - 0.22 * wind + 0.14 * caught, ex: 0.8, ey: -0.6, ez: -0.4, k: 1, fx: 0.4, fy: 0.85, fz: 0.1, px: -0.5, py: 0, pz: 0.8, i: 0.5, m: 0.6, o: 0.7, t: 0.5 };
    return reaching(t, me, k, { [outer(me)]: hand }, { bw: 14 * s * (wind - away * 0.4), br: 4 * s * wind, hy: -0.012 - 0.03 * caught, nw: -18 * s * away, np: -12 * away, gaze: 1 - k });
  }, (t, me) => {
    if (t < 0.15 || t > 4.45) return null;
    const s = sideOf(me);
    const u = Math.min(1, Math.max(0, (t - 0.85) / 2.55));
    const far = Math.sin(u * Math.PI);
    return { what: "boomerang", hand: outer(me), wide: 0.17, turn: -s * (1800 * u + 30), off: [-s * 0.3 * far, 0.05 + 0.42 * Math.sin(u * Math.PI * 1.5) * (1 - 0.35 * u) * (u < 1 ? 1 : 0), 0.03 + 0.1 * far] };
  })
};
