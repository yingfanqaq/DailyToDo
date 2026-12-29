import { type Bone, Quaternion, Vector3 } from "three";
import { clamp, smooth } from "../rig/pose";
import type { Block, Strand } from "./body";
import { Joint, type Skeleton } from "./skeleton";

const both = (make: (side: "L" | "R", s: 1 | -1) => Strand): Strand[] => [make("L", 1), make("R", -1)];

/** 鹿乃's own; other models bring theirs along. */
export const STRANDS: Strand[] = [
  ...both((S, s) => ({ from: "head", bones: [`Twintail_${S}`, `Twintail_002_${S}`, `Twintail_004_${S}`], tail: [s * 0.5, 0.52, -0.37], stiff: 1.5, drag: 0.16, weight: 0.5, most: 55, thick: 0.05 })),
  ...both((S, s) => ({ from: "head", bones: [`SideHair_${S}`, `SideHair1_${S}`], tail: [s * 0.045, 1.53, 0.115], stiff: 2.4, drag: 0.2, weight: 0.3, most: 26 })),
  { from: "head", bones: ["FrontHair"], tail: [0, 1.72, 0.18], stiff: 5, drag: 0.22, weight: 0.1, most: 9 },
  ...both((S, s) => ({ from: "head", bones: [`FrontHair_${S}`], tail: [s * 0.08, 1.72, 0.15], stiff: 5, drag: 0.22, weight: 0.1, most: 9 })),
  { from: "head", bones: ["Ahoge_002", "Ahoge_003"], tail: [0.03, 1.965, 0.05], stiff: 1.6, drag: 0.06, weight: 0, most: 42 },
  ...both((S, s) => ({ from: "chest", bones: [`Chestribbon_${S}`, `Chestribbon_001_${S}`], tail: [s * 0.06, 1.38, 0.19], stiff: 3, drag: 0.2, weight: 0.2, most: 18 })),
  { from: "hips", bones: ["Backribbon_L"], tail: [0.12, 1.06, -0.2], stiff: 4, drag: 0.2, weight: 0.1, most: 14 },
  { from: "hips", bones: ["Backribbon_R"], tail: [-0.37, 1.1, -0.1], stiff: 4, drag: 0.2, weight: 0.1, most: 14 },
  { from: "hips", bones: ["BackribbonTail_L", "BackribbonTail2_L"], tail: [-0.03, 0.84, -0.32], stiff: 1.8, drag: 0.18, weight: 0.3, most: 24 },
  { from: "hips", bones: ["BackribbonTail_R", "BackribbonTail2_R"], tail: [-0.34, 0.6, -0.58], stiff: 1.8, drag: 0.18, weight: 0.3, most: 24 },
  // The skirt keeps its shape: it sways, and gives way to her knees.
  { from: "hips", bones: ["aLowersdSkirt"], tail: [0, 0.86, 0.36], stiff: 3.4, drag: 0.2, weight: 0.05, most: 30, thick: 0.03, skirt: true },
  ...both((S, s) => ({ from: "hips", bones: [`aLowersdSkirt_${S}`], tail: [s * 0.24, 0.9, 0.3], stiff: 3.4, drag: 0.2, weight: 0.05, most: 30, thick: 0.03, skirt: true })),
  { from: "hips", bones: ["asdSkirt_L", "adSkirt1_L"], tail: [0.37, 0.9, 0.02], stiff: 3.6, drag: 0.2, weight: 0.05, most: 20, skirt: true },
  { from: "hips", bones: ["asdSkirt_R"], tail: [-0.35, 0.9, 0.02], stiff: 3.4, drag: 0.2, weight: 0.05, most: 30, skirt: true },
  ...both((S, s) => ({ from: "hips", bones: [`BackSkirt_${S}`], tail: [s * 0.2, 0.8, -0.23], stiff: 3.4, drag: 0.2, weight: 0.05, most: 50, skirt: true })),
  { from: "hips", bones: ["BackSkirt"], tail: [0, 0.88, -0.22], stiff: 3.4, drag: 0.2, weight: 0.05, most: 50, skirt: true },
  { from: "rthigh", bones: ["LegasdRibbon_L", "LegasdRibbon2_L"], tail: [0.151, 0.59, 0.05], stiff: 0.8, drag: 0.08, weight: 1, most: 50 },
  { from: "lthigh", bones: ["LegasdRibbon_R", "LegadRibbon2_R"], tail: [-0.151, 0.59, 0.05], stiff: 0.8, drag: 0.08, weight: 1, most: 50 }
];

