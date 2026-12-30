import type { MotionName } from "../../components/duo/rig/motions";

/** Only gestures that can be requested directly. */
export const activities = {
  highfive: ["✋", "击掌"], strawberry: ["🍓", "喂草莓"], groove: ["🎧", "打节拍"], fingerheart: ["🫰", "比个心"],
  cocoa: ["☕", "喝可可"], eat: ["🍙", "吃饭团"], cupcake: ["🧁", "尝蛋糕"], doughnut: ["🍵", "吃抹茶甜点"], matcha: ["🍵", "吃抹茶甜点"],
  dance: ["🎶", "跳支舞"], mic: ["🎙️", "开演啦"], guitar: ["🎸", "弹吉他"], hum: ["♪", "哼一哼"],
  paws: ["🐾", "学猫咪"], balance: ["✈️", "小飞机"], antlers: ["🦌", "比鹿角"], bear: ["🧸", "抱小熊"],
  selfie: ["📸", "拍张照"], peace: ["✌️", "比个耶"], flip: ["✨", "甩甩头发"], collar: ["🎀", "理衣领"],
  ribbon: ["🎀", "理蝴蝶结"], bow: ["🌹", "王子致意"], pose: ["✨", "模特定格"], hug: ["🤍", "直球拥抱"], hide: ["🙈", "捂脸社死"],
  twirl: ["🩰", "转一圈"], curtsy: ["🌷", "行个礼"], offer: ["🌹", "送朵花"], blossom: ["🌸", "看樱花"],
  stretch: ["🌤️", "伸懒腰"], doze: ["💤", "打个盹"], lamp: ["💡", "看星空"], memo: ["📝", "记一笔"],
  letter: ["💌", "递封信"], phone: ["📱", "看手机"], act: ["🎭", "排练"], game: ["🎮", "打游戏"],
  boomerang: ["🪃", "回旋镖"], hush: ["🤫", "嘘"], wave: ["👋", "打招呼"], clap: ["👏", "鼓掌"],
  hop: ["🫧", "蹦一蹦"], rock: ["🍃", "摇一摇"], shy: ["🌷", "害羞摇摆"], nope: ["🙅", "不行不行！"],
  twintail: ["🎀", "提双马尾"], blowkiss: ["💋", "甜蜜飞吻"], bigHeart: ["🫶", "比大爱心"],
  cheekpoke: ["👉", "戳戳脸颊"], tiptoe: ["👀", "踮脚偷看"], deerhop: ["🦌", "小鹿蹦跳"],
  idolstep: ["💃", "偶像舞步"], ribbonshow: ["🍒", "秀蝴蝶结"], cheerup: ["📣", "元气应援"],
  sitPlay: ["🧸", "坐下抱鹿"]
} satisfies Partial<Record<MotionName, [string, string]>>;

export type Activity = keyof typeof activities;
export type Reaction = [motion: MotionName, ja: string, zh: string, then?: MotionName];
export interface MenuGroup {
  label: string;
  items: Activity[];
}
export interface PlayStyle {
  hover: MotionName | MotionName[];
  idle: [MotionName, MotionName] | MotionName[][];
  hold: Reaction | Reaction[];
  encore?: Reaction;
  partner?: Partial<Record<MotionName, MotionName>>;
  menu: Activity[];
  menuGroups?: MenuGroup[];
  /** From the pet's point of view. */
  win: [motion: MotionName, line: string];
  lose: [motion: MotionName, line: string];
}

export const hoverPool = (style: PlayStyle): MotionName[] => (Array.isArray(style.hover) ? style.hover : [style.hover]);
export const idlePool = (style: PlayStyle): MotionName[][] => (Array.isArray(style.idle[0]) ? (style.idle as MotionName[][]) : [style.idle as [MotionName, MotionName]]);
export const holdPool = (style: PlayStyle): Reaction[] => (Array.isArray(style.hold[0]) ? (style.hold as Reaction[]) : [style.hold as Reaction]);

