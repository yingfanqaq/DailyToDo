import type { CompanionState } from "../../types";
import type { Moment } from "./lines";

/** What to put on when the choice is left to the app: season, holidays and bedtime, from what is owned. */
export function outfitFor(state: CompanionState | null, { hour, month, day }: Pick<Moment, "hour" | "month" | "day">): string {
  if (!state) return "uniform";
  if (state.wearing !== "auto") return state.wearing;
  const wish = [
    (hour >= 22 || hour < 6) && "pajama",
    month === 12 && day >= 20 && day <= 26 && "fawn",
    month === 1 && day <= 7 && "kimono",
    (month === 12 || month <= 2) && "winter",
    hour >= 14 && hour < 17 && "tea"
  ];
  return wish.find((key): key is string => typeof key === "string" && state.outfits.some((o) => o.key === key && o.owned)) ?? "uniform";
}
