import type { VisibleBounds } from "./petWindow";

const EDGE = 8;
export const FLOOR = 12;
export type PetLayout = ReturnType<typeof petLayout>;

/** Use the space below the figure near the menu bar. Keep the panel scrollable on short screens. */
export function petLayout(height: number, headroom: number, bounds: VisibleBounds, middle: number) {
  const maxLift = Math.max(0, height - FLOOR - headroom - EDGE);
  const lift = Math.min(maxLift, bounds.lift);
  const floor = FLOOR + lift;
  const feet = height - floor;
  const above = feet - headroom - bounds.top - EDGE;
  const below = bounds.bottom - feet - EDGE * 3;
  const underneath = above < 180 && below > above;
  const room = underneath ? below : above;
  // At maximum zoom the two sides can each have just 136 px. Keep following
  // the figure there and let longer content scroll instead of jumping to the top.
  const pinned = room < 100;
  const bubbleW = Math.min(348, Math.max(0, bounds.right - bounds.left - EDGE * 2));
  const left = Math.max(bounds.left + EDGE, Math.min(bounds.right - bubbleW - EDGE, middle - bubbleW / 2));
  const top = pinned ? bounds.top + EDGE : underneath ? feet + EDGE * 2 : null;
  const bottom = top === null ? floor + headroom : null;
  const bubbleMaxH = Math.max(0, (pinned ? bounds.bottom - bounds.top - EDGE * 2 : room) - 4);
  const tailX = top === null ? Math.min(bubbleW - 22, Math.max(22, middle - left)) : null;
  return { lift, maxLift, floor, left, top, bottom, bubbleW, bubbleMaxH, tailX };
}
