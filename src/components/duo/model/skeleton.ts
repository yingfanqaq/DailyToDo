import { type Bone, Matrix4, type Object3D, Quaternion, Vector3 } from "three";
import { clamp, smooth } from "../rig/pose";
import type { Fit } from "./body";
import type { ArmKey, LegKey, Pose, PoseKey } from "./pose";

const DEG = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const { sin, sqrt, atan2 } = Math;

/** How the model names what we move. The left of the picture is the figure's own right. */
const BONES = {
  hips: "Pelvis",
  waist: "Spine",
  chest: "Spine4",
  neck: "Neck1",
  head: "Head1",
  Lcollar: "R_Clavicle",
  Lupper: "R_UpperArm",
  Lfore: "R_Forearm",
  Lhand: "R_Hand",
  Rcollar: "L_Clavicle",
  Rupper: "L_UpperArm",
  Rfore: "L_Forearm",
  Rhand: "L_Hand",
  lthigh: "R_Thigh",
  lcalf: "R_Calf",
  lfoot: "R_Foot",
  ltoe: "R_Toe0",
  rthigh: "L_Thigh",
  rcalf: "L_Calf",
  rfoot: "L_Foot",
  rtoe: "L_Toe0"
};
export type JointName = keyof typeof BONES;

/**
 * One bone, seen as if all of them stood straight in the T-pose: `turn` is how far it is turned
 * from there in the world, whatever way the bone itself points.
 */
export class Joint {
  readonly rest = new Vector3();
  readonly at = new Vector3();
  readonly turn = new Quaternion();
  private readonly frame = new Quaternion();
  private readonly frameBack = new Quaternion();
  private readonly start = new Quaternion();

  constructor(readonly bone: Object3D, readonly up: Joint | null) {
    bone.getWorldPosition(this.rest);
    this.at.copy(this.rest);
    (bone.parent as Object3D).getWorldQuaternion(this.frame);
    this.frameBack.copy(this.frame).invert();
    this.start.copy(bone.quaternion);
  }

  /** Puts the joint where its parent carries it. */
  carry() {
    if (this.up) this.at.copy(this.rest).sub(this.up.rest).applyQuaternion(this.up.turn).add(this.up.at);
    return this;
  }

  /** Where a point of the T-pose is now, if it goes along with this joint. */
  bring(p: Vector3, out: Vector3) {
    return out.copy(p).sub(this.rest).applyQuaternion(this.turn).add(this.at);
  }

  /** Hands `turn` over to the bone. */
  write() {
    const q = this.bone.quaternion;
    q.copy(this.frameBack);
    if (this.up) q.multiply(BACK.copy(this.up.turn).invert());
    q.multiply(this.turn).multiply(this.frame).multiply(this.start);
  }
}
const BACK = new Quaternion();

const q1 = new Quaternion();
const q2 = new Quaternion();
const m1 = new Matrix4();
const a1 = new Vector3();
const a2 = new Vector3();
const a3 = new Vector3();
const goal = new Vector3();
const goal2 = new Vector3();
const dir = new Vector3();
const pole = new Vector3();
const across = new Vector3();
const high = new Vector3();
const low = new Vector3();
const finger = new Vector3();
const palm = new Vector3();

/** Bend forward, turn and tilt, in degrees. */
const euler = (out: Quaternion, p: number, w: number, r: number) =>
  out
    .setFromAxisAngle(Y, w * DEG)
    .multiply(q2.setFromAxisAngle(X, p * DEG))
    .multiply(q2.setFromAxisAngle(Z, -r * DEG));

/** The angle from `a` to `b` around `axis`, all of them unit vectors. */
function around(axis: Vector3, a: Vector3, b: Vector3) {
  a1.copy(a).addScaledVector(axis, -a.dot(axis)).normalize();
  a2.copy(b).addScaledVector(axis, -b.dot(axis)).normalize();
  return atan2(a3.crossVectors(a1, a2).dot(axis), a1.dot(a2));
}

