import { describe, expect, it } from "vitest";
import {
  PANEL_TYPES,
  buildPanelLayoutContext,
  createPanelFeatureAtCenter,
  validatePanelPlacement,
} from "./panelLayout";
import type { ObstacleMarker, RoofElement } from "@/types";

// Roughly 44m x 44m square roof at the equator ([lng, lat] ring).
const ROOF_SIZE_DEG = 0.0004;

function makeRoofElement(id: number, sizeDeg = ROOF_SIZE_DEG): RoofElement {
  return {
    id,
    layerId: id,
    type: "polygon",
    geoJSON: {
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [0, 0],
            [sizeDeg, 0],
            [sizeDeg, sizeDeg],
            [0, sizeDeg],
            [0, 0],
          ],
        ],
      },
    },
    style: { color: "#fff" },
    source: "manual",
  };
}

function makeObstacle(id: number, lat: number, lng: number): ObstacleMarker {
  return {
    id,
    layerId: id,
    type: "obstacle",
    position: [lat, lng],
    label: "Obstacle",
    source: "manual",
  };
}

describe("buildPanelLayoutContext", () => {
  it("returns no primary roof for empty input", () => {
    const context = buildPanelLayoutContext([], []);
    expect(context.primaryRoof).toBeNull();
  });

  it("selects the largest polygon as the primary roof", () => {
    const small = makeRoofElement(1, ROOF_SIZE_DEG / 4);
    const large = makeRoofElement(2, ROOF_SIZE_DEG);
    const context = buildPanelLayoutContext([small, large], []);

    expect(context.primaryRoof).not.toBeNull();
    const ring = (context.primaryRoof!.geometry as GeoJSON.Polygon)
      .coordinates[0];
    expect(Math.max(...ring.map(([lng]) => lng))).toBeCloseTo(
      ROOF_SIZE_DEG,
      10,
    );
  });
});

describe("validatePanelPlacement", () => {
  it("rejects a panel that spans a notch even if all its corners are inside", () => {
    const ring = [
      [0, 0],
      [10, 0],
      [10, 10],
      [6, 10],
      [6, 4],
      [4, 4],
      [4, 10],
      [0, 10],
      [0, 0],
    ];
    const roof: RoofElement = {
      ...makeRoofElement(1),
      geoJSON: {
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [ring] },
        properties: {},
      },
    };
    const panel: GeoJSON.Feature<GeoJSON.Polygon> = {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [2, 6],
            [8, 6],
            [8, 8],
            [2, 8],
            [2, 6],
          ],
        ],
      },
      properties: {},
    };
    expect(
      validatePanelPlacement(panel, buildPanelLayoutContext([roof])).failures,
    ).toContain("outside-roof");
  });

  const roofCenter = { lat: ROOF_SIZE_DEG / 2, lng: ROOF_SIZE_DEG / 2 };

  it("reserves the entire measured obstacle, even beyond the marker", () => {
    const o: ObstacleMarker = {
      ...makeObstacle(22, 0.0002, 0.0001),
      footprint: {
        type: "Polygon",
        coordinates: [
          [
            [0.00007, 0.00018],
            [0.00026, 0.00018],
            [0.00026, 0.00022],
            [0.00007, 0.00022],
            [0.00007, 0.00018],
          ],
        ],
      },
    };
    const context = buildPanelLayoutContext([makeRoofElement(1)], [o]);
    const panel = createPanelFeatureAtCenter(
      { lat: 0.0002, lng: 0.00024 },
      "standard-residential",
    );
    expect(validatePanelPlacement(panel, context).failures).toContain(
      "intersects-exclusion",
    );
  });

  it("does not place a panel across an accepted interior line", () => {
    const roof = makeRoofElement(1);
    const seam: RoofElement = {
      ...makeRoofElement(2),
      type: "roof-line",
      geoJSON: {
        type: "Feature",
        properties: {},
        geometry: {
          type: "LineString",
          coordinates: [
            [0.0002, 0],
            [0.0002, 0.0004],
          ],
        },
      },
    };
    const context = buildPanelLayoutContext([roof, seam]);
    const panel = createPanelFeatureAtCenter(
      roofCenter,
      "standard-residential",
    );
    expect(validatePanelPlacement(panel, context).failures).toContain(
      "intersects-exclusion",
    );
  });

  it("fails with missing-roof when no primary roof exists", () => {
    const context = buildPanelLayoutContext([], []);
    const panel = createPanelFeatureAtCenter(
      roofCenter,
      "standard-residential",
    );
    const validation = validatePanelPlacement(panel, context);

    expect(validation.isValid).toBe(false);
    expect(validation.failures).toContain("missing-roof");
  });

  it("accepts a panel centered inside the roof", () => {
    const context = buildPanelLayoutContext([makeRoofElement(1)], []);
    const panel = createPanelFeatureAtCenter(
      roofCenter,
      "standard-residential",
    );
    const validation = validatePanelPlacement(panel, context);

    expect(validation.failures).toEqual([]);
    expect(validation.isValid).toBe(true);
  });

  it("rejects a panel placed outside the roof", () => {
    const context = buildPanelLayoutContext([makeRoofElement(1)], []);
    const panel = createPanelFeatureAtCenter(
      { lat: 1, lng: 1 },
      "standard-residential",
    );
    const validation = validatePanelPlacement(panel, context);

    expect(validation.isValid).toBe(false);
    expect(validation.failures).toContain("outside-roof");
  });

  it("rejects overlapping panels", () => {
    const context = buildPanelLayoutContext([makeRoofElement(1)], []);
    const first = createPanelFeatureAtCenter(
      roofCenter,
      "standard-residential",
    );
    const second = createPanelFeatureAtCenter(
      roofCenter,
      "standard-residential",
    );
    const validation = validatePanelPlacement(second, context, [first]);

    expect(validation.isValid).toBe(false);
    expect(validation.failures).toContain("intersects-panel");
  });

  it("rejects a panel overlapping an obstacle clearance zone", () => {
    const context = buildPanelLayoutContext(
      [makeRoofElement(1)],
      [makeObstacle(2, roofCenter.lat, roofCenter.lng)],
    );
    const panel = createPanelFeatureAtCenter(
      roofCenter,
      "standard-residential",
    );
    const validation = validatePanelPlacement(panel, context);

    expect(validation.isValid).toBe(false);
    expect(validation.failures).toContain("intersects-exclusion");
  });
});

describe("PANEL_TYPES", () => {
  it("defines positive physical dimensions for every panel type", () => {
    Object.values(PANEL_TYPES).forEach((panelType) => {
      expect(panelType.widthM).toBeGreaterThan(0);
      expect(panelType.heightM).toBeGreaterThan(0);
      expect(panelType.kw).toBeGreaterThan(0);
    });
  });
});
