import type { Expression } from "../Face";
import { clamp } from "./pose";

/**
 * The face of someone who was taken apart into layers: lids, irises, brows and mouths that all
 * come from one picture of her. Which of them show, and where, changes from frame to frame.
 */
export type Lids = "open" | "half" | "wow" | "arc" | "nap" | "sung";
export type Lips = "smile" | "beam" | "chirp" | "laugh" | "roar" | "tiny" | "flat" | "oh" | "dot" | "pout" | "wavy" | "timid" | "la" | "ah";

/** Up is positive, in pixels of the drawing; `tilt` lifts the inner ends (degrees), `arch` rounds them. */
export interface Brows {
  y: number;
  tilt: number;
  arch: number;
}

interface Look extends Brows {
  lids: Lids;
  lips: Lips;
  /** 0..1 pink cheeks, above 1 all the way. */
  blush: number;
  /** Looks there instead of at the pointer. */
  look?: [x: number, y: number];
}

export const LIVE_LOOKS: Record<Expression, Look> = {
  smile: { lids: "open", lips: "smile", y: 0, tilt: -3, arch: 4, blush: 0.7 },
  beam: { lids: "open", lips: "beam", y: 5, tilt: -3, arch: 7, blush: 0.9 },
  joy: { lids: "arc", lips: "laugh", y: 10, tilt: -4, arch: 11, blush: 1.1 },
  calm: { lids: "half", lips: "tiny", y: -5, tilt: -2, arch: 1.5, blush: 0.6 },
  soft: { lids: "arc", lips: "smile", y: 6, tilt: 2, arch: 7, blush: 1 },
  worried: { lids: "open", lips: "wavy", y: 3, tilt: 14, arch: 2, blush: 0.4 },
  cry: { lids: "open", lips: "wavy", y: 6, tilt: 17, arch: 6, blush: 1.55, look: [0, -0.28] },
  ponder: { lids: "open", lips: "flat", y: 4, tilt: 5, arch: 4, blush: 0.5, look: [0.55, -0.85] },
  asleep: { lids: "nap", lips: "tiny", y: -2, tilt: 2, arch: 4, blush: 0.9 },
  shy: { lids: "open", lips: "timid", y: 2, tilt: 13, arch: 3, blush: 1.7, look: [-0.85, 0.55] },
  pout: { lids: "open", lips: "pout", y: -7, tilt: -14, arch: 1, blush: 1.15 },
  sing: { lids: "sung", lips: "la", y: 5, tilt: 11, arch: 4, blush: 0.9 },
  surprise: { lids: "wow", lips: "oh", y: 14, tilt: -2, arch: 11, blush: 0.5 }
};