/** Two bones that have to reach `to`: which way each points, with the joint in between towards `pole`. */
function reach(from: Vector3, to: Vector3, a: number, b: number, towards: Vector3, minDist = 0.12) {
  dir.copy(to).sub(from);
  const far = dir.length();
  const d = Math.min(Math.max(far, minDist), (a + b) * 0.998);
  dir.divideScalar(far || 1);
  across.crossVectors(towards, dir).normalize();
  const c = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const s = sqrt(1 - c * c);
  high.crossVectors(dir, across).multiplyScalar(s).addScaledVector(dir, c).normalize();
  low.copy(dir).multiplyScalar(d).addScaledVector(high, -a).normalize();
}

/** Pushes point `p` outside a capsule from `segA` to `segB` of given `radius`, biased gently along `bias`. */
function clearCapsule(p: Vector3, segA: Vector3, segB: Vector3, radius: number, bias: Vector3) {
  cSeg.subVectors(segB, segA);
  const lenSq = cSeg.lengthSq();
  const u = lenSq > 1e-8 ? clamp(cDiff.subVectors(p, segA).dot(cSeg) / lenSq, 0, 1) : 0;
  cClose.copy(segA).addScaledVector(cSeg, u);
  cDiff.subVectors(p, cClose);
  const dist = cDiff.length();
  if (dist >= radius) return;
  if (dist < 1e-4) cDiff.copy(bias).normalize();
  else {
    cDiff.divideScalar(dist);
    const push = 0.35 * smooth((radius - dist) / (radius * 0.65));
    cDiff.addScaledVector(bias, push).normalize();
  }
  p.copy(cClose).addScaledVector(cDiff, radius);
}

const SIDES = [
  ["L", "l", -1],
  ["R", "r", 1]
] as const;

const FINGERS = [1, 2, 3, 4] as const;

/** The bones we move by hand, and how a pose gets onto them. */
export class Skeleton {
  kneel = 0;
  readonly joints: Record<JointName, Joint>;
  private readonly fingers: Array<{ joint: Joint; side: "L" | "R"; s: number; finger: 0 | 1 | 2 | 3 | 4; knuckle: 0 | 1 | 2 }> = [];
  private readonly thumb = new Vector3(0.5, -0.45, 0.75).normalize();
  private readonly pelvis: { frame: Matrix4 };
  private readonly body = new Quaternion();
  private readonly knees: Partial<Record<"l" | "r", Bone>>;

  /** `fit` is for bodies other than the one movements are written for. */
  constructor(bones: Record<string, Bone>, readonly fit: Fit | null = null) {
    this.knees = { l: bones.Knee_R, r: bones.Knee_L };
    const bone = (name: string) => {
      const found = bones[`ValveBipedBip01_${name}`];
      if (!found) throw new Error(`No bone ${name}`);
      return found;
    };
    const joints = {} as Record<JointName, Joint>;
    const add = (name: JointName, up: JointName | null) => (joints[name] = new Joint(bone(BONES[name]), up && joints[up]));
    add("hips", null);
    add("waist", "hips");
    add("chest", "waist");
    add("neck", "chest");
    add("head", "neck");
    for (const [S, s] of SIDES) {
      add(`${S}collar`, "chest");
      add(`${S}upper`, `${S}collar`);
      add(`${S}fore`, `${S}upper`);
      add(`${S}hand`, `${S}fore`);
      add(`${s}thigh`, "hips");
      add(`${s}calf`, `${s}thigh`);
      add(`${s}foot`, `${s}calf`);
      add(`${s}toe`, `${s}foot`);
    }
    this.joints = joints;
    for (const [S, , sign] of SIDES) {
      const own = BONES[`${S}hand`][0];
      for (const f of [0, ...FINGERS] as const) {
        let up: Joint = joints[`${S}hand`];
        for (const k of [0, 1, 2] as const) {
          up = new Joint(bone(`${own}_Finger${f}${k || ""}`), up);
          this.fingers.push({ joint: up, side: S, s: sign, finger: f, knuckle: k });
        }
      }
    }
    this.pelvis = { frame: (joints.hips.bone.parent as Object3D).matrixWorld.clone().invert() };
  }

