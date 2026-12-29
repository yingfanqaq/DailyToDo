import { clamp, smooth } from "./pose";
import type { BodyRig, Grid, Limb } from "./skin";
import { palmRig } from "./puppetMotion.mjs";

/** Three cut-outs in the same atlas. Adjacent panels share UVs along the
 * cut, but each owns its vertices and turns about a different bone. */
const CAP = 5;
export const ELBOW_ROW = 8 + CAP;
export const CUFF_ROW = ELBOW_ROW + CAP + 9;
const HAND_ROWS = [0, 0.17, 0.44, 1];
export const ARM_ROWS = CUFF_ROW + HAND_ROWS.length;
export const cutAfter = (row: number) => row === ELBOW_ROW || row === CUFF_ROW;
const RAD = Math.PI / 180;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const angle = (x: number, y: number) => Math.atan2(-x, y);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const MAX_FLEX = 145 * RAD;
const MIN_PROJECTION = .425;

type Point = [number, number];
// Offsets on the outward half of each original sleeve. The artwork isn't
// centred in its atlas rectangle, notably on bare wrists and rolled sleeves.
type Seam = readonly [elbow: number, radius: number, wrist: number, bare?: boolean, cut?: number];
const uniforms: Record<string, Seam> = {
  mahoro2d: [17, 56, 16, true], sheena: [8, 52, 15], mimi: [1, 61, 1],
  mei: [5, 36, 12, true], yuzu: [9, 47, 22, true], yori: [1, 35, 1, true, 90],
  haruka: [-2, 44, 6], yu: [-1, 37, 7], koito: [0, 46, 0], touko: [4, 43, 9],
  shimamura: [0, 53, 7], adachi: [-1, 46, 4], mai: [-3, 41, 5], renako: [12, 45, 21],
  himari: [10, 48, 15], airi: [2, 47, 10], hinako: [5, 42, 11],
  kano: [0, 26, 11, true], mahoro: [3, 40, 8]
};
const shared: Record<string, [Seam, Seam]> = {
  tea: [[9, 61, 21], [7, 66, 11]], pajama: [[14, 53, 19], [8, 63, 9]],
  kimono: [[15, 55, 25], [7, 57, 5]], winter: [[1, 43, -3], [6, 58, 9]],
  fawn: [[4, 47, 6], [1, 50, 1]]
};
export function armSeam(art: string, outfit: string, who: string): Seam {
  return shared[outfit]?.[who === "sheena" ? 0 : 1] ?? uniforms[art] ?? [0, 44, 0];
}

// The rolled cuff ends 36 units below the painted elbow. The forearm
// starts beyond the coloured cuff shadow, on a clean patch of skin.
export function elbowSample(elbow: number, cut: number, upper: boolean) {
  return elbow + (upper ? Math.min(cut, 30) : cut);
}

export interface Grip {
  target: Point;
  out: number;
  base: number;
  amount: number;
  /** 0 targets the palm directly, 1 gives a cuff and a grip angle. */
  cuff: number;
  outside: boolean;
  wristTilt: number;
  page: number;
  instrument: number;
}

interface ArmPose {
  r1: number;
  flex: number;
  twist: number;
  high: number;
  low: number;
  palm: number;
}

export interface ArmBlend {
  from: Partial<Record<"L" | "R", ArmPose>>;
  amount: number;
}

/** An anisotropic scale can close the angle further after projection. */
export function armProjection(width: number, height: number) {
  const aspect = Math.min(width, height) / Math.max(width, height);
  const maxFlex = Math.min(MAX_FLEX, 2 * Math.atan(Math.tan(75 * RAD) * aspect));
  const floor = (r: number) => MIN_PROJECTION / Math.min(1, Math.hypot(width * Math.sin(r), height * Math.cos(r)));
  return { maxFlex, floor };
}

/** Solve in the shoulder frame, with positive z towards the viewer. The
 * pole keeps the elbow down while the hand comes forward to the prop. */
export function reachArm(dx: number, dy: number, upper: number, fore: number) {
  const span = upper + fore;
  const range = Math.hypot(dx, dy);
  const depth = Math.min(0.48 * span, 0.91 * Math.sqrt(Math.max(0, span * span - range * range)));
  const d = Math.hypot(range, depth);
  const nx = dx / d, ny = dy / d, nz = depth / d;
  const outside = 0.34 + 0.28 * smooth(dy / upper) + .55 * smooth(-dy / upper);
  const dot = outside * nx + ny - 0.25 * nz;
  const px = outside - dot * nx, py = 1 - dot * ny, pz = -0.25 - dot * nz;
  const along = (d * d + upper * upper - fore * fore) / (2 * d);
  const across = Math.sqrt(Math.max(0, upper * upper - along * along)) / Math.max(1e-5, Math.hypot(px, py, pz));
  return { x: nx * along + px * across, y: ny * along + py * across, z: nz * along + pz * across, depth };
}