/** Where someone's way of showing it is her own, by `art`, after their stills and character sheets: Sheena keeps most of it to herself, Mimi keeps nothing. */
const OWN_LOOKS: Record<string, Partial<Record<Expression, Partial<Look>>>> = {
  sheena: {
    smile: { y: 2, tilt: 0, arch: 7 },
    beam: { y: 4, tilt: 1, arch: 8 },
    joy: { lips: "beam", y: 5, tilt: 3, arch: 8 },
    worried: { y: 1, tilt: 10, arch: 3, blush: 0.6, look: [0.5, 0.5] },
    ponder: { look: [-0.6, 0.7], y: -2, tilt: 3 },
    shy: { lips: "wavy", look: [0.68, 0.35], blush: 1.55 },
    pout: { look: [0.85, 0.1], y: -3, tilt: -7, blush: 1.3 },
    surprise: { lips: "dot", y: 10, tilt: 5 }
  },
  mimi: {
    smile: { y: 3, tilt: -5, arch: 9 },
    joy: { lips: "laugh", y: 10, blush: 1.05 },
    worried: { lips: "timid", y: 5, tilt: 18 },
    shy: { lips: "wavy", tilt: 15 },
    pout: { lids: "half", y: -5, tilt: -14, blush: 1.5 }
  },
  // The president: a straight face. Being pleased is a corner of the mouth and eyes that go elsewhere.
  mei: {
    smile: { lips: "tiny", tilt: -3, arch: 2, blush: 0.19 },
    beam: { lips: "tiny", y: 2, tilt: -1, arch: 3, blush: 0.35, look: [0.45, 0.1] },
    joy: { lids: "open", lips: "smile", y: 3, tilt: 0, arch: 4, blush: 0.65, look: [0.42, 0.12] },
    calm: { lids: "open", lips: "flat", y: -2, tilt: -3, arch: 1, blush: 0, look: [0, 0.28] },
    soft: { lids: "nap", lips: "tiny", y: 1, tilt: 1, arch: 3, blush: 0.8 },
    worried: { lips: "flat", y: 0, tilt: 9, arch: 1, blush: 0.1, look: [-0.5, 0.5] },
    ponder: { y: -2, tilt: -4, arch: 1, blush: 0.1, look: [-0.8, 0.2] },
    shy: { lips: "tiny", tilt: 4, arch: 2, blush: 0.96, look: [-0.86, 0.55] },
    pout: { lips: "flat", y: -4, tilt: -8, blush: 0.3, look: [-0.5, 0] },
    surprise: { lids: "open", lips: "dot", y: 7, tilt: 2, arch: 4, blush: 0.28 }
  },
  // Everything shows, at once, and louder.
  yuzu: {
    smile: { y: 4, tilt: -3, arch: 10, blush: 0.8 },
    beam: { lips: "chirp", y: 6, arch: 9 },
    joy: { lips: "laugh", y: 10, arch: 10, blush: 1.1 },
    soft: { lips: "beam", y: 8, arch: 10 },
    worried: { lips: "timid", y: 6, tilt: 18, arch: 4 },
    ponder: { lips: "pout", y: 6, look: [0.6, -0.95] },
    shy: { lips: "smile", y: 4, tilt: 10, blush: 1.55, look: [-0.65, 0.35] },
    pout: { y: -5, tilt: -18, arch: 3, blush: 1.4 },
    surprise: { y: 19, arch: 14, blush: 0.9 }
  },
  // Not easily moved, and honest when she is.
  koito: {
    smile: { tilt: 0, arch: 3, blush: 0.2 },
    beam: { y: 4, tilt: 0, arch: 5, blush: 0.4 },
    joy: { y: 6, tilt: 0, arch: 6, blush: 0.8 },
    calm: { lips: "flat", tilt: 0, blush: 0.1 },
    soft: { lids: "open", lips: "tiny", y: 2, tilt: 2, arch: 4, blush: 0.65, look: [0.38, 0.22] },
    worried: { lips: "flat", tilt: 10, look: [0.4, 0.4] },
    ponder: { y: 2, tilt: 2, arch: 2, blush: 0.2, look: [0.45, -0.7] },
    shy: { lips: "wavy", tilt: 9, blush: 1.5, look: [0.95, 0.25] },
    pout: { lids: "half", y: -6, tilt: -4, blush: 0.3 },
    surprise: { lips: "dot", y: 11, tilt: 2, arch: 7, blush: 0.4 }
  },
  // Flawless for everyone else, and a child with 侑.
  touko: {
    smile: { y: 3, tilt: -1, arch: 7, blush: 0.5 },
    beam: { y: 6, tilt: 0, arch: 9, blush: 0.7 },
    joy: { lips: "beam", y: 7, tilt: 4, blush: 1.15 },
    calm: { lids: "open", lips: "smile", y: -1, arch: 4, look: [-0.24, 0.3] },
    soft: { lids: "nap", lips: "smile", y: 5, tilt: 3 },
    worried: { lips: "timid", y: 4, tilt: 16, arch: 4, blush: 0.7, look: [-0.4, 0.6] },
    ponder: { lips: "smile", y: 5, arch: 6, look: [0.7, -0.35] },
    shy: { y: 5, tilt: 14, blush: 1.9, look: [-0.7, 0.7] },
    pout: { y: -3, tilt: -6, arch: 2, blush: 1.25 },
    surprise: { lips: "ah", tilt: 8, blush: 1.1 }
  },
  // Cool, until 阳鞠 says anything at all.
  yori: {
    smile: { tilt: -2, arch: 2, blush: 0.1 },
    beam: { y: 2, tilt: -4, arch: 4, blush: 0.3 },
    joy: { lips: "beam", y: 4, tilt: 6, arch: 5, blush: 1.25 },
    calm: { lips: "flat", tilt: -1, arch: 1, blush: 0 },
    soft: { lids: "half", lips: "smile", y: 1, tilt: 4, arch: 4, blush: 1 },
    worried: { tilt: 11, look: [-0.4, 0.5] },
    ponder: { y: 0, tilt: 1, arch: 2, blush: 0.1, look: [0.35, -0.8] },
    shy: { lips: "wavy", tilt: 12, blush: 2, look: [-1, 0.15] },
    pout: { lids: "open", y: -4, tilt: -6, blush: 0.42, look: [-0.58, 0.08] },
    surprise: { lips: "dot", y: 9, tilt: 5, arch: 6, blush: 0.9 }
  },
  himari: {
    smile: { y: 5, tilt: -1, arch: 12, blush: 1 },
    beam: { y: 9, tilt: -1, arch: 13, blush: 1.1 },
    joy: { lips: "laugh", y: 11, tilt: 0, arch: 12, blush: 1.25 },
    calm: { lids: "arc", y: 3, tilt: 1, arch: 9, blush: 0.9 },
    soft: { lips: "beam", y: 8, arch: 12, blush: 1.2 },
    worried: { lips: "timid", y: 6, tilt: 17, arch: 6, blush: 0.8 },
    ponder: { lips: "dot", y: 8, tilt: 4, arch: 10, blush: 0.9, look: [0.5, -1] },
    shy: { y: 7, tilt: 13, arch: 8, blush: 1.8, look: [-0.5, 0.8] },
    pout: { y: -4, tilt: -14, arch: 6, blush: 1.6 },
    surprise: { y: 18, tilt: 0, arch: 15, blush: 1 }
  },
  // Sweet as long as someone is watching.
  airi: {
    smile: { lips: "tiny", y: 1, tilt: -1, arch: 4, blush: 0.55, look: [0.22, 0.08] },
    beam: { lips: "chirp", y: 2, tilt: -2, arch: 5, blush: 0.72 },
    joy: { lids: "arc", lips: "chirp", y: 5, tilt: -2, arch: 6, blush: 0.85 },
    calm: { lips: "smile", y: -2, tilt: -7, arch: 2, blush: 0.2 },
    soft: { lids: "half", lips: "smile", y: 0, tilt: -4, arch: 4, blush: 0.65 },
    worried: { lips: "flat", y: 1, tilt: 10, arch: 2, blush: 0.25 },
    cry: { lids: "open", lips: "wavy", y: 4, tilt: 14, arch: 4, blush: 1.35, look: [0.35, 0.1] },
    ponder: { lips: "smile", y: 1, tilt: -7, arch: 4, blush: 0.3, look: [0.85, -0.05] },
    shy: { lids: "open", lips: "timid", y: 2, tilt: 7, arch: 3, blush: 1.45, look: [-0.55, 0.25] },
    pout: { lids: "open", lips: "flat", y: -5, tilt: -11, arch: 1, blush: 0.25, look: [0.6, -0.08] },
    surprise: { lids: "wow", lips: "dot", y: 6, tilt: 3, arch: 6, blush: 0.45 }
  },
  // Always half afraid, even of being happy.
  hinako: {
    smile: { lids: "open", lips: "smile", y: 3, tilt: 6, arch: 5, blush: 0.9, look: [-0.32, 0.08] },
    beam: { lids: "open", lips: "chirp", y: 4, tilt: 7, arch: 5, blush: 1.0 },
    joy: { lids: "arc", lips: "chirp", y: 5, tilt: 6, arch: 6, blush: 1.1 },
    calm: { y: -1, tilt: 10, blush: 0.85 },
    soft: { lids: "arc", lips: "smile", y: 4, tilt: 8, arch: 5, blush: 1.05 },
    worried: { lips: "wavy", y: 4, tilt: 19, arch: 4, blush: 0.8, look: [0, 0.5] },
    cry: { lids: "open", lips: "wavy", y: 6, tilt: 20, arch: 6, blush: 1.6, look: [-0.2, -0.25] },
    ponder: { tilt: 13, blush: 0.85, look: [-0.4, 0.8] },
    asleep: { tilt: 9 },
    shy: { lids: "open", lips: "timid", y: 3, tilt: 16, arch: 4, blush: 1.65, look: [-0.7, 0.45] },
    pout: { lids: "open", lips: "pout", y: 0, tilt: 10, arch: 3, blush: 1.1, look: [0.48, 0.35] },
    sing: { tilt: 15, blush: 1.05 },
    surprise: { lids: "wow", lips: "oh", y: 6, tilt: 12, arch: 7, blush: 0.85 }
  },
  // Gentle, caring, and hopelessly devoted to 优.
  haruka: {
    smile: { y: 2, tilt: 4, arch: 6, blush: 0.85 },
    beam: { lips: "beam", y: 5, tilt: 2, arch: 8, blush: 1.0 },
    joy: { lids: "arc", lips: "laugh", y: 9, tilt: 1, arch: 10, blush: 1.15 },
    soft: { lids: "arc", lips: "smile", y: 5, tilt: 3, arch: 7, blush: 1.05 },
    worried: { lips: "wavy", y: 4, tilt: 16, arch: 4, blush: 0.75, look: [0.45, 0.35] },
    cry: { lids: "open", lips: "wavy", y: 6, tilt: 16, arch: 5, blush: 1.45, look: [0.25, -0.2] },
    shy: { lids: "open", lips: "timid", y: 3, tilt: 10, arch: 4, blush: 1.55, look: [0.72, 0.38] },
    pout: { lids: "open", lips: "pout", y: -4, tilt: -8, arch: 2, blush: 1.25, look: [0.75, 0.15] },
    surprise: { lids: "wow", lips: "oh", y: 12, tilt: 1, arch: 10, blush: 0.9 }
  },
  // Sunny and energetic, until 春香 catches her off guard.
  yu: {
    smile: { lips: "smile", y: 3, tilt: -2, arch: 8, blush: 0.65 },
    beam: { lips: "beam", y: 6, tilt: -3, arch: 9, blush: 0.85 },
    joy: { lids: "arc", lips: "laugh", y: 10, tilt: -3, arch: 11, blush: 1.1 },
    worried: { lips: "timid", y: 5, tilt: 15, arch: 5, blush: 0.7, look: [-0.4, 0.3] },
    cry: { lids: "open", lips: "wavy", y: 6, tilt: 17, arch: 6, blush: 1.45, look: [-0.2, -0.2] },
    shy: { lids: "open", lips: "timid", y: 3, tilt: 12, arch: 4, blush: 1.55, look: [-0.72, 0.35] },
    pout: { lids: "open", lips: "pout", y: -5, tilt: -14, arch: 2, blush: 1.2 },
    surprise: { lids: "wow", lips: "oh", y: 14, tilt: -2, arch: 12, blush: 0.85 }
  },
  // Quiet deer-girl songstress.
  kano: {
    smile: { lids: "open", lips: "smile", y: 1, tilt: 2, arch: 6, blush: 0.65 },
    beam: { lids: "open", lips: "beam", y: 5, tilt: 0, arch: 8, blush: 0.9 },
    joy: { lids: "arc", lips: "laugh", y: 8, tilt: 1, arch: 9, blush: 1.05 },
    soft: { lids: "arc", lips: "smile", y: 5, tilt: 3, arch: 7, blush: 0.95 },
    worried: { lips: "wavy", y: 3, tilt: 15, arch: 4, blush: 0.65, look: [0.35, 0.4] },
    cry: { lids: "open", lips: "wavy", y: 5, tilt: 16, arch: 5, blush: 1.4, look: [0.1, -0.22] },
    shy: { lids: "open", lips: "timid", y: 2, tilt: 11, arch: 4, blush: 1.4, look: [0.65, 0.35] },
    pout: { lids: "open", lips: "pout", y: -4, tilt: -9, arch: 2, blush: 1.05 },
    sing: { lids: "sung", lips: "la", y: 4, tilt: 5, arch: 5, blush: 0.85 },
    surprise: { lids: "wow", lips: "oh", y: 12, tilt: 0, arch: 10, blush: 0.6 }
  },
  // Radiant beret idol, always on stage.
  mahoro: {
    smile: { lids: "open", lips: "smile", y: 2, tilt: -3, arch: 8, blush: 0.75 },
    beam: { lids: "open", lips: "beam", y: 6, tilt: -3, arch: 10, blush: 0.95 },
    joy: { lids: "arc", lips: "laugh", y: 9, tilt: -4, arch: 11, blush: 1.15 },
    worried: { lips: "timid", y: 4, tilt: 16, arch: 5, blush: 0.85, look: [-0.45, 0.35] },
    cry: { lids: "open", lips: "wavy", y: 6, tilt: 16, arch: 6, blush: 1.45, look: [0, -0.24] },
    shy: { lids: "open", lips: "timid", y: 3, tilt: 12, arch: 4, blush: 1.45, look: [-0.72, 0.3] },
    pout: { lids: "open", lips: "pout", y: -5, tilt: -12, arch: 2, blush: 1.25 },
    sing: { lids: "sung", lips: "la", y: 5, tilt: 4, arch: 6, blush: 0.9 },
    surprise: { lids: "wow", lips: "oh", y: 13, tilt: -2, arch: 11, blush: 0.7 }
  },
  // Radiant cool-prince model, poised & confident, subtly flustered only around 玲奈子.
  mai: {
    smile: { lips: "smile", y: 2, tilt: -2, arch: 6, blush: 0.45 },
    beam: { lips: "beam", y: 5, tilt: -3, arch: 8, blush: 0.65 },
    joy: { lids: "arc", lips: "beam", y: 8, tilt: -2, arch: 9, blush: 0.95 },
    calm: { lids: "half", lips: "smile", y: -2, tilt: -2, arch: 3, blush: 0.25 },
    soft: { lids: "half", lips: "smile", y: 3, tilt: 1, arch: 6, blush: 0.85 },
    worried: { lips: "wavy", y: 2, tilt: 12, arch: 3, blush: 0.45, look: [0.35, 0.25] },
    cry: { lids: "open", lips: "wavy", y: 5, tilt: 15, arch: 5, blush: 1.3, look: [0.2, -0.18] },
    ponder: { lips: "flat", y: 2, tilt: -1, arch: 4, blush: 0.3, look: [0.65, -0.55] },
    shy: { lids: "open", lips: "timid", y: 3, tilt: 9, arch: 4, blush: 1.55, look: [0.78, 0.3] },
    pout: { lids: "open", lips: "pout", y: -4, tilt: -10, arch: 2, blush: 0.85, look: [0.55, 0.05] },
    surprise: { lids: "wow", lips: "oh", y: 8, tilt: 1, arch: 8, blush: 0.55 }
  },
  // Awkward anxious ex-loner trying her best to be cheerful, expressive panic & bashful blush.
  renako: {
    smile: { lips: "smile", y: 2, tilt: 1, arch: 6, blush: 0.72 },
    beam: { lips: "beam", y: 5, tilt: -1, arch: 8, blush: 0.95 },
    joy: { lids: "arc", lips: "laugh", y: 7, tilt: -2, arch: 9, blush: 1.15 },
    calm: { lids: "half", lips: "tiny", y: -3, tilt: 3, arch: 3, blush: 0.55 },
    soft: { lids: "half", lips: "smile", y: 3, tilt: 4, arch: 6, blush: 1.0 },
    worried: { lips: "wavy", y: 4, tilt: 17, arch: 5, blush: 0.85, look: [-0.5, 0.45] },
    cry: { lids: "open", lips: "wavy", y: 5, tilt: 18, arch: 6, blush: 1.65, look: [-0.25, -0.22] },
    ponder: { lips: "timid", y: 3, tilt: 8, arch: 5, blush: 0.65, look: [-0.55, -0.7] },
    shy: { lids: "open", lips: "wavy", y: 3, tilt: 15, arch: 4, blush: 1.85, look: [-0.88, 0.42] },
    pout: { lids: "open", lips: "pout", y: -5, tilt: -15, arch: 2, blush: 1.35, look: [-0.45, 0.12] },
    surprise: { lids: "wow", lips: "oh", y: 7, tilt: 6, arch: 8, blush: 0.95 }
  },
  // Twintail solo singer.
  mahoro2d: {
    joy: { lids: "arc", lips: "laugh", y: 10, tilt: -4, arch: 10, blush: 1.18 },
    worried: { lips: "wavy", y: 4, tilt: 15, arch: 3, blush: 0.55, look: [-0.3, 0.4] },
    cry: { lids: "open", lips: "wavy", y: 6, tilt: 17, arch: 6, blush: 1.55, look: [0, -0.22] },
    shy: { lids: "open", lips: "timid", y: 2, tilt: 12, arch: 3, blush: 1.65, look: [-0.82, 0.45] },
    pout: { lids: "open", lips: "pout", y: -6, tilt: -13, arch: 1, blush: 1.25 }
  }
};
export const liveLook = (art: string, expression: Expression): Look => ({ ...LIVE_LOOKS[expression], ...OWN_LOOKS[art]?.[expression] });

