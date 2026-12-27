import { type MutableRefObject, useId, useLayoutEffect, useRef } from "react";
import type { Girl } from "./cast";
import { Blush, drift, type Expression, Sweat } from "./Face";
import { lookOn, type Look, type Parts, temperOf } from "./features";
import { isTheatre, MIDDLE } from "./rig/skin";

/** Register with the puppet's clock, so no second animation loop runs behind the canvas. */
export type EyeDrive = MutableRefObject<((dt: number, mood: Expression, wink: number, eyeOpen?: number, jaw?: number, follow?: boolean) => void) | null>;

interface Study {
  // Half separation, width, height, rise of the outer corner, offset from the original eye line.
  eye: [number, number, number, number, number];
  // Shadow, midtone and reflected light.
  iris: [string, string, string];
  lash: string;
  lip: number;
}

export const EYES: Record<string, Study> = {
  mai:       { eye: [101, 119, 67, 13, 26], iris: ["#241a52", "#384991", "#79cefe"], lash: "#472933", lip: 47 },
  renako:    { eye: [89, 102, 86, 3, -13], iris: ["#4b2554", "#9261ae", "#ebc4ff"], lash: "#582e51", lip: 7 },
  haruka:    { eye: [83, 86, 81, -6, 1], iris: ["#381d2a", "#702d48", "#ff95a2"], lash: "#492331", lip: -13 },
  yu:        { eye: [87, 91, 86, 4, -1], iris: ["#172634", "#23535a", "#7ddc96"], lash: "#492c2d", lip: -3 },
  kano:      { eye: [91, 100, 90, 3, 9], iris: ["#131032", "#293e7c", "#91d9ff"], lash: "#462836", lip: 16 },
  mahoro:    { eye: [90, 94, 85, 6, -28], iris: ["#432448", "#786bb0", "#96e4ff"], lash: "#603744", lip: -7 },
  shimamura: { eye: [98, 108, 84, -7, 10], iris: ["#36223b", "#806486", "#ffcde4"], lash: "#352025", lip: 32 },
  adachi:    { eye: [98, 110, 95, 4, -3], iris: ["#172037", "#38617b", "#c4f8fa"], lash: "#201b2b", lip: 12 }
};

