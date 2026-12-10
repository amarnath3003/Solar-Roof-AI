import turfArea from "@turf/area";
import turfBbox from "@turf/bbox";
import booleanContains from "@turf/boolean-contains";
import booleanDisjoint from "@turf/boolean-disjoint";
import booleanIntersects from "@turf/boolean-intersects";
import turfBuffer from "@turf/buffer";
import turfCircle from "@turf/circle";
import centerOfMass from "@turf/center-of-mass";
import { lineString, point, polygon } from "@turf/helpers";
import type { SolarHeatmap } from "@/lib/solarHeatmap";
import {
  Coordinates,
  ObstacleMarker,
  PanelLayoutContext,
  PanelTypeDefinition,
  PanelTypeId,
  RoofElement,
} from "@/types";

type SupportedLayoutFeature = GeoJSON.Feature<
  | GeoJSON.Polygon
  | GeoJSON.MultiPolygon
  | GeoJSON.LineString
  | GeoJSON.MultiLineString
>;

export type PanelPlacementFailure =
  | "missing-roof"
  | "outside-roof"
  | "intersects-exclusion"
  | "intersects-setback"
  | "intersects-panel";

export interface PanelPlacementValidation {
  isValid: boolean;
  failures: PanelPlacementFailure[];
}

export interface AutoPackPanelsResult {
  panels: GeoJSON.Feature<GeoJSON.Polygon>[];
  attempts: number;
}

export interface AutoPackCapacityResult extends AutoPackPanelsResult {
  panelCount: number;
}

export interface AutoPackPanelsOptions {
  fixedOrientation?: boolean;
  maxPanels?: number;
  panelGapMeters?: number;
  solarHeatmap?: SolarHeatmap | null;
}

const GRID_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0.25, 0],
  [0.5, 0],
  [0.75, 0],
  [0, 0.25],
  [0.25, 0.25],
  [0.5, 0.25],
  [0.75, 0.25],
  [0, 0.5],
  [0.25, 0.5],
  [0.5, 0.5],
  [0.75, 0.5],
  [0, 0.75],
  [0.25, 0.75],
  [0.5, 0.75],
  [0.75, 0.75],
];
const ORIENTATION_ANGLE_OFFSETS: ReadonlyArray<number> = [0, 90];

const DISTANCE_UNITS_KM = "kilometers";
const BUFFER_UNITS_M = "meters";
const EPSILON = 1e-9;
const DEFAULT_OBSTACLE_CLEARANCE_METERS = 0.7;
const DEFAULT_PANEL_GAP_METERS = 0.2;
const MAX_PANEL_GAP_METERS = 0.5;
const EARTH_RADIUS_METERS = 6_371_000;

export const PANEL_TYPES: Record<PanelTypeId, PanelTypeDefinition> = {
  "standard-residential": {
    id: "standard-residential",
    label: "Standard Residential",
    widthM: 0.99,
    heightM: 1.65,
    kw: 0.4,
  },
  "large-commercial": {
    id: "large-commercial",
    label: "Large Commercial",
    widthM: 1,
    heightM: 1.98,
    kw: 0.45,
  },
};

type XYPoint = {
  x: number;
  y: number;
};

function toRadians(degrees: number) {
  return (degrees * Math.PI) / 180;
}

function toDegrees(radians: number) {
  return (radians * 180) / Math.PI;
}

function projectToMeters([lng, lat]: number[], origin: Coordinates): XYPoint {
  const avgLat = toRadians((lat + origin.lat) / 2);

  return {
    x: EARTH_RADIUS_METERS * toRadians(lng - origin.lng) * Math.cos(avgLat),
    y: EARTH_RADIUS_METERS * toRadians(lat - origin.lat),
  };
}

function unprojectFromMeters(
  pointInMeters: XYPoint,
  origin: Coordinates,
): [number, number] {
  const originLatRadians = toRadians(origin.lat);

  return [
    origin.lng +
      toDegrees(
        pointInMeters.x / (EARTH_RADIUS_METERS * Math.cos(originLatRadians)),
      ),
    origin.lat + toDegrees(pointInMeters.y / EARTH_RADIUS_METERS),
  ];
}

