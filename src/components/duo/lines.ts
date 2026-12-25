import { baseOf, placed } from "./cast";
import type { Expression } from "./Face";
import type { MotionName } from "./rig/motions";
import { m, s, SCRIPTS } from "./scripts";

/** The two places in a couple, see `cast.ts`. */
export type Who = "sheena" | "mimi";

/** Japanese with readings as {漢字|かんじ}, plus what it means. */
export interface Line {
  who: Who;
  ja: string;
  zh: string;
  /** What she does and how she looks while she says it, if not what goes with the occasion. */
  move?: MotionName;
  face?: Expression;
  /** The song that brought it to mind, see `songs.ts`. */
  song?: string;
}

/** What only some can be played with: a hand to hit, circles around her head, changing between drawn and built. */
export type Play = "slap" | "dizzy" | "flat" | "round";
export type Cue = "pat" | "jealous" | "talk" | "focus" | "done" | "allDone" | "song" | "outfit" | "levelUp" | "welcome" | "picked" | "goodnight" | Play;

export interface Moment {
  /** Local hour, month and day of the month. */
  hour: number;
  month: number;
  day: number;
  /** Bond level: higher ones open more lines. */
  level: number;
  /** Who is there, a key of `COUPLES`. */
  couple?: string;
}

/** [bond level, line] */
type Leveled = [level: number, line: Line];

/** Everything one couple has to say. */
export interface Script {
  pat: Record<Who, Leveled[]>;
  /** The one left out speaks up when only the other gets attention. */
  jealous: Record<Who, Line[]>;
  /** Small exchanges between the two. */
  talks: Talk[];
  /** Small talk that her songs brought up, see `songs.ts`. */
  songs?: Talk[];
  cues: Record<Exclude<Cue, "pat" | "jealous" | "talk" | Play>, Leveled[]>;
  plays?: Record<Play, Line[]>;
}

const PLAYS: readonly Cue[] = ["slap", "dizzy", "flat", "round"] satisfies Play[];
const isPlay = (cue: Cue): cue is Play => PLAYS.includes(cue);
/** How often small talk is about a song, if there are any. */
const SINGING = 0.35;

const PAT: Script["pat"] = {
  sheena: [
    [1, s("わっ、びっくりした…もう。", "哇，吓我一跳……真是的。")],
    [1, s("{大丈夫|だいじょうぶ}、ゆっくりでいいからね。", "没关系，慢慢来就好。")],
    [1, s("ちゃんとごはん、{食|た}べた？", "有好好吃饭吗？")],
    [2, s("こういう{静|しず}かな{時間|じかん}、{好|す}きだな。", "我喜欢这样安静的时光。")],
    [3, s("{私|わたし}も{勉強|べんきょう}しようかな。{隣|となり}、いい？", "我也学习一会儿吧。可以坐你旁边吗？")],
    [4, s("{疲|つか}れたら、ちゃんと{言|い}ってね？", "累了的话，要好好告诉我哦？")],
    [5, s("{最近|さいきん}、{来|き}てくれるのが{楽|たの}しみなんだ。", "最近，我很期待你来呢。")],
    [6, s("{一人|ひとり}で{抱|かか}え{込|こ}まないで。{私|わたし}たちがいるよ。", "别一个人扛着。有我们在。")],
    [7, s("うまくいかない{日|ひ}があっても、いいんだよ。", "就算有不顺利的日子，也没关系的。")],
    [8, s("{君|きみ}と{過|す}ごす{普通|ふつう}の{毎日|まいにち}が、{宝物|たからもの}だよ。", "和你一起度过的平凡的每一天，是我的宝物。")]
  ],
  mimi: [
    [1, m("なでなで、もっと！", "摸摸，还要！")],
    [1, m("えへへ、くすぐったいよ〜", "嘿嘿，好痒呀～")],
    [1, m("おなかすいた！おにぎり{食|た}べたい！", "肚子饿了！想吃饭团！")],
    [2, m("ねえねえ、{今日|きょう}はなにするの？", "呐呐，今天要做什么？")],
    [3, m("きみの{手|て}、あったかいね。", "你的手，好暖和呀。")],
    [4, m("{足音|あしおと}ですぐわかったよ！きみだって！", "一听脚步声就知道啦！是你来了！")],
    [5, m("{内緒|ないしょ}だけど…シーナのおやつ、ちょっと{食|た}べちゃった。", "偷偷告诉你……席那的点心，我吃掉了一点点。")],
    [6, m("{頑張|がんば}ってるの、ちゃんと{知|し}ってるよ。えらいね！", "你一直在努力，我都知道的哦。真棒！")],
    [7, m("{明日|あした}もここで{待|ま}ってるね。{約束|やくそく}！", "明天也在这里等你。说好了哦！")],
    [8, m("きみとシーナと{三人|さんにん}でいるの、だーいすき！", "和你、和席那，三个人在一起，最喜欢了！")]
  ]
};

