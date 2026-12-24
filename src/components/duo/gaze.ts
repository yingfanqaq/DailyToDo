import { type RefObject, useEffect, useRef } from "react";

type Point = { x: number; y: number };

/** Where everyone is looking (client coordinates); null once nothing has moved for a while. */
let target: Point | null = null;
let idleTimer: number | null = null;
let frame: number | null = null;
const watchers = new Set<() => void>();

const REST_AFTER_MS = 4000;

function look(point: Point | null) {
  target = point;
  if (idleTimer !== null) window.clearTimeout(idleTimer);
  idleTimer = point ? window.setTimeout(() => look(null), REST_AFTER_MS) : null;
  frame ??= window.requestAnimationFrame(() => {
    frame = null;
    watchers.forEach((w) => w());
  });
}

/** Points everyone's eyes somewhere, for a window that has to be told where the pointer is. */
export const lookAt = (x: number, y: number) => look({ x, y });

const onPointer = (e: PointerEvent) => look({ x: e.clientX, y: e.clientY });
/** While the user types, they read along. */
const onType = (e: Event) => {
  if (!(e.target instanceof HTMLElement)) return;
  const r = e.target.getBoundingClientRect();
  look({ x: r.left + Math.min(r.width, 160), y: r.top + r.height / 2 });
};

function watch(w: () => void): () => void {
  if (watchers.size === 0) {
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerdown", onPointer, { passive: true });
    window.addEventListener("input", onType, { passive: true });
  }
  watchers.add(w);
  return () => {
    watchers.delete(w);
    if (watchers.size > 0) return;
    window.removeEventListener("pointermove", onPointer);
    window.removeEventListener("pointerdown", onPointer);
    window.removeEventListener("input", onType);
    if (idleTimer !== null) window.clearTimeout(idleTimer);
    if (frame !== null) window.cancelAnimationFrame(frame);
    idleTimer = frame = target = null;
  };
}

/**
 * Lets a drawing follow the pointer by setting --gx / --gy (-1..1) on it, without
 * re-rendering. `rest` is where it looks when nothing moves; with `onLook` the caller moves it.
 */
export function useGaze(ref: RefObject<SVGElement>, rest: Point = { x: 0, y: 0 }, onLook?: (x: number, y: number) => void) {
  const { x: restX, y: restY } = rest;
  const tell = useRef(onLook);
  tell.current = onLook;
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const update = () => {
      const el = ref.current;
      if (!el) return;
      let gx = restX;
      let gy = restY;
      if (target) {
        const r = el.getBoundingClientRect();
        const dx = target.x - (r.left + r.width / 2);
        const dy = target.y - (r.top + r.height * 0.45);
        const reach = Math.max(180, Math.hypot(dx, dy));
        gx = dx / reach;
        gy = dy / reach;
      }
      el.toggleAttribute("data-resting", !target);
      if (tell.current) return tell.current(gx, gy);
      el.style.setProperty("--gx", gx.toFixed(3));
      el.style.setProperty("--gy", gy.toFixed(3));
    };
    update();
    return watch(update);
  }, [ref, restX, restY]);
}