function rotatePoint(
  pointInMeters: XYPoint,
  clockwiseDegrees: number,
): XYPoint {
  const radians = toRadians(clockwiseDegrees);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);

  return {
    x: pointInMeters.x * cos + pointInMeters.y * sin,
    y: -pointInMeters.x * sin + pointInMeters.y * cos,
  };
}

function getReferenceCenter(
  feature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>,
): Coordinates {
  const [lng, lat] = centerOfMass(feature).geometry.coordinates;
  return { lat, lng };
}

function normalizeLinearRing(ring: number[][]) {
  if (ring.length <= 1) {
    return ring;
  }

  const [firstLng, firstLat] = ring[0];
  const [lastLng, lastLat] = ring[ring.length - 1];
  if (firstLng === lastLng && firstLat === lastLat) {
    return ring.slice(0, ring.length - 1);
  }

  return ring;
}

function getRingPlanarArea(ring: number[][]) {
  let area = 0;

  for (let index = 0; index < ring.length; index += 1) {
    const [currentLng, currentLat] = ring[index];
    const [nextLng, nextLat] = ring[(index + 1) % ring.length];
    area += currentLng * nextLat - nextLng * currentLat;
  }

  return area / 2;
}

function getPrimaryRoofRing(
  primaryRoof: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>,
) {
  if (primaryRoof.geometry.type === "Polygon") {
    return primaryRoof.geometry.coordinates[0] ?? null;
  }

  let selectedRing: number[][] | null = null;
  let selectedArea = 0;

  primaryRoof.geometry.coordinates.forEach((polygonRings) => {
    const ring = polygonRings[0];
    if (!ring || ring.length < 3) {
      return;
    }

    const ringArea = Math.abs(getRingPlanarArea(normalizeLinearRing(ring)));
    if (ringArea > selectedArea) {
      selectedArea = ringArea;
      selectedRing = ring;
    }
  });

  return selectedRing;
}

export function getRoofOutlineAlignmentAngleDegrees(
  primaryRoof: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null,
) {
  if (!primaryRoof) {
    return null;
  }

  const ring = getPrimaryRoofRing(primaryRoof);
  if (!ring) {
    return null;
  }

  const normalizedRing = normalizeLinearRing(ring);
  if (normalizedRing.length < 2) {
    return null;
  }

  const referenceCenter = getReferenceCenter(primaryRoof);
  let longestEdgeLength = 0;
  let longestEdgeBearing: number | null = null;

  for (let index = 0; index < normalizedRing.length; index += 1) {
    const start = normalizedRing[index];
    const end = normalizedRing[(index + 1) % normalizedRing.length];
    const projectedStart = projectToMeters(start, referenceCenter);
    const projectedEnd = projectToMeters(end, referenceCenter);
    const deltaX = projectedEnd.x - projectedStart.x;
    const deltaY = projectedEnd.y - projectedStart.y;
    const edgeLength = Math.hypot(deltaX, deltaY);

    if (edgeLength <= EPSILON || edgeLength <= longestEdgeLength) {
      continue;
    }

    longestEdgeLength = edgeLength;
    longestEdgeBearing = (toDegrees(Math.atan2(deltaX, deltaY)) + 360) % 360;
  }

  if (longestEdgeBearing === null) {
    return null;
  }

  // A rectangle has the same orientation at 0deg and 180deg.
  return ((longestEdgeBearing % 180) + 180) % 180;
}

function isPolygonFeature(
  feature: SupportedLayoutFeature,
): feature is GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> {
  return (
    feature.geometry.type === "Polygon" ||
    feature.geometry.type === "MultiPolygon"
  );
}

function toSupportedLayoutFeature(
  roofElement: RoofElement,
): SupportedLayoutFeature | null {
  const geometry = roofElement.geoJSON.geometry;
  if (!geometry) {
    return null;
  }

  if (
    geometry.type === "Polygon" ||
    geometry.type === "MultiPolygon" ||
    geometry.type === "LineString" ||
    geometry.type === "MultiLineString"
  ) {
    return roofElement.geoJSON as SupportedLayoutFeature;
  }

  return null;
}

