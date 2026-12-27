import type { Expression } from "../Face";
import type { Who } from "../lines";
import { gestureOf } from "./gestures";
import { type Manner, selfOf } from "./manners";
import type { MotionName, Self, Timing } from "./motions";

/** How fast a new movement takes over from the old one (1/s). */
const TAKEOVER = 9;
/** Twice around her head and more, without much of a break. */
const DIZZY = 4 * Math.PI;
/** Already choreographed separately for each role, or tied to exact stage coordinates. */
const SCRIPTED = new Set<MotionName>(["stand", "wave", "sit", "sleep", "read", "study", "lamp", "boomerang"]);

/**
 * Pose values that can be sent somewhere else at any moment: what is left of the old movement
 * fades away on top of the new one, speed included, so nothing ever snaps.
 */
export class Takeover<K extends string> {
  readonly shown: Record<K, number>;
  private readonly speed: Record<K, number>;
  private readonly rest: Record<K, number>;
  private readonly restSpeed: Record<K, number>;

  /** `isStep` picks the values that have no halfway. */
  constructor(private readonly keys: readonly K[], start: Record<K, number>, private readonly isStep: (key: K) => boolean = () => false) {
    const none = () => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
    this.shown = { ...start };
    this.speed = none();
    this.rest = none();
    this.restSpeed = none();
  }

  /** One step towards `target`; `fresh` says that this is the first one of a new movement. */
  follow(target: Record<K, number>, dt: number, fresh: boolean) {
    const { shown, speed, rest, restSpeed } = this;
    for (const k of this.keys) {
      if (this.isStep(k)) {
        shown[k] = target[k];
        continue;
      }
      if (fresh) {
        rest[k] = shown[k] - target[k];
        restSpeed[k] = speed[k];
      }
      // Critically damped, solved exactly, so any frame rate gives the same curve.
      const w = TAKEOVER;
      const decay = Math.exp(-w * dt);
      const c = restSpeed[k] + w * rest[k];
      const next = (rest[k] + c * dt) * decay;
      restSpeed[k] = (restSpeed[k] - w * c * dt) * decay;
      rest[k] = next;
      const value = target[k] + next;
      if (dt > 0) speed[k] = (value - shown[k]) / dt;
      shown[k] = value;
    }
  }
}

/**
 * Someone on stage, whether drawn or built: which movement she is in, where she walks and what
 * she looks at. How the movement looks on her is up to the two kinds of actors.
 */
export abstract class Performer<M extends Timing = Timing> {
  readonly self: Self;
  /** Which movement she goes back to when one ends. */
  base: MotionName = "stand";
  name: MotionName = "stand";
  /** Where she stands: pixels of the drawing from where she was put. */
  x = 0;
  /** What she looks at, -1..1 from her face; set from outside. */
  look = { x: 0, y: 0 };
  /** Where her eyes are for this movement, if not on the pointer. */
  eyes: [x: number, y: number] | undefined;
  /** Called when a movement starts, for the face that goes with it. */
  onMotion: (() => void) | null = null;
  /** Called when someone has led her eyes round and round for a while. */
  onDizzy: (() => void) | null = null;

  protected motion: M;
  protected t: number;
  /** The first frame of a movement. */
  protected fresh = true;
  /** `look`, a little later: heads are slower than eyes. */
  protected readonly seen = { x: 0, y: 0 };
  private readonly tempo: number;
  private round = 0;
  private goal: { x: number; name: MotionName; done?: () => void } | null = null;
  private done: (() => void) | undefined;
  /** Which way she looked last, and how far that has gone around lately (radians). */
  private bearing = 0;
  private turned = 0;

  /** `art` is whose picture she is. */
  constructor(readonly who: Who, to: -1 | 0 | 1, readonly art: string, readonly manner: Manner, private readonly moves: (name: MotionName) => M) {
    this.self = selfOf(manner, who, to, art);
    this.tempo = manner.tempo ?? 1;
    this.motion = moves("stand");
    // Not in step with each other.
    this.t = who === "mimi" ? 3.7 : 0;
  }

