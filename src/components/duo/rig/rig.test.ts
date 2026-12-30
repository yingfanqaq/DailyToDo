import { describe, expect, it } from "vitest";
import glSource from "./gl.ts?raw";
import skinSource from "./skin.ts?raw";
import puppetSource from "./Puppet.tsx?raw";
import data from "../../../assets/duo/rig/rig.json";
import { mockClient } from "../../../api/mockTransport";
import { COUPLES, girlOf } from "../cast";
import { EYES } from "../EyeRig";
import type { Who } from "../lines";
import { Actor } from "./actor";
import { mannerOf, selfOf } from "./manners";
import { type Lips, LiveFace, liveLook } from "./live";
import { MOTIONS, type MotionName, motionOf } from "./motions";
import { curve, REST } from "./pose";
import { dress, lookOf, PROPS } from "./rigs";
import { OWN } from "./signature";
import { SINGER } from "./singer";
import { type Grid, GROUND, MIDDLE, NECK, type Piece, type Skin, STILL } from "./skin";
import { Director } from "./stage";
import { mouthAt } from "./puppetMotion.mjs";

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
  it.each(["read", "study"] as const)("keeps Koito's pupils on the page during %s, even with the pointer above her", (move) => {
    const actor = new Actor("sheena", 1, "koito");
    const { skin } = dress("yagakimi", "sheena", "uniform");
    const eye = new LiveFace(actor.art);
    skin.live = eye;
    actor.look = { x: 1, y: -1 };
    actor.settle(move);
    const trace: number[] = [];
    run(actor, skin, 12, () => {
      const [x, y] = actor.glance!;
      eye.step(FRAME, "calm", { x, y }, false, 0, 1, -1, true);
      expect(eye.lids.L).toBe("open");
      expect(eye.iris.y).toBeGreaterThan(.7);
      trace.push(eye.iris.x);
    });
    expect(Math.max(...trace) - Math.min(...trace)).toBeGreaterThan(.75);
    expect(skin.parts.lidL?.piece).toBe(skin.head.live!.openL);
    eye.step(FRAME, "calm", actor.look, false, 0, 0, -1, true);
    expect(eye.lids.L).toBe("nap");
    eye.step(.5, "smile", actor.look, false, 0, 1);
    expect(eye.reading).toBeLessThan(.01);
    expect(eye.iris.y).toBeLessThan(-.95);
  });

  it("matches the two elbow contours after projection, including a rotated or foreshortened arm", () => {
    for (const couple of ["yagakimi", "citrus", "sasakoi", "kano", "adashima", "watanare"]) {
      for (const who of GIRLS) {
        const { skin } = dress(couple, who, "uniform");
        const actor = new Actor(who, who === "sheena" ? 1 : -1, skin.art);
        let error = 0;
        for (const move of ["wave", "lamp", "read"] as const) {
          actor.play(move);
          run(actor, skin, 2.2, () => {
            for (const side of ["L", "R"] as const) {
              const [a, b, c, d, e, f] = skin.elbowFrame[side];
              const local = ([x, y]: number[]) => [a*x + c*y + e, b*x + d*y + f];
              const [[sx, sy], [ex, ey], [wx, wy]] = skin.pivots[side]!.map(local);
              const { high, low, flex } = skin.arms[side]!;
              const radius = skin.seam[1];
              error = Math.max(error, Math.abs(sx), Math.abs(sy + high / radius), Math.hypot(ex, ey),
                Math.abs(wx + Math.sin(flex) * low / radius), Math.abs(wy - Math.cos(flex) * low / radius));
            }
          }, 1 / 24);
        }
        expect(error, skin.art).toBeLessThan(.00001);
      }
    }
  });

  it.each(["eat", "cupcake", "doughnut", "matcha", "strawberry", "tamagoyaki", "sushi"] as const)("opens for both bites and chews after lowering %s", (move) => {
    const me = selfOf(mannerOf("himari", "mimi"), "mimi", -1, "himari");
    const jaw = (t: number) => mouthAt(move, t, "joy", t);
    const y = (t: number) => motionOf(move).held!(t, me)!.y;
    for (const start of [0, 1.9]) {
      expect(jaw(start + 0.89)).toBeGreaterThan(0.8);
      expect(jaw(start + 1.15)).toBeLessThan(0.1);
      expect(jaw(start + 1.37)).toBeGreaterThan(0.3);
      expect(y(start + 1.55) - y(start + 1)).toBeGreaterThan(110);
    }
  });

  it("keeps Adachi's hands below the face while her eyes follow the throw", () => {
    const { skin } = dress("adashima2d", "mimi", "uniform");
    const actor = new Actor("mimi", -1, "adachi");
    actor.play("look");
    let high = 0;
    run(actor, skin, 2.8, () => {
      high = Math.min(high, actor.glance?.[1] ?? 0);
      expect(Math.max(actor.arms.L, actor.arms.R)).toBeLessThan(0.5);
      expect(Math.min(skin.spots.L.y, skin.spots.R.y)).toBeGreaterThan(skin.spots.head.y + 250);
    });
    expect(high).toBeLessThan(-0.65);
  });

  it.each([["mahoro2d", "mahoro2d"], ["sasakoi", "himari"]])("keeps %s's raised palm outside her face", (couple, art) => {
    const actor = new Actor("mimi", -1, art);
    const { skin } = dress(couple, "mimi", "uniform");
    actor.play("highfive");
    run(actor, skin, 0.6);
    run(actor, skin, 2.7, () => {
      expect(skin.spots.R.x - skin.spots.head.x).toBeGreaterThan(255);
      expect(skin.pivots.R![1][1]).toBeGreaterThan(skin.spots.R.y + 80);
    });
  });

  it.each(["guitar", "phone"] as const)("puts each hand in its own contact area on the %s", (move) => {
    const guitar = move === "guitar";
    const actor = new Actor("sheena", 1, guitar ? "yori" : "airi");
    const { skin } = dress(guitar ? "sasakoi" : "kitakawa", "sheena", "uniform");
    const { spots, points, parts } = skin;
    const i = 4 * parts.prop!.first;
    actor.play(move);
    run(actor, skin, 0.7);
    const changes: number[] = [];
    run(actor, skin, 1.79, () => {
      const cx = (points[i] + points[i + 12]) / 2, cy = (points[i + 1] + points[i + 13]) / 2;
      const r = Math.atan2(points[i + 5] - points[i + 1], points[i + 4] - points[i]);
      const local = ({ x, y }: typeof spots.L) => [(x - cx) * Math.cos(r) + (y - cy) * Math.sin(r), (y - cy) * Math.cos(r) - (x - cx) * Math.sin(r)];
      const [lx, ly] = local(spots.L), [rx, ry] = local(spots.R);
      expect(lx).toBeLessThan(guitar ? -85 : -35);
      expect(rx).toBeGreaterThan(guitar ? 85 : 18);
      expect(Math.abs(ly)).toBeLessThan(guitar ? 17 : 60);
      expect(Math.abs(ry)).toBeLessThan(55);
      expect(Math.min(skin.arms.L!.low, skin.arms.R!.low)).toBeGreaterThan(45);
      changes.push(ry);
    });
    expect(Math.max(...changes) - Math.min(...changes)).toBeGreaterThan(25);
  });

  it("damps the breath and both arms separately without feeding offsets into the next pose", () => {
    const actor = new Actor("mimi", -1, "mahoro2d");
    const { params, step } = actor.driver;
    expect(params.ParamHairL).toBe(actor.physics.loose.tails.L);
    expect(params.ParamHairR).toBe(actor.physics.loose.tails.R);
    const target = { ...REST, breath: 1, La: 18, Ra: 18 };
    step(target, FRAME, false);
    expect(params.ParamBreath).toBeGreaterThan(0);
    expect(params.ParamBreath).toBeLessThan(0.2);
    expect(params.ParamArmL).not.toEqual(params.ParamArmR);
    for (let i = 0; i < 90; i++) step(target, FRAME, false);
    expect(params.ParamBreath).toBeCloseTo(1, 3);
    expect(target.La).toBe(18);
    expect(step(target, FRAME, true).La).toBe(18);
    expect(step(target, FRAME, true).Ra).toBe(18);
  });

  it.each([
    ["mahoro2d", "tea"], ["sakura2d", "winter"], ["sasakoi", "uniform"], ["yagakimi", "kimono"]
  ])("keeps the wide cuffs and hair of %s facing forward in %s", (couple, outfit) => {
    const { skin } = dress(couple, "mimi", outfit);
    const { points: q, parts, indices } = skin;
    const actor = new Actor("mimi", -1, girlOf(couple, "mimi").art);
    let minArea = Infinity;
    const check = () => {
      for (const g of [parts.armL, parts.armR, parts.tailL, parts.tailR]) {
        if (!g) continue;
        for (let i = g.firstIndex; i < g.firstIndex + g.indices; i += 3) {
          const a = indices[i] * 4, b = indices[i + 1] * 4, c = indices[i + 2] * 4;
          minArea = Math.min(minArea, (q[b] - q[a]) * (q[c + 1] - q[a + 1]) - (q[b + 1] - q[a + 1]) * (q[c] - q[a]));
        }
      }
    };
    for (const move of ["stand", "wave", "read", "sit", "sleep", "study"] as const) {
      actor.play(move);
      run(actor, skin, 0.75, check);
      actor.nudge(-240, 39);
      run(actor, skin, 1.25, check);
    }
    expect(minArea).toBeGreaterThan(0);
  });

  it("has separate upper-arm, forearm and hand meshes with no triangles bridging the joints", () => {
    const { skin } = dress("yagakimi", "sheena", "uniform");
    for (const g of [skin.parts.armL!, skin.parts.armR!]) {
      const cross = new Set<number>();
      const row = (index: number) => Math.floor((skin.indices[index] - g.first) / (g.cols + 1));
      for (let i = g.firstIndex; i < g.firstIndex + g.indices; i += 3) {
        const first = Math.min(row(i), row(i + 1), row(i + 2));
        const last = Math.max(row(i), row(i + 1), row(i + 2));
        for (let r = first; r < last; r++) cross.add(r);
      }
      expect(g.rows - cross.size).toBe(2);
    }
  });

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

  it("can lower either raised hand straight into a book without folding the sleeve inside out", () => {
    for (const couple of [...DRAWN, "mahoro2d"]) for (const who of GIRLS) {
      if (couple === "mahoro2d" && who === "sheena") continue;
      const art = girlOf(couple, who).art;
      const actor = new Actor(who, who === "sheena" ? 1 : -1, art);
      const { skin } = dress(couple, who, "uniform");
      const { points: q, parts, indices } = skin;
      run(actor, skin, 1, undefined, 1 / 12);
      actor.play("wave");
      run(actor, skin, 1.2, undefined, 1 / 24);
      let minArea = Infinity;
      actor.play("read");
      run(actor, skin, 1, () => {
        for (const arm of [parts.armL!, parts.armR!]) {
          for (let i = arm.firstIndex; i < arm.firstIndex + arm.indices; i += 3) {
            const a = indices[i] * 4, b = indices[i + 1] * 4, c = indices[i + 2] * 4;
            minArea = Math.min(minArea, (q[b] - q[a]) * (q[c + 1] - q[a + 1]) - (q[b + 1] - q[a + 1]) * (q[c] - q[a]));
          }
        }
      }, 1 / 24);
      expect(minArea, art).toBeGreaterThan(0);
    }
  });

  it("keeps palms on opposite covers and elbows close to the body through the reading loop", () => {
    for (const who of GIRLS) {
      const art = girlOf("adashima", who).art;
      const actor = new Actor(who, who === "sheena" ? 1 : -1, art);
      const { skin } = dress("adashima", who, "uniform");
      const { parts, points: q, spots } = skin;
      const p = parts.prop!.first * 4;
      actor.play("read");
      run(actor, skin, 1, undefined, 1 / 12);
      let maxReach = 0, maxSlip = 0, minGrip = Infinity;
      run(actor, skin, 12 / (actor.manner.tempo ?? 1), () => {
        const cx = (q[p] + q[p + 12]) / 2, cy = (q[p + 1] + q[p + 13]) / 2;
        const dx = q[p + 4] - q[p], dy = q[p + 5] - q[p + 1], size = dx * dx + dy * dy;
        for (const side of ["L", "R"] as const) {
          const { x, y } = spots[side];
          const u = ((x - cx) * dx + (y - cy) * dy) / size;
          const v = ((y - cy) * dx - (x - cx) * dy) / size;
          minGrip = Math.min(minGrip, side === "L" ? -u : u);
          maxSlip = Math.max(maxSlip, Math.abs(u), Math.abs(v));
          const arm = parts[`arm${side}`]!;
          for (let i = arm.first; i < arm.first + arm.count; i++) maxReach = Math.max(maxReach, Math.abs(q[i * 4] - cx) / Math.sqrt(size));
        }
      }, 1 / 12);
      expect(minGrip, art).toBeGreaterThan(0.15);
      expect(maxSlip, art).toBeLessThan(0.32);
      expect(maxReach, art).toBeLessThan(1.07);
    }
  });

  it("keeps both palms on the rigid base even with a shorter or bouncing body", () => {
    for (const couple of ["adashima2d", "watanare2d", "mahoro2d"]) for (const who of GIRLS) {
      if (couple === "mahoro2d" && who === "sheena") continue;
      const { skin } = dress(couple, who, "uniform");
      const actor = new Actor(who, who === "sheena" ? 1 : -1, girlOf(couple, who).art);
      actor.play("lamp");
      const { points: q, parts, spots } = skin;
      const p = 4 * parts.prop!.first;
      let error = 0;
      run(actor, skin, 3, () => {
        if (actor.held?.what !== "lamp" || actor.propOpacity < 0.99) return;
        const x = (q[p] + q[p + 12]) / 2, y = (q[p + 1] + q[p + 13]) / 2;
        error = Math.max(error, Math.hypot(spots.L.x - x + 53, spots.L.y - y - 84),
          Math.hypot(spots.R.x - x - 53, spots.R.y - y - 84));
      }, 1 / 30);
      expect(actor.held?.what).toBe("lamp");
      expect(error, actor.art).toBeLessThan(0.1);
    }
  });

  it.each(["stand", "sit", "read", "sleep", "study"] as const)("keeps the cuffs and palms on the lamp from %s and back", (base) => {
    for (const outfit of base === "stand" ? Object.keys(data.sheena.bodies) : ["uniform"]) {
      const { skin } = dress("yagakimi", "sheena", outfit);
      const { parts, points, indices, spots } = skin;
      const actor = new Actor("sheena", 1, "koito");
      actor.settle(base);
      run(actor, skin, 1);
      actor.play("lamp");
      let minArea = Infinity;
      let contact = 0;
      let drift = 0;
      let coversHands = false;
      run(actor, skin, 6.5, () => {
        for (const g of [parts.armL!, parts.armR!]) {
          for (let i = g.firstIndex; i < g.firstIndex + g.indices; i += 3) {
            const a = 4 * indices[i], b = 4 * indices[i + 1], c = 4 * indices[i + 2];
            const cross = (points[b] - points[a]) * (points[c + 1] - points[a + 1])
              - (points[c] - points[a]) * (points[b + 1] - points[a + 1]);
            minArea = Math.min(minArea, cross);
          }
        }
        if (actor.held?.what !== "lamp" || actor.propOpacity < 0.99) return;
        if (skin.body.cape && Math.min(actor.arms.L, actor.arms.R) < 0.5) coversHands = true;
        const a = 4 * parts.prop!.first;
        const x = (points[a] + points[a + 12]) / 2, y = (points[a + 1] + points[a + 13]) / 2;
        // Both palms support the lower edge. Leave the button between them uncovered.
        drift = Math.max(drift, Math.hypot(spots.L.x - x + 53, spots.L.y - y - 84),
          Math.hypot(spots.R.x - x - 53, spots.R.y - y - 84));
        for (let i = 0; i < 3; i++) {
          const [lx, ly] = skin.pivots.L![i], [rx, ry] = skin.pivots.R![i];
          expect(Math.abs(ly - ry), "height of paired joints").toBeLessThan(0.1);
          expect(Math.abs((lx + rx) / 2 - x), "grip axis").toBeLessThan(0.1);
        }
        contact++;
      });
      expect(minArea, outfit).toBeGreaterThan(0);
      expect(coversHands, outfit).toBe(false);
      expect(contact).toBeGreaterThan(230);
      expect(drift, outfit).toBeLessThan(0.1);
      expect(actor.name).toBe(base);
    }
  });

  it.each([1, -1] as const)("keeps the boomerang on stage all the way back to the palm (side %i)", (to) => {
    const { skin } = dress("adashima", "sheena", "uniform");
    const actor = new Actor("sheena", to, "shimamura");
    run(actor, skin, 1);
    actor.play("boomerang");
    const offset = skin.parts.prop!.first * 4;
    const p = skin.points;
    let previous: [number, number] | undefined;
    let largestStep = 0, margin = Infinity, farthest = 0;
    let caught = false;
    run(actor, skin, 6.5, () => {
      if (!actor.held) return;
      for (let i = offset; i < offset + 16; i += 4) {
        margin = Math.min(margin, p[i] + 120, 1144 - p[i], p[i + 1] + 190, 1560 - p[i + 1]);
      }
      const x = (p[offset] + p[offset + 12]) / 2, y = (p[offset + 1] + p[offset + 13]) / 2;
      const palm = skin.spots[to > 0 ? "L" : "R"];
      const distance = Math.hypot(x - palm.x, y - palm.y);
      farthest = Math.max(farthest, distance);
      if (farthest > 400 && distance < 5) caught = true;
      if (previous) largestStep = Math.max(largestStep, Math.hypot(x - previous[0], y - previous[1]));
      previous = [x, y];
    });
    expect(margin).toBeGreaterThan(0);
    expect(caught).toBe(true);
    expect(largestStep).toBeLessThan(32);
  });

  it.each([710, 820, 859])("keeps old hand-holding cues from stretching the theatre cast at %i", (apart) => {
    const sheena = new Actor("sheena", 1, "shimamura"), mimi = new Actor("mimi", -1, "adachi");
    const left = dress("adashima", "sheena", "uniform").skin;
    const right = dress("adashima", "mimi", "uniform").skin;
    const director = new Director({ cast: { sheena, mimi }, apart, close: apart });
    director.cue({ sheena: "hold", mimi: "hold" });
    let gap = Infinity;
    for (let i = 0; i < 210; i++) {
      sheena.step(FRAME, left, false);
      mimi.step(FRAME, right, false);
      if (i < 45) continue;
      const { R } = left.spots, { L } = right.spots;
      gap = Math.min(gap, Math.hypot(R.x - L.x - apart, R.y - L.y));
    }
    expect(gap).toBeGreaterThan(apart - 380);
  });

  it.each(["sit", "read", "sleep"] as const)("keeps folded legs on the floor during %s", (name) => {
    for (const couple of [...DRAWN, "mahoro2d"]) for (const who of GIRLS) {
      if (couple === "mahoro2d" && who === "sheena") continue;
      const { skin } = dress(couple, who, "uniform");
      const actor = new Actor(who, 0, girlOf(couple, who).art);
      actor.settle(name);
      run(actor, skin, 1.5, undefined, 1 / 20);
      const feet: number[] = [];
      run(actor, skin, 4, () => feet.push(soles(skin)), 1 / 20);
      expect(Math.max(...feet), actor.art).toBeLessThan(GROUND + 22);
      expect(Math.min(...feet), actor.art).toBeGreaterThan(GROUND - 16);
      expect(Math.max(...feet) - Math.min(...feet), actor.art).toBeLessThan(8);
    }
  });

  it.each(["sit", "read", "sleep"] as const)("gathers both kimono sleeves above the floor during %s", (name) => {
    for (const [couple, who] of [["yagakimi", "sheena"], ["adashima", "sheena"], ["adashima", "mimi"]] as const) {
      const { skin } = dress(couple, who, "kimono");
      const actor = new Actor(who, who === "sheena" ? 1 : -1, girlOf(couple, who).art);
      actor.settle(name);
      let bottom = 0;
      run(actor, skin, 9, () => {
        for (const g of [skin.parts.bagL!, skin.parts.bagR!]) {
          for (let i = g.first; i < g.first + g.count; i++) bottom = Math.max(bottom, skin.points[4 * i + 1]);
        }
      }, 1 / 15);
      expect(bottom, actor.art).toBeLessThanOrEqual(GROUND);
    }
  });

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

