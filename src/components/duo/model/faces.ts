import type { Expression } from "../Face";
import { clamp } from "../rig/pose";

/** The shapes her face can take, as `build_model.py` names them. */
export const SHAPES = [
  "wide", "shutL", "shutR", "napL", "napR", "half", "browSad", "browCross", "browLow", "browHigh",
  "smile", "laugh", "flat", "upset", "open", "o", "wow", "lookX", "lookY", "pupil",
  "winceL", "winceR", "puff", "tear"
] as const;
export type Shape = (typeof SHAPES)[number];
type Weights = Partial<Record<Shape, number>>;

export interface Look {
  /** Both eyes: 1 is closed and laughing, and closed and asleep. */
  shut?: number;
  nap?: number;
  shape: Weights;
  blush: number;
  /** Looks there instead of at the pointer. */
  look?: [x: number, y: number];
}

export type Looks = Record<Expression, Look>;

/** 鹿乃 is all warmth: the corners of her mouth are never quite down. */
const LOOKS: Looks = {
  smile: { shape: { smile: 0.75 }, blush: 0.45 },
  beam: { shape: { smile: 0.4, laugh: 0.55, browHigh: 0.5 }, blush: 0.6 },
  joy: { shut: 1, shape: { laugh: 0.9, browHigh: 0.9 }, blush: 0.9 },
  calm: { shape: { half: 0.75, smile: 0.55 }, blush: 0.45 },
  soft: { shut: 1, shape: { smile: 1, browHigh: 0.4 }, blush: 0.8 },
  worried: { shape: { browSad: 1, upset: 0.6, half: 0.2 }, blush: 0.3 },
  cry: { shape: { browSad: 1, upset: 1, open: 0.28 }, blush: 0.86 },
  ponder: { shape: { browHigh: 0.7, flat: 0.8, o: 0.12 }, blush: 0.4, look: [0.45, -0.8] },
  asleep: { nap: 1, shape: { smile: 0.25, o: 0.1 }, blush: 0.6 },
  shy: { shape: { browSad: 0.9, smile: 0.5, half: 0.25, open: 0.15 }, blush: 1.3, look: [-0.8, 0.45] },
  pout: { shape: { browCross: 0.9, upset: 1, half: 0.35 }, blush: 0.8 },
  sing: { nap: 0.96, shape: { browSad: 0.45, open: 0.35, smile: 0.3 }, blush: 0.7 },
  surprise: { shape: { wide: 1, browHigh: 1, pupil: 0.8, o: 0.7 }, blush: 0.4 }
};

/** What the mouth runs through while she talks. */
const SOUNDS: Weights[] = [{ open: 0.8 }, { o: 0.45 }, { laugh: 0.45 }, { flat: 0.6 }, { o: 0.8 }, { open: 0.45 }];

/** Her face over time: expressions flow into each other, she blinks, and her lips move. */
export class Mimic {
  /** One number per entry in `SHAPES`, for the model. */
  readonly weights = SHAPES.map(() => 0);
  blush = 0.4;
  private readonly at = Object.fromEntries(SHAPES.map((s) => [s, 0])) as Record<Shape, number>;
  private readonly gaze = { x: 0, y: 0 };
  private blinkIn = 1.5;
  private blink = 0;
  private again = false;
  private sound: Weights = {};
  private soundLeft = 0;
  private started = false;

  private readonly looks: Looks;

  /** `own` are the faces she makes in her own way. */
  constructor(own: Partial<Looks> = {}, private readonly roll: () => number = Math.random, private readonly curvedLids = false) {
    this.looks = { ...LOOKS, ...own };
  }

  /** `eyes` is where she looks if her expression doesn't say; `wink` closes only one eye. */
  step(dt: number, expression: Expression, eyes: { x: number; y: number }, talking: boolean, wink = 0) {
    const look = this.looks[expression];
    const goal: Record<Shape, number> = { ...ZERO, ...look.shape };
    const singing = expression === "sing";
    if (talking || singing) {
      this.soundLeft -= dt;
      if (this.soundLeft <= 0) {
        this.sound = SOUNDS[Math.floor(this.roll() * SOUNDS.length)];
        this.soundLeft = singing ? 0.25 + this.roll() * 0.5 : 0.07 + this.roll() * 0.11;
      }
      // The smile stays in the corners of the mouth.
      for (const s of ["laugh", "open", "o", "flat", "upset"] as const) goal[s] = (this.sound[s] ?? 0) + goal[s] * 0.15;
      goal.smile *= 0.6;
    }

    const shut = look.shut ?? 0;
    const nap = look.nap ?? 0;
    const wince = Math.max(goal.winceL ?? 0, goal.winceR ?? 0);
    this.blinkIn -= dt;
    if (this.blinkIn < 0 && this.blink <= 0) {
      this.blink = 1;
      // Now and then twice in a row.
      this.again = !this.again && this.roll() < 0.22;
      this.blinkIn = this.again ? 0.28 : 1.8 + this.roll() * 4.2;
    }
    if (this.blink > 0) this.blink = Math.max(0, this.blink - dt / 0.17);
    const lid = shut + nap + wince > 0.3 ? 0 : Math.sin(Math.PI * clamp(this.blink)) ** 0.7;

    const ease = this.started ? 1 - Math.exp(-13 * dt) : 1;
    const quick = this.started ? 1 - Math.exp(-34 * dt) : 1;
    const glance = this.started ? 1 - Math.exp(-15 * dt) : 1;
    this.started = true;
    const [x, y] = look.look ?? [eyes.x, eyes.y];
    this.gaze.x += (x - this.gaze.x) * glance;
    this.gaze.y += (y - this.gaze.y) * glance;
    goal.shutL = goal.shutR = shut;
    goal.napL = goal.napR = nap;
    goal.shutL = Math.max(goal.shutL, wink);
    goal.lookX = goal.lookY = 0;
    for (const s of SHAPES) {
      const mouth = s === "open" || s === "o" || s === "laugh" || s === "flat";
      this.at[s] += (goal[s] - this.at[s]) * (mouth && (talking || singing) ? quick : ease);
    }
    this.blush += (look.blush - this.blush) * ease;

    const { at } = this;
    SHAPES.forEach((s, i) => (this.weights[i] = at[s]));
    const put = (s: Shape, value: number) => (this.weights[SHAPES.indexOf(s)] = value);
    // Lids that are on their way down already have less way to go.
    for (const side of ["L", "R"] as const) {
      const closed = clamp(at[`shut${side}`] + at[`nap${side}`] + at[`wince${side}`]);
      const smile = this.curvedLids ? 0 : 0.55;
      put(`shut${side}`, at[`shut${side}`] + lid * smile * (1 - closed));
      put(`nap${side}`, at[`nap${side}`] + lid * (1 - smile) * (1 - closed));
    }
    const eyesShut = clamp((at.shutL + at.napL + at.winceL + at.shutR + at.napR + at.winceR) / 2 + lid);
    put("half", at.half * (1 - eyesShut));
    put("wide", at.wide * (1 - eyesShut));
    // World directions: +x is the right of the picture, +y is up.
    // Behind closed lids they rest in the middle, or they would show at the corners.
    const behind = 1 - eyesShut ** 2;
    put("lookX", clamp(this.gaze.x, -1, 1) * 0.85 * behind);
    put("lookY", -clamp(this.gaze.y, -1, 1) * 0.62 * behind);
  }
}

const ZERO = Object.fromEntries(SHAPES.map((s) => [s, 0])) as Record<Shape, number>;
