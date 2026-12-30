import type { Who } from "../lines";
import type { MotionName } from "./motions";
import type { Performer } from "./performer";

/** The girls who are there, and where they can go (pixels of the drawing, as `Actor.x`). */
export interface Stage {
  cast: Partial<Record<Who, Performer>>;
  /** How far each may walk to the left and right; without it they stay where they are. */
  room?: Record<Who, [min: number, max: number]>;
  /** Their distance when both are at x = 0, and how close they come for a hug. */
  apart: number;
  close: number;
}

/** A little scene: resolves when it is over, and simply never goes on if something interrupts it. */
type Scene = (s: Stage, roll: () => number) => Promise<unknown>;

const play = (actor: Performer | undefined, name: MotionName) => new Promise<void>((done) => (actor ? actor.play(name, done) : done()));
const go = (actor: Performer | undefined, x: number, by: "walk" | "skip" = "walk") => new Promise<void>((done) => (actor ? actor.walkTo(x, by, done) : done()));
const both = (s: Stage, sheena: MotionName, mimi: MotionName = sheena) => Promise.all([play(s.cast.sheena, sheena), play(s.cast.mimi, mimi)]);
const pick = <T,>(options: readonly T[], roll: () => number) => options[Math.min(options.length - 1, Math.floor(roll() * options.length))];

/** One of them (ミミ, unless told otherwise) comes over; afterwards she goes back to where she was. */
async function near(s: Stage, then: () => Promise<unknown>, by?: "walk" | "skip", who: Who = "mimi") {
  const { sheena, mimi } = s.cast;
  const guest = s.cast[who];
  if (!sheena || !mimi || !guest) return;
  const home = guest.x;
  const spot = who === "mimi" ? sheena.x - (s.apart - s.close) : mimi.x + (s.apart - s.close);
  if (s.room) await go(guest, spot, by ?? guest.manner.gait);
  await then();
  if (s.room) await go(guest, home, "walk");
}

/** One of the little things she does by herself. */
function solo(actor: Performer, names: readonly MotionName[]): Scene {
  return async () => {
    for (const name of names) await play(actor, name);
  };
}

/** A walk, a look around, and on. They never pass each other. */
function stroll(who: Who): Scene {
  return async (s, roll) => {
    const actor = s.cast[who];
    const friend = s.cast[who === "mimi" ? "sheena" : "mimi"];
    if (!actor || !s.room) return play(actor, "look");
    let [min, max] = s.room[who];
    if (friend && who === "mimi") min = Math.max(min, friend.x - (s.apart - s.close));
    if (friend && who === "sheena") max = Math.min(max, friend.x + (s.apart - s.close));
    const target = min + (max - min) * roll();
    await go(actor, target, roll() < 0.5 ? actor.manner.gait : "walk");
    await play(actor, pick(actor.manner.arrive, roll));
  };
}

