/** What the couples do that a singer on her own never had to: with each other, and because of each other. */
import { inner, outer, type Self, sideOf } from "../rig/making";
import type { MotionName } from "../rig/motions";
import { clamp, curve, smooth, wave } from "../rig/pose";
import { OWN } from "../rig/signature";
import { type Arm, EASY, FIST, FLAT, HEART, hold, type Move, PER_METRE, SIDE } from "./hands";
import { between, on } from "./pose";
import { arc, BEHIND, given, like, reaching, snack } from "./repertoire";
import { stand } from "./ways";

/** Which way her friend is, in the picture. */
const way = (me: Self) => me.to || 1;
/** Live centre-to-centre gap to her partner in metres. */
const gapM = (me: Self) => (me.gap?.() ?? me.close ?? 0.42 * PER_METRE) / PER_METRE;
/** Partner height offset expressed in the 1.935 m reference pose scale. */
const tallDelta = (me: Self) => {
  const mine = me.myTall?.();
  const theirs = me.partnerTall?.();
  if (!mine || !theirs || mine < 0.8) return 0;
  return clamp(((theirs - mine) * 1.935) / mine, -0.22, 0.22);
};
/** Hand on the opposite upper arm. */
const ACROSS: Arm = { x: -0.04, y: 1.3, z: 0.255, ex: 0.95, ey: -0.45, ez: -0.25, k: 0.55, fx: -0.88, fy: 0.14, fz: 0.28, px: -0.1, py: -0.1, pz: -0.95, i: 0.25, m: 0.25, o: 0.3, t: 0.2 };
/** Flat over her eyes. */
const OVER: Arm = { x: 0.095, y: 1.57, z: 0.235, ex: 0.9, ey: -0.8, ez: -0.1, k: 0.55, fx: -0.28, fy: 0.94, fz: 0.08, px: -0.12, py: 0, pz: -0.98, ...FLAT, i: 0.08, m: 0.08, o: 0.12, head: 1 };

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
      // Solo guard: face the user with a warm two-hand heart hug instead of hugging empty air.
      if (me.to === 0) {
        const push = 0.025 * Math.sin(t * 2.4) * k;
        const half: Arm = { x: 0.08, y: 1.39, z: 0.24 + push, ex: 0.95, ey: -0.55, ez: -0.2, k: 0.54, fx: -0.45, fy: 0.86, fz: 0.22, px: -0.55, py: -0.5, pz: 0.4, i: 0.5, m: 0.55, o: 0.6, t: 0.1 };
        return on(arc(stand(t, me), { L: half, R: half }, k), { nr: 6 * Math.sin(t * 2.2) * k, np: 3 * k, br: 3 * Math.sin(t * 2.2) * k });
      }
      const to = way(me);
      const g = gapM(me);
      const stepIn = clamp((g - 0.235) * 0.46, 0.055, 0.135);
      const squeeze = curve(t, [[0.5, 0], [0.8, 1], [1.2, 0.6], [2.3, 0.6], [2.6, 1], [3, 0.6], [3.8, 0]]);
      const around: Arm = { x: 0.36, y: 1.34, z: 0.16, ex: 0.72, ey: -0.65, ez: 0.32, k: 0.54, fx: 0.52, fy: 0.04, fz: 0.6, px: -0.25, py: 0, pz: -0.95, ...EASY };
      const across: Arm = { x: -0.1, y: 1.3, z: 0.32, ex: 0.95, ey: -0.45, ez: 0.22, k: 0.54, fx: -0.88, fy: 0.06, fz: 0.38, px: -0.1, py: 0, pz: -0.98, ...EASY };
      if (me.clings) {
        return on(arc(stand(t, me), { [inner(me)]: around, [outer(me)]: across }, k), {
          x: to * (stepIn + 0.012 * squeeze) * k,
          yaw: to * 26 * k,
          br: to * 3.5 * k,
          nr: to * (11 + 2.5 * squeeze) * k,
          nw: to * 8 * k,
          np: 3 * k,
          hy: -0.012 - 0.01 * squeeze,
          gaze: 1 - k,
          [to > 0 ? "l" : "r"]: { p: 24 * k, z: -0.08 * k }
        });
      }
      const late = smooth((t - 1.1) / 0.5) * k;
      return on(arc(stand(t, me), { [inner(me)]: { ...SIDE, x: 0.35, y: 1.19, z: 0.05, k: 0.5 }, [outer(me)]: { ...HEART, x: 0.02, y: 1.29, k: 0.54 } }, late), {
        x: to * (stepIn * 0.52) * k,
        yaw: to * 12 * k,
        br: to * 2 * k,
        nr: to * (4 + 4 * late) * k,
        nw: -to * 6 * (k - late),
        np: 4 * k,
        gaze: 1 - k
      });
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
      if (me.to === 0) {
        const offerHand: Arm = { x: 0.24, y: 1.32, z: 0.32, ex: 0.75, ey: -0.9, ez: -0.2, k: 0.52, fx: 0.22, fy: 0.52, fz: 0.8, px: -0.1, py: 0.85, pz: 0.45, ...FLAT, i: 0.08, m: 0.12, o: 0.18 };
        return on(arc(stand(t, me), { R: offerHand }, k), { bp: 4 * k, np: -2 * k, nr: 5 * k });
      }
      const to = way(me);
      const s = wave(t, 0.42);
      const g = gapM(me);
      const dy = tallDelta(me) * 0.27;
      const reachX = clamp((g * 0.5 - 0.022) / 0.75, 0.21, 0.32);
      const hand: Arm = {
        x: reachX,
        y: 1.08 + dy,
        z: 0.17 + 0.04 * s,
        ex: 0.45,
        ey: -0.15,
        ez: -0.9,
        k: 0.48,
        fx: 0.32,
        fy: -0.86,
        fz: 0.3,
        px: -0.65,
        py: 0,
        pz: me.who === "mimi" ? 0.65 : -0.65,
        i: 0.58,
        m: 0.62,
        o: 0.68,
        t: 0.4
      };
      return on(between(stand(t, me), { ...stand(t, me), [inner(me)]: hand }, k), {
        hx: 0.016 * s * k,
        yaw: to * 8 * k,
        nw: to * 14 * k,
        nr: to * (4 + 2 * wave(t, 0.21)) * k,
        gaze: 1 - 0.5 * k
      });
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
      const back = { ...BEHIND, k: 0.48 };
      if (me.to === 0) {
        return on(between(stand(t, me), { ...stand(t, me), L: back, R: back }, k), { hp: 11 * k, bp: 9 * k, hz: -0.04 * k, np: -16 * k, nr: 10 * k, gaze: 1 - k });
      }
      const to = way(me);
      return on(between(stand(t, me), { ...stand(t, me), L: back, R: back }, k), { yaw: to * 28 * k, hp: 10 * k, bp: 11 * k, br: to * 5 * k, np: -13 * k, nr: to * 12 * k, nw: to * 8 * k, hz: -0.045 * k, gaze: 1 - k, [to > 0 ? "l" : "r"]: { p: 22 * k, z: -0.08 * k } });
    }
  },

  /** Her head on her friend's shoulder. */
  nestle: like(OWN.nestle, (t, me) => {
    const k = hold(t, 4.8, 0.7, 0.6);
    if (me.to === 0) {
      return on(stand(t, me), { nr: 13 * k, np: 5 * k, br: 4 * k, breath: 0.5 + 0.5 * wave(t, 0.22) });
    }
    const to = way(me);
    const g = gapM(me);
    // Keep safe head clearance (no skull overlap) while gently leaning toward partner's shoulder.
    const step = clamp((g - 0.34) * 0.44, 0.022, 0.072);
    const outerArm: Arm = { ...ACROSS, x: -0.03, y: 1.25, z: 0.27, ex: 0.92, ey: -0.5, ez: -0.15, k: 0.52 };
    return on(arc(stand(t, me), { [inner(me)]: { ...SIDE, x: 0.3, y: 1.06, z: 0.05, k: 0.48 }, [outer(me)]: outerArm }, k), {
      x: to * step * k,
      yaw: to * 9 * k,
      br: to * 4.5 * k,
      nr: to * 16 * k,
      np: 6 * k,
      gaze: 1 - k,
      breath: 0.5 + 0.5 * wave(t, 0.22)
    });
  }),

  /** よしよし. */
  stroke: like(OWN.stroke, (t, me) => {
    const k = hold(t, 3.2, 0.5, 0.5);
    const rub = wave(t, 1.25);
    if (me.to === 0) {
      const patAir: Arm = { x: 0.22 + 0.02 * rub, y: 1.48, z: 0.32, ex: 0.75, ey: -0.9, ez: -0.15, k: 0.52, fx: 0.15, fy: 0.35 - 0.12 * rub, fz: 0.88, px: 0, py: -0.95, pz: 0.25, ...FLAT, spread: 0.4 };
      return on(arc(stand(t, me), { R: patAir }, k), { nr: 6 * k, np: 2 * k });
    }
    const to = way(me);
    const g = gapM(me);
    // Align hand directly over partner's crown (+1.5 cm) with elbow lifted cleanly over head so palm curves down naturally.
    const step = clamp((g - 0.36) * 0.62, 0.01, 0.085);
    const targetY = clamp(1.96 + tallDelta(me), 1.76, 2.04);
    const reachX = clamp(0.41 + (g - 0.38) * 0.36, 0.41, 0.48);
    const pat: Arm = {
      x: reachX + 0.02 * rub,
      y: targetY,
      z: 0.14,
      ex: 0.55,
      ey: 0.72,
      ez: 0.12,
      k: 0.68,
      fx: 0.92,
      fy: -0.22 - 0.08 * rub,
      fz: -0.05,
      px: -0.15,
      py: -0.97,
      pz: 0.14,
      ...FLAT,
      i: 0.22,
      m: 0.24,
      o: 0.28,
      spread: 0.38
    };
    return on(arc(stand(t, me), { [inner(me)]: pat }, k), {
      x: to * step * k,
      yaw: to * 14 * k,
      nw: to * 16 * k,
      nr: to * 6 * k,
      br: to * 2 * k,
      gaze: 1 - k,
      legs: { x: -0.02, t: 6, p: 12 * k }
    });
  }),

  /** Come on, come on. */
  tug: like(OWN.tug, (t, me) => {
    const k = hold(t, 2.4, 0.36, 0.48);
    const pull = Math.max(0, wave(t, 1.35)) * k;
    if (me.to === 0) {
      const beckon: Arm = { x: 0.22, y: 1.34 + 0.03 * pull, z: 0.32 - 0.04 * pull, ex: 0.85, ey: -0.8, ez: -0.2, k: 0.52, fx: 0.1, fy: 0.35, fz: 0.9, px: 0, py: -0.8, pz: -0.5, ...EASY };
      return on(arc(stand(t, me), { R: beckon }, k), { nr: 7 * k, bp: 4 * pull });
    }
    const to = way(me);
    const grabIn: Arm = { x: 0.39 - 0.045 * pull, y: 1.22, z: 0.2, ex: 0.72, ey: -0.75, ez: -0.35, k: 0.52, fx: 0.84, fy: -0.1, fz: 0.4, px: 0, py: -0.75, pz: -0.6, ...FIST, i: 0.7, m: 0.75, o: 0.8 };
    const grabOut: Arm = { x: 0.06 + 0.04 * pull, y: 1.22, z: 0.28, ex: 0.95, ey: -0.65, ez: -0.22, k: 0.52, fx: -0.72, fy: -0.08, fz: 0.58, px: -0.2, py: -0.75, pz: -0.55, ...FIST, i: 0.7, m: 0.75, o: 0.8 };
    return on(arc(stand(t, me), { [inner(me)]: grabIn, [outer(me)]: grabOut }, k), {
      yaw: to * 22 * k,
      x: -to * 0.028 * pull,
      hx: -to * 0.035 * pull,
      hy: -0.012 - 0.032 * pull,
      br: -to * 8 * pull,
      nw: to * 12 * k,
      nr: -to * 6 * pull,
      gaze: 1 - k,
      [to > 0 ? "l" : "r"]: { x: 0.05 * k, p: 8 * k }
    });
  }),

  /** A hand held out, a rose, and the other hand on her heart. */
  offer: like(OWN.offer, (t, me) => {
    const k = hold(t, 3.8, 0.55, 0.5);
    const to = me.to;
    const give: Arm = { x: to ? 0.36 : 0.22, y: 1.33 + 0.008 * wave(t, 0.6), z: to ? 0.3 : 0.34, ex: 0.65, ey: -0.95, ez: -0.25, k: 0.56, fx: to ? 0.5 : 0.12, fy: 0.48, fz: 0.68, px: -0.5, py: 0.45, pz: -0.25, i: 0.5, m: 0.6, o: 0.7, t: 0.5 };
    return on(arc(stand(t, me), { [inner(me)]: give, [outer(me)]: { ...HEART, k: 0.56 } }, k), {
      yaw: to * 28 * k,
      hy: -0.012 - 0.045 * k,
      bp: 8 * k,
      np: 3 * k,
      nw: to * 10 * k,
      nr: (to || 1) * 5 * k,
      gaze: 1 - k,
      [(to || 1) > 0 ? "l" : "r"]: { z: -0.065 * k, p: 14 * k }
    });
  }, (t, me) => given(0.35, 3.45, { what: "rose", hand: inner(me), wide: 0.105, turn: 10 * way(me), off: [0.03 * way(me), 0.1, 0.03] })(t)),

  // --- because of her ------------------------------------------------------------------------------

  /** Fingertips against each other; a look at her friend, and quickly away again. */
  fidget: like(OWN.fidget, (t, me) => {
    const k = hold(t, 4.2, 0.45, 0.5);
    const to = way(me);
    const tap = 0.016 * (0.5 + 0.5 * wave(t, 1.7));
    const glance = curve(t, [[0.7, -0.35], [1.2, 0.8], [1.9, 0.8], [2.08, -0.8], [3.7, -0.5]]);
    const tip: Arm = { x: 0.055 + tap, y: 1.28, z: 0.27, ex: 0.95, ey: -0.65, ez: -0.2, k: 0.54, fx: -0.75, fy: 0.45, fz: 0.38, px: -0.4, py: -0.3, pz: -0.8, i: 0.15, m: 0.75, o: 0.85, t: 0.5 };
    return on(arc(stand(t, me), { L: tip, R: tip }, k), { nw: to * 24 * glance * k, np: (12 - 5 * Math.max(0, glance)) * k, nr: to * 4 * glance * k, hx: 0.01 * wave(t, 0.5) * k, gaze: 1 - k, legs: { x: -0.035 * k, t: 6 - 14 * k } });
  }),

  /** Behind both hands; after a while she looks whether it is over. */
  hide: like(OWN.hide, (t, me) => {
    const k = hold(t, 3.8, 0.42, 0.52);
    const peep = curve(t, [[1.7, 0], [2.1, 1], [2.9, 1], [3.1, 0.2]]);
    const shake = wave(t, 1.6) * (1 - peep);
    const hand = { ...OVER, y: OVER.y as number - 0.07 * peep, x: 0.095 + 0.02 * peep };
    return on(arc(stand(t, me), { L: hand, R: hand }, k), { hy: -0.012 - 0.045 * k, bp: 6 * k, np: (14 - 7 * peep) * k, nw: 8 * shake * k, gaze: 1 - k, legs: { x: -0.034 * k, t: 6 - 13 * k } });
  }),

  /** Everything at once and nothing in order. */
  panic: like(OWN.panic, (t, me) => {
    const k = hold(t, 2.6, 0.3, 0.48);
    const w = wave(t, 2.6);
    // Her friend is on one side; that hand stays close.
    const flail = (s: number, near = 0): Arm => ({
      x: 0.31 + 0.032 * s - 0.08 * near,
      y: 1.48 + 0.095 * s - (0.1 + 0.045 * s) * near,
      z: 0.23 + 0.035 * near,
      ex: 0.92,
      ey: -0.72,
      ez: -0.2,
      k: 0.52,
      fx: (0.24 + 0.24 * s) * (1 - 0.7 * near),
      fy: 0.9,
      fz: 0.28,
      px: 0,
      py: 0,
      pz: 1,
      ...FLAT,
      spread: 1.35
    });
    const near = me.to ? 1 : 0;
    return on(arc(stand(t, me), { [outer(me)]: flail(way(me) * w), [inner(me)]: flail(-way(me) * w, near) }, k), {
      y: 0.01 * Math.abs(w) * k,
      hy: -0.012 - 0.018 * k,
      bw: 8 * wave(t, 1.3) * k,
      nw: 22 * wave(t, 1.3) * k,
      nr: 5 * wave(t, 1.9) * k,
      gaze: 1 - k,
      l: { y: 0.018 * Math.max(0, w) * k, p: 11 * Math.max(0, w) * k },
      r: { y: 0.018 * Math.max(0, -w) * k, p: 11 * Math.max(0, -w) * k }
    });
  }),

  /** As if the ceiling were interesting. */
  scratch: like(OWN.scratch, (t, me) => {
    const k = hold(t, 2.7, 0.58, 0.58);
    const s = sideOf(me);
    const neck: Arm = {
      x: 0.21 + 0.01 * wave(t, 2.6),
      y: 1.545 + 0.01 * wave(t, 2.6, 0.2),
      z: 0.06,
      ex: 0.95,
      ey: -0.35,
      ez: 0.05,
      k: 0.46,
      fx: -0.45,
      fy: 0.72,
      fz: -0.35,
      px: -0.35,
      py: 0,
      pz: 0.92,
      i: 0.35,
      m: 0.35,
      o: 0.4,
      t: 0.2,
      head: 0.6
    };
    return on(arc(stand(t, me), { [outer(me)]: neck }, k, false), { nr: -8 * s * k, nw: -18 * s * k, np: -6 * k, br: -3 * s * k, gaze: 1 - k });
  }),

  /** Her head gets heavy, and heavier. */
  doze: like(OWN.doze, (t, me) => {
    const sink = curve(t, [[0, 0], [1.1, 0.5], [1.4, 0.35], [3.1, 1], [3.6, 1.05]]);
    const s = sideOf(me);
    return on(stand(t, me), { hy: -0.02 - 0.014 * sink, bp: 5 + 7 * sink, br: 4 * s * sink, np: 5 + 22 * sink, nr: 11 * s * sink, gaze: 0, breath: 0.5 + 0.5 * wave(t, 0.2) });
  }),

  /** Listening with her whole face in her hands. */
  dote: like(OWN.dote, (t, me) => {
    const k = hold(t, 3.8, 0.5, 0.52);
    const s = wave(t, 0.62);
    const cheek: Arm = { x: 0.135, y: 1.52, z: 0.21, ex: 0.78, ey: -1, ez: -0.05, k: 0.52, fx: -0.18, fy: 0.94, fz: 0.12, px: -0.58, py: 0.18, pz: -0.78, i: 0.3, m: 0.3, o: 0.34, t: 0.1, head: 1 };
    return on(arc(stand(t, me), { L: cheek, R: cheek }, k), { hx: 0.022 * s * k, br: 4 * s * k, nr: 7 * wave(t, 0.62, -0.1) * k, nw: way(me) * 12 * k, np: 3 * k, gaze: 0.4, l: { p: 13 * Math.max(0, s) * k }, r: { p: 13 * Math.max(0, -s) * k } });
  }),

  /** Arms folded, eyes elsewhere, and a foot that gives her away. */
  fold: like(OWN.fold, (t, me) => {
    const k = hold(t, 3.8, 0.48, 0.52);
    const s = sideOf(me);
    const tap = Math.max(0, wave(t, 1.5)) * k;
    return on(arc(stand(t, me), { L: { ...ACROSS, y: 1.32 }, R: { ...ACROSS, y: 1.27, z: 0.265 } }, k), { nw: -22 * s * k, np: -5 * k, nr: -4 * s * k, bw: -6 * s * k, gaze: 1 - 0.8 * k, [s > 0 ? "l" : "r"]: { p: -14 * tap, z: 0.03 * k, t: 14 } });
  }),

  /** Long hair, over the shoulder, once and for all. */
  flip: like(OWN.flip, (t, me) => {
    const k = hold(t, 2.3, 0.42, 0.52);
    const s = sideOf(me);
    const toss = curve(t, [[0, 0], [0.48, -0.9], [0.95, 1], [1.7, 0.6], [2.3, 0]]);
    const go = smooth((t - 0.45) / 0.56);
    const hand: Arm = {
      x: 0.23 + 0.2 * go,
      y: 1.51 + 0.06 * go,
      z: 0.14 + 0.04 * go,
      ex: 0.95,
      ey: -0.45,
      ez: -0.18,
      k: 0.5,
      fx: -0.15 + 1.0 * go,
      fy: 0.62 - 0.25 * go,
      fz: 0.25 + 0.15 * go,
      px: 0.25,
      py: 0,
      pz: 0.9 - 1.2 * go,
      ...FLAT,
      spread: 0.75 * go
    };
    return on(arc(stand(t, me), { [outer(me)]: hand }, k, true), { nw: 20 * s * toss, nr: 7 * s * toss, np: -6 * Math.max(0, toss), hx: -0.018 * s * k, br: 3 * s * k, gaze: 0.4 });
  }),

  // --- with something in their hands ---------------------------------------------------------------

  doughnut: (() => {
    const base = snack("doughnut", 0.13);
    return {
      ...base,
      carried: (t, me) => {
        const item = base.carried?.(t, me);
        if (!item) return null;
        return me.art === "yu" ? { ...item, what: t > 1.15 ? "matcha_bitten" : "matcha" } : item;
      }
    };
  })(),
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
