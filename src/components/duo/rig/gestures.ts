import { hold, type Self, on } from "./making";
import { curve, type Sketch, smooth, wave } from "./pose";
import { cradle, HIP } from "./signature";

interface Gesture {
  title: string;
  hello: (t: number) => Sketch;
  lap: (t: number) => Sketch;
  /** Upper-body phrasing through an interaction, in fractions of its duration. */
  react: (p: number) => { tilt?: number; turn?: number; nod?: number; shift?: number; left?: number; right?: number };
}

const raise = (a: number, e: number, w = 0) => ({ k: 0, a, e, w, z: a + e > 95 ? 1 : 0 });
const rest = (x: number, y: number, angle: number) => cradle(x, y, angle);
const beat = (t: number, at: number, span: number) => smooth(1 - Math.abs(t - at) / span);

// The greeting has 2.8 seconds. The much smaller movements on her knees
// repeat on a longer loop, with feet planted throughout.
const gestures: Record<string, Gesture> = {
  sheena: {
    title: "按胸回礼",
    react: (p) => ({ tilt: -3 * beat(p, 0.32, 0.28), nod: 0.23 * beat(p, 0.76, 0.19), left: -6 * beat(p, 0.42, 0.36) }),
    hello(t) {
      const dip = beat(t, 1.35, 0.74);
      return { L: cradle(83, 844 - 44 * dip, -15), R: raise(17, -19), headNod: 0.67 * dip, hipY: 23 * dip, headTilt: -3 };
    },
    lap: (t) => ({ L: rest(77, 954, 32), R: rest(92, 920 + 5 * wave(t, 0.2), 13), headNod: 0.11 })
  },
  mimi: {
    title: "双跳欢呼",
    react: (p) => ({ shift: 13 * wave(p, 2), nod: -0.18 * Math.abs(wave(p, 2)), left: 14 * beat(p, 0.3, 0.23), right: 16 * beat(p, 0.65, 0.24) }),
    hello(t) {
      const a = beat(t, 0.75, 0.35), b = beat(t, 1.63, 0.44);
      return { L: raise(60 + 55 * a, 35 + 22 * b), R: raise(66 + 65 * b, 35 + 18 * a), y: -54 * a - 78 * b, headTilt: 9 * (b - a), l: { y: -20 * b }, r: { y: -18 * a } };
    },
    lap: (t) => ({ L: rest(108, 949 - 32 * beat(t % 4, 1, 0.42), 36), R: rest(92, 960 - 34 * beat(t % 4, 1.6, 0.42), 27), headTilt: 5 * wave(t, 0.25) })
  },
  mei: {
    title: "整袖颔首",
    react: (p) => ({ turn: -0.17 * beat(p, 0.35, 0.32), nod: 0.17 * beat(p, 0.8, 0.12), right: -8 * beat(p, 0.47, 0.37) }),
    hello(t) {
      const tug = beat(t, 0.85, 0.45), bow = beat(t, 1.95, 0.48);
      return { L: cradle(104, 900, 12), R: cradle(71 - 22 * tug, 814 + 20 * tug, -15), headNod: 0.36 * tug + 0.32 * bow, headTurn: -0.19 * tug };
    },
    lap: () => ({ L: rest(73, 930, 12), R: rest(69, 965, 23), headNod: -0.08, bend: 0 })
  },
  yuzu: {
    title: "侧身摆拍",
    react: (p) => ({ shift: -21 * beat(p, 0.63, 0.36), tilt: 7 * beat(p, 0.57, 0.42), right: 12 * wave(p, 1.5) }),
    hello(t) {
      const pose = smooth((t - 0.52) / 0.52);
      return { L: HIP, R: raise(55 + 37 * pose, 58 + 16 * pose, -9), hipX: -30 * pose, headTilt: 12 * pose, turn: -0.42 * pose, r: { x: 29, t: 20, y: -9 * pose } };
    },
    lap: (t) => ({ L: rest(117, 967, 42), R: rest(83, 910 + 16 * wave(t, 0.25), 8), headTilt: 6, turn: -0.16 })
  },
  haruka: {
    title: "侧身相邀",
    react: (p) => ({ turn: 0.32 * beat(p, 0.66, 0.3), tilt: 4 * beat(p, 0.5, 0.36), left: -9 * beat(p, 0.43, 0.34) }),
    hello(t) {
      const invite = curve(t, [[0.2, 0], [1.05, 1], [1.85, 1], [2.65, 0.45]]);
      return { L: cradle(80, 814, -26), R: raise(22 + 28 * invite, 25 * invite, 9), bend: 6 * invite, headTurn: 0.43 * invite, headTilt: 7 * invite };
    },
    lap: (t) => ({ L: rest(84, 926, 21), R: rest(114, 963, 35), bend: 3, headTurn: 0.27 * beat(t % 10, 4, 2) })
  },
  yu: {
    title: "单脚摇摆",
    react: (p) => ({ shift: 18 * wave(p, 1), tilt: -5 * wave(p, 2), left: -11 * wave(p, 1), right: 12 * wave(p, 1) }),
    hello(t) {
      const swing = wave(t, 0.72);
      return { L: raise(59 + 21 * swing, 17), R: raise(67 - 32 * swing, 11), hipX: 25, headTilt: -7 * swing, bend: -4, l: { x: 36, y: -48 + 19 * swing, t: 27 } };
    },
    lap: (t) => ({ L: rest(114, 955 + 12 * wave(t, 0.3), 26), R: rest(118, 955 - 12 * wave(t, 0.3), 39), bend: 5 * wave(t, 0.3) })
  },
  koito: {
    title: "回头招手",
    react: (p) => ({ turn: 0.22 * beat(p, 0.22, 0.2), nod: 0.19 * beat(p, 0.54, 0.23), right: 7 * beat(p, 0.72, 0.26) }),
    hello(t) {
      const turn = curve(t, [[0, 0.48], [0.54, 0.48], [1.05, 0], [2.8, 0]]);
      const up = smooth((t - 0.48) / 0.56);
      const hello = wave(t, 1.45) * up * smooth((2.7 - t) / 0.54);
      return { L: raise(17 + 46 * up + 3 * hello, -12 + 89 * up + 6 * hello, 12 * hello), R: raise(13, -9), headTurn: turn, headTilt: -4 * up, headNod: 0.24 * beat(t, 2.18, 0.3) };
    },
    lap: (t) => ({ L: rest(92, 968, 33), R: rest(89, 964, 30 + 6 * beat(t % 6, 4, 1)), headTilt: 2 * wave(t, 1 / 6) })
  },
  touko: {
    title: "谢幕致意",
    react: (p) => ({ shift: 12 * beat(p, 0.35, 0.31), tilt: -5 * beat(p, 0.34, 0.32), nod: 0.25 * beat(p, 0.71, 0.25), left: 9 * wave(p, 1) }),
    hello(t) {
      const bow = curve(t, [[0.4, 0], [1.2, 1], [1.63, 1], [2.57, 0]]);
      return { L: raise(64 - 35 * bow, -7, 16), R: cradle(77, 830, -16), hipY: 45 * bow, headY: 14 * bow, headNod: 0.79 * bow, headTilt: 4 * (1 - bow), turn: -0.2 };
    },
    lap: (t) => ({ L: rest(81, 901, 7), R: rest(77, 946, 20), turn: -0.11, headTilt: -3 - 2 * wave(t, 0.1) })
  },
  shimamura: {
    title: "歪头回礼",
    react: (p) => ({ shift: 17 * beat(p, 0.55, 0.45), tilt: -6 * beat(p, 0.6, 0.39), nod: 0.21 * beat(p, 0.72, 0.27), left: -12 * beat(p, 0.67, 0.3) }),
    hello(t) {
      const lift = hold(t - 0.18, 2.4, 0.72, 0.7);
      const sway = wave(t, 0.97) * lift;
      return { L: raise(9 + 43 * lift, -5 + 78 * lift + 7 * sway, 13 * sway), R: raise(8, -9),
        hipX: 11 * lift, bend: -3 * lift, headTilt: -6 * lift, headTurn: 0.21 * lift, headNod: 0.22 * beat(t, 1.8, 0.67) };
    },
    lap: (t) => ({ L: rest(114, 961, 25), R: rest(83, 947, 16), bend: 4 + 2 * wave(t, 0.1), headTilt: -6, headNod: 0.19 })
  },
  adachi: {
    title: "欲言又止",
    react: (p) => ({ turn: -0.31 * beat(p, 0.43, 0.24) + 0.22 * beat(p, 0.72, 0.16), nod: 0.28 * beat(p, 0.8, 0.18), right: -9 * beat(p, 0.64, 0.24) }),
    hello(t) {
      const glance = beat(t, 0.64, 0.53), bow = beat(t, 1.63, 0.76);
      return { L: cradle(81, 825 - 22 * glance, -34), R: raise(9 + 3 * bow, -12),
        headTurn: -0.42 * glance, headNod: 0.14 + 0.54 * bow, headTilt: 4 * glance, hipY: 17 * bow, bend: -3 * bow, legs: { t: -6 } };
    },
    lap: (t) => ({ L: rest(76 + 6 * wave(t, 1), 948, 23), R: rest(80, 969, 24), headTilt: 2, headTurn: -0.33 * beat(t % 6, 3, 1.3) })
  },
  mai: {
    title: "展臂迎宾",
    react: (p) => ({ shift: -18 * beat(p, 0.5, 0.42), tilt: -5 * wave(p, 0.5), turn: 0.23 * beat(p, 0.69, 0.3), right: 12 * beat(p, 0.57, 0.39) }),
    hello(t) {
      const fan = hold(t - 0.18, 2.58, 1.02, 0.54);
      const greet = beat(t, 1.7, 0.7);
      return { L: cradle(86, 871 - 98 * fan, -21), R: raise(21 + 36 * fan, 11 + 22 * fan, 10 * fan),
        hipX: -15 * fan, turn: 0.18 * fan, headTilt: -5 * fan, headNod: 0.29 * greet, r: { t: 13, x: 25 } };
    },
    lap: (t) => ({ L: rest(121, 963, 32), R: rest(72, 898, 7), turn: 0.21, headTilt: 4 + wave(t, 0.15) })
  },
  renako: {
    title: "慌忙摆手",
    react: (p) => ({ shift: 8 * wave(p, 3), turn: 0.18 * wave(p, 2), nod: 0.19 * beat(p, 0.81, 0.16), left: 11 * wave(p, 2.5), right: -9 * wave(p, 3) }),
    hello(t) {
      const no = wave(t, 2.3) * smooth((2.35 - t) / 0.55);
      return { L: raise(72 + 11 * no, 62, 18 * no), R: raise(63 - 18 * no, 68, -22 * no), headTurn: -0.3 * no, hipX: 12 * no, hipY: 25 * smooth((t - 1.85) / 0.46) };
    },
    lap: (t) => ({ L: rest(88, 919 + 13 * wave(t, 1.1), 27), R: rest(83, 943, 15), bend: -2, headTurn: 0.26 * wave(t, 0.35) })
  },
  yori: {
    title: "拨弦点拍",
    react: (p) => ({ nod: 0.19 * Math.abs(wave(p, 1.5)), tilt: -3 * beat(p, 0.56, 0.42), right: 9 * wave(p, 3) }),
    hello(t) {
      const strum = wave(t, 1.5);
      return { L: raise(48, 14, 15), R: cradle(81, 858 + 34 * strum, 11 + 12 * strum), headNod: 0.13 + 0.21 * strum, headTilt: -6, r: { t: 10, y: -8 * Math.max(0, strum) } };
    },
    lap: (t) => ({ L: rest(116, 956, 33), R: rest(99, 932, 22 + 10 * wave(t, 1.5)), headNod: 0.13 + 0.12 * wave(t, 1.5) })
  },
  himari: {
    title: "兴奋拍手",
    react: (p) => ({ tilt: 6 * wave(p, 1.5), turn: -0.27 * beat(p, 0.7, 0.27), left: 10 * beat(p, 0.34, 0.31), right: 8 * beat(p, 0.46, 0.32) }),
    hello(t) {
      const clap = Math.abs(wave(t, 0.92));
      return { L: cradle(78 + 48 * clap, 846, -18), R: cradle(78 + 48 * clap, 839, -11), y: -16 * (1 - clap), bend: -3, headTilt: -7, headNod: 0.23 * clap };
    },
    lap: (t) => ({ L: rest(103, 937, 19), R: rest(106, 921 - 21 * beat(t % 5, 1.3, 0.6), 28), bend: -4, headTilt: -5 })
  },
  airi: {
    title: "勾手示意",
    react: (p) => ({ nod: -0.17 * beat(p, 0.58, 0.32), tilt: -4 * wave(p, 1), left: -7 * wave(p, 1.5) }),
    hello(t) {
      const curl = beat(t, 1.05, 0.36) + beat(t, 1.78, 0.33);
      return { L: raise(55, 55 + 21 * curl, 29 * curl), R: cradle(75, 855, -8), turn: -0.23, headTilt: 6, headNod: -0.08 + 0.2 * curl };
    },
    lap: (t) => ({ L: rest(63, 908, -3), R: rest(73, 946, 19), headTilt: -4, turn: -0.14 + 0.08 * wave(t, 0.1) })
  },
  hinako: {
    title: "探身回应",
    react: (p) => ({ shift: -15 * beat(p, 0.67, 0.32), nod: 0.22 * beat(p, 0.32, 0.31), tilt: -7 * beat(p, 0.71, 0.28), right: -8 * wave(p, 0.5) }),
    hello(t) {
      const come = smooth((t - 0.68) / 1.35);
      return { L: raise(14 + 22 * come, -13, -9), R: cradle(81, 877 - 52 * come, -18), hipX: -18 * come, bend: -6 * come, headTilt: -9 * come, headNod: 0.31 * (1 - come) };
    },
    lap: (t) => ({ L: rest(80, 944, 26), R: rest(72, 966, 17), headNod: 0.23, bend: -3 - 3 * wave(t, 0.1) })
  },
  kano: {
    title: "小鹿侧耳",
    react: (p) => ({ shift: -9 * wave(p, 1), tilt: 7 * wave(p, 1), nod: 0.12 * wave(p, 2), left: 7 * wave(p, 2), right: -7 * wave(p, 2) }),
    hello(t) {
      const ear = beat(t, 0.8, 0.45) - beat(t, 1.87, 0.44);
      return { L: raise(92 + 17 * ear, 53, -19 * ear), R: raise(92 - 17 * ear, 53, 19 * ear), headTilt: -11 * ear, hipX: 14 * ear };
    },
    lap: (t) => ({ L: rest(113, 965, 19), R: rest(96, 962, 29), headTilt: 6 * wave(t, 0.2), bend: -3 * wave(t, 0.2) })
  },
  mahoro: {
    title: "转身亮相",
    react: (p) => ({ turn: -0.27 * wave(p, 1), tilt: 6 * beat(p, 0.55, 0.39), left: 14 * beat(p, 0.58, 0.4) }),
    hello(t) {
      const show = smooth((t - 0.24) / 0.8);
      return { L: raise(31 + 73 * show, 36, 23 * wave(t, 1.7)), R: HIP, turn: 0.55 - 0.74 * show, headTilt: -9 * show, l: { t: 26, x: 25, y: -30 * show } };
    },
    lap: (t) => ({ L: rest(110, 920, 12), R: rest(111, 953, 32), turn: 0.18 * wave(t, 0.25), headNod: 0.09 * wave(t, 0.75) })
  },
  mahoro2d: {
    title: "安可应援",
    react: (p) => ({ shift: 10 * wave(p, 1.5), tilt: 4 * wave(p, 1), nod: -0.13 * wave(p, 3), right: 13 * wave(p, 2) }),
    hello(t) {
      const count = wave(t, 1.25), big = beat(t, 2.18, 0.39);
      return { L: cradle(84, 844 - 19 * count, -26), R: raise(94 + 25 * count + 19 * big, 39, 16 * count), y: -42 * big, headNod: 0.17 * count, headTilt: 7 * big, bend: 4 * count };
    },
    lap: (t) => ({ L: rest(94, 964, 26), R: rest(88, 978, 22 + 8 * wave(t, 1.25)), headTilt: 3 * wave(t, 0.2) })
  }
};