function createPanelFeatureFromLocalCenter(
  localCenter: XYPoint,
  referenceCenter: Coordinates,
  panelTypeId: PanelTypeId,
  alignmentAngleDegrees: number,
): GeoJSON.Feature<GeoJSON.Polygon> {
  const { widthM, heightM } = PANEL_TYPES[panelTypeId];
  const halfWidth = widthM / 2;
  const halfHeight = heightM / 2;
  const corners = [
    { x: -halfWidth, y: -halfHeight },
    { x: halfWidth, y: -halfHeight },
    { x: halfWidth, y: halfHeight },
    { x: -halfWidth, y: halfHeight },
  ]
    .map((corner) =>
      rotatePoint(
        {
          x: localCenter.x + corner.x,
          y: localCenter.y + corner.y,
        },
        alignmentAngleDegrees,
      ),
    )
    .map((corner) => unprojectFromMeters(corner, referenceCenter));

  return polygon(
    [[corners[0], corners[1], corners[2], corners[3], corners[0]]],
    {
      panelTypeId,
      alignmentAngleDegrees,
    },
  );
}

function getValidUsableRoof(
  primaryRoof: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null,
  edgeBufferMeters: number,
) {
  if (!primaryRoof) {
    return null;
  }

  if (edgeBufferMeters <= 0) {
    return primaryRoof;
  }

  const bufferedRoof = turfBuffer(primaryRoof, -edgeBufferMeters, {
    units: BUFFER_UNITS_M,
  });

  if (!bufferedRoof) {
    return null;
  }

  if (
    bufferedRoof.geometry.type !== "Polygon" &&
    bufferedRoof.geometry.type !== "MultiPolygon"
  ) {
    return null;
  }

  return bufferedRoof as GeoJSON.Feature<
    GeoJSON.Polygon | GeoJSON.MultiPolygon
  >;
}

function isPanelInsideRoof(
  roof: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>,
  panel: GeoJSON.Feature<GeoJSON.Polygon>,
) {
  const polygons =
    roof.geometry.type === "Polygon"
      ? [roof.geometry.coordinates]
      : roof.geometry.coordinates;
  return polygons.some((rings) => {
    if (!booleanContains(polygon(rings), panel)) return false;
    // Turf checks the vertices. Checking the boundary also catches a panel
    // crossing a concave notch or covering an interior hole.
    return rings.every((ring) => booleanDisjoint(panel, lineString(ring)));
  });
}

export function getPanelTypeDefinition(panelTypeId: PanelTypeId) {
  return PANEL_TYPES[panelTypeId];
}

function getObstacleClearanceMeters(obstacleMarker: ObstacleMarker) {
  if (
    typeof obstacleMarker.estimatedHeightM === "number" &&
    Number.isFinite(obstacleMarker.estimatedHeightM)
  ) {
    return Math.max(
      DEFAULT_OBSTACLE_CLEARANCE_METERS,
      obstacleMarker.estimatedHeightM * 0.35,
    );
  }

  return DEFAULT_OBSTACLE_CLEARANCE_METERS;
}

function createObstacleExclusionZone(
  obstacleMarker: ObstacleMarker,
): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> {
  if (obstacleMarker.footprint) {
    const outline: GeoJSON.Feature<GeoJSON.Polygon> = {
      type: "Feature",
      geometry: obstacleMarker.footprint,
      properties: {
        obstacleId: obstacleMarker.id,
        obstacleSource: obstacleMarker.source,
        obstacleLabel: obstacleMarker.label,
      },
    };
    return (
      turfBuffer(outline, getObstacleClearanceMeters(obstacleMarker), {
        units: "meters",
      }) ?? outline
    );
  }

  return turfCircle(
    [obstacleMarker.position[1], obstacleMarker.position[0]],
    getObstacleClearanceMeters(obstacleMarker) / 1000,
    {
      units: DISTANCE_UNITS_KM,
      steps: 24,
      properties: {
        obstacleId: obstacleMarker.id,
        obstacleSource: obstacleMarker.source,
        obstacleLabel: obstacleMarker.label,
      },
    },
  ) as GeoJSON.Feature<GeoJSON.Polygon>;
}

