import type { Who } from "../lines";
import { ARM_ROWS, type Arm, armSeam, cutAfter, fitSleeve, poseArm } from "./arm";
import type { Brows, Lids, Lips, LiveFace } from "./live";
import type { Held } from "./making";
import { clamp, type Pose, smooth } from "./pose";
import { lampGrip } from "./puppetMotion.mjs";

/** A piece in an atlas: its corners in the picture (0..1), then where it goes: x, y, width, height. */
export type Piece = [u0: number, v0: number, u1: number, v1: number, x: number, y: number, w: number, h: number];

/** A prop in its atlas, and how wide it is for its height. */
export type PropPiece = [u0: number, v0: number, u1: number, v1: number, aspect: number];

type Sided<K extends string> = `${K}L` | `${K}R`;
/** What a head consists of when a finished drawing was taken apart, instead of a face being drawn on it. */
export type LivePiece = "base" | "blush" | "flush" | Sided<"ball" | "iris" | "brow" | Lids> | Lips;
/** What not everyone has. */
type Extra = "ahoge" | Sided<"tail" | "bow">;

/** Hair and face, shared by all outfits; placed as in the 1024×1536 drawing. */
export interface HeadRig {
  back?: Piece;
  front: Piece;
  live?: Record<LivePiece, Piece> & Partial<Record<Extra, Piece>>;
}

/** A body in one outfit. Arms and legs are drawn hanging straight down from (0, 0), their joint. */
export interface BodyRig {
  torso: Piece;
  armL: Piece;
  armR: Piece;
  legL: Piece;
  legR: Piece;
  /** The long part of kimono sleeves, hanging from (0, 0). */
  bagL?: Piece;
  bagR?: Piece;
  /** Things worn on the head, placed like the head. */
  hat?: Piece;
  /** How easily it wobbles, 0..1. */
  hatSwing?: number;
  /** Shoulder and hip joints from the middle of the body, and heights in the drawing. */
  shoulder: [x: number, y: number];
  hip: [x: number, y: number];
  /** Where the body bends, and where the skirt or coat ends. */
  waist: number;
  hem: number;
  /** Lengths along the arm to elbow and wrist, along the leg to the ankle. */
  elbow: number;
  wrist: number;
  ankle: number;
  /** A cape: the arms come out from underneath. */
  cape?: boolean;
  /** How freely the lower part swings: 1 a skirt, 0 trousers. */
  swing: number;
}

export const MIDDLE = 512;
/** The soles of the feet. */
export const GROUND = 1476;
export const NECK = 604;
export const THEATRE = { head: 1.31, height: 0.60, width: 0.76, chin: 594 };
export const isTheatre = (art?: string) => art === "adachi" || art === "shimamura";
const SCHOOL = { head: 1.18, height: .80, width: .95, chin: 596 };
const NORMAL = { head: 1, height: 1, width: 1, chin: NECK };
export const proportions = (art: string) => isTheatre(art) ? THEATRE : art === "mai" || art === "renako" ? SCHOOL : NORMAL;
const RAD = Math.PI / 180;

/** What follows on its own, see physics.ts. Angles in degrees. */
export interface Loose {
  /** Hair from the roots to the tips, against hanging straight from the head. */
  hair: [number, number, number, number];
  /** Hair and skirt spreading (falling) or pressed down (rising). */
  hairFlare: number;
  skirt: number;
  skirtFlare: number;
  ahoge: number;
  legs: number;
  /** Twintails from the ribbons to the tips. */
  tails: { L: number[]; R: number[] };
}

export const STILL: Loose = { hair: [0, 0, 0, 0], hairFlare: 0, skirt: 0, skirtFlare: 0, ahoge: 0, legs: 0, tails: { L: [0, 0, 0, 0, 0, 0], R: [0, 0, 0, 0, 0, 0] } };

export type Grid = { piece: Piece; cols: number; rows: number; first: number; count: number; firstIndex: number; indices: number };
/** Places in a face taken apart; lids and mouth show whichever piece is on. */
type Slot = "base" | "blush" | "flush" | "ahoge" | "mouth" | Sided<"tail" | "bow" | "ball" | "iris" | "lid" | "brow">;
export type PartName = "back" | "front" | "hat" | "torso" | "armL" | "armR" | "bagL" | "bagR" | "legL" | "legR" | "prop" | Slot;
const GRID: Record<PartName, [cols: number, rows: number]> = {
  back: [14, 18],
  front: [18, 20],
  hat: [10, 8],
  torso: [12, 22],
  armL: [8, ARM_ROWS],
  armR: [8, ARM_ROWS],
  bagL: [2, 8],
  bagR: [2, 8],
  legL: [4, 18],
  legR: [4, 18],
  prop: [1, 1],
  tailL: [8, 30],
  tailR: [8, 30],
  bowL: [4, 6],
  bowR: [4, 6],
  base: [12, 14],
  ahoge: [3, 8],
  blush: [8, 2],
  flush: [8, 2],
  ballL: [3, 3],
  ballR: [3, 3],
  irisL: [2, 2],
  irisR: [2, 2],
  lidL: [6, 4],
  lidR: [6, 4],
  browL: [8, 1],
  browR: [8, 1],
  mouth: [4, 3]
};
/** Where the twintails are tied: outwards from the middle, and as high as in the drawing. */
const TIE = [226, 440] as const;
/** How far her irises go to the side, up and down. */
const ROAM = [11, 6] as const;

