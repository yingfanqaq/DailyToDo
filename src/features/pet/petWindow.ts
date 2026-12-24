import { type MutableRefObject, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { cursorPosition, getCurrentWindow, primaryMonitor } from "@tauri-apps/api/window";
import { isTauriRuntime } from "../../api/httpTransport";
import { lookAt } from "../../components/duo/gaze";
import type { TabKey } from "../../types";

/** The figures have a window of their own; in a plain browser `?pet` shows them for a look. */
export function isPetWindow(): boolean {
  return isTauriRuntime() ? getCurrentWindow().label === "pet" : new URLSearchParams(window.location.search).has("pet");
}

export async function setPetOpen(open: boolean): Promise<void> {
  if (isTauriRuntime()) await invoke("set_pet_open_cmd", { open });
}

export async function showMain(tab?: TabKey): Promise<void> {
  if (isTauriRuntime()) await invoke("show_main_cmd", { tab: tab ?? null });
}

/** The figures asked the main window to open a page. */
export function onOpenTab(handler: (tab: TabKey) => void): () => void {
  const listening = listen<TabKey>("app://open-tab", (e) => handler(e.payload));
  return () => void listening.then((stop) => stop());
}

/** Hands the window to the pointer; the promise is about the start of the drag, not its end. */
export async function dragWindow(): Promise<void> {
  if (isTauriRuntime()) await getCurrentWindow().startDragging();
}

/** Tells how far the window has just moved, in screen pixels, while it is being dragged. */
export function onWindowMove(handler: (dx: number, dy: number) => void): () => void {
  if (!isTauriRuntime()) return () => undefined;
  let last: { x: number; y: number; at: number } | null = null;
  const listening = getCurrentWindow().onMoved(({ payload: { x, y } }) => {
    const now = Date.now();
    const scale = window.devicePixelRatio || 1;
    if (last && now - last.at < 200) handler((x - last.x) / scale, (y - last.y) / scale);
    last = { x, y, at: now };
  });
  return () => void listening.then((stop) => stop());
}

/** Puts the window back on the screen if needed; returns how far it moved. */
export async function windowDropped(): Promise<{ x: number; y: number }> {
  return isTauriRuntime() ? invoke("pet_dropped_cmd") : { x: 0, y: 0 };
}

/**
 * Follows the pointer over the whole desktop, so the figures can look at it, and lets clicks
 * through wherever the window is empty: only `data-solid` elements catch them. Returns when
 * the pointer last moved.
 */
export function useDesktopPointer(dragging: MutableRefObject<boolean>): MutableRefObject<number> {
  const movedAt = useRef(Date.now());
  useEffect(() => {
    if (!isTauriRuntime()) {
      const onMove = () => {
        movedAt.current = Date.now();
      };
      window.addEventListener("pointermove", onMove, { passive: true });
      return () => window.removeEventListener("pointermove", onMove);
    }
    const win = getCurrentWindow();
    let stopped = false;
    let timer = 0;
    let origin: { x: number; y: number; cursorScale: number } | null = null;
    let last = { x: NaN, y: NaN };
    let catching: boolean | null = null;

    const locate = async () => {
      const [at, scale, primary] = await Promise.all([win.outerPosition(), win.scaleFactor(), primaryMonitor()]);
      // The pointer is reported in the first screen's pixels, the window in those of its own.
      return { x: at.x / scale, y: at.y / scale, cursorScale: primary?.scaleFactor ?? scale };
    };
    const tick = async () => {
      try {
        origin ??= await locate();
        const p = await cursorPosition();
        const x = p.x / origin.cursorScale - origin.x;
        const y = p.y / origin.cursorScale - origin.y;
        if (x !== last.x || y !== last.y) {
          last = { x, y };
          movedAt.current = Date.now();
          lookAt(x, y);
        }
        if (!dragging.current) {
          const solid = Boolean(document.elementFromPoint(x, y)?.closest("[data-solid]"));
          if (solid !== catching) {
            await win.setIgnoreCursorEvents(!solid);
            catching = solid;
          }
        }
      } catch {
        // The window is on its way out, or the system is busy: try again on the next round.
      }
      if (!stopped) timer = window.setTimeout(tick, Date.now() - movedAt.current < 3000 ? 70 : 250);
    };
    const moved = win.onMoved(() => {
      origin = null;
    });
    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      void moved.then((stop) => stop());
    };
  }, [dragging]);
  return movedAt;
}
