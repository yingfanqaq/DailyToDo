import { type MutableRefObject, useId, useLayoutEffect, useRef } from "react";
import type { Girl } from "./cast";
import { Blush, drift, type Expression, Sweat } from "./Face";
import { lookOn, type Look, type Parts, temperOf } from "./features";
import { isTheatre, MIDDLE } from "./rig/skin";

/** Register with the puppet's clock, so no second animation loop runs behind the canvas. */
export type EyeDrive = MutableRefObject<((dt: number, mood: Expression, wink: number, eyeOpen?: number, jaw?: number, follow?: boolean, turn?: number) => void) | null>;

interface Study {
  // Half separation, width, height, rise of the outer corner, eye-line offset.
  eye: [number, number, number, number, number];
  // Shadow, midtone and reflected light.
  iris: [string, string, string];
  lash: string;
  lip: number;
  // Baselines on heads painted over a blank cut-out instead of a face sheet.
  anchors?: [eye: number, mouth: number];
}

export const EYES: Record<string, Study> = {
  mai:       { eye: [96, 113, 95, 15, 27], iris: ["#1d154d", "#314fa1", "#aff3f7"], lash: "#4e3929", lip: 44 },
  renako:    { eye: [86, 111, 102, 7, 5], iris: ["#452153", "#9a51bb", "#f0c1ff"], lash: "#523934", lip: 2 },
  airi:      { eye: [78, 90, 69, 2, 0], iris: ["#38272d", "#815853", "#f6c8aa"], lash: "#38242a", lip: 0, anchors: [441, 518] },
  hinako:    { eye: [82, 94, 73, -5, 0], iris: ["#33394c", "#5278a0", "#b1e3fa"], lash: "#52353d", lip: 0, anchors: [444, 523] },
  haruka:    { eye: [83, 86, 81, -6, 1], iris: ["#381d2a", "#702d48", "#ff95a2"], lash: "#492331", lip: -13 },
  yu:        { eye: [87, 91, 86, 4, -1], iris: ["#172634", "#23535a", "#7ddc96"], lash: "#492c2d", lip: -3 },
  kano:      { eye: [91, 100, 90, 3, 9], iris: ["#15163c", "#344d93", "#91d9ff"], lash: "#442738", lip: 16 },
  mahoro:    { eye: [90, 96, 82, 3, -28], iris: ["#55335c", "#8275b0", "#a7e3fc"], lash: "#593642", lip: -7 },
  shimamura: { eye: [98, 108, 84, -7, 10], iris: ["#36223b", "#806486", "#ffcde4"], lash: "#352025", lip: 32 },
  adachi:    { eye: [98, 110, 95, 4, -3], iris: ["#172037", "#38617b", "#c4f8fa"], lash: "#201b2b", lip: 12 }
};

