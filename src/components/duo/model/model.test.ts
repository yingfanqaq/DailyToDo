import { expect, it } from "vitest";
import { MOTIONS, type MotionName } from "../rig/motions";
import { mannerOf, selfOf } from "../rig/manners";
import { MOVES, moveOf } from "./moves";
import { poseOf } from "./pose";

const manner = mannerOf("mahoro3d", "mimi");
const me = selfOf(manner, "mimi", 0);

it("has built everything she is asked to do", () => {
  const asked = [...Object.keys(MOTIONS), ...[...manner.habits, ...manner.focus, ...manner.sleepy].flat(), ...manner.arrive, ...Object.values(manner.cues ?? {})];
  for (const name of new Set(asked)) expect(MOVES, name).toHaveProperty(name);
  // The rest is for those who were drawn; she poses instead of standing there like a doll.
  expect(moveOf("guitar")).toBe(MOVES.pose);
});

it("moves without ever losing a joint", () => {
  for (const name of Object.keys(MOVES) as MotionName[]) {
    const move = moveOf(name);
    for (let t = 0; t <= move.length; t += move.length / 40) {
      const bad = Object.entries(poseOf(move.draw(t, me))).filter(([, v]) => !Number.isFinite(v));
      expect(bad, `${name} at ${t.toFixed(2)}`).toEqual([]);
    }
  }
});