  /** Bends her into `p`; afterwards every joint knows where it is. */
  solve(p: Pose) {
    this.kneel = clamp(p.kneel);
    const j = this.joints;
    const { body } = this;
    const size = this.fit?.legs ?? 1;
    euler(body, 0, p.yaw, 0);

    const { hips, waist, chest, neck, head } = j;
    hips.at.set(p.hx, p.hy, p.hz).multiplyScalar(size).add(hips.rest).applyQuaternion(body);
    hips.at.x += p.x;
    hips.at.y += p.y * size;
    hips.at.z += p.z;
    hips.turn.copy(body).multiply(euler(q1, p.hp, p.hw, p.hr));
    waist.carry().turn.copy(hips.turn).multiply(euler(q1, p.bp * 0.45, p.bw * 0.45, p.br * 0.45));
    chest.carry().turn.copy(waist.turn).multiply(euler(q1, p.bp * 0.55 - 1.3 * p.breath, p.bw * 0.55, p.br * 0.55));
    neck.carry().turn.copy(chest.turn).multiply(euler(q1, p.np * 0.4 + 0.6 * p.breath, p.nw * 0.4, p.nr * 0.4));
    head.carry().turn.copy(neck.turn).multiply(euler(q1, p.np * 0.6, p.nw * 0.6, p.nr * 0.6));

    for (const [S, s, sign] of SIDES) {
      this.arm(p, S, sign);
      this.leg(p, s, sign);
    }
    for (const name in j) j[name as JointName].write();
    // The patella's local halfway rotation avoids collapsing a blended ring
    // when the calf folds back against the thigh in seiza.
    this.knees.l?.quaternion.identity().slerp(j.lcalf.bone.quaternion, 0.5);
    this.knees.r?.quaternion.identity().slerp(j.rcalf.bone.quaternion, 0.5);
    hips.bone.position.copy(hips.at).applyMatrix4(this.pelvis.frame);
  }

