import { useAppStore } from "../../stores/useAppStore";
import { dataClient } from "../../api/tauriTransport";
import { playSfx } from "../../utils/sfx";
import { DEFAULT_COUPLE, type Figure, hasTwin } from "./cast";
import { figureSetting, useFigure } from "./useOutfit";

/** Which figure of someone (whoever is there) stands in this window, and how to get the other one; null if there is no other. */
export function useFigureSwitch(someone?: string): { figure: Figure; other: Figure; change: (to: Figure) => void } | null {
  const here = useAppStore((s) => s.companion?.couple ?? DEFAULT_COUPLE);
  const couple = someone ?? here;
  const figure = useFigure(couple);
  const mochi = useAppStore((s) => s.settings.companionStyle === "mochi");
  if (mochi || !hasTwin(couple)) return null;
  const setting = figureSetting(couple);
  const change = (to: Figure) => {
    const { settings, setSettings, pushToast } = useAppStore.getState();
    if (settings[setting] === to) return;
    const next = { ...settings, [setting]: to };
    playSfx("tap");
    setSettings(next);
    void dataClient.saveSettings(next).catch(() => pushToast({ tone: "error", message: "没能记住这次切换" }));
  };
  return { figure, other: figure === "3d" ? "2d" : "3d", change };
}

/** 2D or 3D, side by side. */
export function FigureSwitch({ couple, className = "" }: { couple: string; className?: string }) {
  const it = useFigureSwitch(couple);
  if (!it) return null;
  return (
    <div role="group" aria-label="2D 或 3D 形象" className={`flex rounded-full bg-surface/85 p-0.5 font-round text-[11px] font-bold shadow-pop ${className}`}>
      {(["2d", "3d"] as const).map((f) => (
        <button key={f} type="button" aria-pressed={it.figure === f} onClick={() => it.change(f)} className={`rounded-full px-2.5 py-0.5 transition ${it.figure === f ? "bg-terracotta text-white" : "text-ink-muted hover:text-ink"}`}>
          {f.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
