import { type Held, hold, inner, mix, type Motion, on, outer, type Prop, type Self, sideOf } from "./making";
import { type ArmKey, clamp, curve, smooth, wave } from "./pose";

type Hand = Partial<Record<ArmKey, number>>;

/** A hand at (x, y): outwards from the middle, and in front of the face unless told otherwise. */
export const at = (x: number, y: number, z = 1): Hand => ({ k: 1, a: 16, x, y, z });
/** On her hip, elbow out. */
export const HIP: Hand = { k: 0, a: 56, e: -106, w: -10 };
/** In the pocket of her skirt. */
export const POCKET: Hand = { k: 0, a: 25, e: -31, w: 2 };
/** The leg on the side of her friend, or the other one. */
const near = (me: Self): "l" | "r" => (sideOf(me) > 0 ? "r" : "l");
const far = (me: Self): "l" | "r" => (sideOf(me) > 0 ? "l" : "r");
/** Something that lies in both hands, or in one, and grows out of nowhere in `rise` seconds. */
export const carried = (what: Prop, size: number, place: (t: number, me: Self) => { x: number; y: number; turn?: number; over?: boolean }, length: number) => (t: number, me: Self): Held | null => {
  const k = hold(t, length, 0.4, 0.35);
  return k < 0.05 ? null : { what, size: size * (0.4 + 0.6 * k), ...place(t, me) };
};

