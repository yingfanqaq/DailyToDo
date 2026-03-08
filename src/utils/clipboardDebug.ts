export type ClipboardDebugLevel = "info" | "warn" | "error";

export type ClipboardDebugEntry = {
  id: number;
  ts: string;
  source: string;
  event: string;
  level: ClipboardDebugLevel;
  details: unknown;
};

const MAX_LOGS = 300;
let nextId = 1;
const logs: ClipboardDebugEntry[] = [];
const listeners = new Set<(entries: ClipboardDebugEntry[]) => void>();

function summarizeString(value: string): string {
  if (value.startsWith("data:image/")) {
    const comma = value.indexOf(",");
    const header = comma >= 0 ? value.slice(0, comma + 1) : value.slice(0, 64);
    const payloadLength = Math.max(0, value.length - header.length);
    return `${header}[base64:${payloadLength} chars]`;
  }
  if (value.length > 240) {
    return `${value.slice(0, 240)}...[+${value.length - 240} chars]`;
  }
  return value;
}

function sanitize(value: unknown, depth = 0): unknown {
  if (value == null) return value;
  if (depth > 3) return "[max-depth]";

  if (typeof value === "string") {
    return summarizeString(value);
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.slice(0, 12).map((item) => sanitize(item, depth + 1));
  }

  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(obj)) {
      out[key] = sanitize(val, depth + 1);
    }
    return out;
  }

  return String(value);
}

function emit() {
  const snapshot = [...logs];
  for (const listener of listeners) {
    listener(snapshot);
  }
}

export function logClipboardDebug(
  source: string,
  event: string,
  details: unknown = {},
  level: ClipboardDebugLevel = "info"
) {
  const entry: ClipboardDebugEntry = {
    id: nextId,
    ts: new Date().toISOString(),
    source,
    event,
    level,
    details: sanitize(details)
  };
  nextId += 1;
  logs.push(entry);
  if (logs.length > MAX_LOGS) {
    logs.shift();
  }

  const prefix = `[CLIPDBG #${entry.id}] ${entry.ts} ${entry.source}.${entry.event}`;
  if (level === "error") {
    console.error(prefix, entry.details);
  } else if (level === "warn") {
    console.warn(prefix, entry.details);
  } else {
    console.info(prefix, entry.details);
  }

  emit();
}

export function subscribeClipboardDebug(listener: (entries: ClipboardDebugEntry[]) => void) {
  listeners.add(listener);
  listener([...logs]);
  return () => {
    listeners.delete(listener);
  };
}

export function clearClipboardDebugLogs() {
  logs.length = 0;
  emit();
}

export function formatClipboardDebugLogs(entries: ClipboardDebugEntry[]): string {
  if (entries.length === 0) return "暂无复制调试日志。";
  return entries
    .map((entry) => {
      const details = typeof entry.details === "string"
        ? entry.details
        : JSON.stringify(entry.details);
      return `[${entry.id}] ${entry.ts} ${entry.source}.${entry.event} (${entry.level}) ${details}`;
    })
    .join("\n");
}

