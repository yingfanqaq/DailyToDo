import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "../../stores/useAppStore";
import { localClock } from "../../utils/format";
import { DEFAULT_COUPLE, isModel } from "./cast";
import type { Moment } from "./lines";
import { outfitFor } from "./outfits";

/** Which couple is there. */
export const useCouple = () => useAppStore((s) => s.companion?.couple ?? DEFAULT_COUPLE);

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

/** What they are wearing right now; a model only has what she came in. */
export function useOutfit(): string {
  const companion = useAppStore((s) => s.companion);
  const moment = useMoment();
  return isModel(moment.couple) ? "uniform" : outfitFor(companion, moment);
}