/** Upper and lower curves share corners. When the eye closes the iris stays round behind the lid. */
export function eyelid(open: number, arc: number, rise: number, little = false, art?: string, mood?: Expression) {
  if (art === "mai" || art === "renako") {
    if (art === "renako" && mood === "cry") {
      const edge = "M-42 -2 C-24 -13 12 -34 37 -26";
      return {
        white: `${edge} C12 -34 -24 -13 -42 -2Z`,
        lash: `${edge} Q16 -26 -17 -3 Q22 8 39 24 Q6 10 -39 4 Q-46 2 -42 -2Z`,
        crease: ""
      };
    }
    const mai = art === "mai";
    const flat = !mai && mood === "pout";
    const wide = mood === "surprise" || mood === "cry";
    const corner = 7 - (flat ? 20 : rise + 7) * open;
    const inner = 7 - (mai ? 7 : 11) * open;
    const bend = (25 - 55 * arc) * (1 - open);
    const high = bend - (flat ? 5 : wide ? 38 : mai ? 30 : 36) * open;
    const low = bend + (flat ? 23 : wide ? 45 : 42) * open;
    const a = high + (mai ? 3 : -2) * open;
    const b = high - (mai ? 6 : 5) * open;
    const edge = `M-43 ${inner} C-32 ${a} 13 ${b} 43 ${corner}`;
    // Return along the same cubic with a fixed minimum thickness, even on a half blink.
    const tip = flat ? 0 : open;
    const weight = 13 + 4 * tip;
    const wing = `Q${43 + 2 * tip} ${corner + 12 * tip} ${43 - 10 * tip} ${corner + 29 * tip}`
      + ` Q${43 + 10 * tip} ${corner + 13 * tip} ${43 + 11 * tip} ${corner - 8 * tip}`;
    // Upper lid at t=.64, just outside the pupil.
    const root = .047 * inner + .249 * a + .442 * b + .262 * corner;
    const point = `M4 ${root - 4}h10q-3 ${-10 * tip} 2 ${-21 * tip}Q7 ${root - 22 * tip} 4 ${root - 4}Z`;
    return {
      white: `${edge} C${13+37*open} ${low} ${-32-11*open} ${low} -43 ${inner}Z`,
      lash: `${edge} ${wing} C${13 + tip * 11} ${b - weight} -32 ${a - weight} -43 ${inner}Z` + (tip > .25 ? point : ""),
      crease: `M-40 ${inner - 15}Q-33 ${a+3} -21 ${a-4}`
    };
  }
  if (art === "airi" || art === "hinako") {
    const down = art === "hinako";
    const inner = 6 - (down ? 4 : 8) * open;
    const corner = 6 + (down ? 1 : -11) * open;
    const tender = mood === "smile" || mood === "soft" || mood === "shy";
    const lift = (23 - 49 * arc) * (1 - open);
    const a = lift - (tender ? down ? 25 : 22 : 34) * open;
    const b = lift - (tender ? down ? 27 : 29 : 38) * open;
    const lower = lift + (down ? 31 : 34) * open;
    const edge = `M-43 ${inner} C-25 ${a} 24 ${b} 43 ${corner}`;
    const root = inner * .008 + a * .096 + b * .384 + corner * .512;
    const flick = open > .4 ? `M26 ${root-1}l5 -2q2 -3 2 -13Z` : "";
    return {
      white: `${edge} C${24+14*open} ${lower} ${-25-13*open} ${lower} -43 ${inner}Z`,
      lash: `${edge}q${4*open} 1 ${8*open} ${-5*open} C24 ${b-13} -26 ${a-10} -43 ${inner}Z${flick}`,
      crease: `M-26 ${a+6}Q-9 ${a-6} 13 ${b-4}`
    };
  }
  if (little) {
    const inner = 6 - 13 * open;
    const corner = 6 + (6 - rise * 0.58) * open;
    const bend = (23 - 42 * arc) * (1 - open);
    const a = bend - (35 - rise * 0.5) * open;
    const b = bend - (43 + rise * 0.7) * open;
    const low = bend + 40 * open;
    const edge = `M-43 ${inner} C-31 ${a} 36 ${b} 41 ${corner}`;
    return {
      white: `${edge} C36 ${low} -31 ${low} -43 ${inner}Z`,
      lash: `${edge} C${37 + 25 * open} ${b - 9} -32 ${a - 10} -43 ${inner}Z`,
      crease: `M-36 ${a + 7}q5 -4 13 -5`
    };
  }
  const inner = 8 - open * 3;
  const corner = 6 - rise * 0.52;
  const bend = 24 - 45 * arc;
  const high = bend * (1 - open) - 40 * open;
  const low = bend * (1 - open) + 39 * open;
  const slant = rise * 0.65;
  const edge = `M-43 ${inner} C-40 ${high + slant} 39 ${high - slant} 43 ${corner}`;
  const weight = 8 + open * 4;
  const outer = high - slant;
  // Anchor the flick in the last fifth of the same cubic as the upper lid.
  const root = inner * 0.008 + (high + slant) * 0.096 + outer * 0.384 + corner * 0.512;
  const flick = 9 * open;
  return {
    white: `${edge} C39 ${low - slant} -40 ${low + slant} -43 ${inner}Z`,
    lash: `${edge} C${39 + flick} ${outer - weight} -37 ${high + slant - weight} -43 ${inner}Z`
      + (open > 0.12 ? ` M33 ${root - 1} q${flick} 1 ${flick * 1.7} ${-flick * 0.68} q-3 ${flick} -11 ${flick * 1.15}Z` : ""),
    crease: `M-28 ${high + slant + 2} Q0 ${high - 12} 24 ${outer + 1}`
  };
}

