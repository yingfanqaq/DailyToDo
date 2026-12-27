import { describe, expect, it } from "vitest";
import { COUPLES, type Figure, figureOf, girlOf, isModel, isSolo } from "../cast";
import type { Who } from "../lines";
import { ModelActor } from "../model/actor";
import { Actor } from "./actor";
import { gestureOf } from "./gestures";
import { poseOf } from "./pose";
import { mannerOf, selfOf } from "./manners";
import { motionOf } from "./motions";
import type { Performer } from "./performer";
import { dress } from "./rigs";
import { Director } from "./stage";
import { castOf } from "./troupe";

const GIRLS: Who[] = ["sheena", "mimi"];
/** Everyone as she is on stage, built where there is a model, and drawn. */
const FIGURES = [...new Set(Object.keys(COUPLES).flatMap((key) => (["3d", "2d"] as Figure[]).map((figure) => figureOf(key, figure))))];
const PAIRS = FIGURES.filter((key) => !isSolo(key));

it("gives all 19 roles their own hand positions at the same points in the action", () => {
  const cast = Object.keys(COUPLES).flatMap((key) => (isSolo(key) ? (["mimi"] as const) : GIRLS).map((who) => {
    const art = girlOf(figureOf(key, "2d"), who).art;
    return selfOf(mannerOf(art, who), who, who === "sheena" ? 1 : -1, art);
  }));
  expect(cast).toHaveLength(19);
  expect(new Set(cast.map((me) => gestureOf(me.art!).title)).size).toBe(cast.length);
  for (const name of ["sit", "sleep", "read", "study", "wave", "collar", "cocoa"] as const) {
    const motion = motionOf(name);
    const paths = cast.map((me) => [0.16, 0.34, 0.5, 0.72, 0.87].flatMap((p) => {
      const a = poseOf(motion.draw(motion.length * p, me));
      return [a.La, a.Le, a.Lw, a.Lx, a.Ly, a.Ra, a.Re, a.Rw, a.Rx, a.Ry].map(Math.round);
    }).join());
    expect(new Set(paths).size, name).toBe(cast.length);
  }
});

describe("little scenes", () => {
  const stage = (couple: string) => ({
    cast: castOf(couple) as Record<Who, Performer>,
    skins: isModel(couple) ? null : { sheena: dress(couple, "sheena", "uniform").skin, mimi: dress(couple, "mimi", "uniform").skin },
    room: { sheena: [-900, 0], mimi: [-1600, 0] } as Record<Who, [number, number]>,
    apart: 770,
    close: 610
  });
  const play = async (s: ReturnType<typeof stage>, done: () => boolean) => {
    for (let i = 0; i < 30 * 120 && !done(); i++) {
      for (const who of GIRLS) {
        const actor = s.cast[who];
        if (actor instanceof ModelActor) actor.step(1 / 30, "soft", false);
        else if (actor instanceof Actor && s.skins) actor.step(1 / 30, s.skins[who], false);
      }
      // Scenes go on in promises.
      if (i % 3 === 0) await Promise.resolve().then(() => undefined);
    }
  };

  it.each(PAIRS)("of %s end, and nobody walks through her friend", async (couple) => {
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
  const girls = Object.keys(COUPLES).filter((couple) => !isSolo(couple)).flatMap((couple) => GIRLS.map((who) => ({ art: girlOf(couple, who).art, who })));
  const ways = girls.map(({ art, who }) => {
    const manner = mannerOf(art, who);
    const me = selfOf(manner, who, who === "sheena" ? 1 : -1);
    const walk = manner.moves?.walk ?? motionOf("walk");
    return { art, stance: JSON.stringify(me.stance(1.3, me)), walk: JSON.stringify(walk.draw(0.3, me)), habits: JSON.stringify(manner.habits), cues: JSON.stringify(manner.cues) };
  });
  for (const part of ["stance", "walk", "habits", "cues"] as const) expect(new Set(ways.map((w) => w[part])).size, part).toBe(girls.length);
});
