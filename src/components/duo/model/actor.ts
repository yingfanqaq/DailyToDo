import type { Expression } from "../Face";
import type { Who } from "../lines";
import { mannerOf } from "../rig/manners";
import { Performer, Takeover } from "../rig/performer";
import { GROUND } from "../rig/skin";
import { Mimic } from "./faces";
import { type Move, moveOf, PER_METRE } from "./moves";
import { type Pose, POSE_KEYS, type PoseKey, poseOf, REST } from "./pose";
import { reachesSleeve, waysOf } from "./ways";

/** Someone who was built instead of drawn. Knows her pose and her face; `Figure` puts them on the model. */
export class ModelActor extends Performer<Move> {
  readonly mimic: Mimic;
  /** How high her head is right now, in metres. */
  tall = 1.93;
  /** Where her eyes are when she stands. */
  readonly eyeline: number;
  readonly restingLook: { x: number; y: number };
  /** What pushes hair and clothes about, in metres a second. */
  readonly wind = { x: 0, y: 0 };
  /** How far she has walked since the last frame, in metres. */
  moved = 0;

  private readonly target: Pose = { ...REST };
  private readonly pose = new Takeover<PoseKey>(POSE_KEYS, REST);
  private readonly school: boolean;
  private reaching = false;

  constructor(who: Who, to: -1 | 0 | 1, art: string) {
    super(who, to, art, mannerOf(art, who), (name) => moveOf(name, art));
    const { looks, eyes } = waysOf(art);
    this.school = ["haruka", "yu", "mai", "renako"].includes(art);
    this.mimic = new Mimic(looks, Math.random, this.school);
    this.eyeline = eyes;
    this.self.myTall = () => this.tall;
    this.restingLook = { x: to * 0.8, y: to ? (art === "mai" ? 0.29 : art === "renako" ? -0.32 : 0) : 0 };
    if (this.school) {
      // The first paint is also the only paint when motion is reduced.
      this.look = { ...this.restingLook };
      poseOf(this.motion.draw(this.t, this.self), this.pose.shown);
    }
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
    if (this.art === "yu" && this.name === "stand") {
      const reaching = reachesSleeve(this.self, this.reaching);
      if (this.reaching !== reaching) this.fresh = true;
      this.reaching = reaching;
    }
    const reaction = this.reaction;
    if (reaction) {
      const { shift = 0, turn = 0, nod = 0, tilt = 0, left = 0, right = 0 } = reaction;
      target.nr += tilt;
      target.np += 22 * nod;
      target.nw += 35 * turn;
      if (this.name !== "hold" && this.name !== "hug" && !this.motion.front) {
        target.hx += shift / 1000;
        target.br -= 0.16 * shift;
        // Keep the fitted clearance from the skirt and between clapping palms.
        const fitted = this.school && (this.name === "walk" || this.name === "clap");
        if (!this.motion.carried && !fitted) {
          target.Lx += left / 480;
          target.Rx += right / 480;
          target.Lex += left / 60;
          target.Rex += right / 60;
        }
      }
    }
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
