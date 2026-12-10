import { describe, expect, it } from "vitest";
import { coveredArea } from "./mapSnapshot";
import { canCloseTrace, canTraceTo } from "./traceGeometry";

describe("trace geometry", () => {
  const poly = [
    { x: 10, y: 10 },
    { x: 80, y: 10 },
    { x: 80, y: 70 },
  ];
  it("blocks crossing and duplicate points", () => {
    expect(canTraceTo(poly, { x: 20, y: 3 })).toBe(false);
    expect(canTraceTo(poly, { x: 80, y: 70 })).toBe(false);
    expect(canTraceTo(poly, { x: 14, y: 75 })).toBe(true);
  });
  it("closes valid concave outlines and rejects degenerate ones", () => {
    expect(canCloseTrace([...poly, { x: 45, y: 45 }, { x: 10, y: 70 }])).toBe(
      true,
    );
    expect(
      canCloseTrace([
        { x: 10, y: 10 },
        { x: 20, y: 20 },
        { x: 30, y: 30 },
      ]),
    ).toBe(false);
  });
  it("does not double-count overlapping imagery", () => {
    expect(
      coveredArea([
        { x: 0, y: 0, width: 80, height: 100 },
        { x: 60, y: 0, width: 30, height: 100 },
        { x: 90, y: 0, width: 10, height: 30 },
      ]),
    ).toBe(9300);
  });
});
