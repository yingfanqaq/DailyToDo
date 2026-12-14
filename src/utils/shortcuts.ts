export const SHORTCUT_LABELS: Record<string, string> = {
  toggle_overlay: "切换桌角悬浮手账卡",
  quick_capture: "全局呼出随手速记 / 习惯快录",
  focus_app: "呼出主窗口",
  toggle_md_mode: "切换「手账卡片 / Markdown 编辑」",
  open_today: "前往今日手账",
  open_plan: "前往蓝图",
  open_agent: "前往团子",
  open_review: "前往复习",
  open_habits: "前往习惯与商城",
  open_notes: "前往速记与回顾",
  open_insights: "前往成就与节奏"
};

export function normalizeGlobalAccelerator(input: string): string {
  return input
    .split("+")
    .map((t) => t.trim())
    .filter(Boolean)
    .map((token) => {
      const lower = token.toLowerCase();
      if (lower === "cmd" || lower === "command") return "Command";
      if (lower === "ctrl" || lower === "control") return "Control";
      if (lower === "option" || lower === "alt") return "Alt";
      if (lower === "shift") return "Shift";
      if (lower === "esc") return "Escape";
      return token.length === 1 ? token.toUpperCase() : token;
    })
    .join("+");
}

export function shortcutMatches(event: KeyboardEvent, accelerator: string): boolean {
  const tokens = accelerator
    .split("+")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  const expects = { meta: false, ctrl: false, alt: false, shift: false, key: "" };
  for (const token of tokens) {
    if (token === "cmd" || token === "command" || token === "meta") expects.meta = true;
    else if (token === "ctrl" || token === "control") expects.ctrl = true;
    else if (token === "option" || token === "alt") expects.alt = true;
    else if (token === "shift") expects.shift = true;
    else expects.key = token;
  }

  if (!expects.key) return false;
  const pressed = event.key.toLowerCase() === " " ? "space" : event.key.toLowerCase();
  const expected = expects.key === "return" ? "enter" : expects.key;
  return (
    pressed === expected &&
    event.metaKey === expects.meta &&
    event.ctrlKey === expects.ctrl &&
    event.altKey === expects.alt &&
    event.shiftKey === expects.shift
  );
}