  private arm(p: Pose, S: "L" | "R", s: number) {
    const v = (key: ArmKey) => p[(S + key) as PoseKey];
    const { hips, waist, chest, neck, head } = this.joints;
    const { [`${S}collar` as const]: collar, [`${S}upper` as const]: upper, [`${S}fore` as const]: fore, [`${S}hand` as const]: hand } = this.joints;
    const size = this.fit?.legs ?? 1;

    // Where the hand belongs, carried along by chest, head or hips.
    const onHead = clamp(v("head"));
    const onHips = clamp(v("hips"));
    a1.set(s * v("x"), v("y"), v("z"));
    this.fit?.bring(a1);
    chest.bring(a1, goal);
    if (onHead > 0) goal.lerp(head.bring(a1, goal2), onHead);
    if (onHips > 0) goal.lerp(hips.bring(a1, goal2), onHips);
    const frame = q1.copy(chest.turn);
    if (onHead > 0) frame.slerp(head.turn, onHead);
    if (onHips > 0) frame.slerp(hips.turn, onHips);
    finger.set(s * v("fx"), v("fy"), v("fz")).normalize().applyQuaternion(frame);
    palm.set(s * v("px"), v("py"), v("pz")).normalize().applyQuaternion(frame);
    pole.set(s * v("ex"), v("ey"), v("ez")).normalize().applyQuaternion(chest.turn);

    if (this.fit?.school) {
      // Keep school wrists out of the torso capsule and skull sphere during cross-body & overhead arcs.
      cBias.set(s, 0, 0.25).normalize().applyQuaternion(chest.turn);
      clearCapsule(goal, waist.at, neck.at, 0.105 * size, cBias);
      cHead.set(0, 0.125 * size, 0.01 * size).applyQuaternion(head.turn).add(head.at);
      clearCapsule(goal, cHead, cHead, 0.112 * size, cBias);
    }

    // The shoulder goes up and forward with the arm.
    chest.bring(upper.rest, a2);
    a2.subVectors(goal, a2).normalize().applyQuaternion(BACK.copy(chest.turn).invert());
    const lift = 24 * smooth((a2.y + 0.25) / 1.2);
    const ahead = 14 * smooth(a2.z);
    collar.carry().turn.copy(chest.turn).multiply(euler(q3, 0, -s * ahead, -s * lift));
    upper.carry();

    const a = fore.rest.distanceTo(upper.rest);
    const b = hand.rest.distanceTo(fore.rest);
    const minDist = this.fit?.school ? (a + b) * 0.38 : 0.12;
    reach(upper.at, goal, a, b, pole, minDist);
    if (this.fit?.school) {
      // Keep elbows clear of the ribcage during cross-chest / tug / nestle poses.
      cElbow.copy(upper.at).addScaledVector(high, a);
      cSeg.subVectors(chest.at, hips.at);
      const lenSq = cSeg.lengthSq();
      const u = lenSq > 1e-8 ? clamp(cDiff.subVectors(cElbow, hips.at).dot(cSeg) / lenSq, 0, 1) : 0;
      cClose.copy(hips.at).addScaledVector(cSeg, u);
      const eDist = cElbow.distanceTo(cClose);
      if (eDist < 0.112 * size) {
        const blend = smooth((0.112 * size - eDist) / (0.04 * size));
        cBias.set(s, -0.25, 0.15).normalize().applyQuaternion(chest.turn);
        pole.lerp(cBias, 0.72 * blend).normalize();
        reach(upper.at, goal, a, b, pole, minDist);
      }
    }
    // Bones turn the short way, and only part of what is left is a twist of the upper arm.
    out.set(s, 0, 0).applyQuaternion(collar.turn);
    upper.turn.setFromUnitVectors(out, high).multiply(collar.turn);
    a3.crossVectors(high, low);
    const bent = smooth((a3.length() - 0.1) / 0.5);
    if (bent > 0) {
      hinge.copy(a3).normalize();
      palmNow.set(0, -s, 0).applyQuaternion(upper.turn);
      const twist = around(high, palmNow, hinge) * 0.5 * bent;
      upper.turn.premultiply(q2.setFromAxisAngle(high, twist));
    }
    fore.carry();
    out.set(s, 0, 0).applyQuaternion(upper.turn);
    fore.turn.setFromUnitVectors(out, low).multiply(upper.turn);
    hand.carry();

    // The hand as it should be: fingers and palm say all.
    finger.lerp(low, 1 - clamp(v("k"))).normalize();
    if (this.fit?.school) {
      // Keep the wrist in a cone about the forearm, even halfway between two gestures.
      const limit = 64 * DEG;
      if (finger.dot(low) < Math.cos(limit)) {
        finger.addScaledVector(low, -finger.dot(low));
        if (finger.lengthSq() < 1e-8) finger.copy(across);
        finger.normalize().multiplyScalar(Math.sin(limit)).addScaledVector(low, Math.cos(limit));
      }
      if (Math.abs(palm.dot(finger)) > 0.999 || !palm.lengthSq()) {
        palm.copy(Math.abs(finger.z) < 0.9 ? Z : Y);
      }
    }
    palm.addScaledVector(finger, -palm.dot(finger)).normalize();
    a1.copy(finger).multiplyScalar(s);
    a2.copy(palm).negate();
    a3.crossVectors(a1, a2);
    hand.turn.setFromRotationMatrix(m1.makeBasis(a1, a2, a3));
    // Half of its twist happens in the forearm, as in a real one.
    palmNow.set(0, -1, 0).applyQuaternion(fore.turn);
    const roll = around(low, palmNow, palm);
    fore.turn.premultiply(q2.setFromAxisAngle(low, roll * 0.55));

    const curls = [v("t"), v("i"), v("m"), v("o"), v("o")];
    for (const f of this.fingers) {
      if (f.side !== S) continue;
      const c = curls[f.finger];
      if (f.finger === 0) {
        // The thumb folds across the palm.
        a1.set(s * this.thumb.x, this.thumb.y, this.thumb.z);
        a2.set(s * 0.75, -0.5, -0.35);
        a3.crossVectors(a1, a2).normalize();
        q2.setFromAxisAngle(a3, c * (f.knuckle === 0 ? 34 : 40) * DEG);
      } else {
        q2.setFromAxisAngle(Z, -s * c * [64, 88, 56][f.knuckle] * DEG);
        if (f.knuckle === 0) q2.premultiply(q3.setFromAxisAngle(Y, s * v("spread") * [0, -9, -2, 5, 11][f.finger] * DEG));
      }
      f.joint.turn.copy((f.joint.up as Joint).turn).multiply(q2);
      f.joint.write();
    }
  }