/** Picks one item avoiding the last few keys whenever the pool has alternatives. */
export function pickFresh<T>(pool: readonly T[], recent: readonly string[], keyOf: (item: T) => string, rng = Math.random): T {
  if (pool.length <= 1) return pool[0];
  for (let keep = Math.min(recent.length, 3); keep >= 0; keep--) {
    const blocked = new Set(recent.slice(-keep));
    const fresh = keep === 0 ? pool : pool.filter((item) => !blocked.has(keyOf(item)));
    if (fresh.length > 0) return fresh[Math.floor(rng() * fresh.length)];
  }
  return pool[0];
}

const SINGER_GROUPS: MenuGroup[] = [
  { label: "卖萌", items: ["twintail", "cheekpoke", "deerhop", "ribbonshow", "paws"] },
  { label: "舞台", items: ["idolstep", "mic", "groove", "cheerup", "highfive"] },
  { label: "贴贴", items: ["blowkiss", "bigHeart", "tiptoe", "sitPlay", "strawberry"] }
];

const singer: PlayStyle = {
  hover: ["curious", "tiptoe", "cheekpoke", "peace"],
  idle: [["twintail"], ["cheekpoke"], ["blowkiss"], ["deerhop"], ["countin", "groove"], ["ribbonshow"], ["tiptoe"], ["fawn"]],
  hold: [
    ["paws", "にゃ、にゃっ。いまの、ちゃんと{拍子|ひょうし}に{合|あ}ってた？", "喵、喵！刚才有踩准拍子吗？"],
    ["deerhop", "こんどは、{小鹿|こじか}ステップ！ ふふっ、{可愛|かわい}い？", "这次是小鹿蹦跳步！嘿嘿，可爱吗？"],
    ["twintail", "えへへ、ツインテール、ふわって{揺|ゆ}れるんだよ〜", "嘿嘿，双马尾会软乎乎地晃起来哦～"],
    ["blowkiss", "ちゅっ！ ちゃんと{受|う}け{取|と}ってくれた？", "啾！你有好好接住这个飞吻吗？"],
    ["bigHeart", "おおきなハート、きみに{届|とど}けっ！", "把大大的爱心，送给你！"]
  ],
  encore: ["antlers", "こんどは、{鹿|しか}のポーズ！ ふふっ、{似|に}てる？", "这次是小鹿的姿势！嘿嘿，像不像？", "peace"],
  menu: SINGER_GROUPS.flatMap((group) => group.items),
  menuGroups: SINGER_GROUPS,
  win: ["peace", "嘿嘿，节拍抓得刚好！"], lose: ["pout", "再来一局，当作安可嘛。"]
};