export function buildPanelLayoutContext(
  roofElements: RoofElement[],
  obstacleMarkers: ObstacleMarker[] = [],
  edgeBufferMeters = 0,
): PanelLayoutContext {
  const layoutFeatures = roofElements
    .map(toSupportedLayoutFeature)
    .filter((feature): feature is SupportedLayoutFeature => feature !== null);

  const polygonFeatures = roofElements
    .filter((el) => el.type !== "exclusion")
    .map(toSupportedLayoutFeature)
    .filter((f): f is SupportedLayoutFeature => !!f)
    .filter(isPolygonFeature);
  let primaryRoof: GeoJSON.Feature<
    GeoJSON.Polygon | GeoJSON.MultiPolygon
  > | null = null;
  let primaryRoofArea = Number.NEGATIVE_INFINITY;

  polygonFeatures.forEach((candidate) => {
    const candidateArea = turfArea(candidate);
    if (candidateArea > primaryRoofArea) {
      primaryRoofArea = candidateArea;
      primaryRoof = candidate;
    }
  });

  const exclusionZones =
    primaryRoof === null
      ? []
      : layoutFeatures.filter(
          (
            feature,
          ): feature is GeoJSON.Feature<
            | GeoJSON.Polygon
            | GeoJSON.MultiPolygon
            | GeoJSON.LineString
            | GeoJSON.MultiLineString
          > =>
            feature !== primaryRoof && booleanIntersects(primaryRoof!, feature),
        );

  const obstacleExclusionZones =
    primaryRoof === null
      ? []
      : obstacleMarkers
          .map(createObstacleExclusionZone)
          .filter((feature) => booleanIntersects(primaryRoof!, feature));

  return {
    primaryRoof,
    exclusionZones: [...exclusionZones, ...obstacleExclusionZones],
    usableRoof: getValidUsableRoof(primaryRoof, edgeBufferMeters),
    edgeBufferMeters,
  };
}

type Bounds = [number, number, number, number];
const featureBounds = new WeakMap<GeoJSON.Feature, Bounds>();

function boundsOf(feature: GeoJSON.Feature): Bounds {
  const known = featureBounds.get(feature);
  if (known) return known;
  const next = turfBbox(feature) as Bounds;
  featureBounds.set(feature, next);
  return next;
}
function boundsOverlap(a: Bounds, b: Bounds) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

export function validatePanelPlacement(
  panel: GeoJSON.Feature<GeoJSON.Polygon>,
  context: PanelLayoutContext,
  existingPanels: GeoJSON.Feature<GeoJSON.Polygon>[] = [],
): PanelPlacementValidation {
  const failures = new Set<PanelPlacementFailure>();

  if (!context.primaryRoof) {
    failures.add("missing-roof");
    return {
      isValid: false,
      failures: Array.from(failures),
    };
  }

  const insidePrimaryRoof = isPanelInsideRoof(context.primaryRoof, panel);
  if (!insidePrimaryRoof) {
    failures.add("outside-roof");
  }

  if (insidePrimaryRoof && context.edgeBufferMeters > 0) {
    if (!context.usableRoof || !isPanelInsideRoof(context.usableRoof, panel)) {
      failures.add("intersects-setback");
    }
  }

  const panelBounds = boundsOf(panel);
  if (
    context.exclusionZones.some(
      (zone) =>
        boundsOverlap(panelBounds, boundsOf(zone)) &&
        !booleanDisjoint(panel, zone),
    )
  ) {
    failures.add("intersects-exclusion");
  }

  if (
    existingPanels.some(
      (existingPanel) =>
        boundsOverlap(panelBounds, boundsOf(existingPanel)) &&
        !booleanDisjoint(panel, existingPanel),
    )
  ) {
    failures.add("intersects-panel");
  }

  return {
    isValid: failures.size === 0,
    failures: Array.from(failures),
  };
}

export function createPanelFeatureAtCenter(
  center: Coordinates,
  panelTypeId: PanelTypeId,
  alignmentAngleDegrees = 0,
): GeoJSON.Feature<GeoJSON.Polygon> {
  return createPanelFeatureFromLocalCenter(
    { x: 0, y: 0 },
    center,
    panelTypeId,
    alignmentAngleDegrees,
  );
}

function getNormalizedMaxPanels(maxPanels?: number) {
  if (typeof maxPanels !== "number" || !Number.isFinite(maxPanels)) {
    return Number.POSITIVE_INFINITY;
  }

  return Math.max(0, Math.floor(maxPanels));
}

function getNormalizedPanelGapMeters(panelGapMeters?: number) {
  if (typeof panelGapMeters !== "number" || !Number.isFinite(panelGapMeters)) {
    return DEFAULT_PANEL_GAP_METERS;
  }

  return Math.min(MAX_PANEL_GAP_METERS, Math.max(0, panelGapMeters));
}

