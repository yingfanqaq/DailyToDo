import type { Who } from "../lines";
import type { ArmBlend } from "./arm";
import { mannerOf } from "./manners";
import { type Held, type Motion, motionOf } from "./motions";
import { Performer, Takeover } from "./performer";
import { Physics } from "./physics";
import { createPuppetDriver } from "./puppetMotion.mjs";
import { clamp, isStep, type Pose, POSE_KEYS, type PoseKey, poseOf, REST, smooth } from "./pose";
import { PROPS } from "./rigs";
import { isTheatre, MIDDLE, type Skin } from "./skin";

/** One of the drawn girls on stage. */
export class Actor extends Performer<Motion> {
  /** What the hands hold right now. */
  held: Held | null = null;
  top = 90;

  readonly physics = new Physics();
  readonly driver = createPuppetDriver(this.physics.loose.tails);
  private readonly target: Pose = { ...REST };
  // Arm coordinates change meaning between FK, palm and cuff goals. Blend
  // the solved joints instead of interpolating incompatible coordinates.
  private readonly pose = new Takeover<PoseKey>(POSE_KEYS, REST, isStep);
  private readonly blend: ArmBlend = { from: {}, amount: 1 };
  private elapsed = 0;
  /** 0..1, so that things in her hands don't pop in and out. */
  private grip = 0;

  get motionTime() {
    return this.t;
  }

  /** `art` is whose ways of moving she has, see `manners.ts`. */
  constructor(who: Who, to: -1 | 0 | 1 = 0, art: string = who) {
    const manner = mannerOf(art, who);
    super(who, to, art, manner, (name) => manner.moves?.[name] ?? motionOf(name));
  }

  nudge(x: number, y: number) {
    this.physics.nudge(x, y);
  }

  /** Moves time on by `dt` seconds and bends the mesh into the new pose. */
  step(dt: number, skin: Skin, talking: boolean) {
    this.advance(dt);
    const { self, target, seen } = this;
    const { shown } = this.pose;
    poseOf(this.motion.draw(this.t, self), target);
    const reaction = this.reaction;
    if (reaction) {
      const { shift = 0, turn = 0, nod = 0, tilt = 0, left = 0, right = 0 } = reaction;
      target.headTilt += tilt;
      target.headNod += nod;
      target.headTurn += turn;
      // Keep hands on props and on the other actor during a close scene.
      if (this.name !== "hold" && this.name !== "hug" && !this.motion.front) {
        target.hipX += shift;
        target.bend -= 0.16 * shift;
        if (!this.motion.held) {
          target.La += left * (1 - target.Lk);
          target.Ra += right * (1 - target.Rk);
          target.Lw += left;
          target.Rw += right;
        }
      }
    }
    target.headTurn += seen.x * 0.56 * target.gaze;
    target.headNod += seen.y * 0.55 * target.gaze;
    target.headTilt += seen.x * 2.2 * target.gaze;
    target.turn += seen.x * 0.14 * target.gaze;
    if (talking) {
      target.headNod += 0.07 * Math.sin(this.t * 13);
      target.headTilt += 1.1 * Math.sin(this.t * 5.3);
    }
    // A larger head travels further when tilted towards the other girl.
    if (isTheatre(this.art)) {
      target.lean *= 0.56;
      target.headTilt *= 0.66;
      target.bend *= 0.78;
    }
    this.pose.follow(target, dt, this.fresh);
    if (this.fresh) {
      this.blend.from = { ...skin.arms };
      this.elapsed = 0;
    }
    this.elapsed += dt;
    // A short acceleration and deceleration leave the middle of the swing
    // at constant speed, even if a gesture has its own rising envelope.
    const u = clamp(this.elapsed / (this.name === "lamp" ? .42 : .64));
    this.blend.amount = u < .2 ? 3.125 * u * u : u > .8 ? 1 - 3.125 * (1 - u) ** 2 : (u - .1) / .8;
    this.fresh = false;

    const holding = this.motion.held?.(this.t, self) ?? null;
    const swapped = holding && this.held && holding.what !== this.held.what
      && !(holding.what === "bitten" && this.held.what === "onigiri")
      && !(holding.what === "matcha_bitten" && this.held.what === "matcha");
    this.grip = clamp(holding && !swapped ? this.grip + dt * 5 : this.grip - dt * 9);
    if (holding && (!swapped || this.grip === 0)) this.held = holding;
    else if (this.grip === 0) this.held = null;
    const head = skin.spots.head;
    const lamp = this.name === "lamp";
    const locked = lamp || !!this.held || this.name === "hold" || this.name === "hug";
    const pose = this.driver.step(shown, dt, locked, lamp ? target : undefined, smooth((this.t - 0.08) / 0.32));
    const loose = this.physics.update(pose, { x: head.x + this.x, y: head.y }, dt);
    skin.solve(pose, loose, lamp, this.blend);
    this.top = skin.spots.head.y - 300 * skin.headScale;
    const { held } = this;
    const prop = held && PROPS[held.what];
    if (prop) skin.hold(prop, MIDDLE + held.x, held.y, held.size * (held.fade ? 1 : smooth(this.grip)), held.turn ?? 0, held.toss);
  }

  get propOpacity() {
    return this.held?.fade ? smooth(this.grip) : 1;
  }

  /** How far she is off the ground, negative in the air. */
  get height() {
    return this.pose.shown.y;
  }

  /** Which arms are in front of the face or behind the back. */
  get arms(): { L: number; R: number } {
    return { L: this.pose.shown.Lz, R: this.pose.shown.Rz };
  }
}