function lips(width: number, smile: number, gap: number, mood: Expression, art: string) {
  if (art === "kano" && mood === "sing") {
    const w = 7 + 8 * gap, h = 2 + 20 * gap;
    return `M-${w} 0 C-${w} ${-h} ${w} ${-h} ${w} 0 C${w} ${h*1.5} -${w} ${h*1.5} -${w} 0Z`;
  }
  if ((art === "kano" || art === "mahoro") && smile > .5) {
    const w = width * (art === "kano" ? 1.18 : 1.1);
    const bow = (art === "kano" ? 10 : 6) * smile;
    const high = bow - 20 * gap, low = bow + 32 * gap;
    return `M${-w} -2Q0 ${high} ${w} 0Q1 ${low} ${-w} -2Z`;
  }
  if (art === "airi" || art === "hinako") {
    const soft = art === "hinako";
    const w = width * (soft ? 1.04 : .98);
    if (mood === "surprise") {
      const h = gap * (soft ? 16 : 11);
      return `M-11 0C-11 ${-h*1.4} 11 ${-h*1.4} 11 0C11 ${h*1.5} -11 ${h*1.5} -11 0Z`;
    }
    if (mood === "cry" || mood === "worried" || (mood === "shy" && soft)) {
      const h = gap * (soft ? 15 : 8);
      return `M${-w} 3Q-8 ${-7-h} 0 ${-3-h}Q${w*.6} ${-8-h} ${w} 3Q4 ${-3+h} 0 ${h}Q-6 ${h-4} ${-w} 3Z`;
    }
    const d = (soft ? .4 : 1) * smile * 3;
    const c = (soft ? 8 : 7) * smile;
    return `M${-w} 0Q-1 ${c - 15*gap} ${w} ${-d}Q3 ${c + 37*gap} ${-w} 0Z`;
  }
  if (art === "renako" && mood === "pout") {
    const h = 8 + 22 * gap;
    return `M-33 4Q-22 -12 -12 -7Q-3 -2 8 -5Q21 -10 31 4Q32 ${h} 22 ${h}Q8 ${h-5} 2 ${h-1}Q-7 ${h+3} -17 ${h-2}Q-35 ${h+4} -33 4Z`;
  }
  if (art === "renako" && mood === "shy") {
    const h = 4 + 30 * gap;
    return `M-22 3Q-18 -9-10 -4Q-5 1 1 -5Q6 -8 10 -4Q21 -8 23 4Q16 ${h} 9 ${h-2}Q0 ${h-6} -6 ${h-1}Q-19 ${h+1}-22 3Z`;
  }
  if (art === "renako" && mood === "surprise") {
    const h = 29 * gap;
    return `M-35 8 Q0 ${-h * 2} 34 7 Q40 ${h} 24 ${h * .65} Q0 7 -24 ${h * .65} Q-39 ${h} -35 8Z`;
  }
  if (art === "renako" && mood === "beam") {
    const w = 25 + 31 * gap;
    const h = 70 * gap / (1 + gap * gap * .48);
    return `M${-w} -2C${-w} ${-h} ${w} ${-h} ${w} -2C${w} ${1.65*h} ${-w*.73} ${1.69*h} ${-w} -2Z`;
  }
  if (art === "mai" && mood === "cry") {
    const h = 34 * gap;
    return `M-35 8Q-30 ${-h} -19 ${-h*.88}Q-6 ${-h*.55} 2 ${-h}Q9 ${-h*.47} 18 ${-h}Q31 ${-h*1.1} 36 6Q40 ${1.45*h} 19 ${h}Q7 ${h*.67} 0 ${h}Q-37 ${h*1.52} -35 8Z`;
  }
  if (art === "mai" && mood === "surprise") {
    const w = 8 + 20 * gap;
    return `M${-w} -1Q${-w*.9} ${-37*gap} 6 ${-31*gap}Q${w*1.13} ${-27*gap} ${w} -1Q${w*.85} ${30*gap} 0 ${34*gap}Q${-w*1.06} ${34*gap} ${-w} -1Z`;
  }
  if ((art === "mai" || art === "renako") && smile > .5) {
    const mai = art === "mai";
    const w = width * (mai ? 1.62 : 1.53) + (mai ? 4 : 10) * gap;
    const high = 11 - (mai ? 28 : 48) * gap;
    const low = 7 + (mai ? 43 : 74) * gap;
    return `M${-w} 0Q-3 ${high} ${w} -2C${w*.98} ${low} ${-w*.78} ${low} ${-w} 0Z`;
  }
  if (gap > 0.06 && (mood === "cry" || mood === "surprise")) {
    const x = width * (art === "renako" ? 2 : 0.85);
    const height = gap * (art === "renako" ? 67 : 30);
    const tremble = (mood === "cry" || art === "renako") ? 0.67 : 1;
    if (art === "renako" && mood === "cry") {
      return `M${-x} 5 C${-x*.94} ${-height} -9 ${-height*.75} 0 ${-height*.61} C14 ${-height*.76} ${x} ${-height*.6} ${x} 6 Q${x} ${height*.98} 0 ${height*.84} Q${-x} ${height*.9} ${-x} 5Z`;
    }
    return `M${-x} 0 Q${-0.9*x} ${-height*.73} 0 ${-height*.48*tremble} Q${x*.9} ${-height*.73} ${x} 0 C${1.34*x} ${height} ${.65*x} ${height} 0 ${height*.72*tremble} C${-.65*x} ${height} ${-1.34*x} ${height} ${-x} 0Z`;
  }
  if (gap > .22 && smile > 0.5 && (art === "yu" || art === "haruka")) {
    const x = width * 1.26;
    return `M${-x} 0 Q${-x} ${-17*gap} 0 ${-15*gap} T${x} 0 C${x} ${42*gap} ${-x} ${42*gap} ${-x} 0Z`;
  }
  const bow = smile * 9;
  const mid = bow * 0.6 - 9 * gap;
  const low = bow * 0.6 + 25 * gap;
  return `M${-width} 0 Q0 ${mid * 2} ${width} 0 C${width * 0.72} ${low * 1.32} ${-width * 0.72} ${low * 1.32} ${-width} 0Z`;
}

