import { type MutableRefObject, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { cursorPosition, getCurrentWindow, primaryMonitor } from "@tauri-apps/api/window";
import { isTauriRuntime } from "../../api/httpTransport";
import { lookAt } from "../../components/duo/gaze";
import type { TabKey } from "../../types";

type Point = { x: number; y: number };
export type VisibleBounds = { left: number; top: number; right: number; bottom: number; lift: number };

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

/**
 * Starts dragging the pet window. On macOS Rust drives the drag directly via CoreGraphics and
 * emits `pet://dropped` on mouse release (returning `true`); other platforms fall back to Tauri's
 * built-in `startDragging()` (returning `false`).
 */
export async function dragWindow(lift: number, maxLift: number): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  const native = await invoke<boolean>("pet_drag_start_cmd", { lift, maxLift });
  if (native) return true;
  await getCurrentWindow().startDragging();
  return false;
}

/** Fired by Rust when a native macOS drag finishes and settles the window. */
export function onPetDropped(handler: (moved: Point) => void): () => void {
  if (!isTauriRuntime()) return () => undefined;
  const listening = listen<Point>("pet://dropped", (e) => handler(e.payload));
  return () => void listening.then((stop) => stop());
}

/** Current portion of the pet window that lies inside the monitor's work area. */
export async function getPetVisibleBounds(): Promise<VisibleBounds> {
  if (!isTauriRuntime()) {
    return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight, lift: 0 };
  }
  return invoke<VisibleBounds>("pet_visible_bounds_cmd");
}

export function onPetLift(handler: (lift: number) => void): () => void {
  if (!isTauriRuntime()) return () => undefined;
  const listening = listen<number>("pet://lift", (e) => handler(e.payload));
  return () => void listening.then((stop) => stop());
}

export function onPetBounds(handler: (bounds: VisibleBounds) => void): () => void {
  if (!isTauriRuntime()) return () => undefined;
  const listening = listen<VisibleBounds>("pet://bounds", (e) => handler(e.payload));
  return () => void listening.then((stop) => stop());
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
 * through wherever the window is empty: only `data-solid` elements catch them. The app reports
 * the pointer when it moves (see `pet.rs`), so nothing happens here while it rests. Returns
 * when it last moved.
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
    /** Where the window and the pointer are on the desktop, in logical pixels. */
    let origin: Point | null = null;
    let pointer: Point | null = null;
    let catching: boolean | null = null;

    const inside = () => (origin && pointer ? { x: pointer.x - origin.x, y: pointer.y - origin.y } : null);
    const letThrough = () => {
      const at = inside();
      if (!at || dragging.current) return;
      const solid = Boolean(document.elementFromPoint(at.x, at.y)?.closest("[data-solid]"));
      if (solid === catching) return;
      catching = solid;
      void win.setIgnoreCursorEvents(!solid).catch(() => {
        catching = null;
      });
    };
    const locate = async () => {
      const [at, scale] = await Promise.all([win.outerPosition(), win.scaleFactor()]);
      origin = { x: at.x / scale, y: at.y / scale };
      letThrough();
    };
    const begin = async () => {
      await locate();
      const [at, primary] = await Promise.all([cursorPosition(), primaryMonitor()]);
      const scale = primary?.scaleFactor ?? 1;
      pointer ??= { x: at.x / scale, y: at.y / scale };
      letThrough();
    };

    const listening = [
      listen<Point>("pet://pointer", ({ payload }) => {
        pointer = payload;
        movedAt.current = Date.now();
        const at = inside();
        if (at) lookAt(at.x, at.y);
        letThrough();
      }),
      listen<Point>("pet://dropped", () => void locate().catch(() => undefined)),
      win.onMoved(({ payload }) => {
        // Moved already carries the physical position. Avoid two IPC round trips per frame.
        const scale = window.devicePixelRatio || 1;
        origin = { x: payload.x / scale, y: payload.y / scale };
        letThrough();
      })
    ];
    void begin().catch(() => undefined);
    // A bubble can come up under a pointer that rests.
    const again = window.setInterval(letThrough, 250);
    return () => {
      window.clearInterval(again);
      listening.forEach((l) => void l.then((stop) => stop()));
    };
  }, [dragging]);
  return movedAt;
}
