import type { MotionName } from "../rig/motions";
import type { Motion, Self } from "../rig/making";
import { clamp, curve, smooth, wave } from "../rig/pose";
import { OWN } from "../rig/signature";
import { SINGER } from "../rig/singer";
import { type Arm, beats, type Carried, CHIN, EASY, FIST, FLAT, FOLDED, HEART, HIP, hold, MIC, type Move, PEACE, RAISED, SIDE } from "./hands";
import { between, on, type Sketch } from "./pose";
import { stand } from "./ways";

/** When and with which face is the same for her drawn and her built self; how it looks is not. */
export const like = ({ draw: _, held: __, ...timing }: Motion, draw: Move["draw"], carried?: Move["carried"]): Move => ({ ...timing, draw, ...(carried && { carried }) });
/** Hands on their way to where they are needed, the rest of her on top. */
export const reaching = (t: number, me: Self, k: number, hands: Pick<Sketch, "L" | "R">, body: Sketch) => on(between(stand(t, me), { ...stand(t, me), ...hands }, k), body);
export const given = (from: number, to: number, thing: Carried | ((t: number) => Carried)) => (t: number) => (t > from && t < to ? (typeof thing === "function" ? thing(t) : thing) : null);

// --- hands -----------------------------------------------------------------------------------

/** Around something small, in front of her. */
const CUP: Arm = { x: 0.06, y: 1.34, z: 0.25, ex: 1, ey: -0.6, ez: -0.1, k: 1, fx: -0.5, fy: 0.5, fz: 0.5, px: -0.8, py: 0, pz: -0.5, i: 0.45, m: 0.45, o: 0.5, t: 0.4 };
/** Under something, palm up. */
const TRAY: Arm = { x: 0.075, y: 1.22, z: 0.27, ex: 1, ey: -0.4, ez: -0.3, k: 1, fx: -0.55, fy: 0.1, fz: 0.8, px: 0, py: 1, pz: -0.1, i: 0.12, m: 0.12, o: 0.18, t: 0.1 };
export const BEHIND: Arm = { x: 0.05, y: 1.12, z: -0.2, ex: 1, ey: 0.2, ez: -0.4, k: 0.8, fx: -0.6, fy: -0.7, fz: -0.1, px: 0, py: 0, pz: -1, ...EASY };
/** Before her mouth. */
const COVER: Arm = { x: 0.075, y: 1.54, z: 0.21, ex: 0.7, ey: -1, ez: 0, k: 1, fx: -0.75, fy: 0.65, fz: 0, px: -0.1, py: -0.1, pz: -1, ...FLAT, i: 0.15, m: 0.15, o: 0.2, head: 1 };
/** Out to the side, open. */
const OUT: Arm = { ...SIDE, x: 0.46, y: 1.3, z: 0.1, k: 1, fx: 0.85, fy: 0.15, fz: 0.2, px: 0, py: -1, pz: 0.2, ...FLAT, spread: 0.7 };
/** One finger up. */
export const POINT = { i: 0, m: 0.95, o: 1, t: 0.9 };

/** Two bites of something good. */
export function snack(name: "strawberry" | "tamagoyaki" | "sushi" | "doughnut" | "cupcake", wide: number): Move {
  const bite = (t: number) => beats(t, 0.75, 1.45, 1) + beats(t, 2.55, 3.25, 1);
  return like({ ...OWN, ...SINGER }[name], (t, me) => {
    const k = hold(t, 5.4, 0.45, 0.5);
    const b = bite(t);
    const chew = ((smooth((t - 1.3) * 4) * smooth((2.5 - t) * 4) + smooth((t - 3.2) * 4) * smooth((4.8 - t) * 4)) * wave(t, 3.1)) / 2;
    // One hand brings it, the other one is there in case something falls.
    const R: Arm = { x: 0.075, y: 1.4 + 0.125 * b, z: 0.27 - 0.02 * b, ex: 1, ey: -0.6, ez: -0.1, k: 1, fx: -0.55, fy: 0.6, fz: 0.35, px: -0.6, py: -0.2, pz: -0.7, i: 0.5, m: 0.55, o: 0.7, t: 0.55, head: 0.5 };
    return reaching(t, me, k, { R, L: { ...TRAY, x: 0.02, y: 1.31, z: 0.25 } }, { np: (4 + 7 * b + 3 * chew) * k, nr: (4 * wave(t, 0.5) + 3) * k, gaze: 1 - 0.7 * k, hy: -0.012 - 0.008 * chew * k });
  }, given(0.3, 4.95, (t) => ({ what: name, hand: "R", wide: wide * (1 - 0.3 * smooth((t - 1.05) / 0.1)) * (1 - 0.5 * smooth((t - 2.9) / 0.1)), off: [-0.035, 0.06, 0.02] })));
}

/** Give the elbow room to unfold. Let the forearm lead while changing palm direction. */
export function arc(base: Sketch, hands: Pick<Sketch, "L" | "R">, k: number, outside = false): Sketch {
  const path = between(base, { ...base, ...hands }, k);
  const bend = 4 * k * (1 - k);
  const lift = (arm: Arm): Arm => ({
    ...arm,
    x: arm.x! + (outside ? 0.32 : 0.036) * bend,
    z: arm.z! + (outside ? 0.075 : 0.14) * bend,
    k: arm.k! * (1 - 0.62 * bend)
  });
  return on(path, {
    ...(hands.L && { L: lift(path.L!) }),
    ...(hands.R && { R: lift(path.R!) })
  });
}

