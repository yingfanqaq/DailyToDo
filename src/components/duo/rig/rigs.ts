import data from "../../../assets/duo/rig/rig.json";
import adachi from "../../../assets/duo/rig/adachi-theatre.svg";
import shimamura from "../../../assets/duo/rig/shimamura-theatre.svg";
import { girlOf } from "../cast";
import type { Who } from "../lines";
import type { Prop } from "./motions";
import { type BodyRig, type HeadRig, type PropPiece, Skin } from "./skin";

const FILES = import.meta.glob("../../../assets/duo/rig/*.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const { props, ...RIGS } = data as unknown as Record<string, { head: HeadRig; bodies: Record<string, BodyRig> }> & { props?: Record<Prop, PropPiece> };

const picture = (name: string) => FILES[`../../../assets/duo/rig/${name}.webp`];
export const headMeta: Record<string, HeadRig["meta"]> = {
  airi: { chinSeat: 8 },
  hinako: { chinSeat: 8 },
  kano: { hasAntlers: true, hatOffsets: { tea: [0, 18, 0.65] }, chinSeat: 6 },
  mahoro: { hasAntlers: true, hasHat: true, chinSeat: 10 },
  haruka: { hatOffset: [-14, -8, .96], chinSeat: 10 },
  yu: { hatOffset: [0, -28, .84], chinSeat: 7 },
  mai: { chinSeat: 4 },
  renako: { chinSeat: 6 }
};

// Each half is 640 by 800, centred on the neck. Leave the transparent
// margins outside the mesh so turns and hair swings use the painted area.
const THEATRE_HEAD: HeadRig = {
  front: [0.015625, 0.08, 0.484375, 0.95, 212, 64, 600, 696],
  back: [0.5375, 0.15, 0.9625, 0.96, 240, 120, 544, 648]
};
const portraits: Record<string, [HeadRig, string]> = {
  adachi: [THEATRE_HEAD, adachi], shimamura: [THEATRE_HEAD, shimamura]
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
  return {
    head: { ...(portrait?.[0] ?? RIGS[art].head), meta: headMeta[art] },
    body: RIGS[owner].bodies[worn],
    headPicture: portrait?.[1] ?? picture(`${art}-head`),
    bodyPicture: picture(`${owner}-${worn}`)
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