  private leg(p: Pose, side: "l" | "r", s: number) {
    const v = (key: LegKey) => p[(side + key) as PoseKey];
    const { [`${side}thigh` as const]: thigh, [`${side}calf` as const]: calf, [`${side}foot` as const]: foot, [`${side}toe` as const]: toe } = this.joints;
    const { body } = this;
    const size = this.fit?.legs ?? 1;
    foot.turn.copy(body).multiply(euler(q1, v("p"), s * v("t"), 0));
    // The foot turns around its ball.
    goal.copy(toe.rest);
    goal.x += s * v("x") * size;
    goal.y += v("y") * size;
    goal.z += v("z") * size;
    goal.applyQuaternion(body);
    goal.x += p.x;
    goal.y += p.y * size;
    goal.z += p.z;
    goal.add(a1.copy(foot.rest).sub(toe.rest).applyQuaternion(foot.turn));

    thigh.carry();
    pole.set(s * (v("k") + 0.5 * sin(v("t") * DEG)), 0, 1).normalize().applyQuaternion(body);
    reach(thigh.at, goal, calf.rest.distanceTo(thigh.rest), foot.rest.distanceTo(calf.rest), pole);
    // In a deep fold the ankle nearly meets the hip. The ankle IK pole can flip the
    // knees through the floor, so finish the bend from knee contact instead.
    const folded = smooth((this.kneel - 0.2) / 0.8);
    if (folded > 0) {
      const contact = this.fit?.school ? 0.06 : 0.085;
      const drop = clamp((thigh.at.y - (p.y + contact) * size) / calf.rest.distanceTo(thigh.rest), 0.2, 0.64);
      high.lerp(a1.set(-s * 0.045, -drop, sqrt(1 - drop * drop)).normalize().applyQuaternion(body), folded).normalize();
      low.lerp(a1.set(s * 0.045, this.fit?.school ? 0.069 : 0.11, -1).normalize().applyQuaternion(body), folded).normalize();
      across.crossVectors(high, low).normalize();
    }
    const straight = (joint: Joint, way: Vector3) => {
      a2.copy(way).negate();
      a3.crossVectors(across, a2).normalize();
      joint.turn.setFromRotationMatrix(m1.makeBasis(across, a2, a3));
    };
    straight(thigh, high);
    calf.carry();
    straight(calf, low);
    foot.carry();
    toe.carry();
    // On tiptoe the toes stay flat.
    const flat = clamp(1 - (v("y") + p.y) / 0.05) * clamp(v("p"), 0, 38);
    toe.turn.copy(foot.turn).multiply(q2.setFromAxisAngle(X, -flat * DEG));
  }
}

const q3 = new Quaternion();
const out = new Vector3();
const hinge = new Vector3();
const palmNow = new Vector3();
const cSeg = new Vector3();
const cClose = new Vector3();
const cDiff = new Vector3();
const cBias = new Vector3();
const cHead = new Vector3();
const cElbow = new Vector3();
