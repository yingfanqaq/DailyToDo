import type { Expression } from "../Face";
import type { Who } from "../lines";
import { type Sketch, smooth } from "./pose";

export type Prop =
  | "onigiri" | "bitten" | "cocoa" | "book" | "memo" | "pencil" | "clock" | "mic" | "puppy" | "rabbit" | "flowers" | "heart"
  | "guitar" | "bear" | "phone" | "rose" | "gamepad" | "cupcake" | "doughnut" | "matcha" | "matcha_bitten" | "blossom" | "lamp" | "boomerang" | "letter" | "script"
  | "umbrella" | "strawberry" | "tamagoyaki" | "sushi" | "headphones" | "fawn" | "compass" | "penlight" | "cake" | "star" | "score" | "radio";

export interface Self {
  who: Who;
  /** Whose picture she is. */
  art?: string;
  /** Where her friend is: -1 left, 1 right, 0 nowhere. */
  to: -1 | 0 | 1;
  /** Distance between their centres when performing a close scene. */
  close?: number;
  /** Current distance to a resting partner, for gestures which need contact. */
  beside?: () => number;
  /** Current centre-to-centre distance to her partner (drawing pixels), regardless of motion. */
  gap?: () => number;
  /** Her own standing crown height and her partner's crown height in metres, for 3D contact alignment. */
  myTall?: () => number;
  partnerTall?: () => number;
  /** Current worn outfit key (for outfit-aware 3D poses). */
  outfit?: string;
  /** Which way she walks. */
  dir: -1 | 1;
  /** How big her movements are: 0 as small as シーナ's, 1 as big as ミミ's. */
  pep: number;
  /** How she stands when nothing is going on; most movements start from there. */
  stance: (t: number, me: Self) => Sketch;
  /** Hugs, rather than being hugged. */
  clings: boolean;
  /** What she holds on to when it gets late. */
  toy: Prop;
}

/** Something in her hands: where (x from the middle, y as in the drawing), how large, how turned. */
export interface Held {
  what: Prop;
  x: number;
  y: number;
  size: number;
  turn?: number;
  /** In front of the face, otherwise between chest and arms. */
  over?: boolean;
  /** Keep the contact points fixed while the prop appears and disappears. */
  fade?: boolean;
  /** At 0 the prop is in the hand, at 1 it follows (x, y) in stage coordinates. */
  toss?: { hand: "L" | "R"; free: number };
}

/** What a movement is apart from its looks. */
export interface Timing {
  /** Seconds of one round. */
  length: number;
  /** Ends after one round. */
  once?: boolean;
  /** Ends after a few; without either she goes on until something else comes up. */
  rounds?: number;
  /** Pixels of ground covered in a round, for walking. */
  stride?: number;
  face?: Partial<Record<Who, Expression>>;
  /** Where her eyes go instead of to the pointer, -1..1. */
  eyes?: (me: Self) => [x: number, y: number];
  /** The same for faces and eyes that change on the way; undefined leaves them as they are. */
  mood?: (t: number) => Expression | undefined;
  follow?: (t: number, me: Self) => [x: number, y: number] | undefined;
  /** 0..1, closes one eye. */
  wink?: (t: number) => number;
  /** Can run at half the frames. */
  calm?: boolean;
  /** Has her arms around her friend, or a hand on her head: she is in front. */
  front?: (me: Self) => boolean;
}

export interface Motion extends Timing {
  draw: (t: number, me: Self) => Sketch;
  held?: (t: number, me: Self) => Held | null;
}

/** An arm on the side away from her friend, or towards her. */
export const outer = (me: Self): "L" | "R" => (me.to < 0 ? "R" : "L");
export const inner = (me: Self): "L" | "R" => (me.to < 0 ? "L" : "R");
/** Up at the start, held, and down again at the end of `length` seconds. */
export const hold = (t: number, length: number, rise = 0.35, fall = 0.4) => smooth(t / rise) * smooth((length - t) / fall);

/** Something between how シーナ and how ミミ would do it. */
export const mix = (me: Self, calm: number, lively: number) => calm + (lively - calm) * me.pep;
/** 1 if her outer arm is the one on the left of the picture. */
export const sideOf = (me: Self) => (outer(me) === "L" ? 1 : -1);

/** A pose with changes on top, down to single joints. Hands that get something to do come out from behind her back. */
export function on(base: Sketch, { arms, L, R, legs, l, r, ...body }: Sketch): Sketch {
  return {
    ...base,
    ...body,
    arms: undefined,
    legs: undefined,
    L: { ...base.arms, ...base.L, ...((arms || L) && { z: 0 }), ...arms, ...L },
    R: { ...base.arms, ...base.R, ...((arms || R) && { z: 0 }), ...arms, ...R },
    l: { ...base.legs, ...base.l, ...legs, ...l },
    r: { ...base.legs, ...base.r, ...legs, ...r }
  };
}
