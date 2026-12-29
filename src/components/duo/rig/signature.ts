import { type Held, hold, inner, mix, type Motion, on, outer, type Prop, type Self, sideOf } from "./making";
import { type ArmKey, clamp, curve, smooth, wave } from "./pose";
import { lampGrip } from "./puppetMotion.mjs";
import { isTheatre } from "./skin";

type Hand = Partial<Record<ArmKey, number>>;

function lampAt(t: number) {
  const up = curve(t, [[1.3, 0], [2, 1], [3.9, 1], [4.6, 0]]);
  return { up, y: 842 - 38 * up };
}

/** A hand at (x, y): outwards from the middle, and in front of the face unless told otherwise. */
export const at = (x: number, y: number, z = 1): Hand => ({ k: 1, a: 16, x, y, z });
/** Cuff position and hand angle from horizontal, positive down. */
export const cradle = (x: number, y: number, w = 0, z = 0): Hand => ({ k: 0, a: 11, e: -6, w, z, cradle: 1, x, y });
/** On her hip, elbow out. */
export const HIP: Hand = { k: 0, a: 56, e: -106, w: -10 };
/** In the pocket of her skirt. */
export const POCKET: Hand = { k: 0, a: 25, e: -31, w: 2 };
/** The leg on the side of her friend, or the other one. */
const near = (me: Self): "l" | "r" => (sideOf(me) > 0 ? "r" : "l");
const far = (me: Self): "l" | "r" => (sideOf(me) > 0 ? "l" : "r");

/** Keep the timing of a partner cue, but play to the viewer when alone. */
export function solo(t: number, me: Self, length: number, cue: "hug" | "nestle" | "stroke" | "tug" | "hold" | "peek" | "tease") {
  const k = hold(t, length, .55, .56);
  const shy = cue === "tease" || cue === "peek";
  const close = cue === "hug" || cue === "nestle";
  const beat = wave(t, .58) * k;
  const x = close ? -56 : 22;
  const y = close ? 764 : cue === "tug" ? 801 + 10 * beat : 895;
  return on(me.stance(t, me), {
    lean: 0, bend: 0, headTurn: 0, gaze: 1,
    headTilt: (shy ? 9 : 4) * k + 2 * beat, headNod: (cue === "nestle" ? .45 : .12) * k,
    L: at(x, y, 0), R: shy || cue === "stroke" ? { ...at(124, 574 + 7 * beat), outside: 1 } : at(x, y + (close ? 46 : 18), 0)
  });
}

/** Something that lies in both hands, or in one, and grows out of nowhere in `rise` seconds. */
export const carried = (what: Prop, size: number, place: (t: number, me: Self) => { x: number; y: number; turn?: number; over?: boolean }, length: number) => (t: number, me: Self): Held | null => {
  const k = hold(t, length, 0.4, 0.35);
  return k < 0.05 ? null : { what, size: size * (0.4 + 0.6 * k), ...place(t, me) };
};

/** Two bites of something good. */
export function snack(whole: Prop, bitten: Prop): Motion {
  const biting = (t: number) => curve(t, [[0.7, 0], [1, 1], [1.4, 0], [2.6, 0], [2.9, 1], [3.3, 0]]);
  const lift = (me: Self) => me.art === "yu" ? 169 : me.art === "mahoro2d" || me.art === "himari" ? 143 : 157;
  return {
    length: 5.4,
    once: true,
    face: { mimi: "joy", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 5.4, 0.45, 0.4);
      const bite = biting(t);
      const chew = (smooth((t - 1.3) * 4) * smooth((2.5 - t) * 4) + smooth((t - 3.2) * 4) * smooth((4.8 - t) * 4)) * wave(t, 3.1);
      return on(me.stance(t, me), {
        headNod: (0.12 + 0.26 * bite + 0.09 * chew) * k,
        headTilt: 3 * wave(t, 0.5) * k,
        hipY: 5 * chew,
        gaze: 1 - 0.7 * k,
        arms: cradle(80, 947 - (136 + lift(me) * bite) * k, -50 - 13 * bite, 1)
      });
    },
    held: (t, me) => {
      const k = hold(t, 5.4, 0.45, 0.4);
      return k < 0.1 ? null : { what: t < 1 ? whole : bitten, x: 0, y: 900 - (146 + lift(me) * biting(t)) * k, size: 150 * (0.4 + 0.6 * k), over: k > 0.7 };
    }
  };
}