/** Place the elbow first. A targeted cuff and an animated wrist have
 * independent orientations, so lifting the palm cannot curl the whole sleeve. */
export function poseArm(sx: number, sy: number, at: Limb, body: BodyRig, grip?: Grip, from?: ArmPose, progress = 1, projection = armProjection(1, 1)) {
  const a = body.elbow, b = body.wrist - a;
  let r1 = at.r1, flex = wrap(at.r2 - at.r1), twist = wrap(at.r3 - at.r2);
  let high = a * at.s1, low = b * at.s2, palm = 1;
  const { floor, maxFlex } = projection;
  if (grip) {
    const { target, base, out, amount, cuff, wristTilt, page, instrument } = grip;
    const dx = target[0] - sx, dy = target[1] - sy;
    const c = Math.cos(base), s = Math.sin(base);
    // Lock the centre of the palm to the prop and let the wrist settle
    // between palm and elbow, even when the forearm points at the viewer.
    const grasp = mix(1, mix(palmRig.hold, palmRig.read, page), cuff);
    palm = mix(1, grasp, amount);
    const offset = palmRig.reach * grasp;
    const desired = (90 - wristTilt) * RAD;
    let px = out * (dx * c + dy * s) - cuff * offset * Math.sin(desired);
    const py = dy * c - dx * s + cuff * offset * Math.cos(desired);
    // Guide the palm around the socket rather than straight through it.
    // A gesture keeps its bend direction even when the hand crosses the pole.
    const sign = grip.outside ? -1 : 1;
    const around = -sign * Math.max(-sign * px, .42 * a);
    px = mix(around, px, smooth(Math.abs(py) / a));
    const elbow = reachArm(px, py, a, b + offset);
    if (instrument) {
      // The fret hand reaches up from below the neck. The picking elbow
      // stays outside the body of the guitar, with room for a downstroke.
      const x = Math.min(a * 0.88, Math.max(px + 79, 98));
      elbow.x = mix(elbow.x, x, instrument);
      elbow.y = mix(elbow.y, Math.sqrt(a * a - x * x), instrument);
    }
    const range = Math.hypot(px, py);
    const h = clamp(Math.hypot(elbow.x, elbow.y), floor(base + out * angle(elbow.x, elbow.y)) * a, 1.15 * a);
    const minLow = floor(base + out * angle(px - elbow.x, py - elbow.y)) * b;
    const fore = clamp(Math.hypot(px - elbow.x, py - elbow.y), minLow + offset, 1.15 * b + offset);
    // Solve the projected triangle again after foreshortening. The wrist
    // and palm form a single effective side, tilted by delta from the cuff.
    const aim = angle(px, py);
    const toward = aim + sign * Math.acos(clamp((range * range + fore * fore - h * h) / (2 * range * fore), -1, 1));
    const tilt = mix(-wristTilt * RAD, clamp(wrap(desired - toward), -.8, .8), cuff);
    const across = offset * Math.sin(tilt);
    const l = clamp(Math.sqrt(fore * fore - across * across) - offset * Math.cos(tilt), minLow, 1.15 * b);
    const along = l + offset * Math.cos(tilt);
    const length = Math.hypot(along, across);
    const delta = Math.atan2(across, along);
    const cosine = (range * range - h * h - length * length) / (2 * h * length);
    const bend = clamp(sign * Math.acos(clamp(cosine, -1, 1)) - delta, -maxFlex, maxFlex);
    const upper = aim - Math.atan2(length * Math.sin(bend + delta), h + length * Math.cos(bend + delta));
    // Blend the shoulder by its short arc and the elbow and wrist in their
    // limited local ranges. Crossing ±π must never take the sleeve inside out.
    r1 += wrap(base + out * upper - r1) * amount;
    flex = mix(flex, out * bend, amount);
    twist = mix(twist, out * tilt, amount);
    high = mix(high, h, amount);
    low = mix(low, l, amount);
  }
  if (from && progress < 1) {
    r1 = from.r1 + wrap(r1 - from.r1) * progress;
    flex = mix(from.flex, flex, progress);
    twist = mix(from.twist, twist, progress);
    high = mix(from.high, high, progress);
    low = mix(from.low, low, progress);
    palm = mix(from.palm, palm, progress);
  }
  flex = clamp(flex, -maxFlex, maxFlex);
  twist = clamp(twist, -55 * RAD, 55 * RAD);
  const r2 = r1 + flex;
  high = Math.max(floor(r1) * a, high);
  low = Math.max(floor(r2) * b, low);
  const ex = sx - high * Math.sin(r1), ey = sy + high * Math.cos(r1);
  const wx = ex - low * Math.sin(r2), wy = ey + low * Math.cos(r2);
  return { sx, sy, ex, ey, wx, wy, r1, r2, r3: r2 + twist, high, low, palm, reach: palmRig.reach * palm, flex, twist };
}

