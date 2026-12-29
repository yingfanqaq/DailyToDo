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
const snacks = new Set(["eat", "cupcake", "matcha", "doughnut", "strawberry", "tamagoyaki", "sushi"]);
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

// Wrist-local cut-outs. The open edge tucks under the cuff, and the left
// hand mirrors the same outline in UV space. Fingers point down at rest.
const handShapes = {
  relaxed: [
    "M19 -14C18 9 33 20 31 40Q31 56 24 60Q20 63 17 60C15 70 7 73 2 68Q-6 76-14 68Q-23 68-24 54L-25 36C-36 42-45 32-37 22Q-24 9-19-14",
    "M-26 36Q-20 32-19 26M17 60L18 50M2 68L3 55M-14 68L-14 55"
  ],
  open: [
    "M19 -14C18 1 27 10 30 20L42 41C47 52 36 57 30 49L22 38L32 63C36 75 23 78 18 68L9 47L13 72C15 84 0 86-2 74L-6 47L-10 67C-13 80-27 76-25 63L-22 35L-32 42C-43 49-49 36-41 28L-28 15Q-19 6-19-14",
    "M-22 35Q-17 30-16 24M-14 20Q-6 16 5 20M-8 38Q1 42 11 36"
  ],
  peace: [
    "M19 -14C18 8 34 12 33 33Q34 52 21 52L30 70C35 82 21 86 15 76L-1 50L-15 76C-21 87-35 81-30 69L-20 43Q-36 39-32 24Q-31 17-24 10Q-18 3-18-14",
    "M21 52Q12 52 11 43L9 35M31 41Q25 44 23 36L22 31M-20 43Q-11 41-9 30L0 33C11 37 17 24 8 20L-5 15Q-11 13-16 17"
  ],
  point: [
    "M19 -14Q18 3 28 12C37 21 35 44 28 50Q23 54 18 52Q14 61 5 56Q0 63-7 57L-8 73C-9 85-25 85-25 72L-24 41Q-35 35-32 23C-29 9-19 11-19-14",
    "M-24 41Q-15 34-14 27L-2 32C9 37 15 23 5 19L-6 14M-7 57L-6 43M5 56L6 43M18 52L19 40"
  ],
  heart: [
    "M18 -14C19 5 31 12 31 27Q34 45 24 47Q22 57 10 55L16 65C23 76 12 83 3 74L-6 65L-16 74C-26 82-35 71-27 61L-20 51Q-34 43-32 26C-31 10-17 9-18-14",
    "M24 47Q17 48 13 39M10 55Q3 52 1 44M-20 51Q-10 54 0 38C7 27-4 20-10 27L-19 35M-6 65L-16 55M-16 61L-1 46"
  ],
  paw: [
    "M18 -14Q20 2 29 11Q39 22 35 41C34 53 30 62 20 62Q12 72 1 67Q-10 73-19 64Q-31 64-33 49L-36 35Q-42 23-30 14Q-19 7-18-14",
    "M-33 40C-31 30-18 31-18 43L-18 52M-18 41C-16 31-2 33-1 44L0 54M-1 42C2 32 16 32 17 43L17 51M17 39C21 29 33 31 35 40",
    "M-17 19C-14 10-6 13 0 16Q13 10 16 19C19 27 9 26 0 26Q-20 29-17 19Z"
  ],
  fist: [
    "M19 -14Q19 1 28 10C34 17 36 35 32 47Q30 57 22 58Q17 66 7 63Q0 68-9 64Q-22 68-26 55L-29 42Q-39 37-36 24Q-34 15-25 10Q-18 4-19-14",
    "M-29 42Q-23 43-19 34L-16 26L-1 32C9 36 17 24 7 18L-7 12Q-14 9-20 14M-9 64L-10 48M7 63L6 48M22 58L21 45"
  ],
  grip: [
    "M20 -14Q20 3 30 14Q39 24 34 45C31 58 21 69 9 67Q-4 66-11 60Q-22 58-24 50Q-29 41-20 37L-5 39Q4 34-3 27L-16 25L-24 35C-33 44-44 34-38 24L-29 11Q-20 3-20-14",
    "M-16 25Q-12 17 0 20M-5 39L8 42M-24 49Q-19 46-11 49L2 53M-11 60Q-6 57 6 61"
  ]
};

