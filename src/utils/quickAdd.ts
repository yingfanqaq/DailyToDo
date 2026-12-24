import type { Section } from "../types";

export interface QuickAdd {
  title: string;
  /** null: use the section's default. */
  estMinutes: number | null;
  section: Section | null;
  core: boolean;
  tomorrow: boolean;
}

const DURATION = /(^|[^A-Za-z0-9.])(\d+(?:\.\d+)?)\s*(个?小时|h(?:ours?)?|分钟?|m(?:ins?)?)(?![A-Za-z])/i;
const HALF_HOUR = /半个?小时/;

/**
 * Reads "+ 读 Mip-NeRF 45分钟 #科研 !" as a task, so adding one needs no model call.
 * Returns null for anything that doesn't start with a plus sign.
 */
export function parseQuickAdd(input: string, sections: Section[]): QuickAdd | null {
  if (!/^\s*[+＋]/.test(input)) return null;
  let rest = input.replace(/^\s*[+＋]\s*/, "");
  let section: Section | null = null;
  rest = rest.replace(/#(\S+)/, (whole, tag: string) => {
    const t = tag.toLowerCase();
    section = sections.find((s) => s.name.toLowerCase() === t) ?? sections.find((s) => s.name.toLowerCase().includes(t)) ?? null;
    return section ? " " : whole;
  });

  let minutes = 0;
  for (let m = DURATION.exec(rest); m; m = DURATION.exec(rest)) {
    minutes += Number(m[2]) * (/小时|^h/i.test(m[3]) ? 60 : 1);
    rest = `${rest.slice(0, m.index)}${m[1]} ${rest.slice(m.index + m[0].length)}`;
  }
  if (HALF_HOUR.test(rest)) {
    minutes += 30;
    rest = rest.replace(HALF_HOUR, " ");
  }

  const tomorrow = /(^|\s)明天(?=\s|$)/.test(rest);
  if (tomorrow) rest = rest.replace(/(^|\s)明天(?=\s|$)/, " ");
  const core = /(^|\s)[!！](?=\s|$)/.test(rest);
  if (core) rest = rest.replace(/(^|\s)[!！](?=\s|$)/, " ");

  const estMinutes = minutes > 0 ? Math.min(1440, Math.max(1, Math.round(minutes))) : null;
  return { title: rest.replace(/\s+/g, " ").trim(), estMinutes, section, core, tomorrow };
}