/** The head's movement as an SVG matrix, for the face drawn on top of it. */
export type Matrix = [number, number, number, number, number, number];

/** A place on a bent line: position, direction angle (screen, clockwise), in radians. */
interface Node {
  x: number;
  y: number;
  r: number;
}

/** Two bones and an end: directions (radians, clockwise from straight down) and stretch. */
export interface Limb {
  r1: number;
  s1: number;
  r2: number;
  s2: number;
  r3: number;
}

const wrap = (r: number) => Math.atan2(Math.sin(r), Math.cos(r));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Direction of (x, y), clockwise from straight down. */
const heading = (x: number, y: number) => Math.atan2(-x, y);

// Spacing, width and height around the original eye sockets, brow lift, mouth scale and gaze range.
const FIT: Record<string, [number, number, number, number, number, number]> = {
  mei:    [-5, 0.93, 0.94, 6, 0.91, 0.62],
  yuzu:   [-3, 0.94, 0.95, -3, 0.9, 0.85],
  sheena: [-4, 0.95, 0.96, -6, 0.9, 0.74],
  mimi:   [-6, 0.92, 0.94, -3, 0.82, 0.88],
  koito:  [-2, 0.94, 0.93, -3, 0.96, 0.74],
  touko:  [-5, 0.96, 1.02, 2, 0.88, 0.72],
  yori:   [-4, 0.97, 1.03, 2, 0.85, 0.67],
  himari: [-3, 0.94, 0.92, -5, 0.9, 0.9],
  airi:   [-7, 0.95, 1.07, 3, 1.03, 0.77],
  hinako: [-8, 1.02, 1, -2, 1.04, 0.9]
};
const ORIGINAL: typeof FIT[string] = [0, 1, 1, 0, 1, 1];
export const faceFit = (art: string) => FIT[art] ?? ORIGINAL;

/** A few open mouths were painted far taller than the space from nose to chin.
 * Resize around the mouth, not the top edge, so opening it doesn't raise the lip. */
export function lipFit(art: string, lips: Lips, piece: Piece) {
  const [, , , , x, y, w, h] = piece;
  const broad = lips === "laugh" || lips === "roar";
  const scale = art === "mahoro2d" ? 1 : Math.min(faceFit(art)[4], (broad ? 77 : 62) / w, (broad ? 52 : 46) / h);
  return { cx: x + w / 2, top: y + h * (1 - scale) * 0.47, scale };
}

/**
 * One girl in one outfit as a mesh. `solve` bends it into a pose: trunk and limbs follow
 * curved bones, the head is a dome that can turn a little, hair and skirt trail behind.
 */
export class Skin {
  /** x, y, u, v per point. */
  readonly points: Float32Array;
  readonly indices: Uint16Array;
  readonly parts: Partial<Record<PartName, Grid>> = {};
  readonly arms: Partial<Record<"L" | "R", Arm>> = {};
  readonly seam: ReturnType<typeof armSeam>;
  /** Stage coordinates to the upper arm's frame, centred on the elbow in radii. */
  readonly elbowFrame = { L: new Float32Array(6), R: new Float32Array(6) };
  readonly pivots: Partial<Record<"L" | "R", [number, number][]>> = {};
  /** Where the middle of the head and the hands ended up. */
  readonly spots = { head: { x: 0, y: 0 }, L: { x: 0, y: 0, r: 0 }, R: { x: 0, y: 0, r: 0 } };
  face: Matrix = [1, 0, 0, 1, 0, 0];
  faceTurn = 0;
  /** A vector face can use just the blank skin from a layered head. */
  baseOnly = false;
  /** What her face does, if it was taken apart. */
  live: Pick<LiveFace, "lids" | "lips" | "part" | "iris" | "reading"> & { brows: Brows } = {
    lids: { L: "open", R: "open" }, lips: "smile", part: 1, iris: { x: 0, y: 0 }, reading: 0, brows: { y: 0, tilt: 0, arch: 4 }
  };
  private readonly roam: [number, number] = [0, 0];
  /** Where a place on her chest or face is now. */
  private carry = (x: number, y: number): [number, number] => [x, y];

  readonly headScale: number;

  constructor(readonly who: Who, readonly head: HeadRig, readonly body: BodyRig, readonly art: string = who, readonly outfit = "uniform") {
    this.headScale = proportions(art).head;
    this.seam = armSeam(art, outfit, who);
    const pieces: Partial<Record<PartName, Piece>> = {
      back: head.back,
      front: head.front,
      hat: body.hat,
      torso: body.torso,
      armL: body.armL,
      armR: body.armR,
      bagL: body.bagL,
      bagR: body.bagR,
      legL: body.legL,
      legR: body.legR,
      prop: [0, 0, 1, 1, -0.5, -0.5, 1, 1],
      ...(head.live && { ...head.live, lidL: head.live.openL, lidR: head.live.openR, mouth: head.live.smile })
    };
    let points = 0;
    let indices = 0;
    for (const name of Object.keys(GRID) as PartName[]) {
      const piece = pieces[name];
      if (!piece) continue;
      const [cols, rows] = GRID[name];
      const cuts = name === "armL" || name === "armR" ? 2 : 0;
      const grid = { piece, cols, rows, first: points, count: (cols + 1) * (rows + 1), firstIndex: indices, indices: cols * (rows - cuts) * 6 };
      this.parts[name] = grid;
      points += grid.count;
      indices += grid.indices;
    }
    this.points = new Float32Array(points * 4);
    this.indices = new Uint16Array(indices);
    for (const g of Object.values(this.parts)) {
      this.cover(g);
      let i = g.firstIndex;
      for (let row = 0; row <= g.rows; row++) {
        if ((g === this.parts.armL || g === this.parts.armR) && cutAfter(row)) continue;
        for (let col = 0; col <= g.cols; col++) {
          if (row === g.rows || col === g.cols) continue;
          const p = g.first + row * (g.cols + 1) + col;
          this.indices.set([p, p + 1, p + g.cols + 1, p + 1, p + g.cols + 2, p + g.cols + 1], i);
          i += 6;
        }
      }
    }
  }

