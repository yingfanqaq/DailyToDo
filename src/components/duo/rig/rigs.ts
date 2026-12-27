import data from "../../../assets/duo/rig/rig.json";
import adachi from "../../../assets/duo/rig/adachi-theatre.svg";
import shimamura from "../../../assets/duo/rig/shimamura-theatre.svg";
import { girlOf } from "../cast";
import type { Who } from "../lines";
import type { Prop } from "./motions";
import { type BodyRig, type HeadRig, type PropPiece, Skin } from "./skin";
import mahoro from "../../../assets/duo/rig/mahoro-ribbons.svg";
import kano from "../../../assets/duo/rig/kano-scarf.svg";
import singerDress from "../../../assets/duo/rig/kano-stage.svg";
import mahoroDress from "../../../assets/duo/rig/mahoro-stage.svg";
import renako from "../../../assets/duo/rig/renako-bob.svg";
import mai from "../../../assets/duo/rig/mai-gold.svg";
import uniforms from "../../../assets/duo/rig/watanare-uniforms.svg";

const FILES = import.meta.glob("../../../assets/duo/rig/*.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const { props, ...RIGS } = data as unknown as Record<string, { head: HeadRig; bodies: Record<string, BodyRig> }> & { props?: Record<Prop, PropPiece> };

const picture = (name: string) => FILES[`../../../assets/duo/rig/${name}.webp`];
// Each half is 640 by 800, centred on the neck. Leave the transparent
// margins outside the mesh so turns and hair swings use the painted area.
const THEATRE_HEAD: HeadRig = {
  front: [0.015625, 0.08, 0.484375, 0.95, 212, 64, 600, 696],
  back: [0.5375, 0.15, 0.9625, 0.96, 240, 120, 544, 648]
};
const BOB: HeadRig = {
  front: [0, 0.05, 0.5, 0.88, 192, 40, 640, 664],
  back: [0.5, 0.09, 1, 0.81, 192, 72, 640, 576]
};
const LONG: HeadRig = {
  front: [0, 36 / 1180, .5, 812 / 1180, 152, 36, 720, 776],
  back: [.5, 100 / 1180, 1, 1110 / 1180, 152, 100, 720, 1010]
};
const portraits: Record<string, [HeadRig, string]> = {
  adachi: [THEATRE_HEAD, adachi], shimamura: [THEATRE_HEAD, shimamura],
  kano: [BOB, kano], mahoro: [BOB, mahoro], mai: [LONG, mai], renako: [BOB, renako]
};
// The two stage outfits share a 1280 × 720 layout. The four limb
// columns start 70 units above the hip and shoulder pivots.
const stage: BodyRig = {
  torso: [0, 0, .5, 1, 192, 530, 640, 720],
  legL: [660 / 1280, 0, 780 / 1280, 554 / 720, -60, -70, 120, 554],
  legR: [820 / 1280, 0, 940 / 1280, 554 / 720, -60, -70, 120, 554],
  armL: [.75, 0, .875, 25 / 36, -80, -70, 160, 500],
  armR: [.875, 0, 1, 25 / 36, -80, -70, 160, 500],
  shoulder: [107, 666], waist: 830, hem: 1150, hip: [48, 998],
  elbow: 159, wrist: 318, ankle: 416, swing: 1
};
const costumes: Record<string, [BodyRig, string]> = {
  kano: [stage, singerDress],
  mahoro: [{ ...stage, shoulder: [109, 664], hem: 1170 }, mahoroDress]
};
const school: Record<string, BodyRig> = {
  mai: { ...RIGS.mai.bodies.uniform, torso: [0, 0, .5, 1, 192, 530, 640, 720], hem: 1160 },
  renako: { ...RIGS.renako.bodies.uniform, torso: [.5, 0, 1, 1, 192, 530, 640, 720], hem: 1117 }
};
export const PROPS_PICTURE = picture("props");
export const PROPS = (props ?? {}) as Partial<Record<Prop, PropPiece>>;

/** Shape and pictures of a girl in an outfit. */
export interface Look {
  head: HeadRig;
  body: BodyRig;
  headPicture: string;
  bodyPicture: string;
  torsoPicture?: string;
}

/** Everyone has a head and a uniform of her own; the other outfits fit whoever stands in that place. */
export function lookOf(couple: string | undefined, who: Who, outfit: string): Look {
  const { art } = girlOf(couple, who);
  const [owner, worn] = outfit !== "uniform" && RIGS[who].bodies[outfit] ? [who, outfit] : [art, "uniform"];
  const portrait = portraits[art];
  const costume = costumes[owner];
  return {
    head: portrait?.[0] ?? RIGS[art].head,
    body: school[owner] ?? costume?.[0] ?? RIGS[owner].bodies[worn],
    torsoPicture: school[owner] ? uniforms : undefined,
    headPicture: portrait?.[1] ?? picture(`${art}-head`),
    bodyPicture: costume?.[1] ?? picture(`${owner}-${worn}`)
  };
}

export interface Wardrobe {
  skin: Skin;
  /** The pictures of head and body. */
  head: string;
  body: string;
  torso?: string;
}

/** A fresh mesh for a girl in an outfit. */
export function dress(couple: string | undefined, who: Who, outfit: string): Wardrobe {
  const look = lookOf(couple, who, outfit);
  return { skin: new Skin(who, look.head, look.body, girlOf(couple, who).art, outfit), head: look.headPicture, body: look.bodyPicture, torso: look.torsoPicture };
}