export const gestureOf = (art: string) => gestures[art === "mahoro3d" ? "mahoro2d" : art];
export const greeting = (t: number, me: Self) => on(me.stance(t, me), gestureOf(me.art ?? me.who).hello(t));

/** Start and finish in seconds, then the direction the fingertips smooth
 * the cloth. A missing stroke leaves that hand in her own resting pose. */
type Stroke = [start: number, end: number, across: number, down: number];
const collars: Record<string, [Stroke | null, Stroke | null]> = {
  sheena: [[0, 1.45, 52, 12], [0.74, 2.36, 51, 24]],
  mimi: [[0, 1.55, 16, 59], [0, 1.27, 25, 32]],
  mei: [[0.28, 1.86, 14, 96], [0, 2.34, 5, -6]],
  yuzu: [null, [0.12, 1.91, 66, 18]],
  haruka: [[0.67, 2.27, 4, 64], [0, 1.68, 20, 85]],
  yu: [[0.05, 1.67, 13, 73], null],
  koito: [[0, 2.08, 39, 27], null],
  touko: [[0.77, 2.36, 49, 8], [0, 1.23, 45, 15]],
  shimamura: [[0.45, 2.44, 26, 54], null],
  adachi: [[0.58, 2.23, 18, 27], [0.04, 2.38, 9, 61]],
  mai: [null, [0, 2.34, 73, 63]],
  renako: [[0.18, 1.27, 21, 6], [1.02, 2.02, 30, 7]],
  yori: [null, [0.28, 2.14, 21, 88]],
  himari: [[0, 1.32, 53, 33], [0.39, 1.73, 50, 19]],
  airi: [[0.12, 2.19, 56, 10], [0, 1.01, 0, 18]],
  hinako: [[0.38, 2.52, 22, 37], [0.72, 2.48, 20, 31]],
  kano: [[0.25, 1.95, 54, 38], [0.25, 1.95, 50, 31]],
  mahoro: [null, [0.1, 1.3, 53, -12]],
  mahoro2d: [[0.21, 1.82, 29, 33], [0.92, 2.27, 33, 15]]
};

