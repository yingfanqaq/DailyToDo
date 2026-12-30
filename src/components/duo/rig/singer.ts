import { hold, type Motion, on, type Prop } from "./making";
import { clamp, curve, smooth, wave } from "./pose";
import { at, carried, HIP, snack } from "./signature";

/** 0 to 1 and back, `n` times between `from` and `to`. */
const beats = (t: number, from: number, to: number, n: number) => (t < from || t > to ? 0 : (1 - Math.cos(((t - from) / (to - from)) * n * Math.PI * 2)) / 2);
/** Seconds one after another, each with something that holds during it. */
const during = <T,>(t: number, ...parts: Array<[until: number, value: T]>): T | undefined => parts.find(([until]) => t < until)?.[1];

/** Something soft, held tight. */
function squeeze(toy: Prop, size: number): Motion {
  const press = (t: number) => curve(t, [[0.9, 0], [1.2, 1], [1.9, 0.4], [2.3, 1], [3.2, 0.3]]);
  return {
    length: 4.8,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 4.8, 0.45, 0.45);
      const s = wave(t, 0.42);
      return on(me.stance(t, me), { hipX: 9 * s * k, bend: -2 * s * k, headNod: (0.2 + 0.12 * press(t)) * k, headTilt: (6 + 3 * s) * k, gaze: 1 - 0.8 * k, arms: at(16 - 10 * press(t), 838, 0) });
    },
    held: carried(toy, size, (t) => ({ x: 0, y: 776 - 6 * press(t), turn: 3 * wave(t, 0.42) }), 4.8)
  };
}

