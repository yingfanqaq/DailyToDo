import data from "../../assets/duo/rig/faces.json";
import type { Expression } from "./Face";
import type { Piece } from "./rig/skin";

/** Loose parts of a face, cut from her own sheet. */
type Lid = "open" | "half" | "arc" | "nap";
export type Lips = "rest" | "smile" | "mouth" | "laugh" | "upset" | "oh" | "talk";

export interface Parts {
  /** The middle of the right eye's opening, from the middle of the face and from the top of the drawing. */
  eye: [x: number, y: number];
  /** How wide and high the opening is. */
  size: [w: number, h: number];
  /** The upper edge of the mouth. */
  mouth: number;
  /** Outline of the white, open and half closed. */
  white: { open: string; half: string };
  pieces: Record<Lid | Lips | "iris", Piece>;
  picture: string;
}

/** Her brows at rest, in the drawing's pixels: how high over the eye, how long and thick, tilted (positive: worried) and curved. */
export interface Brow {
  lift: number;
  long: number;
  thick: number;
  tilt: number;
  arch: number;
}

export interface Look {
  /** `wide` is open with small irises, `wink` closes the right one. */
  eyes: Lid | "wide" | "wink";
  mouth: Lips;
  /** On top of how her brows are at rest. */
  brow?: number;
  /** Above 1 it spreads over the whole face. */
  blush?: number;
  /** Looks there instead of at the pointer, -1..1. */
  look?: [x: number, y: number];
  sweat?: true;
}

export interface Temper {
  brow: Brow;
  /** How red her cheeks are when nothing is the matter. */
  blush: number;
  looks?: Partial<Record<Expression, Look>>;
}