describe("Section 5.2 regression gates", () => {
  const ALL_ROLES: Array<[string, Who]> = [
    ["mahoro2d", "mimi"],
    ...DRAWN.flatMap((couple) => GIRLS.map((who) => [couple, who] as [string, Who]))
  ];
  const mouths: Lips[] = ["smile", "beam", "chirp", "laugh", "roar", "tiny", "flat", "oh", "dot", "pout", "wavy", "timid", "la", "ah"];
  const cx = (p: Piece) => p[4] + p[6] / 2;
  const cy = (p: Piece) => p[5] + p[7] / 2;

  // Normalised coordinates within each base crop, measured from the nose ink
  // and the bottom of the jaw. Some crops also contain a neck or loose hair.
  const landmarks: Record<string, [noseU: number, noseV: number, chinU: number, chinV: number]> = {
    sheena:   [.51149, .75594, .51533, .97913],
    mimi:     [.50539, .82721, .50633, .99632],
    mei:      [.50943, .79932, .51224, .99401],
    yuzu:     [.45910, .73208, .45483, .94795],
    haruka:   [.51977, .77119, .52320, .99529],
    yu:       [.50169, .68541, .50611, .99544],
    koito:    [.50791, .79019, .50676, .99577],
    touko:    [.50570, .75790, .50730, .96256],
    mai:      [.50000, .63462, .50303, .99260],
    renako:   [.49836, .66138, .49993, .99568],
    yori:     [.50629, .78055, .50324, .99570],
    himari:   [.51166, .77652, .50947, .97141],
    airi:     [.49871, .77767, .49951, .99531],
    hinako:   [.49741, .76471, .50000, .99706],
    kano:     [.49819, .62704, .50163, .99147],
    mahoro:   [.49819, .62704, .50086, .99147],
    mahoro2d: [.50664, .81821, .50629, .99595]
  };
  // Interpolate on the same two triangles as the renderer, including odd-sized grids.
  const meshX = (skin: Skin, g: Grid, u = .5, v = .5, roll = 0) => {
    const x = u * g.cols, y = v * g.rows;
    const i = Math.min(Math.floor(x), g.cols - 1), j = Math.min(Math.floor(y), g.rows - 1);
    const a = x - i, b = y - j;
    const at = (col: number, row: number) => {
      const k = 4 * (g.first + (j + row) * (g.cols + 1) + i + col);
      return skin.points[k] * Math.cos(roll) + skin.points[k + 1] * Math.sin(roll);
    };
    return a + b <= 1
      ? (1 - a - b) * at(0, 0) + a * at(1, 0) + b * at(0, 1)
      : (a + b - 1) * at(1, 1) + (1 - a) * at(0, 1) + (1 - b) * at(1, 0);
  };

  it("keeps both eyes and all 14 mouths registered to each of the 17 painted faces", () => {
    const checked = new Set<string>();
    for (const [couple, who] of ALL_ROLES) {
      const { skin } = dress(couple, who, "uniform");
      const { live } = skin.head;
      if (!live) continue;
      const { art } = skin;
      checked.add(art);
      expect(Math.abs(live.irisL[5] - live.irisR[5]), art).toBeLessThanOrEqual(3);
      expect(Math.abs(live.irisL[6] - live.irisR[6]), art).toBeLessThanOrEqual(4);
      const centers = mouths.map((name) => cx(live[name]));
      expect(Math.max(...centers) - Math.min(...centers), art).toBeLessThanOrEqual(5);
      for (const side of ["L", "R"] as const) {
        const shift = cy(live[`wow${side}`]) - cy(live[`ball${side}`]);
        expect(Math.abs(shift), `${art} wow${side}`).toBeLessThanOrEqual(9);
      }
    }
    expect(checked.size).toBe(17);
  });

  it.each([-1, 1] as const)("keeps each painted face aligned at full turn and resting partner gaze %i", (to) => {
    const pose = { ...REST, headTurn: .56 * to };
    for (const [couple, who] of ALL_ROLES) {
      const { skin } = dress(couple, who, "uniform");
      if (!skin.head.live) continue;
      const { art, parts } = skin;
      const [nu, nv, cu, cv] = landmarks[art];
      const face = new LiveFace(art);
      face.step(0, "smile", { x: to, y: .06 }, false, 0, 1);
      skin.live = face;
      skin.solve(pose, STILL);
      const [, , , , x, y, w, h] = skin.body.torso;
      const check = (roll: number) => {
        // Measure the chin in stage space. Undo head tilt for the nose-to-mouth axis.
        const neck = meshX(skin, parts.torso!, (MIDDLE - x) / w, (NECK - y) / h);
        const chin = meshX(skin, parts.base!, cu, cv);
        const nose = meshX(skin, parts.base!, nu, nv, roll);
        const center = (g: Grid) => meshX(skin, g, .5, .5, roll);
        const eyes = (center(parts.ballL!) + center(parts.ballR!)) / 2;
        expect(Math.abs(chin - neck), `${art} chin`).toBeLessThanOrEqual(2.5);
        expect(Math.abs(eyes - nose), `${art} eyes`).toBeLessThanOrEqual(4.5);
        expect(Math.abs(center(parts.mouth!) - nose), `${art} ${face.lips}`).toBeLessThanOrEqual(3);
      };
      for (const name of mouths) {
        face.lips = name;
        skin.solve(pose, STILL);
        check(0);
      }
      const actor = new Actor(who, to, art);
      actor.look = { x: .85 * to, y: .06 };
      face.step(0, "smile", actor.look, false, 0, 1);
      run(actor, skin, 1, undefined, 1 / 20);
      check(Math.atan2(-skin.face[2], skin.face[3]));
    }
  });

  it.each([-1, 1] as const)("tracks the theatre face from brows to lips at partner gaze %i", (to) => {
    for (const who of GIRLS) {
      const { skin } = dress("adashima", who, "uniform");
      const front = skin.parts.front!;
      const [, , , , x, y, w, h] = front.piece;
      const check = () => {
        const [a, , c, , tx] = skin.face;
        for (const at of [366, 440, 450, 535, 552]) {
          const svg = a * MIDDLE + c * at + tx;
          const mesh = meshX(skin, front, (MIDDLE - x) / w, (at - y) / h);
          expect(Math.abs(svg - mesh), `${skin.art} y=${at}`).toBeLessThanOrEqual(at === 440 || at === 535 ? 2.5 : 4.5);
        }
      };
      skin.solve({ ...REST, headTurn: .56 * to }, STILL);
      check();
      const actor = new Actor(who, to, skin.art);
      actor.look = { x: .42 * to, y: .06 };
      run(actor, skin, 1, check, 1 / 20);
    }
  });

  it("keeps the character's surprise mouth when the jaw track opens", () => {
    for (const art of Object.keys(landmarks)) {
      const face = new LiveFace(art);
      face.step(0, "surprise", { x: 0, y: 0 }, false, 0, 1, mouthAt("stand", 1, "surprise", 1));
      expect(face.lips, art).toBe(liveLook(art, "surprise").lips);
    }
    expect(liveLook("touko", "surprise").lips).toBe("ah");
  });

  const GATE_MOTIONS: MotionName[] = [
    "stand", "walk", "skip", "sit", "sleep", "read", "hug", "cheer", "curious", "wave",
    "shy", "hide", "fold", "cocoa", "tease", "act", "blossom", "antlers", "guitar", "reach", "matcha"
  ];

  it("keeps leg, front-hair, and arm meshes fold-free (minArea > 0) and joints within bounds across all 19 roles", () => {
    expect(ALL_ROLES).toHaveLength(19);
    const RAD = Math.PI / 180;
    for (const [couple, who] of ALL_ROLES) {
      const art = girlOf(couple, who).art;
      const { skin } = dress(couple, who, "uniform");
      const { points: q, parts, indices, body } = skin;
      const foreRest = body.wrist - body.elbow;
      let minArea = Infinity;
      let worstArea = "";
      let maxFlexDeg = 0;
      let worstFlex = "";
      let minSegRatio = Infinity;
      let worstSeg = "";

      for (const move of GATE_MOTIONS) {
        const actor = new Actor(who, couple === "mahoro2d" ? 0 : who === "sheena" ? 1 : -1, art);
        if (move === "walk" || move === "skip") actor.walkTo(2000, move);
        else if (move === "sit" || move === "sleep" || move === "read") actor.settle(move);
        else actor.play(move);
        const span = Math.min(2.8, motionOf(move).length);
        run(actor, skin, span, () => {
          for (const partName of ["legL", "legR", "front", "armL", "armR"] as const) {
            const g = parts[partName];
            if (!g) continue;
            for (let i = g.firstIndex; i < g.firstIndex + g.indices; i += 3) {
              const a = indices[i] * 4, b = indices[i + 1] * 4, c = indices[i + 2] * 4;
              const area = (q[b] - q[a]) * (q[c + 1] - q[a + 1]) - (q[b + 1] - q[a + 1]) * (q[c] - q[a]);
              if (area < minArea) { minArea = area; worstArea = `${art}:${move}:${partName}`; }
            }
          }
          for (const side of ["L", "R"] as const) {
            const [[sx, sy], [ex, ey], [wx, wy]] = skin.pivots[side]!;
            const ux = ex - sx, uy = ey - sy;
            const vx = wx - ex, vy = wy - ey;
            const uLen = Math.hypot(ux, uy), vLen = Math.hypot(vx, vy);
            const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / Math.max(1e-6, uLen * vLen)));
            const flexDeg = Math.acos(cos) / RAD;
            if (flexDeg > maxFlexDeg) { maxFlexDeg = flexDeg; worstFlex = `${art}:${move}:${side}`; }
            const segRatio = Math.min(uLen / body.elbow, vLen / foreRest);
            if (segRatio < minSegRatio) { minSegRatio = segRatio; worstSeg = `${art}:${move}:${side}`; }
          }
        }, 1 / 12);
      }
      expect(minArea, worstArea).toBeGreaterThan(0);
      expect(maxFlexDeg, worstFlex).toBeLessThanOrEqual(150.01);
      expect(minSegRatio, worstSeg).toBeGreaterThanOrEqual(0.42);
    }
  });

  it("caps wrist and head single-frame velocity below 55 px/frame at 60fps across explosive motions", () => {
    const CHECK_MOVES: MotionName[] = ["reach", "slap", "startle", "panic", "cheer", "land", "groove", "look"];
    for (const [couple, who] of ALL_ROLES) {
      const art = girlOf(couple, who).art;
      const { skin } = dress(couple, who, "uniform");
      const actor = new Actor(who, couple === "mahoro2d" ? 0 : who === "sheena" ? 1 : -1, art);
      run(actor, skin, 0.5);
      for (const move of CHECK_MOVES) {
        actor.play(move);
        let prev = [skin.pivots.L![2], skin.pivots.R![2], [skin.spots.head.x, skin.spots.head.y]] as const;
        let maxVel = 0;
        const duration = Math.min(4.8, motionOf(move).length + 0.45);
        run(actor, skin, duration, () => {
          const curr = [skin.pivots.L![2], skin.pivots.R![2], [skin.spots.head.x, skin.spots.head.y]] as const;
          for (let i = 0; i < 3; i++) {
            maxVel = Math.max(maxVel, Math.hypot(curr[i][0] - prev[i][0], curr[i][1] - prev[i][1]));
          }
          prev = curr;
        }, FRAME);
        expect(maxVel, `${art}:${move}`).toBeLessThan(55);
      }
    }
  });

  it("keeps THEATRE and Watanare hands out of eye rectangles during hide", () => {
    for (const [couple, who] of [["adashima", "sheena"], ["adashima", "mimi"], ["watanare", "sheena"], ["watanare", "mimi"]] as const) {
      const art = girlOf(couple, who).art;
      const { skin } = dress(couple, who, "uniform");
      const actor = new Actor(who, who === "sheena" ? 1 : -1, art);
      const study = EYES[art];
      const balls = skin.head.live ? [skin.head.live.ballL, skin.head.live.ballR] : null;
      actor.play("hide");
      run(actor, skin, motionOf("hide").length, () => {
        const [a, b, c, d, tx, ty] = skin.face;
        const map = (x: number, y: number): [number, number] => [a * x + c * y + tx, b * x + d * y + ty];
        for (const side of ["L", "R"] as const) {
          const palm = skin.spots[side];
          const boxes = study
            ? [-1, 1].map((s) => {
                const [ex, ew, eh, , dy] = study.eye;
                const [cx, cy] = map(MIDDLE + s * ex, 440 + dy);
                return [cx, cy, Math.hypot(a, b) * ew * 0.35, Math.hypot(c, d) * eh * 0.35] as const;
              })
            : balls!.map(([, , , , bx, by, bw, bh]) => {
                const [cx, cy] = map(bx + bw / 2, by + bh / 2);
                return [cx, cy, Math.hypot(a, b) * bw * 0.35, Math.hypot(c, d) * bh * 0.35] as const;
              });
          for (const [cx, cy, rx, ry] of boxes) {
            const inside = Math.abs(palm.x - cx) < rx && Math.abs(palm.y - cy) < ry;
            expect(inside, `${art} hide ${side} palm (${palm.x.toFixed(1)},${palm.y.toFixed(1)}) inside eye (${cx.toFixed(1)},${cy.toFixed(1)})`).toBe(false);
          }
        }
      }, 1 / 20);
    }
  });

  it("seats mai and renako chins snugly over the neck across uniform and all shared outfits with fold-free back hair", () => {
    const outfits = ["uniform", "fawn", "tea", "pajama", "kimono", "winter"] as const;
    for (const who of GIRLS) {
      const art = girlOf("watanare", who).art;
      for (const outfit of outfits) {
        const { skin } = dress("watanare", who, outfit);
        skin.solve(REST, { hair: [0, 0, 0, 0], hairFlare: 0, skirt: 0, skirtFlare: 0, ahoge: 0, legs: 0, tails: { L: [0, 0, 0, 0, 0, 0], R: [0, 0, 0, 0, 0, 0] } });
        const base = skin.parts.base!;
        const torso = skin.parts.torso!;
        let chinY = -Infinity;
        for (let i = base.first; i < base.first + base.count; i++) chinY = Math.max(chinY, skin.points[i * 4 + 1]);
        let centerNeckTop = Infinity;
        for (let i = torso.first; i < torso.first + torso.count; i++) {
          if (Math.abs(skin.points[i * 4] - MIDDLE) < 40) centerNeckTop = Math.min(centerNeckTop, skin.points[i * 4 + 1]);
        }
        // Chin must overlap the top of the neck tube with zero gap and stay within natural neck bounds.
        expect(chinY - centerNeckTop, `${art} ${outfit} overlap`).toBeGreaterThan(20);
        expect(chinY, `${art} ${outfit} chinY`).toBeGreaterThan(590);
        expect(chinY, `${art} ${outfit} chinY`).toBeLessThan(630);
      }
      const { skin } = dress("watanare", who, "uniform");
      const { points: q, parts, indices } = skin;
      let minBackArea = Infinity;
      for (const move of ["stand", "walk", "skip", "sit", "sleep", "read", "wave", "hop", "shy", "hide"] as const) {
        const actor = new Actor(who, who === "sheena" ? 1 : -1, art);
        if (move === "walk" || move === "skip") actor.walkTo(2000, move);
        else if (move === "sit" || move === "sleep" || move === "read") actor.settle(move);
        else actor.play(move);
        run(actor, skin, Math.min(2.8, motionOf(move).length), () => {
          const g = parts.back!;
          for (let i = g.firstIndex; i < g.firstIndex + g.indices; i += 3) {
            const a = indices[i] * 4, b = indices[i + 1] * 4, c = indices[i + 2] * 4;
            minBackArea = Math.min(minBackArea, (q[b] - q[a]) * (q[c + 1] - q[a + 1]) - (q[b + 1] - q[a + 1]) * (q[c] - q[a]));
          }
        }, 1 / 12);
      }
      expect(minBackArea, `${art} back minArea`).toBeGreaterThan(0);
    }
  });

  it("suppresses conflicting headwear on shared outfits for kano and mahoro", () => {
    expect(dress("kano", "sheena", "fawn").skin.parts.hat).toBeUndefined();
    expect(dress("kano", "mimi", "fawn").skin.parts.hat).toBeUndefined();
    expect(dress("kano", "mimi", "tea").skin.parts.hat).toBeUndefined();
    expect(dress("kano", "mimi", "kimono").skin.parts.hat).toBeUndefined();
  });

  it("guards partner cues safely in solo mode (to = 0) without air-hugging sideways", () => {
    const partnerCues = ["hug", "nestle", "stroke", "tug", "hold", "peek", "tease"] as const;
    const { skin } = dress("mahoro2d", "mimi", "uniform");
    for (const cue of partnerCues) {
      const actor = new Actor("mimi", 0, "mahoro2d");
      actor.play(cue);
      let maxDriftX = 0;
      run(actor, skin, motionOf(cue).length, () => {
        maxDriftX = Math.max(maxDriftX, Math.abs(skin.spots.head.x - MIDDLE));
      }, 1 / 15);
      expect(Number.isFinite(maxDriftX) && maxDriftX < 90, `solo ${cue} head drift ${maxDriftX}`).toBe(true);
    }
  });

  it("contains zero legacy shader/warp/Mei layering hacks in gl.ts, skin.ts, and Puppet.tsx", () => {
    expect(glSource).not.toMatch(/panel\s*==\s*(6|7|8|10|11)\b/);
    expect(glSource).not.toContain("hairPanels");
    expect(glSource).not.toContain("irisTone");
    expect(skinSource).not.toMatch(/this\.art\s*===\s*"(airi|hinako|mei)"/);
    expect(puppetSource).not.toMatch(/actor\.art\s*===\s*"mei"/);
  });
});
