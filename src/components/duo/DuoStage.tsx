import { type ReactNode, useEffect, useRef, useState } from "react";
import { Music, Shirt } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useMascotMood } from "../../hooks/useMascotMood";
import { useAppStore } from "../../stores/useAppStore";
import { baseOf, isModel } from "./cast";
import { DuoScene, type Trigger } from "./DuoScene";
import { useFigureSwitch } from "./FigureSwitch";
import type { Cue, Line } from "./lines";
import { useMoment, useOutfit } from "./useOutfit";

/** The girls' window wired to the app: mood, time, outfit, and buttons for music and the wardrobe. */
export function DuoStage({ onSay, className = "" }: { onSay: (line: Line | null) => void; className?: string }) {
  const mood = useMascotMood();
  const moment = useMoment();
  const companion = useAppStore((s) => s.companion);
  const query = useAppStore((s) => s.settings.musicQuery.trim());
  const patCompanion = useAppStore((s) => s.patCompanion);
  const wardrobeOpen = useAppStore((s) => s.wardrobeOpen);
  const setWardrobeOpen = useAppStore((s) => s.setWardrobeOpen);
  const doneCount = useAppStore((s) => s.dayBundle?.tasks.filter((t) => t.status === "done").length ?? 0);
  const planDate = useAppStore((s) => s.dayBundle?.planDate);
  const outfit = useOutfit();
  const figure = useFigureSwitch();

  const [trigger, setTrigger] = useState<Trigger>({ n: 0, cue: "talk" });
  const fire = (cue: Cue) => setTrigger((t) => ({ n: t.n + 1, cue }));

  // One reaction at a time: a new outfit or level says more than one more finished task.
  const { couple, level } = moment;
  const seen = useRef({ couple, outfit, level, doneCount, planDate });
  useEffect(() => {
    const before = seen.current;
    seen.current = { couple, outfit, level, doneCount, planDate };
    if (couple !== before.couple) fire(baseOf(couple) !== baseOf(before.couple) ? "welcome" : isModel(couple) ? "round" : "flat");
    else if (level > before.level && before.level > 1) fire("levelUp");
    else if (outfit !== before.outfit && companion) fire("outfit");
    else if (doneCount > before.doneCount && planDate === before.planDate) fire("done");
  }, [couple, outfit, level, doneCount, planDate, companion]);

  const listen = () => {
    fire("song");
    const url = `https://search.bilibili.com/all?keyword=${encodeURIComponent(query)}`;
    if ("__TAURI_INTERNALS__" in window) {
      void openUrl(url).catch(() => useAppStore.getState().pushToast({ tone: "error", message: "没能打开浏览器" }));
    } else window.open(url, "_blank", "noopener");
  };

  return (
    <div className={`relative ${className}`}>
      {wardrobeOpen ? (
        <div className="duo-scene bg-subtle/40" aria-hidden />
      ) : (
        <DuoScene mood={mood} moment={moment} outfit={outfit} trigger={trigger} onSay={onSay} onPat={() => void patCompanion()} />
      )}
      <div className="absolute right-2 top-2 flex flex-col gap-1.5">
        <SceneButton label="打开衣橱" onClick={() => setWardrobeOpen(true)}>
          <Shirt className="h-3.5 w-3.5" />
        </SceneButton>
        {figure && (
          <SceneButton label={`换成 ${figure.other.toUpperCase()} 形象`} onClick={() => figure.change(figure.other)}>
            <span className="font-round text-[10px] font-bold">{figure.other.toUpperCase()}</span>
          </SceneButton>
        )}
        {query && (
          <SceneButton label={`一起听「${query}」`} onClick={listen}>
            <Music className="h-3.5 w-3.5" />
          </SceneButton>
        )}
      </div>
      {companion && (
        <button
          type="button"
          onClick={() => setWardrobeOpen(true)}
          title={`羁绊 Lv.${companion.bondLevel}`}
          className="absolute left-2 top-2 rounded-full bg-surface/80 px-2 py-0.5 font-round text-[11px] font-bold text-terracotta shadow-pop transition hover:scale-105"
        >
          ♥ {companion.bondLevel}
        </button>
      )}
    </div>
  );
}

function SceneButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex h-7 w-7 items-center justify-center rounded-full bg-surface/80 text-lavender shadow-pop transition hover:scale-110 active:scale-90"
    >
      {children}
    </button>
  );
}
