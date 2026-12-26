import { type Held, hold, inner, mix, type Motion, on, outer, type Prop, type Self, sideOf, type Timing } from "./making";
import { clamp, curve, type Sketch, smooth, wave } from "./pose";
import { OWN, snack } from "./signature";
import { SINGER } from "./singer";

export type { Held, Motion, Prop, Self, Timing };

/** Standing, for the first two: weight from one foot to the other, slow breath, a different habit for each. */
export function stand(t: number, { who }: Self): Sketch {
  if (who === "sheena") {
    const s = wave(t, 0.09);
    return {
      hipX: 10 * s,
      tilt: 1.8 * s,
      bend: -2.6 * s,
      headTilt: 1.6 * wave(t, 0.07, 0.2),
      breath: 0.5 + 0.5 * wave(t, 0.22),
      // Hands folded in front, as a well-behaved girl does.
      L: { k: 1, x: 24, y: 918 + 3 * wave(t, 0.22) },
      R: { k: 1, x: 10, y: 930 + 3 * wave(t, 0.22) },
      legs: { x: -4 }
    };
  }
  const s = wave(t, 0.14);
  const heels = Math.max(0, wave(t, 0.5)) * smooth(wave(t, 0.06) * 3 - 1);
  return {
    y: -16 * heels,
    hipX: 15 * s,
    tilt: 2.6 * s,
    bend: -3.6 * s,
    turn: 0.12 * wave(t, 0.1, 0.3),
    headTilt: 3 * wave(t, 0.11, 0.1),
    breath: 0.5 + 0.5 * wave(t, 0.27),
    L: { a: 17 + 5 * wave(t, 0.27) + 8 * heels, e: -10, w: 8 },
    R: { a: 17 + 5 * wave(t, 0.27, 0.1) + 8 * heels, e: -10, w: 8 },
    legs: { x: 2, t: 4 }
  };
}

/** One foot in a walk at phase 0..1: on the ground it goes back, in the air it comes forward. */
function foot(phase: number, reach: number, lift: number) {
  const p = phase - Math.floor(phase);
  if (p < 0.55) return { off: reach * (1 - (2 * p) / 0.55), up: 0 };
  const s = (p - 0.55) / 0.45;
  return { off: -reach + 2 * reach * smooth(s), up: Math.sin(s * Math.PI) * lift };
}

/** What tells people apart from behind: the way they walk. */
export interface Gait {
  /** Seconds and pixels for two steps. */
  length: number;
  stride: number;
  /** How far the feet go to the front, and how high. */
  reach: number;
  lift: number;
  bounce: number;
  /** Arms against the legs, in degrees; negative goes with them, as when someone is far too nervous. */
  swing?: number;
  hips?: number;
  lean?: number;
  /** The head: how far it sways, and how low she holds it. */
  sway?: number;
  nod?: number;
  /** What her arms do instead of swinging, and anything else. */
  carry?: (t: number, me: Self) => Sketch;
}

function pace(t: number, me: Self, { length, reach, lift, bounce, swing = mix(me, 19, 30), hips = 9, lean = 2.4, sway = 2.2, nod = 0, carry }: Gait): Sketch {
  const p = t / length;
  const near = foot(p, reach, lift);
  const far = foot(p + 0.5, reach, lift);
  const beat = Math.cos(p * Math.PI * 4);
  const step = Math.sin(p * Math.PI * 2);
  const arms = Math.sin(p * Math.PI * 2 + 0.5);
  const { dir } = me;
  const bent = 12 * Math.min(1, Math.abs(swing) / 19) * Math.sign(swing);
  const going: Sketch = {
    hipY: 12 + bounce * 0.5 * beat,
    y: -Math.max(0, -beat) * bounce * 0.5,
    hipX: hips * step,
    tilt: 0.27 * hips * step,
    bend: -0.38 * hips * step,
    lean: dir * lean,
    turn: dir * 0.85,
    headTurn: dir * 0.62,
    headTilt: sway * Math.sin(p * Math.PI * 2 - 0.7),
    headNod: nod + 0.06 * beat,
    gaze: 0.35,
    breath: 0.5,
    L: { a: 13 - dir * arms * swing, e: -12 - dir * arms * bent, w: 6 },
    R: { a: 13 - dir * arms * swing, e: -12 - dir * arms * bent, w: 6 },
    l: { x: -dir * near.off, y: -near.up, t: -dir * near.up * 0.3 },
    r: { x: dir * far.off, y: -far.up, t: dir * far.up * 0.3 }
  };
  return carry ? on(going, carry(t, me)) : going;
}

/** Walking, in someone's own way. */
export const walking = (gait: Gait): Motion => ({ length: gait.length, stride: gait.stride, draw: (t, me) => pace(t, me, gait) });