/** Two bites of something good. */
export function snack(whole: Prop, bitten: Prop): Motion {
  const biting = (t: number) => curve(t, [[0.7, 0], [1, 1], [1.4, 0], [2.6, 0], [2.9, 1], [3.3, 0]]);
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
        arms: { k: 1, a: 16, x: 24 + 34 * k, y: 922 - (262 + 42 * bite) * k, z: k > 0.7 ? 1 : 0 }
      });
    },
    held: (t) => {
      const k = hold(t, 5.4, 0.45, 0.4);
      return k < 0.1 ? null : { what: t < 1 ? whole : bitten, x: 0, y: 900 - (270 + 42 * biting(t)) * k, size: 150 * (0.4 + 0.6 * k), over: k > 0.7 };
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
        L: at(-74, 792, 0),
        R: at(-66, 826, 0),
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
        [outer(me)]: { ...at(curve(t, [[0, 120], [0.42, 158], [0.8, 262], [1.2, 318], [2.1, 180]]), curve(t, [[0, 840], [0.42, 566], [0.8, 500], [1.2, 566], [2.1, 850]])), w: 24 * Math.max(0, toss) }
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
        [outer(me)]: at(184 + 15 * wave(t, 1.3), 652 + 15 * wave(t, 1.3, 0.25))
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
        [outer(me)]: at(196, 430),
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
      const up = curve(t, [[0.08, 0], [0.4, 1], [1.1, 0.8], [1.5, 0]]);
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
      const k = hold(t, 2.6, 0.16, 0.4);
      const w = wave(t, 4.2);
      return on(me.stance(t, me), {
        y: -14 * Math.abs(w) * k,
        lean: 2.2 * wave(t, 1.4) * k,
        headTurn: 0.7 * wave(t, 1.4) * k,
        headTilt: 5 * wave(t, 2.1) * k,
        gaze: 1 - k,
        L: { k: 0, a: 16 + (84 + 42 * w) * k, e: 26 * k - 20 * w * k, w: 26 * w * k, z: 0 },
        R: { k: 0, a: 16 + (84 - 42 * w) * k, e: 26 * k + 20 * w * k, w: -26 * w * k, z: 0 },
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
      const k = hold(t, 2.3, 0.2, 0.4);
      const w = wave(t, 3);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        lean: -4.4 * s * k,
        hipX: 14 * s * k,
        headTurn: 0.55 * wave(t, 1.9) * k,
        headNod: -0.12 * k,
        squash: 0.02 * k,
        gaze: 1 - k,
        arms: at(92 + 50 * w, 706 - 14 * Math.abs(w)),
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
      return on(me.stance(t, me), {
        hipY: 34 * k,
        squash: 0.02 * k,
        headNod: 0.36 * k - 0.2 * peep,
        headTilt: 4.5 * shake * k,
        gaze: 1 - k,
        arms: at(94 + 20 * peep, 452 + 88 * peep),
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
        [outer(me)]: at(150 + 7 * wave(t, 3.4), 548 + 5 * wave(t, 3.4, 0.2), k > 0.4 ? -1 : 0)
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
        arms: at(112, 566),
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
      return on(me.stance(t, me), { y: -30 * hop * k, headTilt: 7 * s * k, bend: -3 * s * k, hipX: 10 * s * k, gaze: 0.6, L: { k: 0, a: 16 + 104 * k, e: 40 * k, w: (18 + 22 * s) * k, z: 1 }, R: { k: 0, a: 16 + 104 * k, e: 40 * k, w: (18 - 22 * s) * k, z: 1 } });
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
        [inner(me)]: at(286, 742 + 6 * wave(t, 0.6)),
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
        [inner(me)]: at(10, 880, k > 0.35 ? -1 : 0)
      });
    }
  },

  /** Her head on her friend's shoulder. */
  nestle: {
    length: 4.8,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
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
    front: () => true,
    length: 3.2,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 3.2, 0.45, 0.45);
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
        // The neck of the guitar is always on the left of the picture.
        L: at(curve(t, [[0, 176], [0.6, 176], [0.72, 200], [1.25, 200], [1.36, 146], [1.9, 146], [2.02, 188], [2.6, 176]]), 800, 0),
        R: at(158, 872 + 30 * wave(t, 1 / 0.65), 0),
        l: { x: 10, t: 6 },
        r: { x: 14, y: -9 * beat, t: 18 * beat }
      });
    },
    held: () => ({ what: "guitar", x: 6, y: 850, size: 590, turn: 11 })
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
      return on(me.stance(t, me), {
        headNod: 0.42 * k,
        headTilt: 4 * s * k,
        gaze: 0,
        [outer(me)]: at(52, 744),
        [inner(me)]: at(8 + 9 * wave(t, 2.3), 728 + 7 * wave(t, 4.6))
      });
    },
    held: carried("phone", 178, (_, me) => ({ x: -26 * sideOf(me), y: 696, turn: -5 * sideOf(me) }), 4.4)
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
        [outer(me)]: at(304, 452),
        [inner(me)]: at(188, 520),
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
        [outer(me)]: at(curve(t, [[0, 120], [0.5, 128], [0.85, 300], [1.5, 170], [2.9, 200], [3.4, 246], [4.4, 180]]), curve(t, [[0, 850], [0.5, 520], [0.85, 610], [1.5, 860], [2.9, 760], [3.4, 610], [4.4, 800]]))
      });
    },
    held: (t, me) => {
      const s = sideOf(me);
      const u = clamp((t - 0.85) / 2.55);
      if (t < 0.12 || t > 4.6) return null;
      // Before and after the flight it is in her hand.
      const x = t < 0.85 ? curve(t, [[0, 120], [0.5, 136], [0.85, 310]]) : t > 3.4 ? curve(t, [[3.4, 256], [4.4, 190]]) : 310 - 54 * u + 215 * Math.sin(u * Math.PI);
      const y = t < 0.85 ? curve(t, [[0, 830], [0.5, 490], [0.85, 590]]) : t > 3.4 ? curve(t, [[3.4, 590], [4.4, 780]]) : 590 - 330 * Math.sin(u * Math.PI * 1.5) * (1 - 0.35 * u) - 120 * u * (1 - u);
      return { what: "boomerang", x: -s * x, y, size: 190 * hold(t, 4.8, 0.45, 0.4), turn: -s * (1800 * u + 30), over: true };
    }
  },

  /** All the stars, for one small room. */
  lamp: {
    length: 5,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 5, 0.5, 0.5);
      const up = curve(t, [[1.3, 0], [2, 1], [3.9, 1], [4.6, 0]]);
      return on(me.stance(t, me), {
        headNod: (0.32 - 0.72 * up) * k,
        headTilt: 5 * wave(t, 0.22) * k,
        headTurn: 0.4 * wave(t, 0.2, 0.8) * up,
        gaze: 1 - k,
        breath: 0.5 + 0.5 * wave(t, 0.2),
        arms: at(70, 822 - 16 * up, 0)
      });
    },
    held: carried("lamp", 250, (t) => ({ x: 0, y: 752 - 16 * curve(t, [[1.3, 0], [2, 1], [3.9, 1], [4.6, 0]]) }), 5)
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
        [outer(me)]: at(curve(t, [[0.4, 60], [1.3, 330], [2.2, 330], [2.9, 4], [4.6, 40]]), curve(t, [[0.4, 780], [1.3, 520], [2.2, 540], [2.9, 760], [4.6, 860]]), 0)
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
        [outer(me)]: at(166 - 34 * close, 730 - 40 * close)
      });
    },
    held: carried("blossom", 250, (t, me) => {
      const close = curve(t, [[1, 0], [1.6, 1], [2.6, 1], [3.2, 0]]);
      // The twig in the picture grows up to the right.
      return { x: -sideOf(me) * (206 - 44 * close), y: 640 - 46 * close, turn: sideOf(me) > 0 ? -62 : 6, over: true };
    }, 4.4)
  },

  doughnut: snack("doughnut", "doughnut"),
  cupcake: snack("cupcake", "cupcake")
} satisfies Record<string, Motion>;
