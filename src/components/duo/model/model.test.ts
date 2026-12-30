import { describe, expect, it } from "vitest";
import { COUPLES } from "../cast";
import { MOTIONS, type MotionName } from "../rig/motions";
import { mannerOf, type Manner, selfOf } from "../rig/manners";
import type { Who } from "../lines";
import { Director } from "../rig/stage";
import { songTalks } from "../songs";
import { ModelActor } from "./actor";
import { Mimic, SHAPES } from "./faces";
import { PER_METRE, schoolSpacing } from "./hands";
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

it("uses separate lid curves for a blink and a laughing face", () => {
  const eye = new Mimic({}, () => 0.75, true);
  for (let n = 0; n < 158; n++) eye.step(0.01, "smile", { x: 0, y: 0 }, false);
  expect(eye.weights[SHAPES.indexOf("napL")]).toBeGreaterThan(0.97);
  expect(eye.weights[SHAPES.indexOf("shutL")]).toBe(0);
  eye.step(1, "joy", { x: 0, y: 0 }, false);
  expect(eye.weights[SHAPES.indexOf("napL")]).toBeLessThan(0.01);
  expect(eye.weights[SHAPES.indexOf("shutL")]).toBeGreaterThan(0.99);
});

it("places the pelvis high at both mid-stance points and swings the opposite hand forward", () => {
  for (const [art, who] of BUILT.filter(([name]) => waysOf(name).lap)) {
    const person = new ModelActor(who, facing(art, who), art);
    const walk = moveOf("walk", art);
    const frame = (phase: number) => poseOf(walk.draw(phase * walk.length, person.self));
    for (const support of [0.28, 0.78]) {
      expect(frame(support).hy).toBeGreaterThan(-0.002);
      expect(frame(support).hy - frame(support - 0.25).hy).toBeGreaterThan(0.03);
    }
    for (const phase of [0.09, 0.59]) {
      const p = frame(phase);
      expect((p.Lz - p.Rz) * (p.lz - p.rz), art).toBeLessThan(0);
    }
  }
});

it("preserves palm contact through all five claps after adding each actor's reactions", () => {
  for (const [art, who] of BUILT.filter(([name]) => waysOf(name).lap)) {
    const person = new ModelActor(who, facing(art, who), art);
    const tempo = person.manner.tempo ?? 1;
    for (let i = 0; i < 60; i++) person.step(1 / 30, "smile", false);
    person.play("clap");
    let elapsed = 0;
    for (let beat = 0; beat < 5; beat++) {
      const contact = 0.35 + ((1 + beat * 2) * Math.PI) / 21;
      while (elapsed < contact) {
        const step = Math.min(contact - elapsed, 1 / 60);
        person.step(step / tempo, "joy", false);
        elapsed += step;
      }
      const target = poseOf(moveOf("clap", art).draw(contact, person.self));
      expect(person.shown.Lx, art).toBeCloseTo(target.Lx, 3);
      expect(person.shown.Rx, art).toBeCloseTo(target.Rx, 3);
    }
  }
});

it("keeps the school pairs at the same resting distance across model views", () => {
  expect(schoolSpacing("sakura")).toBeCloseTo(0.378 * PER_METRE);
  expect(schoolSpacing("watanare")).toBeCloseTo(0.482 * PER_METRE);
  for (const key of ["sakura2d", "watanare2d", "adashima", undefined]) expect(schoolSpacing(key)).toBeUndefined();
});

it("keeps each hand on its fitted arc past the skirt when walking", () => {
  for (const [art, who] of BUILT.filter(([name]) => waysOf(name).lap)) {
    const person = new ModelActor(who, facing(art, who), art);
    const walk = moveOf("walk", art);
    person.walkTo(10000, "walk");
    for (let i = 0; i < 120; i++) {
      person.step(walk.length / 40, "smile", false);
      if (i < 80) continue;
      for (const side of ["L", "R"] as const) {
        const z = person.shown[`${side}z`];
        const radius = person.shown[`${side}x`] + 0.525 * z * z;
        expect(radius, art).toBeGreaterThan(art === "renako" ? 0.32 : 0.25);
        expect(radius, art).toBeLessThan(art === "renako" ? 0.33 : 0.28);
      }
    }
  }
});

it("lets Yu rest a hand on Haruka's sleeve only while they are together", () => {
  const sheena = new ModelActor("sheena", 1, "haruka");
  const mimi = new ModelActor("mimi", -1, "yu");
  const apart = schoolSpacing("sakura")!;
  const director = new Director({ cast: { sheena, mimi }, apart, close: apart });
  const settle = () => {
    for (let j = 0; j < 50; j++) mimi.step(0.025, "beam", false);
  };
  mimi.step(0, "beam", false);
  expect(mimi.shown.Ly).toBeCloseTo(1.268, 2);
  const close = mimi.shown.Lx;
  mimi.x = PER_METRE * 0.02;
  settle();
  expect(mimi.shown.Lx - close).toBeCloseTo(0.018, 3);
  mimi.x = PER_METRE * 0.25;
  mimi.step(0.01, "beam", false);
  expect(mimi.shown.Ly).toBeGreaterThan(1.25);
  settle();
  expect(mimi.shown.Ly).toBeLessThan(1.08);
  mimi.x = 0;
  settle();
  expect(mimi.shown.Ly).toBeCloseTo(1.268, 2);
  director.cue({ sheena: "wave" });
  settle();
  expect(mimi.shown.Ly).toBeLessThan(1.08);
  expect(new ModelActor("mimi", 0, "yu").shown.Ly).toBeLessThan(1.08);
});

