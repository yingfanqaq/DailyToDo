import type { Expression } from "../Face";
import type { Cue, Who } from "../lines";
import { inner, type Motion, on, outer, type Prop, type Self, sideOf } from "./making";
import { type Gait, type MotionName, stand, walking } from "./motions";
import { type Sketch, smooth, wave } from "./pose";
import { cradle, HIP, POCKET, snack } from "./signature";

/** What makes someone herself apart from her looks: how she stands and gets about, her habits, and what she does when. */
export interface Manner {
  /** Little things she does when nothing else is going on; each is a few movements in a row. */
  habits: MotionName[][];
  /** Some of them only make sense in certain months. */
  seasons?: Array<{ months: number[]; habits: MotionName[][] }>;
  /** While the user works, and late in the evening. */
  focus: MotionName[][];
  sleepy: MotionName[][];
  /** How she gets somewhere when she feels like it, and what she does once she is there. */
  gait: "walk" | "skip";
  arrive: MotionName[];
  /** What goes with the things that happen, when it is not what everyone does. */
  cues?: Partial<Record<Cue, MotionName | MotionName[]>>;
  /** Movements she does in her own way, and the face she makes for one, if not the usual. */
  moves?: Partial<Record<MotionName, Motion>>;
  faces?: Partial<Record<MotionName, Expression>>;
  /** See `Self`. */
  pep?: number;
  stance?: Self["stance"];
  clings?: boolean;
  toy?: Prop;
  /** How quickly she does everything, 1 = as written. */
  tempo?: number;
}

/** Shifting her weight `sway` pixels either way of `hip`, with a pose on top. */
function rest(t: number, { hz, sway, hip = 0, tip = 0.2 }: { hz: number; sway: number; hip?: number; tip?: number }, pose: Sketch): Sketch {
  const s = hip + sway * wave(t, hz);
  return on({ hipX: s, tilt: 0.18 * s, bend: -0.25 * s, headTilt: tip * sway * wave(t, hz * 0.8, 0.2), breath: 0.5 + 0.5 * wave(t, 0.24) }, pose);
}

const own = (gait: Gait): Partial<Record<MotionName, Motion>> => ({ walk: walking(gait) });

/** 鹿乃 on her own. */
const SINGER_MANNER: Manner = {
  habits: [
    ["twintail"], ["blowkiss"], ["bigHeart"], ["cheekpoke"], ["tiptoe"], ["deerhop"], ["idolstep"], ["ribbonshow"], ["cheerup"], ["sitPlay"],
    // On stage, more or less.
    ["hum"], ["dance"], ["twirl", "peace"], ["groove"], ["mic"], ["guitar"], ["scales"], ["listen"], ["penlight"], ["countin", "groove"], ["compose"],
    // For whoever is watching.
    ["peek", "nod"], ["look", "wave"], ["hug"], ["fingerheart"], ["antlers"], ["selfie"], ["highfive"], ["reach", "star"], ["pose"],
    // How she looks.
    ["tuck"], ["curl"], ["ribbon"], ["glance", "nod"],
    // And everything else.
    ["rock"], ["bounce"], ["stretch"], ["sneeze"], ["strawberry"], ["tamagoyaki"], ["sushi"], ["fawn"], ["game"], ["compass"]
  ],
  seasons: [
    { months: [11, 12, 1, 2], habits: [["chilly"], ["chilly", "cocoa"], ["cocoa"]] },
    { months: [3, 4], habits: [["blossom"], ["blossom", "twirl"]] },
    { months: [6, 7], habits: [["umbrella"], ["umbrella", "rock"]] },
    { months: [7, 8, 9], habits: [["bug"], ["bug", "sigh"]] }
  ],
  focus: [["cocoa"], ["stretch"], ["hum"], ["compose"], ["listen"], ["fists"], ["hush"], ["cheerup"], ["sitPlay"]],
  sleepy: [["yawn"], ["hum"], ["radio"], ["fawn"], ["reach", "star"], ["lamp"]],
  gait: "skip",
  arrive: ["twirl", "look", "rock", "peace", "deerhop", "ribbonshow"],
  cues: {
    pat: ["shy", "rock", "bounce", "cheekpoke", "twintail"],
    jealous: "pout",
    talk: "tell",
    done: ["peace", "fingerheart", "slap", "cheerup"],
    allDone: ["dance", "bigHeart", "idolstep"],
    levelUp: ["hug", "fingerheart", "blowkiss"],
    outfit: "pose",
    song: ["mic", "dance", "guitar"],
    focus: ["fists", "countin", "hush", "cheerup"],
    welcome: ["wave", "bounce", "tiptoe"],
    goodnight: "bow"
  }
};