const sitting = (t: number, me: Self, hz = 0.2): Sketch => {
  const s = wave(t, mix(me, 0.1, 0.16));
  const tap = 5 * mix(me, 0.8, 1.2);
  return {
    hipY: 352,
    bend: 1.6 * s,
    tilt: 0.8 * s,
    headTilt: 2.4 * s,
    breath: 0.5 + 0.5 * wave(t, hz),
    arms: { k: 1, x: 40, y: 905 + 3 * wave(t, hz) },
    // Feet out in front, tapping against each other.
    l: { x: 26 + tap * wave(t, 0.4), y: 4, t: 20 + 2.4 * tap * wave(t, 0.4) },
    r: { x: 26 - tap * wave(t, 0.4), y: 4, t: 20 - 2.4 * tap * wave(t, 0.4) }
  };
};

export const MOTIONS = {
  stand: { length: 60, calm: true, draw: (t, me) => me.stance(t, me) },

  /** Listen closely, then tip the head the other way. Keep looking at the pointer. */
  curious: {
    length: 2.4,
    once: true,
    face: { sheena: "ponder", mimi: "smile" },
    draw: (t, me) => {
      const k = hold(t, 2.4, 0.32, 0.5);
      const tilt = sideOf(me) * curve(t, [[0, 0], [0.48, 1], [1, 1], [1.45, -0.6], [1.9, -0.6], [2.4, 0]]);
      return on(me.stance(t, me), {
        headTilt: 14 * tilt, bend: 4 * tilt, hipX: -13 * tilt, headNod: -0.16 * k,
        [outer(me)]: { k, x: 203, y: 498 + 24 * tilt, a: 32, z: k > 0.6 ? 1 : 0 }
      });
    }
  },

  /** Straighten the collar with both hands, then check it and nod. */
  collar: {
    length: 3,
    once: true,
    face: { sheena: "calm", mimi: "soft" },
    draw: (t, me) => {
      const k = hold(t, 2.25, 0.52, 0.52);
      const smoothOut = curve(t, [[0.55, 0], [1, 1], [1.28, 0.25], [1.78, 1]]);
      return on(me.stance(t, me), {
        headNod: 0.58 * k + 0.29 * hold(t - 2.25, 0.52, 0.2, 0.3), gaze: 1 - k,
        arms: { k: 1, x: 25 + (38 + 56 * smoothOut) * k, y: 918 - (298 - 34 * smoothOut) * k, w: -10 * k }
      });
    }
  },

  /** Two little paws, one after the other. */
  paws: {
    length: 2.5,
    once: true,
    face: { sheena: "soft", mimi: "beam" },
    wink: (t) => hold(t - 1.42, 0.48, 0.09, 0.14),
    draw: (t, me) => {
      const k = hold(t, 2.5);
      const beat = wave(t - 0.35, 1.15) * k;
      const paw = (side: number) => ({ k, a: 16, x: 152 + 20 * side * beat, y: 622 - 80 * side * beat, w: -36, z: k > 0.6 ? 1 : 0 });
      return on(me.stance(t, me), {
        headTilt: -8 * beat, hipX: 19 * beat, bend: 3 * beat, hipY: 22 * (k - Math.abs(beat)),
        L: paw(-1), R: paw(1)
      });
    }
  },

  /** Shift weight before lifting one foot. The arms counter the wobble. */
  balance: {
    length: 3.6,
    once: true,
    face: { sheena: "smile", mimi: "joy" },
    mood: (t) => t > 1.8 && t < 2.3 ? "surprise" : undefined,
    draw: (t, me) => {
      const k = hold(t, 3.6, 0.55, 0.6);
      const up = hold(t - 0.48, 2.57, 0.45, 0.42);
      const sway = curve(t, [[0.5, 0], [1.4, -1], [2, 1], [2.34, -0.52], [2.65, 0.2], [3, 0]]);
      const side = me.to || 1;
      return on(me.stance(t, me), {
        hipX: -50 * side * k, tilt: 5 * sway, bend: -9 * sway, headTilt: 8 * sway, headNod: 0.28 * up,
        L: { k: 0, a: 16 + 71 * k + 17 * sway, e: 5 * k, w: -7 * k },
        R: { k: 0, a: 16 + 71 * k - 17 * sway, e: 5 * k, w: -7 * k },
        [side > 0 ? "r" : "l"]: { x: 82 * up, y: -138 * up, t: 27 * up }
      });
    }
  },

  walk: walking({ length: 1.02, stride: 250, reach: 62, lift: 34, bounce: 16 }),

  /** ミミ's way of getting around: more in the air than on the ground. */
  skip: {
    length: 0.94,
    stride: 340,
    face: { mimi: "beam", sheena: "soft" },
    draw: (t, me) => {
      const base = pace(t, me, { length: 0.94, stride: 340, reach: 70, lift: 70, bounce: 30 });
      const up = Math.abs(Math.sin((t / 0.94) * Math.PI * 2));
      const side = Math.sin((t / 0.94) * Math.PI * 2);
      return on(base, { y: -74 * mix(me, 0.8, 1) * up ** 0.8, hipY: 26 * (1 - up), lean: me.dir * 4, headNod: -0.12 * up, L: { a: 46 + 26 * side, e: 18, w: 14 }, R: { a: 46 - 26 * side, e: 18, w: 14 } });
    }
  },

  hop: {
    length: 1.05,
    once: true,
    face: { mimi: "joy", sheena: "smile" },
    draw: (t, me) => {
      const high = mix(me, 0.62, 1);
      return {
        y: curve(t, [[0.2, 0], [0.46, -168 * high], [0.7, 0]]),
        hipY: curve(t, [[0, 0], [0.17, 62], [0.3, -4], [0.62, 0], [0.76, 58], [1.02, 0]]),
        squash: curve(t, [[0, 0], [0.16, 0.05], [0.32, -0.05], [0.6, -0.02], [0.75, 0.07], [0.95, 0]]),
        headNod: curve(t, [[0, 0], [0.17, 0.4], [0.4, -0.35], [0.76, 0.5], [1.05, 0]]),
        breath: 0.6,
        arms: {
          a: curve(t, [[0, 14], [0.17, 30], [0.42, 118 * (0.6 + 0.4 * high)], [0.62, 96], [0.8, 22], [1.05, 14]]),
          e: curve(t, [[0, -8], [0.17, -34], [0.42, 16], [0.8, -18], [1.05, -8]]),
          w: curve(t, [[0, 0], [0.4, 24], [0.7, -16], [1.05, 0]])
        },
        legs: { x: curve(t, [[0.2, 0], [0.45, 14], [0.7, 0]]), y: curve(t, [[0.28, 0], [0.48, -44], [0.68, 0]]), t: curve(t, [[0.25, 0], [0.48, 16], [0.7, 0]]) }
      };
    }
  },

  wave: {
    length: 2.3,
    once: true,
    face: { mimi: "beam", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 2.3);
      const shake = wave(t, mix(me, 1.9, 2.6));
      const s = sideOf(me);
      return on(me.stance(t, me), {
        hipX: 12 * s * k,
        bend: -5 * s * k + 1.2 * shake * k,
        headTilt: -6 * s * k,
        y: -10 * Math.max(0, me.pep) * Math.abs(shake) * k,
        [outer(me)]: { k: 0, a: 16 + 92 * k, e: 44 * k + 24 * shake * k, w: 16 * shake * k, z: t > 0.2 && t < 2.05 ? 1 : 0 }
      });
    }
  },

  /** A small gesture while she says something. */
  tell: {
    length: 1.9,
    once: true,
    draw: (t, me) => {
      const k = hold(t, 1.9, 0.3, 0.45);
      const beat = wave(t, 1.5);
      const s = sideOf(me);
      const small = mix(me, 0.75, 1);
      return on(me.stance(t, me), {
        headNod: 0.16 * beat * k,
        headTilt: (-3.4 * s + 1.4 * beat) * k,
        bend: (-2 * s + beat) * k,
        [outer(me)]: { k: 0, a: 16 + 24 * k * small, e: (92 + 14 * beat) * k * small, w: 22 * k + 12 * beat * k }
      });
    }
  },

  stretch: {
    length: 3.5,
    once: true,
    face: { mimi: "sing", sheena: "calm" },
    draw: (t, me) => {
      const k = curve(t, [[0, 0], [0.25, -0.12], [1, 1], [2.1, 1.06], [2.55, 0], [2.9, -0.06], [3.4, 0]]);
      const shiver = wave(t, 9) * smooth((t - 1.2) * 3) * smooth((2.2 - t) * 4);
      return {
        y: -14 * clamp(k),
        hipY: k < 0 ? -k * 160 : -8 * k,
        squash: -0.045 * k,
        bend: 5 * wave(t, 0.4) * clamp(k),
        headNod: -0.75 * clamp(k) + curve(t, [[2.3, 0], [2.75, 0.45], [3.4, 0]]),
        headTilt: 5 * clamp(k),
        gaze: 1 - clamp(k),
        breath: 0.5 + 0.5 * clamp(k),
        L: { a: 14 + 100 * clamp(k) + shiver, e: 32 * clamp(k), w: 22 * clamp(k) },
        R: { a: 14 + 94 * clamp(k) - shiver, e: 40 * clamp(k), w: 22 * clamp(k) },
        legs: { x: -4, t: 6 * clamp(k) }
      };
    }
  },

  yawn: {
    length: 3.1,
    once: true,
    face: { mimi: "sing", sheena: "sing" },
    draw: (t, me) => {
      const k = curve(t, [[0, 0], [0.7, 1], [1.9, 1], [2.7, 0]]);
      return on(me.stance(t, me), {
        headNod: -0.55 * k + curve(t, [[2, 0], [2.6, 0.4], [3.1, 0]]),
        headTilt: 6 * k,
        breath: 0.4 + 0.6 * k,
        squash: -0.02 * k,
        gaze: 1 - k,
        [outer(me)]: { k, a: 16, x: 26, y: 556 - 4 * wave(t, 2) * k, z: k > 0.3 ? 1 : 0 }
      });
    }
  },

  /** Turning in the new dress, first one way, then the other. */
  pose: {
    length: 3.4,
    once: true,
    face: { mimi: "joy", sheena: "shy" },
    draw: (t, me) => {
      const twist = curve(t, [[0, 0], [0.55, 1], [1.1, -1], [1.7, 0.75], [2.3, 0]]);
      const k = hold(t, 3.4, 0.5, 0.6);
      return {
        turn: twist,
        headTurn: twist * 0.5,
        hipX: -16 * twist,
        tilt: 2 * twist,
        lean: 2 * twist,
        headTilt: -4 * twist + mix(me, 4, 7) * smooth((t - 2.1) * 3) * k,
        skirt: 0.16 * Math.abs(twist) * k,
        y: -22 * Math.max(0, me.pep) * Math.abs(wave(t, 0.9)) * k,
        breath: 0.5,
        // Holding the hem on both sides.
        arms: { a: 16 + 26 * k, e: -14 * k, w: 24 * k },
        legs: { x: -8 * k }
      };
    }
  },

  sit: { length: 60, calm: true, draw: (t, me) => sitting(t, me) },

  /** Asleep where she sits; the head sinks, and now and then she catches herself. */
  sleep: {
    length: 11,
    calm: true,
    face: { mimi: "asleep", sheena: "asleep" },
    draw: (t, me) => {
      const sink = curve(t, [[0, 0.55], [4.6, 1], [5, 0.35], [6.4, 0.6], [11, 0.55]]);
      const side = me.to || (me.who === "mimi" ? 1 : -1);
      return on(sitting(t, me, 0.13), {
        bend: side * (3 + 3.4 * sink),
        headTilt: side * (5 + 9 * sink),
        headNod: 0.35 + 0.5 * sink,
        headY: 10 * sink,
        gaze: 0,
        arms: { k: 1, x: 30, y: 918 }
      });
    }
  },

  cheer: {
    length: 1.9,
    once: true,
    face: { mimi: "joy", sheena: "joy" },
    draw: (t, me) => {
      const k = hold(t, 1.9, 0.25, 0.35);
      const jump = Math.abs(Math.sin(t * Math.PI * 1.7)) * mix(me, 0.55, 1);
      return {
        y: -104 * jump * k,
        hipY: 34 * (1 - jump) * k,
        squash: (0.04 - 0.07 * jump) * k,
        headNod: -0.3 * k,
        bend: 3 * wave(t, 0.85) * k,
        headTilt: 5 * wave(t, 0.85) * k,
        breath: 0.7,
        L: { a: 14 + (102 + 18 * jump) * k, e: 22 * k + 10 * wave(t, 1.7) * k, w: 14 * k },
        R: { a: 14 + (102 + 18 * jump) * k, e: 22 * k - 10 * wave(t, 1.7) * k, w: 14 * k },
        legs: { x: 10 * jump * k, y: -30 * jump * k, t: 12 * jump * k }
      };
    }
  },

  clap: {
    length: 1.9,
    once: true,
    face: { mimi: "joy", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 1.9, 0.25, 0.4);
      const open = 0.5 + 0.5 * wave(t, 3.4);
      return on(me.stance(t, me), {
        hipY: 5 * wave(t, 1.7) * k,
        headTilt: 4 * wave(t, 0.85) * k,
        headNod: 0.1 * k,
        arms: { k, a: 16, x: 14 + 62 * open, y: 748 - 10 * open }
      });
    }
  },

  think: {
    length: 4.2,
    once: true,
    face: { mimi: "ponder", sheena: "ponder" },
    draw: (t, me) => {
      const k = hold(t, 4.2, 0.55, 0.55);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        headTilt: (7 + 2 * wave(t, 0.4)) * s * k,
        headTurn: -0.35 * s * k,
        headNod: -0.28 * k,
        bend: 2 * s * k,
        gaze: 1 - 0.8 * k,
        [outer(me)]: { k: 1, a: 16, x: curve(t, [[0, 30], [0.55, 44], [3.7, 44], [4.2, 30]]), y: 920 - 312 * k + 7 * wave(t, 1.3) * k, z: k > 0.55 ? 1 : 0 },
        [inner(me)]: { k: 1, a: 16, x: 24 - 34 * k, y: 920 - 130 * k }
      });
    }
  },

  /** Both hands on her cheeks. */
  shy: {
    length: 3,
    once: true,
    face: { mimi: "shy", sheena: "shy" },
    draw: (t, me) => {
      const k = hold(t, 3, 0.4, 0.5);
      const sway = wave(t, 0.8);
      return on(me.stance(t, me), {
        turn: 0.35 * sway * k,
        hipX: 9 * sway * k,
        headTilt: (4 + 4 * sway) * k,
        headNod: 0.34 * k,
        gaze: 1 - k,
        arms: { k: 1, a: 16, x: 24 + 112 * k, y: 922 - 372 * k, z: k > 0.55 ? 1 : 0 },
        legs: { x: -8 * k, t: -8 * k }
      });
    }
  },

  /** Hands on her hips, looking away. */
  pout: {
    length: 2.9,
    once: true,
    face: { mimi: "pout", sheena: "pout" },
    draw: (t, me) => {
      const k = hold(t, 2.9, 0.3, 0.5);
      const away = -(me.to || 1);
      const stamp = curve(t, [[0.5, 0], [0.68, 1], [0.8, 0]]);
      return {
        headTurn: 0.7 * away * k,
        headTilt: -5 * away * k,
        headNod: -0.22 * k,
        gaze: 1 - k,
        bend: 2.5 * away * k,
        squash: 0.03 * curve(t, [[0.8, 0], [0.88, 1], [1.1, 0]]),
        breath: 0.6 + 0.4 * wave(t, 0.7),
        arms: { a: 14 + 42 * k, e: -106 * k, w: -10 * k },
        [me.to < 0 ? "r" : "l"]: { y: -42 * stamp }
      };
    }
  },

  /** Humming along: hips one way, shoulders the other, the head a little later. */
  hum: {
    length: 2.6,
    rounds: 3,
    face: { mimi: "sing", sheena: "soft" },
    draw: (t, me) => {
      const big = mix(me, 0.85, 1.35);
      const hz = 1 / 1.3;
      const s = wave(t, hz / 2);
      const beat = Math.abs(wave(t, hz / 2, 0.25));
      return {
        hipX: 22 * s * big,
        hipY: 10 * beat * big,
        tilt: 4 * s * big,
        bend: -6 * s * big,
        headTilt: 6 * wave(t, hz / 2, -0.12) * big,
        breath: 0.5 + 0.3 * beat,
        gaze: 0.5,
        L: { a: 20 + 13 * s * big, e: -16 + 12 * s, w: 14 * s },
        R: { a: 20 - 13 * s * big, e: -16 - 12 * s, w: -14 * s },
        l: { y: -18 * Math.max(0, s) * big, t: 10 * Math.max(0, s) },
        r: { y: -18 * Math.max(0, -s) * big, t: 10 * Math.max(0, -s) }
      };
    }
  },

  dance: {
    length: 5.2,
    once: true,
    face: { mimi: "joy", sheena: "joy" },
    draw: (t, me) => {
      const k = hold(t, 5.2, 0.4, 0.5);
      const hz = 1 / 1.3;
      const s = wave(t, hz);
      const slow = wave(t, hz / 2);
      const beat = Math.abs(s);
      const flip = me.who === "mimi" ? 1 : -1;
      const L = clamp(0.5 + slow * flip);
      return {
        y: -34 * beat * k,
        hipX: 20 * s * k,
        hipY: 24 * (1 - beat) * k,
        tilt: 4.5 * s * k,
        bend: -8 * s * k,
        turn: 0.5 * slow * k,
        headTilt: 7 * wave(t, hz, -0.1) * k,
        skirt: 0.08 * beat * k,
        breath: 0.6,
        gaze: 0.4,
        L: { a: 16 + (20 + 84 * L) * k, e: (30 * L - 60 * (1 - L)) * k + 10 * s * k, w: 18 * s * k },
        R: { a: 16 + (20 + 84 * (1 - L)) * k, e: (30 * (1 - L) - 60 * L) * k - 10 * s * k, w: -18 * s * k },
        l: { y: -34 * Math.max(0, s) * k, t: 14 * Math.max(0, s) * k },
        r: { y: -34 * Math.max(0, -s) * k, t: 14 * Math.max(0, -s) * k }
      };
    }
  },

  /** Holding up the day's list for you to see. */
  memo: {
    length: 3.6,
    once: true,
    face: { mimi: "beam", sheena: "smile" },
    draw: (t, me) => {
      const k = hold(t, 3.6, 0.4, 0.4);
      const bob = wave(t, 1.1);
      return on(me.stance(t, me), {
        y: -26 * curve(t, [[0, 0], [0.28, 1], [0.5, 0]]),
        headTilt: 5 * wave(t, 0.4) * k,
        bend: 1.5 * bob * k,
        arms: { k: 1, a: 16, x: 20 + 92 * k, y: 922 - 132 * k + 5 * bob * k }
      });
    },
    held: (t) => {
      const k = hold(t, 3.6, 0.4, 0.4);
      return k < 0.05 ? null : { what: "memo", x: 0, y: 900 - 130 * k + 5 * wave(t, 1.1) * k, size: 310 * (0.4 + 0.6 * k), turn: 2.4 * wave(t, 0.55), over: true };
    }
  },

  /** Reading while you work. */
  read: {
    eyes: () => [0, 0.95],
    length: 12,
    calm: true,
    face: { mimi: "calm", sheena: "calm" },
    draw: (t, me) => {
      const turnPage = curve(t, [[6, 0], [6.4, 1], [6.9, 0]]);
      return on(sitting(t, me), {
        headNod: 0.46 + 0.05 * wave(t, 0.25),
        headTurn: 0.14 * wave(t, 0.17),
        gaze: 0.15,
        L: { k: 1, x: 104, y: 838 + 3 * wave(t, 0.2) },
        R: { k: 1, x: 104 - 90 * turnPage, y: 838 - 96 * turnPage + 3 * wave(t, 0.2) }
      });
    },
    held: (t) => ({ what: "book", x: 0, y: 822 + 3 * wave(t, 0.2), size: 262, over: true })
  },

  /** The same on her feet, for the window at the top of the page. */
  study: {
    eyes: () => [0, 0.95],
    length: 12,
    calm: true,
    face: { mimi: "calm", sheena: "calm" },
    draw: (t, me) => {
      const turnPage = curve(t, [[6, 0], [6.4, 1], [6.9, 0]]);
      return on(me.stance(t, me), {
        y: 0,
        headNod: 0.4 + 0.05 * wave(t, 0.25),
        headTurn: 0.14 * wave(t, 0.17),
        gaze: 0.2,
        L: { k: 1, x: 104, y: 800 + 3 * wave(t, 0.2) },
        R: { k: 1, x: 104 - 90 * turnPage, y: 800 - 96 * turnPage + 3 * wave(t, 0.2) }
      });
    },
    held: (t) => ({ what: "book", x: 0, y: 782 + 3 * wave(t, 0.2), size: 262, over: true })
  },

  /** Asleep on her feet, or on her friend's shoulder. */
  drowse: {
    length: 11,
    calm: true,
    face: { mimi: "asleep", sheena: "calm" },
    draw: (t, me) => {
      const sink = curve(t, [[0, 0.55], [4.6, 1], [5, 0.35], [6.4, 0.6], [11, 0.55]]) * (me.who === "mimi" ? 1 : 0.35);
      const side = me.to || (me.who === "mimi" ? 1 : -1);
      return on(me.stance(t, me), { y: 0, lean: side * 2.4 * sink, bend: side * 4 * sink, headTilt: side * (3 + 9 * sink), headNod: 0.2 + 0.5 * sink, headY: 8 * sink, gaze: me.who === "mimi" ? 0 : 0.5 });
    }
  },

  /** A rice ball, made by シーナ. */
  eat: snack("onigiri", "bitten"),

  cocoa: {
    eyes: () => [0.1, 0.8],
    length: 6,
    once: true,
    face: { mimi: "soft", sheena: "soft" },
    draw: (t, me) => {
      const k = hold(t, 6, 0.6, 0.5);
      const sip = curve(t, [[1.2, 0], [1.8, 1], [2.9, 1], [3.5, 0]]);
      return on(me.stance(t, me), {
        headNod: (0.2 - 0.3 * sip) * k,
        headTilt: 3 * wave(t, 0.2) * k,
        gaze: 1 - 0.6 * k,
        breath: 0.5 + 0.5 * wave(t, 0.3),
        arms: { k: 1, a: 16, x: 24 + 26 * k, y: 922 - (182 + 132 * sip) * k, z: k > 0.7 ? 1 : 0 }
      });
    },
    held: (t) => {
      const k = hold(t, 6, 0.6, 0.5);
      const sip = curve(t, [[1.2, 0], [1.8, 1], [2.9, 1], [3.5, 0]]);
      return k < 0.1 ? null : { what: "cocoa", x: 6, y: 896 - (190 + 132 * sip) * k, size: 146 * (0.4 + 0.6 * k), over: k > 0.7 };
    }
  },

  /** Arms around a plush toy, for sleepy evenings. */
  cuddle: {
    length: 40,
    calm: true,
    draw: (t, me) => on(me.stance(t, me), { headNod: 0.16, headTilt: (me.who === "mimi" ? 6 : -4) + 2 * wave(t, 0.1), arms: { k: 1, x: 6, y: 856 + 4 * wave(t, 0.2) } }),
    held: (t, me) => ({ what: me.toy, x: 0, y: 788 + 4 * wave(t, 0.2), size: 310 })
  },

  /** A hand over her eyes, searching the horizon. */
  look: {
    length: 3.3,
    once: true,
    face: { mimi: "beam", sheena: "ponder" },
    draw: (t, me) => {
      const k = hold(t, 3.3, 0.4, 0.45);
      const scan = curve(t, [[0.4, 0], [1, -1], [2.1, 1], [2.8, 0]]);
      return on(me.stance(t, me), {
        y: -12 * k,
        turn: 0.5 * scan * k,
        headTurn: 0.8 * scan * k,
        lean: 3.4 * scan * k,
        hipX: 12 * scan * k,
        gaze: 1 - k,
        [outer(me)]: { k, a: 16, x: 206, y: 322, z: k > 0.4 ? 1 : 0 }
      });
    }
  },

  /** Leaning over to her friend. */
  peek: {
    eyes: (me) => [me.to * 0.9, 0],
    length: 2.6,
    once: true,
    face: { mimi: "beam", sheena: "soft" },
    draw: (t, me) => {
      const k = curve(t, [[0, 0], [0.55, 1], [1.9, 1], [2.5, 0]]);
      const to = me.to || 1;
      return on(me.stance(t, me), {
        lean: 7 * to * k,
        hipX: -18 * to * k,
        bend: 7 * to * k,
        headTilt: 8 * to * k,
        headTurn: 0.6 * to * k,
        gaze: 1 - k,
        arms: { k: 1, x: 24 - 10 * k, y: 905, z: k > 0.35 ? -1 : 0 },
        [to > 0 ? "l" : "r"]: { y: -46 * k, x: 26 * k, t: 24 * k }
      });
    }
  },

  /** シーナ puts her hair behind her ear. */
  tuck: {
    length: 2.6,
    once: true,
    face: { sheena: "calm", mimi: "calm" },
    draw: (t, me) => {
      const k = hold(t, 2.6, 0.45, 0.5);
      const s = sideOf(me);
      return on(me.stance(t, me), {
        headTilt: 6 * s * k,
        headTurn: -0.25 * s * k,
        headNod: 0.2 * k,
        gaze: 1 - 0.7 * k,
        [outer(me)]: { k, a: 16, x: 168 + 14 * smooth((t - 1) * 2), y: 452 + 84 * smooth((t - 0.8) * 1.4), z: k > 0.3 ? 1 : 0 }
      });
    }
  },

  /** ミミ rocks on her heels, hands behind her back. */
  rock: {
    length: 4,
    once: true,
    face: { mimi: "beam", sheena: "smile" },
    draw: (t, me) => {
      const k = hold(t, 4, 0.4, 0.5);
      const s = wave(t, 0.5);
      return on(me.stance(t, me), {
        lean: 4.4 * s * k,
        turn: 0.3 * wave(t, 0.5, 0.15) * k,
        headTilt: 5 * wave(t, 0.5, -0.15) * k,
        arms: { k, a: 16, x: 6, y: 890, z: k > 0.35 ? -1 : 0 },
        l: { y: -20 * Math.max(0, s) * k, t: 18 * Math.max(0, s) * k },
        r: { y: -20 * Math.max(0, -s) * k, t: 18 * Math.max(0, -s) * k }
      });
    }
  },

  nod: {
    length: 1.1,
    once: true,
    draw: (t, me) => on(me.stance(t, me), { headNod: curve(t, [[0, 0], [0.2, 0.75], [0.42, -0.1], [0.62, 0.55], [0.9, 0]]), hipY: curve(t, [[0, 0], [0.2, 10], [0.45, 0], [0.62, 7], [0.9, 0]]) })
  },

  startle: {
    length: 1.2,
    once: true,
    face: { mimi: "surprise", sheena: "surprise" },
    draw: (t, me) => on(me.stance(t, me), {
      y: curve(t, [[0, 0], [0.13, -58], [0.3, 0]]),
      squash: curve(t, [[0, 0], [0.12, -0.06], [0.3, 0.05], [0.5, 0]]),
      hipY: curve(t, [[0.24, 0], [0.34, 30], [0.6, 0]]),
      headNod: curve(t, [[0, 0], [0.13, -0.5], [0.7, 0]]),
      arms: { k: 0, a: curve(t, [[0, 16], [0.14, 74], [0.7, 58], [1.15, 16]]), e: curve(t, [[0, 0], [0.14, 52], [0.7, 30], [1.15, 0]]), w: curve(t, [[0, 0], [0.14, 30], [1.1, 0]]) },
      legs: { x: curve(t, [[0, 0], [0.14, 20], [0.8, 8], [1.15, 0]]) }
    })
  },

  /** Picked up: legs and arms hang, and she paddles a little. */
  lifted: {
    length: 1.8,
    face: { mimi: "joy", sheena: "surprise" },
    draw: (t, me) => {
      const kick = wave(t, 1 / 0.9) * mix(me, 0.55, 1);
      return {
        y: -30,
        squash: -0.045,
        dangle: 0.86,
        bend: 2.5 * wave(t, 1 / 1.8),
        headTilt: 3 * wave(t, 1 / 1.8, 0.1),
        headNod: -0.1,
        breath: 0.6,
        L: { a: 58 + 12 * kick, e: 22 - 16 * kick, w: 18 },
        R: { a: 58 - 12 * kick, e: 22 + 16 * kick, w: 18 },
        l: { x: 6, y: -50 - 90 * Math.max(0, kick) },
        r: { x: 6, y: -50 - 90 * Math.max(0, -kick) }
      };
    }
  },

  land: {
    length: 0.95,
    once: true,
    draw: (t) => ({
      hipY: curve(t, [[0, -4], [0.12, 92], [0.34, 26], [0.5, 34], [0.9, 0]]),
      squash: curve(t, [[0, -0.03], [0.12, 0.09], [0.36, -0.02], [0.6, 0]]),
      headNod: curve(t, [[0, 0], [0.14, 0.7], [0.5, 0.1], [0.9, 0]]),
      headY: curve(t, [[0, 0], [0.14, 20], [0.45, 0]]),
      breath: 0.5,
      arms: { a: curve(t, [[0, 60], [0.12, 48], [0.4, 26], [0.9, 16]]), e: curve(t, [[0, 20], [0.16, -30], [0.9, -8]]) },
      legs: { x: curve(t, [[0, 0], [0.12, 16], [0.9, 0]]) }
    })
  },

  /** Arm around her friend, cheek to cheek. */
  hug: {
    eyes: (me) => [me.to * 0.9, 0.05],
    front: (me) => me.clings,
    length: 4.4,
    once: true,
    face: { mimi: "joy", sheena: "shy" },
    draw: (t, me) => {
      const k = hold(t, 4.4, 0.5, 0.55);
      const to = me.to || 1;
      const squeeze = curve(t, [[0.5, 0], [0.8, 1], [1.2, 0.6], [2.3, 0.6], [2.6, 1], [3, 0.6], [3.8, 0]]);
      const { clings } = me;
      return on(me.stance(t, me), {
        x: to * (clings ? 6 : 18) * k,
        lean: to * (clings ? 5 : 2.5) * k,
        bend: to * (clings ? 5 : 2) * k,
        headTilt: to * (clings ? 10 : 6) * k + to * 2 * squeeze,
        headTurn: to * 0.3 * k,
        gaze: 1 - k,
        hipY: 5 * squeeze,
        [inner(me)]: clings ? { k: 0, a: 20 + 58 * k, e: 10 * k, w: 10 * squeeze, z: k > 0.3 ? 1 : 0 } : { k: 0, a: 16 + 34 * k, e: 10 * k, z: -1 },
        [outer(me)]: clings ? { k, a: 16, x: -170, y: 770, z: k > 0.3 ? 1 : 0 } : { k: 1, a: 16, x: 24 - 50 * k, y: 920 - 130 * k }
      });
    }
  },

  /** Side by side, hand in hand. */
  hold: {
    eyes: (me) => [me.to * 0.75, 0.05],
    length: 4.8,
    once: true,
    face: { mimi: "beam", sheena: "soft" },
    draw: (t, me) => {
      const s = wave(t, 0.42);
      return on(me.stance(t, me), {
        hipX: 10 * s,
        headTilt: (me.to || 1) * (4 + 2 * wave(t, 0.21)),
        headTurn: (me.to || 1) * 0.25,
        gaze: 0.6,
        [inner(me)]: { k: 0, a: 34 + 5 * s * (me.to || 1), e: -6, w: 4 },
        [outer(me)]: { k: 0, a: 15 + 4 * s, e: -8 }
      });
    }
  },

  bow: {
    length: 1.9,
    once: true,
    face: { sheena: "soft", mimi: "beam" },
    draw: (t, me) => {
      const k = curve(t, [[0, 0], [0.5, 1], [1.05, 1], [1.7, 0]]);
      return on(me.stance(t, me), { headY: 74 * k, headNod: 0.95 * k, hipY: 12 * k, squash: 0.03 * k, gaze: 1 - k, L: { k: 1, x: 24, y: 922 }, R: { k: 1, x: 10, y: 934 } });
    }
  }
} satisfies Record<string, Motion>;

export type MotionName = keyof typeof MOTIONS | keyof typeof OWN | keyof typeof SINGER;
const ALL: Record<MotionName, Motion> = { ...MOTIONS, ...OWN, ...SINGER };
export const motionOf = (name: MotionName): Motion => ALL[name];
