import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { type EyeDrive, EYES, eyelid, eyePlacement, EyeRig } from "./EyeRig";
import { COUPLES } from "./cast";
import { lookOn, partsOf } from "./features";
import { lookOf } from "./rig/rigs";
import { liveLook, LiveFace } from "./rig/live";
import { isTheatre } from "./rig/skin";

// Render the real SVG, then run its layout effect against the named nodes.
// Vitest runs in Node, so only the attributes used by the puppet clock are needed.
vi.mock("react", async (original) => {
  const react = await original<typeof React>();
  return { ...react, useRef: vi.fn(react.useRef), useLayoutEffect: vi.fn() };
});

function drivenEyes(art: string) {
  const girl = Object.values(COUPLES).flatMap(({ girls }) => Object.values(girls)).find((g) => g.art === art)!;
  const drive: EyeDrive = { current: null };
  const layout = vi.mocked(React.useLayoutEffect).mockClear();
  const refs = vi.mocked(React.useRef).mockClear();
  const rig = React.createElement(EyeRig, { girl, parts: partsOf(art), expression: "smile", talking: false, drive });
  const svg = renderToStaticMarkup(React.createElement("svg", null, rig));
  const nodes = [...svg.matchAll(/<[^>]*data-part="([^"]+)"[^>]*>/g)].map(([tag, name]) => ({
    tag, name, style: {}, dataset: {}, d: tag.match(/ d="([^"]+)"/)?.[1],
    setAttribute(key: string, value: string) { if (key === "d") this.d = value; }
  }));
  const parts = (name: string) => nodes.filter((n) => n.name === name);
  const group = refs.mock.results.find(({ value }) => value.current === null)!.value;
  group.current = {
    querySelectorAll: (selector: string) => selector === "[data-regular]"
      ? nodes.filter((n) => n.tag.includes("data-regular")) : parts(selector.split('"')[1])
  };
  layout.mock.calls[0][0]();
  return { svg, parts, step: drive.current! };
}

it("clips each iris with its own live white outline, even through a blink or wink", () => {
  for (const art of Object.keys(EYES)) {
    const { svg, parts, step } = drivenEyes(art);
    const masks = [...svg.matchAll(/<clipPath id="([^"]+)">([\s\S]*?)<\/clipPath>/g)];
    expect(masks).toHaveLength(2);
    for (const [, id, content] of masks) {
      expect(content).not.toContain("<use");
      expect(content).toContain('<path data-part="clip"');
      expect(svg).toContain(`clip-path="url(#${id})"`);
    }
    const whites = parts("white"), clips = parts("clip");
    expect(whites).toHaveLength(2);
    const check = () => whites.forEach(({ d, tag }, i) => {
      expect(tag).toMatch(/^<path .*fill=/);
      expect(d).toMatch(/^M.+Z$/);
      expect(clips[i].d).toBe(d);
    });
    check();
    for (const mood of ["surprise", "joy", "cry", "shy", "smile"] as const) {
      for (const open of [1, .5, 0, .25, 1]) {
        step(1 / 60, mood, 0, open);
        check();
      }
    }
    step(0, "smile", 1, 1);
    check();
    expect(whites[0].d).not.toBe(whites[1].d);
  }
});

it("draws a rounded O and a continuous downturned cry across the jaw range", () => {
  for (const art of Object.keys(EYES)) {
    const { parts, step } = drivenEyes(art);
    for (const gap of [0, .06, .25, .7, 1]) {
      for (const mood of ["surprise", "cry"] as const) {
        step(0, mood, 0, 1, gap);
        const d = parts("mouth")[0].d!;
        const xy = d.match(/-?[\d.]+/g)!.map(Number);
        expect(d.replace(/[-\s\d.]/g, "")).toBe(mood === "cry" ? "MCCSZ" : "MCCZ");
        expect(xy).toHaveLength(mood === "cry" ? 18 : 14);
        expect(xy.every(Number.isFinite)).toBe(true);
        expect(xy.slice(-2)).toEqual(xy.slice(0, 2));
        expect(xy[3]).toBeLessThan(xy[1]);
        expect(xy[3]).toBe(xy[5]);
        if (mood === "surprise") expect(xy[9]).toBeGreaterThan(xy[6]);
        else expect(xy[13]).toBeLessThan(xy[1]);
      }
    }
  }
});

it("binds two distinct SVG-head faces and keeps the lid curves together at rest", () => {
  const art = Object.values(COUPLES.adashima.girls).map((g) => g.art);
  expect(Object.keys(EYES).sort()).toEqual([...art].sort());
  expect(new Set(art.map((a) => EYES[a].iris.join()))).toHaveLength(2);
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

it("uses native LiveFace for all 17 painterly roles with no vector anchor overrides", () => {
  const liveRoles: Array<[string, "sheena" | "mimi"]> = [
    ["mahoro2d", "mimi"],
    ...["kimishinu", "citrus", "sakura", "yagakimi", "sasakoi", "kitakawa", "kano", "watanare"].flatMap(
      (couple) => [["sheena", "mimi"].map((who) => [couple, who] as [string, "sheena" | "mimi"])].flat()
    )
  ];
  expect(liveRoles).toHaveLength(17);
  for (const [couple, who] of liveRoles) {
    const { art } = COUPLES[couple === "mahoro2d" ? "mahoro" : couple].girls[who];
    const { head } = lookOf(couple, who, "uniform");
    expect(head.live, art).toBeDefined();
    expect(EYES[art]?.anchors, art).toBeUndefined();
    expect(EYES[art], art).toBeUndefined();
  }
});

it("gives each SVG-head partner her own expression and keeps the lashes attached through a blink", () => {
  const moods = ["smile", "shy", "surprise", "pout", "cry", "joy"] as const;
  const roles = ["shimamura", "adachi"];
  const faces = roles.map((art) => moods.map((mood) => lookOn(art, mood)));
  expect(new Set(faces.map((face) => JSON.stringify(face))).size).toBe(roles.length);
  for (const art of roles) for (const mood of moods) for (const open of [0, .3, .68, 1, 1.13]) {
    const { white, lash } = eyelid(open, Number(mood === "joy"), EYES[art].eye[3], isTheatre(art), art, mood);
    const corners = (d: string) => d.match(/-?[\d.]+/g)!.slice(0, 8);
    expect(corners(white)).toEqual(corners(lash));
    expect(white + lash).not.toMatch(/NaN|undefined|Infinity/);
  }
});

it("foreshortens the far eye on turns without changing the frontal spacing", () => {
  for (const art of ["shimamura", "adachi"]) {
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
  for (const art of ["shimamura", "adachi"]) {
    for (const open of [0, .08, .15, .21, .29, .4, .57, .7, .86, 1]) {
      const { lash } = eyelid(open, 0, EYES[art].eye[3], isTheatre(art), art, "smile");
      const [lid, rim] = [...lash.matchAll(/C([^a-z]+)/gi)].map(([, points]) => points.trim().split(/\s+/).map(Number));
      // The second cubic runs in the opposite direction along the top of the lash.
      expect(lid[1] - rim[3]).toBeGreaterThan(8);
      expect(lid[3] - rim[1]).toBeGreaterThan(8);
    }
  }
});

it("keeps Mei's open, understated smile and her small speaking shapes", () => {
  expect(liveLook("mei", "joy")).toMatchObject({ lids: "open", lips: "smile" });
  const face = new LiveFace("mei", () => 0.62);
  for (let i = 0; i < 60; i++) {
    face.step(1 / 30, "smile", { x: 0, y: 0 }, true);
    expect(["roar", "laugh", "beam"]).not.toContain(face.lips);
  }
});