const MANNERS: Record<string, Manner> = {
  sheena: {
    habits: [["tuck"], ["stretch"], ["cocoa"], ["think", "nod"], ["hum"], ["wave"]],
    focus: [["cocoa"], ["stretch"]],
    sleepy: [["yawn"], ["stretch"]],
    gait: "walk",
    arrive: ["look", "tuck"],
    cues: { pat: "shy", done: "clap", song: "hum", focus: "nod", goodnight: "bow" }
  },
  mimi: {
    habits: [["rock"], ["hop", "hop"], ["look", "wave"], ["eat", "cheer"], ["stretch"], ["dance"], ["yawn"]],
    focus: [["stretch"], ["yawn"], ["eat"]],
    sleepy: [["yawn"]],
    gait: "skip",
    arrive: ["look", "rock"],
    cues: { pat: "rock", done: "cheer", song: "dance", focus: "cheer", goodnight: "wave" }
  },

  // The president: a straight back, small gestures, and a teddy bear nobody is to know about.
  mei: {
    pep: -0.25,
    tempo: 0.88,
    toy: "bear",
    stance: (t, me) => rest(t, { hz: 0.06, sway: 5 }, { headNod: -0.08, [outer(me)]: { k: 0, a: 9, e: -5, z: 0 }, [inner(me)]: cradle(-26, 846, -14, 0), legs: { x: -5 } }),
    habits: [["fold"], ["tuck"], ["bear"], ["cocoa"], ["think", "nod"], ["flip"], ["sigh"]],
    focus: [["cocoa"], ["fold", "nod"]],
    sleepy: [["bear"], ["yawn"]],
    gait: "walk",
    arrive: ["fold", "tuck"],
    cues: { pat: "tuck", jealous: "fold", talk: "tell", done: "nod", allDone: "nod", levelUp: "shy", outfit: "flip", song: "tuck", focus: "fold", welcome: "bow", goodnight: "bow" },
    moves: own({ length: 1.16, stride: 236, reach: 56, lift: 22, bounce: 6, swing: 10, hips: 5, lean: 0.4, sway: 0.7, nod: -0.06 }),
    faces: { tuck: "calm", hug: "shy", cheer: "beam", flip: "calm", bear: "soft", dance: "soft", nod: "smile" }
  },
  // A gal, or so she thinks: hand on her hip, phone at the ready, all of it with bounce.
  yuzu: {
    pep: 1.05,
    tempo: 1.06,
    stance: (t, me) => rest(t, { hz: 0.13, sway: 7, hip: -15 * sideOf(me) }, { y: -7 * Math.max(0, wave(t, 0.9)), hipY: 5 * wave(t, 0.9), headTilt: 5 * sideOf(me) + 2 * wave(t, 0.12), [outer(me)]: HIP, [inner(me)]: { k: 0, a: 20 + 5 * wave(t, 0.45), e: -14, w: 10 }, [me.to < 0 ? "l" : "r"]: { x: 14, t: 16 } }),
    habits: [["peace"], ["phone", "startle"], ["selfie"], ["fists"], ["look", "wave"], ["curl"], ["hop", "peace"], ["pout"]],
    focus: [["phone", "nod"], ["fists"], ["stretch"]],
    sleepy: [["yawn"], ["phone"]],
    gait: "skip",
    arrive: ["peace", "look"],
    cues: { pat: "shy", jealous: "pout", talk: "tell", done: "peace", allDone: "cheer", levelUp: "hug", outfit: "selfie", song: "dance", focus: "fists", welcome: "peace", goodnight: "wave" },
    moves: own({ length: 0.92, stride: 268, reach: 66, lift: 44, bounce: 25, swing: 35, hips: 15, lean: 3.8, sway: 4 }),
    faces: { peace: "soft", phone: "smile", selfie: "soft", curl: "smile" }
  },

  // Looks after everyone, hands folded, always a little turned towards 优.
  haruka: {
    pep: 0.25,
    clings: true,
    stance: (t, me) => rest(t, { hz: 0.1, sway: 9 }, { headTilt: 2.5 * me.to + 1.6 * wave(t, 0.08), headTurn: 0.12 * me.to, L: cradle(34, 896 + 4 * wave(t, 0.24), -18, 0), R: cradle(18, 912 + 4 * wave(t, 0.24), -22, 0), legs: { x: -6, t: -6 } }),
    habits: [["blossom"], ["ribbon"], ["eat", "nod"], ["dote"], ["hum"], ["clap"], ["think", "wave"]],
    focus: [["cocoa"], ["fists"], ["blossom"]],
    sleepy: [["yawn"], ["hum"]],
    gait: "walk",
    arrive: ["dote", "wave"],
    cues: { pat: "shy", jealous: "pout", talk: "tell", done: "clap", allDone: "clap", levelUp: "hug", outfit: "pose", song: "hum", focus: "fists", welcome: "wave", goodnight: "wave" },
    moves: own({ length: 1.05, stride: 216, reach: 50, lift: 27, bounce: 13, hips: 8, lean: 1.6, sway: 3, carry: (t) => ({ L: { k: 1, x: 20, y: 806 + 5 * wave(t, 1.9), z: 0 }, R: { k: 1, x: 14, y: 820 + 5 * wave(t, 1.9), z: 0 } }) }),
    faces: { eat: "beam", clap: "joy", tuck: "soft", hug: "joy" }
  },
  // Never both feet on the ground for long.
  yu: {
    pep: 1.25,
    tempo: 1.06,
    stance: (t) => {
      const up = Math.abs(wave(t, 0.72)) * smooth(wave(t, 0.11) * 3 + 0.4);
      return rest(t, { hz: 0.2, sway: 15, tip: 0.35 }, { y: -9 * up, hipY: 6 * (1 - up), arms: { k: 0, a: 15 + 16 * up, e: -4 + 6 * up, w: 6 + 9 * up, z: 0 }, legs: { x: 6, t: 14 } });
    },
    habits: [["hop", "hop", "hop"], ["doughnut", "cheer"], ["blossom", "hop"], ["twirl"], ["look", "wave"], ["fists"], ["dance"], ["peace"]],
    focus: [["doughnut"], ["stretch"], ["rock"]],
    sleepy: [["yawn", "doze", "startle"]],
    gait: "skip",
    arrive: ["twirl", "hop"],
    cues: { pat: "hop", jealous: "pout", talk: "tell", done: "cheer", allDone: "twirl", levelUp: "hug", outfit: "twirl", song: "dance", focus: "cheer", welcome: "hop", goodnight: "yawn" },
    moves: { ...own({ length: 0.72, stride: 226, reach: 56, lift: 58, bounce: 34, swing: 42, hips: 10, lean: 4.6, sway: 6 }), doughnut: snack("matcha", "matcha_bitten") }
  },

  // Level-headed, hands where they belong. The stars are for later.
  koito: {
    pep: 0,
    tempo: 0.96,
    stance: (t) => rest(t, { hz: 0.07, sway: 6 }, { arms: { k: 0, a: 18 + 1.6 * wave(t, 0.24), e: -21, w: 5, z: 0 }, legs: { x: 0 } }),
    habits: [["sigh"], ["lamp"], ["scratch"], ["stretch"], ["think"], ["cocoa"], ["nod"], ["look"]],
    focus: [["cocoa"], ["think", "nod"], ["stretch"]],
    sleepy: [["lamp"], ["yawn"]],
    gait: "walk",
    arrive: ["look", "stretch"],
    cues: { pat: "sigh", jealous: "sigh", talk: "tell", done: "nod", allDone: "clap", levelUp: "stroke", outfit: "scratch", song: "hum", focus: "fists", welcome: "wave", goodnight: "nod" },
    moves: own({ length: 1, stride: 250, reach: 62, lift: 28, bounce: 9, swing: 21, hips: 6, lean: 1.4, sway: 1.2 }),
    faces: { sigh: "calm", scratch: "shy", stretch: "calm", clap: "beam", stroke: "soft", fists: "smile", hug: "shy", look: "ponder" }
  },
  // Perfect posture for the whole school; hands behind her back, and one step too close.
  touko: {
    pep: 0.35,
    tempo: 0.94,
    stance: (t, me) => rest(t, { hz: 0.08, sway: 8, hip: 9 * sideOf(me) }, { lean: 1.4 * me.to, headTilt: 5 * me.to + 1.8 * wave(t, 0.07), headTurn: 0.14 * me.to, arms: { k: 1, x: 8, y: 884, z: -1 }, [me.to < 0 ? "r" : "l"]: { x: -20, t: 10 } }),
    habits: [["tease"], ["act"], ["tuck"], ["flip"], ["cocoa"], ["think", "hush"], ["wave"]],
    focus: [["act", "nod"], ["cocoa"], ["tuck"]],
    sleepy: [["nestle"], ["yawn"]],
    gait: "walk",
    arrive: ["tease", "flip"],
    cues: { pat: "shy", jealous: "pout", talk: "tease", done: "clap", allDone: "hug", levelUp: "hug", outfit: "pose", song: "hum", focus: "nod", welcome: "wave", goodnight: "nestle" },
    moves: own({ length: 1.14, stride: 278, reach: 68, lift: 25, bounce: 8, swing: 15, hips: 14, lean: 1, sway: 1.6, nod: -0.05 }),
    faces: { tease: "soft", act: "beam", flip: "smile", nestle: "soft", pout: "pout" }
  },

  // Everything is a bit of an effort.
  shimamura: {
    pep: -0.45,
    tempo: 0.76,
    stance: (t) => rest(t, { hz: 0.05, sway: 9, tip: 0.38 }, { headNod: 0.1, headY: 4, hipY: 5, squash: 0.005,
      arms: { k: 0, a: 11 + 1.5 * wave(t, 0.2), e: -52, z: -1 }, legs: { x: 4, t: 5 } }),
    habits: [["yawn"], ["boomerang"], ["doze", "startle"], ["sigh"], ["stretch", "yawn"], ["scratch"], ["cocoa"]],
    focus: [["doze", "nod"], ["yawn"], ["cocoa"]],
    sleepy: [["doze", "startle"], ["yawn"]],
    gait: "walk",
    arrive: ["yawn", "sigh"],
    cues: { pat: "yawn", jealous: "scratch", talk: "tell", done: "nod", allDone: "stretch", levelUp: "stroke", outfit: "scratch", song: "hum", focus: "yawn", welcome: "wave", goodnight: "doze" },
    moves: own({ length: 1.14, stride: 214, reach: 48, lift: 11, bounce: 8, hips: 13, lean: 4.4, sway: 4.6, nod: 0.24, carry: (t) => ({ arms: { ...POCKET, a: 31 + 3 * wave(t, 0.88) } }) }),
    faces: { sigh: "calm", scratch: "smile", stretch: "sing", stroke: "soft", startle: "surprise", hug: "smile", boomerang: "smile" }
  },
  // Every joint knows that 岛村 might be looking.
  adachi: {
    pep: 0.15,
    tempo: 1.08,
    stance: (t, me) => rest(t, { hz: 0.16, sway: 3.5 }, { squash: -0.012, headTurn: -0.2 * me.to + 0.1 * wave(t, 0.11), headNod: 0.1, L: { k: 0, a: 7, e: -4, w: 10 + 6 * wave(t, 0.7), z: 0 }, R: { k: 0, a: 7, e: -4, w: 10 + 6 * wave(t, 0.7, 0.4), z: 0 }, legs: { x: -9, t: -14 } }),
    habits: [["fidget"], ["letter", "hide"], ["look", "startle"], ["scratch"], ["fidget", "panic"], ["think", "shy"], ["tuck"]],
    focus: [["fidget"], ["fists"], ["cocoa"]],
    sleepy: [["yawn"], ["fidget"]],
    gait: "walk",
    arrive: ["fidget", "scratch"],
    cues: { pat: "hide", jealous: "pout", talk: "fidget", done: "nod", allDone: "fists", levelUp: "panic", outfit: "hide", song: "hum", focus: "fists", welcome: "startle", goodnight: "fidget" },
    // Same arm, same leg.
    moves: own({ length: 0.96, stride: 236, reach: 58, lift: 34, bounce: 4, swing: -30, hips: 2, lean: 0.6, sway: 0.4 }),
    faces: { look: "smile", fists: "beam", tuck: "shy", hum: "calm", cocoa: "calm" }
  },

  // Every street is a runway.
  mai: {
    pep: 0.7,
    tempo: 0.94,
    clings: true,
    stance: (t, me) => rest(t, { hz: 0.07, sway: 5, hip: -24 * sideOf(me) }, { headNod: -0.04, headTilt: 1.7 * sideOf(me) + 1.1 * wave(t, 0.08), turn: 0.18 * sideOf(me), [outer(me)]: HIP, [inner(me)]: { k: 0, a: 19 + 2 * wave(t, 0.24), e: -9, w: 16 }, [me.to < 0 ? "l" : "r"]: { x: 24, t: 18 } }),
    habits: [["flip"], ["offer"], ["bow"], ["pose"], ["curl"], ["wave"]],
    focus: [["cocoa"], ["flip", "nod"]],
    sleepy: [["yawn"], ["curl"]],
    gait: "walk",
    arrive: ["flip", "pose"],
    cues: { pat: "flip", jealous: "fold", talk: "tell", done: "clap", allDone: "offer", levelUp: "hug", outfit: "pose", song: "hum", focus: "nod", welcome: "bow", goodnight: "bow" },
    moves: own({ length: 1.08, stride: 306, reach: 74, lift: 30, bounce: 8, swing: 19, hips: 25, lean: -0.6, sway: 2, nod: -0.1 }),
    faces: { pose: "beam", offer: "soft", hug: "joy", wave: "beam", curl: "smile", bow: "soft" }
  },
  // Playing a cheerful girl at full strain; the battery is at four percent.
  renako: {
    pep: 0.8,
    tempo: 1.12,
    clings: false,
    stance: (t, me) => rest(t, { hz: 0.2, sway: 5 }, { squash: 0.012, headTurn: 0.17 * wave(t, 0.13), headNod: 0.05, lean: -1.2 * me.to, L: { k: 1, x: 45 + 4 * wave(t, 0.75), y: 874, z: 0 }, R: { k: 1, x: 24 + 3 * wave(t, 0.75, 0.5), y: 895, z: 0 }, l: { x: 6, t: -4 }, r: { x: 28, t: 7, y: -3 } }),
    habits: [["game", "fists"], ["nope"], ["panic", "sigh"], ["look", "startle"], ["scratch"], ["game", "sigh"], ["peace", "hide"]],
    focus: [["game"], ["sigh", "fists"], ["stretch"]],
    sleepy: [["game", "yawn"], ["yawn"]],
    gait: "walk",
    arrive: ["sigh", "look"],
    cues: { pat: "panic", jealous: "pout", talk: "tell", done: "fists", allDone: "fists", levelUp: "panic", outfit: "hide", song: "listen", focus: "fists", welcome: "peace", goodnight: "sigh" },
    // Small quick steps, and one eye on every exit.
    moves: own({ length: 0.6, stride: 152, reach: 36, lift: 32, bounce: 13, hips: 5, lean: 5, sway: 2, nod: 0.12, carry: (t, { dir }) => ({ headTurn: dir * 0.35 + 0.55 * wave(t, 1 / 0.6 / 2), L: { k: 1, x: 24, y: 760 + 9 * wave(t, 3.3), z: 0 }, R: { k: 1, x: 22, y: 774 + 9 * wave(t, 3.3), z: 0 } }) }),
    faces: { peace: "beam", look: "ponder", scratch: "beam", hug: "surprise", fists: "beam", game: "calm" }
  },

  // Cool until someone tells her so. One foot is always counting.
  yori: {
    pep: 0.05,
    tempo: 0.95,
    stance: (t, me) => rest(t, { hz: 0.08, sway: 5, hip: 12 * sideOf(me) }, { headNod: 0.05 + 0.03 * wave(t, 1.5), headTilt: -3 * sideOf(me) + 1.2 * wave(t, 0.09), arms: POCKET, [me.to < 0 ? "r" : "l"]: { x: 12, y: -4 * Math.max(0, wave(t, 1.5)), t: 8 + 13 * Math.max(0, wave(t, 1.5)) } }),
    habits: [["guitar"], ["scratch"], ["guitar", "nod"], ["fold"], ["stretch"], ["hum"], ["think", "guitar"]],
    focus: [["guitar"], ["cocoa"], ["think", "nod"]],
    sleepy: [["yawn"], ["hum"]],
    gait: "walk",
    arrive: ["scratch", "look"],
    cues: { pat: "scratch", jealous: "fold", talk: "tell", done: "nod", allDone: "guitar", levelUp: "hide", outfit: "scratch", song: "guitar", focus: "nod", welcome: "wave", goodnight: "wave" },
    moves: own({ length: 1.1, stride: 264, reach: 64, lift: 22, bounce: 12, hips: 10, lean: 1.2, sway: 3, carry: (t) => ({ headNod: 0.08 + 0.12 * wave(t, 1 / 0.55), arms: POCKET }) }),
    faces: { guitar: "soft", scratch: "shy", fold: "pout", stretch: "sing", hug: "shy", look: "calm" }
  },
  // Listens with everything she has, and bakes.
  himari: {
    pep: 1,
    stance: (t, me) => rest(t, { hz: 0.24, sway: 11, tip: 0.5 }, { lean: 1.6 * me.to + 1.2 * wave(t, 0.24), headY: 6, headNod: -0.04, y: -5 * Math.abs(wave(t, 0.48)), arms: { k: 1, x: 8, y: 886, z: -1 } }),
    habits: [["dote"], ["cupcake", "fists"], ["rock"], ["hum"], ["look", "wave"], ["hop", "clap"], ["twirl"]],
    focus: [["cupcake"], ["dote"], ["fists"]],
    sleepy: [["yawn"], ["dote"]],
    gait: "skip",
    arrive: ["rock", "wave"],
    cues: { pat: "dote", jealous: "pout", talk: "dote", done: "fists", allDone: "cheer", levelUp: "hug", outfit: "twirl", song: "dote", focus: "fists", welcome: "cheer", goodnight: "wave" },
    moves: own({ length: 0.84, stride: 266, reach: 64, lift: 50, bounce: 30, swing: 30, hips: 11, lean: 3, sway: 5 })
  },

  // The girl everyone looks up to, down to the last fingertip.
  airi: {
    pep: 0.15,
    tempo: 0.94,
    clings: false,
    stance: (t, me) => rest(t, { hz: 0.08, sway: 5, hip: 14 * sideOf(me) }, { headNod: -0.1, headTilt: -4 * sideOf(me) + 1.2 * wave(t, 0.07), [outer(me)]: { k: 0, a: 14 + 1.5 * wave(t, 0.22), e: -12, w: 6, z: 0 }, [inner(me)]: cradle(16, 822, -16, 0), [me.to < 0 ? "r" : "l"]: { x: 16, t: 14 } }),
    habits: [["curl"], ["hush"], ["fold"], ["flip"], ["tease"], ["memo"], ["sigh"]],
    focus: [["fold", "nod"], ["memo"], ["curl"]],
    sleepy: [["yawn"], ["curl"]],
    gait: "walk",
    arrive: ["flip", "fold"],
    cues: { pat: "curl", jealous: "fold", talk: "hush", done: "nod", allDone: "clap", levelUp: "tease", outfit: "flip", song: "hum", focus: "fold", welcome: "wave", goodnight: "hush" },
    moves: own({ length: 1, stride: 262, reach: 64, lift: 25, bounce: 9, swing: 16, hips: 18, lean: 0.2, sway: 1.6, nod: -0.1 }),
    faces: { hush: "soft", fold: "pout", clap: "smile", wave: "beam", phone: "calm", hug: "shy", tease: "soft", sigh: "pout" }
  },
  // Slow, quiet, and closer than one thinks.
  hinako: {
    pep: 0.1,
    tempo: 0.8,
    clings: true,
    stance: (t, me) => rest(t, { hz: 0.12, sway: 13, tip: 0.4 }, { headNod: 0.16, headTilt: 5 * me.to + 3 * wave(t, 0.1), L: { k: 1, x: 12, y: 902, z: 0 }, R: { k: 1, x: 8, y: 914, z: 0 }, legs: { x: -9, t: -18 } }),
    habits: [["fidget"], ["letter"], ["nestle"], ["hide"], ["hum"], ["doze", "startle"], ["cocoa"]],
    focus: [["fidget"], ["hum"], ["cocoa"]],
    sleepy: [["doze", "startle"], ["yawn"], ["nestle"]],
    gait: "walk",
    arrive: ["fidget", "nestle"],
    cues: { pat: "nestle", jealous: "letter", talk: "fidget", done: "clap", allDone: "shy", levelUp: "hug", outfit: "hide", song: "hum", focus: "nod", welcome: "bow", goodnight: "nestle" },
    moves: own({ length: 0.98, stride: 172, reach: 40, lift: 17, bounce: 8, hips: 8, lean: 1.8, sway: 4.4, nod: 0.22, carry: () => ({ L: { k: 1, x: 12, y: 902, z: 0 }, R: { k: 1, x: 8, y: 914, z: 0 } }) }),
    faces: { hum: "soft", hug: "joy", clap: "beam", nestle: "soft" }
  },

  // A deer at the edge of the wood that sings to itself.
  kano: {
    pep: 0.4,
    tempo: 0.92,
    stance: (t) => rest(t, { hz: 0.17, sway: 13, tip: 0.55 }, { L: { k: 0, a: 25 + 4 * wave(t, 0.17), e: -16, w: 26, z: 0 }, R: { k: 0, a: 25 - 4 * wave(t, 0.17), e: -16, w: 26, z: 0 }, legs: { x: -5, t: 4 } }),
    habits: [["antlers"], ["mic"], ["hum"], ["curtsy"], ["blossom"], ["look", "antlers"], ["cocoa"]],
    focus: [["hum"], ["cocoa"], ["blossom"]],
    sleepy: [["hum"], ["yawn"]],
    gait: "walk",
    arrive: ["look", "antlers"],
    cues: { pat: "antlers", jealous: "fidget", talk: "tell", done: "clap", allDone: "mic", levelUp: "hug", outfit: "curtsy", song: "mic", focus: "fists", welcome: "curtsy", goodnight: "hum" },
    // High, light steps.
    moves: own({ length: 1.12, stride: 238, reach: 54, lift: 48, bounce: 20, swing: 16, hips: 8, lean: 1, sway: 5 }),
    faces: { hum: "sing", clap: "joy", look: "ponder", tell: "smile" }
  },
  // On stage, wherever that is.
  mahoro: {
    pep: 1,
    tempo: 1.04,
    stance: (t, me) => rest(t, { hz: 0.11, sway: 8, hip: 13 * sideOf(me) }, { y: -8 * Math.abs(wave(t, 0.75)), headTilt: -5 * sideOf(me) + 2.4 * wave(t, 0.375), [outer(me)]: { k: 0, a: 40, e: -18, w: 30, z: 0 }, [inner(me)]: { k: 0, a: 48, e: -84, w: -8, z: 0 }, [me.to < 0 ? "r" : "l"]: { x: 20, y: -5 * Math.max(0, wave(t, 0.75)), t: 16 } }),
    habits: [["twirl", "peace"], ["mic"], ["pose"], ["dance"], ["selfie"], ["curl"], ["peace", "wave"]],
    focus: [["hum"], ["compose"], ["stretch"]],
    sleepy: [["yawn"], ["curl"]],
    gait: "skip",
    arrive: ["twirl", "peace"],
    cues: { pat: "peace", jealous: "pout", talk: "tell", done: "twirl", allDone: "dance", levelUp: "hug", outfit: "pose", song: "mic", focus: "cheer", welcome: "peace", goodnight: "curtsy" },
    moves: own({ length: 0.9, stride: 272, reach: 66, lift: 38, bounce: 21, swing: 28, hips: 19, lean: 1.6, sway: 4 }),
    faces: { peace: "beam", pose: "beam", mic: "sing", selfie: "beam" }
  },

  // The same singer as the user's own 鹿乃, built and drawn: she hums, tries out steps, looks for the
  // camera, and gets hungry in between.
  mahoro3d: SINGER_MANNER,
  mahoro2d: {
    ...SINGER_MANNER,
    pep: 0.8,
    stance: (t, me) =>
      rest(t, { hz: 0.1, sway: 9, tip: 0.24 }, {
        y: -5 * Math.max(0, wave(t, 0.5)) * smooth(wave(t, 0.05) * 3 - 0.6),
        turn: 0.1 * wave(t, 0.07, 0.3),
        L: { k: 0, a: 19 + 3 * wave(t, 0.24), e: -7, w: 8, z: 0 },
        R: { k: 0, a: 19 + 3 * wave(t, 0.24, 0.1), e: -7, w: 8, z: 0 },
        [me.to < 0 ? "r" : "l"]: { x: 4, t: 5 }
      }),
    moves: own({ length: 0.92, stride: 250, reach: 60, lift: 34, bounce: 19, swing: 24, hips: 15, lean: 1.4, sway: 3.4 })
  }
};

export const mannerOf = (art: string, who: Who): Manner => MANNERS[art] ?? MANNERS[who];

/** What her movements get to know about her. */
export const selfOf = (manner: Manner, who: Who, to: -1 | 0 | 1, art?: string): Self => ({
  who,
  art,
  to,
  dir: 1,
  pep: manner.pep ?? (who === "mimi" ? 1 : 0),
  stance: manner.stance ?? stand,
  clings: manner.clings ?? who === "mimi",
  toy: manner.toy ?? (who === "mimi" ? "rabbit" : "puppy")
});