const TALK: Lips[] = ["chirp", "dot", "flat", "beam", "timid", "chirp"];
const QUIET: Lips[] = ["tiny", "chirp", "flat", "dot", "tiny"];
const SONG: Lips[] = ["la", "ah", "oh", "la", "chirp"];
/** Mouths that are open. */
const OPEN: ReadonlySet<Lips> = new Set(["beam", "chirp", "laugh", "roar", "oh", "dot", "wavy", "timid", "la", "ah"]);

/** Seconds a blink takes; it goes through the half-closed eyes that were drawn for it. */
const BLINK = 0.19;

export class LiveFace {
  lids: { L: Lids; R: Lids } = { L: "open", R: "open" };
  lips: Lips = "smile";
  /** How far the mouth has opened to its shape, 0..1. */
  part = 1;
  brows: Brows = { y: 0, tilt: 0, arch: 4 };
  /** Where the irises are, -1..1. */
  iris = { x: 0, y: 0 };
  /** Lower the lids over a moving iris, independently of blinking. */
  reading = 0;
  blush = 0.6;

  private eyes: Lids = "open";
  /** Between two kinds of eyes the lids pass the middle. */
  private passing = 0;
  private blinkIn = 1.8;
  private blink = 0;
  private again = false;
  private soundLeft = 0;
  private sound: Lips = "chirp";
  private started = false;