function getPanelSolarScore(
  panel: GeoJSON.Feature<GeoJSON.Polygon>,
  solarHeatmap?: SolarHeatmap | null,
) {
  if (!solarHeatmap || solarHeatmap.cells.length === 0) {
    return 0;
  }

  const [west, south, east, north] = boundsOf(panel);
  const centerX = (west + east) / 2,
    centerY = (south + north) / 2;
  const latitudeScale = Math.cos((centerY * Math.PI) / 180);
  let insideSum = 0,
    insideCount = 0;
  const nearest: { score: number; distance: number }[] = [];
  for (const cell of solarHeatmap.cells) {
    const x = cell.center.lng,
      y = cell.center.lat;
    if (
      x >= west &&
      x <= east &&
      y >= south &&
      y <= north &&
      booleanContains(panel, point([x, y]))
    ) {
      insideSum += cell.score;
      insideCount++;
    }
    const distance = ((x - centerX) * latitudeScale) ** 2 + (y - centerY) ** 2;
    if (nearest.length < 3 || distance < nearest[2].distance) {
      nearest.push({ score: cell.score, distance });
      nearest.sort((a, b) => a.distance - b.distance);
      if (nearest.length > 3) nearest.pop();
    }
  }
  if (insideCount) return insideSum / insideCount;
  // A module may fall between sampled cells. Use the nearest samples instead
  // of treating those positions as fully shaded.
  let weighted = 0,
    totalWeight = 0;
  for (const { score, distance } of nearest.slice(0, 3)) {
    const weight = 1 / Math.max(1e-16, distance);
    weighted += score * weight;
    totalWeight += weight;
  }
  return weighted / totalWeight;
}

function selectPreferredPanels(
  candidatePanels: GeoJSON.Feature<GeoJSON.Polygon>[],
  maxPanels: number,
  solarHeatmap?: SolarHeatmap | null,
) {
  const targetCount = Math.min(candidatePanels.length, maxPanels);
  if (targetCount <= 0) {
    return {
      panels: [],
      totalScore: 0,
    };
  }

  const scoredPanels = candidatePanels
    .map((panel, index) => ({
      panel,
      score: getPanelSolarScore(panel, solarHeatmap),
      index,
    }))
    .sort((left, right) => {
      const scoreDelta =
        Math.round(right.score * 100) - Math.round(left.score * 100);
      if (Math.abs(scoreDelta) > EPSILON) {
        return scoreDelta;
      }

      return left.index - right.index;
    });

  const selectedPanels = scoredPanels.slice(0, targetCount);

  return {
    panels: selectedPanels.map(({ panel }) => panel),
    totalScore: selectedPanels.reduce((sum, panel) => sum + panel.score, 0),
  };
}

function buildGridCandidates(
  context: PanelLayoutContext,
  referenceCenter: Coordinates,
  panelTypeId: PanelTypeId,
  alignmentAngleDegrees: number,
  panelGapMeters: number,
  xOffsetFactor: number,
  yOffsetFactor: number,
) {
  const roof = (context.usableRoof ?? context.primaryRoof)!.geometry;
  const rings =
    roof.type === "Polygon"
      ? [roof.coordinates[0]]
      : roof.coordinates.map((polygon) => polygon[0]);
  const rotatedRoofBoundsCorners = rings.flatMap((ring) =>
    ring.map((point) =>
      rotatePoint(
        projectToMeters(point, referenceCenter),
        -alignmentAngleDegrees,
      ),
    ),
  );
  const rotatedBounds = rotatedRoofBoundsCorners.reduce(
    (bounds, currentPoint) => ({
      minX: Math.min(bounds.minX, currentPoint.x),
      maxX: Math.max(bounds.maxX, currentPoint.x),
      minY: Math.min(bounds.minY, currentPoint.y),
      maxY: Math.max(bounds.maxY, currentPoint.y),
    }),
    {
      minX: Number.POSITIVE_INFINITY,
      maxX: Number.NEGATIVE_INFINITY,
      minY: Number.POSITIVE_INFINITY,
      maxY: Number.NEGATIVE_INFINITY,
    },
  );

  const { widthM, heightM } = PANEL_TYPES[panelTypeId];
  const panelPitchX = widthM + panelGapMeters;
  const panelPitchY = heightM + panelGapMeters;
  if (
    (rotatedBounds.maxX - rotatedBounds.minX) *
      (rotatedBounds.maxY - rotatedBounds.minY) >
    20000
  )
    throw new Error("Select a smaller roof section to calculate a layout.");
  const startX = rotatedBounds.minX + widthM / 2 + panelPitchX * xOffsetFactor;
  let centerY = rotatedBounds.minY + heightM / 2 + panelPitchY * yOffsetFactor;
  const candidatePanels: GeoJSON.Feature<GeoJSON.Polygon>[] = [];

  while (centerY + heightM / 2 <= rotatedBounds.maxY + EPSILON) {
    let centerX = startX;
    while (centerX + widthM / 2 <= rotatedBounds.maxX + EPSILON) {
      const candidatePanel = createPanelFeatureFromLocalCenter(
        { x: centerX, y: centerY },
        referenceCenter,
        panelTypeId,
        alignmentAngleDegrees,
      );

      // Grid pitch guarantees separation. Avoid a quadratic pairwise overlap scan.
      if (
        validatePanelPlacement(
          candidatePanel,
          context,
          panelGapMeters === 0 ? candidatePanels : [],
        ).isValid
      ) {
        candidatePanels.push(candidatePanel);
      }

      centerX += panelPitchX;
    }
    centerY += panelPitchY;
  }

  return candidatePanels;
}