export const SOLID: Block[] = [
  ["head", [0, 1.73, 0.01], [0, 1.73, 0.01], 0.14],
  ["chest", [0, 1.46, 0.03], [0, 1.24, 0.04], 0.13],
  ["hips", [0, 1.12, 0.03], [0, 1.0, 0.03], 0.17],
  ["lthigh", [-0.077, 0.98, 0.04], [-0.077, 0.6, 0.04], 0.085],
  ["rthigh", [0.077, 0.98, 0.04], [0.077, 0.6, 0.04], 0.085]
];

const STEP = 1 / 60;
const v = new Vector3();
const w = new Vector3();
const axis = new Vector3();
const q = new Quaternion();
const back = new Quaternion();
const out = new Vector3();
const leg = new Vector3();
const DOWN = new Vector3(0, -1, 0);

class Link {
  private readonly joint: Joint;
  /** From the bone to its end in the T-pose, as a direction and a length. */
  private readonly way = new Vector3();
  private readonly long: number;
  private readonly end = new Vector3();
  private readonly before = new Vector3();
  private fresh = true;

  constructor(private readonly skeleton: Skeleton, bone: Bone, up: Joint, tail: Vector3, private readonly strand: Strand) {
    this.joint = new Joint(bone, up);
    this.way.copy(tail).sub(this.joint.rest);
    this.long = this.way.length();
    this.way.normalize();
  }

  get as() {
    return this.joint;
  }

  /** `push` is what moves the air around her, in metres a second. */
  step(solid: Solid[], push: Vector3, steps: number) {
    const { joint, way, long, end, before, strand } = this;
    const up = joint.up as Joint;
    joint.carry();
    const rest = axis.copy(way);
    if (strand.skirt && up === this.skeleton.joints.hips) this.drape(rest);
    rest.applyQuaternion(up.turn);
    // Below the first fold the cloth hangs down again, whatever holds it up there.
    if (strand.skirt && up !== this.skeleton.joints.hips) {
      // A skirt with a second row of bones needs to drape over the knees before turning down.
      const front = smooth((strand.tail[2] - 0.05) / 0.1);
      const fold = this.skeleton.fit?.school ? 0.28 : 1;
      rest.lerp(w.copy(way).applyQuaternion(this.skeleton.joints.hips.turn), 0.8 * (1 - fold * front * this.skeleton.kneel)).normalize();
    }
    if (this.fresh) {
      this.fresh = false;
      end.copy(rest).multiplyScalar(long).add(joint.at);
      before.copy(end);
    }
    const most = strand.most * (Math.PI / 180);
    for (let i = 0; i < steps; i++) {
      v.copy(end).sub(before).multiplyScalar(1 - strand.drag);
      before.copy(end);
      end.add(v).addScaledVector(rest, strand.stiff * STEP * long);
      end.y -= strand.weight * STEP * long;
      end.addScaledVector(push, STEP * long);
      for (const s of solid) s.keepOut(end, strand.thick ?? 0.02);
      // The floor.
      if (end.y < 0.03) end.y = 0.03;
      v.copy(end).sub(joint.at).normalize();
      const off = v.angleTo(rest);
      if (off > most) {
        // As far as it goes, and there it stops.
        w.crossVectors(rest, v).normalize();
        v.copy(rest).applyQuaternion(q.setFromAxisAngle(w, most));
        before.lerp(end, 0.5);
      }
      end.copy(v).multiplyScalar(long).add(joint.at);
    }
    v.copy(end).sub(joint.at).normalize();
    joint.turn.setFromUnitVectors(w.copy(way).applyQuaternion(up.turn), v).multiply(up.turn);
    joint.write();
  }

