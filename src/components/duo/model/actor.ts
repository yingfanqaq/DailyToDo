import type { Expression } from "../Face";
import type { Who } from "../lines";
import { mannerOf } from "../rig/manners";
import { Performer, Takeover } from "../rig/performer";
import { GROUND } from "../rig/skin";
import { Mimic } from "./faces";
import { type Move, moveOf, PER_METRE } from "./moves";
import { type Pose, POSE_KEYS, type PoseKey, poseOf, REST } from "./pose";
import { waysOf } from "./ways";

/** Someone who was built instead of drawn. Knows her pose and her face; `Figure` puts them on the model. */
export class ModelActor extends Performer<Move> {
  readonly mimic: Mimic;
  /** How high her head is right now, in metres. */
  tall = 1.93;
  /** Where her eyes are when she stands. */
  readonly eyeline: number;
  /** What pushes hair and clothes about, in metres a second. */
  readonly wind = { x: 0, y: 0 };
  /** How far she has walked since the last frame, in metres. */
  moved = 0;

  private readonly target: Pose = { ...REST };
  private readonly pose = new Takeover<PoseKey>(POSE_KEYS, REST);

  constructor(who: Who, to: -1 | 0 | 1, art: string) {
    super(who, to, art, mannerOf(art, who), (name) => moveOf(name, art));
    const { looks, eyes } = waysOf(art);
    this.mimic = new Mimic(looks);
    this.eyeline = eyes;
  }

  get shown(): Pose {
    return this.pose.shown;
  }
  get carried() {
    return this.motion.carried?.(this.t, this.self) ?? null;
  }
  get top() {
    return GROUND - this.tall * PER_METRE;
  }
  /** How far she is off the ground, negative in the air, as for the drawn girls. */
  get height() {
    return -this.shown.y * PER_METRE;
  }

  nudge(x: number, y: number) {
    this.wind.x += x / 90;
    this.wind.y -= y / 90;
  }

  step(dt: number, expression: Expression, talking: boolean) {
    const from = this.x;
    this.advance(dt);
    this.moved = (this.x - from) / PER_METRE;
    const { target, seen, wind } = this;
    poseOf(this.motion.draw(this.t, this.self), target);
    const { gaze } = target;
    target.nw += seen.x * 32 * gaze;
    target.np += seen.y * 17 * gaze;
    target.nr += seen.x * 4 * gaze;
    target.bw += seen.x * 9 * gaze;
    if (talking) {
      target.np += 2.4 * Math.sin(this.t * 9);
      target.nr += 1.8 * Math.sin(this.t * 5.3);
    }
    // After a pirouette she faces the same way again; no need to turn back.
    if (this.fresh) this.pose.shown.yaw -= 360 * Math.round((this.pose.shown.yaw - target.yaw) / 360);
    this.pose.follow(target, dt, this.fresh);
    this.fresh = false;
    const calm = Math.exp(-5 * dt);
    wind.x *= calm;
    wind.y *= calm;

    // Her head is on the way already, so the eyes only go the rest of it.
    const [x, y] = this.glance ?? [this.look.x - seen.x * 0.45 * gaze, this.look.y - seen.y * 0.4 * gaze];
    this.mimic.step(dt, this.mood ?? expression, { x, y }, talking, this.wink);
  }
}