const aperture = (look: Look, side: number) => {
  if (look.eyes === "nap" || look.eyes === "arc" || (look.eyes === "wink" && side > 0)) return 0;
  return look.eyes === "wide" ? 1.13 : look.eyes === "half" ? 0.68 : 1;
};
const smileOf = ({ mouth }: Look) => mouth === "upset" ? -0.55 : mouth === "rest" || mouth === "oh" ? 0 : 1;
function gapOf({ mouth }: Look, art: string, mood: Expression) {
  // Portraits and reduced motion have no jaw track to hold the expression.
  if (mood === "cry") {
    if (art === "mai" || art === "renako") return .79;
    if (art === "airi" || art === "hinako") return .55;
  }
  if (mood === "shy" && art === "renako") return .18;
  return mouth === "laugh" ? 1 : mouth === "oh" || mouth === "talk" ? 0.7 : mouth === "mouth" ? 0.52 : 0;
}
const widthOf = ({ mouth }: Look) => mouth === "oh" ? 8 : mouth === "rest" ? 11 : mouth === "laugh" ? 26 : 19;
const round = (v: number) => Math.round(v * 100) / 100;
const sides = [-1, 1];

/** The head already turns as a whole. Only foreshorten the far eye and brow further. */
export function eyePlacement(x: number, side: number, turn: number) {
  const depth = Math.min(1, Math.max(-1, side * turn));
  const width = 1 - Math.max(0, depth) * .19 - Math.min(0, depth) * .035;
  return { center: side * (x - depth * 5), scale: side * width };
}

