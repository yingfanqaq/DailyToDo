import { describe, expect, it } from "vitest";
import { COUPLES } from "../cast";
import { MOTIONS, type MotionName } from "../rig/motions";
import { mannerOf, type Manner, selfOf } from "../rig/manners";
import type { Who } from "../lines";
import { songTalks } from "../songs";
import { SHAPES } from "./faces";
import { MOVES, moveOf } from "./moves";
import { poseOf } from "./pose";
import { TOGETHER } from "./together";
import { waysOf } from "./ways";

/** Everyone there is a model of; the files themselves are not part of the code. */
const BUILT: [art: string, who: Who][] = [
  ["mahoro3d", "mimi"],
  ...["adashima", "sakura", "watanare"].flatMap((key) => (["sheena", "mimi"] as const).map((who): [string, Who] => [COUPLES[key].girls[who].art, who]))
];
const facing = (art: string, who: Who) => (art === "mahoro3d" ? 0 : who === "sheena" ? 1 : -1);

it("retargets distinct wrist paths to the models without relying on playback speed", () => {
  for (const name of ["wave", "sit", "sleep", "read", "study", "cocoa", "collar"] as const) {
    const paths = BUILT.map(([art, who]) => {
      const me = selfOf(mannerOf(art, who), who, facing(art, who), art);
      const action = moveOf(name, art);
      return [0.2, 0.47, 0.8].flatMap((phase) => {
        const p = poseOf(action.draw(action.length * phase, me));
        if (name === "read" || name === "study") expect(p.kneel, art).toBe(name === "read" ? 1 : 0);
        return [p.Lx, p.Ly, p.Rx, p.Ry].map((x) => Math.round(x * 1000));
      }).join();
    });
    expect(new Set(paths).size, name).toBe(BUILT.length);
  }
});
const askedOf = ({ habits, seasons = [], focus, sleepy, arrive, cues = {} }: Manner) => [...[...habits, ...seasons.flatMap((s) => s.habits), ...focus, ...sleepy, ...Object.values(cues)].flat(), ...arrive];

describe.each(BUILT)("%s", (art, who) => {
  const manner = mannerOf(art, who);
  const me = selfOf(manner, who, facing(art, who), art);

  it("can do everything she is asked to", () => {
    const own = waysOf(art).moves ?? {};
    for (const name of new Set(askedOf(manner))) expect({ ...MOVES, ...TOGETHER, ...own }, name).toHaveProperty(name);
  });

  it("moves without ever losing a joint", () => {
    for (const name of new Set([...Object.keys(MOVES), ...Object.keys(TOGETHER), ...askedOf(manner)]) as Set<MotionName>) {
      const move = moveOf(name, art);
      for (let t = 0; t <= move.length; t += move.length / 40) {
        const bad = Object.entries(poseOf(move.draw(t, me))).filter(([, v]) => !Number.isFinite(v));
        expect(bad, `${name} at ${t.toFixed(2)}`).toEqual([]);
      }
    }
  });

  it("smiles with a face the model has", () => {
    for (const look of Object.values(waysOf(art).looks ?? {})) for (const shape of Object.keys(look?.shape ?? {})) expect(SHAPES).toContain(shape);
  });

  it("rests on folded legs when seated, never during a normal step", () => {
    for (const name of ["sit", "sleep"] as const) {
      const pose = poseOf(moveOf(name, art).draw(1, me));
      expect(pose.kneel).toBe(1);
      expect(pose.hy).toBeGreaterThan(-0.8);
      expect(pose.lp).toBeGreaterThan(140);
      expect(pose.rp).toBe(pose.lp);
    }
    expect(poseOf(moveOf("walk", art).draw(0.2, me)).kneel).toBe(0);
  });
});

it("has built whatever is common to all, and what the songs tell of", () => {
  const told = songTalks.flatMap((t) => t.lines.map((l) => l.move ?? "stand"));
  for (const name of new Set([...Object.keys(MOTIONS), ...told])) expect(MOVES, name).toHaveProperty(name);
  // The rest is for those who were drawn; she poses instead of standing there like a doll.
  expect(moveOf("fold")).toBe(MOVES.pose);
});

it("stands and smiles like herself", () => {
  const girls = BUILT.map(([art, who]) => ({ me: selfOf(mannerOf(art, who), who, facing(art, who), art), ways: waysOf(art) }));
  expect(new Set(girls.map(({ me, ways }) => JSON.stringify(poseOf(ways.stance(1.3, me))))).size).toBe(girls.length);
  expect(new Set(girls.map(({ ways }) => JSON.stringify(ways.looks))).size).toBe(girls.length);
});
