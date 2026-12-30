/**
 * Everything the built figure can do, as plain numbers, so that any two poses can be blended.
 * Lengths are metres and angles degrees. Sideways is always as in the picture: a positive `x`,
 * turn or tilt goes to its right. `L` is the arm or leg on the left of the picture; there
 * sideways counts outwards from the body, so the same numbers on both sides are symmetric.
 */
const BODY = {
  /** Moves all of her. */
  x: 0,
  y: 0,
  z: 0,
  /** Turns all of her. */
  yaw: 0,
  /** Moves the hips while the feet stay. */
  hx: 0,
  hy: -0.012,
  hz: 0,
  /** Blend ankle targets into a folded, knees-on-the-floor pose. */
  kneel: 0,
  /** Hips, back and head: `p` bends forward, `w` turns, `r` tilts. Each goes on top of the one before. */
  hp: 0,
  hw: 0,
  hr: 0,
  bp: 0,
  bw: 0,
  br: 0,
  np: 0,
  nw: 0,
  nr: 0,
  breath: 0,
  /** How much the head follows the pointer. */
  gaze: 1
};

const ARM = {
  /** Where the wrist goes, as in the T-pose: outwards, up, and to the front. */
  x: 0.34,
  y: 1.08,
  z: 0.05,
  /** Which way the elbow points. */
  ex: 0.5,
  ey: 0,
  ez: -1,
  /** 1 points the hand along (fx, fy, fz) instead of along the forearm. */
  k: 0,
  fx: 0.3,
  fy: -0.9,
  fz: 0.1,
  /** Which way the palm faces. */
  px: -1,
  py: 0,
  pz: 0,
  /** How far the fingers are bent: index, middle, the other two, thumb. */
  i: 0.2,
  m: 0.28,
  o: 0.36,
  t: 0.2,
  spread: 0,
  /** 1 lets the hand go along with the head, or with the hips; otherwise with the chest. */
  head: 0,
  hips: 0
};

/** Where the ball of the foot goes, from where it stands; `t` turns the toes out, `p` lifts the heel. */
const LEG = { x: 0, y: 0, z: 0, t: 0, p: 0, /** Pushes the knee outwards. */ k: 0 };

type Side<K extends string> = `L${K}` | `R${K}`;
type BodyKey = keyof typeof BODY;
export type ArmKey = keyof typeof ARM;
export type LegKey = keyof typeof LEG;
export type PoseKey = BodyKey | Side<ArmKey> | `${"l" | "r"}${LegKey}`;
export type Pose = Record<PoseKey, number>;

type Arm = Partial<Record<ArmKey, number>>;
type Leg = Partial<Record<LegKey, number>>;

/** A pose as movements write it: only what differs from standing still. */
export type Sketch = Partial<Record<BodyKey, number>> & {
  /** Both arms or legs at once; one side can still say otherwise. */
  arms?: Arm;
  L?: Arm;
  R?: Arm;
  legs?: Leg;
  l?: Leg;
  r?: Leg;
};

const prefixed = (prefix: string, values: Record<string, number>) => Object.fromEntries(Object.entries(values).map(([k, v]) => [prefix + k, v]));

export const REST = { ...BODY, ...prefixed("L", ARM), ...prefixed("R", ARM), ...prefixed("l", LEG), ...prefixed("r", LEG) } as Pose;
export const POSE_KEYS = Object.keys(REST) as PoseKey[];

export function poseOf({ arms, L, R, legs, l, r, ...body }: Sketch, into: Pose = { ...REST }): Pose {
  Object.assign(into, REST, body);
  const put = (prefix: string, ...values: Array<Record<string, number | undefined> | undefined>) => {
    for (const v of values) for (const k in v) if (v[k] !== undefined) into[(prefix + k) as PoseKey] = v[k] as number;
  };
  put("L", arms, L);
  put("R", arms, R);
  put("l", legs, l);
  put("r", legs, r);
  return into;
}

/** A pose with changes on top, down to single joints. */
export function on(base: Sketch, { arms, L, R, legs, l, r, ...body }: Sketch): Sketch {
  return {
    ...base,
    ...body,
    arms: undefined,
    legs: undefined,
    L: { ...base.arms, ...base.L, ...arms, ...L },
    R: { ...base.arms, ...base.R, ...arms, ...R },
    l: { ...base.legs, ...base.l, ...legs, ...l },
    r: { ...base.legs, ...base.r, ...legs, ...r }
  };
}

/** `k` of the way from one pose to another. */
export function between(a: Sketch, b: Sketch, k: number): Sketch {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const from = poseOf(a);
  const to = poseOf(b);
  const mixed: Record<string, Record<string, number>> = { body: {}, L: {}, R: {}, l: {}, r: {} };
  for (const key of POSE_KEYS) {
    const value = from[key] + (to[key] - from[key]) * k;
    if (key in BODY) mixed.body[key] = value;
    else mixed[key[0]][key.slice(1)] = value;
  }
  const { body, ...limbs } = mixed;
  // Route wrists around the waist whenever blending between front-of-body and behind-back.
  const bend = Math.sin(k * Math.PI);
  for (const side of ["L", "R"] as const) {
    const fz = from[`${side}z`];
    const tz = to[`${side}z`];
    if (fz * tz < -0.004 && (from[`${side}x`] + to[`${side}x`]) * 0.5 < 0.25) {
      limbs[side].x += 0.18 * bend;
    }
  }
  return { ...body, ...limbs };
}
