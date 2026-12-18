import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { localClock } from "../utils/format";

export interface TimezoneOption {
  value: string;
  label: string;
  short: string;
}

export const TIMEZONE_OPTIONS: TimezoneOption[] = [
  { value: "Asia/Shanghai", label: "中国标准时间 (Asia/Shanghai · UTC+8)", short: "北京" },
  { value: "Asia/Tokyo", label: "日本标准时间 (Asia/Tokyo · UTC+9)", short: "东京" },
  { value: "Asia/Hong_Kong", label: "香港时间 (Asia/Hong_Kong · UTC+8)", short: "香港" },
  { value: "Asia/Singapore", label: "新加坡时间 (Asia/Singapore · UTC+8)", short: "新加坡" },
  { value: "America/Los_Angeles", label: "美西时间 (America/Los_Angeles)", short: "美西" },
  { value: "America/New_York", label: "美东时间 (America/New_York)", short: "美东" },
  { value: "America/Chicago", label: "美中时间 (America/Chicago)", short: "美中" },
  { value: "Europe/London", label: "伦敦时间 (Europe/London)", short: "伦敦" },
  { value: "Europe/Berlin", label: "中欧时间 (Europe/Berlin)", short: "中欧" },
  { value: "Australia/Sydney", label: "悉尼时间 (Australia/Sydney)", short: "悉尼" },
  { value: "UTC", label: "协调世界时 (UTC)", short: "UTC" }
];

export function timezoneShortLabel(tz?: string): string {
  if (!tz || tz === "system") return "本机";
  const found = TIMEZONE_OPTIONS.find((o) => o.value === tz);
  if (found) return found.short;
  const city = tz.split("/").pop();
  return city ? city.replace(/_/g, " ") : tz;
}

interface LiveClockProps {
  timezone?: string;
  compact?: boolean;
  onClick?: () => void;
  className?: string;
}

export function LiveClock({ timezone, compact = false, onClick, className = "" }: LiveClockProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  const stamp = localClock(timezone, now); // "YYYY-MM-DD HH:mm"
  const datePart = stamp.slice(5, 10); // "MM-DD"
  const timePart = stamp.slice(11, 16); // "HH:mm"
  const tzLabel = timezoneShortLabel(timezone);

  if (compact) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={`当前时区：${timezone || "本机"}（点击去设置修改）`}
        className={`inline-flex items-center gap-1.5 rounded-full border border-hairline bg-canvas/85 px-2.5 py-1 text-xs text-ink-muted hover:border-sage/50 hover:text-ink num ${className}`}
      >
        <Clock className="h-3.5 w-3.5 text-sage" />
        <span className="font-round font-semibold text-ink">{timePart}</span>
        <span className="text-[10px] opacity-80">{tzLabel}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      title={`当前时区：${timezone || "本机"}（点击去设置修改）`}
      className={`flex w-full items-center justify-between rounded-row border border-hairline bg-canvas/80 px-3 py-1.5 text-xs text-ink-muted transition-colors hover:border-sage/50 hover:text-ink ${className}`}
    >
      <span className="inline-flex items-center gap-1.5">
        <Clock className="h-3.5 w-3.5 text-sage" />
        <span className="font-round text-sm font-bold text-ink num">{timePart}</span>
      </span>
      <span className="text-[11px] num">
        {datePart} · {tzLabel}
      </span>
    </button>
  );
}