const JEALOUS: Script["jealous"] = {
  sheena: [s("ミミが{困|こま}ってるでしょ？…ちょっと、うらやましいけど。", "美美会困扰的吧？……虽然，有点羡慕。"), s("あんまり{構|かま}うと、{調子|ちょうし}に{乗|の}っちゃうよ？", "太宠她的话，她会得意忘形的哦？")],
  mimi: [m("シーナばっかり、ずるーい！", "只顾着席那，好狡猾～！"), m("シーナのとなりは、ゆずらないもん！", "席那旁边的位置，我才不让呢！")]
};

export type Hours = "morning" | "day" | "evening" | "late";
export const hoursOf = (hour: number): Hours => (hour < 5 ? "late" : hour < 11 ? "morning" : hour < 18 ? "day" : "evening");

export interface Talk {
  level: number;
  lines: Line[];
  at?: Hours[];
  months?: number[];
  /** Month-day, as in "12-25": on these days it comes first. */
  dates?: string[];
}

const TALKS: Talk[] = [
  { level: 1, lines: [m("シーナ、{手|て}つなご！", "席那，牵手！"), s("うん。{離|はな}さないでね。", "嗯。别松开哦。")] },
  { level: 1, lines: [m("{終|お}わったら{一緒|いっしょ}におやつ！", "做完一起吃点心！"), s("ふふ、じゃあもうひと{頑張|がんば}りしよっか。", "呵呵，那再加把劲吧。")] },
  { level: 1, lines: [m("シーナのほっぺ、もちもち！", "席那的脸颊，软软糯糯！"), s("も、もう…くすぐったいよ。", "真、真是的……好痒呀。")] },
  { level: 1, at: ["morning"], lines: [s("ミミ、{起|お}きて。{髪|かみ}、とかしてあげる。", "美美，起床啦。我帮你梳头。"), m("あと{五分|ごふん}〜…", "再睡五分钟～……")] },
  { level: 1, at: ["evening"], lines: [s("{今日|きょう}もお{疲|つか}れさま。", "今天也辛苦了。"), m("えらいえらい！なでてあげる！", "真棒真棒！给你摸摸头！")] },
  { level: 1, at: ["late"], lines: [m("むにゃ…おにぎり…", "唔姆……饭团……"), s("もう{遅|おそ}いから、{今日|きょう}はここまでにしよう？", "已经很晚了，今天就到这里吧？")] },
  { level: 2, at: ["day"], lines: [m("お{空|そら}、{真|ま}っ{青|さお}だよ！", "天空好蓝呀！"), s("{本当|ほんとう}だ。あとで{散歩|さんぽ}しようか。", "真的。待会儿去散步吧。")] },
  { level: 2, months: [12, 1, 2], lines: [m("{雪|ゆき}だ！{雪|ゆき}だるま{作|つく}ろ！", "下雪啦！堆雪人吧！"), s("マフラー、ちゃんと{巻|ま}いてからね。", "先把围巾围好再说哦。")] },
  { level: 2, months: [3, 4, 5], lines: [m("お{花見|はなみ}！お{団子|だんご}！", "赏花！团子！"), s("お{花|はな}も{見|み}ようね…？", "也看看花吧……？")] },
  { level: 2, months: [6, 7, 8], lines: [m("かき{氷|ごおり}、{頭|あたま}がキーンってする〜", "刨冰吃得脑袋好疼～"), s("{急|いそ}いで{食|た}べるからだよ。", "谁让你吃那么急。")] },
  { level: 2, months: [9, 10, 11], lines: [s("{読書|どくしょ}の{秋|あき}だね。", "是读书之秋呢。"), m("{食欲|しょくよく}の{秋|あき}！", "是食欲之秋！")] },
  { level: 3, at: ["evening", "late"], lines: [m("{星|ほし}、いっぱい！", "好多星星！"), s("きれい…{明日|あした}も{一緒|いっしょ}に{見|み}ようね。", "好美……明天也一起看吧。")] },
  { level: 3, lines: [m("シーナ、{髪|かみ}むすんで！", "席那，帮我扎头发！"), s("はいはい。じっとしててね。", "好好好。别乱动哦。")] },
  { level: 4, lines: [s("ミミ、ほっぺにご{飯粒|はんつぶ}ついてる。", "美美，脸上沾着饭粒哦。"), m("とって〜！", "帮我拿掉～！")] },
  { level: 5, lines: [m("この{歌|うた}、{歌|うた}える？", "这首歌，你会唱吗？"), s("す、{少|すこ}しだけなら…", "只、只会一点点的话……")] },
  { level: 6, lines: [s("{三人|さんにん}で{出|で}かけたいね。どこがいい？", "想三个人一起出门呢。去哪里好？"), m("{海|うみ}！あと、おにぎり{屋|や}さん！", "海边！还有饭团店！")] },
  { level: 7, lines: [m("ねえ、ずっと{一緒|いっしょ}？", "呐，会一直在一起吗？"), s("うん。ずっと。", "嗯。一直。")] },
  { level: 1, dates: ["12-24", "12-25"], lines: [m("メリークリスマス！プレゼントある？", "圣诞快乐！有礼物吗？"), s("{一緒|いっしょ}にケーキ、{食|た}べようか。", "一起吃蛋糕吧。")] },
  { level: 1, dates: ["1-1", "1-2", "1-3"], lines: [s("あけましておめでとう。{今年|ことし}もよろしくね。", "新年快乐。今年也请多关照。"), m("お{年玉|としだま}！お{餅|もち}！", "压岁钱！年糕！")] },
  { level: 1, dates: ["2-14"], lines: [m("シーナ、チョコ{作|つく}ったよ！", "席那，我做了巧克力哦！"), s("ありがとう。…{形|かたち}は、うん、{個性的|こせいてき}だね。", "谢谢。……形状嘛，嗯，很有个性呢。")] }
];

