import { useEffect, useRef } from "react";
import { useAppStore } from "../stores/useAppStore";
import { todayYmd } from "../utils/format";

/**
 * Day rollover at the configured day-start hour (default 04:00): opens the new day
 * (the scheduler runs once, stale routine instances expire), then calls `onNewDay`.
 */
export function useDayRollover(onNewDay: () => void) {
  const initialized = useAppStore((s) => s.initialized);
  const todayDate = useAppStore((s) => s.todayDate);
  const timezone = useAppStore((s) => s.settings.timezone);
  const dayStartHour = useAppStore((s) => s.settings.dayStartHour);
  const initDay = useAppStore((s) => s.initDay);
  const after = useRef(onNewDay);
  after.current = onNewDay;
  useEffect(() => {
    if (!initialized) return;
    let pending = false;
    const checkDay = async () => {
      const nowDay = todayYmd(timezone, new Date(), dayStartHour);
      if (pending || !todayDate || nowDay === todayDate) return;
      pending = true;
      try {
        await initDay(nowDay);
        if (useAppStore.getState().todayDate === nowDay) after.current();
      } finally {
        pending = false;
      }
    };
    const timer = window.setInterval(checkDay, 60_000);
    window.addEventListener("focus", checkDay);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", checkDay);
    };
  }, [initialized, timezone, dayStartHour, todayDate, initDay]);
}
