import { Shirt } from "lucide-react";
import { MOOD_FACES, Pair } from "../../components/duo/Girl";
import { coupleName, isModel } from "../../components/duo/cast";
import { useCouple, useOutfit } from "../../components/duo/useOutfit";
import { PaperCard } from "../../components/PaperUI";
import { useAppStore } from "../../stores/useAppStore";
import { formatCoins } from "../../utils/format";

/** The way into the wardrobe from the shop, with the next outfit to look forward to. */
export function WardrobeCard() {
  const companion = useAppStore((s) => s.companion);
  const mochiOnly = useAppStore((s) => s.settings.companionStyle === "mochi");
  const setOpen = useAppStore((s) => s.setWardrobeOpen);
  const outfit = useOutfit();
  const couple = useCouple();
  if (!companion || mochiOnly) return null;
  const next = companion.outfits.find((o) => !o.owned);
  const met = companion.couples.filter((c) => c.owned).length;
  const owned = companion.outfits.filter((o) => o.owned).length;
  return (
    <PaperCard className="flex items-center gap-4">
      <Pair couple={couple} outfit={outfit} faces={MOOD_FACES.happy} className="w-36 shrink-0" />
      <div className="min-w-0 flex-1">
        <h3 className="font-serif text-base font-semibold text-ink">{coupleName(couple)}的衣橱</h3>
        <p className="mt-0.5 text-xs text-ink-muted num">
          羁绊 Lv.{companion.bondLevel}｜{isModel(couple) ? `认识了 ${met} / ${companion.couples.length} 组角色` : `${owned} / ${companion.outfits.length} 套`}
        </p>
        {next && !isModel(couple) && (
          <p className="mt-1 text-xs text-ink-muted num">
            下一套：{next.name}（{companion.bondLevel < next.level ? `羁绊 Lv.${next.level}` : `🪙 ${formatCoins(next.cost)}`}）
          </p>
        )}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-terracotta px-3.5 py-1.5 text-xs font-semibold text-white shadow-pop transition hover:brightness-105 active:scale-95"
        >
          <Shirt className="h-3.5 w-3.5" />
          去看看
        </button>
      </div>
    </PaperCard>
  );
}
