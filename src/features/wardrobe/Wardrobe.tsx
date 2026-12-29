import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ExternalLink, Lock, Play, Sparkles, Volume2, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Body } from "../../components/duo/Body";
import { coupleName, coupleOf, hasTwin, isModel, isSolo, isTheatrePair, themOf } from "../../components/duo/cast";
import type { Expression } from "../../components/duo/Face";
import { FigureSwitch } from "../../components/duo/FigureSwitch";
import { schoolSpacing } from "../../components/duo/model/hands";
import { Pair } from "../../components/duo/Girl";
import { type Line, lineBook, linesFor, parseRuby, pauseAfter } from "../../components/duo/lines";
import { Director } from "../../components/duo/rig/stage";
import { castOf } from "../../components/duo/rig/troupe";
import { SongScene } from "../../components/duo/SongScene";
import { type Song, SONGS, sings } from "../../components/duo/songs";
import { SpokenLine } from "../../components/duo/SpokenLine";
import { useLook, useMoment, useOutfit } from "../../components/duo/useOutfit";
import { useDismiss } from "../../hooks/useDismiss";
import { useAppStore } from "../../stores/useAppStore";
import type { CompanionItem, CompanionState } from "../../types";
import { formatCoins } from "../../utils/format";
import { playSfx, readAloud } from "../../utils/sfx";

/** Couples and outfits to buy with coins, the bond, and the book of lines heard so far. */
export function Wardrobe() {
  const open = useAppStore((s) => s.wardrobeOpen);
  const companion = useAppStore((s) => s.companion);
  return <AnimatePresence>{open && companion && <WardrobeSheet companion={companion} />}</AnimatePresence>;
}

const TABS = { couples: "角色", clothes: "换装", songs: "歌", lines: "台词本" };
/** How long the last line of a song stays on the stage. */
const LAST_MS = 5200;

