import { useRef } from "react";
import { motion } from "framer-motion";
import type { MascotMood } from "../types";
import { useAppStore } from "../stores/useAppStore";
import { useGaze } from "./duo/gaze";
import { Portrait } from "./duo/Girl";
import { useCouple, useOutfit } from "./duo/useOutfit";

/**
 * Whoever keeps the user company, small: the couple of the day, or the mochi if the settings say so.
 * Mood changes the face; "celebrate" makes them hop.
 */
export function Mascot({ mood = "happy", size = 96, className = "" }: { mood?: MascotMood | string; size?: number; className?: string }) {
  const m = (["happy", "focused", "worried", "sleepy", "celebrate", "thinking"].includes(mood) ? mood : "happy") as MascotMood;
  const mochi = useAppStore((s) => s.settings.companionStyle === "mochi");
  const outfit = useOutfit();
  const couple = useCouple();
  return (
    <motion.div
      className={`relative inline-block ${className}`}
      style={{ width: size, height: size }}
      animate={m === "celebrate" ? { y: [0, -14, 0, -8, 0] } : { y: 0 }}
      transition={m === "celebrate" ? { duration: 1.1, repeat: 1, ease: "easeOut" } : { duration: 0.2 }}
      aria-hidden
    >
      {mochi ? <Mochi mood={m} size={size} /> : <Portrait mood={m} couple={couple} outfit={outfit} size={size} />}
      {m === "sleepy" && (
        <span className="mochi-zzz pointer-events-none absolute right-0 top-1 font-round text-sm font-bold text-lavender">z</span>
      )}
      {m === "thinking" && (
        <span className="pointer-events-none absolute -right-1 top-2 rounded-full bg-surface px-1.5 font-round text-xs font-bold text-ink-muted shadow-pop">…</span>
      )}
    </motion.div>
  );
}

/** 团子 — a round mochi with a matcha sprout. Original character drawn in SVG. */
function Mochi({ mood, size }: { mood: MascotMood; size: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useGaze(ref);
  // The body stays light in the dark theme, so the lines have to stay dark.
  const ink = "#3b2a3f";
  return (
    <svg ref={ref} viewBox="0 0 120 120" width={size} height={size}>
      <ellipse cx="60" cy="110" rx="32" ry="4.5" fill="rgb(var(--shadow-color) / 0.12)" />
      <g className="mochi-breathe">
        {/* sprout */}
        <g className="mochi-sprout">
          <path d="M60 33 C60 26 60 22 61 16" stroke="#4f9a5f" strokeWidth="3" fill="none" strokeLinecap="round" />
          <path d="M61 18 C52 10 44 13 44 18 C49 22 56 21 61 18 Z" fill="#7cc88a" stroke="#4f9a5f" strokeWidth="2" strokeLinejoin="round" />
          <path d="M61 17 C68 7 78 9 79 14 C74 19 67 20 61 17 Z" fill="#9ad8a5" stroke="#4f9a5f" strokeWidth="2" strokeLinejoin="round" />
        </g>
        {/* body */}
        <path
          d="M60 31 C94 31 108 58 104.5 81 C101.5 100 85 107 60 107 C35 107 18.5 100 15.5 81 C12 58 26 31 60 31 Z"
          fill="var(--mochi-body)"
          stroke={ink}
          strokeOpacity="0.85"
          strokeWidth="2.6"
        />
        <path d="M26 92 C36 102 84 102 94 92 C88 101 74 104 60 104 C46 104 32 101 26 92 Z" fill="var(--mochi-shade)" />
        <ellipse cx="44" cy="47" rx="7" ry="4" fill="#ffffff" opacity="0.7" transform="rotate(-20 44 47)" />
        {/* blush */}
        <ellipse cx="37" cy="78" rx="7.5" ry="4.5" fill="var(--dango-pink)" opacity="0.75" />
        <ellipse cx="83" cy="78" rx="7.5" ry="4.5" fill="var(--dango-pink)" opacity="0.75" />
        <g className="duo-gaze" style={{ transform: "translate(calc(var(--gx, 0) * 5px), calc(var(--gy, 0) * 3.5px))" }}>
          <Face mood={mood} ink={ink} />
        </g>
      </g>
    </svg>
  );
}

function Face({ mood, ink }: { mood: MascotMood; ink: string }) {
  switch (mood) {
    case "celebrate":
      return (
        <g stroke={ink} strokeWidth="3" fill="none" strokeLinecap="round">
          <path d="M40 68 Q46 61 52 68" />
          <path d="M68 68 Q74 61 80 68" />
          <path d="M52 78 Q60 90 68 78 Z" fill="#ff8fa3" strokeWidth="2.4" strokeLinejoin="round" />
        </g>
      );
    case "sleepy":
      return (
        <g stroke={ink} strokeWidth="3" fill="none" strokeLinecap="round">
          <path d="M40 68 L52 68" />
          <path d="M68 68 L80 68" />
          <ellipse cx="60" cy="81" rx="3" ry="3.6" strokeWidth="2.4" />
        </g>
      );
    case "worried":
      return (
        <g>
          <g fill={ink}>
            <circle className="mochi-eye" cx="46" cy="68" r="3.6" />
            <circle className="mochi-eye" cx="74" cy="68" r="3.6" />
          </g>
          <g stroke={ink} strokeWidth="2.4" fill="none" strokeLinecap="round">
            <path d="M40 60 L50 57" />
            <path d="M80 60 L70 57" />
            <path d="M52 82 Q56 78 60 82 Q64 86 68 82" />
          </g>
          <path d="M95 52 C98 58 99 61 96 63 C93 64 91 61 92 58 Z" fill="var(--accent-ramune)" opacity="0.85" />
        </g>
      );
    case "focused":
      return (
        <g>
          <g fill={ink}>
            <circle className="mochi-eye" cx="46" cy="68" r="3.6" />
            <circle className="mochi-eye" cx="74" cy="68" r="3.6" />
          </g>
          <g stroke={ink} strokeWidth="2.6" fill="none" strokeLinecap="round">
            <path d="M40 58 L51 61" />
            <path d="M80 58 L69 61" />
            <path d="M54 81 L66 81" />
          </g>
        </g>
      );
    case "thinking":
      return (
        <g>
          <g fill={ink}>
            <circle cx="44" cy="65" r="3.6" />
            <circle cx="72" cy="65" r="3.6" />
          </g>
          <ellipse cx="63" cy="82" rx="3" ry="2.6" fill="none" stroke={ink} strokeWidth="2.4" />
        </g>
      );
    default:
      return (
        <g>
          <g fill={ink}>
            <circle className="mochi-eye" cx="46" cy="68" r="3.6" />
            <circle className="mochi-eye" cx="74" cy="68" r="3.6" />
          </g>
          <path d="M53 79 Q56.5 83.5 60 79 Q63.5 83.5 67 79" stroke={ink} strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
  }
}