/** What a singer does between two songs, for a body that can turn around. */
export const REPERTOIRE: Partial<Record<MotionName, Move>> = {
  twintail: like(SINGER.twintail, (t, me) => {
    const k = hold(t, 3.6, 0.78, 0.85);
    const lift = hold(t - 0.67, 2, 0.46, 0.32);
    const bob = beats(t, 1.08, 2.36, 2);
    const release = beats(t, 2.45, 3.18, 1);
    const tail = (s: number): Arm => ({
      ...RAISED, ...EASY, x: 0.275 + 0.065 * lift, y: 1.31 + 0.115 * lift + 0.035 * bob + s * 0.016 * lift,
      z: 0.135, ex: 1, ez: -0.45, fx: -0.42, fy: 0.78, fz: 0.18, px: -0.7, pz: -0.6,
      k: 0.4, i: 0.24 + 0.28 * lift, m: 0.3 + 0.3 * lift
    });
    return on(arc(stand(t, me), { L: tail(-1), R: tail(1) }, k), {
      nr: 10 * lift - 6 * release, np: 4 * bob - 5 * release, br: -3 * lift, hy: -0.012 + 0.022 * bob - 0.028 * release
    });
  }),

  blowkiss: like(SINGER.blowkiss, (t, me) => {
    const k = hold(t, 3, 0.78, 0.72);
    const push = smooth((t - 1.13) / 0.64);
    const lips = { ...COVER, x: 0.085, y: 1.486, z: 0.254, k: 0.64, fx: -0.52, fy: 0.86, fz: -0.42 };
    const send = { ...TRAY, x: 0.178, y: 1.45, z: 0.47, fx: 0.12, fy: 0.32, fz: 1, k: 0.55 };
    const R = between({ R: lips }, { R: send }, push).R;
    return on(arc(stand(t, me), { L: { ...HEART, k: 0.4 }, R }, k), {
      bp: 7 * push * k, np: (4 - 10 * push) * k, nr: -7 * k, gaze: 1 - k
    });
  }, given(1.32, 2.48, (t) => ({
    what: "heart", hand: "R", wide: 0.112 * hold(t - 1.32, 1.16, 0.22, 0.25),
    off: [0.045, 0.05 + 0.27 * smooth((t - 1.32) / 1.16), 0.08], turn: 9 * wave(t, 1)
  }))),

  bigHeart: like(SINGER.bigHeart, (t, me) => {
    const k = hold(t, 3.8, 1.1, 1);
    const up = beats(t, 1, 2.85, 2);
    const heart: Arm = { ...RAISED, x: 0.148, y: 1.978, z: 0.145, ex: 1, ey: 0, ez: -0.14,
      fx: -1, fy: -0.18, fz: 0, px: -0.2, py: -0.9, pz: 0.4, k: 0.56, spread: 0.1, ...EASY };
    return on(arc(stand(t, me), { L: heart, R: heart }, k, true), {
      nr: 5 * wave(t, 0.44) * k, np: -4 * k, y: 0.022 * up, legs: { p: 18 * k + 6 * up }
    });
  }),

  cheekpoke: like(SINGER.cheekpoke, (t, me) => {
    const k = hold(t, 3.2, 0.8, 0.74);
    const tap = beats(t, 0.85, 2.35, 2);
    const finger = { ...CHIN, ...POINT, x: 0.157 - 0.012 * tap, y: 1.503 + 0.012 * tap,
      z: 0.252 - 0.014 * tap, head: 1, fx: -0.35, fy: 0.88, fz: -0.45, k: 0.52 };
    return on(arc(stand(t, me), { R: finger }, k), {
      nr: 14 * k, np: 2 * tap, br: -4 * k, hx: 0.026 * k, nw: -4 * k
    });
  }),

  tiptoe: {
    ...like(SINGER.tiptoe, (t, me) => {
      const k = hold(t, 3.8, 0.88, 0.86);
      const look = wave(t - 0.4, 0.42) * k;
      const back = { ...BEHIND, x: 0.095, z: -0.235, k: 0.36 };
      return reaching(t, me, k, { L: back, R: back }, {
        z: 0.08 * k, hp: 12 * k, bp: 8 * k, np: -19 * k, nr: 9 * look, nw: 10 * look,
        hx: 0.03 * look, legs: { p: 24 * k }, gaze: 1 - k
      });
    }),
    follow: (t) => [0.72 * wave(t - 0.23, 0.42) * hold(t, 3.8), 0.12]
  },

  deerhop: like(SINGER.deerhop, (t, me) => {
    const k = hold(t, 3.4, 0.86, 0.86);
    const up = beats(t, 0.8, 2.6, 3);
    const side = wave(t - 0.8, 1 / 1.2) * hold(t - 0.8, 1.8, 0.18, 0.18);
    const horn = { ...RAISED, x: 0.213, y: 1.856, z: 0.16, ex: 1, ey: -0.3,
      fx: 0.27 + 0.2 * up, spread: 1.6, k: 0.54 };
    return on(arc(stand(t, me), { L: horn, R: horn }, k, true), {
      y: 0.078 * up, hy: -0.012 - 0.032 * (1 - up) * k, hx: 0.047 * side, hr: 4 * side,
      br: -7 * side, nr: 9 * side, np: -5 * up, legs: { p: 22 * up },
      l: { y: 0.045 * up * (1 + side) }, r: { y: 0.045 * up * (1 - side) }
    });
  }),

  idolstep: like(SINGER.idolstep, (t, me) => {
    const k = hold(t, 6, 0.58, 0.68);
    const step = wave(t, 1) * hold(t, 3.3);
    const clap = beats(t, 0.5, 1.5, 2);
    const point = hold(t - 1.42, 1.94, 0.5, 0.5);
    const spin = hold(t - 2.9, 1.75, 0.55, 0.6);
    const finish = smooth((t - 4.13) / 0.62);
    const jump = beats(t, 4.4, 5.04, 1);
    const hand = (s: number): Arm => {
      const hit = (1 + s * wave(t - 0.78, 1)) / 2;
      const palms = { ...RAISED, x: 0.15 - 0.114 * clap, y: 1.35, z: 0.29, px: -1, pz: 0, fx: 0, fz: 0.5, k: 0.42 };
      const aim = { ...RAISED, ...POINT, x: 0.18, y: 1.395 + 0.105 * hit, z: 0.26 + 0.225 * hit,
        fx: 0, fy: 1 - hit, fz: hit, px: -1, pz: 0, k: 0.45 };
      const v = { ...RAISED, ...PEACE, x: 0.233, y: 1.58, z: 0.255, k: 0.56 };
      const beat = between({ R: palms }, { R: aim }, point);
      const open = between(beat, { R: { ...OUT, x: 0.51, k: 0.37 } }, spin);
      return between(open, { R: v }, finish).R!;
    };
    return on(arc(stand(t, me), { L: hand(-1), R: hand(1) }, k), {
      yaw: 360 * smooth((t - 3.2) / 1.2), hx: 0.054 * step, bw: -10 * step, br: 4 * step,
      nr: 6 * step + 9 * finish * k, y: 0.076 * jump, hy: -0.012 - 0.05 * beats(t, 4.06, 4.52, 1),
      legs: { p: 21 * spin + 22 * jump }, l: { y: 0.074 * Math.max(0, step) ** 2 },
      r: { y: 0.074 * Math.min(0, step) ** 2 + 0.085 * jump, z: -0.13 * jump }
    });
  }),

  ribbonshow: like(SINGER.ribbonshow, (t, me) => {
    const k = hold(t, 3.6, 0.7, 0.7);
    const sway = wave(t - 0.48, 0.46) * k;
    const hem = (s: number) => ({ ...SIDE, x: 0.386, y: 1.057 + s * 0.042 * sway, z: 0.113,
      fx: -0.22, fy: -0.94, fz: 0.18, k: 0.41, i: 0.62, m: 0.46, t: 0.67 });
    return reaching(t, me, k, { L: hem(-1), R: hem(1) }, {
      yaw: 28 * sway, nw: -24 * sway, br: 4 * sway, nr: -9 * sway, bp: -4 * k, hx: 0.038 * sway,
      l: { p: 17 * k, z: -0.065 * k }
    });
  }),

  cheerup: like(SINGER.cheerup, (t, me) => {
    const k = hold(t, 2.8, 0.53, 0.53);
    const beat = wave(t - 0.4, 1) * hold(t - 0.4, 2);
    const up = beats(t, 0.4, 2.4, 4);
    const fist = (s: number) => ({ ...RAISED, ...FIST, x: 0.148, y: 1.405 + 0.102 * s,
      z: 0.287 + 0.028 * s, px: -0.84, pz: -0.5, k: 0.42 });
    return on(arc(stand(t, me), { L: fist(-beat), R: fist(beat) }, k), {
      nr: -7 * beat, br: 4 * beat, y: 0.038 * up, hy: -0.012 - 0.026 * k * (1 - up), legs: { p: 18 * up }
    });
  }),

  sitPlay: like(SINGER.sitPlay, (t, me) => {
    const k = hold(t, 6, 0.72, 0.78);
    const settled = hold(t - 0.55, 4.85, 0.48, 0.5);
    const sway = wave(t - 0.6, 0.42) * settled;
    const cuddle = beats(t, 1.35, 4.65, 2) * settled;
    const cradle = (yOff: number): Arm => ({
      x: 0.068 - 0.012 * cuddle,
      y: 1.24 + yOff + 0.014 * sway,
      z: 0.285 - 0.01 * cuddle,
      ex: 0.85,
      ey: -0.35,
      ez: -0.45,
      k: 0.52,
      fx: -0.78,
      fy: 0.18,
      fz: 0.55,
      px: -0.2,
      py: -0.35,
      pz: -0.9,
      i: 0.3,
      m: 0.32,
      o: 0.36,
      t: 0.25,
      hips: 1
    });
    return on(arc(stand(t, me), { L: cradle(0.018), R: cradle(-0.024) }, k), {
      kneel: k,
      hy: -0.012 - 0.723 * k,
      hx: 0.016 * sway,
      bp: 3 * k + 2 * cuddle,
      br: 4 * sway,
      np: 6 * k + 5 * cuddle,
      nr: (9 + 4 * sway) * settled,
      nw: 5 * sway,
      breath: 0.5 + 0.4 * wave(t, 0.32),
      gaze: 1 - 0.75 * settled,
      legs: { x: -0.015 * k, y: 0.035 * k, z: -0.34 * k, p: 154 * k, k: -0.05 * k }
    });
  }, given(0.6, 5.25, { what: "fawn", hand: "both", wide: 0.25, off: [0, 0.08, 0.01] })),

  // --- on stage ------------------------------------------------------------------------------

  countin: like(SINGER.countin, (t, me) => {
    const k = hold(t, 2.8, 0.25, 0.45);
    const beat = beats(t, 0.3, 1.5, 2);
    const go = curve(t, [[1.45, 0], [1.65, 1], [2.2, 0.9], [2.7, 0]]);
    const two = smooth((t - 0.85) / 0.12);
    return reaching(t, me, k, { L: HIP, R: { ...RAISED, x: 0.24 + 0.06 * go, y: 1.52 + 0.05 * beat + 0.3 * go, z: 0.22 - 0.08 * go, fx: 0.02, ...POINT, m: 0.95 * (1 - two), t: 1, spread: 1.4 * two } }, {
      y: 0.06 * go,
      hy: -0.012 - 0.022 * beat * k,
      np: (7 * beat - 9 * go) * k,
      nr: 5 * go,
      br: 3 * go,
      legs: { x: -0.012, p: 24 * go },
      r: { z: -0.1 * go, y: 0.08 * go }
    });
  }),

  groove: like(SINGER.groove, (t, me) => {
    const k = hold(t, 4.8, 0.35, 0.45);
    const side = Math.sin((t / 1.2) * Math.PI * 2);
    const bounce = Math.abs(Math.sin((t / 0.6) * Math.PI));
    // Fingers snap where the arm is highest.
    const arm = (s: number): Arm => ({ x: 0.3 + 0.1 * clamp(s), y: 1.24 + 0.24 * clamp(s), z: 0.17, ex: 0.7, ey: -1, ez: -0.4, k: 1, fx: 0.3, fy: 0.75, fz: 0.3, px: -0.5, py: 0, pz: 0.8, i: 0.2 + 0.2 * bounce, m: 0.35 + 0.5 * bounce, o: 0.85, t: 0.55 });
    return on(between(stand(0, me), { ...stand(0, me), L: arm(-side), R: arm(side) }, k), {
      hx: 0.04 * side * k,
      hy: -0.012 - 0.03 * (1 - bounce) * k,
      hr: -5 * side * k,
      hw: 6 * side * k,
      br: 7 * side * k,
      nr: 6 * side * k,
      np: 4 * (1 - bounce) * k,
      gaze: 0.6,
      breath: 0.5,
      legs: { x: 0.01 * k, t: 9 },
      l: { p: 16 * clamp(side) * k },
      r: { p: 16 * clamp(-side) * k }
    });
  }),

  mic: like(OWN.mic, (t, me) => {
    const k = hold(t, 5.2, 0.4, 0.5);
    const sway = wave(t, 1 / 2.6);
    const out = curve(t, [[0.6, 0], [1.6, 1], [2.4, 0.2], [3.4, 1.1], [4.6, 0]]);
    const L: Arm = { ...SIDE, x: 0.36 + 0.06 * out, y: 1.1 + 0.36 * out, z: 0.08 + 0.2 * out, k: 1, fx: 0.55 - 0.1 * out, fy: -0.7 + 1.0 * out, fz: 0.2 + 0.45 * out, px: -0.5 + 0.4 * out, py: -0.5 + 1.3 * out, pz: 0.3 * out, ...FLAT, i: 0.05, m: 0.14, o: 0.22 };
    return on(between(stand(0, me), { ...stand(0, me), L, R: MIC }, k), {
      hx: 0.028 * sway * k,
      hr: -3 * sway * k,
      br: 5 * sway * k,
      bw: -7 * out * k,
      nr: (4 * wave(t, 1 / 2.6, -0.1) + 2) * k,
      np: -5 * out * k,
      breath: 0.4 + 0.8 * out,
      gaze: 0.5,
      l: { p: 9 * clamp(sway) },
      r: { p: 9 * clamp(-sway) }
    });
  }, given(0.3, 4.85, { what: "mic", hand: "R", wide: 0.075, turn: 24, off: [-0.01, 0.05, 0.03] })),

  /** The neck of the guitar is on the left of the picture. */
  guitar: like(OWN.guitar, (t, me) => {
    const beat = Math.abs(Math.sin((t * Math.PI) / 0.65));
    const slow = wave(t, 1 / 2.6);
    const chord = curve(t, [[0, 0], [0.6, 0], [0.72, 1], [1.25, 1], [1.36, -1], [1.9, -1], [2.02, 0.4], [2.6, 0]]);
    return on(stand(0, me), {
      hx: 0.016 * slow,
      br: 3 * slow,
      hy: -0.012 - 0.012 * beat,
      np: 9 + 5 * beat,
      nr: -5 + 4 * slow,
      nw: -9,
      gaze: 0.2,
      breath: 0.5,
      L: { x: 0.25 + 0.035 * chord, y: 1.215 + 0.008 * chord, z: 0.27, ex: 1, ey: -1, ez: -0.3, k: 1, fx: -0.25, fy: 0.75, fz: 0.45, px: -0.2, py: 0.5, pz: -0.8, i: 0.55, m: 0.6, o: 0.65, t: 0.35 },
      R: { x: 0.135, y: 1.2 - 0.045 * wave(t, 1 / 0.65), z: 0.32, ex: 1, ey: -0.2, ez: -0.4, k: 1, fx: -0.85, fy: -0.45, fz: 0.15, px: -0.1, py: -0.1, pz: -1, i: 0.4, m: 0.5, o: 0.6, t: 0.5 },
      legs: { x: 0, t: 7 },
      r: { p: 16 * beat, z: 0.04 }
    });
  }, () => ({ what: "guitar", hand: "both", worn: "chest", wide: 0.76, turn: 11, off: [0.0, 1.18, 0.245] })),

  scales: like(SINGER.scales, (t, me) => {
    const k = hold(t, 5, 0.4, 0.45);
    const step = [0.55, 1.15, 1.75, 2.35, 2.95].reduce((sum, from) => sum + smooth((t - from) / 0.16), 0) / 5;
    const high = step * (1 - smooth((t - 3.7) / 0.5));
    return reaching(t, me, k, { R: { ...HEART, y: 1.22, x: 0.02, fx: -0.95, fy: 0.05 }, L: { x: 0.26 + 0.03 * high, y: 1.14 + 0.52 * high, z: 0.24, ex: 0.9, ey: -0.9, ez: -0.2, k: 1, fx: -0.25, fy: 0.1, fz: 0.9, px: 0, py: -1, pz: 0, ...FLAT } }, { np: (6 - 14 * high) * k, nr: 4 * high * k, breath: 0.4 + 1.1 * high, bp: -3 * high, gaze: 0.3, legs: { x: -0.018, t: 7, p: 16 * high * k } });
  }),

  /** Headphones on, eyes closed, the rest can wait. */
  listen: like(SINGER.listen, (t, me) => {
    const k = hold(t, 5.4, 0.45, 0.45);
    const s = wave(t, 0.75);
    const down = smooth((t - 1.7) / 0.5) * smooth((4.4 - t) / 0.4);
    const cup: Arm = { x: 0.215, y: 1.6, z: 0.09, ex: 0.9, ey: -1, ez: 0, k: 0.42, fx: -0.3, fy: 0.9, fz: -0.15, px: -0.95, py: -0.2, pz: -0.2, i: 0.25, m: 0.25, o: 0.3, t: 0.15, head: 1 };
    return on(between(stand(0, me), { ...stand(0, me), L: cup, R: between({ R: cup }, { R: { ...SIDE, y: 1.09 } }, down).R }, k), {
      hx: 0.026 * s * k,
      hr: -3 * s * k,
      br: 5 * s * k,
      hy: -0.012 - 0.014 * Math.abs(s) * k,
      nr: 5 * wave(t, 0.75, -0.08) * k,
      np: (3 + 5 * Math.abs(s)) * k,
      gaze: 1 - k,
      breath: 0.5,
      l: { p: 14 * clamp(s) * k },
      r: { p: 14 * clamp(-s) * k }
    });
  }, given(0.25, 5.1, { what: "headphones", hand: "both", worn: "head", wide: 0.41, off: [0, 1.76, 0.0] })),

  /** For once she stands on the other side of the stage. */
  penlight: like(SINGER.penlight, (t, me) => {
    const k = hold(t, 5, 0.4, 0.5);
    const s = Math.sin((t / 1.25) * Math.PI * 2);
    return on(between(stand(0, me), { ...stand(0, me), L: { ...HEART, y: 1.3 }, R: { ...RAISED, x: 0.32 + 0.09 * s, y: 1.58, z: 0.2, fx: 0.4 * s, px: -0.7, pz: 0.6, ...FIST, spread: 0 } }, k), {
      y: 0.012 * Math.abs(s) * k,
      hx: 0.026 * s * k,
      br: 5 * s * k,
      nr: 6 * s * k,
      np: -3 * k,
      breath: 0.5,
      legs: { x: -0.018, t: 7, p: 14 * Math.abs(s) * k }
    });
  }, given(0.3, 4.65, (t) => ({ what: "penlight", hand: "R", wide: 0.135, turn: 24 * Math.sin((t / 1.25) * Math.PI * 2), off: [0.035 + 0.03 * Math.sin((t / 1.25) * Math.PI * 2), 0.085, 0.03] }))),

  /** A line, a pause, a better line. */
  compose: like(SINGER.compose, (t, me) => {
    const k = hold(t, 6.6, 0.4, 0.45);
    const muse = smooth((t - 2.2) / 0.35) * smooth((4.1 - t) / 0.25);
    const got = beats(t, 4.05, 4.65, 1);
    const pen = wave(t, 2.4) * (1 - muse);
    const write: Arm = { x: 0.09 + 0.01 * pen, y: 1.33, z: 0.3, ex: 1, ey: -0.4, ez: -0.2, k: 1, fx: -0.7, fy: -0.15, fz: 0.4, px: -0.4, py: -0.7, pz: -0.4, i: 0.55, m: 0.7, o: 0.85, t: 0.6 };
    const up: Arm = got > 0.02 ? { ...RAISED, x: 0.2, y: 1.6, z: 0.22, ...POINT } : CHIN;
    return reaching(t, me, k, {
      L: { x: 0.08, y: 1.27, z: 0.27, ex: 1, ey: -0.5, ez: -0.2, k: 1, fx: -0.2, fy: 0.7, fz: 0.5, px: -0.2, py: 0.6, pz: -0.8, i: 0.3, m: 0.3, o: 0.35, t: 0.5 },
      R: between({ R: write }, { R: up }, Math.max(muse, got)).R
    }, { y: 0.025 * got, np: (13 - 19 * muse - 8 * got) * k, nr: (3 + 6 * muse) * k, nw: 9 * muse * k, bp: 3 * (1 - muse) * k, gaze: 0 });
  }, given(0.3, 6.25, { what: "memo", hand: "L", wide: 0.15, turn: -4, off: [0.04, 0.03, 0.03] })),

  /** Good evening, dear listener. */
  radio: like(SINGER.radio, (t, me) => {
    const k = hold(t, 5.2, 0.45, 0.5);
    const s = wave(t, 0.5);
    const hand: Arm = { x: 0.125, y: 1.24, z: 0.26, ex: 1, ey: -0.5, ez: -0.3, k: 1, fx: -0.2, fy: 0.45, fz: 0.8, px: -1, py: 0.1, pz: 0, i: 0.2, m: 0.2, o: 0.26, t: 0.3 };
    return on(between(stand(0, me), { ...stand(0, me), L: hand, R: hand }, k), { hx: 0.02 * s * k, br: 4 * s * k, nr: (6 + 3 * wave(t, 0.5, -0.1)) * k, np: 6 * k, gaze: 0.4, breath: 0.5 });
  }, given(0.3, 4.85, (t) => ({ what: "radio", hand: "both", wide: 0.225, turn: 3 * wave(t, 0.5), off: [0, 0.015, 0.01] }))),

  // --- for whoever is watching -----------------------------------------------------------------

  /** Thumb and finger, crossed: a very small heart. */
  fingerheart: like(SINGER.fingerheart, (t, me) => {
    const k = hold(t, 3, 0.35, 0.45);
    const pop = curve(t, [[0.4, 0], [0.62, 1], [0.8, 0.6], [1.3, 0.8], [2.2, 0.6]]);
    return reaching(t, me, k, { L: HIP, R: { ...RAISED, x: 0.19, y: 1.5 + 0.025 * pop, z: 0.24, fx: -0.12, fy: 1, fz: 0.12, px: 0.15, i: 0.42, m: 1, o: 1, t: 0.75, spread: 0 } }, { hx: 0.024 * k, hr: -3 * k, br: 5 * k, nr: 9 * k, np: 1 * k, bp: 2 * k, l: { p: 14 * k, z: -0.04 * k } });
  }, given(0.45, 2.65, (t) => ({ what: "heart", hand: "R", wide: 0.075 * (1 + 0.08 * wave(t, 1.6)), turn: 8 * wave(t, 0.8), off: [-0.01, 0.085 + 0.035 * smooth((t - 0.5) / 1.8), 0.03] }))),

  /** Her hand is up. Yours? */
  highfive: like(SINGER.highfive, (t, me) => {
    const k = hold(t, 4.6, 0.3, 0.5);
    const eager = Math.abs(wave(t, 1.1));
    return reaching(t, me, k, { L: HIP, R: { ...RAISED, x: 0.27, y: 1.7 + 0.02 * eager, z: 0.24, fx: 0.08 * wave(t, 1.1), spread: 1 } }, { y: 0.012 * eager * k, hx: 0.02 * k, br: 4 * k, nr: 8 * k, bw: -8 * k, bp: 3 * k, legs: { x: -0.018, t: 7, p: 16 * eager * k } });
  }),
  /** There it was. */
  slap: like(SINGER.slap, (t, me) => {
    const hit = curve(t, [[0, 0.4], [0.1, 1], [0.4, 0.5], [1.5, 0]]);
    const low = curve(t, [[0, 0], [0.1, 0.8], [0.2, 0], [0.7, 0], [0.82, 0.8], [1.15, 0]]);
    const k = hold(t, 1.7, 0.08, 0.5);
    return reaching(t, me, k, { L: { ...OUT, y: 1.34 }, R: { ...RAISED, x: 0.27, y: 1.7 + 0.1 * hit, z: 0.24 + 0.08 * hit, spread: 1 } }, { y: curve(t, [[0.12, 0], [0.42, 0.13], [0.72, 0]]), hy: -0.012 - 0.07 * low, np: -7 * hit, nr: 6 * hit, bw: -8 * hit, legs: { x: -0.01, p: 24 * hit }, r: { z: -0.14 * hit, y: 0.09 * hit } });
  }),

  /** A deer has antlers, and hands will do. */
  antlers: like(OWN.antlers, (t, me) => {
    const k = hold(t, 2.8, 0.35, 0.45);
    const s = wave(t, 0.9);
    const hop = Math.max(0, wave(t, 0.9, 0.1)) ** 2;
    const horn = (w: number): Arm => ({ x: 0.15, y: 1.86, z: 0.05, ex: 1, ey: -0.5, ez: 0, k: 1, fx: 0.28 + 0.2 * w, fy: 1, fz: 0, px: 0, py: 0, pz: 1, i: 0, m: 0.05, o: 0.1, t: 0, spread: 1.7, head: 1 });
    return on(between(stand(0, me), { ...stand(0, me), L: horn(-s), R: horn(s) }, k), { y: 0.03 * hop * k, hy: -0.012 - 0.02 * (1 - hop) * k, hx: 0.02 * s * k, br: 4 * s * k, nr: 7 * s * k, gaze: 0.6, breath: 0.5, legs: { x: -0.018, t: 7, p: 18 * hop * k } });
  }),

  selfie: like(OWN.selfie, (t, me) => {
    const k = hold(t, 3.2, 0.4, 0.4);
    return reaching(t, me, k, {
      R: { x: 0.44, y: 1.66, z: 0.3, ex: 0.4, ey: -1, ez: -0.3, k: 1, fx: 0.3, fy: 0.75, fz: 0.35, px: -0.6, py: 0, pz: -0.7, i: 0.4, m: 0.45, o: 0.55, t: 0.35 },
      L: { ...RAISED, x: 0.18, y: 1.55, z: 0.2, fx: -0.12, ...PEACE, head: 1 }
    }, { hx: -0.02 * k, hr: 3 * k, br: -5 * k, nr: 11 * k, nw: 14 * k, np: -5 * k, gaze: 0, r: { p: 18 * k, z: -0.06 * k } });
  }, given(0.3, 2.9, { what: "phone", hand: "R", wide: 0.1, turn: 14, off: [-0.02, 0.05, 0.02] })),

  /** On her toes for something that is much too far away. */
  reach: like(SINGER.reach, (t, me) => {
    const up = smooth(t / 0.7) * smooth((2.7 - t) / 0.45);
    const keep = smooth((t - 2.5) / 0.45) * smooth((4.4 - t) / 0.45);
    const grasp = beats(t, 0.9, 2.5, 2);
    const high: Arm = { x: 0.2, y: 2.02, z: 0.14, ex: 0.9, ey: -0.3, ez: -0.4, k: 1, fx: 0.18, fy: 1, fz: 0.1, px: 0, py: 0, pz: 1, i: 0.05 + 0.5 * grasp, m: 0.1 + 0.5 * grasp, o: 0.16 + 0.5 * grasp, t: 0.1 + 0.3 * grasp, spread: 0.8 };
    const near = { L: { ...HEART, x: 0.02, y: 1.33 }, R: { ...HEART, x: 0.035 } };
    return on(keep > up ? between(stand(t, me), { ...stand(t, me), ...near }, keep) : between(stand(t, me), { ...stand(t, me), R: high, L: { ...HEART, y: 1.3 } }, up), { br: 5 * up, bp: -3 * up, np: -15 * up + 9 * keep, nw: 9 * up, nr: -4 * up + 5 * keep, gaze: 1 - up, legs: { x: -0.018, t: 6, p: 27 * up } });
  }),
  /** One she could reach. */
  star: like(SINGER.star, (t, me) => {
    const k = hold(t, 4.2, 0.45, 0.5);
    const give = curve(t, [[1.3, 0], [1.9, 1], [3.4, 0.9]]);
    const palm: Arm = { ...TRAY, x: 0.05, y: 1.27 + 0.05 * give, z: 0.24 + 0.08 * give };
    return reaching(t, me, k, { L: palm, R: palm }, { np: (13 - 12 * give) * k, nr: 5 * wave(t, 0.4) * k, bp: 3 * give * k, gaze: 0.6 });
  }, given(0.3, 3.85, (t) => ({ what: "star", hand: "both", wide: 0.16, turn: 7 * wave(t, 0.5), off: [0, 0.095 + 0.008 * wave(t, 0.8), 0.0] }))),

  hush: like(OWN.hush, (t, me) => {
    const k = hold(t, 2.7, 0.35, 0.4);
    return reaching(t, me, k, { R: { x: 0.045, y: 1.475, z: 0.235, ex: 0.8, ey: -1, ez: 0, k: 1, fx: -0.2, fy: 1, fz: -0.05, px: -0.9, py: 0, pz: -0.4, ...POINT, t: 0.8, head: 1 }, L: { ...BEHIND } }, { bp: 7 * k, np: -1 * k, nr: 8 * k, br: 3 * k, hx: 0.015 * k, gaze: 1 - 0.3 * k });
  }),

  curtsy: like(OWN.curtsy, (t, me) => {
    const k = curve(t, [[0, 0], [0.55, 1], [1.4, 1], [2.3, 0]]);
    return reaching(t, me, k, { L: { ...SIDE, x: 0.43, y: 1.09, z: 0.1, k: 1, fx: 0.25, fy: -0.9, fz: 0.15, px: -0.5, py: 0, pz: -0.8, i: 0.5, m: 0.6, o: 0.4, t: 0.5 }, R: { ...SIDE, x: 0.43, y: 1.09, z: 0.1, k: 1, fx: 0.25, fy: -0.9, fz: 0.15, px: -0.5, py: 0, pz: -0.8, i: 0.5, m: 0.6, o: 0.4, t: 0.5 } }, { hy: -0.012 - 0.09 * k, bp: 8 * k, np: 13 * k, nr: 4 * k, gaze: 1 - k, l: { x: -0.05 * k, z: -0.13 * k, p: 34 * k }, r: { t: 14 * k } });
  }),

  // --- how she looks ---------------------------------------------------------------------------

  /** The ribbon at her collar has to sit straight. */
  ribbon: like(SINGER.ribbon, (t, me) => {
    const k = hold(t, 3.2, 0.4, 0.45);
    const pull = beats(t, 0.6, 2, 2);
    const proud = smooth((t - 2.1) / 0.3);
    const pinch: Arm = { x: 0.075 + 0.035 * pull, y: 1.35 + 0.006 * pull, z: 0.24, ex: 1, ey: -0.6, ez: -0.2, k: 1, fx: -0.7, fy: 0.45, fz: 0.25, px: -0.2, py: -0.2, pz: -1, i: 0.5, m: 0.6, o: 0.75, t: 0.6 };
    return reaching(t, me, k, { L: pinch, R: pinch }, { np: (18 - 20 * proud) * k, nr: 3 * wave(t, 0.7) * k, bp: -4 * proud * k, breath: 0.5 + 0.6 * proud, gaze: proud });
  }),

  /** A look back over her shoulder: does the ribbon behind sit as well? */
  glance: {
    ...like(SINGER.glance, (t, me) => {
      const k = hold(t, 3, 0.55, 0.6);
      const sway = beats(t, 0.8, 2.2, 2);
      return on(stand(t, me), {
        yaw: 136 * k,
        hw: -8 * k,
        bw: -30 * k,
        nw: -68 * k,
        nr: 7 * k,
        np: 3 * k,
        br: (3 - 2 * sway) * k,
        hr: 2 * sway * k,
        gaze: 1 - 0.8 * k,
        arms: { x: 0.36 + 0.05 * k, y: 1.07 + 0.05 * k, z: 0.02, fx: 0.75, fy: -0.5, ...FLAT },
        r: { p: 26 * k, z: -0.08 * k }
      });
    }),
    follow: undefined
  },

  curl: like(OWN.curl, (t, me) => {
    const k = hold(t, 3.4, 0.48, 0.5);
    const twirl: Arm = {
      x: 0.245 + 0.014 * wave(t, 1.3),
      y: 1.46 + 0.014 * wave(t, 1.3, 0.25),
      z: 0.17,
      ex: 0.75,
      ey: -1,
      ez: -0.2,
      k: 0.52,
      fx: -0.22,
      fy: 0.92,
      fz: 0.25,
      px: -0.45,
      py: 0.1,
      pz: 0.85,
      i: 0.45,
      m: 0.8,
      o: 0.95,
      t: 0.6
    };
    return on(arc(stand(t, me), { R: twirl, L: { ...HEART, y: 1.24, x: 0.04, fx: -0.85, fy: 0.15, fz: 0.45, k: 0.55 } }, k), {
      nr: 8 * k, nw: -9 * k, np: 3 * k, hx: -0.016 * k, gaze: 1 - 0.6 * k
    });
  }),

  // --- and everything else ---------------------------------------------------------------------

  bounce: like(SINGER.bounce, (t, me) => {
    const k = hold(t, 2.6, 0.3, 0.4);
    const up = Math.abs(Math.sin((t / 0.52) * Math.PI));
    return reaching(t, me, k, { L: BEHIND, R: BEHIND }, { y: 0.02 * up * k, hy: -0.012 - 0.02 * (1 - up) * k, nr: 5 * wave(t, 0.96) * k, np: -3 * up * k, legs: { x: -0.018, t: 7, p: 28 * up * k } });
  }),

  /** It announces itself for a whole second. */
  sneeze: like(SINGER.sneeze, (t, me) => {
    const k = hold(t, 3.6, 0.35, 0.5);
    const rise = curve(t, [[0.25, 0], [0.7, 0.55], [0.85, 0.4], [1.4, 1], [1.5, 0]]);
    const burst = curve(t, [[1.44, 0], [1.56, 1], [1.9, 0.75], [2.4, 0]]);
    return reaching(t, me, k, { L: { ...FOLDED, x: 0.02, y: 1.22 }, R: { ...COVER, z: 0.225 + 0.03 * rise, y: 1.53 } }, { np: -13 * rise + 17 * burst, bp: -5 * rise + 15 * burst, hy: -0.012 - 0.035 * burst, breath: 1.6 * rise, nr: 4 * rise, gaze: 1 - k, legs: { x: -0.018, t: 7 - 10 * burst, p: 10 * rise } });
  }),

  /** Whatever is buzzing there, it should do so somewhere else. */
  bug: like(SINGER.bug, (t, me) => {
    const k = hold(t, 4.6, 0.25, 0.5);
    const where = Math.cos(t * 4.2) * smooth((3.4 - t) / 0.4);
    const flap = Math.sin(t * 17) * smooth((t - 0.8) / 0.2) * smooth((3 - t) / 0.3);
    const shoo = (s: number): Arm => ({ x: 0.17 + 0.05 * s, y: 1.47 + 0.04 * s, z: 0.29, ex: 1, ey: -0.8, ez: -0.2, k: 1, fx: 0.15 + 0.3 * s, fy: 0.95, fz: 0.15, px: 0, py: 0, pz: 1, ...FLAT, spread: 0.9 });
    return reaching(t, me, k, { L: shoo(-flap), R: shoo(flap) }, { hx: -0.03 * where * k, bw: 12 * where * k, nw: 20 * where * k, br: -5 * where * k, bp: -5 * k, np: -3 * k, hy: -0.012 - 0.03 * k, gaze: 0, legs: { x: -0.03 * k, t: 7 - 9 * k, p: 8 * k } });
  }),

  strawberry: snack("strawberry", 0.085),
  tamagoyaki: snack("tamagoyaki", 0.13),
  sushi: snack("sushi", 0.13),

  /** The deer she always has with her. */
  fawn: like(SINGER.fawn, (t, me) => {
    const k = hold(t, 4.8, 0.45, 0.45);
    const s = wave(t, 0.42);
    const press = curve(t, [[0.9, 0], [1.2, 1], [1.9, 0.4], [2.3, 1], [3.2, 0.3]]);
    const hug: Arm = { x: 0.035 - 0.012 * press, y: 1.27, z: 0.25, ex: 1, ey: -0.5, ez: -0.2, k: 1, fx: -0.9, fy: 0.15, fz: 0.2, px: -0.1, py: 0, pz: -1, i: 0.3, m: 0.3, o: 0.3, t: 0.2 };
    return on(between(stand(0, me), { ...stand(0, me), L: hug, R: { ...hug, y: 1.2 } }, k), { hx: 0.02 * s * k, br: 4 * s * k, nr: (7 + 3 * s) * k, np: (8 + 5 * press) * k, breath: 0.5, gaze: 1 - 0.8 * k });
  }, given(0.3, 4.4, { what: "fawn", hand: "both", wide: 0.27, off: [0, 0.085, 0.0] })),

  /** Too many circles. */
  dizzy: like(SINGER.dizzy, (t, me) => {
    const k = hold(t, 3.8, 0.3, 0.6) * smooth((3.4 - t) / 0.8);
    const [c, s] = [Math.cos(t * 4.4), Math.sin(t * 4.4)];
    return reaching(t, me, k, { L: { ...OUT, y: 1.28 + 0.07 * s, z: 0.08 + 0.06 * c }, R: { ...OUT, y: 1.28 - 0.07 * s, z: 0.08 - 0.06 * c } }, { hx: 0.045 * s * k, hz: 0.03 * c * k, hy: -0.012 - 0.03 * k, hr: -4 * s * k, br: 4 * s * k, bp: 5 * c * k, nr: 12 * s * k, np: 8 * c * k, nw: 8 * c * k, gaze: 0, legs: { x: 0.02 * k, t: 2 } });
  }),

  /** Small as a room, and the rain does the talking. */
  umbrella: like(SINGER.umbrella, (t, me) => {
    const k = hold(t, 5.2, 0.5, 0.5);
    const s = wave(t, 0.38);
    const feel = smooth((t - 1) / 0.5) * smooth((3.7 - t) / 0.5);
    const drop = beats(t, 1.7, 3.1, 2);
    const palm: Arm = { x: 0.4, y: 1.36 - 0.015 * drop, z: 0.26, ex: 0.6, ey: -1, ez: -0.4, k: 1, fx: 0.55, fy: 0.15, fz: 0.75, px: 0, py: 1, pz: 0.1, ...FLAT, spread: 0.6 };
    return on(between(stand(0, me), { ...stand(0, me), L: between({ L: SIDE }, { L: palm }, feel).L, R: { x: 0.235, y: 1.52, z: 0.22, ex: 0.9, ey: -1, ez: -0.2, k: 1, fx: -0.6, fy: 0.45, fz: 0.5, px: -0.75, py: 0, pz: -0.5, ...FIST } }, k), { hx: 0.018 * s * k, br: 3 * s * k, nr: (-3 + 3 * s) * k - 3 * feel, nw: -14 * feel, np: -6 * feel, gaze: 0.5 - 0.5 * feel, breath: 0.5 });
  }, given(0.25, 4.95, (t) => ({ what: "umbrella", hand: "R", wide: 0.82, turn: -13 + 1.6 * wave(t, 0.38), off: [-0.07, 0.375, 0.02] }))),

  /** North is where the needle points. Probably. */
  compass: like(SINGER.compass, (t, me) => {
    const k = hold(t, 5, 0.4, 0.5);
    const side = curve(t, [[1.1, 0], [1.35, -1], [1.8, -1], [2, 0], [2.5, 0], [2.75, 1], [3.2, 1], [3.5, 0]]);
    const lost = smooth((t - 3.5) / 0.3);
    return reaching(t, me, k, { L: { ...TRAY, x: 0.045, y: 1.29, z: 0.26 }, R: { ...TRAY, x: 0.055, y: 1.3, z: 0.26 } }, { hw: 14 * side * k, bw: 16 * side * k, nw: 20 * side * k, np: 14 * (1 - Math.abs(side)) * (1 - lost) * k, nr: (4 * side + 9 * lost) * k, gaze: lost });
  }, given(0.3, 4.65, (t) => ({ what: "compass", hand: "both", wide: 0.13, turn: 9 * Math.sin(t * 7) * smooth(3.2 - t), off: [0, 0.08, 0.01] }))),

  /** Once a year, and there is only one candle. */
  wish: like(SINGER.wish, (t, me) => {
    const k = hold(t, 5.2, 0.45, 0.5);
    const blow = beats(t, 2.25, 3.05, 1);
    const glad = smooth((t - 3) / 0.25);
    const plate: Arm = { ...TRAY, x: 0.085, y: 1.17, z: 0.28 };
    return reaching(t, me, k, { L: plate, R: plate }, { y: 0.02 * glad * Math.abs(wave(t, 1.3)) * k, bp: (3 + 6 * blow) * k, np: (8 + 9 * blow - 9 * glad) * k, nr: 5 * glad * wave(t, 0.65) * k, gaze: 1 - k, legs: { x: -0.018, t: 7, p: 18 * glad * Math.abs(wave(t, 1.3)) * k } });
  }, given(0.3, 4.85, { what: "cake", hand: "both", wide: 0.23, off: [0, 0.125, 0.0] })),

  /** Winter is not her season. */
  chilly: like(SINGER.chilly, (t, me) => {
    const k = hold(t, 4.4, 0.35, 0.5);
    const cold = smooth((2.8 - t) / 0.5);
    const rub = Math.sin(t * 19) * smooth((1.6 - t) / 0.2);
    const warm = (s: number): Arm => ({ x: 0.03, y: 1.44 + 0.014 * s, z: 0.24, ex: 0.9, ey: -1, ez: 0, k: 1, fx: -0.12, fy: 0.95, fz: 0.15, px: -1, py: 0, pz: 0, ...FLAT, i: 0.1, m: 0.1, o: 0.14, head: 0.6 });
    return reaching(t, me, k, { L: warm(rub), R: warm(-rub) }, { x: 0.0024 * Math.sin(t * 46) * cold * k, hy: -0.012 - 0.03 * cold * k, bp: 7 * k, np: 6 * k, nr: 4 * (1 - cold) * k, gaze: 1 - 0.6 * k, legs: { x: -0.03 * k, t: 7 - 12 * cold * k } });
  }),

  /** Leaning into the curves helps. It really does. */
  game: {
    ...like(OWN.game, (t, me) => {
      const k = hold(t, 4.6, 0.35, 0.4);
      const tilt = curve(t, [[0.4, 0], [1, 1], [1.7, -1], [2.5, 0.9], [3.1, -0.9], [3.8, 0]]);
      const jitter = wave(t, 6.5);
      const pad = (s: number): Arm => ({ x: 0.1, y: 1.24 + 0.002 * s, z: 0.27, ex: 1, ey: -0.5, ez: -0.2, k: 0.58, fx: -0.35, fy: 0.5, fz: 0.7, px: -0.9, py: 0, pz: -0.2, i: 0.4, m: 0.6, o: 0.7, t: 0.35 + 0.15 * s });
      return on(arc(stand(t, me), { L: pad(jitter), R: pad(-jitter) }, k), { hx: 0.02 * tilt * k, br: 9 * tilt * k, nr: 7 * tilt * k, np: 14 * k, bp: 4 * k, gaze: 0 });
    }, given(0.3, 4.3, (t) => ({ what: "gamepad", hand: "both", wide: 0.185, turn: 13 * curve(t, [[0.4, 0], [1, 1], [1.7, -1], [2.5, 0.9], [3.1, -0.9], [3.8, 0]]), off: [0, 0.03, 0.03] }))),
    follow: (_, me) => (me.art === "renako" ? [0, 0.22] : undefined)
  },

  /** よしっ: both fists in front of her chest. */
  fists: like(OWN.fists, (t, me) => {
    const k = hold(t, 1.8, 0.28, 0.4);
    const beat = Math.abs(Math.sin(t * Math.PI * 1.9));
    const fist: Arm = {
      x: 0.15 - 0.012 * beat,
      y: 1.39 + 0.035 * beat,
      z: 0.25,
      ex: 0.95,
      ey: -1,
      ez: -0.2,
      k: 0.5,
      fx: -0.3,
      fy: 0.88,
      fz: 0.36,
      px: -0.62,
      py: -0.08,
      pz: -0.78,
      ...FIST
    };
    return on(arc(stand(t, me), { L: fist, R: fist }, k), {
      y: 0.028 * beat * k, hy: -0.012 - 0.03 * (1 - beat) * k, np: (6 - 9 * beat) * k, gaze: 0.6, legs: { x: -0.01, p: 22 * beat * k }
    });
  }),

  /** ムリムリムリ. */
  nope: like(OWN.nope, (t, me) => {
    const k = hold(t, 2.3, 0.28, 0.42);
    const w = wave(t, 2.35);
    const no = (zOff: number): Arm => ({
      x: 0.175 + 0.055 * w,
      y: 1.43,
      z: 0.295 + zOff,
      ex: 0.9,
      ey: -0.82,
      ez: -0.2,
      k: 0.52,
      fx: 0.18 * w,
      fy: 0.96,
      fz: 0.18,
      px: 0,
      py: 0,
      pz: 1,
      ...FLAT,
      spread: 0.7
    });
    return on(arc(stand(t, me), { L: no(0.012), R: no(-0.012) }, k), {
      nw: 18 * wave(t, 1.8) * k,
      bp: -6 * k,
      hz: -0.028 * k,
      hy: -0.012 - 0.02 * k,
      np: 3 * k,
      gaze: 1 - k,
      legs: { x: -0.03 * k, t: 7 - 9 * k }
    });
  }),

  sigh: like(OWN.sigh, (t, me) => {
    const drop = curve(t, [[0, 0], [0.65, -0.35], [1.25, 1], [2.1, 1], [2.9, 0]]);
    return on(stand(t, me), { hy: -0.012 - 0.025 * clamp(drop), bp: 11 * drop, np: 16 * drop, nr: 4 * drop, breath: 0.5 - 1.2 * drop, gaze: 1 - clamp(drop), arms: { x: 0.33 - 0.06 * drop, y: 1.05 - 0.03 * drop, z: 0.05 + 0.06 * drop, fx: 0.15, fy: -1, fz: 0.1, ...EASY } });
  }),

  /** All the stars, for one small room. */
  lamp: like(OWN.lamp, (t, me) => {
    const k = hold(t, 5, 0.5, 0.5);
    const up = curve(t, [[1.3, 0], [2, 1], [3.9, 1], [4.6, 0]]);
    const hand: Arm = { ...TRAY, x: 0.075, y: 1.23 + 0.02 * up, z: 0.26 };
    return reaching(t, me, k, { L: hand, R: hand }, { np: (12 - 24 * up) * k, nw: 11 * wave(t, 0.2, 0.8) * up, nr: 4 * wave(t, 0.22) * k, gaze: 1 - k });
  }, given(0.35, 4.6, { what: "lamp", hand: "both", wide: 0.19, off: [0, 0.095, 0.0] })),

  /** Written long ago, and never handed over. */
  letter: like(OWN.letter, (t, me) => {
    const k = hold(t, 4.6, 0.4, 0.5);
    const out = curve(t, [[1.4, 0], [1.9, 1], [2.7, 1], [2.95, 0]]);
    const hand: Arm = { ...CUP, x: 0.085, y: 1.29 + 0.05 * out, z: 0.25 + 0.11 * out, fx: -0.35, fy: 0.55, fz: 0.6, i: 0.3, m: 0.35, o: 0.42, t: 0.5 };
    return reaching(t, me, k, { L: hand, R: hand }, { bp: 9 * out * k, np: (10 + 8 * out) * k, nr: 5 * (1 - out) * k, nw: -9 * out * k, gaze: 1 - k, legs: { x: -0.03 * k, t: 7 - 12 * k } });
  }, given(0.3, 4.25, (t) => ({ what: "letter", hand: "both", wide: 0.19, turn: 4 * wave(t, 0.4), off: [0, 0.03, 0.03] }))),

  /** The scent of one short week. */
  blossom: like(OWN.blossom, (t, me) => {
    const k = hold(t, 4.4, 0.45, 0.5);
    const close = curve(t, [[1, 0], [1.6, 1], [2.6, 1], [3.2, 0]]);
    return reaching(t, me, k, { R: { x: 0.17 - 0.035 * close, y: 1.37 + 0.045 * close, z: 0.26, ex: 0.9, ey: -1, ez: -0.1, k: 1, fx: -0.4, fy: 0.7, fz: 0.4, px: -0.7, py: 0, pz: -0.6, i: 0.55, m: 0.65, o: 0.75, t: 0.5 }, L: { ...HEART, y: 1.26, x: 0.02, fx: -0.95, fy: 0.05 } }, { nr: (4 + 5 * close) * k, nw: 9 * k, np: 6 * close * k, breath: 0.4 + 0.8 * close, gaze: 1 - k });
  }, given(0.3, 4.05, { what: "blossom", hand: "R", wide: 0.2, turn: -8, off: [0.055, 0.085, 0.02] }))
};
