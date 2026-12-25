import type { RoutineForecast } from "../types";

/** "3月26日" */
function monthDay(ymd: string): string {
  return `${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8, 10))}日`;
}

/** A few words for the routine's row: when it will be finished. */
export function forecastBadge(f: RoutineForecast, today: string): string {
  if (!f.finish) return "按现在的速度学不完";
  const year = f.finish.slice(0, 4) !== today.slice(0, 4) && Date.parse(f.finish) - Date.parse(today) > 300 * 86_400_000;
  const day = `${year ? `${f.finish.slice(0, 4)}年` : ""}${monthDay(f.finish)}`;
  return f.known ? `照现在的速度 ${day}学完` : `每次都做的话 ${day}学完`;
}

/** What is wrong with a course that will be late. */
export function forecastHeadline(f: RoutineForecast): string {
  const target = f.target ? monthDay(f.target) : "";
  const pace = f.known ? `最近该做 ${f.slots} 次，学完 ${f.units} 节` : "就算每次都做";
  return `「${f.title}」${pace}，到 ${target}还会差 ${f.unfinished} 节`;
}

/** Asks the companion to propose one way out; nothing changes before the user agrees. */
export function forecastRequest(f: RoutineForecast, option?: string): string {
  const wish = option ? `我想这样调：${option}。` : `可选的办法：${f.options.join("；")}。`;
  return `${forecastHeadline(f)}（一共剩 ${f.left} 节）。${wish}帮我看看会挤掉什么，给一个推荐做法，我同意了再改。`;
}