// Cheek base colours, with warmer linework for the thin finger contours.
const skinTones = {
  sheena: "#fbdac6", mimi: "#ffddd2", mei: "#fee2d5", yuzu: "#feddc8", haruka: "#fedbc5",
  yu: "#fedbc5", koito: "#fedfce", touko: "#ffe3d6", shimamura: "#ffefdd", adachi: "#fff0e0",
  mai: "#f6ded2", renako: "#f3dcd1", yori: "#fee3d1", himari: "#ffe2d1", airi: "#fddecb",
  hinako: "#fee3d1", kano: "#ffe7d8", mahoro: "#ffecdf", mahoro2d: "#fde8df"
};
const handInk = {
  sheena: "#734639", mimi: "#80433e", mei: "#684044", yuzu: "#78432e", haruka: "#774037",
  yu: "#804731", koito: "#7a4537", touko: "#704040", shimamura: "#795043", adachi: "#634041",
  mai: "#694738", renako: "#78463d", yori: "#683927", himari: "#824636", airi: "#663634",
  hinako: "#76433c", kano: "#724039", mahoro: "#80504c", mahoro2d: "#884c4c"
};
export const handPoses = Object.freeze(Object.keys(handShapes));
const hands = new Map();

export function handPicture(art, pose = "relaxed", lineColor) {
  const name = pose === true ? "open" : handPoses.includes(pose) ? pose : "relaxed";
  const tone = skinTones[art] ?? "#ffe1cf";
  const ink = lineColor ?? handInk[art] ?? "#754039";
  const key = tone + ink + name;
  if (!hands.has(key)) {
    const [outline, lines, pad] = handShapes[name];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-48 -16 96 100" width="288" height="300">
      <defs><linearGradient id="skin" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${tone}"/><stop offset=".65" stop-color="${tone}"/>
        <stop offset="1" stop-color="#f4b4a8"/>
      </linearGradient></defs>
      <g stroke="${ink}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round">
        <path fill="url(#skin)" d="${outline}"/>
        <path fill="none" stroke-width="2.1" opacity=".86" d="${lines}"/>
        ${pad ? `<path stroke="none" fill="#f19691" opacity=".68" d="${pad}"/>` : ""}
        <path stroke="#fff9ef" stroke-width="3.3" opacity=".68" fill="none" d="M11 7Q14 13 18 16"/>
      </g>
    </svg>`;
    hands.set(key, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  }
  return hands.get(key);
}

const grasp = new Set(["guitar", "phone", "letter", "lamp", "read", "study"]);
export function handPose(move, side, outer) {
  const away = side === outer;
  if (move === "selfie") return away ? "grip" : "peace";
  if (move === "peace" && away) return "peace";
  if ((move === "hush" || move === "tell") && away) return "point";
  if (move === "compose") return side === "R" ? "point" : "grip";
  if (move === "fingerheart" && side === "R") return "heart";
  if (move === "paws") return "paw";
  if (move === "fists" || move === "cheer" || move === "panic") return "fist";
  if (move === "act") return away ? "open" : "grip";
  if (move === "wave" || move === "antlers" || move === "nope"
    || ((move === "highfive" || move === "slap") && side === "R")) return "open";
  if (grasp.has(move) || snacks.has(move) || move === "cocoa" || (move === "umbrella" && side === "R")
    || ((move === "mic" || move === "blossom") && away) || (move === "offer" && !away)) return "grip";
  return "relaxed";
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
