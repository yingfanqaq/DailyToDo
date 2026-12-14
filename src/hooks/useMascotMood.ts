import { useEffect, useState } from "react";
import { useAppStore } from "../stores/useAppStore";
import type { MascotMood } from "../types";
import { localClock } from "../utils/format";

/** The mascot's current face: agent work > recent reaction > time of day > morning brief. */
export function useMascotMood(): MascotMood {
  const agentRunning = useAppStore((s) => s.agentRunning);
  const timezone = useAppStore((s) => s.settings.timezone);
  const moodPulse = useAppStore((s) => s.moodPulse);
  const briefMood = useAppStore((s) => s.dayBundle?.brief?.mood);
  const timer = useAppStore((s) => s.timer);
  const [, force] = useState(0);
  useEffect(() => {
    if (!moodPulse) return;
    const left = moodPulse.until - Date.now();
    if (left <= 0) return;
    const t = window.setTimeout(() => force((n) => n + 1), left + 30);
    return () => window.clearTimeout(t);
  }, [moodPulse]);
  if (agentRunning) return "thinking";
  if (moodPulse && moodPulse.until > Date.now()) return moodPulse.mood;
  if (timer && timer.startedAt > 0) return "focused";
  const h = Number(localClock(timezone).slice(11, 13));
  if (h >= 0 && h < 6) return "sleepy";
  const m = (briefMood ?? "happy") as MascotMood;
  return m === "celebrate" ? "happy" : m;
}
