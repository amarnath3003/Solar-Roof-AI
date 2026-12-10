import area from "@turf/area";
import difference from "@turf/difference";
import { featureCollection } from "@turf/helpers";
import type { PanelLayoutContext, RoofAreaSummary } from "@/types";

export function measureRoof(
  context: PanelLayoutContext,
  obstacleCount: number,
): RoofAreaSummary | null {
  const { primaryRoof, usableRoof, exclusionZones } = context;
  if (!primaryRoof) return null;
  const cuts = exclusionZones.filter(
    (f): f is GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> =>
      f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon",
  );
  // Difference clips overlapping obstacles and setbacks exactly once. Lines only constrain placement.
  const available =
    usableRoof && cuts.length
      ? difference(featureCollection([usableRoof, ...cuts]))
      : usableRoof;
  const grossSqFt = area(primaryRoof) * 10.76391;
  const netSqFt = available
    ? Math.min(grossSqFt, area(available) * 10.76391)
    : 0;
  return {
    grossSqFt,
    netSqFt,
    blockedSqFt: grossSqFt - netSqFt,
    roofShapeCount: 1,
    obstacleCount,
    obstacleClearanceFeet: 0.7 * 3.28084,
    ignoredRoofShapes: 0,
  };
}