  /** Raises a piece of the skirt as far as the legs under it need. */
  private drape(rest: Vector3) {
    const { joint } = this;
    const { hips, lthigh, rthigh, lcalf, rcalf } = this.skeleton.joints;
    back.copy(hips.turn).invert();
    out.set(rest.x, 0, rest.z).normalize();
    const hang = rest.angleTo(DOWN);
    let raise = 0;
    for (const [thigh, calf] of [[lthigh, lcalf], [rthigh, rcalf]]) {
      leg.copy(calf.at).sub(thigh.at).applyQuaternion(back).normalize();
      // On top of her thigh, most of the way to the knee, seen from where the cloth starts.
      v.copy(thigh.at).sub(joint.at).applyQuaternion(back).addScaledVector(leg, 0.36);
      w.set(out.x, 1, out.z).addScaledVector(leg, -(out.x * leg.x + leg.y + out.z * leg.z)).normalize();
      v.addScaledVector(w, 0.12 + 0.025 * this.skeleton.kneel);
      const need = v.angleTo(DOWN) - hang;
      v.y = 0;
      const beside = v.lengthSq() < 1e-4 ? 0 : v.angleTo(out);
      raise = Math.max(raise, need * smooth(1.5 - beside / 0.9));
    }
    if (this.skeleton.fit?.school) {
      // Drape the centre pleats across the knees without fanning the side panels into a partner.
      const front = smooth((out.z - 0.08) / 0.48);
      raise *= 1 - this.skeleton.kneel * (0.91 - 0.775 * front);
    }
    if (raise > 0) rest.applyAxisAngle(w.crossVectors(DOWN, out).normalize(), Math.min(raise, 1.5));
  }

  /** Moves along with her when she is put somewhere else. */
  shift(by: Vector3) {
    this.end.add(by);
    this.before.add(by);
  }
}

class Solid {
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly restA: Vector3;
  private readonly restB: Vector3;

  constructor(private readonly joint: Joint, a: [number, number, number], b: [number, number, number], private readonly wide: number) {
    this.restA = new Vector3(...a);
    this.restB = new Vector3(...b);
  }

  follow() {
    this.joint.bring(this.restA, this.a);
    this.joint.bring(this.restB, this.b).sub(this.a);
  }

  keepOut(p: Vector3, thick: number) {
    w.copy(p).sub(this.a);
    const t = clamp(w.dot(this.b) / (this.b.lengthSq() || 1));
    w.addScaledVector(this.b, -t);
    const d = w.length();
    const least = this.wide + thick;
    if (d < least && d > 1e-6) p.addScaledVector(w, (least - d) / d);
  }
}

/** Hair, ribbons and skirt: they lag behind whatever they hang from, and swing. */
export class Springs {
  private readonly links: Link[] = [];
  private readonly solid: Solid[];
  private readonly push = new Vector3();
  private left = 0;

  constructor(skeleton: Skeleton, bones: Record<string, Bone>, strands: Strand[], solid: Block[]) {
    for (const strand of strands) {
      let up = skeleton.joints[strand.from];
      strand.bones.forEach((name, i) => {
        const next = strand.bones[i + 1];
        const tail = next ? bones[next].getWorldPosition(new Vector3()) : new Vector3(...strand.tail);
        const link = new Link(skeleton, bones[name], up, tail, strand);
        this.links.push(link);
        up = link.as;
      });
    }
    this.solid = solid.map(([from, a, b, wide]) => new Solid(skeleton.joints[from], a, b, wide));
  }

  /** `wind` is a push from outside in metres a second; `moved` is how far she has walked, which the hair has yet to notice. */
  step(dt: number, wind: { x: number; y: number }, moved: number) {
    this.left = Math.min(this.left + dt, 5 * STEP);
    const steps = Math.floor(this.left / STEP + 1e-6);
    this.left -= steps * STEP;
    for (const s of this.solid) s.follow();
    this.push.set(wind.x, wind.y, 0);
    if (moved) for (const link of this.links) link.shift(v.set(-moved, 0, 0));
    for (const link of this.links) link.step(this.solid, this.push, steps);
  }

  /** Lets everything come to rest, for a picture that doesn't move. */
  settle() {
    for (let i = 0; i < 60; i++) this.step(STEP, { x: 0, y: 0 }, 0);
  }
}
