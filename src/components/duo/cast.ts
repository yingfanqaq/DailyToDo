import type { Who } from "./lines";

export interface Girl {
  /** Name of her pictures: head and uniform. */
  art: string;
  name: string;
  /** The colour of her brows, where they are not part of her drawing. */
  brow: string;
}

/**
 * Two who belong together. Everything they do is written for two places: `sheena`, the calmer one
 * on the left, and `mimi`, the livelier one on the right, after the first couple.
 */
export interface Couple {
  /** Where they come from. */
  work: string;
  girls: Record<Who, Girl>;
  /** On her own: both places are hers, and she stands on the right one. */
  solo?: true;
  /** They were built instead of drawn, see `model/`. */
  model?: boolean;
  /** There from the start. */
  free?: true;
}

/** 鹿乃まほろ, the model in `assets/duo/mahoro`; those of the others are in `assets/duo/built`, under the names of their pictures. */
const MAHORO: Girl = { art: "mahoro3d", name: "鹿乃", brow: "#c97f78" };

export const DEFAULT_COUPLE = "mahoro";

/** Keys, names and what is free are also in `core/src/domain/companion.rs`. */
export const COUPLES: Record<string, Couple> = {
  mahoro: { work: "歌手・VTuber 鹿乃まほろ", girls: { sheena: MAHORO, mimi: MAHORO }, solo: true, free: true },
  kimishinu: {
    work: "きみが死ぬまで恋をしたい",
    free: true,
    girls: {
      sheena: { art: "sheena", name: "席那", brow: "#7b5b42" },
      mimi: { art: "mimi", name: "美美", brow: "#a4535f" }
    }
  },
  citrus: {
    work: "citrus",
    girls: {
      sheena: { art: "mei", name: "芽衣", brow: "#3c3245" },
      mimi: { art: "yuzu", name: "柚子", brow: "#a87a3f" }
    }
  },
  sakura: {
    work: "桜Trick",
    girls: {
      sheena: { art: "haruka", name: "春香", brow: "#7b4650" },
      mimi: { art: "yu", name: "优", brow: "#b98a25" }
    }
  },
  yagakimi: {
    work: "やがて君になる",
    girls: {
      sheena: { art: "koito", name: "侑", brow: "#b06b43" },
      mimi: { art: "touko", name: "灯子", brow: "#2c3145" }
    }
  },
  adashima: {
    work: "安達としまむら",
    girls: {
      sheena: { art: "shimamura", name: "岛村", brow: "#8a6a55" },
      mimi: { art: "adachi", name: "安达", brow: "#2b2c40" }
    }
  },
  watanare: {
    work: "わたしが恋人になれるわけないじゃん、ムリムリ!",
    girls: {
      sheena: { art: "mai", name: "真唯", brow: "#846252" },
      mimi: { art: "renako", name: "玲奈子", brow: "#b4526f" }
    }
  },
  sasakoi: {
    work: "ささやくように恋を唄う",
    girls: {
      sheena: { art: "yori", name: "依", brow: "#3c383d" },
      mimi: { art: "himari", name: "阳鞠", brow: "#b0603f" }
    }
  },
  kitakawa: {
    work: "きたない君がいちばんかわいい",
    girls: {
      sheena: { art: "airi", name: "爱吏", brow: "#33262a" },
      mimi: { art: "hinako", name: "日奈子", brow: "#a5958f" }
    }
  },
  // Two looks of the same singer, side by side.
  kano: {
    work: "歌手・VTuber 鹿乃",
    girls: {
      sheena: { art: "kano", name: "鹿乃", brow: "#7d543c" },
      mimi: { art: "mahoro", name: "まほろ", brow: "#936466" }
    }
  }
};

/** Some can be built (3D) as well as drawn (2D); which it is, is a setting of its own for each window. */
export type Figure = "3d" | "2d";
/** Models may not be passed on, so a copy of the code from elsewhere comes without them. */
const BUILT = Object.keys(import.meta.glob(["../../assets/duo/mahoro/mahoro.glb", "../../assets/duo/built/*.glb"], { query: "?url" }));
const hasModel = ({ girls }: Couple) => Object.values(girls).every(({ art }) => BUILT.some((file) => file.endsWith(art === MAHORO.art ? "/mahoro.glb" : `/${art}.glb`)));
const drawnKey = (couple: string) => `${couple}2d`;
/** 鹿乃 was drawn after her model, and has pictures under another name; the others were drawn first. */
const drawn = (couple: Couple): Couple => (couple.solo ? { ...couple, girls: { sheena: { ...MAHORO, art: "mahoro2d" }, mimi: { ...MAHORO, art: "mahoro2d" } } } : couple);
/** Everyone as they can be on stage: under their own key as built as possible, and drawn beside that. */
const EVERYONE: Record<string, Couple> = Object.fromEntries(
  Object.entries(COUPLES).flatMap(([key, couple]) => (hasModel(couple) ? [[key, { ...couple, model: true }], [drawnKey(key), drawn(couple)]] : [[key, drawn(couple)]]))
);

/** Whether there is a choice, and who stands there after it has been made. */
export const hasTwin = (couple: string | undefined) => drawnKey(baseOf(couple)) in EVERYONE;
export const figureOf = (couple: string, figure: Figure) => (figure === "2d" && hasTwin(couple) ? drawnKey(baseOf(couple)) : baseOf(couple));
/** The key the core and the scripts know someone by. */
export const baseOf = (couple: string | undefined) => (couple === undefined ? DEFAULT_COUPLE : couple.replace(/2d$/, ""));

const MOCHI_NAME = "团子";

/** The assistant's default name goes with whoever is on screen; a name of the user's own stays. */
export function matchingName(name: string, style: "roommates" | "mochi", couple: string | undefined): string {
  if (name !== MOCHI_NAME && !Object.keys(COUPLES).some((key) => coupleName(key) === name)) return name;
  return style === "mochi" ? MOCHI_NAME : coupleName(couple);
}

/** What they are called together. */
export const coupleName = (key: string | undefined) => {
  const { girls, solo } = coupleOf(key);
  return solo ? girls.mimi.name : `${girls.sheena.name}和${girls.mimi.name}`;
};
export const coupleOf = (key: string | undefined): Couple => EVERYONE[key ?? DEFAULT_COUPLE] ?? EVERYONE[baseOf(key)] ?? EVERYONE[DEFAULT_COUPLE];
export const girlOf = (couple: string | undefined, who: Who): Girl => coupleOf(couple).girls[who];
/** The places that are taken, from left to right. */
export const placesOf = (couple: string | undefined): Who[] => (coupleOf(couple).solo ? ["mimi"] : ["sheena", "mimi"]);
/** Whoever does it when something is meant for this place. */
export const placed = (couple: string | undefined, who: Who): Who => (coupleOf(couple).solo ? "mimi" : who);
/** Someone on her own, who stands in the middle and only has the clothes she came in. */
export const isSolo = (couple: string | undefined) => Boolean(coupleOf(couple).solo);
export const isModel = (couple: string | undefined) => Boolean(coupleOf(couple).model);
export const isTheatrePair = (couple: string | undefined) => baseOf(couple) === "adashima" && !isModel(couple);
/** 她 or 她们. */
export const themOf = (couple: string | undefined) => (coupleOf(couple).solo ? "她" : "她们");
