import { useEffect, useRef, type ButtonHTMLAttributes, type PointerEvent } from "react";

export interface PetGestures {
  onTouch: () => void;
  onGrab: () => void;
  onHold: () => void;
  onHover: () => void;
  onPlay: () => void;
}

/** Single clicks stay immediate. Holding still and dragging are mutually exclusive with a click. */
export function usePetGestures(actions: PetGestures, onBrush?: (e: PointerEvent) => void): ButtonHTMLAttributes<HTMLButtonElement> {
  const live = useRef(actions);
  live.current = actions;
  const press = useRef<{ x: number; y: number; held: boolean } | null>(null);
  const delay = useRef(0);
  const cancel = () => {
    window.clearTimeout(delay.current);
    press.current = null;
  };
  useEffect(() => {
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      cancel();
    };
  }, []);

  return {
    "aria-description": "单击打开面板，右键陪我玩，长按互动，拖动换位置",
    onMouseDown(e) {
      // Keep pointer gestures from drawing a keyboard focus ring around the transparent hitbox.
      if (e.button !== 0) return;
      e.preventDefault();
      if (document.activeElement === e.currentTarget) e.currentTarget.blur();
    },
    onPointerEnter(e) {
      if (e.buttons || press.current) return;
      window.clearTimeout(delay.current);
      delay.current = window.setTimeout(() => live.current.onHover(), 850);
    },
    onPointerLeave() {
      if (!press.current) window.clearTimeout(delay.current);
    },
    onPointerDown(e) {
      cancel();
      if (e.button !== 0 || e.ctrlKey) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      press.current = { x: e.clientX, y: e.clientY, held: false };
      delay.current = window.setTimeout(() => {
        if (!press.current) return;
        press.current.held = true;
        live.current.onHold();
      }, 600);
    },
    onPointerMove(e) {
      const start = press.current;
      if (start && e.buttons === 1 && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) {
        cancel();
        live.current.onGrab();
      } else if (!e.buttons && !start) {
        onBrush?.(e);
      }
    },
    onPointerUp() {
      window.clearTimeout(delay.current);
    },
    onPointerCancel: cancel,
    onContextMenu(e) {
      e.preventDefault();
      cancel();
      live.current.onPlay();
    },
    onClick(e) {
      const tap = press.current && !press.current.held;
      cancel();
      if (tap || e.detail === 0) live.current.onTouch();
    }
  };
}
