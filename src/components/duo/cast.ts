import type { Who } from "./lines";

/** How a girl's eyes are coloured, from the upper lid down, and the light at the bottom. */
export interface EyeColors {
  iris: readonly [string, string, string, string];
  glow: string;
  brow: string;
  /** How far they are open when at ease, 1 = wide; cooler girls look out from under their lids. */
  open?: number;
}

export interface Girl {
  /** Name of her pictures: head and uniform. */
  art: string;
  name: string;
  eyes: EyeColors;
  /** A little fang shows when she laughs. */
  fang?: boolean;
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
  /** She was built instead of drawn, see `model/`. */
  model?: true;
  /** There from the start. */
  free?: true;
}

/** 鹿乃まほろ, the model in `assets/duo/mahoro`. */
const MAHORO: Girl = { art: "mahoro3d", name: "鹿乃", eyes: { iris: ["#3d1424", "#8d2c38", "#d0643f", "#f4ad6b"], glow: "#fdeebd", brow: "#c97f78" } };

export const DEFAULT_COUPLE = "mahoro";

/** Keys, names and what is free are also in `core/src/domain/companion.rs`. */
export const COUPLES: Record<string, Couple> = {
  mahoro: { work: "歌手・VTuber 鹿乃まほろ", girls: { sheena: MAHORO, mimi: MAHORO }, solo: true, model: true, free: true },
  kimishinu: {
    work: "きみが死ぬまで恋をしたい",
    free: true,
    girls: {
      sheena: { art: "sheena", name: "席那", eyes: { iris: ["#231c48", "#123b52", "#1f7466", "#4db187"], glow: "#dcf0ad", brow: "#7b5b42" } },
      mimi: { art: "mimi", name: "美美", eyes: { iris: ["#2a174f", "#532069", "#93388f", "#cb63b4"], glow: "#fcdfc6", brow: "#a4535f" }, fang: true }
    }
  },
  citrus: {
    work: "citrus",
    girls: {
      sheena: { art: "mei", name: "芽衣", eyes: { iris: ["#1b1433", "#382364", "#6446a0", "#9b7dd4"], glow: "#e4d8fb", brow: "#3c3245", open: 0.9 } },
      mimi: { art: "yuzu", name: "柚子", eyes: { iris: ["#17352a", "#22603c", "#4b9b4d", "#9acb62"], glow: "#eef5b4", brow: "#a87a3f" } }
    }
  },
  sakura: {
    work: "桜Trick",
    girls: {
      sheena: { art: "haruka", name: "春香", eyes: { iris: ["#32172e", "#6a2c4c", "#a04e6b", "#d18793"], glow: "#fbdcd6", brow: "#7b4650" } },
      mimi: { art: "yu", name: "优", eyes: { iris: ["#12302c", "#1b5d51", "#3a9a76", "#86cf9b"], glow: "#e8f8c6", brow: "#b98a25" } }
    }
  },
  yagakimi: {
    work: "やがて君になる",
    girls: {
      sheena: { art: "koito", name: "侑", eyes: { iris: ["#3a1a17", "#7d3a22", "#c26f2f", "#eeb056"], glow: "#fdeeb4", brow: "#b06b43" } },
      mimi: { art: "touko", name: "灯子", eyes: { iris: ["#151b36", "#293d68", "#5072a2", "#93b3d3"], glow: "#dfedf7", brow: "#2c3145", open: 0.95 } }
    }
  },
  adashima: {
    work: "安達としまむら",
    girls: {
      sheena: { art: "shimamura", name: "岛村", eyes: { iris: ["#2f1c1a", "#5c382c", "#96694a", "#cfa474"], glow: "#f6e3bf", brow: "#8a6a55", open: 0.95 } },
      mimi: { art: "adachi", name: "安达", eyes: { iris: ["#141a3c", "#213c78", "#3f6bb3", "#86b0e0"], glow: "#dcebfb", brow: "#2b2c40" } }
    }
  },
  watanare: {
    work: "わたしが恋人になれるわけないじゃん、ムリムリ!",
    girls: {
      sheena: { art: "mai", name: "真唯", eyes: { iris: ["#15264d", "#1f4f8f", "#3f8ccb", "#8fcdf0"], glow: "#e2f6fd", brow: "#b58f50", open: 0.95 } },
      mimi: { art: "renako", name: "玲奈子", eyes: { iris: ["#2e1547", "#5e2a7d", "#9a4fae", "#d48fd6"], glow: "#fbdff3", brow: "#b4526f" } }
    }
  },
  sasakoi: {
    work: "ささやくように恋を唄う",
    girls: {
      sheena: { art: "yori", name: "依", eyes: { iris: ["#121f3a", "#1d4673", "#3a79ae", "#7cb9dc"], glow: "#dcf2fb", brow: "#3c383d", open: 0.92 } },
      mimi: { art: "himari", name: "阳鞠", eyes: { iris: ["#3c1418", "#8a2f2a", "#cf5f42", "#f2a071"], glow: "#fde3c0", brow: "#b0603f" } }
    }
  },
  kitakawa: {
    work: "きたない君がいちばんかわいい",
    girls: {
      sheena: { art: "airi", name: "爱吏", eyes: { iris: ["#22100f", "#4a1f21", "#7c3937", "#b66d5b"], glow: "#f5d2bd", brow: "#33262a", open: 0.92 } },
      mimi: { art: "hinako", name: "日奈子", eyes: { iris: ["#1c2340", "#3a4a78", "#6f80b1", "#abb9dd"], glow: "#e9eefb", brow: "#a5958f" } }
    }
  },
  // Two looks of the same singer, side by side.
  kano: {
    work: "歌手・VTuber 鹿乃",
    girls: {
      sheena: { art: "kano", name: "鹿乃", eyes: { iris: ["#20245a", "#3c4a9c", "#6b83d2", "#a6c0f2"], glow: "#e6effd", brow: "#7d543c" } },
      mimi: { art: "mahoro", name: "まほろ", eyes: { iris: ["#3d1424", "#8d2c38", "#d0643f", "#f4ad6b"], glow: "#fdeebd", brow: "#c97f78" } }
    }
  }
};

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
export const coupleOf = (key: string | undefined): Couple => COUPLES[key ?? DEFAULT_COUPLE] ?? COUPLES[DEFAULT_COUPLE];
export const girlOf = (couple: string | undefined, who: Who): Girl => coupleOf(couple).girls[who];
/** The places that are taken, from left to right. */
export const placesOf = (couple: string | undefined): Who[] => (coupleOf(couple).solo ? ["mimi"] : ["sheena", "mimi"]);
/** Whoever does it when something is meant for this place. */
export const placed = (couple: string | undefined, who: Who): Who => (coupleOf(couple).solo ? "mimi" : who);
export const isModel = (couple: string | undefined) => Boolean(coupleOf(couple).model);
/** 她 or 她们. */
export const themOf = (couple: string | undefined) => (coupleOf(couple).solo ? "她" : "她们");
