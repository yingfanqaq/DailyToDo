// One independent set per actor. All lengths use the original drawing, angles
// are degrees. Hand goals and the lamp are expressed in the same chest frame.
export const debugPivots = false;
export const palmRig = Object.freeze({ reach: 48, hold: 0.83, read: 0.67 });
export const lampGrip = Object.freeze({ palmX: 53, below: 84, radius: 98, inset: palmRig.reach * palmRig.hold });
export const spring = () => ({ at: 0, speed: 0 });
export const STEP = 1 / 120;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

export function pull(state, goal, frequency, damping, dt) {
  const omega = 2 * Math.PI * frequency;
  state.speed += (omega * omega * (goal - state.at) - 2 * damping * omega * state.speed) * dt;
  state.at += state.speed * dt;
}

const gripKeys = ["turn", "tilt", "lean", "bend", "La", "Ra", "Lk", "Rk", "Lx", "Rx", "Ly", "Ry", "Lw", "Rw", "Lcradle", "Rcradle"];
const snacks = new Set(["eat", "cupcake", "doughnut", "strawberry", "tamagoyaki", "sushi"]);
const beat = (time, at, span) => {
  const d = clamp(1 - Math.abs(time - at) / span, 0, 1);
  return d * d * (3 - 2 * d);
};

// A negative value leaves the illustrated resting shape alone.
export function mouthAt(move, t, mood, seconds) {
  if (mood === "asleep") return -1;
  if (snacks.has(move)) {
    const bite = t < 2.42 ? t : t - 1.9;
    if (bite < 1.14) return 0.96 * beat(bite, 0.89, 0.28);
    return 0.47 * (beat(bite, 1.37, 0.16) + beat(bite, 1.75, 0.17) + beat(bite, 2.12, 0.15));
  }
  if (move === "guitar" || move === "mic" || move === "hum" || mood === "sing") {
    return 0.22 + 0.64 * Math.abs(Math.sin(t * 6.4)) * (0.75 + 0.25 * Math.cos(t * 3.6));
  }
  if (mood === "cry") return 0.72 + 0.24 * Math.sin(seconds * 10.5);
  if (mood === "surprise") return 0.91 + 0.09 * Math.sin(seconds * 7);
  if (mood === "joy") return 0.81 + 0.16 * Math.sin(seconds * 9) + 0.03 * Math.cos(seconds * 21);
  if (mood === "shy") return 0.13 + 0.25 * beat(seconds % 3.32, 1.65, 0.47);
  if (move === "wave") return 0.74 * beat(t, 0.85, 0.34) + 0.53 * beat(t, 1.38, 0.37);
  if (move === "highfive" || move === "slap") return 0.41 + 0.26 * Math.sin(t * 6.9);
  if (mood === "beam") return 0.54 + 0.15 * Math.sin(seconds * 3.6);
  if (move === "stand" && mood === "smile") {
    const breath = beat(seconds % 6.2, 4.5, 0.72);
    if (breath > 0) return 0.23 * breath;
  }
  return -1;
}

