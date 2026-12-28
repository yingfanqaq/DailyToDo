import { expect, it } from "vitest";
import { EYES, eyelid, eyePlacement } from "./EyeRig";
import { COUPLES } from "./cast";
import { lookOn, partsOf } from "./features";
import { lookOf } from "./rig/rigs";
import { liveLook, LiveFace } from "./rig/live";
import { isTheatre } from "./rig/skin";

it("binds ten distinct faces and keeps the lid curves together at rest", () => {
  const art = ["sakura", "adashima", "watanare", "kitakawa", "kano"].flatMap((key) => Object.values(COUPLES[key].girls).map((g) => g.art));
  expect(new Set(art.map((a) => EYES[a].iris.join()))).toHaveLength(10);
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

it("places Airi and Hinako's vector features inside the blank area of their own portraits", () => {
  for (const who of ["sheena", "mimi"] as const) {
    const { art } = COUPLES.kitakawa.girls[who];
    const { head } = lookOf("kitakawa", who, "uniform");
    expect(partsOf(art)).toBeUndefined();
    const [eye, mouth] = EYES[art].anchors!;
    const [, , , , , top, , height] = head.live!.base;
    expect(eye - EYES[art].eye[2] / 2).toBeGreaterThan(top);
    expect(mouth).toBeGreaterThan(eye + EYES[art].eye[2] / 2);
    expect(mouth).toBeLessThan(top + height);
  }
});

it("changes the actual lid silhouette for Mai's surprise and Renako's pout", () => {
  for (const [art, mood] of [["mai", "surprise"], ["renako", "pout"]] as const) {
    const rise = EYES[art].eye[3];
    expect(eyelid(1, 0, rise, false, art, mood).white).not.toBe(eyelid(1, 0, rise, false, art, "smile").white);
    expect(eyelid(0, 1, rise, false, art, mood).white).toBe(eyelid(0, 1, rise, false, art, "smile").white);
  }
});

it("gives each partner her own expression and keeps the lashes attached through a blink", () => {
  const moods = ["smile", "shy", "surprise", "pout", "cry", "joy"] as const;
  const roles = ["mai", "renako", "airi", "hinako", "kano", "mahoro"];
  const faces = roles.map((art) => moods.map((mood) => lookOn(art, mood)));
  expect(new Set(faces.map((face) => JSON.stringify(face))).size).toBe(roles.length);
  for (const art of roles) for (const mood of moods) for (const open of [0, .3, .68, 1, 1.13]) {
    const { white, lash } = eyelid(open, Number(mood === "joy"), EYES[art].eye[3], false, art, mood);
    const corners = (d: string) => d.match(/-?[\d.]+/g)!.slice(0, 8);
    expect(corners(white)).toEqual(corners(lash));
    expect(white + lash).not.toMatch(/NaN|undefined|Infinity/);
  }
});

it("foreshortens the far eye on turns without changing the frontal spacing", () => {
  for (const art of ["mai", "renako"]) {
    const [x, w] = EYES[art].eye;
    expect(eyePlacement(x, -1, 0)).toEqual({ center: -x, scale: -1 });
    for (const t of [.35, .78, 1, 1.2]) {
      const near = eyePlacement(x, -1, t);
      const far = eyePlacement(x, 1, t);
      const mirrored = eyePlacement(x, -1, -t);
      expect(far.scale).toBeLessThan(Math.abs(near.scale));
      expect(far.center).toBeGreaterThan(far.scale * w / 2);
      expect(mirrored).toEqual({ center: -far.center, scale: -far.scale });
    }
  }
});

it("keeps the upper lash thick when a blink passes through a quarter-open eye", () => {
  for (const art of ["mai", "renako"]) {
    for (const open of [0, .08, .15, .21, .29, .4, .57, .7, .86, 1]) {
      const { lash } = eyelid(open, 0, EYES[art].eye[3], false, art, "smile");
      const [lid, rim] = [...lash.matchAll(/C([^a-z]+)/gi)].map(([, points]) => points.trim().split(/\s+/).map(Number));
      // The second cubic runs in the opposite direction along the top of the lash.
      expect(lid[1] - rim[3]).toBeGreaterThan(8);
      expect(lid[3] - rim[1]).toBeGreaterThan(8);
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