const role = (me: Self) => me.art === "mahoro3d" ? "mahoro2d" : me.art ?? me.who;
export function straighten(t: number, me: Self) {
  const stroke = (track: Stroke | null) => {
    if (!track) return null;
    const [start, end, across, down] = track;
    const k = hold(t - start, end - start, 0.43, 0.39);
    const pull = smooth((t - start - 0.4) / (end - start - 0.73));
    return { k, x: across * pull, y: down * pull };
  };
  const [l, r] = collars[role(me)];
  const L = stroke(l), R = stroke(r);
  return { L, R, k: Math.max(L?.k ?? 0, R?.k ?? 0) };
}

/** Where she rests the mug, which hand supports it, and when she drinks.
 * A second time gives her another small sip. */
type Drink = [offset: number, height: number, support: "base" | "side" | "free", first: number, span: number, again?: number];
const drinks: Record<string, Drink> = {
  sheena: [-15, 762, "base", 2.83, 1.2],
  mimi: [20, 716, "side", 1.42, 0.76, 3.46],
  mei: [40, 755, "free", 2.52, 1.04],
  yuzu: [23, 729, "free", 1.63, 0.72, 3.25],
  haruka: [24, 783, "base", 3.65, 1.14],
  yu: [-10, 758, "side", 1.9, 0.95, 4.17],
  koito: [-7, 746, "side", 2.14, 1.28],
  touko: [26, 784, "free", 2.05, 0.95, 4.24],
  shimamura: [42, 821, "free", 3.54, 1.75],
  adachi: [-16, 721, "side", 2.57, 0.91, 4.57],
  mai: [51, 757, "free", 2.94, 1.39],
  renako: [-11, 733, "base", 1.71, 0.78, 4.02],
  yori: [38, 798, "free", 1.84, 0.88],
  himari: [-18, 769, "side", 1.51, 0.81, 3.73],
  airi: [29, 732, "free", 2.27, 1.5],
  hinako: [-17, 746, "base", 3.49, 1.56],
  kano: [3, 782, "base", 2.38, 0.99, 4.31],
  mahoro: [17, 751, "free", 1.74, 0.96, 3.62],
  mahoro2d: [12, 812, "base", 2.32, 1.12]
};

export function mug(t: number, me: Self) {
  const [offset, height, support, first, span, again] = drinks[role(me)];
  const sip = beat(t, first, span) + (again ? beat(t, again, span * 0.74) : 0);
  const k = hold(t, 6, 0.6, 0.5);
  const x = offset * (1 - sip);
  const rim = me.art === "adachi" || me.art === "shimamura" ? 587 : 570;
  const y = 896 + (height - 896 + (rim - height) * sip) * k;
  return { x, y, support, k, sip };
}