  /** Lays the picture of a part over its points. */
  private cover({ piece: [u0, v0, u1, v1], cols, rows, first }: Grid) {
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const at = (first + row * (cols + 1) + col) * 4;
        this.points[at + 2] = mix(u0, u1, col / cols);
        this.points[at + 3] = mix(v0, v1, row / rows);
      }
    }
  }

  /** Shows another piece in a place of her face. */
  private wear(slot: Slot, name: LivePiece) {
    const g = this.parts[slot];
    const piece = this.head.live?.[name];
    if (!g || !piece || g.piece === piece) return;
    g.piece = piece;
    this.cover(g);
  }

  /** What turns places in the picture of an iris into places in that of the white it lies on. */
  clipOf(side: "L" | "R"): [number, number, number, number] {
    const [iu0, iv0, iu1, iv1, ix, iy, iw, ih] = (this.parts[`iris${side}`] as Grid).piece;
    const [bu0, bv0, bu1, bv1, bx, by, bw, bh] = (this.parts[`ball${side}`] as Grid).piece;
    const [gx, gy] = this.roam;
    const sx = ((iw / (iu1 - iu0)) * (bu1 - bu0)) / bw;
    const sy = ((ih / (iv1 - iv0)) * (bv1 - bv0)) / bh;
    return [sx, sy, bu0 + ((ix + gx - bx) / bw) * (bu1 - bu0) - iu0 * sx, bv0 + ((iy + gy - by) / bh) * (bv1 - bv0) - iv0 * sy];
  }

  /** Puts a prop in her hands: its picture and shape, then middle, size and turn in the drawing. */
  hold([u0, v0, u1, v1, aspect]: PropPiece, x: number, y: number, size: number, turn: number, toss?: Held["toss"]) {
    const g = this.parts.prop;
    if (!g) return;
    let mx: number, my: number;
    let r = turn * RAD;
    if (toss) {
      // Flight stays in stage space even as the prop passes the face.
      const palm = this.spots[toss.hand];
      mx = mix(palm.x, x, toss.free);
      my = mix(palm.y, y, toss.free);
    } else {
      [mx, my] = this.carry(x, y);
      const [rx, ry] = this.carry(x + 10, y);
      r += Math.atan2(ry - my, rx - mx);
    }
    const [c, s] = [Math.cos(r), Math.sin(r)];
    const [w, h] = aspect > 1 ? [size, size / aspect] : [size * aspect, size];
    [[-1, -1, u0, v0], [1, -1, u1, v0], [-1, 1, u0, v1], [1, 1, u1, v1]].forEach(([i, j, u, v], n) => {
      const [dx, dy] = [(i * w) / 2, (j * h) / 2];
      this.points.set([mx + dx * c - dy * s, my + dx * s + dy * c, u, v], (g.first + n) * 4);
    });
  }

  solve(p: Pose, loose: Loose, lamp = false) {
    const { body } = this;
    const breath = p.breath;

    // Everything ends up here: squash and lean around the feet, then the way she moves.
    const wide = 1 + p.squash * 0.6;
    // Short bodies and a round head in the little theatre. Keep the feet planted,
    // but leave the head, including its face matrix, in its own proportions.
    const theatre = isTheatre(this.art);
    const { height: bodyScale, width: bodyWidth, chin } = proportions(this.art);
    const tall = (1 - p.squash) * bodyScale;
    const leanCos = Math.cos(p.lean * RAD);
    const leanSin = Math.sin(p.lean * RAD);
    const place = (x: number, y: number): [number, number] => {
      const dx = (x - MIDDLE) * wide * bodyWidth;
      const dy = (y - GROUND) * tall;
      return [MIDDLE + dx * leanCos - dy * leanSin + p.x, GROUND + dx * leanSin + dy * leanCos + p.y];
    };
    const put = (g: Grid, bend: (x: number, y: number) => [number, number]) => {
      const [, , , , x0, y0, w, h] = g.piece;
      let at = g.first * 4;
      for (let row = 0; row <= g.rows; row++) {
        for (let col = 0; col <= g.cols; col++) {
          const [bx, by] = bend(x0 + (w * col) / g.cols, y0 + (h * row) / g.rows);
          const [x, y] = place(bx, by);
          this.points[at] = x;
          this.points[at + 1] = y;
          at += 4;
        }
      }
    };

    // --- trunk: a line up from the waist and one down, each bending along its way
    const hipX = MIDDLE + p.hipX;
    const hipY = body.waist + p.hipY;
    const chestLength = body.waist - NECK;
    const skirtLength = Math.max(1, body.hem - body.waist);
    const up: Node[] = [{ x: hipX, y: hipY, r: p.tilt * RAD }];
    const STEPS = 12;
    for (let i = 1; i <= STEPS; i++) {
      const prev = up[i - 1];
      const r = (p.tilt + p.bend * smooth(i / STEPS / 0.8)) * RAD;
      const step = (chestLength * (1 + breath * 0.006)) / STEPS;
      up.push({ x: prev.x + Math.sin(r) * step, y: prev.y - Math.cos(r) * step, r });
    }
    // Sitting back on her heels, the hem rests on the floor in front of her shoes.
    const kneel = clamp(p.kneel);
    const room = GROUND - 4 - 62 * (1 - kneel) * smooth((p.hipY - 120) / 160) - hipY;
    const fits = clamp(room / skirtLength, 0.12, 1 + 0.08 * kneel);
    const flare = p.skirt + loose.skirtFlare * body.swing + (1 - fits) * (0.42 - 0.27 * kneel);
    const down: Node[] = [{ x: hipX, y: hipY, r: p.tilt * RAD }];
    for (let i = 1; i <= STEPS; i++) {
      const prev = down[i - 1];
      const s = i / STEPS;
      const r = (p.tilt * (1 - 0.7 * s) - loose.skirt * body.swing * s) * RAD;
      const step = (skirtLength * fits) / STEPS;
      down.push({ x: prev.x - Math.sin(r) * step, y: prev.y + Math.cos(r) * step, r });
    }
    const along = (line: Node[], at: number): Node => {
      const f = clamp(at, 0, 1) * STEPS;
      const i = Math.min(STEPS - 1, Math.floor(f));
      const [a, b] = [line[i], line[i + 1]];
      const k = f - i;
      return { x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), r: mix(a.r, b.r, k) };
    };
    const turnCos = Math.cos(p.turn * 26 * RAD);
    /** Turning: the near side comes to the middle, the front bulges over. */
    const turned = (u: number, half: number) => u * turnCos + p.turn * 24 * Math.max(0, 1 - (u / half) ** 2);
    const trunk = (x: number, y: number): [number, number] => {
      let u = x - MIDDLE;
      const t = body.waist - y;
      if (t >= 0) {
        const node = along(up, t / chestLength);
        const over = Math.max(0, t - chestLength);
        u = turned(u * (1 + breath * 0.012 * smooth(t / chestLength)), 190);
        return [node.x + u * Math.cos(node.r) + over * Math.sin(node.r), node.y + u * Math.sin(node.r) - over * Math.cos(node.r)];
      }
      const s = -t / skirtLength;
      const node = along(down, s);
      const over = Math.max(0, s - 1) * skirtLength * fits;
      u = turned(u, 290) * (1 + flare * Math.pow(clamp(s, 0, 1.1), 1.2));
      // The cloth rides over two bent knees and falls between them and at the sides.
      const fold = kneel * Math.sin(Math.PI * clamp(s));
      u *= 1 + 0.21 * fold;
      const lap = 43 * fold * (1 - smooth(Math.abs(Math.abs(u) - 83) / 116))
        + kneel * smooth(s) * (8 - 26 * smooth((Math.abs(u) - 95) / 178));
      return [node.x + u * Math.cos(node.r) - over * Math.sin(node.r), node.y + u * Math.sin(node.r) + over * Math.cos(node.r) - lap];
    };
    if (this.parts.torso) {
      // The top of the neck is a painted cut edge. Tuck only the first mesh
      // row under the jaw, keeping the collar and shoulder sockets in place.
      const topY = body.torso[5];
      const neckTop = theatre ? 482 : this.who === "sheena" ? 533 : 547;
      const overlap = this.art === "mahoro2d" ? 0 : Math.max(0, topY - neckTop);
      put(this.parts.torso, (x, y) => trunk(x, y === topY && (!theatre || Math.abs(x - MIDDLE) < 63) ? y - overlap : y));
    }

    // --- head: moves as one piece, but its surface shifts like a ball that turns
    const top = up[STEPS];
    const headR = top.r * 0.7 + p.headTilt * RAD;
    const neckX = top.x + p.headX + p.turn * 6;
    const neckY = top.y + p.headY + p.headNod * 6 - breath * 2 + (NECK - chin) * this.headScale / bodyScale;
    const headCos = Math.cos(headR);
    const headSin = Math.sin(headR);
    const onHead = (x: number, y: number): [number, number] => {
      const dx = (x - MIDDLE) * this.headScale;
      const dy = (y - NECK) * this.headScale;
      return [neckX + (dx * headCos - dy * headSin) / bodyWidth, neckY + (dx * headSin + dy * headCos) / bodyScale];
    };
    const TURN = 50;
    const NOD = 34;
    const dome = (x: number, y: number) => Math.max(0, 1 - ((x - MIDDLE) / 300) ** 2 - ((y - 400) / 330) ** 2);
    /** How far hair at a height has swung: sideways and up or down. */
    const swing = (depth: number, length: number, u: number): [number, number] => {
      const f = clamp(depth, 0, 1) * 4;
      let dx = 0;
      let dy = 0;
      for (let i = 0; i < 4; i++) {
        const part = clamp(f - i, 0, 1) * (length / 4);
        const r = loose.hair[i] * RAD;
        dx += Math.sin(r) * part;
        dy -= (1 - Math.cos(r)) * part;
      }
      return [dx + u * loose.hairFlare * depth, dy - Math.abs(loose.hairFlare) * depth * length * 0.16];
    };
    const [, , , , , backY, , backH] = this.head.back ?? this.head.front;
    const backTop = 330;
    const backLength = backY + backH - backTop;
    /** The longer it is the heavier it hangs. */
    const light = clamp(440 / backLength, 0.6, 1);
    const roomForHair = Math.max(0, GROUND - 58 - neckY);
    const tuck = this.art === "mai" ? kneel * clamp(1 - roomForHair * bodyScale / (560 * this.headScale), 0, .85) : 0;
    if (this.parts.back) {
      put(this.parts.back, (x, y) => {
        const [sx, sy] = swing((y - backTop) / backLength, backLength, x - MIDDLE);
        const fall = this.art === "airi" ? smooth((y - 418) / 490) : 0;
        const [hx, hy] = onHead(x + sx * light - p.headTurn * 16 + (x - MIDDLE) * .23 * fall, y + sy * light - p.headNod * 8);
        if (this.art === "mai") {
          const fold = kneel * smooth((y - 495) / 590);
          // Compress the whole free length into the lap before the tips
          // can hit the ground, keeping the curl visible in profile.
          const length = Math.max(0, hy - neckY);
          return [hx - (x - MIDDLE) * fold * .19, hy - length * tuck];
        }
        const down = Math.max(0, hy - GROUND + 45) * kneel;
        return [hx + (x - MIDDLE) * down / 440, hy - down * 0.9];
      });
    }
    const [, , , , , frontY, , frontH] = this.head.front;
    const frontTop = 380;
    const frontLength = frontY + frontH - frontTop;
    const lockTop = NECK - 44;
    const lockLength = Math.max(60, frontY + frontH - lockTop);
    const ahoge = loose.ahoge * RAD;
    const onFront = (x: number, y: number, wobble = 1): [number, number] => {
      const d = dome(x, y);
      const u = x - MIDDLE;
      let nx = x + p.headTurn * TURN * d - u * 0.05 * Math.abs(p.headTurn);
      const pivot = theatre ? smooth((y - 490) / (NECK - 490)) : 0;
      let ny = y + p.headNod * NOD * d * (1 - pivot * 0.72);
      if (this.art === "mei" && y > lockTop) {
        // Let the long side locks settle on the vest between her arms.
        nx -= u * .39 * smooth((y - lockTop) / 255);
      }
      if (this.art === "airi") {
        // A curved fringe at the temples and two free locks below the jaw.
        const fringe = smooth((y - 194) / 190) * smooth((470 - y) / 75);
        ny += fringe * (19 * smooth(Math.abs(u) / 125) + 4 * Math.sin(u / 19));
        nx += u * .12 * smooth((y - 412) / 330);
      }
      if (this.art === "hinako") {
        const tips = smooth((y - 276) / 220);
        nx -= u * .086 * tips;
        ny += 28 * smooth((y - 243) / 145) * smooth((167 - Math.abs(u)) / 87);
      }
      // Round the jaw locally without moving the braid, side locks or neck pivot.
      if (this.art === "airi" && y > 472 && y < 625) {
        const cheek = clamp(Math.abs(u) / 140);
        ny += 26 * cheek * (1 - cheek) * smooth((y - 472) / 65) * smooth((625 - y) / 35);
      }
      // Hair beside the cheeks is loose, the face itself is not; locks in front of the shoulders hang from the chin.
      const free = smooth((Math.abs(u) - 165) / 90);
      if (free > 0 && y > frontTop) {
        const [dx, dy] = swing((y - frontTop) / frontLength, frontLength, u);
        nx += dx * free;
        ny += dy * free;
      }
      if (free < 1 && y > lockTop) {
        const [dx, dy] = swing((y - lockTop) / lockLength, lockLength, u);
        nx += dx * (1 - free);
        ny += dy * (1 - free);
      }
      if (y < 104) {
        // Whatever sticks out on top wobbles around its root.
        const k = smooth((104 - y) / 60) * ahoge * wobble;
        const [rx, ry] = [u, y - 104];
        nx += rx * (Math.cos(k) - 1) - ry * Math.sin(k);
        ny += rx * Math.sin(k) + ry * (Math.cos(k) - 1);
      }
      return onHead(nx, ny);
    };
    if (this.parts.front) put(this.parts.front, (x, y) => onFront(x, y));
    if (this.parts.hat) put(this.parts.hat, (x, y) => onFront(x, y, body.hatSwing));
    if (this.head.live) this.putLive(p, loose, put, onHead, dome);

    const faceDome = dome(MIDDLE, 440);
    this.faceTurn = p.headTurn;
    const [fx, fy] = place(...onHead(MIDDLE + p.headTurn * TURN * faceDome, 440 + p.headNod * NOD * faceDome));
    const faceR = headR + p.lean * RAD;
    const narrow = (1 - 0.09 * Math.abs(p.headTurn)) * wide * this.headScale;
    const short = (1 - 0.05 * Math.abs(p.headNod)) * tall * this.headScale / bodyScale;
    const [fc, fs] = [Math.cos(faceR), Math.sin(faceR)];
    this.face = [
      fc * narrow,
      fs * narrow,
      -fs * short,
      fc * short,
      fx - fc * narrow * MIDDLE + fs * short * 440,
      fy - fs * narrow * MIDDLE - fc * short * 440
    ];
    const [hx, hy] = place(...onHead(MIDDLE, 380));
    this.spots.head = { x: hx, y: hy };

    /** A place in front of her: goes with the head at the face, with the chest below. */
    const onBody = (x: number, y: number): [number, number] => {
      const k = smooth((y - NECK + 40) / 90);
      if (k === 0) return onHead(x, y);
      const chest = trunk(x, y);
      if (k === 1) return chest;
      const head = onHead(x, y);
      return [mix(head[0], chest[0], k), mix(head[1], chest[1], k)];
    };
    // A rigid book crosses the waist. Continue the chest plane instead of
    // mapping the two cuffs to different folds over her knees.
    const page = lamp ? 0 : smooth(p.page);
    const inHand = (x: number, y: number): [number, number] => {
      if (lamp) return [x + p.hipX, y + p.hipY];
      const at = onBody(x, y);
      if (!page || y <= body.waist) return at;
      const u = turned(x - MIDDLE, 190);
      const v = y - body.waist;
      const c = Math.cos(up[0].r), s = Math.sin(up[0].r);
      return [mix(at[0], hipX + u * c - v * s, page), mix(at[1], hipY + u * s + v * c, page)];
    };
    this.carry = (x, y) => place(...inHand(x, y));

    // --- limbs
    /** Bends a part that hangs straight down along two bones and an end piece. */
    const limb = (g: Grid | undefined, x0: number, y0: number, at: Limb, len1: number, len2: number, knee: number) => {
      const N = 22;
      const cap = g ? Math.max(0, -g.piece[5]) : 0;
      const whole = g ? g.piece[5] + g.piece[7] : len2;
      const nodes: Node[] = [];
      let x = x0;
      let y = y0;
      const step = whole / N;
      const turn1 = at.r2 - at.r1;
      const turn2 = at.r3 - at.r2;
      const soft2 = 34;
      for (let i = 0; i <= N; i++) {
        const t = i * step;
        const k1 = smooth((t - len1 + knee) / (2 * knee));
        const k2 = smooth((t - len2 + soft2) / (2 * soft2));
        const r = at.r1 + turn1 * k1 + turn2 * k2;
        nodes.push({ x, y, r });
        const s = mix(mix(at.s1, at.s2, k1), 1, k2) * step;
        x -= Math.sin(r) * s;
        y += Math.cos(r) * s;
      }
      const bend = (u: number, t: number): [number, number] => {
        const f = clamp(t / whole, 0, 1) * N;
        const i = Math.min(N - 1, Math.floor(f));
        const [a, b] = [nodes[i], nodes[i + 1]];
        const k = f - i;
        const r = mix(a.r, b.r, k);
        const cx = mix(a.x, b.x, k) + (t < 0 ? -Math.sin(r) * t : 0);
        const cy = mix(a.y, b.y, k) + (t < 0 ? Math.cos(r) * Math.max(t, -cap) : 0);
        return [cx + u * Math.cos(r), cy + u * Math.sin(r)];
      };
      if (g) put(g, bend);
    };

    const armLength = body.wrist + 40;
    for (const side of ["L", "R"] as const) {
      const out = side === "L" ? -1 : 1;
      const v = (k: "a" | "e" | "w" | "k" | "x" | "y") => p[`${side}${k}`];
      // Raising an arm lifts the shoulder with it.
      const raise = Math.sin(clamp(mix(v("a") / 180, 0.1 + 0.5 * smooth((720 - v("y")) / 160), smooth(v("k")))) * Math.PI * 0.5);
      const spread = this.art === "koito" && this.outfit === "uniform" ? 15 * (1 - raise) : 0;
      const [sx, sy] = trunk(MIDDLE + out * (body.shoulder[0] + spread - raise * 10), body.shoulder[1] - raise * 18 - breath * 3);
      const base = along(up, (body.waist - body.shoulder[1]) / chestLength).r;
      // Outwards from hanging down, as the pose counts.
      let [upper, lower, s1, s2] = [v("a") * RAD, (v("a") + v("e")) * RAD, 1, 1];
      if (v("k") > 0) {
        const [tx, ty] = onBody(MIDDLE + out * v("x"), v("y"));
        const dx = tx - sx;
        const dy = ty - sy;
        const d = Math.max(1, Math.hypot(dx, dy));
        const half = armLength / 2;
        // The elbow drops down and out; what is missing in length points at the viewer.
        const drop = Math.sqrt(Math.max(0, half * half - (d / 2) ** 2)) * 0.86;
        const ex = sx + dx / 2 + out * drop * 0.56;
        const ey = sy + dy / 2 + drop * 0.82;
        const a = Math.hypot(ex - sx, ey - sy);
        const b = Math.hypot(tx - ex, ty - ey);
        // A hand at the face got there in front of the body, never around the outside: that
        // way round, the angle runs on without a jump wherever the hand goes.
        const angle = (dx1: number, dy1: number, most: number) => {
          const r = wrap((base - heading(dx1, dy1)) * out);
          return r > most ? r - 2 * Math.PI : r;
        };
        const k = smooth(v("k"));
        upper = mix(upper, angle(ex - sx, ey - sy, Math.PI), k);
        lower = mix(lower, angle(tx - ex, ty - ey, 145 * RAD), k);
        s1 = mix(s1, clamp(a / body.elbow, 0.3, 1.2), k);
        s2 = mix(s2, clamp(b / (armLength - body.elbow), 0.45, 1.2), k);
      }
      const at: Limb = { r1: base - out * upper, s1, r2: base - out * lower, s2, r3: 0 };
      at.r3 = at.r2 - out * v("w") * RAD;
      const g = side === "L" ? this.parts.armL : this.parts.armR;
      const amount = smooth(p[`${side}cradle`]);
      // Props keep their size in stage space. Invert the body's scale for
      // the two contact offsets only, leaving the cuff in local units.
      const palmX = v("x") + (lamp ? lampGrip.palmX * (1 / (wide * bodyWidth) - 1) : 0);
      const palmY = v("y") + (lamp ? lampGrip.below * (1 / tall - 1) : 0);
      const grip = amount > 0.0001 ? {
        target: inHand(MIDDLE + out * palmX, palmY), out, base, amount: amount > 0.9999 ? 1 : amount,
        wristTilt: v("w"), page, instrument: smooth(p.instrument)
      } : undefined;
      const arm = this.arms[side] = poseArm(sx, sy, at, body, grip);
      const joint = place(arm.ex, arm.ey);
      this.pivots[side] = [place(sx, sy), joint, place(arm.wx, arm.wy)];
      // Undo the stage's lean and non-uniform scale before comparing the two
      // contours. Texture coordinates alone cannot account for foreshortening.
      const local = this.elbowFrame[side];
      const c = Math.cos(arm.r1) / this.seam[1], s = Math.sin(arm.r1) / this.seam[1];
      const w = wide * bodyWidth;
      local[0] = c * leanCos / w - s * leanSin / tall;
      local[1] = -s * leanCos / w - c * leanSin / tall;
      local[2] = c * leanSin / w + s * leanCos / tall;
      local[3] = -s * leanSin / w + c * leanCos / tall;
      local[4] = -joint[0] * local[0] - joint[1] * local[2];
      local[5] = -joint[0] * local[1] - joint[1] * local[3];
      if (g) fitSleeve(g, this.points, body, arm, place, out, this.seam);
      const bag = side === "L" ? this.parts.bagL : this.parts.bagR;
      if (bag) {
        // The hanging sleeve gathers and spreads on the floor as she kneels.
        const { ex: ax, ey: ay, wx: bx, wy: by } = arm;
        const r = (loose.skirt * 1.5 - p.lean) * RAD * -1;
        const [, , , , , , width, length] = bag.piece;
        const across = clamp(Math.abs(bx - ax) / (width * 0.9), 0.55, 1);
        const tilt = (by - ay) * Math.sign(bx - ax || 1) * 0.6 / width;
        const spread = Math.max(0, (ay + by) / 2 + length - GROUND);
        put(bag, (u, t) => {
          const depth = t / length;
          const origin = (ay + by) / 2 + u * tilt;
          const drop = depth * clamp(GROUND - 4 - origin, 0, length);
          const fold = spread * depth * depth;
          const dx = u * across + fold * (out * 0.24 + u / width * 0.45);
          return [(ax + bx) / 2 + dx - Math.sin(r * depth) * drop, origin + Math.cos(r * depth) * drop];
        });
      }
      const [px, py] = place(arm.wx - Math.sin(arm.r3) * arm.reach, arm.wy + Math.cos(arm.r3) * arm.reach);
      this.spots[side] = { x: px, y: py, r: arm.r3 + p.lean * RAD };
    }

    const ankle = body.ankle;
    for (const side of ["l", "r"] as const) {
      const out = side === "l" ? -1 : 1;
      const [hx0, hy0] = [body.hip[0] * out * turnCos + p.turn * 6, body.hip[1] - body.waist];
      const tilt = p.tilt * RAD * 0.8;
      const jx = hipX + hx0 * Math.cos(tilt) - hy0 * Math.sin(tilt);
      const jy = hipY + hx0 * Math.sin(tilt) + hy0 * Math.cos(tilt) * (1 - 0.55 * kneel);
      let fx = MIDDLE + out * (body.hip[0] + p[`${side}x`]) + p.turn * 4;
      let fy = body.hip[1] + ankle + p[`${side}y`];
      if (p.dangle > 0) {
        const r = (loose.legs + out * 4) * RAD;
        fx = mix(fx, jx + Math.sin(r) * ankle, p.dangle);
        fy = mix(fy, jy + Math.cos(r) * ankle, p.dangle);
      }
      let dx = fx - jx;
      let dy = fy - jy;
      let d = Math.max(1, Math.hypot(dx, dy));
      if (d > ankle * 1.03) {
        dx *= (ankle * 1.03) / d;
        dy *= (ankle * 1.03) / d;
        d = ankle * 1.03;
      }
      // Bent knees go outwards a little and mostly towards the viewer.
      const bow = Math.sqrt(Math.max(0, ankle * ankle - d * d)) * (0.2 - 0.16 * kneel);
      const nx = (dy / d) * out;
      const ny = (-dx / d) * out;
      const kx = dx / 2 + nx * bow;
      const ky = dy / 2 + ny * bow;
      const half = ankle / 2;
      const at: Limb = {
        r1: heading(kx, ky),
        s1: Math.max(0.1, Math.hypot(kx, ky) / half),
        r2: heading(dx - kx, dy - ky),
        s2: Math.max(0.1, Math.hypot(dx - kx, dy - ky) / half),
        r3: -out * p[`${side}t`] * RAD + (p.dangle > 0 ? -loose.legs * RAD * 0.6 * p.dangle : 0)
      };
      limb(side === "l" ? this.parts.legL : this.parts.legR, jx, jy, at, half, ankle, 70);
    }
  }

  /** The layers of a face taken apart. What is further to the front goes further when she turns her head. */
  private putLive(p: Pose, loose: Loose, put: (g: Grid, bend: (x: number, y: number) => [number, number]) => void, onHead: (x: number, y: number) => [number, number], dome: (x: number, y: number) => number) {
    const { parts, live, roam } = this;
    const lay = (slot: Slot, depth: number, bend: (x: number, y: number) => [number, number] = (x, y) => [x, y]) => {
      const g = parts[slot];
      if (!g) return;
      put(g, (x0, y0) => {
        const [x, y] = bend(x0, y0);
        const d = dome(x, y) * depth;
        // The far side gets narrower.
        const u = x - MIDDLE;
        return onHead(x + p.headTurn * 50 * d - u * 0.05 * Math.abs(p.headTurn), y + p.headNod * 34 * d);
      });
    };
    lay("base", 0.74);
    if (this.baseOnly) return;
    lay("blush", 0.95);
    lay("flush", 0.95);
    const [spacing, width, height, lift, , gaze] = faceFit(this.art);
    roam[0] = live.iris.x * (ROAM[0] * gaze + 6 * live.reading);
    roam[1] = live.iris.y * (ROAM[1] * gaze + 18 * live.reading);
    for (const side of ["L", "R"] as const) {
      const out = side === "L" ? -1 : 1;
      this.wear(`lid${side}`, `${live.lids[side]}${side}`);
      const [, , , , ex, ey, ew, eh] = (parts[`ball${side}`] as Grid).piece;
      const eye = (x: number, y: number): [number, number] => [
        x + spacing * out + (x - ex - ew / 2) * (width - 1),
        y + (y - ey - eh / 2) * (height - 1) + (ey + eh - y) * .30 * live.reading
      ];
      lay(`ball${side}`, 0.98, eye);
      lay(`iris${side}`, 0.98, (x, y) => eye(x + roam[0], y + roam[1]));
      lay(`lid${side}`, 0.98, eye);
      const { y: up, tilt, arch } = live.brows;
      const [, , , , bx, by, bw, bh] = (parts[`brow${side}`] as Grid).piece;
      const [cx, cy] = [bx + bw / 2, by + bh / 2];
      const r = tilt * RAD * out;
      lay(`brow${side}`, 1.02, (x, y) => {
        const u = (x - cx) / (bw / 2);
        const dx = x - cx;
        const dy = y - cy - arch * (1 - u * u) + arch * 0.4;
        return [cx + out * spacing + dx * width * Math.cos(r) - dy * Math.sin(r), cy - up - lift + dx * Math.sin(r) + dy * Math.cos(r)];
      });
      // The tail hangs from its ribbon, whatever the head does.
      const tail = parts[`tail${side}`];
      if (tail) {
        const [tx, ty] = [MIDDLE + out * TIE[0], TIE[1]];
        const length = tail.piece[5] + tail.piece[7] - ty;
        const angles = loose.tails[side];
        const joints = angles.length;
        put(tail, (x, y) => {
          let [px, py] = [tx, ty];
          const s = clamp((y - ty) / length, 0, 1) * joints;
          let r = angles[0] * RAD;
          for (let i = 0; i < joints; i++) {
            const part = clamp(s - i, 0, 1);
            if (part === 0) break;
            const step = (part * length) / joints;
            // Integrate the centreline at the midpoint, but rotate the
            // cross-section by its own tangent, continuous across joints.
            const next = mix(r, angles[i] * RAD, part);
            const mid = (r + next) * 0.5;
            px += Math.sin(mid) * step;
            py += Math.cos(mid) * step;
            r = next;
          }
          const u = x - tx;
          const over = Math.min(0, y - ty);
          const [hx, hy] = onHead(px + u * Math.cos(r) + over * Math.sin(-r) - p.headTurn * 14, py - u * Math.sin(r) + over * Math.cos(r) - p.headNod * 5);
          // When she sits, the ends lie on the floor.
          const down = Math.max(0, hy - GROUND + 24);
          return [hx + out * down * 0.5, hy - down * 0.86];
        });
      }
      const flutter = (loose.tails[side][0] * 0.35 + loose.ahoge * 0.06) * RAD;
      lay(`bow${side}`, 0.5, (x, y) => {
        const [dx, dy] = [x - (MIDDLE + out * TIE[0]), y - 455];
        return [x + dy * flutter, y - dx * flutter];
      });
    }
    this.wear("mouth", live.lips);
    const mouth = (parts.mouth as Grid).piece;
    const { cx, top, scale } = lipFit(this.art, live.lips, mouth);
    // It opens downwards from the upper lip.
    lay("mouth", 1, (x, y) => [
      cx + (x - cx) * scale * (0.85 + 0.15 * live.part),
      top + scale * ((y - mouth[5]) * live.part + mouth[7] * (1 - live.part) * 0.2)
    ]);
    if (!parts.ahoge) return;
    const [, , , , ax, ay, aw, ah] = parts.ahoge.piece;
    const root = [ax + aw * 0.42, ay + ah];
    lay("ahoge", 1, (x, y) => {
      // Stiff where it grows, loose at the tip.
      const k = Math.pow(clamp((root[1] - y) / ah, 0, 1), 1.3) * loose.ahoge * RAD;
      const [dx, dy] = [x - root[0], y - root[1]];
      return [root[0] + dx * Math.cos(k) - dy * Math.sin(k), root[1] + dx * Math.sin(k) + dy * Math.cos(k)];
    });
  }
}