function PortraitIris({ art, id, iris }: { art: string; id: string; iris: Study["iris"] }) {
  if (art === "airi" || art === "hinako") {
    const warm = art === "airi";
    return <>
      <ellipse cy="-2" rx={warm ? 28 : 26} ry="32" fill={`url(#${id})`} stroke={iris[0]} strokeWidth="1.6" />
      <ellipse cy="-9" rx={warm ? 13 : 11} ry="17" fill={iris[0]} opacity=".82" />
      <path fill={iris[2]} opacity=".85" d="M-22 6Q-20 17-7 12Q3 9 15 13L23 7Q15 29-8 26Q-21 21-22 6"/>
      <path fill={warm ? "#ffead2" : "#e2f9ff"} opacity=".86" d="M-17 14Q-3 8 12 16Q-1 21-17 14"/>
      <ellipse cx="-9" cy="-12" rx="6.5" ry="4.7" fill="#fffafa" transform="rotate(-23 -9 -12)" />
      <circle cx="12" cy="7" r="3.2" fill="white"/>
      <circle cx="-17" cy="3" r="1.9" fill="white"/>
    </>;
  }
  if (art === "mai" || art === "renako") {
    const mai = art === "mai";
    const rim = mai ? "#3c2c32" : "#592e4c";
    return <>
      <ellipse cy="0" rx={mai ? 25 : 24} ry="29" fill={`url(#${id})`} stroke={rim} strokeWidth="1.5" />
      <path d="M-23 -1Q-19 -25 0 -26Q21 -25 23 -2Q17 -10 10 -7Q2 -12 -7 -9Q-19 -6 -23 -1Z" fill={mai ? "#231369" : "#64215e"}/>
      <path d="M-23 4Q-8 -9 0 -3Q18 -10 23 5Q16 31 0 28Q-19 29 -23 4Z" fill={mai ? "#5286c9" : "#ca86df"}/>
      <path d="M-21 12Q-24 4 -16 -3M-15 -5Q-20 8 -11 13M12 -6Q18 2 15 12M18 -4Q23 2 21 9"
        fill="none" stroke={rim} strokeWidth="1.4" strokeLinecap="round" />
      <ellipse cy="-3" rx={mai ? 9 : 8.7} ry={mai ? 10 : 11} fill={mai ? "#20136c" : "#5f255d"} stroke={rim} strokeWidth="1.4" />
      <path d={mai ? "M-21 16Q-13 18 -12 12Q-2 6 10 10Q21 12 19 18Q9 32 -5 29Q-16 27 -21 16Z" : "M-17 20Q-16 10 -4 9Q12 5 18 17Q14 28 1 29Q-12 29 -17 20Z"}
        fill={iris[2]} stroke={rim} strokeWidth="1.25"/>
      <g fill={rim}><circle cx="-11" cy="11" r="1.3"/><circle cx="9" cy="9" r="1.3"/></g>
      <path fill={mai ? "#b3fcff" : "#6ad6bf"} d="M-19-14Q-19-20-11-21Q-5-16-8-12L-16-8Q-20-8-19-14Z"/>
      <path fill={mai ? "#b558c7" : "#fff8fb"} d={mai ? "M-3-18Q9-25 15-16Q18-5 6-10Z" : "M-3-19C-4-28 9-28 16-18Q23-3 10-10Q1-7-3-19Z"}/>
      <circle cx={mai ? -6 : 2} cy="-14" r={mai ? 3.6 : 2.9} fill="white"/>
      <path d={mai ? "M-25 8Q-22 4-16 7Q-11 10-19 13L-23 13Z" : "M-14-11Q-21-8-18-3L-11-5L-10-8Z"} fill="#fffaf9" />
      <circle cx={mai ? 19 : -16} cy={mai ? 13 : 19} r="2.9" fill="#fffaf9"/>
    </>;
  }
  if (art === "kano") return <>
    <ellipse cy="-1" rx="28" ry="32.5" fill={`url(#${id})`} stroke={iris[0]} strokeWidth="2.1" />
    <ellipse cy="-5" rx="12" ry="16" fill="#14183d"/>
    <path fill="#729edb" d="M-23 5Q-20 15-7 15Q8 20 23 4Q17 29 0 27Q-18 27-23 5Z"/>
    <path fill="#b6edff" d="M-18 18Q-14 8-3 14L1 18Q13 10 19 17Q12 29-1 29Q-12 28-18 18Z"/>
    <ellipse cx="-11" cy="-15" rx="8" ry="6" fill="white" transform="rotate(-20 -11 -15)"/>
    <path fill="#fff6ce" d="M14-7L16-2L21 0L16 1L14 7L12 2L8 0L12-2Z"/>
    <circle cx="-18" cy="-2" r="3.2" fill="white"/><circle cx="12" cy="12" r="2.6" fill="white"/>
  </>;
  if (art === "mahoro") return <>
    <ellipse cy="-1" rx="28" ry="33" fill={`url(#${id})`} stroke="#46345d" strokeWidth="1.7"/>
    <ellipse cy="-5" rx="11" ry="16" fill="#482756" opacity=".74"/>
    <path fill="#a4d5f5" d="M-25 6Q-7 24 25 6Q17 36-6 29Q-22 25-25 6"/>
    <path fill="#d2f4ff" d="M-21 16Q-7 22 15 14Q7 26-6 25Q-15 24-21 16"/>
    <ellipse fill="#e9c8f4" cx="2" cy="-11" rx="9" ry="11" opacity=".62"/>
    <ellipse fill="white" cx="0" cy="-13" rx="6.5" ry="8"/>
    <path fill="#fff" d="M-18 8l2 4 4 2-4 2-2 5-2-5-4-2 4-2ZM16-13l2 4 4 1-4 2-2 5-1-5-4-2 4-1Z"/>
    <circle fill="#fff" cx="17" cy="10" r="3"/>
  </>;
  const school = art === "yu" || art === "haruka";
  const rx = school ? 27 : 29;
  return (
    <>
      <ellipse cy="-1" rx={rx} ry="32.5" fill={`url(#${id})`} stroke={iris[0]} strokeWidth="2.3" />
      <ellipse cy={school ? -10 : -7} rx={school ? 16 : 10} ry={school ? 21 : 17} fill={iris[0]} opacity=".91" />
      <path d={school ? "M-21 7Q-1 26 21 6Q15 29 0 28Q-16 28-21 7" : "M-22 12Q-7 3 0 14Q9 5 22 13Q6 38-15 24Z"} fill={iris[2]} opacity=".79"/>
      <ellipse cx="-11" cy="-16" rx={school ? 7 : 10} ry={school ? 8 : 7.5} fill="white" transform="rotate(-15 -11 -16)" />
      <circle cx={school ? 10 : 16} cy={school ? 16 : 6} r={school ? 2.6 : 3.8} fill="white" />
      {!school && <circle cx="-18" cy="-2" r="2.8" fill="white" opacity=".92" />}
    </>
  );
}

const irisScale = (mood: Expression, art: string) => mood === "surprise" ? (art === "renako" ? 0.92 : 0.73) : mood === "cry" ? (art === "mai" ? .91 : 1.13) : 1;

