/** Small synthesised sounds, so there are no audio files to load or license. */
export type Sfx = "tap" | "pat" | "huff" | "open" | "send" | "reply" | "start" | "stop" | "done" | "allDone" | "unlock" | "levelUp" | "deny";

/** One note: frequency (Hz), start (s), length (s), loudness, and an optional pitch it slides to. */
type Note = [freq: number, at: number, length: number, gain: number, slideTo?: number];

const C5 = 523.25;
const D5 = 587.33;
const E5 = 659.25;
const G5 = 783.99;
const A5 = 880;
const B5 = 987.77;
const C6 = 1046.5;
const E6 = 1318.5;
const G6 = 1568;

const SOUNDS: Record<Sfx, Note[]> = {
  tap: [[A5, 0, 0.07, 0.35, E5]],
  pat: [[G5, 0, 0.16, 0.4], [B5, 0.07, 0.22, 0.35]],
  huff: [[420, 0, 0.12, 0.4, 330], [330, 0.13, 0.2, 0.4, 250]],
  open: [[E5, 0, 0.1, 0.3, G5], [C6, 0.06, 0.18, 0.25]],
  send: [[D5, 0, 0.1, 0.3, A5]],
  reply: [[E5, 0, 0.18, 0.3], [A5, 0.1, 0.32, 0.3]],
  start: [[E5, 0, 0.3, 0.35], [B5, 0.14, 0.5, 0.3]],
  stop: [[B5, 0, 0.25, 0.3], [E5, 0.13, 0.45, 0.35]],
  done: [[C5, 0, 0.22, 0.45], [E5, 0.07, 0.24, 0.42], [G5, 0.14, 0.42, 0.42]],
  allDone: [[C5, 0, 0.25, 0.4], [E5, 0.09, 0.25, 0.4], [G5, 0.18, 0.3, 0.4], [C6, 0.27, 0.6, 0.42], [E6, 0.38, 0.75, 0.25], [G6, 0.48, 0.8, 0.14]],
  unlock: [[G5, 0, 0.16, 0.35], [C6, 0.08, 0.2, 0.35], [E6, 0.16, 0.6, 0.3], [G6, 0.24, 0.7, 0.16]],
  levelUp: [[G5, 0, 0.14, 0.4], [G5, 0.14, 0.1, 0.35], [C6, 0.26, 0.6, 0.42], [E5, 0.26, 0.6, 0.3], [G5, 0.26, 0.6, 0.3], [E6, 0.44, 0.7, 0.25]],
  deny: [[260, 0, 0.12, 0.4], [220, 0.12, 0.2, 0.4]]
};

let volume = 0;
let ctx: AudioContext | null = null;

/** 0 (off) to 100. */
export function setSfxVolume(value: number) {
  volume = Math.min(100, Math.max(0, value)) / 100;
}

export function playSfx(name: Sfx) {
  if (volume === 0 || typeof AudioContext === "undefined" || document.hidden) return;
  try {
    ctx ??= new AudioContext();
    // Browsers keep audio suspended until the first tap or key press.
    if (ctx.state === "suspended") void ctx.resume();
    const now = ctx.currentTime + 0.01;
    const master = ctx.createGain();
    master.gain.value = volume * 0.35;
    master.connect(ctx.destination);
    let end = 0;
    for (const [freq, at, length, gain, slideTo] of SOUNDS[name]) {
      // A sine with a quiet octave above it and a fast attack sounds like a music box.
      for (const [ratio, level] of [[1, 1], [2, 0.22], [3, 0.06]]) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        const t = now + at;
        osc.frequency.setValueAtTime(freq * ratio, t);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo * ratio, t + length);
        env.gain.setValueAtTime(0.0001, t);
        env.gain.exponentialRampToValueAtTime(gain * level, t + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, t + length);
        osc.connect(env).connect(master);
        osc.start(t);
        osc.stop(t + length + 0.02);
      }
      end = Math.max(end, at + length);
    }
    window.setTimeout(() => master.disconnect(), (end + 0.3) * 1000);
  } catch {
    // Sound is a nicety; never let it get in the way.
  }
}

/** Reads Japanese with the system's own voice; false if there is none (or the sound is off). */
export function readAloud(text: string, pitch: number): boolean {
  if (volume === 0 || typeof speechSynthesis === "undefined") return false;
  const voices = speechSynthesis.getVoices();
  const voice = voices.find((v) => v.lang.toLowerCase().startsWith("ja"));
  // The list can still be empty on the first call; then the language alone has to do.
  if (voices.length > 0 && !voice) return false;
  const words = new SpeechSynthesisUtterance(text);
  words.lang = "ja-JP";
  if (voice) words.voice = voice;
  words.pitch = pitch;
  words.volume = Math.min(1, volume * 1.6);
  speechSynthesis.cancel();
  speechSynthesis.speak(words);
  return true;
}
