import { expect, it } from "vitest";
import { EYES, eyelid } from "./EyeRig";
import { COUPLES } from "./cast";
import { liveLook, LiveFace } from "./rig/live";
import { isTheatre } from "./rig/skin";

it("binds eight distinct faces and keeps the lid curves together at rest", () => {
  const art = ["sakura", "adashima", "watanare", "kano"].flatMap((key) => Object.values(COUPLES[key].girls).map((g) => g.art));
  expect(new Set(art.map((a) => EYES[a].iris.join()))).toHaveLength(8);
  for (const key of art) {
    const rise = EYES[key].eye[3];
    for (const arc of [0, 0.5, 1]) {
      const { white } = eyelid(0, arc, rise, isTheatre(key), key);
      const coords = white.match(/-?[\d.]+/g)!.map(Number);
      expect(coords.slice(8)).toEqual([...coords.slice(4, 6), ...coords.slice(2, 4), ...coords.slice(0, 2)]);
      expect(eyelid(1, arc, rise, isTheatre(key), key).white).not.toBe(white);
    }
  }
});

it("keeps Mei's open, understated smile and her small speaking shapes", () => {
  expect(liveLook("mei", "joy")).toMatchObject({ lids: "open", lips: "chirp" });
  const face = new LiveFace("mei", () => 0.62);
  for (let i = 0; i < 60; i++) {
    face.step(1 / 30, "smile", { x: 0, y: 0 }, true);
    expect(["roar", "laugh", "beam"]).not.toContain(face.lips);
  }
});