export type Arm = ReturnType<typeof poseArm>;

/** Lay out the texture from the three separate pivots. Two small rounded
 * extensions are cut out of the same fabric at the elbow. They overlap as
 * the forearm passes in front of the upper arm, like the folds in a sleeve. */
export function fitSleeve(g: Grid, points: Float32Array, body: BodyRig, arm: Arm, place: (x: number, y: number) => Point, out: number, seam: Seam) {
  const { sx, sy, ex, ey, wx, wy, r1, r2, r3, high, low, flex, twist, palm } = arm;
  const [u0, v0, u1, v1, left, top, width, height] = g.piece;
  const a = body.elbow, b = body.wrist - a;
  const half = width / 2;
  const [joint, radius, wrist, bare, cut = 0] = seam;
  // A sleeve pointing at the viewer may be wider than its projected
  // length. Limit shear at both ends before an edge can fold back on itself.
  const bend = Math.min(1, Math.min(high, low) / half);
  // Cover the outside arc throughout the bend. The inside edge is shared,
  // so the two panels no longer have to shear towards a common bisector.
  const overlap = 0.25 + 1.05 * radius * Math.sin(Math.min(Math.PI / 2, Math.abs(flex)));
  const roll = r2 + twist * (bare ? 0.63 : 0.5) * bend;
  const cc = Math.cos(roll), sc = Math.sin(roll);
  const handCos = Math.cos(r3), handSin = Math.sin(r3);
  let dst = g.first * 4;
  for (let row = 0; row <= g.rows; row++) {
    const upper = row <= ELBOW_ROW, hand = row > CUFF_ROW;
    if (hand) {
      const t = HAND_ROWS[row - CUFF_ROW - 1];
      const size = (0.82 + 0.18 * palm) * Math.min(1, a / 145);
      const join = 1 - smooth(t / 0.46);
      const hc = mix(handCos, cc, join), hs = mix(handSin, sc, join);
      for (let col = 0; col <= g.cols; col++) {
        const u = col / g.cols, x = (u - 0.5) * 96 * mix(size, bare ? 1 : size, join), y = (100 * t - 16) * size;
        const [px, py] = place(wx + x * hc - y * handSin, wy + x * hs + y * handCos);
        points[dst++] = px;
        points[dst++] = py;
        points[dst++] = out > 0 ? u : 1 - u;
        points[dst++] = t;
      }
      continue;
    }
    const extend = upper ? Math.max(0, row - ELBOW_ROW + CAP) / CAP : Math.min(0, row - ELBOW_ROW - CAP - 1) / CAP;
    const f = upper ? Math.min(1, row / 8) : Math.max(0, (row - ELBOW_ROW - CAP - 1) / 8);
    const edge = elbowSample(a, cut, upper);
    const y = upper ? mix(top, edge, f) : mix(edge, a + b - (bare ? 12 : 6), f);
    const r = upper ? r1 : r2;
    const c = Math.cos(r), s = Math.sin(r);
    const startX = upper ? sx : ex;
    const startY = upper ? sy : ey;
    const len = upper ? y * high / edge : f * low;
    const extension = extend * overlap;
    const cuff = upper ? 0 : f;
    const offset = out * (upper ? joint * Math.max(0, y / edge) : mix(joint, wrist, f));
    const crossX = mix(c, cc, cuff);
    const crossY = mix(s, sc, cuff);
    // The geometry overlaps, but a rolled sleeve must never borrow UVs
    // from across the material boundary, even at the tip of a cap.
    const v = mix(v0, v1, (y + (cut ? 0 : extension) - top) / height);
    for (let col = 0; col <= g.cols; col++) {
      const k = col / g.cols;
      const u = left + k * width - offset;
      const along = len + extension;
      const px = startX - along * s + u * crossX;
      const py = startY + along * c + u * crossY;
      const [x, yp] = place(px, py);
      points[dst++] = x;
      points[dst++] = yp;
      points[dst++] = mix(u0, u1, k);
      points[dst++] = v;
    }
  }
}
