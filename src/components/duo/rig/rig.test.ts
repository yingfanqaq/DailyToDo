import { describe, expect, it } from "vitest";
import data from "../../../assets/duo/rig/rig.json";
import { mockClient } from "../../../api/mockTransport";
import { COUPLES, girlOf } from "../cast";
import type { Who } from "../lines";
import { Actor } from "./actor";
import { mannerOf, selfOf } from "./manners";
import { MOTIONS, type MotionName, motionOf } from "./motions";
import { curve } from "./pose";
import { dress, lookOf, PROPS } from "./rigs";
import { OWN } from "./signature";
import { SINGER } from "./singer";
import { GROUND, type Skin } from "./skin";

const GIRLS: Who[] = ["sheena", "mimi"];
const NAMES = [...Object.keys(MOTIONS), ...Object.keys(OWN), ...Object.keys(SINGER)] as MotionName[];
/** Those who were drawn first; whoever is built has tests of her own as well. */
const DRAWN = Object.keys(COUPLES).filter((key) => !COUPLES[key].solo);
const FRAME = 1 / 60;

const run = (actor: Actor, skin: Skin, seconds: number, each?: () => void, frame = FRAME) => {
  for (let t = 0; t < seconds; t += frame) {
    actor.step(frame, skin, false);
    each?.();
  }
};
/** The lowest point of the feet. */
const soles = (skin: Skin) => {
  let low = -Infinity;
  for (const name of ["legL", "legR"] as const) {
    const g = skin.parts[name];
    if (g) for (let i = g.first; i < g.first + g.count; i++) low = Math.max(low, skin.points[i * 4 + 1]);
  }
  return low;
};

it("has a rig for every outfit in the shop, and every prop a movement uses", async () => {
  const { outfits, couples } = await mockClient.companionState();
  for (const who of GIRLS) {
    for (const { key } of outfits) expect(data[who].bodies, `${who} ${key}`).toHaveProperty(key);
  }
  for (const { key } of couples.filter((c) => DRAWN.includes(c.key))) {
    for (const who of GIRLS) {
      const { head, body } = lookOf(key, who, "uniform");
      for (const part of ["back", "front"]) expect(head, `${key} ${who}`).toHaveProperty(part);
      for (const part of ["torso", "armL", "armR", "legL", "legR"]) expect(body, `${key} ${who}`).toHaveProperty(part);
    }
  }
  for (const name of NAMES) {
    for (const who of GIRLS) {
      const held = motionOf(name).held?.(1.2, selfOf(mannerOf(who, who), who, 1));
      if (held) expect(PROPS, `${name}: ${held.what}`).toHaveProperty(held.what);
    }
  }
});

