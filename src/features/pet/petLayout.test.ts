import { expect, it } from "vitest";
import { FLOOR, petLayout } from "./petLayout";

const screen = { left: 0, top: 0, right: 480, bottom: 760, lift: 0 };

it("moves the bubble with the figure on every step of an upward and downward drag", () => {
  const headroom = 242 * 0.8;
  const steps = [0, 138, 276, 415, 508.4, 546.4, 700];
  for (const lift of [...steps, ...steps.slice().reverse()]) {
    const layout = petLayout(760, headroom, { ...screen, lift }, 240);
    const feet = 760 - layout.floor;
    expect(feet).toBeCloseTo(760 - FLOOR - Math.min(lift, layout.maxLift));
    if (layout.top === null) {
      expect(760 - layout.bottom!).toBeCloseTo(feet - headroom);
    } else {
      expect(layout.bottom).toBeNull();
      expect(layout.top - feet).toBeCloseTo(16);
    }
  }
});

it("stays attached when switching sides with the tallest figure at 150%", () => {
  const headroom = 304 * 1.5;
  for (let lift = 0; lift <= 284; lift += 2) {
    const layout = petLayout(760, headroom, { ...screen, lift }, 240);
    if (layout.top !== null) expect(layout.top).toBe(760 - layout.floor + 16);
    else expect(layout.bottom).toBe(layout.floor + headroom);
  }
});

it("fits the figure above its panel at the menu bar for every supported zoom", () => {
  for (const body of [110, 200, 242, 282, 304]) {
    for (let step = 11; step <= 30; step++) {
      const headroom = body * step / 20;
      const layout = petLayout(760, headroom, { ...screen, lift: 700 }, 240);
      const feet = 760 - FLOOR - layout.lift;
      expect(feet - headroom).toBeCloseTo(8);
      expect(layout.top).toBeGreaterThan(feet);
      expect(layout.top! + layout.bubbleMaxH).toBeLessThan(screen.bottom);
      expect(layout.bubbleMaxH).toBeGreaterThan(150);
    }
  }
});

it("keeps panels and controls inside the visible edges and above a resting figure", () => {
  for (const bounds of [{ ...screen, left: 180 }, { ...screen, right: 300 }]) {
    for (const middle of [10, 470]) {
      const layout = petLayout(760, 240, bounds, middle);
      expect(layout.top).toBeNull();
      expect(layout.tailX).not.toBeNull();
      expect(layout.left).toBeGreaterThan(bounds.left);
      expect(layout.left + layout.bubbleW).toBeLessThan(bounds.right);
      expect(layout.bubbleMaxH + 240 + FLOOR).toBeLessThan(760);
    }
  }
});
