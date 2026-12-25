import type { ReactNode } from "react";
import type { Backdrop } from "./songs";

const SKIES: Record<Backdrop, [top: string, middle: string, bottom: string]> = {
  dusk: ["#8f7fc4", "#f3a4a0", "#ffd9a8"],
  midnight: ["#141539", "#2d2c63", "#5b4c8c"],
  stage: ["#1d1233", "#43235f", "#8a3f77"],
  room: ["#f8dfc4", "#f3cbb0", "#e3ab93"],
  rain: ["#6f86a6", "#93a9bf", "#c3cfd6"],
  stars: ["#0f1a44", "#2c3a7d", "#7f6bb0"],
  dawn: ["#9cc3ee", "#ffd3cd", "#fff0cd"],
  sea: ["#27345f", "#5c6ea3", "#f0b3a2"],
  spring: ["#a9d8f0", "#dff0ea", "#f8e3ea"]
};

/** Fixed places, so nothing jumps on a new render. */
const spread = (n: number, a: number, b: number) => Array.from({ length: n }, (_, i) => ({ x: (i * a + 17) % 300, y: (i * b + 11) % 100, k: ((i * 37) % 10) / 10 }));

function Stars({ n, low = 130 }: { n: number; low?: number }) {
  return (
    <>
      {spread(n, 71, 43).map(({ x, y, k }, i) => (
        <circle key={i} className={i % 3 === 0 ? "duo-firefly" : undefined} style={{ animationDuration: `${2.4 + k * 3}s`, animationDelay: `${-k * 4}s` }} cx={x} cy={(y / 100) * low + 6} r={0.7 + k * 1.1} fill="#fff" opacity={0.45 + k * 0.5} />
      ))}
    </>
  );
}

const Glow = ({ x, y, r, color, k = 0.3 }: { x: number; y: number; r: number; color: string; k?: number }) => (
  <>
    <circle cx={x} cy={y} r={r} fill={color} opacity={k * 0.45} />
    <circle cx={x} cy={y} r={r * 0.66} fill={color} opacity={k * 0.6} />
    <circle cx={x} cy={y} r={r * 0.36} fill={color} opacity={k} />
  </>
);