const CUES: Script["cues"] = {
  focus: [
    [1, s("ここで{静|しず}かに{待|ま}ってるね。", "我们在这里安静等你。")],
    [1, m("しーっ、だよ！…がんばれ〜", "嘘——！……加油～")],
    [4, s("イヤホン、{片方|かたほう}つける？", "耳机，要不要分你一只？")]
  ],
  done: [
    [1, m("できた！えらーい！", "做完啦！真棒～！")],
    [1, s("お{疲|つか}れさま。ひと{息|いき}つこう？", "辛苦了。歇口气吧？")],
    [3, m("すごいすごい！{次|つぎ}はなに？", "好厉害好厉害！下一个是什么？")],
    [5, s("{一|ひと}つずつ、ちゃんと{進|すす}んでるよ。", "一件一件，都在好好前进呢。")]
  ],
  allDone: [
    [1, m("{全部|ぜんぶ}できた！すごーい！", "全都做完了！好厉害～！")],
    [1, s("{頑張|がんば}ったね。{今日|きょう}はゆっくり{休|やす}んで。", "你很努力了。今天好好休息吧。")]
  ],
  song: [[1, m("お{歌|うた}！{一緒|いっしょ}に{聴|き}こ！", "是歌！一起听吧！")], [1, s("この{声|こえ}、{落|お}ち{着|つ}くね。", "这个声音，让人很安心呢。")]],
  outfit: [[1, m("じゃーん！{似合|にあ}う？", "锵锵！好看吗？")], [1, s("ど、どうかな…{変|へん}じゃない？", "怎、怎么样……不奇怪吧？")]],
  welcome: [
    [1, s("おかえり。{待|ま}ってたよ。", "欢迎回来。在等你哦。")],
    [1, m("おかえりー！さみしかった！", "欢迎回来～！好寂寞！")],
    [4, s("ちゃんと{休|やす}めた？", "有好好休息吗？")]
  ],
  picked: [
    [1, m("わわっ、{飛|と}んでる！", "哇哇，飞起来啦！")],
    [1, s("お、おろして〜…", "放、放我下来～……")],
    [3, m("もう{一回|いっかい}！", "再来一次！")]
  ],
  goodnight: [
    [1, s("{静|しず}かにしてるね。", "那我们安静一会儿。")],
    [1, m("しーっ…", "嘘——……")]
  ],
  levelUp: [[1, m("もっと{仲良|なかよ}しになった！", "我们变得更要好啦！")], [1, s("これからも、よろしくね。", "以后也请多关照。")]]
};

