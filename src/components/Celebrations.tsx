import { useEffect } from "react";
import confetti from "canvas-confetti";
import { AnimatePresence, motion } from "framer-motion";
import { useAppStore, type Celebration } from "../stores/useAppStore";
import { formatCoins } from "../utils/format";
import { Pair } from "./duo/Girl";
import { lineBook } from "./duo/lines";
import { useCouple, useOutfit } from "./duo/useOutfit";

const WAGASHI = ["#ffb3c4", "#a9dbb4", "#ffc94a", "#8e7cf0", "#6ec6f2", "#fff8ee"];

const RARITY: Record<string, { label: string; ring: string }> = {
  common: { label: "普通", ring: "border-hairline" },
  rare: { label: "稀有", ring: "border-lavender" },
  legendary: { label: "传说", ring: "border-amberink-fill" }
};

function burst(x: number, y: number, big = false) {
  void confetti({
    particleCount: big ? 160 : 36,
    spread: big ? 100 : 60,
    startVelocity: big ? 45 : 28,
    ticks: big ? 220 : 120,
    scalar: big ? 1 : 0.8,
    origin: { x: x / window.innerWidth, y: y / window.innerHeight },
    colors: WAGASHI,
    shapes: ["circle"],
    disableForReducedMotion: true
  });
}

function CoinFloat({ c }: { c: Extract<Celebration, { kind: "coins" }> }) {
  const drop = useAppStore((s) => s.dropCelebration);
  useEffect(() => {
    burst(c.x, c.y);
    const t = window.setTimeout(() => drop(c.id), 1300);
    return () => window.clearTimeout(t);
  }, [c, drop]);
  return (
    <motion.div
      className="pointer-events-none fixed z-[60] font-round text-lg font-bold text-amberink num"
      style={{ left: c.x - 20, top: c.y - 24 }}
      initial={{ opacity: 0, y: 0, scale: 0.6 }}
      animate={{ opacity: [0, 1, 1, 0], y: -54, scale: 1 }}
      transition={{ duration: 1.2, ease: "easeOut" }}
    >
      +{formatCoins(c.amount)} 🪙
    </motion.div>
  );
}

function AllCoreBanner({ c }: { c: Extract<Celebration, { kind: "allCore" }> }) {
  const drop = useAppStore((s) => s.dropCelebration);
  useEffect(() => {
    burst(window.innerWidth * 0.2, window.innerHeight * 0.7, true);
    burst(window.innerWidth * 0.8, window.innerHeight * 0.7, true);
    const t = window.setTimeout(() => drop(c.id), 3200);
    return () => window.clearTimeout(t);
  }, [c, drop]);
  return (
    <motion.div
      className="pointer-events-none fixed inset-x-0 top-16 z-[60] flex justify-center"
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
    >
      <div className="hero-card flex items-center gap-3 px-6 py-4">
        <span className="text-3xl">🍡</span>
        <div>
          <p className="font-serif text-lg font-bold text-ink">三颗团子串好啦！</p>
          <p className="text-sm text-ink-muted">今天的主线全部完成，剩下的都是赚到的</p>
        </div>
      </div>
    </motion.div>
  );
}

