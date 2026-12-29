import { Vector3 } from "three";
import type { SchoolRole } from "./school";
import type { JointName } from "./skeleton";

type Point = [x: number, y: number, z: number];

/** One strand: what it hangs from, its bones, and where its loose end is in the T-pose. */
export interface Strand {
  from: JointName;
  bones: string[];
  tail: Point;
  /** How strongly it goes back into shape, how fast it calms down, and how heavy it is. */
  stiff: number;
  drag: number;
  weight: number;
  /** How far each bone may bend away, in degrees. */
  most: number;
  /** How thick it is where it touches her. */
  thick?: number;
  /** Cloth that lies on her legs and goes up with them. */
  skirt?: boolean;
}

/** What hair and skirt cannot go through: from one point of the T-pose to another, and how wide. */
export type Block = [from: JointName, a: Point, b: Point, wide: number];

/** How someone is built, in metres; `depth` is her outline from the side: height, front and back. */
export interface Build {
  shoulder: [x: number, y: number];
  arm: number;
  hip: number;
  head: number;
  eyes: number;
  crown: number;
  depth: Array<[y: number, front: number, back: number]>;
}

/** What comes along with a model. */
export interface Figurine extends Build {
  school?: SchoolRole;
  knee?: number;
  strands: Strand[];
  solid: Block[];
  /** The middle of her cheek in the model's own space, how large it is, and what is behind it. */
  cheek: [x: number, y: number, wide: number, high: number, behind: number];
}

/** The body all movements were written for: 鹿乃's. */
const WRITTEN: Build = {
  shoulder: [0.138, 1.506],
  arm: 0.542,
  hip: 1.014,
  head: 1.606,
  eyes: 1.7,
  crown: 1.935,
  depth: [[1.014, 0.225, -0.16], [1.192, 0.183, -0.14], [1.41, 0.196, -0.08], [1.7, 0.159, -0.04]]
};

/** Along straight lines from knot to knot, and on in the same direction. */
function along(from: number[], to: number[], value: number) {
  let i = 1;
  while (i < from.length - 1 && value > from[i]) i++;
  return to[i - 1] + ((value - from[i - 1]) / (from[i] - from[i - 1])) * (to[i] - to[i - 1]);
}

/** Brings places from the body they were written for to the same places on another one. */
export class Fit {
  readonly school: boolean;
  /** How long her legs and her arms are against the written ones. */
  readonly legs: number;
  readonly arms: number;
  private readonly ys: [number[], number[]];
  private readonly xs: [number[], number[]];

  constructor(private readonly own: Build & Pick<Figurine, "school">) {
    this.school = !!own.school;
    const w = WRITTEN;
    this.legs = own.hip / w.hip;
    this.arms = own.arm / w.arm;
    this.ys = [
      [0, w.hip, w.shoulder[1], w.head, w.eyes, w.crown],
      [0, own.hip, own.shoulder[1], own.head, own.eyes, own.crown]
    ];
    this.xs = [
      [0, w.shoulder[0], w.shoulder[0] + w.arm],
      [0, own.shoulder[0], own.shoulder[0] + own.arm]
    ];
  }

  /** Changes `p` in place. */
  bring(p: Vector3) {
    const front = p.z >= 0 ? 1 : 2;
    const at = (build: Build, y: number) => {
      const { depth } = build;
      if (y <= depth[0][0]) return depth[0][front];
      if (y >= depth[depth.length - 1][0]) return depth[depth.length - 1][front];
      return along(depth.map((d) => d[0]), depth.map((d) => d[front]), y);
    };
    const y = along(...this.ys, p.y);
    p.z *= at(this.own, y) / at(WRITTEN, p.y);
    p.x = Math.sign(p.x) * along(...this.xs, Math.abs(p.x));
    p.y = y;
    return p;
  }
}