function WardrobeSheet({ companion }: { companion: CompanionState }) {
  const setOpen = useAppStore((s) => s.setWardrobeOpen);
  const dress = useAppStore((s) => s.dressCompanion);
  const moment = useMoment();
  const worn = useOutfit();
  const [trying, setTrying] = useState<string | null>(null);
  /** The couple on the stage, while it isn't the one that is here. */
  const [meeting, setMeeting] = useState<string | null>(null);
  const [tab, setTab] = useState<keyof typeof TABS>("couples");
  const [line, setLine] = useState<Line | null>(null);
  /** The song she is in, and its lines as they come. */
  const [song, setSong] = useState<Song | null>(null);
  const show = useRef<number[]>([]);
  const [busy, setBusy] = useState(false);
  const lookOf = useLook();
  const sheet = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useDismiss(sheet, true, close);

  const shown = trying ?? worn;
  const outfit = companion.outfits.find((o) => o.key === shown) ?? companion.outfits[0];
  const present = meeting ?? companion.couple;
  const couple = companion.couples.find((c) => c.key === present) ?? companion.couples[0];
  const tabs = (Object.keys(TABS) as Array<keyof typeof TABS>).filter((key) => key !== "songs" || sings(present));
  const open = tabs.includes(tab) ? tab : "couples";
  /** What is on the stage from now on; whatever was still to come of a song is off. */
  const say = (next: Line | null) => {
    show.current.forEach((t) => window.clearTimeout(t));
    show.current = [];
    setSong(null);
    setLine(next);
  };
  useEffect(() => () => show.current.forEach((t) => window.clearTimeout(t)), []);
  const perform = (it: Song) => {
    say(null);
    setSong(it);
    let at = 0;
    for (const l of it.lines) {
      show.current.push(window.setTimeout(() => setLine({ ...l, song: it.title }), at));
      at += pauseAfter({ ...l, song: it.title });
    }
    show.current.push(window.setTimeout(() => say(null), at + LAST_MS - pauseAfter({ ...it.lines[0], song: it.title })));
  };
  const wearIt = async (key: string, buy: boolean) => {
    if (busy) return;
    setBusy(true);
    if (await dress(key, buy)) {
      setTrying(null);
      if (key !== worn) say(linesFor("outfit", "mimi", { ...moment, couple: present })[0]);
    }
    setBusy(false);
  };
  const callIn = async (key: string, buy: boolean) => {
    if (busy) return;
    setBusy(true);
    if (await dress(key, buy)) {
      setMeeting(null);
      say(linesFor("welcome", "mimi", { ...moment, couple: key })[0]);
    }
    setBusy(false);
  };

  return (
    <motion.div className="pt-safe pb-safe fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-2 backdrop-blur-[2px] md:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-label="衣橱"
        className="hero-card flex h-full max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden md:h-[36rem] md:flex-row"
        initial={{ y: 24, scale: 0.96 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 16, scale: 0.98, opacity: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 30 }}
      >
        <div className="wardrobe-stage relative h-[34dvh] shrink-0 md:h-auto md:w-[46%]">
          {song && <SongScene key={song.backdrop} backdrop={song.backdrop} id="wardrobe" />}
          <Dressed couple={lookOf(present)} outfit={isSolo(present) ? "uniform" : shown} line={line} />
          {hasTwin(present) && <FigureSwitch couple={present} className="absolute left-4 top-4" />}
          <AnimatePresence>
            {line && (
              <motion.div key={line.ja} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="absolute inset-x-4 bottom-4 rounded-panel bg-surface/95 px-4 py-2 shadow-float">
                <SpokenLine line={line} couple={present} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="flex min-h-0 flex-1 flex-col p-3.5 md:p-5">
          <div className="flex items-start justify-between gap-3">
            <Bond companion={companion} />
            <button type="button" aria-label="关闭" onClick={close} className="rounded-full p-1.5 text-ink-muted hover:bg-subtle hover:text-ink">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3">
            <div className="flex rounded-full bg-subtle p-1 text-xs font-semibold">
              {tabs.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setTab(key);
                    playSfx("tap");
                  }}
                  className={`rounded-full px-3.5 py-1 transition ${open === key ? "bg-surface text-ink shadow-pop" : "text-ink-muted"}`}
                >
                  {TABS[key]}
                </button>
              ))}
            </div>
            <span className="font-round text-sm font-bold text-amberink num">🪙 {formatCoins(companion.coinBalance)}</span>
          </div>

          <div className="mt-2 min-h-0 flex-1 overflow-y-auto pr-1 pt-1">
            {open === "couples" ? (
              <div className="grid grid-cols-2 gap-2.5">
                {companion.couples.map((c) => (
                  <CoupleCard
                    key={c.key}
                    couple={c}
                    look={lookOf(c.key)}
                    active={present === c.key}
                    here={companion.couple === c.key}
                    onPick={() => {
                      say(null);
                      setMeeting(c.key === companion.couple ? null : c.key);
                      playSfx("tap");
                    }}
                  />
                ))}
              </div>
            ) : open === "songs" ? (
              <SongBook level={companion.bondLevel} playing={song} onPlay={perform} onStop={() => say(null)} />
            ) : open === "clothes" && isSolo(present) ? (
              <p className="rounded-row bg-subtle px-4 py-6 text-center text-sm leading-relaxed text-ink-muted">
                {coupleName(present)}只有身上这套演出服，2D 和 3D 都是。
                <br />
                换装给其他的女孩们用，在「角色」里请她们来就能试穿。
              </p>
            ) : open === "clothes" ? (
              <div className="grid grid-cols-2 gap-2.5">
                {companion.outfits.map((o) => (
                  <OutfitCard
                    key={o.key}
                    outfit={o}
                    level={companion.bondLevel}
                    active={shown === o.key}
                    worn={worn === o.key}
                    onPick={() => {
                      say(null);
                      setTrying(o.key === worn ? null : o.key);
                      playSfx("tap");
                    }}
                  />
                ))}
              </div>
            ) : (
              <LineBook
                couple={present}
                level={companion.bondLevel}
                onPlay={(l) => {
                  say(l);
                  if (!readAloud(plain(l.ja), l.who === "mimi" ? 1.7 : 1.25)) playSfx("pat");
                }}
              />
            )}
          </div>

          {open === "couples" && (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3 md:mt-4 md:gap-3 md:pt-4">
              <p className="min-w-[140px] flex-1 text-[11px] leading-relaxed text-ink-muted">羁绊大家共用，台词、表情和动作各有各的。</p>
              <GetButton item={couple} active={companion.couple === couple.key} companion={companion} busy={busy} words={{ active: "正陪着你", have: `请${themOf(couple.key)}来`, buy: `认识${themOf(couple.key)}` }} onGet={(buy) => void callIn(couple.key, buy)} />
            </div>
          )}
          {open === "clothes" && !isSolo(present) && (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3 md:mt-4 md:gap-3 md:pt-4">
              <label className="flex min-w-[120px] flex-1 items-center gap-2 text-xs text-ink-muted" title="按时间、季节和节日，从已有的衣服里挑">
                <input type="checkbox" checked={companion.wearing === "auto"} onChange={(e) => void wearIt(e.target.checked ? "auto" : worn, false)} />
                每天自动搭配
              </label>
              <GetButton item={outfit} active={worn === outfit.key} companion={companion} busy={busy} words={{ active: "正穿着", have: "换上", buy: "带回家" }} onGet={(buy) => void wearIt(outfit.key, buy)} />
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

function GetButton({ item, active, companion, busy, words, onGet }: {
  item: CompanionItem;
  active: boolean;
  companion: CompanionState;
  busy: boolean;
  words: { active: string; have: string; buy: string };
  onGet: (buy: boolean) => void;
}) {
  const locked = !item.owned && companion.bondLevel < item.level;
  const short = item.cost - companion.coinBalance;
  const label = active ? words.active : item.owned ? words.have : locked ? `羁绊 Lv.${item.level} 解锁` : short > 0 ? `还差 ${formatCoins(Math.ceil(short))} 🪙` : `用 ${formatCoins(item.cost)} 🪙 ${words.buy}`;
  return (
    <button
      type="button"
      disabled={busy || active || locked || (!item.owned && short > 0)}
      onClick={() => onGet(!item.owned)}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-terracotta px-5 py-2 text-sm font-semibold text-white shadow-pop transition hover:brightness-105 active:scale-95 disabled:bg-subtle disabled:text-ink-muted disabled:shadow-none"
    >
      {!active && !locked && <Sparkles className="h-4 w-4" />}
      {label}
    </button>
  );
}

const HELLO = { sheena: "smile", mimi: "beam" } as const;

/** `look` is the key of how they look at the moment, drawn or built. */
function CoupleCard({ couple, look, active, here, onPick }: { couple: CompanionItem; look: string; active: boolean; here: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={active}
      className={`flex flex-col rounded-row border-2 p-2 text-left transition hover:-translate-y-0.5 ${active ? "border-terracotta bg-terracotta-soft" : "border-hairline bg-surface hover:border-terracotta/40"}`}
    >
      <Pair couple={look} outfit="uniform" faces={HELLO} className="w-full" />
      <span className="mt-1.5 flex w-full items-center justify-between gap-2 px-1">
        <span className="font-serif text-sm font-bold text-ink">{couple.name}</span>
        {here ? <Check className="h-4 w-4 text-sage" /> : !couple.owned && <span className="font-round text-xs font-bold text-amberink num">🪙 {formatCoins(couple.cost)}</span>}
      </span>
      <span lang="ja" className="block w-full truncate px-1 text-[11px] text-ink-muted" title={coupleOf(couple.key).work}>
        {coupleOf(couple.key).work}
      </span>
    </button>
  );
}

function OutfitCard({ outfit, level, active, worn, onPick }: { outfit: CompanionItem; level: number; active: boolean; worn: boolean; onPick: () => void }) {
  const locked = !outfit.owned && level < outfit.level;
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={active}
      className={`flex flex-col rounded-row border-2 px-3 py-2.5 text-left transition hover:-translate-y-0.5 ${active ? "border-terracotta bg-terracotta-soft" : "border-hairline bg-surface hover:border-terracotta/40"}`}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="font-serif text-sm font-bold text-ink">{outfit.name}</span>
        {worn ? (
          <Check className="h-4 w-4 text-sage" />
        ) : locked ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
            <Lock className="h-3 w-3" />
            Lv.{outfit.level}
          </span>
        ) : (
          !outfit.owned && <span className="font-round text-xs font-bold text-amberink num">🪙 {formatCoins(outfit.cost)}</span>
        )}
      </span>
      <span className="mt-0.5 block text-[11px] leading-relaxed text-ink-muted">{outfit.blurb}</span>
    </button>
  );
}

