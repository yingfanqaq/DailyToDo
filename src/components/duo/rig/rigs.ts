import data from "../../../assets/duo/rig/rig.json";
import { girlOf } from "../cast";
import type { Who } from "../lines";
import type { Prop } from "./motions";
import { type BodyRig, type HeadRig, type PropPiece, Skin } from "./skin";

const FILES = import.meta.glob("../../../assets/duo/rig/*.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const { props, ...RIGS } = data as unknown as Record<string, { head: HeadRig; bodies: Record<string, BodyRig> }> & { props?: Record<Prop, PropPiece> };

const picture = (name: string) => FILES[`../../../assets/duo/rig/${name}.webp`];
export const PROPS_PICTURE = picture("props");
export const PROPS = (props ?? {}) as Partial<Record<Prop, PropPiece>>;

/** Shape and pictures of a girl in an outfit. */
export interface Look {
  head: HeadRig;
  body: BodyRig;
  headPicture: string;
  bodyPicture: string;
}

/** Everyone has a head and a uniform of her own; the other outfits fit whoever stands in that place. */
export function lookOf(couple: string | undefined, who: Who, outfit: string): Look {
  const { art } = girlOf(couple, who);
  const [owner, worn] = outfit !== "uniform" && RIGS[who].bodies[outfit] ? [who, outfit] : [art, "uniform"];
  return { head: RIGS[art].head, body: RIGS[owner].bodies[worn], headPicture: picture(`${art}-head`), bodyPicture: picture(`${owner}-${worn}`) };
}

export interface Wardrobe {
  skin: Skin;
  /** The pictures of head and body. */
  head: string;
  body: string;
}

/** A fresh mesh for a girl in an outfit. */
export function dress(couple: string | undefined, who: Who, outfit: string): Wardrobe {
  const look = lookOf(couple, who, outfit);
  return { skin: new Skin(who, look.head, look.body), head: look.headPicture, body: look.bodyPicture };
}
