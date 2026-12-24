import type { Who } from "../lines";
import { mannerOf } from "./manners";
import { type Held, type Motion, motionOf } from "./motions";
import { Performer, Takeover } from "./performer";
import { Physics } from "./physics";
import { clamp, isStep, type Pose, POSE_KEYS, type PoseKey, poseOf, REST, smooth } from "./pose";
import { PROPS } from "./rigs";
import { MIDDLE, type Skin } from "./skin";

/** One of the drawn girls on stage. */
export class Actor extends Performer<Motion> {
  /** What the hands hold right now. */
  held: Held | null = null;
  top = 90;

  readonly physics = new Physics();
  private readonly target: Pose = { ...REST };
  private readonly pose = new Takeover<PoseKey>(POSE_KEYS, REST, isStep);
  /** 0..1, so that things in her hands don't pop in and out. */
  private grip = 0;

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
    target.headTurn += seen.x * 0.75 * target.gaze;
    target.headNod += seen.y * 0.6 * target.gaze;
    target.headTilt += seen.x * 2.6 * target.gaze;
    target.turn += seen.x * 0.22 * target.gaze;
    if (talking) {
      target.headNod += 0.07 * Math.sin(this.t * 13);
      target.headTilt += 1.1 * Math.sin(this.t * 5.3);
    }
    this.pose.follow(target, dt, this.fresh);
    this.fresh = false;

    const holding = this.motion.held?.(this.t, self) ?? null;
    const swapped = holding && this.held && holding.what !== this.held.what && !(holding.what === "bitten" && this.held.what === "onigiri");
    this.grip = clamp(holding && !swapped ? this.grip + dt * 5 : this.grip - dt * 9);
    if (holding && (!swapped || this.grip === 0)) this.held = holding;
    else if (this.grip === 0) this.held = null;
    const head = skin.spots.head;
    const loose = this.physics.update(shown, { x: head.x + this.x, y: head.y }, dt);
    skin.solve(shown, loose);
    this.top = skin.spots.head.y - 300;
    const { held } = this;
    const prop = held && PROPS[held.what];
    if (prop) skin.hold(prop, MIDDLE + held.x, held.y, held.size * smooth(this.grip), held.turn ?? 0);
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