function Bond({ companion }: { companion: CompanionState }) {
  const { bondLevel, bondPoints, levelStart, nextLevel } = companion;
  const share = nextLevel === null ? 1 : (bondPoints - levelStart) / (nextLevel - levelStart);
  return (
    <div className="min-w-0 flex-1">
      <p className="font-serif text-lg font-bold text-ink">
        羁绊 <span className="text-terracotta">Lv.{bondLevel}</span>
      </p>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-subtle">
        <motion.div className="h-full rounded-full bg-terracotta" initial={{ width: 0 }} animate={{ width: `${Math.round(share * 100)}%` }} transition={{ type: "spring", stiffness: 120, damping: 20 }} />
      </div>
      <p className="mt-1 text-[11px] text-ink-muted num">
        {nextLevel === null ? "已经是最高的羁绊了" : `再 ${nextLevel - bondPoints} 点升级`} · 完成任务、专注和摸头都会加，只升不降
      </p>
    </div>
  );
}

const plain = (ja: string) => parseRuby(ja).map((p) => p.text).join("");

/** Collected lines can be read again; a small way to pick up some Japanese. */
function LineBook({ couple, level, onPlay }: { couple: string; level: number; onPlay: (line: Line) => void }) {
  const book = lineBook(couple);
  const open = book.filter((b) => b.level <= level);
  return (
    <div>
      <p className="mb-2 text-xs text-ink-muted num">
        已解锁 {open.length} / {book.length} 句。点一下看读音和意思，系统里有日语语音时会念出来。
      </p>
      <ul className="space-y-1.5">
        {book.map((entry, i) =>
          entry.level <= level ? (
            <li key={i}>
              {entry.lines.map((l) => (
                <button key={l.ja} type="button" onClick={() => onPlay(l)} className="group flex w-full items-center gap-2 rounded-row px-2.5 py-1.5 text-left hover:bg-subtle">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${l.who === "mimi" ? "bg-terracotta" : "bg-sage"}`} />
                  <span lang="ja" className="min-w-0 flex-1 truncate text-sm text-ink">
                    {plain(l.ja)}
                  </span>
                  <Volume2 className="h-3.5 w-3.5 shrink-0 text-ink-muted opacity-60 transition md:opacity-0 md:group-hover:opacity-100" />
                </button>
              ))}
            </li>
          ) : (
            <li key={i} className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-ink-muted">
              <Lock className="h-3 w-3" />
              羁绊 Lv.{entry.level} 解锁
            </li>
          )
        )}
      </ul>
    </div>
  );
}

/** The songs she thinks of, each with a little scene of its own; the songs themselves are a click away. */
function SongBook({ level, playing, onPlay, onStop }: { level: number; playing: Song | null; onPlay: (song: Song) => void; onStop: () => void }) {
  const listen = (title: string) => {
    const url = `https://search.bilibili.com/all?keyword=${encodeURIComponent(`鹿乃 ${title}`)}`;
    if ("__TAURI_INTERNALS__" in window) {
      void openUrl(url).catch(() => useAppStore.getState().pushToast({ tone: "error", message: "没能打开浏览器" }));
    } else window.open(url, "_blank", "noopener");
  };
  return (
    <div>
      <p className="mb-2 text-[11px] leading-relaxed text-ink-muted">从她的歌想到的小剧场：台词是新写的，不是歌词。想听原曲点右边的箭头。</p>
      <ul className="space-y-1.5">
        {[...SONGS]
          .sort((a, b) => a.level - b.level)
          .map((s) => {
            const locked = s.level > level;
            const on = playing === s;
            return (
              <li key={s.title} className={`flex items-center gap-2 rounded-row border p-2 transition ${on ? "border-lavender bg-lavender-soft" : "border-hairline bg-surface"}`}>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => (on ? onStop() : onPlay(s))}
                  aria-label={on ? `停下《${s.title}》` : `看《${s.title}》的小剧场`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-lavender text-white transition hover:brightness-105 active:scale-90 disabled:bg-subtle disabled:text-ink-muted"
                >
                  {locked ? <Lock className="h-3.5 w-3.5" /> : on ? <X className="h-4 w-4" /> : <Play className="h-3.5 w-3.5 translate-x-px" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-2">
                    <span lang="ja" className="truncate font-serif text-sm font-bold text-ink">
                      {s.title}
                    </span>
                    <span className="shrink-0 text-[10px] text-ink-muted">{locked ? `羁绊 Lv.${s.level} 解锁` : s.from}</span>
                  </p>
                  <p className="text-[11px] leading-relaxed text-ink-muted">
                    {s.about}
                    {s.guess && "（只从歌名想到的）"}
                  </p>
                </div>
                <button type="button" onClick={() => listen(s.title)} aria-label={`去听《${s.title}》`} title="去 B 站搜原曲" className="shrink-0 rounded-full p-1.5 text-ink-muted hover:bg-subtle hover:text-ink">
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
      </ul>
    </div>
  );
}

/** All of them from head to toe; they turn around in whatever is put on them, and act out what they say. */
function Dressed({ couple, outfit, line }: { couple: string; outfit: string; line: Line | null }) {
  const room = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const model = isModel(couple);
  const solo = isSolo(couple);
  const theatre = isTheatrePair(couple);
  const apart = model ? schoolSpacing(couple) ?? 560 : theatre ? 820 : 640;
  const director = useMemo(() => new Director({ cast: castOf(couple), apart, close: apart }), [couple, apart]);
  const faces: { sheena?: Expression; mimi?: Expression } = line && !line.move ? { [line.who]: "beam" } : {};
  const speaking = useRef(line);
  speaking.current = line;
  const [, setMotions] = useState(0);
  const { sheena, mimi } = director.stage.cast;

  useLayoutEffect(() => {
    const el = room.current;
    if (!el) return;
    // Both with their arms out have to fit, and a jump.
    const width = model ? (solo ? 1500 : 1480) : solo ? 1130 : theatre ? 1920 : 1420;
    const height = model ? (solo ? 2420 : 2240) : solo ? 1900 : theatre ? 1480 : 1660;
    const fit = () => setScale(Math.min(el.clientWidth / width, el.clientHeight / height));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [model, solo, theatre]);
  useEffect(() => {
    for (const actor of [sheena, mimi]) if (actor) actor.onMotion = () => setMotions((n) => n + 1);
    const id = window.setInterval(() => {
      if (!speaking.current?.move) void director.improvise();
    }, 6500);
    return () => window.clearInterval(id);
  }, [director, sheena, mimi]);
  useEffect(() => {
    for (const actor of [sheena, mimi]) actor?.settle(outfit === "pajama" ? "cuddle" : "stand");
    // Let a new couple arrive in their own resting expressions. Save the
    // matching turn for a change of clothes, when the hem is the point.
    director.cue(outfit === "uniform" ? {} : { sheena: "pose", mimi: "pose" });
  }, [director, sheena, mimi, couple, outfit]);
  useEffect(() => {
    if (line?.move) director.cue({ [line.who]: line.move });
  }, [director, line]);

  return (
    <div ref={room} className="absolute inset-0 overflow-hidden" aria-hidden>
      {scale > 0 &&
        [sheena, mimi].map(
          (actor, i) =>
            actor && (
              <div key={actor.who} className="absolute bottom-7 h-0 w-0" style={{ left: `calc(50% + ${solo ? 0 : (i - 0.5) * apart * scale}px)` }}>
                <Body actor={actor} couple={couple} outfit={outfit} expression={faces[actor.who] ?? actor.face ?? (actor.who === "mimi" ? "beam" : "smile")} scale={scale} shadow />
              </div>
            )
        )}
    </div>
  );
}