  constructor(private readonly art: string, private readonly roll: () => number = Math.random) {}

  /** `eyes` is where she looks if her expression doesn't say; `wink` (0..1) closes one eye. */
  step(dt: number, expression: Expression, eyes: { x: number; y: number }, talking: boolean, wink = 0, eyeOpen?: number, jaw = -1, book = false) {
    const look = liveLook(this.art, expression);
    const ease = this.started && dt ? 1 - Math.exp(-14 * dt) : 1;
    const glance = this.started && dt ? 1 - Math.exp(-16 * dt) : 1;
    this.started = true;
    for (const k of ["y", "tilt", "arch"] as const) this.brows[k] += (look[k] - this.brows[k]) * ease;
    this.blush += (look.blush - this.blush) * ease;
    const reading = book && this.art === "koito" && (expression === "calm" || expression === "smile" || expression === "soft");
    this.reading += (Number(reading) - this.reading) * ease;
    const [x, y] = (!reading && look.look) || [eyes.x, eyes.y];
    this.iris.x += (clamp(x, -1, 1) - this.iris.x) * glance;
    this.iris.y += (clamp(y, -1, 1) - this.iris.y) * glance;

    // Lids.
    const lidsAtRest = reading ? "open" : look.lids;
    if (lidsAtRest !== this.eyes) {
      this.eyes = lidsAtRest;
      this.passing = dt ? 0.05 : 0;
      this.blink = 0;
    }
    this.passing = Math.max(0, this.passing - dt);
    if (eyeOpen === undefined) this.blinkIn -= dt;
    if (eyeOpen === undefined && this.blinkIn < 0) {
      this.blink = BLINK;
      this.again = !this.again && this.roll() < 0.22;
      this.blinkIn = this.again ? 0.3 : 1.9 + this.roll() * 4.2;
    }
    this.blink = Math.max(0, this.blink - dt);
    const seeing = this.eyes === "open" || this.eyes === "wow" || this.eyes === "half";
    let lids = this.eyes;
    if (this.passing > 0) lids = "half";
    else if (seeing && eyeOpen !== undefined && eyeOpen < 0.94) lids = eyeOpen < 0.31 ? "nap" : "half";
    else if (seeing && this.blink > 0) lids = this.blink > BLINK * 0.72 || this.blink < BLINK * 0.28 ? "half" : "nap";
    this.lids.L = lids;
    this.lids.R = seeing && wink > 0.5 ? "arc" : seeing && wink > 0.1 ? "half" : lids;

    // Lips.
    let lips = look.lips;
    const singing = expression === "sing";
    let aperture = 1;
    if (!talking && jaw >= 0) {
      const reserved = this.art === "mei" || this.art === "airi" || this.art === "yori";
      const opening = jaw * (reserved && !singing && expression !== "cry" ? 0.73 : 1);
      if (expression === "cry") {
        lips = look.lips;
        if (OPEN.has(lips)) aperture = 0.55 + 0.45 * opening;
      } else if (expression === "beam" || expression === "joy" || expression === "shy") {
        lips = look.lips;
        if (OPEN.has(lips)) aperture = 0.36 + 0.64 * opening;
      } else if (opening < 0.1) {
        lips = reserved ? "tiny" : "smile";
      } else {
        if (expression === "surprise") lips = look.lips;
        else if (singing) lips = opening > 0.62 ? "ah" : "la";
        else lips = opening > 0.63 ? "ah" : opening > 0.29 ? "chirp" : "dot";
        if (OPEN.has(lips)) aperture = 0.36 + 0.64 * opening;
      }
    } else if (talking || singing) {
      this.soundLeft -= dt;
      if (this.soundLeft <= 0) {
        const from = singing ? SONG : this.art === "mei" || this.art === "koito" || this.art === "yori" ? QUIET : TALK;
        this.sound = from[Math.floor(this.roll() * from.length)];
        this.soundLeft = singing ? 0.28 + this.roll() * 0.55 : 0.08 + this.roll() * 0.1;
      }
      lips = this.sound;
    }
    if (lips !== this.lips) {
      this.part = OPEN.has(lips) ? (OPEN.has(this.lips) ? 0.75 : 0.35) : 0.85;
      this.lips = lips;
    }
    this.part += (aperture - this.part) * (dt ? 1 - Math.exp(-26 * dt) : 1);
  }
}