/** Movements that say who she is; `manners.ts` knows whose they are. */
export const OWN = {
  /** Arms folded, eyes elsewhere, and a foot that gives her away. */
  fold: {
    length: 3.8,
    once: true,
    face: { mimi: "pout", sheena: "calm" },
    draw: (t, me) => {
      const k = hold(t, 3.8, 0.4, 0.45);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        headTurn: -0.5 * s * k,
        headTilt: -3 * s * k,
        headNod: -0.14 * k,
        gaze: 1 - 0.8 * k,
        bend: -1.6 * s * k,
        L: cradle(-34, 782 + 3 * k, -12),
        R: cradle(-19, 844 - 3 * k, -17),
        [far(me)]: { t: 16 * Math.max(0, wave(t, 1.5)) * k, y: -7 * Math.max(0, wave(t, 1.5)) * k }
      });
    }
  },

  /** Long hair, over the shoulder, once and for all. */
  flip: {
    length: 2.3,
    once: true,
    face: { mimi: "beam", sheena: "beam" },
    draw: (t, me) => {
      const s = sideOf(me);
      const toss = curve(t, [[0, 0], [0.45, -1], [0.85, 1], [1.7, 0.6], [2.3, 0]]);
      return on(me.stance(t, me), {
        headTurn: 0.42 * s * toss,
        headTilt: 7 * s * toss,
        headNod: -0.3 * Math.max(0, toss),
        hipX: -12 * s * hold(t, 2.3),
        gaze: 0.4,
        [outer(me)]: {
          k: 0, z: 1, a: curve(t, [[0, 13], [0.44, 46], [0.96, 75], [1.35, 71], [2.2, 13]]),
          e: curve(t, [[0, -9], [0.44, 107], [0.88, 80], [1.45, 49], [2.2, -9]]), w: 9 * toss
        }
      });
    }
  },

  /** A finger in her hair, round and round. */
  curl: {
    length: 3.4,
    once: true,
    face: { mimi: "calm", sheena: "calm" },
    draw: (t, me) => {
      const k = hold(t, 3.4, 0.4, 0.45);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        headTilt: 6 * s * k,
        headTurn: -0.28 * s * k,
        gaze: 1 - 0.6 * k,
        [outer(me)]: { ...at(184 + 15 * wave(t, 1.3), 652 + 15 * wave(t, 1.3, 0.25)), outside: 1 }
      });
    }
  },

  /** Hand at her eye, hip out, one foot up: for the camera. */
  peace: {
    length: 2.6,
    once: true,
    face: { mimi: "beam", sheena: "beam" },
    draw: (t, me) => {
      const k = hold(t, 2.6, 0.32, 0.4);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        y: curve(t, [[0, 0], [0.2, -66], [0.42, 0]]),
        squash: curve(t, [[0.36, 0], [0.46, 0.05], [0.7, 0]]),
        hipX: -18 * s * k,
        tilt: -3.4 * s * k,
        bend: 6 * s * k,
        headTilt: 9 * s * k + 1.4 * wave(t, 1.6) * k,
        gaze: 1 - 0.7 * k,
        [outer(me)]: { ...at(196, 430), outside: 1 },
        [inner(me)]: { ...HIP, z: 0 },
        [near(me)]: { y: -58 * k, x: 24 * k, t: 26 * k }
      });
    }
  },

  /** Once around, as far as someone on paper can. */
  twirl: {
    length: 2.8,
    once: true,
    face: { mimi: "joy", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 2.8, 0.25, 0.5);
      const round = curve(t, [[0, 0], [0.28, 1], [0.62, -1], [0.96, 1], [1.3, -0.7], [1.75, 0]]);
      const up = curve(t, [[.08, 0], [.48, 1], [1.1, .8], [1.55, 0]]);
      return on(me.stance(t, me), {
        y: -46 * up * (0.75 + 0.25 * Math.abs(wave(t, 1.5))),
        turn: round,
        headTurn: round * 0.9,
        lean: 2.6 * round * up,
        skirt: 0.34 * up,
        hipY: curve(t, [[1.35, 0], [1.6, 34], [2.1, 0]]),
        headNod: -0.15 * up,
        gaze: 1 - k,
        arms: { k: 0, a: 16 + 62 * up + 24 * k, e: -14 * (1 - up) * k + 12 * up, w: 20 * k, z: 0 },
        [far(me)]: { y: -62 * up, x: 12 * up, t: 20 * up }
      });
    }
  },

  /** All the air goes out of her. */
  sigh: {
    length: 3,
    once: true,
    face: { mimi: "worried", sheena: "calm" },
    draw: (t, me) => {
      const drop = curve(t, [[0, 0], [0.65, -0.35], [1.25, 1], [2.1, 1], [2.9, 0]]);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        squash: 0.032 * drop,
        hipY: 20 * Math.max(0, drop),
        headNod: 0.62 * drop,
        headY: 16 * Math.max(0, drop),
        headTilt: 3 * s * drop,
        breath: 0.5 - 0.5 * drop,
        gaze: 1 - Math.max(0, drop),
        arms: { k: 0, a: 12 - 5 * drop, e: 8 * drop, w: -8 * drop, z: 0 }
      });
    }
  },

  /** Everything at once and nothing in order. */
  panic: {
    length: 2.6,
    once: true,
    face: { mimi: "worried", sheena: "surprise" },
    draw: (t, me) => {
      const k = hold(t, 2.6, .55, .58);
      const w = wave(t, 2.65);
      return on(me.stance(t, me), {
        y: -9 * w * w * k,
        lean: 1.4 * wave(t, 1.32) * k,
        headTurn: .52 * wave(t, 1.32) * k,
        headTilt: 4 * wave(t, 1.75) * k,
        gaze: 1 - k,
        L: { k: 0, a: 16 + (65 + 19 * w) * k, e: (25 - 15 * w) * k, w: 14 * w * k, z: 0 },
        R: { k: 0, a: 16 + (65 - 19 * w) * k, e: (25 + 15 * w) * k, w: -14 * w * k, z: 0 },
        l: { y: -44 * Math.max(0, w) * k, x: 8 * k },
        r: { y: -44 * Math.max(0, -w) * k, x: 8 * k }
      });
    }
  },

  /** ムリムリムリ. */
  nope: {
    length: 2.3,
    once: true,
    face: { mimi: "worried", sheena: "worried" },
    draw: (t, me) => {
      const k = hold(t, 2.3, .44, .48);
      const w = wave(t, 2.35) * k;
      const s = sideOf(me);
      return on(me.stance(t, me), {
        lean: -4.4 * s * k,
        hipX: 14 * s * k,
        headTurn: 0.55 * wave(t, 1.9) * k,
        headNod: -0.12 * k,
        squash: 0.02 * k,
        gaze: 1 - k,
        arms: { ...cradle(164 + 27 * w, 692 - 11 * w * w, -78 + 16 * w, 1), outside: 1 },
        legs: { x: -6 * k, t: -12 * k }
      });
    }
  },

  /** Behind both hands; after a while she looks whether it is over. */
  hide: {
    length: 3.8,
    once: true,
    face: { mimi: "shy", sheena: "shy" },
    draw: (t, me) => {
      const k = hold(t, 3.8, 0.3, 0.45);
      const peep = curve(t, [[1.7, 0], [2.1, 1], [2.9, 1], [3.1, 0.2]]);
      const shake = wave(t, 1.6) * (1 - peep);
      const lift = isTheatre(me.art) ? 28 : 0;
      return on(me.stance(t, me), {
        hipY: 34 * k,
        squash: 0.02 * k,
        headNod: 0.36 * k - 0.2 * peep,
        headTilt: 4.5 * shake * k,
        gaze: 1 - k,
        arms: { ...at(76 + 34 * peep, 535 - lift + 39 * peep), outside: 1 },
        legs: { x: -8 * k, t: -16 * k }
      });
    }
  },

  /** Fingertips against each other; a look at her friend, and quickly away again. */
  fidget: {
    length: 4.2,
    once: true,
    face: { mimi: "shy", sheena: "shy" },
    draw: (t, me) => {
      const k = hold(t, 4.2, 0.4, 0.45);
      const s = sideOf(me);
      const tap = 13 * (0.5 + 0.5 * wave(t, 1.7));
      const glance = curve(t, [[0.7, -0.35], [1.2, 0.6], [1.9, 0.6], [2.08, -0.65], [3.7, -0.4]]);
      return on(me.stance(t, me), {
        headTurn: glance * s * k,
        headNod: 0.3 * k,
        headTilt: 3 * glance * s * k,
        hipX: 7 * wave(t, 0.5) * k,
        gaze: 1 - k,
        arms: at(15 + tap, 746, 0),
        legs: { x: -10 * k, t: -18 * k }
      });
    }
  },

  /** Scratching the back of her neck, as if the ceiling were interesting. */
  scratch: {
    length: 2.7,
    once: true,
    face: { mimi: "shy", sheena: "shy" },
    draw: (t, me) => {
      const k = hold(t, 2.7, 0.35, 0.4);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        headTilt: -7 * s * k,
        headTurn: -0.45 * s * k,
        headNod: 0.12 * k,
        gaze: 1 - k,
        bend: -2 * s * k,
        [outer(me)]: { ...at(150 + 7 * wave(t, 3.4), 548 + 5 * wave(t, 3.4, 0.2), k > .15 ? -1 : 0), outside: 1 }
      });
    }
  },

  /** Her head gets heavy, and heavier. */
  doze: {
    length: 3.6,
    once: true,
    face: { mimi: "asleep", sheena: "asleep" },
    draw: (t, me) => {
      const sink = curve(t, [[0, 0], [1.1, 0.5], [1.4, 0.35], [3.1, 1], [3.6, 1.05]]);
      const s = sideOf(me);
      return on(me.stance(t, me), { lean: 3.6 * s * sink, bend: 4 * s * sink, headTilt: 10 * s * sink, headNod: 0.8 * sink, headY: 14 * sink, hipY: 10 * sink, gaze: 0 });
    }
  },

  /** A finger on her lips: this stays between us. */
  hush: {
    length: 2.7,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 2.7, 0.35, 0.4);
      const s = sideOf(me);
      return on(me.stance(t, me), { lean: 2.4 * s * k, bend: 3 * s * k, headTilt: 6 * s * k, headNod: 0.14 * k, headY: 8 * k, gaze: 1 - 0.3 * k, [outer(me)]: at(18, 590) });
    }
  },

  /** Listening with her whole face in her hands. */
  dote: {
    length: 3.8,
    once: true,
    face: { mimi: "beam", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 3.8, 0.4, 0.45);
      const s = wave(t, 0.62);
      return on(me.stance(t, me), {
        hipX: 14 * s * k,
        bend: -4 * s * k,
        headTilt: 7 * wave(t, 0.62, -0.1) * k,
        headTurn: 0.35 * (me.to || 0) * k,
        headNod: 0.08 * k,
        headY: 8 * k,
        gaze: 0.4,
        arms: { ...cradle(139 + 4 * s, 593 + 4 * s, -78, 1), outside: 1 },
        l: { y: -24 * Math.max(0, s) * k, t: 18 * Math.max(0, s) * k },
        r: { y: -24 * Math.max(0, -s) * k, t: 18 * Math.max(0, -s) * k }
      });
    }
  },

  /** よしっ: both fists in front of her chest. */
  fists: {
    length: 1.8,
    once: true,
    face: { mimi: "joy", sheena: "beam" },
    draw: (t, me) => {
      const k = hold(t, 1.8, 0.2, 0.35);
      const beat = Math.abs(Math.sin(t * Math.PI * 1.9));
      return on(me.stance(t, me), {
        y: -52 * mix(me, 0.5, 1) * beat * k,
        hipY: 20 * (1 - beat) * k,
        squash: (0.03 - 0.05 * beat) * k,
        headNod: (0.2 - 0.3 * beat) * k,
        gaze: 0.6,
        arms: at(78 - 10 * beat, 726 - 34 * beat, 0),
        legs: { x: 6 * beat * k }
      });
    }
  },

  /** A deer has antlers, and hands will do. */
  antlers: {
    length: 2.8,
    once: true,
    face: { mimi: "beam", sheena: "beam" },
    draw: (t, me) => {
      const k = hold(t, 2.8, 0.35, 0.45);
      const s = wave(t, 0.9);
      const hop = Math.max(0, wave(t, 0.9, 0.1)) ** 2;
      const hand = (side: number) => ({ ...cradle(221 + 8 * side * s, 401 - 11 * side * s, -88 + side * 13 * s, 1), outside: 1 });
      return on(me.stance(t, me), {
        y: -30 * hop * k, headTilt: 7 * s * k, bend: -3 * s * k, hipX: 10 * s * k, gaze: 0.6,
        L: hand(-1), R: hand(1)
      });
    }
  },

  /** Down on one knee, almost: a hand for her friend, the other on her heart. */
  offer: {
    length: 3.8,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 3.8, 0.5, 0.5);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        lean: 3 * s * k,
        hipY: 44 * k,
        headNod: 0.26 * k,
        headTilt: 5 * s * k,
        headTurn: 0.45 * s * k,
        gaze: 1 - k,
        [outer(me)]: at(-6, 764, 0),
        [inner(me)]: { ...at(286, 742 + 6 * wave(t, 0.6)), outside: 1 },
        [far(me)]: { x: 34 * k, t: 18 * k }
      });
    },
    held: carried("rose", 230, (t, me) => ({ x: sideOf(me) * 296, y: 650 + 6 * wave(t, 0.6), turn: 12 * sideOf(me), over: true }), 3.8)
  },

  curtsy: {
    length: 2.5,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      const k = curve(t, [[0, 0], [0.55, 1], [1.4, 1], [2.3, 0]]);
      return on(me.stance(t, me), {
        hipY: 58 * k,
        headNod: 0.6 * k,
        headTilt: 4 * sideOf(me) * k,
        headY: 18 * k,
        skirt: 0.14 * k,
        gaze: 1 - k,
        arms: { k: 0, a: 16 + 32 * k, e: -10 * k, w: 26 * k, z: 0 },
        [far(me)]: { x: -34 * k, y: -26 * k, t: 24 * k }
      });
    }
  },

  /** Very close, just to see what happens. */
  tease: {
    eyes: (me) => [me.to * 0.9, 0.1],
    length: 3.2,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      if (!me.to) return solo(t, me, 3.2, "tease");
      const k = curve(t, [[0, 0], [0.7, 1], [2.4, 1], [3.1, 0]]);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        lean: 7 * s * k,
        bend: 6 * s * k,
        hipX: -16 * s * k,
        headTilt: (9 + 2 * wave(t, 0.5)) * s * k,
        headTurn: 0.5 * s * k,
        gaze: 1 - k,
        [outer(me)]: at(34, 612),
        [inner(me)]: { k: 0, a: 13 + 7 * k, e: -29 * k, w: -6 * k, z: k > .18 ? -1 : 0 }
      });
    }
  },

  /** Her head on her friend's shoulder. */
  nestle: {
    length: 4.8,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      if (!me.to) return solo(t, me, 4.8, "nestle");
      const k = hold(t, 4.8, 0.7, 0.6);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        x: 14 * s * k,
        lean: 5 * s * k + 0.8 * wave(t, 0.3),
        bend: 5 * s * k,
        headTilt: 15 * s * k,
        headNod: 0.2 * k,
        headX: 10 * s * k,
        gaze: 1 - k,
        breath: 0.5 + 0.5 * wave(t, 0.24),
        [inner(me)]: { k: 0, a: 30, e: 6, z: -1 },
        [outer(me)]: at(-60, 830, 0)
      });
    }
  },

  /** よしよし: a hand on her friend's head. */
  stroke: {
    eyes: (me) => [me.to * 0.9, 0],
    front: (me) => !!me.to,
    length: 3.2,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      if (!me.to) return solo(t, me, 3.2, "stroke");
      const k = hold(t, 3.2, .62, .64);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        y: -12 * k,
        lean: 2 * s * k,
        headTurn: 0.4 * s * k,
        headTilt: 4 * s * k,
        gaze: 1 - k,
        [inner(me)]: { k: 0, a: 16 + (108 + 9 * wave(t, 1.25)) * k, e: 4 * k, w: -16 * k + 10 * wave(t, 1.25, 0.1) * k, z: 1 }
      });
    }
  },

  /** Come on, come on. */
  tug: {
    eyes: (me) => [me.to * 0.8, 0],
    length: 2.4,
    once: true,
    face: { mimi: "joy", sheena: "beam" },
    draw: (t, me) => {
      if (!me.to) return solo(t, me, 2.4, "tug");
      const k = hold(t, 2.4, 0.25, 0.4);
      const s = sideOf(me);
      const pull = Math.max(0, wave(t, 1.35));
      return on(me.stance(t, me), {
        lean: (-3 - 7 * pull) * s * k,
        hipX: -10 * s * pull * k,
        hipY: 16 * pull * k,
        y: -16 * (1 - pull) * k,
        headTurn: 0.45 * s * k,
        headTilt: -5 * s * pull * k,
        gaze: 1 - k,
        [inner(me)]: { k: 0, a: 16 + (52 + 10 * pull) * k, e: (12 - 16 * pull) * k, z: 0 },
        [outer(me)]: { k: 0, a: 16 + 34 * k, e: -30 * k, z: 0 },
        [far(me)]: { x: 20 * k, y: -22 * (1 - pull) * k, t: 14 * k }
      });
    }
  },

  // --- with something in their hands -----------------------------------------------------------

  /** Four bars of the song she is writing. */
  guitar: {
    length: 2.6,
    rounds: 2,
    face: { mimi: "sing", sheena: "sing" },
    draw: (t, me) => {
      const beat = Math.abs(Math.sin((t * Math.PI) / 0.65));
      const slow = wave(t, 1 / 2.6);
      return on(me.stance(t, me), {
        hipX: 9 * slow,
        bend: -2.6 * slow,
        hipY: 7 * beat,
        headNod: 0.16 + 0.12 * beat,
        headTilt: -5 + 4 * slow,
        headTurn: -0.18,
        gaze: 0.2,
        instrument: 1,
        L: cradle(curve(t, [[0, 154], [0.6, 154], [0.8, 171], [1.21, 171], [1.49, 129], [1.88, 129], [2.09, 163], [2.6, 154]]), 849, 17, 1),
        R: cradle(148, 891 + 21 * wave(t, 1 / 0.65), 36, 1),
        l: { x: 10, t: 6 },
        r: { x: 14, y: -9 * beat, t: 18 * beat }
      });
    },
    held: () => ({ what: "guitar", x: 6, y: 884, size: 560, turn: 11 })
  },

  /** A song with a microphone, and one hand for the last row. */
  mic: {
    length: 5.2,
    once: true,
    face: { mimi: "sing", sheena: "sing" },
    draw: (t, me) => {
      const k = hold(t, 5.2, 0.4, 0.5);
      const s = sideOf(me);
      const sway = wave(t, 1 / 2.6);
      const reach = curve(t, [[0.6, 0], [1.6, 1], [2.4, 0.2], [3.4, 1.1], [4.6, 0]]);
      return on(me.stance(t, me), {
        hipX: 16 * sway * k,
        bend: -4 * sway * k,
        headTilt: (5 * wave(t, 1 / 2.6, -0.1) - 3 * s) * k,
        headNod: -0.12 * reach * k,
        gaze: 0.5,
        [outer(me)]: at(74, 640),
        [inner(me)]: { k: 0, a: 20 + 66 * reach * k, e: 8 + 14 * reach, w: 12 * reach, z: 0 }
      });
    },
    // The microphone in the picture points up to the right.
    held: carried("mic", 178, (_, me) => ({ x: -58 * sideOf(me), y: 604, turn: sideOf(me) > 0 ? 6 : -64, over: true }), 5.2)
  },

  /** Who is writing, and what does one answer to that. */
  phone: {
    eyes: () => [0, 0.9],
    length: 4.4,
    once: true,
    face: { mimi: "ponder", sheena: "calm" },
    draw: (t, me) => {
      const k = hold(t, 4.4, 0.4, 0.45);
      const s = sideOf(me);
      const swipe = curve(t, [[0, 0], [0.9, 0], [1.22, 1], [1.9, 0], [2.42, 0], [2.68, 1], [3.28, 0]]);
      const check = hold(t - 1.58, 0.78, 0.28, 0.33);
      return on(me.stance(t, me), {
        headNod: 0.4 * k - 0.23 * check,
        headTilt: (3 + 3 * swipe) * s * k,
        headTurn: -0.23 * check * s,
        gaze: 0,
        [outer(me)]: cradle(87, 832 - 12 * check - 7 * swipe, -42),
        [inner(me)]: cradle(75 - 16 * swipe, 806 - 36 * swipe - 12 * check, -28 - 9 * swipe)
      });
    },
    held: carried("phone", 160, (t, me) => ({ x: -5 * sideOf(me), y: 755 - 12 * hold(t - 1.58, 0.78, 0.28, 0.33), turn: -4 * sideOf(me) }), 4.4)
  },

  selfie: {
    length: 3.2,
    once: true,
    face: { mimi: "soft", sheena: "beam" },
    draw: (t, me) => {
      const k = hold(t, 3.2, 0.4, 0.4);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        lean: 3.4 * s * k,
        hipX: -14 * s * k,
        headTilt: 10 * s * k,
        headTurn: -0.34 * s * k,
        headNod: -0.22 * k,
        gaze: 0,
        [outer(me)]: { ...at(304, 452), outside: 1 },
        [inner(me)]: { ...at(188, 520), outside: 1 },
        [near(me)]: { y: -40 * k, x: 16 * k, t: 20 * k }
      });
    },
    held: carried("phone", 184, (_, me) => ({ x: -330 * sideOf(me), y: 396, turn: -12 * sideOf(me), over: true }), 3.2)
  },

  /** Leaning into the curves helps. It really does. */
  game: {
    eyes: () => [0, 0.9],
    length: 4.6,
    once: true,
    face: { mimi: "pout", sheena: "ponder" },
    draw: (t, me) => {
      const k = hold(t, 4.6, 0.35, 0.4);
      const tilt = curve(t, [[0.4, 0], [1, 1], [1.7, -1], [2.5, 0.9], [3.1, -0.9], [3.8, 0]]);
      const jitter = wave(t, 6.5);
      return on(me.stance(t, me), {
        lean: 5 * tilt * k,
        bend: 4 * tilt * k,
        headTilt: 7 * tilt * k,
        headNod: 0.34 * k,
        hipY: 12 * k,
        gaze: 0,
        L: at(150, 806 + 3 * jitter, 0),
        R: at(150, 806 - 3 * jitter, 0),
        legs: { x: 6 * k }
      });
    },
    held: carried("gamepad", 300, (t) => ({ x: 0, y: 776, turn: 9 * curve(t, [[0.4, 0], [1, 1], [1.7, -1], [2.5, 0.9], [3.1, -0.9], [3.8, 0]]) }), 4.6)
  },

  /** Nobody is supposed to see this. */
  bear: {
    length: 4.6,
    once: true,
    face: { mimi: "soft", sheena: "shy" },
    draw: (t, me) => {
      const k = hold(t, 4.6, 0.45, 0.45);
      const s = sideOf(me);
      const squeeze = curve(t, [[0.9, 0], [1.2, 1], [1.9, 0.4], [2.3, 1], [3, 0.4]]);
      return on(me.stance(t, me), {
        turn: -0.3 * s * k,
        headTurn: -0.3 * s * k,
        headNod: (0.24 + 0.12 * squeeze) * k,
        headTilt: 6 * s * k,
        gaze: 1 - k,
        arms: at(4 - 8 * squeeze, 838, 0)
      });
    },
    held: carried("bear", 330, () => ({ x: 0, y: 782 }), 4.6)
  },

  /** It does come back, most of the time. */
  boomerang: {
    length: 4.8,
    once: true,
    face: { mimi: "beam", sheena: "calm" },
    draw: (t, me) => {
      const s = sideOf(me);
      const away = curve(t, [[0.85, 0], [1.7, 1], [2.8, 0.8], [3.4, 0]]);
      const caught = curve(t, [[3.3, 0], [3.42, 1], [3.8, 0]]);
      return on(me.stance(t, me), {
        lean: s * curve(t, [[0, 0], [0.55, 3.5], [0.85, -5], [1.3, 0], [3.35, 0], [3.5, 3.5], [4, 0]]),
        hipY: 22 * caught,
        headTurn: -0.55 * s * away,
        headNod: -0.35 * away,
        headTilt: -4 * s * away,
        gaze: 1 - hold(t, 4.8),
        [outer(me)]: {
          k: 0, z: 1,
          a: curve(t, [[0, 15], [0.53, 38], [0.91, 96], [1.65, 16], [2.65, 23], [3.34, 71], [3.6, 47], [4.58, 14]]),
          e: curve(t, [[0, -16], [0.53, 77], [0.89, 12], [1.65, 0], [2.65, 14], [3.32, 30], [3.58, 67], [4.58, -15]])
        }
      });
    },
    held: (t, me) => {
      const s = sideOf(me);
      const u = clamp((t - 0.85) / 2.55);
      if (t < 0.12 || t > 4.6) return null;
      const arc = Math.sin(u * Math.PI);
      return {
        what: "boomerang", x: -s * (355 + 97 * arc), y: 938 - 476 * arc,
        size: 154 * hold(t, 4.8, 0.45, 0.4), turn: -s * (1800 * u + 30), over: true,
        toss: { hand: outer(me), free: smooth(u / 0.12) * smooth((1 - u) / 0.14) }
      };
    }
  },

  /** All the stars, for one small room. */
  lamp: {
    length: 5,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 5, 0.5, 0.5);
      const { up, y } = lampAt(t);
      return on(me.stance(t, me), {
        headNod: (0.32 - 0.72 * up) * k,
        headTilt: 5 * wave(t, 0.22) * k,
        headTurn: 0.4 * wave(t, 0.2, 0.8) * up,
        gaze: 1 - k,
        breath: 0.5 + 0.5 * wave(t, 0.2),
        hipX: 0, tilt: 0, bend: 0, turn: 0, lean: 0,
        arms: cradle(lampGrip.palmX + lampGrip.inset, y + lampGrip.below, 0, 1)
      });
    },
    held: (t) => t < 0.4 || t > 4.75 ? null : { what: "lamp", x: 0, y: lampAt(t).y, size: 2 * lampGrip.radius, fade: true }
  },

  /** The big scene of the play, for an audience of one. */
  act: {
    length: 4.8,
    once: true,
    face: { mimi: "beam", sheena: "beam" },
    draw: (t, me) => {
      const k = hold(t, 4.8, 0.4, 0.5);
      const s = sideOf(me);
      const line = curve(t, [[0.5, 0], [1.3, 1], [2.2, 1], [2.8, 0], [4.4, 0]]);
      return on(me.stance(t, me), {
        lean: -2.4 * s * line,
        headTurn: (0.4 * line - 0.2) * -s * k,
        headTilt: -5 * s * line,
        headNod: -0.3 * line + 0.24 * (1 - line) * k,
        gaze: 1 - k,
        [inner(me)]: at(70, 806, 0),
        [outer(me)]: {
          ...cradle(curve(t, [[.4, 114], [1.3, 254], [2.2, 242], [3.2, 134], [4.6, 115]]),
            curve(t, [[.4, 808], [1.3, 588], [2.2, 609], [3.2, 790], [4.6, 860]]), -46 - 42 * line, 1),
          outside: 1
        }
      });
    },
    held: carried("script", 214, (_, me) => ({ x: 76 * sideOf(me), y: 752, turn: 7 * sideOf(me) }), 4.8)
  },

  /** Written long ago, and never handed over. */
  letter: {
    length: 4.6,
    once: true,
    face: { mimi: "shy", sheena: "shy" },
    draw: (t, me) => {
      const k = hold(t, 4.6, 0.4, 0.5);
      const s = sideOf(me);
      const out = curve(t, [[1.4, 0], [1.9, 1], [2.7, 1], [2.95, 0]]);
      return on(me.stance(t, me), {
        headNod: (0.24 + 0.36 * out) * k,
        headTilt: 5 * s * (1 - out) * k,
        headTurn: 0.3 * s * out,
        lean: 2.4 * s * out,
        gaze: 1 - k,
        [inner(me)]: at(44 + 90 * out, 796 - 40 * out, 0),
        [outer(me)]: at(44 - 90 * out, 796 - 40 * out, 0),
        legs: { x: -8 * k, t: -14 * k }
      });
    },
    held: carried("letter", 224, (t, me) => {
      const out = curve(t, [[1.4, 0], [1.9, 1], [2.7, 1], [2.95, 0]]);
      return { x: 90 * sideOf(me) * out, y: 742 - 44 * out, turn: 4 * wave(t, 0.4) };
    }, 4.6)
  },

  /** The tree they first met under. */
  blossom: {
    length: 4.4,
    once: true,
    face: { mimi: "beam", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 4.4, 0.45, 0.5);
      const s = sideOf(me);
      const close = curve(t, [[1, 0], [1.6, 1], [2.6, 1], [3.2, 0]]);
      return on(me.stance(t, me), {
        headTilt: -(4 + 6 * close) * s * k,
        headTurn: -0.3 * s * k,
        headNod: 0.22 * close * k,
        gaze: 1 - k,
        breath: 0.4 + 0.6 * close,
        [outer(me)]: { ...cradle(266 - 16 * close, 765 - 45 * close, -62, 1), outside: 1 }
      });
    },
    held: carried("blossom", 250, (t, me) => {
      const close = curve(t, [[1, 0], [1.6, 1], [2.6, 1], [3.2, 0]]);
      // The twig in the picture grows up to the right.
      return { x: -sideOf(me) * (280 - 16 * close), y: 635 - 45 * close, turn: sideOf(me) > 0 ? -64 : -18, over: true };
    }, 4.4)
  },

  doughnut: snack("doughnut", "doughnut"),
  matcha: snack("matcha", "matcha_bitten"),
  cupcake: snack("cupcake", "cupcake")
} satisfies Record<string, Motion>;