function TheatreIris({ id, iris }: { id: string; iris: Study["iris"] }) {
  return (
    <>
      <ellipse cy="-1" rx="25" ry="29" fill={`url(#${id})`} stroke={iris[0]} strokeWidth="1.8" />
      <path d="M-24 2 Q-10 -2 0 1 Q13 3 24 0 A24 27 0 0 1 -24 2" fill={iris[2]} opacity=".41" />
      <path d="M-18 15 C-14 4 4 3 12 16 Q6 28 -6 26Z" fill={iris[2]} opacity=".62" />
      <ellipse cy="-1" rx="5.1" ry="6.9" fill={iris[0]} />
      <circle cx="12" cy="-15" r="3.6" fill={iris[2]} opacity=".9" />
      <circle cx="-16" cy="13" r="6.8" fill="white" />
      <ellipse cx="-3" cy="23" rx="5.7" ry="4.1" fill="white" opacity=".62" />
      <circle cx="8" cy="17" r="1.9" fill="white" opacity=".6" />
    </>
  );
}

function sight(look: Look, little: boolean) {
  if (!look.look) return drift(little ? 7.4 : 5.5).transform;
  const [x, y] = look.look;
  return little ? `translate(calc(${x * 7}px + var(--gx, 0) * 3px), calc(${y * 4}px + var(--gy, 0) * 2px))` : `translate(${x * 6}px, ${y * 4}px)`;
}