export const styles: Record<string, PlayStyle> = {
  mahoro2d: singer, mahoro3d: singer,
  sheena: {
    hover: "nod", idle: ["collar", "cocoa"],
    hold: ["cocoa", "あったかいうちに、どうぞ。", "趁热喝吧。"],
    partner: { cocoa: "peek", eat: "eat", hum: "rock" },
    menu: ["cocoa", "eat", "collar", "hum", "wave"],
    win: ["bow", "这次是我呢。"], lose: ["clap", "嗯，你赢了。"]
  },
  mimi: {
    hover: "curious", idle: ["balance", "hop"],
    hold: ["eat", "おにぎり、もうひとついい？", "饭团，还能再来一个吗？"],
    partner: { paws: "shy", eat: "nod", balance: "startle", dance: "clap" },
    menu: ["eat", "highfive", "balance", "paws", "dance"],
    win: ["hop", "赢啦！奖品是饭团吗？"], lose: ["pout", "诶——再来一次！"]
  },
  mei: {
    hover: "fold", idle: ["collar", "nod"],
    hold: ["collar", "…{襟|えり}、{曲|ま}がってるわよ。", "……你的衣领歪了。"],
    partner: { collar: "tuck", bear: "startle", memo: "phone" },
    menu: ["collar", "memo", "bear", "cocoa", "flip"],
    win: ["nod", "胜负已分。"], lose: ["fold", "……是我输了。"]
  },
  yuzu: {
    hover: "peace", idle: ["flip", "selfie"],
    hold: ["selfie", "ちょっと、そのまま！ はい、チーズ！", "等等，别动！来，茄子！"],
    partner: { selfie: "collar", phone: "fold", flip: "sigh" },
    menu: ["selfie", "flip", "peace", "highfive", "phone"],
    win: ["peace", "拍下来！这可是获胜纪念照！"], lose: ["pout", "不行，这张不许拍！"]
  },
  haruka: {
    hover: "curious", idle: ["ribbon", "blossom"],
    hold: ["blossom", "{髪|かみ}に{花|はな}びら、ついてるよ。", "你头发上沾了一片花瓣哦。"],
    partner: { blossom: "twirl", ribbon: "dote", cocoa: "doughnut", hum: "hop" },
    menu: ["blossom", "ribbon", "cocoa", "hum", "clap"],
    win: ["shy", "啊，刚才是不是出得太快了？"], lose: ["clap", "好厉害！再教教我？"]
  },
  yu: {
    hover: "hop", idle: ["hop", "twirl"],
    hold: ["doughnut", "{抹茶|まっちゃ}スイーツ、はんぶんこしよっ！", "抹茶甜点，我们一人一半吧！"],
    partner: { paws: "dote", doughnut: "dote", hop: "clap", twirl: "clap" },
    menu: ["doughnut", "hop", "paws", "twirl", "highfive"],
    win: ["cheer", "大的那半块归我啦！"], lose: ["pout", "那……小的那半也行。"]
  },
  koito: {
    hover: "nod", idle: ["collar", "stretch"],
    hold: ["scratch", "…なにか{用|よう}？", "……有什么事吗？"],
    partner: { lamp: "curious", memo: "act", cocoa: "cocoa" },
    menu: ["lamp", "memo", "stretch", "cocoa", "collar"],
    win: ["nod", "嗯，运气不错。"], lose: ["sigh", "果然该换一手的。"]
  },
  touko: {
    hover: "peek", idle: ["collar", "act"],
    hold: ["shy", "もうちょっとだけ、ここにいて。", "再陪我待一小会儿吧。"],
    partner: { act: "clap", curtsy: "nod", shy: "scratch" },
    menu: ["act", "curtsy", "collar", "cocoa", "wave"],
    win: ["curtsy", "这一幕，漂亮收场。"], lose: ["shy", "刚刚那一局，替我保密哦。"]
  },
  shimamura: {
    hover: "yawn", idle: ["stretch", "doze"],
    hold: ["doze", "んー…あと{五分|ごふん}だけ。", "嗯……再睡五分钟。"],
    partner: { doze: "fidget", boomerang: "look", stretch: "shy" },
    menu: ["doze", "stretch", "boomerang", "cocoa", "wave"],
    win: ["stretch", "哦，居然赢了。"], lose: ["yawn", "嘛，输就输了。"]
  },
  adachi: {
    hover: "fidget", idle: ["collar", "hide"],
    hold: ["fidget", "あ、あの…もう{一回|いっかい}、いい？", "那、那个……可以再来一次吗？", "nod"],
    partner: { letter: "scratch", fidget: "nod", shy: "wave" },
    menu: ["letter", "collar", "shy", "cocoa", "wave"],
    win: ["hide", "我、我赢了？真的？"], lose: ["scratch", "下次……我会好好出拳的。"]
  },
  mai: {
    hover: "flip", idle: ["collar", "bow"],
    hold: ["offer", "この{花|はな}、きみによく{似合|にあ}うよ。", "这朵花很衬你。"],
    partner: { offer: "panic", bow: "shy", pose: "shy", hug: "panic" },
    menu: ["offer", "bow", "pose", "flip", "hug"],
    win: ["bow", "承让了，和你对局很愉快。"], lose: ["clap", "漂亮。真不愧是你。"]
  },
  renako: {
    hover: "startle", idle: ["game", "panic"],
    hold: ["panic", "ムリムリ！ {心|こころ}の{準備|じゅんび}が！", "不行不行！我还没做好心理准备！"],
    partner: { game: "curious", nope: "offer", peace: "clap", hide: "stroke", panic: "hug" },
    menu: ["game", "nope", "peace", "hide", "shy"],
    win: ["fists", "等等！这算我赢吧？！"], lose: ["nope", "不行不行，我得再练练！"]
  },
  yori: {
    hover: "scratch", idle: ["collar", "guitar"],
    hold: ["shy", "…そんなに{見|み}られたら、{弾|ひ}けない。", "……这么盯着我，我没法弹了。"],
    partner: { guitar: "dote", hum: "clap", shy: "fists" },
    menu: ["guitar", "hum", "collar", "cocoa", "wave"],
    win: ["scratch", "只是碰巧赶上了拍子。"], lose: ["nod", "嗯，你节奏感挺好。"]
  },
  himari: {
    hover: "curious", idle: ["dote", "clap"],
    hold: ["cupcake", "{焼|や}きたてですよ。ひとくち、どうぞ！", "刚烤好的，请尝一口！"],
    partner: { cupcake: "shy", dote: "shy", clap: "guitar" },
    menu: ["cupcake", "highfive", "twirl", "clap", "hum"],
    win: ["fists", "成功啦！好想告诉前辈！"], lose: ["clap", "哇！你好厉害！"]
  },
  airi: {
    hover: "fold", idle: ["collar", "hush"],
    hold: ["hush", "しーっ。{一回|いっかい}でわかるって。", "嘘。一下就知道了。"],
    partner: { hush: "nod", phone: "curious", flip: "fidget" },
    menu: ["hush", "collar", "phone", "flip", "memo"],
    win: ["tease", "你也太好猜了。"], lose: ["fold", "……这次算你厉害。"]
  },
  hinako: {
    hover: "fidget", idle: ["curious", "letter"],
    hold: ["letter", "えっと…お{返事|へんじ}、{書|か}いたよ。", "那个……回信写好了。"],
    partner: { letter: "fold", shy: "stroke", doze: "hush", cocoa: "curl" },
    menu: ["letter", "shy", "cocoa", "doze", "hum"],
    win: ["shy", "咦……已经赢了吗？"], lose: ["fidget", "啊……我慢了一拍。"]
  },
  kano: {
    hover: "curious", idle: ["antlers", "hum"],
    hold: ["antlers", "{小鹿|こじか}のまね。…わかった？", "在学小鹿。……看出来了吗？"],
    partner: { antlers: "antlers", mic: "dance", hum: "mic" },
    menu: ["antlers", "blossom", "hum", "mic", "curtsy"],
    win: ["curtsy", "轻轻地，也能赢呢。"], lose: ["shy", "啊，小鹿慢了一步。"]
  },
  mahoro: {
    hover: "peace", idle: ["hum", "peace"],
    hold: ["groove", "せーのっ、いっしょに！", "预备，一起来！"],
    partner: { groove: "clap", mic: "hum", selfie: "antlers", peace: "antlers" },
    menu: ["mic", "groove", "highfive", "selfie", "peace"],
    win: ["twirl", "耶！下一场也来哦！"], lose: ["pout", "再给我一次返场机会！"]
  },
  mochi: {
    hover: "curious", idle: ["rock", "hop"],
    hold: ["hop", "もちもちっ！", "软乎乎，弹一下！"],
    menu: ["hop", "rock", "doze"],
    win: ["hop", "啵！弹起来啦！"], lose: ["shy", "噗叽……"]
  }
};

export const hands = ["石头", "剪刀", "布"] as const;
export type Hand = typeof hands[number];
export function outcome(you: Hand, pet: Hand) {
  if (you === pet) return "draw";
  return (hands.indexOf(you) + 1) % 3 === hands.indexOf(pet) ? "lose" : "win";
}