describe("a body in motion", () => {
  /** What everyone does, and what only she does. */
  const movesOf = (art: string, who: Who) => {
    const { habits, seasons = [], focus, sleepy, arrive, cues } = mannerOf(art, who);
    return new Set([...(Object.keys(MOTIONS) as MotionName[]), ...[...habits, ...seasons.flatMap((s) => s.habits), ...focus, ...sleepy, ...Object.values(cues ?? {})].flat(), ...arrive]);
  };
  const inOnePiece = (couple: string, who: Who, outfit: string, names: Iterable<MotionName>) => {
    const { skin } = dress(couple, who, outfit);
    for (const name of names) {
      const actor = new Actor(who, who === "sheena" ? 1 : -1, girlOf(couple, who).art);
      if (name === "walk" || name === "skip") actor.walkTo(2000, name);
      else actor.play(name);
      run(actor, skin, Math.min(2.4, motionOf(name).length), undefined, 1 / 12);
      let [min, max] = [Infinity, -Infinity];
      for (let i = 0; i < skin.points.length; i += 4) {
        min = Math.min(min, skin.points[i], skin.points[i + 1]);
        max = Math.max(max, skin.points[i], skin.points[i + 1]);
      }
      expect(Number.isFinite(min) && min > -260 && max < 1700, `${couple} ${who} ${outfit} ${name}: ${min}..${max}`).toBe(true);
    }
  };

  it("stays in one piece in every outfit", () => {
    for (const who of GIRLS) for (const outfit of Object.keys(data[who].bodies)) inOnePiece("kimishinu", who, outfit, outfit === "uniform" ? NAMES : movesOf(who, who));
  });
  it.each(DRAWN.slice(1))("stays in one piece whatever the girls of %s do", (couple) => {
    for (const who of GIRLS) inOnePiece(couple, who, "uniform", movesOf(girlOf(couple, who).art, who));
  });

  it("stays in one piece when she was taken apart into layers", () => inOnePiece("mahoro2d", "mimi", "uniform", movesOf("mahoro2d", "mimi")));

  it("keeps the feet on the ground while she stands, and lifts them when she jumps", () => {
    const { skin } = dress("kimishinu", "mimi", "uniform");
    const actor = new Actor("mimi");
    run(actor, skin, 1);
    expect(Math.abs(soles(skin) - GROUND)).toBeLessThan(26);
    actor.play("hop");
    let highest = Infinity;
    run(actor, skin, 0.7, () => (highest = Math.min(highest, soles(skin))));
    expect(highest).toBeLessThan(GROUND - 80);
  });

  it("never snaps from one movement into another", () => {
    const { skin } = dress("kimishinu", "sheena", "uniform");
    const actor = new Actor("sheena");
    run(actor, skin, 1);
    const hand = () => ({ ...skin.spots.L });
    for (const name of ["cheer", "sit", "wave", "lifted", "land", "stretch", "shy", "dance", "tuck", "wave", "eat", "pout", "yawn", "hop", "look", "stand"] as const) {
      let last = hand();
      let speed = 0;
      actor.play(name);
      run(actor, skin, 0.9, () => {
        const now = hand();
        const next = Math.hypot(now.x - last.x, now.y - last.y);
        // Quick is fine, but from one frame to the next a hand can only speed up so much.
        expect(Math.abs(next - speed), name).toBeLessThan(55);
        last = now;
        speed = next;
      });
    }
  });

  it("lets hair trail behind a walk and come to rest again", () => {
    const { skin } = dress("kimishinu", "mimi", "uniform");
    const actor = new Actor("mimi");
    run(actor, skin, 1);
    actor.walkTo(900, "skip");
    run(actor, skin, 1);
    expect(actor.physics.loose.hair[3]).toBeLessThan(-2);
    run(actor, skin, 6);
    expect(actor.x).toBe(900);
    expect(Math.abs(actor.physics.loose.hair[3])).toBeLessThan(6);
  });
});

it("goes back to what she was doing after a movement, and says so once", () => {
  const { skin } = dress("kimishinu", "sheena", "uniform");
  const actor = new Actor("sheena");
  actor.settle("read");
  expect(actor.name).toBe("read");
  let over = 0;
  actor.play("nod", () => over++);
  run(actor, skin, 3);
  expect([actor.name, over]).toEqual(["read", 1]);
  // Cut short: nobody is told.
  actor.play("nod", () => over++);
  actor.play("hum");
  run(actor, skin, 2);
  expect([actor.name, over]).toEqual(["hum", 1]);
  run(actor, skin, 8);
  expect(actor.name).toBe("read");
});

it("gets dizzy from a pointer that keeps circling, and from nothing else", () => {
  const { skin } = dress("mahoro2d", "mimi", "uniform");
  const lead = (turns: number, seconds: number, way = 1) => {
    const actor = new Actor("mimi", 0, "mahoro2d");
    let dizzy = 0;
    actor.onDizzy = () => dizzy++;
    let t = 0;
    run(actor, skin, seconds, () => {
      t += FRAME;
      const a = (t / seconds) * turns * Math.PI * 2 * (way || Math.sign(Math.sin(t * 6)));
      actor.look = { x: 0.8 * Math.cos(a), y: 0.8 * Math.sin(a) };
    });
    return dizzy;
  };
  expect(lead(4, 3)).toBeGreaterThan(0);
  expect(lead(-4, 3)).toBeGreaterThan(0);
  expect(lead(1, 3)).toBe(0);
  expect(lead(4, 30)).toBe(0);
});

it("draws curves through their points without shooting past them", () => {
  const points = [[0, 0], [1, 10], [2, 10], [3, -5]] as const;
  for (const [t, v] of points) expect(curve(t, points)).toBeCloseTo(v);
  for (let t = 0; t <= 3; t += 0.05) expect(curve(t, points)).toBeLessThanOrEqual(10.0001);
  expect([curve(-1, points), curve(9, points)]).toEqual([0, -5]);
});
