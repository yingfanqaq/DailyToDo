import type { Loose } from "./skin";
import { clamp, type Pose } from "./pose";

interface Spring {
  at: number;
  speed: number;
}

/** Pulls towards a target; `hz` how fast it swings, `damping` 1 stops without swinging back. */
function pull(s: Spring, target: number, hz: number, damping: number, dt: number) {
  const w = hz * Math.PI * 2;
  s.speed += (w * w * (target - s.at) - 2 * damping * w * s.speed) * dt;
  s.at += s.speed * dt;
}

const spring = (): Spring => ({ at: 0, speed: 0 });
const STEP = 1 / 120;

/**
 * Hair, skirt and dangling legs. They hang from the body and are late for everything it
 * does: each joint of the hair chases the one above it, which makes the wave run to the tips.
 */
export class Physics {
  private readonly hair = [spring(), spring(), spring(), spring()];
  private readonly hairFlare = spring();
  private readonly skirt = spring();
  private readonly skirtFlare = spring();
  private readonly ahoge = spring();
  private readonly legs = spring();
  private last: { hx: number; hy: number; r: number; wx: number; wy: number } | null = null;
  private rest = 0;
  private v = { hx: 0, hy: 0, r: 0, wx: 0, wy: 0 };
  private readonly tails = { L: Array.from({ length: 6 }, spring), R: Array.from({ length: 6 }, spring) };
  private time = 0;
  readonly loose: Loose = { hair: [0, 0, 0, 0], hairFlare: 0, skirt: 0, skirtFlare: 0, ahoge: 0, legs: 0, tails: { L: [0, 0, 0, 0, 0, 0], R: [0, 0, 0, 0, 0, 0] } };

  /** A push from outside: the window being dragged, a pat on the head. */
  nudge(x: number, y: number) {
    this.hair.forEach((s, i) => (s.speed -= x * (0.5 + i * 0.25)));
    for (const side of ["L", "R"] as const) this.tails[side].forEach((s, i) => (s.speed -= x * (0.35 + i * 0.16) + (side === "L" ? 1 : -1) * y * 0.12));
    this.skirt.speed -= x * 0.6;
    this.legs.speed -= x * 0.5;
    this.hairFlare.speed += y * 0.012;
    this.skirtFlare.speed += y * 0.014;
    this.ahoge.speed += (x || 40) * 3;
  }

  /** `head`: where the head is, with everything that moves her across the screen in it. */
  update(p: Pose, head: { x: number; y: number }, dt: number) {
    const headAngle = p.lean + (p.tilt + p.bend) * 0.7 + p.headTilt;
    const now = { hx: head.x, hy: head.y, r: headAngle, wx: head.x * 0.4 + (p.x + p.hipX) * 0.6, wy: p.y + p.hipY };
    const last = this.last ?? now;
    this.last = now;
    // Speeds, a little smoothed, so that uneven frames don't shake the hair.
    const keys = ["hx", "hy", "r", "wx", "wy"] as const;
    const safe = Math.max(dt, 1 / 240);
    for (const k of keys) this.v[k] += (clamp((now[k] - last[k]) / safe, -2600, 2600) - this.v[k]) * Math.min(1, safe * 40);
    const { hx, hy, r, wx, wy } = this.v;

    this.rest = Math.min(0.1, this.rest + dt);
    while (this.rest >= STEP) {
      this.rest -= STEP;
      // Hair hangs towards the ground however the head is tilted, and lags behind.
      const pulled = clamp(headAngle * 0.62 - hx * 0.02 - r * 0.03, -34, 34);
      this.hair.forEach((s, i) => pull(s, i === 0 ? pulled : this.hair[i - 1].at, 2.5 - i * 0.18, 0.34, STEP));
      // Twintails are long and heavy: slow, and with a breeze of their own that runs down to the tips.
      this.time += STEP;
      for (const side of ["L", "R"] as const) {
        const out = side === "L" ? -1 : 1;
        const lift = clamp(hy * 0.011, -4, 13) * out;
        this.tails[side].forEach((s, i, all) => {
          const breeze = (0.5 + i * 0.42) * Math.sin(this.time * 1.25 - i * 0.75 + (side === "L" ? 0 : 1.1));
          const above = i === 0 ? clamp(headAngle * 0.9 - hx * 0.018 - r * 0.02 + lift, -30, 30) : all[i - 1].at + breeze * 0.5;
          pull(s, above, 1.8 - i * 0.08, 0.42, STEP);
          // Hair bends, it does not fold.
          if (i > 0) s.at = clamp(s.at, above - 11, above + 11);
        });
      }
      pull(this.hairFlare, clamp(hy * 0.00022, -0.09, 0.26), 2.1, 0.32, STEP);
      pull(this.skirt, clamp(-wx * 0.03, -20, 20), 1.9, 0.3, STEP);
      pull(this.skirtFlare, clamp(wy * 0.00032, -0.1, 0.34), 2.2, 0.3, STEP);
      pull(this.ahoge, clamp(-hx * 0.05 - r * 0.12, -50, 50), 3.2, 0.16, STEP);
      pull(this.legs, clamp(-wx * 0.05 - p.lean * 0.8, -40, 40), 1.1, 0.12, STEP);
    }
    const out = this.loose;
    this.hair.forEach((s, i) => (out.hair[i] = clamp(s.at, -48, 48)));
    for (const side of ["L", "R"] as const) this.tails[side].forEach((s, i) => (out.tails[side][i] = clamp(s.at, -46, 46)));
    out.hairFlare = clamp(this.hairFlare.at, -0.14, 0.34);
    out.skirt = clamp(this.skirt.at, -30, 30);
    out.skirtFlare = clamp(this.skirtFlare.at, -0.14, 0.42);
    out.ahoge = clamp(this.ahoge.at, -60, 60);
    out.legs = clamp(this.legs.at, -50, 50);
    return out;
  }
}