export function createPuppetDriver(tails) {
  const params = {
    ParamBreath: 0, ParamAngleX: 0, ParamAngleY: 0, ParamAngleZ: 0,
    ParamBodyAngleZ: 0, ParamEyeOpen: 1, ParamMouthOpenY: -1, ParamArmL: 0, ParamArmR: 0,
    ParamElbowL: 0, ParamElbowR: 0, ParamHandL: 0, ParamHandR: 0,
    ParamHairL: tails?.L ?? new Array(6).fill(0), ParamHairR: tails?.R ?? new Array(6).fill(0)
  };
  const breath = spring(), left = spring(), right = spring();
  const followPose = {};
  let carry = 0, blinkIn = 1.15 + Math.random() * 1.9, repeat = false;
  function eyes(dt) {
    blinkIn -= dt;
    if (blinkIn < -0.2) {
      repeat = !repeat && Math.random() < 0.18;
      blinkIn = repeat ? 0.14 : 2 + Math.random() * 4;
    }
    params.ParamEyeOpen = 1 - clamp(Math.min(-blinkIn / 0.07, (0.2 + blinkIn) / 0.11), 0, 1);
    return params.ParamEyeOpen;
  }
  function step(shown, dt, locked, grip, weight = 1) {
    const pose = Object.assign(followPose, shown);
    // Finish the grip before the prop fades in, without a step in the wrists.
    if (grip) for (const key of gripKeys) pose[key] += (grip[key] - pose[key]) * weight;
    const p = params;
    p.ParamAngleX = pose.headTurn;
    p.ParamAngleY = pose.headNod;
    p.ParamAngleZ = pose.headTilt;
    p.ParamBodyAngleZ = pose.bend;
    carry = Math.min(0.1, carry + Math.max(dt, 0));
    while (carry >= STEP) {
      pull(breath, pose.breath, 1.45, 0.81, STEP);
      const lift = 3.5 * (breath.at - 0.5);
      pull(left, lift + p.ParamBodyAngleZ * 0.25, 2.3, 0.74, STEP);
      pull(right, lift - p.ParamBodyAngleZ * 0.25, 2.05, 0.79, STEP);
      carry -= STEP;
    }
    p.ParamBreath = clamp(breath.at, 0, 1);
    // Never feed drifting offsets back into the motion mixer or a held prop.
    const free = locked ? 0 : 1;
    p.ParamArmL = pose.La + free * (1 - pose.Lk) * (1 - pose.Lcradle) * clamp(left.at, -3, 3);
    p.ParamArmR = pose.Ra + free * (1 - pose.Rk) * (1 - pose.Rcradle) * clamp(right.at, -3, 3);
    p.ParamElbowL = pose.Le;
    p.ParamElbowR = pose.Re;
    p.ParamHandL = pose.Lw;
    p.ParamHandR = pose.Rw;
    followPose.breath = p.ParamBreath;
    followPose.headTurn = p.ParamAngleX;
    followPose.headNod = p.ParamAngleY;
    followPose.headTilt = p.ParamAngleZ;
    followPose.bend = p.ParamBodyAngleZ;
    followPose.La = p.ParamArmL;
    followPose.Ra = p.ParamArmR;
    followPose.Le = p.ParamElbowL;
    followPose.Re = p.ParamElbowR;
    followPose.Lw = p.ParamHandL;
    followPose.Rw = p.ParamHandR;
    return followPose;
  }
  return { params, step, eyes };
}

// One palm cut-out in wrist-local coordinates. The left side uses mirrored
// texture coordinates. An open edge goes behind the cuff, with no wrist ring.
const handSVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-48 -16 96 100" width="288" height="300">' +
  '<g stroke="#593738" stroke-width="2.7" stroke-linejoin="round" stroke-linecap="round">' +
  '<path fill="#ffe1cf" d="M19 -13Q24 1 26 12C30 23 33 29 32 42C31 62 20 72 2 72C-20 72-31 63-27 35C-38 39-44 29-36 19C-26 8-24 2-19-13"/>' +
  '<path fill="none" stroke-width="2" d="M-30 35Q-22 35-18 28M-11 69l2-6M6 71l1-6"/></g></svg>';
const openSVG = handSVG.slice(0, handSVG.indexOf('<path')) +
  '<path fill="#ffe1cf" d="M23 -14C21 8 36 19 34 48Q31 79 3 80Q-23 83-28 47Q-42 47-43 34Q-44 27-34 18Q-22 6-23-14"/>' +
  '<path fill="none" stroke-width="2" d="M-28 47Q-22 40-22 34M-10 77L-9 65M9 79L10 66"/>' +
  '<path fill="none" stroke="#edaa9a" d="M-12 32Q-2 25 11 32"/></g></svg>';
const skinTones = { mei: "#fee1d2", yuzu: "#fee0ca", yori: "#fee3cf", mahoro2d: "#fee7dc", mahoro: "#ffecdf", kano: "#ffe7d8" };
const hands = new Map();
export function handPicture(art, open) {
  const tone = skinTones[art] ?? "#ffe1cf";
  const key = tone + open;
  if (!hands.has(key)) hands.set(key, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent((open ? openSVG : handSVG).replace('#ffe1cf', tone)));
  return hands.get(key);
}

export function drawPivots(canvas, pivots, frame) {
  const c = canvas.getContext('2d');
  if (!c) return;
  const [x, y, w, h] = frame;
  c.clearRect(0, 0, canvas.width, canvas.height);
  const scale = canvas.width / w;
  c.save();
  c.scale(scale, canvas.height / h);
  c.translate(-x, -y);
  c.lineJoin = 'round';
  c.lineWidth = Math.max(2.4, 1.5 / scale);
  c.strokeStyle = c.fillStyle = '#ec202d';
  for (const arm of [pivots.L, pivots.R]) {
    if (!arm) continue;
    c.beginPath();
    for (const [px, py] of arm) c.lineTo(px, py);
    c.stroke();
    for (const [px, py] of arm) {
      c.beginPath();
      c.arc(px, py, Math.max(6.5, 3.8 / scale), 0, 2 * Math.PI);
      c.fill();
      c.save();
      c.strokeStyle = '#fff';
      c.lineWidth = Math.max(1.7, 1.2 / scale);
      c.stroke();
      c.restore();
    }
  }
  c.restore();
}