/** Upper and lower curves share corners. When the eye closes the iris stays round behind the lid. */
export function eyelid(open: number, arc: number, rise: number, little = false, art?: string) {
  if (art === "mai") {
    const corner = 6 - rise * 1.35 * open;
    const inner = 6 + 5 * open;
    const upper = (22 - 50 * arc) * (1 - open) - 33 * open;
    const lower = upper + 68 * open;
    const edge = `M-43 ${inner} C-36 ${upper + 8 * open} 22 ${upper - 6 * open} 43 ${corner}`;
    return {
      white: `${edge} C22 ${lower - 6 * open} -36 ${lower + 8 * open} -43 ${inner}Z`,
      lash: `${edge} L${43 + open * 12} ${corner - 8 * open} C27 ${upper - 27} -29 ${upper - 11} -43 ${inner}Z`,
      crease: `M-33 ${upper + 7}Q-9 ${upper - 19} 9 ${upper - 12}`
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
  if (art === "renako" && mood === "surprise") {
    const h = 29 * gap;
    return `M-35 8 Q0 ${-h * 2} 34 7 Q40 ${h} 24 ${h * .65} Q0 7 -24 ${h * .65} Q-39 ${h} -35 8Z`;
  }
  if (art === "mai" && mood === "cry") {
    const h = 38 * gap;
    return `M-47 17Q-50 ${-h} -31 ${-h}Q-16 ${-h * .51} 0 ${-h}Q15 ${-h * .44} 30 ${-h}Q47 ${-h} 48 18Q38 ${1.4*h} 18 ${h}Q1 ${h*.51} -14 ${h}Q-38 ${1.5*h} -47 17Z`;
  }
  if (art === "mai" && smile > .5) {
    const x = width * 1.36;
    return `M${-x} 0Q0 ${-7*gap} ${x} 0Q1 ${10+51*gap} ${-x} 0Z`;
  }
  if (gap > 0.06 && (mood === "cry" || mood === "surprise")) {
    const x = width * (art === "renako" ? 1.61 : 0.85);
    const height = gap * (art === "renako" ? 53 : 30);
    const tremble = (mood === "cry" || art === "renako") ? 0.67 : 1;
    if (art === "renako" && mood === "cry") {
      return `M${-x} 5 C${-x*.94} ${-height} -9 ${-height*.75} 0 ${-height*.61} C14 ${-height*.76} ${x} ${-height*.6} ${x} 6 Q${x} ${height*.98} 0 ${height*.84} Q${-x} ${height*.9} ${-x} 5Z`;
    }
    return `M${-x} 0 Q${-0.9*x} ${-height*.73} 0 ${-height*.48*tremble} Q${x*.9} ${-height*.73} ${x} 0 C${1.34*x} ${height} ${.65*x} ${height} 0 ${height*.72*tremble} C${-.65*x} ${height} ${-1.34*x} ${height} ${-x} 0Z`;
  }
  if (gap > .22 && smile > 0.5 && (art === "renako" || art === "yu" || art === "haruka")) {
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
const gapOf = ({ mouth }: Look) => mouth === "laugh" ? 1 : mouth === "oh" || mouth === "talk" ? 0.7 : mouth === "mouth" ? 0.52 : 0;
const widthOf = ({ mouth }: Look) => mouth === "oh" ? 8 : mouth === "rest" ? 11 : mouth === "laugh" ? 26 : 19;
const round = (v: number) => Math.round(v * 100) / 100;
const sides = [-1, 1];

function PortraitIris({ art, id, iris }: { art: string; id: string; iris: Study["iris"] }) {
  if (art === "renako") return <>
    <ellipse cy="1" rx="27" ry="30" fill={`url(#${id})`} stroke={iris[0]} strokeWidth="2"/>
    <ellipse cy="-5" rx="8.5" ry="13" fill="#4a2148"/>
    <path d="M-24 12Q-8 5 1 13Q11 7 23 12Q14 31-1 29Q-16 28-24 12" fill="#e6c2fa"/>
    <circle cx="-5" cy="-13" r="9.5" fill="#fffcff"/><circle cx="4" cy="1" r="4" fill="#fff7e7"/>
    <ellipse cx="13" cy="13" rx="6" ry="4" fill="#ffedff"/>
  </>;
  if (art === "mai") return <>
    <ellipse cy="-1" rx="24" ry="34" fill={`url(#${id})`} stroke="#252042" strokeWidth="2"/>
    <ellipse cy="-4" rx="9.5" ry="17" fill="#211537"/>
    <path d="M-21 15L-10 10L-4 16L3 11L12 14L20 10L16 23L8 29H-8Z" fill="#80d7ff"/>
    <path d="M5-24L19-21L14-12L4-14Z" fill="#9051b8"/>
    <path fill="#ecffff" d="M-18-14l5-6 6 3-3 6-6 1ZM-16 12l6-4 2 6-3 3ZM5 22l5-6 6 3-4 6Z"/>
  </>;
  if (art === "mahoro") return <>
    <ellipse cy="-1" rx="28" ry="33" fill={`url(#${id})`} stroke="#46345d" strokeWidth="1.7"/>
    <ellipse cy="-6" rx="11" ry="17" fill="#3b245c" opacity=".7"/>
    <path fill="#afeaff" d="M-25 8Q-7 27 25 6Q17 36-6 29Q-22 25-25 8"/>
    <ellipse fill="white" cx="-7" cy="-16" rx="7" ry="10"/>
    <path fill="#fff" d="M-18 8l2 4 4 2-4 2-2 5-2-5-4-2 4-2ZM16-13l2 4 4 1-4 2-2 5-1-5-4-2 4-1Z"/>
    <ellipse fill="#e1fbff" cy="21" rx="9" ry="6"/>
    <circle fill="#fff" cx="17" cy="10" r="3"/>
  </>;
  const school = art === "yu" || art === "haruka";
  const singer = art === "kano";
  const rx = school ? 27 : 29;
  return (
    <>
      <ellipse cy="-1" rx={rx} ry="32.5" fill={`url(#${id})`} stroke={iris[0]} strokeWidth="2.3" />
      <ellipse cy={school ? -10 : -7} rx={school ? 16 : singer ? 17 : 10} ry={school ? 21 : 17} fill={iris[0]} opacity=".91" />
      <path d={school ? "M-21 7Q-1 26 21 6Q15 29 0 28Q-16 28-21 7" : "M-22 12Q-7 3 0 14Q9 5 22 13Q6 38-15 24Z"} fill={iris[2]} opacity=".79"/>
      {singer && <g fill="#fff0ca"><circle r="1.8" cx="10" cy="9"/><circle r="1.3" cx="-14" cy="3"/><circle cx="15" cy="-5" r="1.3"/></g>}
      <ellipse cx="-11" cy="-16" rx={school ? 7 : 10} ry={school ? 8 : 7.5} fill="white" transform="rotate(-15 -11 -16)" />
      <circle cx={school ? 10 : 16} cy={school ? 16 : 6} r={school ? 2.6 : 3.8} fill="white" />
      {!school && <circle cx="-18" cy="-2" r="2.8" fill="white" opacity=".92" />}
    </>
  );
}

const irisScale = (mood: Expression, art: string) => mood === "surprise" ? (art === "renako" ? 0.92 : 0.73) : mood === "cry" ? (art === "mai" ? .8 : 1.13) : 1;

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
  girl: Girl; parts: Parts; expression: Expression; talking: boolean; drive?: EyeDrive;
}) {
  const id = useId().replace(/:/g, "");
  const group = useRef<SVGGElement>(null);
  const { art } = girl;
  const { brow, blush } = temperOf(art);
  const { eye: [x, w, h, rise, dy], iris, lash, lip } = EYES[art];
  const little = isTheatre(art);
  const mini = art === "mai" || art === "renako";
  const stunned = art === "renako" && expression === "surprise";
  const y = parts.eye[1] + dy;
  const browAt = (open: number, tilt: number) => {
    const lift = little ? 37 : 21;
    return `translate(${little ? -4 : 0} ${-h / 2 - lift + 9 * (1 - open)}) rotate(${brow.tilt + tilt * (little ? 1.2 : 0.7)})`;
  };
  // When animated, keep JSX from overwriting a half-closed lid on each parent render.
  const first = useRef(expression);
  const initial = lookOn(art, drive ? first.current : expression);
  const state = useRef({
    elapsed: 0, blinkIn: 1.5 + Math.random() * 3, smile: smileOf(initial), gap: gapOf(initial),
    width: widthOf(initial), tilt: initial.brow ?? 0, arc: Number(initial.eyes === "arc"),
    open: sides.map((s) => aperture(initial, s)), gaze: "", mood: expression
  });

  useLayoutEffect(() => {
    if (!drive || !group.current) return;
    const root = group.current;
    const paths = (name: string) => root.querySelectorAll<SVGElement>(`[data-part="${name}"]`);
    const white = paths("white"), lashes = paths("lash"), brows = paths("brow"), eyes = paths("iris"), creases = paths("crease");
    const pupils = paths("pupil");
    const mouth = paths("mouth")[0], cheeks = paths("cheeks")[0], sweat = paths("sweat")[0];
    const st = state.current;
    const step = (dt: number, mood: Expression, wink: number, eyeOpen?: number, jaw = -1, follow = false) => {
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
      const gaze = follow ? drift(little ? 9 : 7).transform : sight(look, little);
      for (const [i, side] of sides.entries()) {
        const before = round(st.open[i]);
        st.open[i] += (aperture(look, side) - st.open[i]) * ease;
        const closed = Math.max(blink, side === 1 ? wink : 0);
        const open = round(st.open[i] * (1 - closed));
        const arc = Math.max(round(st.arc), side === 1 ? wink : 0);
        const key = `${open} ${arc}`;
        if (white[i].dataset.pose !== key) {
          const shape = eyelid(open, arc, rise, little, art);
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
        cheeks.style.opacity = String(Math.min(1, (look.blush ?? blush) * 0.82));
        sweat.style.display = look.sweat ? "inline" : "none";
        st.mood = mood;
      }
      const voice = talking ? 0.45 + 0.31 * Math.sin(30 * st.elapsed) + 0.16 * Math.sin(17 * st.elapsed) : 0;
      const animated = jaw >= 0 && !talking;
      const gapGoal = talking ? Math.max(0, voice) : animated ? jaw : gapOf(look);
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
  }, [art, drive, talking, h, rise, brow, blush, little]);

  return (
    <g ref={group} transform={`translate(${MIDDLE} ${y})`}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor={little ? iris[0] : lash} /><stop offset=".35" stopColor={little ? iris[1] : iris[0]} />
          <stop offset=".65" stopColor={iris[1]} /><stop offset=".94" stopColor={iris[2]} />
        </linearGradient>
        <linearGradient id={id + "-white"} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#c5a8b3" /><stop offset=".38" stopColor="#fffafb" /><stop offset="1" stopColor="#fffdfd" />
        </linearGradient>
        <linearGradient id={id + "-lip"} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#8e3942" /><stop offset=".28" stopColor="#bb5157" />
          <stop offset=".54" stopColor="#ea7d81" /><stop offset="1" stopColor="#ffa4a1" />
        </linearGradient>
      </defs>
      <g data-part="cheeks" style={{ opacity: Math.min(1, (initial.blush ?? blush) * 0.82), transition: "opacity .24s" }}>
        <Blush id={id} blush={1} wide={mini ? 1.44 : 1} x={x + (little ? 21 : 12)} y={h / 2 + (little ? 23 : 16)} />
        {mini && sides.map(s=><path key={s} d="M-25 12L-13-16M-15 15L-4-15M-4 16L7-13M6 12L16-14M16 14L27-13"
          transform={`translate(${s * (x + 15)} ${h / 2 + 15})`} stroke="#de737b" strokeWidth="3" opacity=".65"/>)}
        {!little && !mini && sides.map((s) => <path key={s} transform={`translate(${s * (x + 9)} ${h / 2 + 15})`}
          d="M-15 4 l5 -10 M-4 6 l6 -13 M8 6 l5 -11 M18 3 l3 -7" fill="none" stroke="#dc7379" strokeWidth="2.4" strokeLinecap="round" opacity=".72" />)}
      </g>
      {sides.map((s) => {
        const { white, lash: edge, crease } = eyelid(aperture(initial, s), Number(initial.eyes === "arc"), rise, little, art);
        const clip = `${id}-lid${s}`;
        return (
          <g key={s} transform={`translate(${s * x} 0) scale(${s} 1)`}>
            <path data-part="brow" transform={browAt(aperture(initial, s), initial.brow ?? 0)}
              d={little ? "M-37 -2 Q-6 3 37 -1 Q-4 6 -37 0Z" : `M-27 0 Q0 ${-brow.arch * 2} 28 0 Q0 ${-brow.arch * 2 + 7} -27 3Z`} fill={girl.brow} />
            <g transform={`scale(${w / 84} ${h / 65})`}>
              <defs><path id={clip} data-part="white" d={white} />
                <clipPath id={clip + "-clip"}><use href={`#${clip}`} /></clipPath>
              </defs>
              <use href={`#${clip}`} fill={stunned ? "none" : `url(#${id}-white)`} />
              <g clipPath={`url(#${clip}-clip)`}>
                <g transform={`scale(${s} 1)`}>
                  <g data-part="iris" className="duo-gaze" style={{ transform: sight(initial, little) }}>
                    <g data-part="pupil" transform={`scale(${irisScale(expression, art)})`}>
                      {stunned ? <g transform={`rotate(${-s * 17})`}>
                        <ellipse rx="25" ry="32" fill="#c580e1" stroke="#874c9f" strokeWidth="2"/>
                        <ellipse rx="4.5" ry="8" fill="#fff4fa"/>
                      </g> : little ? <TheatreIris id={id} iris={iris} /> : <PortraitIris art={art} id={id} iris={iris} />}
                    </g>
                  </g>
                </g>
              </g>
              <path data-part="lash" d={edge} fill={stunned ? "none" : lash} />
              <path data-part="crease" d={crease} fill="none" stroke={mini ? "none" : "#ac635a"} strokeWidth="2" strokeLinecap="round" opacity={aperture(initial, s) * 0.47} />
            </g>
          </g>
        );
      })}
      {mini ? art === "mai" && <circle cx="2" cy="56" r="3.4" fill="#795543" /> : little ? <ellipse cy="54" rx="4.4" ry="5" fill="#fff" opacity=".83" /> :
        <path d={`M0 ${h / 2 + 13}q-3 3 0 5`} fill="none" stroke="#b97366" strokeLinecap="round" strokeWidth="2.4" opacity=".74" />}
      <path data-part="mouth" transform={`translate(0 ${parts.mouth + lip - y}) scale(${little ? "0.68 0.57" : 1})`}
        d={lips(widthOf(initial), smileOf(initial), gapOf(initial), expression, art)} fill={mini ? "#ef998a" : `url(#${id}-lip)`} stroke={mini ? "#71363b" : "#924b4d"} strokeWidth={mini ? 4 : 3.3} strokeLinejoin="round" />
      <g data-part="sweat" style={{ display: initial.sweat ? "inline" : "none", opacity: 0.83 }}><Sweat x={x + 47} /></g>
    </g>
  );
}
