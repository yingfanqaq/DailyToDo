import type { Cue, Who } from "../lines";
import type { MotionName } from "./motions";
import type { Performer } from "./performer";

/** How the one who speaks, and the one who listens, move with what is said, unless they have ways of their own. */
const MOVES: Partial<Record<Cue, { by: MotionName; other?: Partial<Record<Who, MotionName>> }>> = {
  pat: { by: "shy", other: { sheena: "nod", mimi: "peek" } },
  jealous: { by: "pout", other: { sheena: "startle", mimi: "startle" } },
  talk: { by: "tell", other: { sheena: "nod", mimi: "nod" } },
  done: { by: "cheer", other: { sheena: "clap", mimi: "clap" } },
  allDone: { by: "dance", other: { sheena: "dance", mimi: "dance" } },
  levelUp: { by: "cheer", other: { sheena: "hug", mimi: "hug" } },
  outfit: { by: "pose", other: { sheena: "pose", mimi: "pose" } },
  song: { by: "hum", other: { sheena: "hum", mimi: "dance" } },
  focus: { by: "cheer", other: { sheena: "nod", mimi: "cheer" } },
  welcome: { by: "wave", other: { sheena: "bow", mimi: "hop" } },
  goodnight: { by: "wave", other: { sheena: "wave", mimi: "yawn" } }
};

/** Some things they do together, or side by side in their own ways. */
const SHARED: Cue[] = ["allDone", "outfit", "song", "focus"];

export function movesFor(cue: Cue, by: Who, cast: Partial<Record<Who, Performer>>): Partial<Record<Who, MotionName>> {
  const moves = MOVES[cue];
  if (!moves) return {};
  const other: Who = by === "mimi" ? "sheena" : "mimi";
  const own = (who: Who) => {
    const way = cast[who]?.manner.cues?.[cue];
    return Array.isArray(way) ? way[Math.floor(Math.random() * way.length)] : way;
  };
  return { [by]: own(by) ?? moves.by, [other]: (SHARED.includes(cue) ? own(other) : undefined) ?? moves.other?.[other] };
}
