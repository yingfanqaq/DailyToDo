/**
 * Everything a body can do, as plain numbers, so that any two poses can be blended.
 * Lengths are in the drawings' 1024×1536 pixels (y grows downwards), angles in degrees.
 * `L` is the arm or leg on the left of the picture. Sideways values of arms and legs count
 * outwards from the body, so the same numbers on both sides are a symmetric pose.
 */
const BODY = {
  /** Moves all of her; a negative y is off the ground. */
  x: 0,
  y: 0,
  /** Tips her over around her feet. */
  lean: 0,
  /** Flatter and wider, for landings; negative stretches. */
  squash: 0,
  /** Moves the hips while the feet stay: weight shifts, knee bends, sitting down. */
  hipX: 0,
  hipY: 0,
  tilt: 0,
  /** The chest against the hips. */
  bend: 0,
  /** -1..1, to the left or right of the picture. */
  turn: 0,
  breath: 0,
  skirt: 0,
  headX: 0,
  headY: 0,
  headTilt: 0,
  headTurn: 0,
  headNod: 0,
  /** How much the head follows the pointer. */
  gaze: 1,
  /** 1 lets the legs hang and swing. */
  dangle: 0,
  /** Carry both hands and the book in the plane of the chest, clear of skirt folds. */
  page: 0,
  /** Elbow clearance while a guitar crosses the chest. */
  instrument: 0,
  /** Foreshorten the upper legs under the hem as she sits on her heels. */
  kneel: 0
};

const ARM = {
  /** Shoulder: 0 hangs down, 90 straight out, 180 up. */
  a: 0,
  /** Elbow: positive bends outwards and up, negative towards the body. */
  e: 0,
  /** Wrist, the same way. */
  w: 0,
  /** 1 brings the hand to (x, y) instead: x from the middle of the body, y as in the drawing. */
  k: 0,
  x: 120,
  y: 900,
  /** Bring the cuff to (x, y) along a rounded elbow, palm turned inwards. */
  cradle: 0,
  /** Reach around the outside of the shoulder, e.g. to a temple. */
  outside: 0,
  /** 1 in front of the face, -1 behind the back. */
  z: 0
};

/** Where the foot goes, from where it stands: outwards, up (negative), and the way the toes point. */
const LEG = { x: 0, y: 0, t: 0 };

type Side<K extends string> = `L${K}` | `R${K}`;
export type BodyKey = keyof typeof BODY;
export type ArmKey = keyof typeof ARM;
export type LegKey = keyof typeof LEG;
export type PoseKey = BodyKey | Side<ArmKey> | `${"l" | "r"}${LegKey}`;
export type Pose = Record<PoseKey, number>;

/** A pose as motions write it: only what differs from standing still. */
export type Sketch = Partial<Record<BodyKey, number>> & {
  /** Both arms or legs at once; one side can still say otherwise. */
  arms?: Partial<Record<ArmKey, number>>;
  L?: Partial<Record<ArmKey, number>>;
  R?: Partial<Record<ArmKey, number>>;
  legs?: Partial<Record<LegKey, number>>;
  l?: Partial<Record<LegKey, number>>;
  r?: Partial<Record<LegKey, number>>;
};

const prefixed = (prefix: string, values: Record<string, number>) => Object.fromEntries(Object.entries(values).map(([k, v]) => [prefix + k, v]));

export const REST = {
  ...BODY,
  ...prefixed("L", ARM),
  ...prefixed("R", ARM),
  ...prefixed("l", LEG),
  ...prefixed("r", LEG)
} as Pose;
export const POSE_KEYS = Object.keys(REST) as PoseKey[];

/** Arm goals and layers go straight to IK. The solved joints blend afterwards. */
export const isStep = (key: PoseKey) => key[0] === "L" || key[0] === "R";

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

// --- writing movements ----------------------------------------------------------------------

export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
export const smooth = (v: number) => {
  const c = clamp(v);
  return c * c * (3 - 2 * c);
};
/** A sine wave: `hz` swings a second. */
export const wave = (t: number, hz: number, phase = 0) => Math.sin((t * hz + phase) * Math.PI * 2);

/**
 * A curve through [second, value] points. It flows through the points in between and comes to
 * rest at turning points, without shooting past them.
 */
export function curve(t: number, points: ReadonlyArray<readonly [number, number]>): number {
  const n = points.length;
  if (t <= points[0][0]) return points[0][1];
  if (t >= points[n - 1][0]) return points[n - 1][1];
  let i = 0;
  while (t > points[i + 1][0]) i++;
  const slope = (k: number) => (points[k + 1][1] - points[k][1]) / (points[k + 1][0] - points[k][0]);
  const tangent = (k: number) => {
    if (k === 0 || k === n - 1) return 0;
    const [a, b] = [slope(k - 1), slope(k)];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const [t0, v0] = points[i];
  const [t1, v1] = points[i + 1];
  const h = t1 - t0;
  const s = (t - t0) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  return v0 * (2 * s3 - 3 * s2 + 1) + tangent(i) * h * (s3 - 2 * s2 + s) + v1 * (3 * s2 - 2 * s3) + tangent(i + 1) * h * (s3 - s2);
}