/** The bond went up a level: both girls, and what that opened. */
function BondBanner({ c }: { c: Extract<Celebration, { kind: "bond" }> }) {
  const drop = useAppStore((s) => s.dropCelebration);
  const companion = useAppStore((s) => s.companion);
  const openWardrobe = useAppStore((s) => s.setWardrobeOpen);
  useEffect(() => {
    burst(window.innerWidth / 2, window.innerHeight * 0.35, true);
    const t = window.setTimeout(() => drop(c.id), 6000);
    return () => window.clearTimeout(t);
  }, [c, drop]);
  const outfit = useOutfit();
  const couple = useCouple();
  const lines = lineBook(couple).filter((b) => b.level === c.level).length;
  const clothes = companion?.outfits.filter((o) => o.level === c.level && !o.owned).map((o) => `「${o.name}」`) ?? [];
  const opened = [lines > 0 && `${lines} 段新台词`, clothes.length > 0 && `${clothes.join("")}可以买了`].filter(Boolean).join("，");
  return (
    <motion.div
      className="pointer-events-none fixed inset-x-0 top-[36%] z-[60] flex justify-center px-4"
      initial={{ opacity: 0, y: -24, scale: 0.92 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ type: "spring", stiffness: 320, damping: 20 }}
    >
      <button
        type="button"
        onClick={() => {
          drop(c.id);
          openWardrobe(true);
        }}
        className="hero-card pointer-events-auto flex items-center gap-4 py-3 pl-4 pr-6 text-left"
      >
        <Pair couple={couple} outfit={outfit} faces={{ sheena: "soft", mimi: "joy" }} className="w-32 shrink-0" />
        <span>
          <span className="block font-serif text-lg font-bold text-ink">
            羁绊升到 <span className="text-terracotta">Lv.{c.level}</span>
          </span>
          {opened && <span className="mt-0.5 block text-sm text-ink-muted">解锁了{opened}</span>}
        </span>
      </button>
    </motion.div>
  );
}

function StickerDrop({ c }: { c: Extract<Celebration, { kind: "sticker" }> }) {
  const drop = useAppStore((s) => s.dropCelebration);
  const openBook = useAppStore((s) => s.setStickerBookOpen);
  const r = RARITY[c.sticker.rarity] ?? RARITY.common;
  useEffect(() => {
    if (c.sticker.rarity !== "common") burst(window.innerWidth / 2, window.innerHeight / 2, c.sticker.rarity === "legendary");
  }, [c]);
  return (
    <motion.div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30 p-6 backdrop-blur-[2px]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={() => drop(c.id)}
    >
      <motion.div
        className="hero-card w-72 px-6 py-6 text-center"
        initial={{ scale: 0.7, rotate: -6 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: "spring", stiffness: 260, damping: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm text-ink-muted">掉落了一张贴纸</p>
        <motion.div
          className={`mx-auto my-4 flex h-28 w-28 items-center justify-center rounded-full border-4 bg-subtle text-6xl ${r.ring}`}
          initial={{ rotateY: 180 }}
          animate={{ rotateY: 0 }}
          transition={{ duration: 0.7 }}
        >
          {c.sticker.emoji}
        </motion.div>
        <p className="font-serif text-xl font-bold text-ink">{c.sticker.name}</p>
        <p className="mt-1 text-xs text-ink-muted">
          {r.label}
          {c.sticker.reason ? `｜${c.sticker.reason}` : ""}
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <button
            type="button"
            onClick={() => drop(c.id)}
            className="rounded-full bg-sage px-5 py-2 text-sm font-semibold text-white shadow-pop hover:brightness-105"
          >
            收下
          </button>
          <button
            type="button"
            onClick={() => {
              drop(c.id);
              openBook(true);
            }}
            className="rounded-full px-4 py-2 text-sm text-ink-muted hover:bg-subtle"
          >
            打开贴纸册
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

export function CelebrationLayer() {
  const celebrations = useAppStore((s) => s.celebrations);
  const sticker = celebrations.find((c) => c.kind === "sticker") as Extract<Celebration, { kind: "sticker" }> | undefined;
  return (
    <>
      {celebrations
        .filter((c): c is Extract<Celebration, { kind: "coins" }> => c.kind === "coins")
        .map((c) => (
          <CoinFloat key={c.id} c={c} />
        ))}
      <AnimatePresence>
        {celebrations
          .filter((c): c is Extract<Celebration, { kind: "allCore" }> => c.kind === "allCore")
          .slice(0, 1)
          .map((c) => (
            <AllCoreBanner key={c.id} c={c} />
          ))}
      </AnimatePresence>
      <AnimatePresence>
        {celebrations
          .filter((c): c is Extract<Celebration, { kind: "bond" }> => c.kind === "bond")
          .slice(0, 1)
          .map((c) => (
            <BondBanner key={c.id} c={c} />
          ))}
      </AnimatePresence>
      <AnimatePresence>{sticker && <StickerDrop key={sticker.id} c={sticker} />}</AnimatePresence>
    </>
  );
}
