import { X } from "lucide-react";
import { useAppStore } from "../stores/useAppStore";

/** Mirrors the backend catalog (domain/surprise.rs) so locked stickers show as silhouettes. */
export const STICKER_CATALOG: Array<{ key: string; emoji: string; name: string; rarity: string }> = [
  { key: "dango", emoji: "🍡", name: "三色团子", rarity: "common" },
  { key: "onigiri", emoji: "🍙", name: "饭团", rarity: "common" },
  { key: "matcha", emoji: "🍵", name: "抹茶拿铁", rarity: "common" },
  { key: "sprout", emoji: "🌱", name: "新芽", rarity: "common" },
  { key: "mikan", emoji: "🍊", name: "小橘子", rarity: "common" },
  { key: "boba", emoji: "🧋", name: "珍珠奶茶", rarity: "common" },
  { key: "strawberry", emoji: "🍓", name: "草莓", rarity: "common" },
  { key: "chick", emoji: "🐣", name: "破壳小鸡", rarity: "common" },
  { key: "cookie", emoji: "🍪", name: "曲奇", rarity: "common" },
  { key: "daisy", emoji: "🌼", name: "小雏菊", rarity: "common" },
  { key: "bubble", emoji: "🫧", name: "泡泡", rarity: "common" },
  { key: "cloud", emoji: "☁️", name: "软软云朵", rarity: "common" },
  { key: "sakura", emoji: "🌸", name: "樱花雨", rarity: "rare" },
  { key: "furin", emoji: "🎐", name: "夏日风铃", rarity: "rare" },
  { key: "fox", emoji: "🦊", name: "小狐狸", rarity: "rare" },
  { key: "whale", emoji: "🐳", name: "蓝鲸", rarity: "rare" },
  { key: "planet", emoji: "🪐", name: "小行星", rarity: "rare" },
  { key: "cake", emoji: "🍰", name: "草莓蛋糕", rarity: "rare" },
  { key: "owl", emoji: "🦉", name: "夜猫子", rarity: "rare" },
  { key: "books", emoji: "📚", name: "书山有路", rarity: "rare" },
  { key: "rainbow", emoji: "🌈", name: "双彩虹", rarity: "legendary" },
  { key: "dragon", emoji: "🐉", name: "青龙", rarity: "legendary" },
  { key: "galaxy", emoji: "🌌", name: "银河", rarity: "legendary" },
  { key: "crown", emoji: "👑", name: "学霸王冠", rarity: "legendary" }
];

const RARITY_STYLE: Record<string, string> = {
  common: "border-hairline",
  rare: "border-lavender/60 bg-lavender-soft/40",
  legendary: "border-amberink-fill bg-amberink-soft/50"
};

export function StickerBook() {
  const { stickerBookOpen, setStickerBookOpen, stickers } = useAppStore();
  if (!stickerBookOpen) return null;
  const counts = new Map<string, number>();
  for (const s of stickers) counts.set(s.stickerKey, (counts.get(s.stickerKey) ?? 0) + 1);
  const owned = STICKER_CATALOG.filter((c) => counts.has(c.key)).length;
  return (
    <div className="pt-safe pb-safe fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-3 sm:p-6" onClick={() => setStickerBookOpen(false)}>
      <div className="hero-card max-h-[86dvh] w-full max-w-xl overflow-y-auto p-4 sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 className="font-serif text-xl font-bold text-ink">贴纸册</h2>
            <p className="text-sm text-ink-muted">
              集齐 {owned}/{STICKER_CATALOG.length}。完成任务会随机掉落，主线全部完成一定会掉一张。
            </p>
          </div>
          <button type="button" aria-label="关闭" onClick={() => setStickerBookOpen(false)} className="rounded-full p-2 text-ink-muted hover:bg-subtle">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid grid-cols-4 gap-3 sm:grid-cols-6">
          {STICKER_CATALOG.map((c) => {
            const n = counts.get(c.key) ?? 0;
            return (
              <div
                key={c.key}
                title={n > 0 ? `${c.name} ×${n}` : "还没遇到"}
                className={`relative flex aspect-square flex-col items-center justify-center rounded-2xl border-2 ${n > 0 ? RARITY_STYLE[c.rarity] : "border-dashed border-hairline"}`}
              >
                <span className={`text-3xl ${n > 0 ? "" : "opacity-20 grayscale"}`}>{c.emoji}</span>
                <span className="mt-1 text-[10px] text-ink-muted">{n > 0 ? c.name : "？？？"}</span>
                {n > 1 && (
                  <span className="absolute -right-1 -top-1 rounded-full bg-terracotta px-1.5 font-round text-[10px] font-bold text-white num">×{n}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