/** Small scenes for two, by the girl on the left: what they are like with each other. */
const SCENES: Record<string, Scene[]> = {
  sheena: [
    // Rice balls, made by シーナ.
    (s) => near(s, async () => {
      await play(s.cast.sheena, "tell");
      await both(s, "nod", "clap");
      await both(s, "eat");
      await both(s, "clap", "cheer");
    }),
    // A song they both know.
    (s) => both(s, "hum").then(() => both(s, "dance")),
    // ミミ leans over, シーナ doesn't know where to look.
    (s) => near(s, async () => {
      await play(s.cast.mimi, "peek");
      await both(s, "shy", "rock");
    }),
    // Jealous of whatever シーナ is reading.
    (s) => near(s, async () => {
      void play(s.cast.sheena, "cocoa");
      await play(s.cast.mimi, "look");
      await play(s.cast.mimi, "pout");
      await both(s, "hug");
    }),
    (s) => near(s, () => both(s, "hug")),
    (s) => near(s, () => both(s, "hold")),
    (s) => both(s, "wave")
  ],
  // 芽衣 & 柚子
  mei: [
    // 柚子 shows her something on the phone. The president has rules about phones.
    (s) => near(s, async () => {
      await both(s, "fold", "phone");
      await both(s, "sigh", "pout");
      await both(s, "stroke", "shy");
    }),
    // One picture of the two of them. Only one.
    (s) => near(s, async () => {
      await play(s.cast.mimi, "tug");
      await both(s, "tuck", "selfie");
    }),
    // Caught with the bear.
    async (s) => {
      const bear = play(s.cast.sheena, "bear");
      await play(s.cast.mimi, "look");
      await play(s.cast.mimi, "startle");
      await bear;
      await both(s, "fold", "fists");
    },
    (s) => near(s, () => both(s, "hug"))
  ],
  // 春香 & 优
  haruka: [
    // Come on, before the bell rings.
    (s) => near(s, async () => {
      await both(s, "startle", "tug");
      await both(s, "hold");
      await both(s, "clap", "hop");
    }),
    // The cherry trees.
    async (s) => {
      await play(s.cast.sheena, "blossom");
      await near(s, async () => {
        await both(s, "stroke", "rock");
        await both(s, "hug");
      });
    },
    // A matcha dessert is more fun when somebody watches.
    async (s) => {
      await both(s, "dote", "doughnut");
      await both(s, "clap", "twirl");
    },
    // SBJK: Haruka gets adorably jealous, and Yu coaxes her straight into a hug.
    (s) => near(s, async () => {
      await both(s, "pout", "rock");
      await both(s, "shy", "tug");
      await both(s, "hug");
    }),
    (s) => near(s, () => both(s, "nestle"))
  ],
  // 侑 & 灯子
  koito: [
    // 灯子 comes a little too close. 侑 is not impressed, except that she is.
    (s) => near(s, async () => {
      await play(s.cast.mimi, "tease");
      await both(s, "sigh", "tease");
      await both(s, "scratch", "clap");
    }),
    // The planetarium for the living room.
    (s) => near(s, async () => {
      await both(s, "lamp", "look");
      await both(s, "nod", "nestle");
    }),
    // Rehearsal, with an honest audience.
    async (s) => {
      await both(s, "think", "act");
      await both(s, "clap", "shy");
    },
    (s) => near(s, () => both(s, "hold"))
  ],
  // 岛村 & 安达
  shimamura: [
    // It took 安达 a quarter of an hour to get this far.
    (s) => near(s, async () => {
      await both(s, "yawn", "fidget");
      await both(s, "stroke", "panic");
      await both(s, "nod", "hide");
    }, "walk"),
    // The boomerang was a present. Nobody knows why.
    async (s) => {
      await both(s, "boomerang", "look");
      await both(s, "nod", "clap");
    },
    // Asleep again.
    (s) => near(s, async () => {
      await both(s, "doze", "fidget");
      await both(s, "startle", "startle");
      await both(s, "scratch", "shy");
    }, "walk"),
    async (s) => {
      await both(s, "wave", "wave");
      await both(s, "nod", "shy");
    }
  ],
  // 真唯 & 玲奈子
  mai: [
    // A rose, in the middle of the corridor.
    (s) => near(s, async () => {
      await both(s, "offer", "startle");
      await both(s, "flip", "nope");
      await both(s, "bow", "hide");
    }, "walk", "sheena"),
    // ムリムリ!
    (s) => near(s, async () => {
      await both(s, "hug", "panic");
      await both(s, "clap", "sigh");
    }, "walk", "sheena"),
    // FPS showdown: Renako enters pro-gamer mode, Mai watches intently and rewards her with a fond headpat.
    (s) => near(s, async () => {
      await both(s, "curious", "game");
      await both(s, "clap", "fists");
      await both(s, "stroke", "shy");
    }, "walk", "sheena"),
    // Prince-like showcase + Renako's practiced extrovert peace sign melting into shyness.
    (s) => near(s, async () => {
      await both(s, "pose", "peace");
      await both(s, "offer", "shy");
    }, "walk", "sheena")
  ],
  // 依 & 阳鞠
  yori: [
    // The new song, for an audience of one.
    (s) => near(s, async () => {
      await both(s, "guitar", "dote");
      await both(s, "scratch", "clap");
    }),
    // Fresh from the oven.
    (s) => near(s, async () => {
      await both(s, "nod", "tell");
      await both(s, "cupcake");
      await both(s, "hide", "fists");
    }),
    async (s) => {
      await both(s, "guitar", "dance");
      await both(s, "nod", "cheer");
    },
    (s) => near(s, () => both(s, "hold"))
  ],
  // 爱吏 & 日奈子
  airi: [
    // Something nobody else needs to know.
    (s) => near(s, async () => {
      await both(s, "hush", "fidget");
      await both(s, "stroke", "nestle");
    }),
    // A letter, and the way it is received.
    (s) => near(s, async () => {
      await both(s, "fold", "letter");
      await both(s, "curl", "hide");
      await both(s, "tease", "shy");
    }),
    (s) => near(s, async () => {
      await both(s, "memo", "peek");
      await both(s, "hush", "shy");
      await both(s, "stroke", "nestle");
    }),
    (s) => near(s, () => both(s, "hug"))
  ],
  // 鹿乃 & まほろ
  kano: [
    // The concert.
    async (s) => {
      await both(s, "mic", "dance");
      await both(s, "curtsy");
    },
    async (s) => {
      await both(s, "hum", "mic");
      await both(s, "clap", "twirl");
    },
    // Two deer.
    (s) => near(s, () => both(s, "antlers")),
    (s) => near(s, () => both(s, "hug"))
  ]
};

