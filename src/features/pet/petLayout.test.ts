import { expect, it } from "vitest";
import { FLOOR, petLayout } from "./petLayout";

const screen = { left: 0, top: 0, right: 480, bottom: 760, lift: 0 };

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
