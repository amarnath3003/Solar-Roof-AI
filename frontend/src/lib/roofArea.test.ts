import { describe, expect, it } from "vitest";
import { polygon } from "@turf/helpers";
import { measureRoof } from "./roofArea";
import { buildPanelLayoutContext } from "./panelLayout";
import { shape } from "./project";

const square = (a: number, b: number) =>
  polygon([
    [
      [a, a],
      [b, a],
      [b, b],
      [a, b],
      [a, a],
    ],
  ]).geometry;
describe("usable roof area", () => {
  it("returns null without a primary roof", () =>
    expect(measureRoof(buildPanelLayoutContext([]), 0)).toBeNull());
  it("ignores exclusions when selecting a primary roof", () => {
    const roof = shape(square(0, 0.0001));
    const exclusion = shape(square(-0.0001, 0.0002), true);
    const context = buildPanelLayoutContext([roof, exclusion]);
    expect(context.primaryRoof).toBe(roof.geoJSON);
    expect(measureRoof(context, 0)?.netSqFt).toBe(0);
  });
  it("subtracts overlapping exclusions only once", () => {
    const roof = shape(square(0, 0.0001));
    const exclusion = shape(square(0.000025, 0.000075), true);
    const only = measureRoof(buildPanelLayoutContext([roof, exclusion]), 0)!;
    const overlapping = measureRoof(
      buildPanelLayoutContext([roof, exclusion, { ...exclusion }]),
      0,
    )!;
    expect(overlapping.netSqFt).toBeCloseTo(only.netSqFt);
    expect(only.netSqFt / only.grossSqFt).toBeCloseTo(0.75, 2);
  });
  it("accounts for inset setbacks", () => {
    const roof = shape(square(0, 0.0001));
    const full = measureRoof(buildPanelLayoutContext([roof]), 0)!;
    const inset = measureRoof(buildPanelLayoutContext([roof], [], 1), 0)!;
    expect(inset.grossSqFt).toBeCloseTo(full.netSqFt);
    expect(inset.netSqFt).toBeLessThan(full.netSqFt);
  });
});
