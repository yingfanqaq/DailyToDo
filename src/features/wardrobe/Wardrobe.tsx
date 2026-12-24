import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Lock, Sparkles, Volume2, X } from "lucide-react";
import { Body } from "../../components/duo/Body";
import { coupleName, coupleOf, isModel, themOf } from "../../components/duo/cast";
import type { Expression } from "../../components/duo/Face";
import { Pair } from "../../components/duo/Girl";
import { type Line, lineBook, linesFor, parseRuby } from "../../components/duo/lines";
import { Director } from "../../components/duo/rig/stage";
import { castOf } from "../../components/duo/rig/troupe";
import { SpokenLine } from "../../components/duo/SpokenLine";
import { useMoment, useOutfit } from "../../components/duo/useOutfit";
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

const TABS = { couples: "角色", clothes: "换装", lines: "台词本" };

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
  const [busy, setBusy] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useDismiss(sheet, true, close);

  const shown = trying ?? worn;
  const outfit = companion.outfits.find((o) => o.key === shown) ?? companion.outfits[0];
  const present = meeting ?? companion.couple;
  const couple = companion.couples.find((c) => c.key === present) ?? companion.couples[0];
  const wearIt = async (key: string, buy: boolean) => {
    if (busy) return;
    setBusy(true);
    if (await dress(key, buy)) {
      setTrying(null);
      if (key !== worn) setLine(linesFor("outfit", "mimi", { ...moment, couple: present })[0]);
    }
    setBusy(false);
  };
  const callIn = async (key: string, buy: boolean) => {
    if (busy) return;
    setBusy(true);
    if (await dress(key, buy)) {
      setMeeting(null);
      setLine(linesFor("welcome", "mimi", { ...moment, couple: key })[0]);
    }
    setBusy(false);
  };

  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 backdrop-blur-[2px] md:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-label="衣橱"
        className="hero-card flex h-[92dvh] w-full max-w-4xl flex-col overflow-hidden md:h-[36rem] md:max-h-[92dvh] md:flex-row"
        initial={{ y: 24, scale: 0.96 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 16, scale: 0.98, opacity: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 30 }}
      >
        <div className="wardrobe-stage relative h-[34dvh] shrink-0 md:h-auto md:w-[46%]">
          <Dressed couple={present} outfit={shown} faces={line ? { [line.who]: "beam" } : {}} />
          <AnimatePresence>
            {line && (
              <motion.div key={line.ja} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="absolute inset-x-4 bottom-4 rounded-panel bg-surface/95 px-4 py-2 shadow-float">
                <SpokenLine line={line} couple={present} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="flex min-h-0 flex-1 flex-col p-5">
          <div className="flex items-start justify-between gap-3">
            <Bond companion={companion} />
            <button type="button" aria-label="关闭" onClick={close} className="rounded-full p-1.5 text-ink-muted hover:bg-subtle hover:text-ink">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3">
            <div className="flex rounded-full bg-subtle p-1 text-xs font-semibold">
              {(Object.keys(TABS) as Array<keyof typeof TABS>).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setTab(key);
                    playSfx("tap");
                  }}
                  className={`rounded-full px-3.5 py-1 transition ${tab === key ? "bg-surface text-ink shadow-pop" : "text-ink-muted"}`}
                >
                  {TABS[key]}
                </button>
              ))}
            </div>
            <span className="font-round text-sm font-bold text-amberink num">🪙 {formatCoins(companion.coinBalance)}</span>
          </div>

          <div className="mt-2 min-h-0 flex-1 overflow-y-auto pr-1 pt-1">
            {tab === "couples" ? (
              <div className="grid grid-cols-2 gap-2.5">
                {companion.couples.map((c) => (
                  <CoupleCard
                    key={c.key}
                    couple={c}
                    active={present === c.key}
                    here={companion.couple === c.key}
                    onPick={() => {
                      setLine(null);
                      setMeeting(c.key === companion.couple ? null : c.key);
                      playSfx("tap");
                    }}
                  />
                ))}
              </div>
            ) : tab === "clothes" && isModel(present) ? (
              <p className="rounded-row bg-subtle px-4 py-6 text-center text-sm leading-relaxed text-ink-muted">
                {coupleName(present)}是 3D 模型，只有身上这套演出服。
                <br />
                换装给其他 Q 版的女孩们用，在「角色」里请她们来就能试穿。
              </p>
            ) : tab === "clothes" ? (
              <div className="grid grid-cols-2 gap-2.5">
                {companion.outfits.map((o) => (
                  <OutfitCard
                    key={o.key}
                    outfit={o}
                    level={companion.bondLevel}
                    active={shown === o.key}
                    worn={worn === o.key}
                    onPick={() => {
                      setLine(null);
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
                  setLine(l);
                  if (!readAloud(plain(l.ja), l.who === "mimi" ? 1.7 : 1.25)) playSfx("pat");
                }}
              />
            )}
          </div>

          {tab === "couples" && (
            <div className="mt-4 flex items-center gap-3 border-t border-hairline pt-4">
              <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-ink-muted">羁绊大家共用，台词、表情和动作各有各的。</p>
              <GetButton item={couple} active={companion.couple === couple.key} companion={companion} busy={busy} words={{ active: "正陪着你", have: `请${themOf(couple.key)}来`, buy: `认识${themOf(couple.key)}` }} onGet={(buy) => void callIn(couple.key, buy)} />
            </div>
          )}
          {tab === "clothes" && !isModel(present) && (
            <div className="mt-4 flex items-center gap-3 border-t border-hairline pt-4">
              <label className="flex flex-1 items-center gap-2 text-xs text-ink-muted" title="按时间、季节和节日，从已有的衣服里挑">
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

function CoupleCard({ couple, active, here, onPick }: { couple: CompanionItem; active: boolean; here: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={active}
      className={`flex flex-col rounded-row border-2 p-2 text-left transition hover:-translate-y-0.5 ${active ? "border-terracotta bg-terracotta-soft" : "border-hairline bg-surface hover:border-terracotta/40"}`}
    >
      <Pair couple={couple.key} outfit="uniform" faces={HELLO} className="w-full" />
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
                  <Volume2 className="h-3.5 w-3.5 shrink-0 text-ink-muted opacity-0 transition group-hover:opacity-100" />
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

/** All of them from head to toe; they turn around in whatever is put on them. */
function Dressed({ couple, outfit, faces }: { couple: string; outfit: string; faces: { sheena?: Expression; mimi?: Expression } }) {
  const room = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const director = useMemo(() => new Director({ cast: castOf(couple), apart: 640, close: 640 }), [couple]);
  const model = isModel(couple);
  const [, setMotions] = useState(0);
  const { sheena, mimi } = director.stage.cast;

  useLayoutEffect(() => {
    const el = room.current;
    if (!el) return;
    // Both with their arms out have to fit, and a jump.
    const fit = () => setScale(model ? Math.min(el.clientWidth / 1500, el.clientHeight / 2420) : Math.min(el.clientWidth / 1420, el.clientHeight / 1660));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [model]);
  useEffect(() => {
    for (const actor of [sheena, mimi]) if (actor) actor.onMotion = () => setMotions((n) => n + 1);
    const id = window.setInterval(() => void director.improvise(), 6500);
    return () => window.clearInterval(id);
  }, [director, sheena, mimi]);
  useEffect(() => {
    for (const actor of [sheena, mimi]) actor?.settle(outfit === "pajama" ? "cuddle" : "stand");
    director.cue({ sheena: "pose", mimi: "pose" });
  }, [director, sheena, mimi, couple, outfit]);

  return (
    <div ref={room} className="absolute inset-0 overflow-hidden" aria-hidden>
      {scale > 0 &&
        [sheena, mimi].map(
          (actor, i) =>
            actor && (
              <div key={actor.who} className="absolute bottom-7 h-0 w-0" style={{ left: `calc(50% + ${model ? 0 : (i - 0.5) * 640 * scale}px)` }}>
                <Body actor={actor} couple={couple} outfit={outfit} expression={faces[actor.who] ?? actor.face ?? (actor.who === "mimi" ? "beam" : "smile")} scale={scale} shadow />
              </div>
            )
        )}
    </div>
  );
}
