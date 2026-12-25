import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "../../stores/useAppStore";
import { localClock } from "../../utils/format";
import { isPetWindow } from "../../features/pet/petWindow";
import { DEFAULT_COUPLE, type Figure, figureOf, isSolo } from "./cast";
import type { Moment } from "./lines";
import { outfitFor } from "./outfits";

/** The setting that says whether someone is built or drawn in a window: one for 鹿乃, one for all couples. */
export const figureSetting = (couple: string, place: "home" | "pet" = isPetWindow() ? "pet" : "home") => (isSolo(couple) ? `${place}Figure` : `${place}PairFigure`) as "homeFigure" | "petFigure" | "homePairFigure" | "petPairFigure";
/** Which figure of someone belongs into this window. */
export const useFigure = (couple: string): Figure => useAppStore((s) => s.settings[figureSetting(couple)] ?? "3d");

/** For lists: anyone's key, as they look in this window. */
export function useLook(): (couple: string) => string {
  const settings = useAppStore((s) => s.settings);
  return (couple) => figureOf(couple, settings[figureSetting(couple)] ?? "3d");
}

/** Which couple is there, as they look in this window. */
export function useCouple(): string {
  const couple = useAppStore((s) => s.companion?.couple ?? DEFAULT_COUPLE);
  return figureOf(couple, useFigure(couple));
}

/** Local time, who is there and bond level, as far as what they say and wear depends on them. */
export function useMoment(): Moment {
  const timezone = useAppStore((s) => s.settings.timezone);
  const level = useAppStore((s) => s.companion?.bondLevel ?? 1);
  const couple = useCouple();
  const [clock, setClock] = useState(() => localClock(timezone).slice(0, 13));
  useEffect(() => {
    const tick = () => setClock(localClock(timezone).slice(0, 13));
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, [timezone]);
  return useMemo(() => ({ hour: Number(clock.slice(11, 13)), month: Number(clock.slice(5, 7)), day: Number(clock.slice(8, 10)), level, couple }), [clock, level, couple]);
}

/** What they are wearing right now; 鹿乃 only has what she came in. */
export function useOutfit(): string {
  const companion = useAppStore((s) => s.companion);
  const moment = useMoment();
  return isSolo(moment.couple) ? "uniform" : outfitFor(companion, moment);
}