it("keeps each greeting on the free side and aligns the gaze of the taller pair", () => {
  for (const [art, who] of BUILT.filter(([name]) => ["haruka", "yu", "mai", "renako"].includes(name))) {
    const actor = new ModelActor(who, facing(art, who), art);
    const pose = poseOf(moveOf("wave", art).draw(1.2, actor.self));
    const outer = who === "sheena" ? pose.Ly : pose.Ry;
    const inner = who === "sheena" ? pose.Ry : pose.Ly;
    expect(outer, art).toBeGreaterThan(inner);
    if (art === "mai") expect(actor.restingLook.y).toBeGreaterThan(0);
    if (art === "renako") expect(actor.restingLook.y).toBeLessThan(0);
  }
});

it("allows room for the skirts to spread when sitting together", () => {
  for (const [art, who] of BUILT.filter(([name]) => waysOf(name).lap)) {
    const to = facing(art, who);
    const girl = new ModelActor(who, to, art);
    const alone = new ModelActor(who, 0, art);
    for (const motion of ["sit", "read", "sleep"] as const) {
      const { draw } = moveOf(motion, art);
      expect(poseOf(draw(1, girl.self)).x * to).toBeLessThan(-0.06);
      expect(Math.abs(poseOf(draw(1, alone.self)).x)).toBe(0);
    }
  }
});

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

it("gives mahoro3d 10 smooth cute moves and fixes old wrist teleports", () => {
  const me = selfOf(mannerOf("mahoro3d", "mimi"), "mimi", 0, "mahoro3d");
  const kanoNew: MotionName[] = ["twintail", "blowkiss", "bigHeart", "cheekpoke", "tiptoe", "deerhop", "idolstep", "ribbonshow", "cheerup", "sitPlay"];
  const fixedOld: MotionName[] = ["pose", "tuck", "shy", "startle", "stretch", "curl", "fists"];
  for (const name of [...kanoNew, ...fixedOld]) {
    const move = moveOf(name, "mahoro3d");
    expect(move, name).not.toBe(MOVES.pose === move && name !== "pose" ? MOVES.pose : null);
    const dt = 1 / 60;
    let prev = poseOf(move.draw(0, me));
    let maxSpeed = 0;
    for (let t = dt; t <= move.length; t += dt) {
      const cur = poseOf(move.draw(t, me));
      for (const side of ["L", "R"] as const) {
        const dx = cur[`${side}x`] - prev[`${side}x`];
        const dy = cur[`${side}y`] - prev[`${side}y`];
        const dz = cur[`${side}z`] - prev[`${side}z`];
        const speed = Math.hypot(dx, dy, dz) / dt;
        if (speed > maxSpeed) maxSpeed = speed;
      }
      prev = cur;
    }
    expect(maxSpeed, `${name} max wrist target speed`).toBeLessThan(4.2);
  }
  // sitPlay should smoothly enter and exit seiza.
  const sitMid = poseOf(moveOf("sitPlay", "mahoro3d").draw(3, me));
  expect(sitMid.kneel).toBeGreaterThan(0.95);
  expect(sitMid.hy).toBeLessThan(-0.7);
});

it("routes front-to-back hand transitions around the body and guards solo pair gestures", () => {
  const renako = selfOf(mannerOf("renako", "mimi"), "mimi", -1, "renako");
  const front = poseOf(moveOf("stand", "renako").draw(0.5, renako));
  const peekMid = poseOf(moveOf("peek", "renako").draw(0.25, renako));
  // Midway between front-clasped hands and behind-back, hands arc outward rather than cutting through chest.
  expect(peekMid.Lx).toBeGreaterThan(front.Lx + 0.08);
  expect(peekMid.Rx).toBeGreaterThan(front.Rx + 0.08);

  // Solo mode (to === 0) keeps paired moves facing the user instead of stepping sideways into empty air.
  const maiSolo = selfOf(mannerOf("mai", "sheena"), "sheena", 0, "mai");
  for (const name of ["hug", "hold", "nestle", "stroke", "tug", "offer"] as const) {
    const p = poseOf(moveOf(name, "mai").draw(1.5, maiSolo));
    expect(Math.abs(p.x), name).toBeLessThan(0.01);
  }

  // Mai adapts her outer arm clearance when wearing wide sleeves (kimono / tea) and uses a gallant bow.
  const maiPair = selfOf(mannerOf("mai", "sheena"), "sheena", 1, "mai");
  maiPair.outfit = "uniform";
  const uniformPose = poseOf(moveOf("stand", "mai").draw(1, maiPair));
  maiPair.outfit = "kimono";
  const kimonoPose = poseOf(moveOf("stand", "mai").draw(1, maiPair));
  expect(kimonoPose.Lx).toBeGreaterThan(uniformPose.Lx + 0.03);
  expect(moveOf("curtsy", "mai")).toBe(moveOf("bow", "mai"));
});