const scriptOf = (couple?: string): Script => SCRIPTS[baseOf(couple)] ?? { pat: PAT, jealous: JEALOUS, talks: TALKS, cues: CUES };

let recent: string[] = [];

function pick<T>(options: T[], key: (o: T) => string): T {
  const fresh = options.filter((o) => !recent.includes(key(o)));
  const from = fresh.length ? fresh : options;
  const chosen = from[Math.floor(Math.random() * from.length)];
  recent = [...recent, key(chosen)].slice(-6);
  return chosen;
}

function talksNow(talks: Talk[], { hour, month, day, level }: Moment): Talk[] {
  const open = talks.filter((t) => t.level <= level && (!t.at || t.at.includes(hoursOf(hour))) && (!t.months || t.months.includes(month)));
  const today = open.filter((t) => t.dates?.includes(`${month}-${day}`) && !recent.includes(t.lines[0].ja));
  return today.length ? today : open.filter((t) => !t.dates);
}

/** What gets said for a cue; `about` is the girl it is about. Empty for games she does not know. */
export function linesFor(cue: Cue, about: Who, now: Moment): Line[] {
  const who = placed(now.couple, about);
  const { pat, jealous, talks, songs = [], cues, plays } = scriptOf(now.couple);
  if (isPlay(cue)) return plays ? [pick(plays[cue], (l) => l.ja)] : [];
  if (cue === "talk") {
    const small = talksNow(talks, now);
    // On a holiday that comes first.
    const sung = small[0].dates || Math.random() > SINGING ? [] : talksNow(songs, now);
    return pick(sung.length ? sung : small, (t) => t.lines[0].ja).lines;
  }
  if (cue === "jealous") return [pick(jealous[who], (l) => l.ja)];
  const pool = cue === "pat" ? pat[who] : cues[cue];
  return [pick(pool.filter(([level]) => level <= now.level), ([, l]) => l.ja)[1]];
}

/** Everything a couple has that can be collected, for the book in the wardrobe. */
export function lineBook(couple?: string): Array<{ level: number; lines: Line[] }> {
  const { pat, talks, cues } = scriptOf(couple);
  return [
    ...pat.sheena.map(([level, line]) => ({ level, lines: [line] })),
    ...pat.mimi.map(([level, line]) => ({ level, lines: [line] })),
    ...talks.map(({ level, lines }) => ({ level, lines })),
    ...Object.values(cues).flatMap((pool) => pool.map(([level, line]) => ({ level, lines: [line] })))
  ].sort((a, b) => a.level - b.level);
}

/** Milliseconds until the next line: scenes of a song take their time, so that she can finish her movements. */
export const pauseAfter = (line: Line) => (line.song ? 4400 : line.move ? 3600 : 2700);

/** Splits "{撫|な}でて" into text and readings. */
export function parseRuby(ja: string): Array<{ text: string; reading?: string }> {
  return ja
    .split(/(\{[^|}]+\|[^}]+\})/)
    .filter(Boolean)
    .map((part) => {
      const found = /^\{([^|}]+)\|([^}]+)\}$/.exec(part);
      return found ? { text: found[1], reading: found[2] } : { text: part };
    });
}
