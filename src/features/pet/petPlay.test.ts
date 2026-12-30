import { expect, it } from "vitest";
import { COUPLES, figureOf, girlOf, isModel, placesOf } from "../../components/duo/cast";
import { parseRuby } from "../../components/duo/lines";
import { MOVES, moveOf } from "../../components/duo/model/moves";
import { motionOf, type MotionName } from "../../components/duo/rig/motions";
import { activities, hands, holdPool, hoverPool, idlePool, outcome, pickFresh, styles } from "./petPlay";

it("scores all nine combinations from the pet's point of view", () => {
  expect(hands.map((you) => hands.map((pet) => outcome(you, pet)))).toEqual([
    ["draw", "lose", "win"], ["win", "draw", "lose"], ["lose", "win", "draw"]
  ]);
});

it("gives every role a distinct long press, with the same personality in both dimensions", () => {
  const lines = new Set<string>();
  for (const key of Object.keys(COUPLES)) {
    for (const who of placesOf(key)) {
      const drawn = styles[girlOf(figureOf(key, "2d"), who).art];
      const built = styles[girlOf(figureOf(key, "3d"), who).art];
      expect(drawn, key).toBeDefined();
      expect(built).toEqual(drawn);
      const holds = holdPool(drawn);
      expect(holds.length).toBeGreaterThanOrEqual(1);
      for (const [, ja, zh] of holds) {
        expect(parseRuby(ja).filter((p) => !p.reading).map((p) => p.text).join("")).not.toMatch(/[一-龥]/);
        expect(lines.has(zh)).toBe(false);
        lines.add(zh);
      }
      if (drawn.menuGroups) {
        expect(new Set(drawn.menu).size).toBe(drawn.menu.length);
        expect(drawn.menu.length).toBeGreaterThanOrEqual(5);
        expect(drawn.menuGroups.flatMap((g) => g.items)).toEqual(drawn.menu);
      } else {
        expect(new Set(drawn.menu).size).toBe(5);
      }
      for (const key of drawn.menu) expect(activities[key]).toBeDefined();
    }
  }
  expect(lines.size).toBeGreaterThanOrEqual(19);
});

it("rotates hover, idle, and hold pools without immediately repeating recent moves", () => {
  expect(styles.mahoro3d.menu).toHaveLength(15);
  expect(hoverPool(styles.mahoro3d).length).toBeGreaterThanOrEqual(4);
  expect(idlePool(styles.mahoro3d).length).toBeGreaterThanOrEqual(8);
  expect(holdPool(styles.mahoro3d).length).toBeGreaterThanOrEqual(5);
  const picked = pickFresh(["a", "b", "c", "d"], ["a", "b", "c"], (x) => x, () => 0);
  expect(picked).toBe("d");
});

it("all interaction moves finish and have a real animation for the selected figure", () => {
  for (const key of Object.keys(COUPLES)) {
    for (const dim of ["2d", "3d"] as const) {
      const couple = figureOf(key, dim);
      for (const who of placesOf(couple)) {
        const art = girlOf(couple, who).art;
        const style = styles[art];
        const actions: MotionName[] = [
          ...hoverPool(style),
          ...idlePool(style).flat(),
          ...holdPool(style).flatMap((r) => (r[3] ? [r[0], r[3]] : [r[0]])),
          ...style.menu,
          style.win[0],
          style.lose[0],
          "think",
          "nod"
        ];
        if (style.encore) {
          actions.push(style.encore[0]);
          if (style.encore[3]) actions.push(style.encore[3]);
        }
        if (placesOf(couple).length === 2) {
          const other = girlOf(couple, who === "sheena" ? "mimi" : "sheena");
          actions.push(...Object.values(styles[other.art].partner ?? {}));
        }
        if (actions.includes("highfive")) actions.push("slap");
        for (const name of actions) {
          const move = isModel(couple) ? moveOf(name, art) : motionOf(name);
          if (isModel(couple) && name !== "pose") expect(move, art + " " + name).not.toBe(MOVES.pose);
          expect(move.once || move.rounds, art + " " + name).toBeTruthy();
        }
      }
    }
  }
});

it("keeps characteristic gestures and props with their owners", () => {
  expect(styles.mahoro2d.menu).toContain("strawberry");
  expect(styles.mimi.menu).toContain("eat");
  expect(styles.mei.menu).not.toContain("paws");
  expect(styles.yuzu.menu).toContain("selfie");
  expect(styles.yuzu.partner?.selfie).toBe("collar");
  expect(styles.shimamura.hold[0]).toBe("doze");
  expect(styles.adachi.hold[0]).toBe("fidget");
  expect(styles.yori.menu).toContain("guitar");
  expect(styles.yori.partner?.guitar).toBe("dote");
  expect(styles.himari.menu).toContain("cupcake");
});
