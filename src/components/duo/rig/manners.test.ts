import { describe, expect, it } from "vitest";
import { COUPLES, girlOf } from "../cast";
import type { Who } from "../lines";
import type { Actor } from "./actor";
import { mannerOf, selfOf } from "./manners";
import { motionOf } from "./motions";
import { dress } from "./rigs";
import { Director } from "./stage";
import { castOf } from "./troupe";

const GIRLS: Who[] = ["sheena", "mimi"];
/** Those who were drawn; the built one has tests of her own. */
const DRAWN = Object.keys(COUPLES).filter((key) => !COUPLES[key].model);

describe("little scenes", () => {
  const stage = (couple: string) => ({
    cast: castOf(couple) as Record<Who, Actor>,
    skins: { sheena: dress(couple, "sheena", "uniform").skin, mimi: dress(couple, "mimi", "uniform").skin },
    room: { sheena: [-900, 0], mimi: [-1600, 0] } as Record<Who, [number, number]>,
    apart: 770,
    close: 610
  });
  const play = async (s: ReturnType<typeof stage>, done: () => boolean) => {
    for (let i = 0; i < 30 * 120 && !done(); i++) {
      for (const who of GIRLS) s.cast[who].step(1 / 30, s.skins[who], false);
      // Scenes go on in promises.
      if (i % 3 === 0) await Promise.resolve().then(() => undefined);
    }
  };

  it.each(DRAWN)("of %s end, and nobody walks through her friend", async (couple) => {
    for (let roll = 0.02; roll < 1; roll += 0.09) {
      const s = stage(couple);
      const director = new Director(s, () => roll);
      let over = false;
      void director.improvise().then(() => (over = true));
      await play(s, () => over);
      expect(over, `scene at ${roll.toFixed(2)}`).toBe(true);
      expect(s.cast.mimi.x + 770 - s.cast.sheena.x).toBeGreaterThan(550);
    }
  });

  it("make way for something that matters", async () => {
    const s = stage("kimishinu");
    const director = new Director(s, () => 0.3);
    void director.improvise();
    expect(director.free).toBe(false);
    director.cue({ mimi: "cheer" });
    expect(s.cast.mimi.name).toBe("cheer");
    await play(s, () => director.free);
    expect(director.free).toBe(true);
  });
});

it("gives everyone her own way of standing, walking and passing the time", () => {
  const girls = DRAWN.flatMap((couple) => GIRLS.map((who) => ({ art: girlOf(couple, who).art, who })));
  const ways = girls.map(({ art, who }) => {
    const manner = mannerOf(art, who);
    const me = selfOf(manner, who, who === "sheena" ? 1 : -1);
    const walk = manner.moves?.walk ?? motionOf("walk");
    return { art, stance: JSON.stringify(me.stance(1.3, me)), walk: JSON.stringify(walk.draw(0.3, me)), habits: JSON.stringify(manner.habits), cues: JSON.stringify(manner.cues) };
  });
  for (const part of ["stance", "walk", "habits", "cues"] as const) expect(new Set(ways.map((w) => w[part])).size, part).toBe(girls.length);
});