  /** The height of the top of her head, as in the drawing. */
  abstract get top(): number;
  /** Something brushes past her: hair and clothes give way. */
  abstract nudge(x: number, y: number): void;

  get face(): Expression | undefined {
    return this.manner.faces?.[this.name] ?? this.motion.face?.[this.who];
  }
  /** What her face does by itself during a movement, whatever else it should show. */
  get mood(): Expression | undefined {
    return this.motion.mood?.(this.t);
  }
  /** Where she looks, if not at the pointer. */
  get glance(): [x: number, y: number] | undefined {
    return this.motion.follow?.(this.t, this.self) ?? this.eyes;
  }
  get wink(): number {
    return this.motion.wink?.(this.t) ?? 0;
  }
  get walking() {
    return this.goal !== null;
  }
  /** Between two movements, and free to start another. */
  get idle() {
    return this.name === this.base && !this.goal;
  }
  /** Whether she covers her friend instead of the other way round. */
  get front() {
    return Boolean(this.motion.front?.(this.self));
  }
  get calm() {
    return Boolean(this.motion.calm);
  }

  protected get reaction() {
    if (SCRIPTED.has(this.name)) return;
    return gestureOf(this.art).react(this.t / this.motion.length);
  }

  /** Starts a movement; `done` runs when it is over, not when something else cuts it short. */
  play(name: MotionName, done?: () => void) {
    this.goal = null;
    this.start(name, done);
  }

  private start(name: MotionName, done?: () => void) {
    this.motion = this.moves(name);
    this.name = name;
    this.eyes = this.motion.eyes?.(this.self);
    this.done = done;
    this.t = 0;
    this.round = 0;
    this.fresh = true;
    this.onMotion?.();
  }

  /** Changes what she does between movements. */
  settle(base: MotionName) {
    if (this.base === base) return;
    const idle = this.idle;
    this.base = base;
    if (idle) this.start(base);
  }

  walkTo(x: number, name: "walk" | "skip" = "walk", done?: () => void) {
    if (Math.abs(x - this.x) < 12) {
      done?.();
      return;
    }
    this.self.dir = x > this.x ? 1 : -1;
    const going = this.goal?.name === name;
    this.goal = { x, name, done };
    if (!going) this.start(name);
  }

  private follow(dt: number) {
    const { x, y } = this.look;
    const bearing = Math.atan2(y, x);
    const step = Math.atan2(Math.sin(bearing - this.bearing), Math.cos(bearing - this.bearing));
    this.bearing = bearing;
    if (Math.hypot(x, y) > 0.2) this.turned += step;
    this.turned *= Math.exp(-0.4 * dt);
    if (Math.abs(this.turned) < DIZZY) return;
    this.turned = 0;
    this.onDizzy?.();
  }

  /** Moves time on by `dt` seconds. */
  protected advance(dt: number) {
    this.t += dt * this.tempo;
    if (this.goal) {
      const { x, done } = this.goal;
      const pace = ((this.motion.stride ?? 200) / this.motion.length) * dt * this.tempo;
      if (Math.abs(x - this.x) <= pace) {
        this.x = x;
        this.goal = null;
        this.start(this.base);
        done?.();
      } else this.x += this.self.dir * pace;
    }
    if (this.t >= this.motion.length) {
      const { once, rounds, length } = this.motion;
      const over = once || (rounds !== undefined && this.name !== this.base && ++this.round >= rounds);
      if (over) {
        const { done } = this;
        this.start(this.base);
        done?.();
      } else this.t %= length;
    }
    this.seen.x += (this.look.x - this.seen.x) * Math.min(1, dt * 5);
    this.seen.y += (this.look.y - this.seen.y) * Math.min(1, dt * 5);
    this.follow(dt);
  }
}