function runAutoPackPanels(
  context: PanelLayoutContext,
  panelTypeId: PanelTypeId,
  alignmentAngleDegrees = 0,
  maxPanels: number,
  panelGapMeters: number,
  solarHeatmap?: SolarHeatmap | null,
  fixedOrientation = false,
): AutoPackPanelsResult {
  if (
    !context.primaryRoof ||
    (context.edgeBufferMeters > 0 && !context.usableRoof)
  ) {
    return {
      panels: [],
      attempts: 0,
    };
  }

  const referenceCenter = getReferenceCenter(context.primaryRoof);
  let bestPanels: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
  let bestScore = Number.NEGATIVE_INFINITY;

  const orientations = fixedOrientation ? [0] : ORIENTATION_ANGLE_OFFSETS;
  orientations.forEach((orientationOffset) => {
    const orientation = alignmentAngleDegrees + orientationOffset;

    GRID_OFFSETS.forEach(([xOffsetFactor, yOffsetFactor]) => {
      const candidatePanels = buildGridCandidates(
        context,
        referenceCenter,
        panelTypeId,
        orientation,
        panelGapMeters,
        xOffsetFactor,
        yOffsetFactor,
      );
      const preferredPanels = selectPreferredPanels(
        candidatePanels,
        maxPanels,
        solarHeatmap,
      );

      if (
        preferredPanels.panels.length > bestPanels.length ||
        (preferredPanels.panels.length === bestPanels.length &&
          preferredPanels.totalScore > bestScore)
      ) {
        bestPanels = preferredPanels.panels;
        bestScore = preferredPanels.totalScore;
      }
    });
  });

  return {
    panels: bestPanels,
    attempts: GRID_OFFSETS.length * orientations.length,
  };
}

export function autoPackPanels(
  context: PanelLayoutContext,
  panelTypeId: PanelTypeId,
  alignmentAngleDegrees = 0,
  options: AutoPackPanelsOptions = {},
): AutoPackPanelsResult {
  return runAutoPackPanels(
    context,
    panelTypeId,
    alignmentAngleDegrees,
    getNormalizedMaxPanels(options.maxPanels),
    getNormalizedPanelGapMeters(options.panelGapMeters),
    options.solarHeatmap,
    options.fixedOrientation,
  );
}

export function autoPackPanelsToCapacity(
  context: PanelLayoutContext,
  panelTypeId: PanelTypeId,
  alignmentAngleDegrees = 0,
  options: Omit<AutoPackPanelsOptions, "maxPanels"> = {},
): AutoPackCapacityResult {
  const result = runAutoPackPanels(
    context,
    panelTypeId,
    alignmentAngleDegrees,
    Number.POSITIVE_INFINITY,
    getNormalizedPanelGapMeters(options.panelGapMeters),
    options.solarHeatmap,
    options.fixedOrientation,
  );

  return {
    ...result,
    panelCount: result.panels.length,
  };
}
