/** Someone who has to be drawn over and over: how often right now (frames per second), and how. */
export interface Dancer {
  rate: () => number;
  run: (now: number) => void;
}

/** Nobody looks that closely at a window that is not in front. */
const ASIDE = 30;

const dancers = new Set<Dancer>();
let timer = 0;
let frame = 0;

/**
 * Everyone is drawn in the same frame, as often as the busiest one needs. Each on her own
 * beat, two girls at half the frame rate would keep the screen busy all the time.
 */
function tick(now: number) {
  dancers.forEach((d) => d.run(now));
  next();
}

function next() {
  if (dancers.size === 0) return;
  const rate = Math.min(Math.max(...[...dancers].map((d) => d.rate())), document.hasFocus() ? Infinity : ASIDE);
  // Sleep through the frames in between, and wake up just before the one that counts.
  const wait = 1000 / rate - 10;
  if (wait < 8) frame = window.requestAnimationFrame(tick);
  else timer = window.setTimeout(() => (frame = window.requestAnimationFrame(tick)), wait);
}

function stop() {
  window.clearTimeout(timer);
  window.cancelAnimationFrame(frame);
}

export function join(dancer: Dancer): () => void {
  dancers.add(dancer);
  stop();
  frame = window.requestAnimationFrame(tick);
  return () => {
    dancers.delete(dancer);
    if (dancers.size === 0) stop();
  };
}
