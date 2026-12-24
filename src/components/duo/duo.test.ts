import { expect, it } from "vitest";
import core from "../../../src-tauri/core/src/domain/companion.rs?raw";
import type { CompanionState } from "../../types";
import { COUPLES, coupleName, coupleOf, matchingName, placed } from "./cast";
import { lookOn, partsOf } from "./features";
import type { Expression } from "./Face";
import { lineBook, type Moment, linesFor, parseRuby } from "./lines";
import { outfitFor } from "./outfits";
import { lookOf } from "./rig/rigs";

/** Two girls each, and drawn. */
const PAIRS = Object.keys(COUPLES).filter((key) => !COUPLES[key].solo);
const at = (over: Partial<Moment> = {}): Moment => ({ hour: 14, month: 10, day: 9, level: 1, ...over });
const many = (cue: Parameters<typeof linesFor>[0], who: "sheena" | "mimi", now: Moment) => Array.from({ length: 60 }, () => linesFor(cue, who, now));

it("says only what the bond has opened, and in the voice of the girl touched", () => {
  for (const couple of Object.keys(COUPLES)) {
    const levelOf = new Map(lineBook(couple).flatMap((b) => b.lines.map((l) => [l.ja, b.level] as const)));
    for (const level of [1, 4, 8]) {
      const said = many("pat", "sheena", at({ level, couple })).flat();
      expect(said.every((l) => l.who === placed(couple, "sheena")), couple).toBe(true);
      expect(Math.max(...said.map((l) => levelOf.get(l.ja) ?? 99)), couple).toBeLessThanOrEqual(level);
    }
  }
  expect(many("jealous", "mimi", at()).flat().every((l) => l.who === "mimi")).toBe(true);
});

it("keeps small talk to its hours and seasons, and leads with the holiday", () => {
  const talk = (now: Moment) => many("talk", "mimi", now).map((ls) => ls[0].zh);
  expect(talk(at({ hour: 14, month: 7, level: 9 })).join()).not.toMatch(/下雪|再睡五分钟|饭团……/);
  expect(linesFor("talk", "mimi", at({ month: 12, day: 25 }))[0].zh).toContain("圣诞快乐");
  expect(talk(at({ month: 12, day: 27 })).join()).not.toContain("圣诞快乐");
});

it("does not repeat a line right away", () => {
  const said = Array.from({ length: 12 }, () => linesFor("pat", "mimi", at({ level: 8 }))[0].ja);
  said.slice(1).forEach((line, i) => expect(line).not.toBe(said[i]));
});

it("has balanced readings in every line", () => {
  for (const { ja, zh } of Object.keys(COUPLES).flatMap((couple) => lineBook(couple).flatMap((b) => b.lines))) {
    const text = parseRuby(ja).map((p) => p.text).join("");
    expect(text).not.toMatch(/[{}|]/);
    // Kanji without a reading would leave a learner stuck.
    expect(parseRuby(ja).filter((p) => !p.reading).map((p) => p.text).join("")).not.toMatch(/[\u4e00-\u9fff]/);
    expect(zh).not.toBe("");
  }
});

it("dresses them for the day from what is owned", () => {
  const state = (wearing: string, ...owned: string[]) =>
    ({ wearing, outfits: ["uniform", "pajama", "winter", "fawn", "tea", "kimono"].map((key) => ({ key, owned: key === "uniform" || owned.includes(key) })) }) as unknown as CompanionState;
  const all = state("auto", "pajama", "winter", "fawn", "tea", "kimono");
  expect(outfitFor(null, at())).toBe("uniform");
  expect(outfitFor(state("tea", "tea"), at({ hour: 23 }))).toBe("tea");
  expect(outfitFor(all, at({ hour: 23 }))).toBe("pajama");
  expect(outfitFor(all, at({ hour: 10, month: 12, day: 24 }))).toBe("fawn");
  expect(outfitFor(all, at({ hour: 10, month: 1, day: 2 }))).toBe("kimono");
  expect(outfitFor(all, at({ hour: 10, month: 2 }))).toBe("winter");
  expect(outfitFor(all, at({ hour: 10 }))).toBe("uniform");
  expect(outfitFor(state("auto", "winter"), at({ hour: 10, month: 12, day: 24 }))).toBe("winter");
});

it("has a head and a uniform of her own for every girl, and lends out the other outfits", () => {
  const looks = PAIRS.flatMap((couple) => (["sheena", "mimi"] as const).map((who) => lookOf(couple, who, "uniform")));
  expect(new Set(looks.map((l) => l.headPicture)).size).toBe(looks.length);
  expect(new Set(looks.map((l) => l.bodyPicture)).size).toBe(looks.length);
  expect(lookOf("yagakimi", "mimi", "winter").bodyPicture).toBe(lookOf("kimishinu", "mimi", "winter").bodyPicture);
  expect(lookOf("yagakimi", "mimi", "winter").headPicture).toBe(lookOf("yagakimi", "mimi", "uniform").headPicture);
});

it("gives everyone but the first two a face of her own, with everything a mood needs", () => {
  const girls = PAIRS.filter((key) => key !== "kimishinu").flatMap((key) => Object.values(coupleOf(key).girls));
  const moods: Expression[] = ["smile", "beam", "joy", "calm", "soft", "worried", "ponder", "asleep", "shy", "pout", "sing", "surprise"];
  for (const { art } of girls) {
    const parts = partsOf(art);
    expect(parts?.picture, art).toBeTruthy();
    for (const lid of ["open", "half", "arc", "nap", "iris"] as const) expect(parts?.pieces, art).toHaveProperty(lid);
    for (const mood of moods) expect(parts?.pieces, `${art} ${mood}`).toHaveProperty(lookOn(art, mood).mouth);
  }
  const faces = girls.map(({ art }) => JSON.stringify(moods.map((mood) => lookOn(art, mood))));
  expect(new Set(faces).size).toBe(girls.length);
});

it("knows the same couples under the same names as the core", () => {
  const known = [...core.matchAll(/Couple \{ key: "(\w+)".*?calm: \("(.*?)".*?lively: (?:Some\(\("(.*?)"|None)/g)].map(([, key, calm, lively]) => [key, lively ? `${calm}和${lively}` : calm]);
  expect(known).toEqual(Object.keys(COUPLES).map((key) => [key, coupleName(key)]));
});

it("renames the assistant with the couple, but never over a name of the user's own", () => {
  expect(matchingName("席那和美美", "roommates", "citrus")).toBe("芽衣和柚子");
  expect(matchingName("芽衣和柚子", "mochi", "citrus")).toBe("团子");
  expect(matchingName("小助手", "roommates", "citrus")).toBe("小助手");
});
