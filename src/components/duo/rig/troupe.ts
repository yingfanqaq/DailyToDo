import { girlOf, isModel, placesOf } from "../cast";
import type { Who } from "../lines";
import { ModelActor } from "../model/actor";
import { Actor } from "./actor";
import type { Performer } from "./performer";

export type Cast = Partial<Record<Who, Performer>>;

/** Everyone of a couple who is there, each with her own ways; next to someone they look at each other. */
export function castOf(couple: string | undefined, places: Who[] = placesOf(couple)): Cast {
  const alone = places.length < 2;
  const cast: Cast = {};
  for (const who of places) {
    const to = alone ? 0 : who === "sheena" ? 1 : -1;
    cast[who] = isModel(couple) ? new ModelActor(who, to) : new Actor(who, to, girlOf(couple, who).art);
  }
  return cast;
}