/** Everything but the sky. She stands in the middle, so whatever matters is on the sides. */
const SCENES: Record<Backdrop, () => ReactNode> = {
  // The street in front of the house, one lamp already on.
  dusk: () => (
    <>
      <Glow x={222} y={128} r={62} color="#fff1c2" k={0.55} />
      <circle cx="222" cy="128" r="20" fill="#fff3cf" />
      <path d="M0 158 L22 132 L48 158 L48 150 L80 150 L80 164 L112 164 L112 240 H0 Z" fill="#7a5f97" />
      <path d="M190 170 L214 150 L238 170 L238 160 L276 160 L276 146 H300 V240 H190 Z" fill="#8a6a9e" />
      <rect x="15" y="164" width="15" height="17" rx="2" fill="#ffe29a" />
      <rect x="58" y="172" width="13" height="15" rx="2" fill="#ffe29a" opacity="0.75" />
      <rect x="250" y="176" width="13" height="15" rx="2" fill="#ffe29a" opacity="0.8" />
      <path d="M96 240 V150 q0 -14 14 -14" stroke="#4d3a68" strokeWidth="3.4" fill="none" strokeLinecap="round" />
      <Glow x={113} y={140} r={24} color="#ffedb0" k={0.7} />
      <rect y="214" width="300" height="26" fill="#5b4577" />
    </>
  ),
  // Both hands at the top; the day starts over.
  midnight: () => (
    <>
      <Stars n={34} />
      <g fill="none" stroke="#fff" opacity="0.34">
        <circle cx="150" cy="106" r="96" strokeWidth="2.4" />
        <circle cx="150" cy="106" r="88" strokeWidth="0.8" />
        {Array.from({ length: 12 }, (_, i) => (
          <path key={i} d="M150 21 V31" strokeWidth={i % 3 === 0 ? 3.4 : 1.6} transform={`rotate(${i * 30} 150 106)`} />
        ))}
      </g>
      <g stroke="#ffe9b8" strokeLinecap="round" opacity="0.85">
        <path d="M150 106 V52" strokeWidth="4" />
        <path d="M150 106 V30" strokeWidth="2.2" className="song-second" />
      </g>
      <path d="M0 214 h40 v-26 h28 v16 h30 v-34 h26 v44 h58 v-30 h30 v18 h34 v-40 h24 v52 h30 V240 H0 Z" fill="#17153a" opacity="0.75" />
    </>
  ),
  // Two spotlights, and somebody's light in every seat.
  stage: () => (
    <>
      <g opacity="0.5">
        <path className="song-beam" d="M34 -6 L110 240 H216 Z" fill="#ffd8ef" opacity="0.5" />
        <path className="song-beam" style={{ animationDelay: "-3.2s" }} d="M266 -6 L190 240 H84 Z" fill="#cfd8ff" opacity="0.5" />
      </g>
      <ellipse cx="150" cy="226" rx="128" ry="16" fill="#ffd8ef" opacity="0.35" />
      {spread(20, 53, 29).map(({ x, y, k }, i) => (
        <circle key={i} className="duo-firefly" style={{ animationDuration: `${2 + k * 3}s`, animationDelay: `${-k * 4}s` }} cx={x} cy={y * 1.9} r={0.8 + k * 1.3} fill="#ffe7f6" />
      ))}
      {Array.from({ length: 19 }, (_, i) => (
        <g key={i} className="song-sway" style={{ animationDelay: `${-(i % 5) * 0.12}s`, transformOrigin: `${i * 17 - 3}px 246px` }}>
          <rect x={i * 17 - 5} y={218 + (i % 3) * 5} width="4.4" height="24" rx="2.2" fill={["#ff9fc4", "#ffe08a", "#a7d8ff", "#ffb3a1"][i % 4]} opacity="0.95" />
        </g>
      ))}
    </>
  ),
  // Fairy lights, a window, a lamp that stays on a little longer.
  room: () => (
    <>
      <rect x="16" y="54" width="70" height="86" rx="7" fill="#33396e" stroke="#fff6e6" strokeWidth="6" />
      <path d="M51 54 V140 M16 97 H86" stroke="#fff6e6" strokeWidth="4" />
      <circle cx="69" cy="74" r="8" fill="#fff4cf" />
      {[[30, 72], [38, 116], [62, 120], [28, 88]].map(([x, y]) => (
        <circle key={x + y} cx={x} cy={y} r="1.3" fill="#fff" />
      ))}
      <path d="M0 20 Q75 52 150 22 T300 20" stroke="#b77f66" strokeWidth="1.4" fill="none" />
      {[[22, 28], [58, 35], [98, 34], [140, 25], [186, 14], [228, 12], [270, 16]].map(([x, y], i) => (
        <g key={x} className="duo-firefly" style={{ animationDuration: "3.6s", animationDelay: `${-i * 0.7}s` }}>
          <Glow x={x} y={y + 5} r={10} color="#ffd98a" k={0.8} />
        </g>
      ))}
      <rect x="212" y="176" width="88" height="8" rx="3" fill="#a86f58" />
      <rect x="206" y="184" width="94" height="56" fill="#c58d72" />
      <path d="M250 176 V146" stroke="#8d5a49" strokeWidth="4" />
      <path d="M232 148 L240 122 H260 L268 148 Z" fill="#ffe7b0" />
      <Glow x={250} y={146} r={48} color="#fff0bd" k={0.4} />
      <rect x="276" y="152" width="8" height="24" fill="#7f9dc4" />
      <rect x="284" y="156" width="9" height="20" fill="#d9807c" />
    </>
  ),
  rain: () => (
    <>
      <g fill="#e9eff3" opacity="0.6">
        <path d="M-10 46 a22 22 0 0 1 38 -16 a27 27 0 0 1 50 8 a17 17 0 0 1 -4 34 H4 a17 17 0 0 1 -14 -26 Z" />
        <path d="M196 38 a20 20 0 0 1 34 -14 a25 25 0 0 1 46 8 a16 16 0 0 1 -4 32 h-62 a16 16 0 0 1 -14 -26 Z" />
      </g>
      <rect y="206" width="300" height="34" fill="#7e93a8" />
      {[[52, 222, 26], [232, 226, 32], [150, 216, 18]].map(([x, y, r], i) => (
        <ellipse key={x} className="song-ripple" style={{ animationDelay: `${-i * 0.6}s`, transformOrigin: `${x}px ${y}px` }} cx={x} cy={y} rx={r} ry={r / 5} fill="none" stroke="#eef4f8" strokeWidth="1.6" />
      ))}
      <g stroke="#f4f8fb" strokeWidth="1.7" strokeLinecap="round" opacity="0.75">
        {spread(30, 47, 31).map(({ x, k }, i) => (
          <path key={i} className="song-rain" style={{ animationDuration: `${0.75 + k * 0.4}s`, animationDelay: `${-((i * 0.137) % 1.2)}s` }} d={`M${x + 24} -30 l-5 20`} />
        ))}
      </g>
    </>
  ),
  stars: () => (
    <>
      <path d="M-20 170 Q90 60 330 6 L330 60 Q130 104 0 214 Z" fill="#cbbcf2" opacity="0.2" />
      <path d="M-10 176 Q110 82 320 24 L320 42 Q130 96 0 196 Z" fill="#fff" opacity="0.12" />
      <Stars n={58} low={190} />
      {[0, 1].map((i) => (
        <path key={i} className="song-shoot" style={{ animationDelay: `${1.2 + i * 3.4}s` }} d={i ? "M276 26 l-46 24" : "M118 14 l-46 24"} stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
      ))}
      <path d="M0 214 Q60 188 130 206 T300 196 V240 H0 Z" fill="#141a3c" opacity="0.85" />
    </>
  ),
  dawn: () => (
    <>
      <g opacity="0.45">
        {Array.from({ length: 9 }, (_, i) => (
          <path key={i} d="M150 196 L140 -40 H160 Z" fill="#fff6d8" transform={`rotate(${(i - 4) * 21} 150 196)`} />
        ))}
      </g>
      <Glow x={150} y={196} r={86} color="#fff2c0" k={0.7} />
      <g fill="none" stroke="#7d8fb5" strokeWidth="2" strokeLinecap="round">
        <path d="M48 62 q6 -7 11 0 q6 -7 11 0" />
        <path d="M78 44 q4 -5 8 0 q4 -5 8 0" />
        <path d="M236 70 q5 -6 9 0 q5 -6 9 0" />
      </g>
      <path d="M0 206 Q74 176 150 200 T300 190 V240 H0 Z" fill="#a9c6a2" />
      <path d="M0 222 Q90 200 190 220 T300 214 V240 H0 Z" fill="#8db38f" />
    </>
  ),
  // One light is enough to find the way.
  sea: () => (
    <>
      <Stars n={22} low={90} />
      <path className="song-sweep" d="M252 92 L-60 30 V130 Z" fill="#fff5cf" opacity="0.34" />
      <path d="M244 176 L247 104 H257 L260 176 Z" fill="#f4ede6" />
      <path d="M245.4 142 L246.4 122 H257.6 L258.6 142 Z" fill="#d9807c" />
      <rect x="245" y="88" width="14" height="16" rx="2" fill="#ffe9a8" />
      <path d="M242 88 L252 78 L262 88 Z" fill="#7a4c5c" />
      <Glow x={252} y={95} r={26} color="#fff0b5" k={0.75} />
      <path d="M216 190 Q236 168 262 172 T300 180 V200 H216 Z" fill="#3d3a5f" />
      <rect y="186" width="300" height="54" fill="#34487f" />
      {[194, 206, 220].map((y, i) => (
        <path key={y} className="song-wave" style={{ animationDelay: `${-i * 1.3}s` }} d={`M-40 ${y} ${Array.from({ length: 10 }, () => "q10 -6 20 0 t20 0").join(" ")}`} fill="none" stroke="#b9c8ef" strokeWidth="1.8" opacity={0.7 - i * 0.15} />
      ))}
    </>
  ),
  spring: () => (
    <>
      <path d="M0 196 Q80 160 170 190 T300 178 V240 H0 Z" fill="#bfe0b4" />
      <path d="M0 216 Q100 190 200 214 T300 208 V240 H0 Z" fill="#a4d09f" />
      {[["M-6 30 Q50 34 96 12", 0], ["M306 58 Q250 56 214 26", 1]].map(([d, side]) => (
        <path key={side} d={String(d)} stroke="#8f6650" strokeWidth="5" fill="none" strokeLinecap="round" />
      ))}
      {[[8, 26, 15], [30, 34, 17], [52, 28, 14], [72, 22, 13], [92, 12, 11], [20, 48, 10], [292, 56, 16], [270, 58, 15], [248, 50, 15], [230, 38, 12], [216, 26, 10], [282, 74, 9]].map(([x, y, r]) => (
        <g key={`${x}-${y}`} transform={`translate(${x} ${y})`} fill="#ffc4d6">
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="0" cy={-r * 0.46} rx={r * 0.34} ry={r * 0.5} transform={`rotate(${a})`} fill={r % 2 ? "#ffd3e0" : "#ffb9cf"} />
          ))}
          <circle r={r * 0.16} fill="#f58aa8" />
        </g>
      ))}
      {spread(12, 61, 37).map(({ x, y, k }, i) => (
        <path key={i} className="duo-fall" style={{ animationDuration: `${7 + k * 5}s`, animationDelay: `${-k * 9}s` }} transform-origin={`${x} 0`} d={`M${x} ${y * 0.3} c4 -5 9 -2 7 3 c-2 4 -6 4 -7 -3 Z`} fill="#ffb3c8" />
      ))}
    </>
  )
};

/** What her window looks out on while she is in a song. Fills the element around it. */
export function SongScene({ backdrop, id }: { backdrop: Backdrop; id: string }) {
  const [top, middle, bottom] = SKIES[backdrop];
  return (
    <svg viewBox="0 0 300 240" preserveAspectRatio="xMidYMid slice" className="song-scene pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <linearGradient id={`${id}-${backdrop}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="0.6" stopColor={middle} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
      </defs>
      <rect x="-300" y="-300" width="900" height="840" fill={`url(#${id}-${backdrop})`} />
      {SCENES[backdrop]()}
    </svg>
  );
}