/** Portraits keep a still expression. On stage the lids, brows, cheeks and lips follow the acting. */
export function EyeRig({ girl, parts, expression, talking, drive }: {
  girl: Girl; parts?: Parts; expression: Expression; talking: boolean; drive?: EyeDrive;
}) {
  const id = useId().replace(/:/g, "");
  const group = useRef<SVGGElement>(null);
  const { art } = girl;
  const { brow, blush } = temperOf(art);
  const { eye: [x, w, h, rise, dy], iris, lash, lip, anchors } = EYES[art];
  const little = isTheatre(art);
  const mini = art === "mai" || art === "renako";
  const y = (anchors?.[0] ?? parts?.eye[1] ?? 440) + dy;
  const mouthY = (anchors?.[1] ?? parts?.mouth ?? 520) + lip;
  const browAt = (open: number, tilt: number) => {
    const lift = little ? 37 : art === "mai" ? 39 : art === "airi" ? 6 : art === "renako" ? 45 : 21;
    const inset = little ? -4 : art === "renako" ? -9 : 0;
    return `translate(${inset} ${-h / 2 - lift + 9 * (1 - open)}) rotate(${brow.tilt + tilt * (little ? 1.2 : 0.7)})`;
  };
  // When animated, keep JSX from overwriting a half-closed lid on each parent render.
  const first = useRef(expression);
  const startingMood = drive ? first.current : expression;
  const initial = lookOn(art, startingMood);
  const initialGap = gapOf(initial, art, startingMood);
  const initialArc = Number(initial.eyes === "arc" || initial.eyes === "wink");
  const stunned = art === "renako" && startingMood === "surprise";
  const state = useRef({
    elapsed: 0, blinkIn: 1.5 + Math.random() * 3, smile: smileOf(initial), gap: initialGap,
    width: widthOf(initial), tilt: initial.brow ?? 0, arc: initialArc,
    open: sides.map((s) => aperture(initial, s)), gaze: "", mood: startingMood, turn: 0
  });

  useLayoutEffect(() => {
    if (!drive || !group.current) return;
    const root = group.current;
    const paths = (name: string) => root.querySelectorAll<SVGElement>(`[data-part="${name}"]`);
    const white = paths("white"), lashes = paths("lash"), brows = paths("brow"), eyes = paths("iris"), creases = paths("crease");
    const pupils = paths("pupil");
    const sockets = mini ? paths("socket") : null;
    const panic = art === "renako" ? paths("panic") : null;
    const regular = panic && root.querySelectorAll<SVGElement>("[data-regular]");
    const mouth = paths("mouth")[0], cheeks = paths("cheeks")[0], sweat = paths("sweat")[0];
    const st = state.current;
    const step = (dt: number, mood: Expression, wink: number, eyeOpen?: number, jaw = -1, follow = false, turn = 0) => {
      const look = lookOn(art, mood);
      const ease = dt ? 1 - Math.exp(-18 * dt) : 1;
      st.elapsed += dt;
      let blink = 1 - (eyeOpen ?? 1);
      if (eyeOpen === undefined) {
        st.blinkIn -= dt;
        if (st.blinkIn < -0.21) st.blinkIn = 2.1 + Math.random() * 4;
        if (st.blinkIn <= 0) blink = Math.min(1, -st.blinkIn / 0.075, (0.21 + st.blinkIn) / 0.11);
      }
      const tilt = round(st.tilt), smile = round(st.smile), gap = round(st.gap), width = round(st.width);
      st.arc += (Number(look.eyes === "arc" || look.eyes === "wink") - st.arc) * ease;
      st.tilt += ((look.brow ?? 0) - st.tilt) * ease;
      const gaze = !follow ? sight(look, little) : little ? drift(9).transform :
        "translate(calc(var(--gx, 0) * 8px), calc(var(--gy, 0) * 13px))";
      if (sockets && st.turn !== round(turn)) {
        st.turn = round(turn);
        sockets.forEach((node, i) => {
          const { center, scale } = eyePlacement(x, sides[i], st.turn);
          node.setAttribute("transform", `translate(${center} 0) scale(${scale} 1)`);
        });
      }
      for (const [i, side] of sides.entries()) {
        const before = round(st.open[i]);
        st.open[i] += (aperture(look, side) - st.open[i]) * ease;
        const closed = Math.max(blink, side === 1 ? wink : 0);
        const open = round(st.open[i] * (1 - closed));
        const arc = Math.max(round(st.arc), side === 1 ? wink : 0);
        const key = `${open} ${arc} ${mood}`;
        if (white[i].dataset.pose !== key) {
          const shape = eyelid(open, arc, rise, little, art, mood);
          white[i].setAttribute("d", shape.white);
          white[i].dataset.pose = key;
          lashes[i].setAttribute("d", shape.lash);
          creases[i].setAttribute("d", shape.crease);
          creases[i].setAttribute("opacity", String(open * 0.47));
        }
        if (before !== round(st.open[i]) || tilt !== round(st.tilt) || !dt) {
          brows[i].setAttribute("transform", browAt(st.open[i], st.tilt));
        }
        if (st.gaze !== gaze) eyes[i].style.transform = gaze;
      }
      st.gaze = gaze;
      if (st.mood !== mood || !dt) {
        pupils.forEach((node) => node.setAttribute("transform", `scale(${irisScale(mood, art)})`));
        if (panic && regular) {
          const shocked = mood === "surprise";
          panic.forEach((node) => node.setAttribute("display", shocked ? "inline" : "none"));
          regular.forEach((node) => node.setAttribute("display", shocked ? "none" : "inline"));
        }
        cheeks.style.opacity = String(Math.min(1, (look.blush ?? blush) * 0.82));
        sweat.style.display = look.sweat ? "inline" : "none";
        st.mood = mood;
      }
      const voice = talking ? 0.45 + 0.31 * Math.sin(30 * st.elapsed) + 0.16 * Math.sin(17 * st.elapsed) : 0;
      const animated = jaw >= 0 && !talking;
      const gapGoal = talking ? Math.max(0, voice) : animated ? jaw : gapOf(look, art, mood);
      const widthGoal = talking ? 13 + 8 * voice : animated ? 10 + 16 * jaw : widthOf(look);
      st.gap += (gapGoal - st.gap) * ease;
      st.width += (widthGoal - st.width) * ease;
      st.smile += (smileOf(look) - st.smile) * ease;
      if (!dt || smile !== round(st.smile) || gap !== round(st.gap) || width !== round(st.width) || mouth.dataset.mood !== mood) {
        mouth.dataset.mood = mood;
        mouth.setAttribute("d", lips(st.width, st.smile, st.gap, mood, art));
      }
    };
    drive.current = step;
    return () => { drive.current = null; };
  }, [art, drive, talking, x, h, rise, brow, blush, little, mini]);

  return (
    <g ref={group} transform={`translate(${MIDDLE} ${y})`}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor={little ? iris[0] : lash} /><stop offset=".35" stopColor={little ? iris[1] : iris[0]} />
          <stop offset=".65" stopColor={iris[1]} /><stop offset=".94" stopColor={iris[2]} />
        </linearGradient>
        <linearGradient id={id + "-white"} x1="0" x2="0" y1="0" y2="1">
          {mini ? <>
            <stop stopColor="#b7b3c5"/><stop offset=".42" stopColor="#ccc9d6"/>
            <stop offset=".46" stopColor="#f6f3f2"/><stop offset="1" stopColor="#fdfaf6"/>
          </> : <>
            <stop stopColor="#c5a8b3" /><stop offset=".38" stopColor="#fffafb" /><stop offset="1" stopColor="#fffdfd" />
          </>}
        </linearGradient>
        {mini && <linearGradient id={id + "-liner"} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor={lash}/><stop offset=".58" stopColor={lash}/><stop offset=".87" stopColor="#ac4c43"/>
        </linearGradient>}
        <linearGradient id={id + "-lip"} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#8e3942" /><stop offset=".28" stopColor="#bb5157" />
          <stop offset=".54" stopColor="#ea7d81" /><stop offset="1" stopColor="#ffa4a1" />
        </linearGradient>
      </defs>
      <g data-part="cheeks" style={{ opacity: Math.min(1, (initial.blush ?? blush) * 0.82), transition: "opacity .24s" }}>
        <Blush id={id} blush={1} wide={mini || anchors ? 1.44 : 1} x={x + (little ? 21 : 12)} y={h / 2 + (little ? 23 : 16)} />
        {mini && sides.map((s) => <g key={s} transform={`translate(${s * (x + 13)} ${h / 2 + 15})`}>
          <path d="M-24 22L-13-14M-11 26L0-13M3 24L14-17M18 14L27-20"
            stroke="#e48585" strokeWidth="2.5" opacity=".58"/>
          <path transform={`scale(${s} 1)`} d="M19-28l5 4M25-35l6 3" stroke="#b45950" strokeWidth="3" strokeLinecap="round"/>
        </g>)}
        {!little && !mini && sides.map((s) => <path key={s} transform={`translate(${s * (x + 9)} ${h / 2 + 15})`}
          d="M-15 4 l5 -10 M-4 6 l6 -13 M8 6 l5 -11 M18 3 l3 -7" fill="none" stroke="#dc7379" strokeWidth="2.4" strokeLinecap="round" opacity=".72" />)}
      </g>
      {sides.map((s) => {
        const { white, lash: edge, crease } = eyelid(aperture(initial, s), initialArc, rise, little, art, startingMood);
        const clip = `${id}-lid${s}`;
        const regular = art === "renako" ? { "data-regular": "", display: stunned ? "none" : "inline" } : {};
        return (
          <g key={s} data-part="socket" transform={`translate(${s * x} 0) scale(${s} 1)`}>
            <path data-part="brow" transform={browAt(aperture(initial, s), initial.brow ?? 0)}
              d={art === "renako" ? "M-36 4Q-14-16 27-5Q-9-9-36 8Z" : art === "mai" ? "M-46 6Q-6-19 47-4Q3-13-45 9Z" : little ? "M-37 -2 Q-6 3 37 -1 Q-4 6 -37 0Z" : `M-27 0 Q0 ${-brow.arch * 2} 28 0 Q0 ${-brow.arch * 2 + 7} -27 3Z`} fill={girl.brow} />
            <g transform={`scale(${w / 84} ${h / 65})`}>
              <defs><path id={clip} data-part="white" d={white} />
                <clipPath id={clip + "-clip"}><use href={`#${clip}`} /></clipPath>
              </defs>
              <use {...regular} href={`#${clip}`} fill={`url(#${id}-white)`} />
              <g clipPath={`url(#${clip}-clip)`}>
                <g transform={`translate(${art === "mai" ? -3 : art === "renako" ? -1 : 0} 0) scale(${s} 1)`}>
                  <g data-part="iris" className="duo-gaze" style={{ transform: sight(initial, little) }}>
                    <g data-part="pupil" transform={`scale(${irisScale(startingMood, art)})`}>
                      {art === "renako" && <g data-part="panic" display={stunned ? "inline" : "none"} transform={`rotate(${-s * 17})`}>
                        <ellipse rx="25" ry="32" fill="#c580e1" stroke="#874c9f" strokeWidth="2"/>
                        <ellipse rx="4.5" ry="8" fill="#fff4fa"/>
                      </g>}
                      <g {...regular}>{little ? <TheatreIris id={id} iris={iris} /> : <PortraitIris art={art} id={id} iris={iris} />}</g>
                    </g>
                  </g>
                </g>
              </g>
              <path {...regular} data-part="lash" d={edge} fill={mini ? `url(#${id}-liner)` : lash} />
              <path data-part="crease" d={crease} fill="none" stroke={art === "renako" ? "none" : "#ac635a"} strokeWidth="2" strokeLinecap="round" opacity={aperture(initial, s) * 0.47} />
            </g>
          </g>
        );
      })}
      {anchors ? null : mini ? <rect x="-10" y={art === "mai" ? 41 : 16} width="20" height="20" rx="5" transform={`rotate(39 0 ${art === "mai" ? 51 : 26})`} fill="#fffdf7" opacity=".73"/> : little ? <ellipse cy="54" rx="4.4" ry="5" fill="#fff" opacity=".83" /> :
        <path d={`M0 ${h / 2 + 13}q-3 3 0 5`} fill="none" stroke="#b97366" strokeLinecap="round" strokeWidth="2.4" opacity=".74" />}
      <path data-part="mouth" transform={`translate(0 ${mouthY - y}) scale(${little ? "0.68 0.57" : 1})`}
        d={lips(widthOf(initial), smileOf(initial), initialGap, startingMood, art)} fill={mini ? "#e99b90" : `url(#${id}-lip)`} stroke={mini ? "#664335" : "#924b4d"} strokeWidth={mini ? 3.4 : 3.3} strokeLinejoin="round" />
      <g data-part="sweat" style={{ display: initial.sweat ? "inline" : "none", opacity: 0.83 }}><Sweat x={x + 47} /></g>
    </g>
  );
}