/** A singer's day: what 鹿乃 does between two songs, and what her songs make her do. */
export const SINGER = {
  /** Thumb and finger, crossed: a very small heart. */
  fingerheart: {
    length: 3,
    once: true,
    face: { mimi: "beam", sheena: "soft" },
    wink: (t) => (t > 0.7 && t < 1.9 ? 1 : 0),
    draw: (t, me) => {
      const k = hold(t, 3, 0.35, 0.45);
      const pop = curve(t, [[0.4, 0], [0.62, 1], [0.8, 0.6], [1.3, 0.8], [2.2, 0.6]]);
      return on(me.stance(t, me), { hipX: 12 * k, tilt: 2 * k, headTilt: 7 * k, headNod: 0.05 * k, L: HIP, R: at(172, 640 - 18 * pop * k) });
    },
    held: (t) => {
      const pop = smooth((t - 0.45) / 0.2) * smooth((2.7 - t) / 0.3);
      return pop < 0.05 ? null : { what: "heart", x: 178, y: 536 - 26 * smooth((t - 0.5) / 1.8), size: 104 * pop * (1 + 0.08 * wave(t, 1.6)), turn: 8 * wave(t, 0.8), over: true };
    }
  },

  /** One, two, and off it goes. */
  countin: {
    length: 2.8,
    once: true,
    mood: (t) => (t > 1.55 && t < 2.5 ? "joy" : "beam"),
    face: { mimi: "beam", sheena: "beam" },
    draw: (t, me) => {
      const k = hold(t, 2.8, 0.25, 0.45);
      const beat = beats(t, 0.3, 1.5, 2);
      const go = curve(t, [[1.45, 0], [1.65, 1], [2.2, 0.9], [2.7, 0]]);
      return on(me.stance(t, me), { y: -34 * go, squash: 0.03 * beat, hipY: 9 * beat * k, headNod: (0.16 * beat - 0.2 * go) * k, headTilt: 4 * go, L: HIP, R: { ...at(178 + 40 * go, 600 - 34 * beat - 60 * go), outside: 1 } });
    }
  },

  /** Headphones on, eyes closed, the rest can wait. */
  listen: {
    length: 5.4,
    once: true,
    mood: (t) => (t > 0.7 && t < 4.6 ? "soft" : undefined),
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 5.4, 0.45, 0.45);
      const s = wave(t, 0.75);
      const down = smooth((t - 1.7) / 0.5) * smooth((4.4 - t) / 0.4);
      return on(me.stance(t, me), { hipX: 13 * s * k, bend: -3 * s * k, hipY: 6 * Math.abs(s) * k, headTilt: 6 * wave(t, 0.75, -0.08) * k, headNod: (0.08 + 0.1 * Math.abs(s)) * k, gaze: 1 - k, L: { ...at(214, 520), outside: 1 }, R: { ...at(214 - 72 * down, 520 + 244 * down, down > .74 ? 0 : 1), outside: 1 } });
    },
    // Behind the head: only the band and the outer halves of the cups look out.
    held: carried("headphones", 600, () => ({ x: 0, y: 322 }), 5.4)
  },

  /** The ribbon at her collar has to sit straight. */
  ribbon: {
    length: 3.2,
    once: true,
    face: { mimi: "smile", sheena: "smile" },
    follow: (t) => (t < 2.3 ? [0, 0.95] : undefined),
    mood: (t) => (t > 2.3 ? "beam" : undefined),
    draw: (t, me) => {
      const k = hold(t, 3.2, 0.4, 0.45);
      const pull = beats(t, 0.6, 2, 2);
      return on(me.stance(t, me), { headNod: (0.34 - 0.5 * smooth((t - 2.1) / 0.3)) * k, headTilt: 3 * wave(t, 0.7) * k, gaze: 0, arms: { ...at(36 + 30 * pull, 728 - 6 * pull, 0), k } });
    }
  },

  /** Does it look good from behind as well? */
  glance: {
    length: 3,
    once: true,
    face: { mimi: "smile", sheena: "smile" },
    follow: (t) => (t > 0.4 && t < 2.2 ? [-0.7, 0.9] : undefined),
    mood: (t) => (t > 2.2 ? "beam" : undefined),
    draw: (t, me) => {
      const k = hold(t, 3, 0.45, 0.5);
      return on(me.stance(t, me), { turn: 0.95 * k, tilt: -3 * k, bend: 5 * k, headTurn: -0.85 * k, headNod: 0.3 * k, headTilt: -7 * k, gaze: 1 - k, skirt: 0.08 * beats(t, 0.7, 2.1, 2), L: { k: 0, a: 24 + 14 * k, e: -14, w: 20 * k }, R: { k: 0, a: 20 + 26 * k, e: -10, w: 26 * k }, l: { x: 6 * k, y: -44 * smooth((t - 0.4) / 0.4) * smooth((2.3 - t) / 0.3), t: 26 * k } });
    }
  },

  /** Side to side, a snap of the fingers on each beat. */
  groove: {
    length: 4.8,
    once: true,
    face: { mimi: "beam", sheena: "soft" },
    wink: (t) => (t > 3.7 && t < 4.3 ? 1 : 0),
    draw: (t, me) => {
      const k = hold(t, 4.8, .56, .6);
      const side = Math.sin((t / 1.2) * Math.PI * 2);
      const bounce = side * side;
      const arm = (s: number) => ({ k: 0, a: 14 + (47 + 29 * s) * k, e: (41 + 22 * s) * k, w: 14 * bounce * k, z: 0 });
      return on(me.stance(t, me), { hipX: 26 * side * k, hipY: 13 * (1 - bounce) * k, tilt: 3 * side * k, bend: -6 * side * k, headTilt: 7 * side * k, headNod: 0.12 * (1 - bounce) * k, gaze: 0.6, L: arm(-side), R: arm(side), l: { y: -12 * clamp(side) * bounce, t: 10 }, r: { y: -12 * clamp(-side) * bounce, t: 10 } });
    }
  },

  /** Up and down on her toes, waiting for something nice. */
  bounce: {
    length: 2.6,
    once: true,
    face: { mimi: "beam", sheena: "smile" },
    draw: (t, me) => {
      const k = hold(t, 2.6, 0.3, 0.4);
      const up = Math.abs(Math.sin((t / 0.52) * Math.PI));
      return on(me.stance(t, me), { y: -24 * up * k, squash: 0.025 * (1 - up) * k, headTilt: 5 * wave(t, 0.96) * k, headNod: -0.08 * up * k, L: { k: 0, a: 28, e: -34, z: -1 }, R: { k: 0, a: 28, e: -34, z: -1 } });
    }
  },

  /** It announces itself for a whole second. */
  sneeze: {
    length: 3.6,
    once: true,
    mood: (t) => during(t, [0.35, undefined], [1.45, "worried"], [1.85, "asleep"], [2.3, "surprise"], [3.6, "shy"]),
    face: { mimi: "worried", sheena: "worried" },
    draw: (t, me) => {
      const k = hold(t, 3.6, 0.3, 0.5);
      const rise = curve(t, [[0.25, 0], [0.7, 0.55], [0.85, 0.4], [1.4, 1], [1.5, 0]]);
      const burst = curve(t, [[1.44, 0], [1.56, 1], [1.9, 0.75], [2.4, 0]]);
      return on(me.stance(t, me), { y: -8 * rise, headNod: -0.55 * rise + 0.8 * burst, headY: 26 * burst, hipY: 16 * burst, bend: 0, squash: 0.03 * burst, headTilt: 4 * rise - 3 * burst, gaze: 1 - k, L: { ...at(60, 780, 0), k }, R: { ...at(24, 610 - 10 * rise), k } });
    }
  },

  /** Whatever is buzzing there, it should do so somewhere else. */
  bug: {
    length: 4.6,
    once: true,
    mood: (t) => during(t, [0.8, "surprise"], [3, "worried"], [3.7, "surprise"], [4.6, "shy"]),
    face: { mimi: "worried", sheena: "worried" },
    follow: (t) => (t < 3.4 ? [Math.cos(t * 4.2), -0.4 + 0.5 * Math.sin(t * 6.1)] : undefined),
    draw: (t, me) => {
      const k = hold(t, 4.6, .5, .55);
      const at_ = Math.cos(t * 4.2) * smooth((3.4 - t) / 0.4);
      const flap = Math.sin(t * 17) * smooth((t - 0.8) / 0.2) * smooth((3 - t) / 0.3);
      return on(me.stance(t, me), { headTurn: 0.7 * at_ * k, headTilt: -5 * at_ * k, bend: -5 * at_ * k, hipX: -16 * at_ * k, hipY: 14 * k, headNod: -0.1 * k, gaze: 0, L: { ...at(150 + 34 * flap, 640 + 26 * flap), k, outside: 1 }, R: { ...at(150 - 34 * flap, 640 - 26 * flap), k, outside: 1 } });
    }
  },

  strawberry: snack("strawberry", "strawberry"),
  tamagoyaki: snack("tamagoyaki", "tamagoyaki"),
  sushi: snack("sushi", "sushi"),
  fawn: squeeze("fawn", 330),

  /** Her hand is up. Yours? */
  highfive: {
    length: 4.6,
    once: true,
    mood: (t) => (t > 3.9 ? "pout" : undefined),
    face: { mimi: "beam", sheena: "beam" },
    draw: (t, me) => {
      const k = hold(t, 4.6, 0.3, 0.5);
      const eager = Math.abs(wave(t, 1.1));
      const reach = me.art === "mahoro2d" ? 68 : me.art === "himari" ? 74 : 65;
      return on(me.stance(t, me), {
        y: -7 * eager * k, hipX: 7 * k, tilt: k, bend: 2 * k, headTilt: -4 * k,
        L: { k: 0, a: 18, e: -17, z: 0 },
        R: { k: 0, a: 18 + reach * k, e: (52 + 5 * eager) * k, w: 12 * k + 4 * wave(t, 1.1) * k, z: 1 }
      });
    }
  },
  /** There it was. */
  slap: {
    length: 1.7,
    once: true,
    face: { mimi: "joy", sheena: "joy" },
    draw: (t, me) => {
      const hit = curve(t, [[0, 0], [.26, .12], [.52, 1], [.8, .4], [1.5, 0]]);
      const y = curve(t, [[.39, 0], [.69, -88], [1, 0]]);
      const k = hold(t, 1.7, .48, .56);
      return on(me.stance(t, me), {
        y, squash: .035 * curve(t, [[0, 0], [.32, 1], [.56, -.6], [.94, 0], [1.1, .9], [1.4, 0]]),
        headNod: -0.2 * hit, headTilt: -4 * k,
        L: { k: 0, a: 18 + 43 * k, e: 24 * k, z: 0 },
        R: { k: 0, a: 18 + 66 * k + 11 * hit, e: 52 * k - 8 * hit, w: 12 * k - 17 * hit, z: 1 }
      });
    }
  },

  /** Too many circles. */
  dizzy: {
    length: 3.8,
    once: true,
    mood: (t) => during(t, [2.7, "worried"], [3.3, "asleep"], [3.8, "smile"]),
    face: { mimi: "worried", sheena: "worried" },
    follow: (t) => (t < 2.7 ? [Math.cos(t * 9), Math.sin(t * 9)] : undefined),
    draw: (t, me) => {
      const k = hold(t, 3.8, 0.3, 0.6) * smooth((3.4 - t) / 0.8);
      const [c, s] = [Math.cos(t * 4.4), Math.sin(t * 4.4)];
      return on(me.stance(t, me), { lean: 4 * c * k, hipX: 24 * s * k, headTilt: 11 * s * k, headTurn: 0.4 * c * k, headNod: 0.2 * s * k, hipY: 10 * k, gaze: 0, L: { k: 0, a: 18 + (44 + 12 * s) * k, e: 10 * k, w: 24 * c * k }, R: { k: 0, a: 18 + (44 - 12 * s) * k, e: 10 * k, w: -24 * c * k } });
    }
  },

  /** A line, a pause, a better line. */
  compose: {
    length: 6.6,
    once: true,
    mood: (t) => during(t, [2.2, "smile"], [4, "ponder"], [4.7, "surprise"], [6.6, "beam"]),
    face: { mimi: "smile", sheena: "smile" },
    follow: (t) => (t < 2.2 || t > 4.7 ? [-0.1, 0.9] : t < 4 ? [0.5, -0.9] : [0, 0]),
    draw: (t, me) => {
      const k = hold(t, 6.6, 0.4, 0.45);
      const muse = smooth((t - 2.2) / 0.35) * smooth((4.1 - t) / 0.25);
      const got = beats(t, 4.05, 4.65, 1);
      const pen = wave(t, 2.4) * (1 - muse);
      return on(me.stance(t, me), { y: -16 * got, headNod: (0.3 - 0.55 * muse - 0.3 * got) * k, headTilt: (3 + 6 * muse) * k, gaze: 0, L: { ...at(54, 834, 0), k }, R: { ...at(28 + 6 * pen - 6 * muse, 812 - 196 * muse - 60 * got, muse > 0.3 ? 1 : 0), k } });
    },
    held: carried("memo", 230, () => ({ x: -42, y: 772, turn: -5 }), 6.6)
  },

  /** Small as a room, and the rain does the talking. */
  umbrella: {
    length: 5.2,
    once: true,
    mood: (t) => during(t, [1.2, undefined], [3.2, "calm"], [5.2, "smile"]),
    face: { mimi: "smile", sheena: "smile" },
    follow: (t) => (t > 1 && t < 3.4 ? [-0.8, -0.5] : undefined),
    draw: (t, me) => {
      const k = hold(t, 5.2, 0.5, 0.5);
      const s = wave(t, 0.38);
      const feel = smooth((t - 1) / 0.5) * smooth((3.7 - t) / 0.5);
      return on(me.stance(t, me), { hipX: 9 * s * k, bend: -2 * s * k, headTilt: (-3 + 3 * s) * k, headTurn: -0.3 * feel, headNod: -0.12 * feel, gaze: 0.5, R: { ...at(222, 612, 1), k, outside: 1 }, L: { k: 0, a: 16 + 40 * feel, e: 34 * feel, w: 26 * feel + 6 * beats(t, 1.6, 3, 2) } });
    },
    held: carried("umbrella", 730, (t) => ({ x: 130 + 4 * wave(t, 0.38), y: 276, turn: -15 + 1.6 * wave(t, 0.38), over: true }), 5.2)
  },

  /** On her toes for something that is much too far away. */
  reach: {
    length: 4.4,
    once: true,
    mood: (t) => during(t, [2.5, "smile"], [4.4, "soft"]),
    face: { mimi: "smile", sheena: "smile" },
    follow: (t) => (t < 2.5 ? [0.45, -1] : undefined),
    draw: (t, me) => {
      const up = hold(t, 2.92, .82, .8);
      const keep = hold(t - 2.56, 1.84, .62, .56);
      return on(me.stance(t, me), {
        y: -20 * up, tilt: 2 * up, bend: 3 * up, headNod: -.62 * up + .24 * keep,
        headTilt: 6 * up + 4 * keep, headTurn: .25 * up, gaze: 1 - up,
        R: { k: keep, x: 22, y: 770, a: 16 + 112 * up, e: 2 * up, w: 10 * wave(t, .9) * up, z: up > .22 ? 1 : 0 },
        L: { ...at(18, 786, 0), k: .6 * up * (1 - keep) + keep }, legs: { t: 6 }
      });
    }
  },
  /** One she could reach. */
  star: {
    length: 4.2,
    once: true,
    mood: (t) => during(t, [1.6, "soft"], [4.2, "beam"]),
    face: { mimi: "beam", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 4.2, 0.45, 0.5);
      const give = curve(t, [[1.3, 0], [1.9, 1], [3.4, 0.9]]);
      return on(me.stance(t, me), { headNod: (0.22 - 0.24 * give) * k, headTilt: 5 * k * wave(t, 0.4), hipY: 8 * give, gaze: 0.6, arms: { ...at(62, 846 - 60 * give, 0), k } });
    },
    held: carried("star", 210, (t) => ({ x: 0, y: 772 - 62 * curve(t, [[1.3, 0], [1.9, 1], [3.4, 0.9]]) + 6 * wave(t, 0.8), turn: 7 * wave(t, 0.5) }), 4.2)
  },

  /** For once she stands on the other side of the stage. */
  penlight: {
    length: 5,
    once: true,
    face: { mimi: "beam", sheena: "beam" },
    mood: (t) => (t > 3.2 && t < 4.4 ? "joy" : undefined),
    draw: (t, me) => {
      const k = hold(t, 5, .58, .6);
      const s = Math.sin((t / 1.25) * Math.PI * 2);
      return on(me.stance(t, me), { y: -12 * Math.abs(s) * k, hipX: 14 * s * k, bend: -3 * s * k, headTilt: 6 * s * k, L: { ...at(70, 770, 0), k }, R: { ...at(268 + 46 * s, 560), k, outside: 1 } });
    },
    held: carried("penlight", 300, (t) => {
      const s = Math.sin((t / 1.25) * Math.PI * 2);
      return { x: 280 + 78 * s, y: 444 + 10 * Math.abs(s), turn: 20 * s, over: true };
    }, 5)
  },

  /** North is where the needle points. Probably. */
  compass: {
    length: 5,
    once: true,
    mood: (t) => during(t, [3.5, "ponder"], [5, "shy"]),
    face: { mimi: "ponder", sheena: "ponder" },
    follow: (t) => (t < 1.1 || (t > 1.9 && t < 2.5) ? [0, 0.95] : t < 1.9 ? [-0.9, 0] : t < 3.4 ? [0.9, 0] : undefined),
    draw: (t, me) => {
      const k = hold(t, 5, 0.4, 0.5);
      const side = curve(t, [[1.1, 0], [1.35, -1], [1.8, -1], [2, 0], [2.5, 0], [2.75, 1], [3.2, 1], [3.5, 0]]);
      return on(me.stance(t, me), { turn: 0.5 * side * k, headTurn: 0.6 * side * k, headNod: (0.3 * (1 - Math.abs(side))) * k * smooth((3.6 - t) / 0.3), headTilt: 5 * side + 8 * smooth((t - 3.5) / 0.3) * k, gaze: 0, L: { ...at(34, 838, 0), k }, R: { ...at(34, 846, 0), k } });
    },
    held: carried("compass", 200, (t) => ({ x: 0, y: 760, turn: 9 * Math.sin(t * 7) * smooth((3.2 - t) / 1) }), 5)
  },

  /** Good evening, dear listeners. Or rather: dear listener. */
  radio: {
    length: 5.2,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    mood: (t) => during(t, [3.4, "soft"], [5.2, "beam"]),
    draw: (t, me) => {
      const k = hold(t, 5.2, 0.45, 0.5);
      const s = wave(t, 0.5);
      return on(me.stance(t, me), { hipX: 11 * s * k, bend: -3 * s * k, headTilt: (7 + 3 * wave(t, 0.5, -0.1)) * k, headNod: 0.16 * k, gaze: 0.4, arms: { ...at(148, 880, 0), k } });
    },
    held: carried("radio", 300, (t) => ({ x: 0, y: 782 + 4 * Math.abs(wave(t, 1)), turn: 3 * wave(t, 0.5) }), 5.2)
  },

  /** Do, re, mi, fa, so, with a hand for the height. */
  scales: {
    length: 5,
    once: true,
    mood: (t) => during(t, [0.5, undefined], [3.9, "sing"], [5, "beam"]),
    face: { mimi: "sing", sheena: "sing" },
    draw: (t, me) => {
      const k = hold(t, 5, 0.4, 0.45);
      const step = [0.55, 1.15, 1.75, 2.35, 2.95].reduce((sum, from) => sum + smooth((t - from) / 0.16), 0) / 5;
      const down = smooth((t - 3.7) / 0.5);
      const high = step * (1 - down);
      return on(me.stance(t, me), { y: -12 * high, headNod: (0.16 - 0.46 * high) * k, headTilt: 4 * high * k, breath: 1.2 * high, gaze: 0.3, R: { ...at(20, 858, 0), k }, L: { ...at(206, 900 - 380 * high, high > 0.5 ? 1 : 0), k, outside: 1 } });
    }
  },

  /** Once a year, and there is only one candle. */
  wish: {
    length: 5.2,
    once: true,
    mood: (t) => during(t, [0.7, "beam"], [2.3, "asleep"], [3, "surprise"], [5.2, "joy"]),
    face: { mimi: "beam", sheena: "beam" },
    draw: (t, me) => {
      const k = hold(t, 5.2, 0.45, 0.5);
      const blow = beats(t, 2.25, 3.05, 1);
      const glad = smooth((t - 3) / 0.25);
      return on(me.stance(t, me), { y: -14 * glad * Math.abs(wave(t, 1.3)) * k, headNod: (0.14 + 0.3 * blow - 0.2 * glad) * k, headY: 10 * blow, headTilt: 5 * glad * wave(t, 0.65) * k, gaze: 1 - k, arms: { ...at(92, 936, 0), k } });
    },
    held: carried("cake", 330, () => ({ x: 0, y: 762 }), 5.2)
  },

  /** Winter is not her season. */
  chilly: {
    length: 4.4,
    once: true,
    mood: (t) => during(t, [2.6, "worried"], [4.4, "soft"]),
    face: { mimi: "worried", sheena: "worried" },
    draw: (t, me) => {
      const k = hold(t, 4.4, 0.35, 0.5);
      const cold = smooth((2.8 - t) / 0.5);
      const rub = Math.sin(t * 19) * smooth((1.6 - t) / 0.2);
      return on(me.stance(t, me), { x: 2.4 * Math.sin(t * 46) * cold * k, hipY: 12 * k, headNod: 0.26 * k, headY: 8 * k, headTilt: 4 * (1 - cold) * k, gaze: 1 - 0.6 * k, L: { ...at(24, 640 + 10 * rub), k }, R: { ...at(24, 640 - 10 * rub), k } });
    }
  },
  twintail: {
    length: 3.6, once: true, face: { mimi: "beam" },
    wink: (t) => hold(t - 1.35, 0.58, 0.12, 0.16),
    draw: (t, me) => {
      const k = hold(t, 3.6, 0.6, 0.6);
      return on(me.stance(t, me), { arms: { ...at(232, 680 - 25 * wave(t, 1.4)), k }, headTilt: 10 * k });
    }
  },
  blowkiss: {
    length: 3, once: true, face: { mimi: "beam" },
    wink: (t) => hold(t - 1.24, 0.58, 0.12, 0.16),
    draw: (t, me) => {
      const k = hold(t, 3, 0.6, 0.6);
      return on(me.stance(t, me), { R: { ...at(42 + 120 * smooth((t - 1) / 0.6), 630), k }, headTilt: -7 * k });
    }
  },
  bigHeart: {
    length: 3.8, once: true, face: { mimi: "joy" },
    draw: (t, me) => {
      const k = hold(t, 3.8, 0.6, 0.6);
      return on(me.stance(t, me), { arms: { ...at(84, 215), k }, y: -18 * k });
    }
  },
  cheekpoke: {
    length: 3.2, once: true, face: { mimi: "beam" },
    draw: (t, me) => {
      const k = hold(t, 3.2, 0.6, 0.6);
      return on(me.stance(t, me), { R: { ...at(110, 593), k }, headTilt: 14 * k });
    }
  },
  tiptoe: {
    length: 3.8, once: true, face: { mimi: "smile" },
    draw: (t, me) => {
      const k = hold(t, 3.8, 0.6, 0.6);
      return on(me.stance(t, me), { headTurn: 0.32 * wave(t, 0.42) * k, headTilt: 8 * wave(t, 0.42) * k, y: -16 * k });
    }
  },
  deerhop: {
    length: 3.4, once: true, face: { mimi: "joy" },
    draw: (t, me) => {
      const k = hold(t, 3.4, 0.6, 0.6);
      return on(me.stance(t, me), { arms: { ...at(180, 336), k }, y: -54 * beats(t, 0.8, 2.6, 3) });
    }
  },
  idolstep: {
    length: 6, once: true, face: { mimi: "beam" },
    wink: (t) => hold(t - 2.16, 0.58, 0.12, 0.16),
    draw: (t, me) => {
      const k = hold(t, 6, 0.6, 0.6);
      return on(me.stance(t, me), { hipX: 32 * wave(t, 1) * k, arms: { ...at(175, 674 + 85 * wave(t, 1)), k }, y: -26 * beats(t, 0.5, 5.5, 10) });
    }
  },
  ribbonshow: {
    length: 3.6, once: true, face: { mimi: "beam" },
    wink: (t) => hold(t - 2.17, 0.58, 0.12, 0.16),
    draw: (t, me) => {
      const k = hold(t, 3.6, 0.6, 0.6);
      return on(me.stance(t, me), { arms: { ...at(320, 1080), k }, turn: 0.52 * wave(t, 0.36) * k });
    }
  },
  cheerup: {
    length: 2.8, once: true, face: { mimi: "joy" },
    draw: (t, me) => {
      const k = hold(t, 2.8, 0.6, 0.6);
      return on(me.stance(t, me), { L: { ...at(117, 765 + 78 * wave(t, 1)), k }, R: { ...at(117, 765 - 78 * wave(t, 1)), k }, y: -24 * beats(t, 0.4, 2.4, 4) });
    }
  },
  sitPlay: {
    length: 6, once: true, face: { mimi: "soft" },
    draw: (t, me) => {
      const k = hold(t, 6, 0.6, 0.6);
      return on(me.stance(t, me), { hipY: 350 * k, kneel: k, headTilt: 9 * wave(t, 0.45) * k, arms: { ...at(85, 910), k } });
    }
  }
} satisfies Record<string, Motion>;