const FILES = import.meta.glob("../../assets/duo/rig/*-face.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const SHEETS = data as unknown as Record<string, Omit<Parts, "picture">>;

/** Her own features, or nothing for those whose heads are cut from one picture. */
export function partsOf(art: string): Parts | undefined {
  const sheet = SHEETS[art];
  return sheet && { ...sheet, picture: FILES[`../../assets/duo/rig/${art}-face.webp`] };
}

/** What a mood looks like on someone who has no way of her own of showing it. */
const LOOKS: Record<Expression, Look> = {
  smile: { eyes: "open", mouth: "smile" },
  beam: { eyes: "open", mouth: "mouth" },
  joy: { eyes: "arc", mouth: "laugh", blush: 1 },
  calm: { eyes: "half", mouth: "smile" },
  soft: { eyes: "arc", mouth: "smile", blush: 0.9 },
  worried: { eyes: "open", mouth: "upset", brow: 13, sweat: true },
  ponder: { eyes: "open", mouth: "rest", brow: 3, look: [0.5, -0.9] },
  asleep: { eyes: "nap", mouth: "rest" },
  shy: { eyes: "open", mouth: "upset", brow: 10, blush: 1.3, look: [-1, 0.3] },
  pout: { eyes: "half", mouth: "upset", brow: -13, blush: 0.9 },
  sing: { eyes: "nap", mouth: "talk", brow: 3, blush: 0.8 },
  surprise: { eyes: "wide", mouth: "oh", brow: 2 }
};

const brow = (lift: number, long: number, thick: number, tilt: number, arch: number): Brow => ({ lift, long, thick, tilt, arch });

/** How each of them shows what she feels, after their stills and character sheets; whoever has a drawn head of layers is in `rig/live.ts`. */
export const TEMPERS: Record<string, Temper> = {
  // Gentle, and always a little worried about somebody.
  haruka: {
    brow: brow(28, 52, 3.2, 7, 6),
    blush: 0.85,
    looks: {
      calm: { eyes: "open", mouth: "smile" },
      beam: { eyes: "open", mouth: "mouth", blush: 1 },
      joy: { eyes: "arc", mouth: "mouth", blush: 1.15 },
      pout: { eyes: "open", mouth: "upset", brow: 2, blush: 1.1, look: [0.8, 0.2] }
    }
  },
  yu: {
    brow: brow(30, 42, 4.2, 0, 8),
    blush: 0.5,
    looks: {
      smile: { eyes: "open", mouth: "mouth" },
      beam: { eyes: "open", mouth: "laugh" },
      calm: { eyes: "open", mouth: "smile" },
      soft: { eyes: "arc", mouth: "mouth", blush: 0.9 },
      pout: { eyes: "open", mouth: "upset", brow: -14, blush: 1.1 },
      surprise: { eyes: "wide", mouth: "laugh" }
    }
  },
  // Half asleep, and fine with it.
  shimamura: {
    brow: brow(28, 48, 3, 5, 3),
    blush: 0.2,
    looks: {
      smile: { eyes: "half", mouth: "rest" },
      beam: { eyes: "open", mouth: "smile" },
      joy: { eyes: "arc", mouth: "smile", blush: 0.6 },
      calm: { eyes: "half", mouth: "rest" },
      soft: { eyes: "nap", mouth: "smile" },
      ponder: { eyes: "half", mouth: "rest", look: [0.7, -0.6] },
      worried: { eyes: "half", mouth: "rest", brow: 7 },
      pout: { eyes: "half", mouth: "upset", look: [0.8, 0] },
      surprise: { eyes: "open", mouth: "oh", brow: 3 }
    }
  },
  // Can't look at anyone she likes. Everything ends in a blush.
  adachi: {
    brow: brow(26, 54, 3.4, -4, 3),
    blush: 0.45,
    looks: {
      smile: { eyes: "open", mouth: "rest", blush: 0.7, look: [-0.7, 0.1] },
      beam: { eyes: "open", mouth: "smile", brow: 6, blush: 1.15, look: [-0.8, 0.2] },
      joy: { eyes: "nap", mouth: "smile", brow: 8, blush: 1.5 },
      calm: { eyes: "half", mouth: "rest", look: [0.8, 0.1] },
      soft: { eyes: "half", mouth: "smile", brow: 5, blush: 1.2, look: [-0.6, 0.4] },
      worried: { eyes: "wide", mouth: "upset", brow: 14, blush: 1.1, sweat: true },
      shy: { eyes: "wide", mouth: "upset", brow: 12, blush: 1.6, look: [-1, 0.4], sweat: true },
      pout: { eyes: "half", mouth: "upset", brow: -10, blush: 0.9, look: [0.9, 0.1] }
    }
  },
  // Born for the front page.
  mai: {
    brow: brow(30, 60, 3.2, -6, 9),
    blush: 0.3,
    looks: {
      soft: { eyes: "half", mouth: "smile", blush: 0.6 },
      beam: { eyes: "open", mouth: "mouth" },
      worried: { eyes: "half", mouth: "upset", brow: 12 },
      shy: { eyes: "half", mouth: "smile", brow: 8, blush: 1.1, look: [-0.7, 0.3] },
      surprise: { eyes: "wide", mouth: "mouth", brow: 5 }
    }
  },
  // むりむり: half a grin away from panic at any time.
  renako: {
    brow: brow(30, 46, 3.6, 9, 5),
    blush: 0.5,
    looks: {
      beam: { eyes: "open", mouth: "mouth", sweat: true },
      calm: { eyes: "half", mouth: "smile", brow: 4 },
      worried: { eyes: "wide", mouth: "upset", brow: 14, sweat: true },
      ponder: { eyes: "open", mouth: "rest", brow: 8, look: [0.9, -0.5], sweat: true },
      shy: { eyes: "wide", mouth: "upset", brow: 14, blush: 1.5, look: [1, 0.2], sweat: true },
      surprise: { eyes: "wide", mouth: "laugh", brow: 13, sweat: true }
    }
  },
  // Sweet as long as someone is watching.
  kano: {
    brow: brow(29, 50, 3, 3, 7),
    blush: 0.55,
    looks: {
      soft: { eyes: "nap", mouth: "smile", blush: 0.8 },
      beam: { eyes: "open", mouth: "smile", blush: 0.7 },
      joy: { eyes: "arc", mouth: "mouth", blush: 0.95 },
      sing: { eyes: "nap", mouth: "oh", brow: 4, blush: 0.7 }
    }
  },
  // Knows that she is cute.
  mahoro: {
    brow: brow(30, 50, 3.2, -4, 9),
    blush: 0.6,
    looks: {
      smile: { eyes: "open", mouth: "rest" },
      beam: { eyes: "wink", mouth: "smile", blush: 0.8 },
      calm: { eyes: "half", mouth: "rest" },
      pout: { eyes: "half", mouth: "upset", brow: -10, blush: 1.1 }
    }
  }
};

const PLAIN: Temper = { brow: brow(28, 52, 3.2, 0, 6), blush: 0.5 };
export const temperOf = (art: string): Temper => TEMPERS[art] ?? PLAIN;
export const lookOn = (art: string, expression: Expression): Look => temperOf(art).looks?.[expression] ?? LOOKS[expression];