/** Picks what happens next, and sees to it that one scene ends before another starts. */
export class Director {
  private busy = false;
  private take = 0;

  constructor(readonly stage: Stage, private readonly roll: () => number = Math.random) {
    for (const actor of Object.values(stage.cast)) actor.self.close = stage.room ? stage.close : stage.apart;
    const { sheena, mimi } = stage.cast;
    if (sheena && mimi) {
      const gap = () => stage.apart + mimi.x - sheena.x;
      sheena.self.gap = gap;
      mimi.self.gap = gap;
      const tallOf = (actor: Performer) => ("tall" in actor && typeof actor.tall === "number" ? actor.tall : 1.58);
      sheena.self.partnerTall = () => tallOf(mimi);
      mimi.self.partnerTall = () => tallOf(sheena);
    }
    if (sheena && mimi?.art === "yu") {
      mimi.self.beside = () => sheena.name === "stand" ? stage.apart + mimi.x - sheena.x : Infinity;
    }
  }

  get free() {
    return !this.busy && Object.values(this.stage.cast).every((a) => a.idle);
  }

  /** One scene of their own choosing. */
  async improvise(mood: "any" | "focus" | "sleepy" = "any", month = new Date().getMonth() + 1) {
    if (!this.free) return;
    const { cast } = this.stage;
    const here = Object.keys(cast) as Who[];
    const who = here[Math.floor(this.roll() * here.length)];
    const actor = cast[who] as Performer;
    const { habits, seasons, focus, sleepy } = actor.manner;
    const now = seasons?.filter((s) => s.months.includes(month)).flatMap((s) => s.habits) ?? [];
    const own = mood === "focus" ? focus : mood === "sleepy" ? sleepy : now.length && this.roll() < 0.2 ? now : habits;
    const together = mood === "any" && here.length === 2 && this.roll() < 0.45;
    const scene = together ? pick(SCENES[(cast.sheena as Performer).art] ?? SCENES.sheena, this.roll) : mood === "any" && this.roll() < 0.25 ? stroll(who) : solo(actor, pick(own, this.roll));
    this.busy = true;
    const take = ++this.take;
    await scene(this.stage, this.roll);
    if (take === this.take) this.busy = false;
  }

  /** Drops whatever is going on for something that matters now. */
  cue(moves: Partial<Record<Who, MotionName>>) {
    this.take++;
    this.busy = false;
    for (const who of Object.keys(this.stage.cast) as Who[]) {
      const actor = this.stage.cast[who];
      const move = moves[who];
      if (move) actor?.play(move);
      else if (actor && !actor.idle) actor.play(actor.base);
    }
  }
}
