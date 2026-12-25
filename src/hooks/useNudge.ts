import { useCallback, useEffect, useMemo, useState } from "react";
import { timerElapsedMs, useAppStore } from "../stores/useAppStore";
import { localClock } from "../utils/format";
import { type Nudge, nudges } from "../utils/nudges";

const DISMISSED_KEY = "dailytodo.dismissedNudges";

function loadDismissed(): string[] {
  try {
    return JSON.parse(window.localStorage.getItem(DISMISSED_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

/** The one thing worth bringing up now, re-checked every minute. */
export function useNudge(): { nudge: Nudge | null; dismiss: (id: string) => void } {
  const bundle = useAppStore((s) => s.dayBundle);
  const portrait = useAppStore((s) => s.portrait);
  const health = useAppStore((s) => s.routineHealth);
  const forecasts = useAppStore((s) => s.forecasts);
  const timer = useAppStore((s) => s.timer);
  const canAsk = useAppStore((s) => Boolean(s.aiConfig.apiKey.trim()));
  const timezone = useAppStore((s) => s.settings.timezone);
  const dayStartHour = useAppStore((s) => s.settings.dayStartHour);
  const [now, setNow] = useState(Date.now());
  const [dismissed, setDismissed] = useState(loadDismissed);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    // Dismissed in the app's other window: gone here too.
    const onStorage = (e: StorageEvent) => {
      if (e.key === DISMISSED_KEY) setDismissed(loadDismissed());
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const nudge = useMemo(() => {
    if (!bundle) return null;
    const clock = Number(localClock(timezone, new Date(now)).slice(11, 13));
    const running = timer && timer.startedAt > 0;
    const all = nudges({
      bundle,
      portrait,
      health,
      forecasts,
      canAsk,
      hour: clock < dayStartHour ? clock + 24 : clock,
      timing: running ? { title: timer.title, minutes: Math.floor(timerElapsedMs(timer, now) / 60_000) } : null
    });
    return all.find((n) => !dismissed.includes(n.id)) ?? null;
  }, [bundle, portrait, health, forecasts, canAsk, timer, timezone, dayStartHour, now, dismissed]);

  const dismiss = useCallback((id: string) => {
    setDismissed((prev) => {
      const next = [...prev.filter((x) => x !== id), id].slice(-40);
      try {
        window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
      } catch {
        // storage unavailable: it may come up again after a reload
      }
      return next;
    });
  }, []);

  return { nudge, dismiss };
}
