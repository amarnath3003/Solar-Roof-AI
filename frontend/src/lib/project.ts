import { mapPalette } from "@/lib/mapPalette";
import type { SolarFinancialInputs } from "@/hooks/useSolarFinancials";
import type {
  Coordinates,
  ObstacleMarker,
  PanelTypeId,
  PlacedPanel,
  RoofElement,
} from "@/types";

export const defaults: SolarFinancialInputs = {
  monthlyBill: 180,
  energyCostPerKwh: 0.22,
  costPerWatt: 2.9,
  solarIncentiveAmount: 0,
  panelCapacityWatts: 400,
  annualYield: 1450,
  performanceRatio: 0.82,
};
export type Project = {
  id: string;
  name: string;
  address: string;
  center: Coordinates;
  demo: boolean;
  roofs: RoofElement[];
  obstacles: ObstacleMarker[];
  manual: PlacedPanel[] | null;
  savedManual?: Partial<Record<PanelTypeId,PlacedPanel[]>>;
  model: PanelTypeId;
  landscape: boolean;
  setback: number;
  target: number | null;
  inputs: SolarFinancialInputs;
};
export const newId = () =>
  globalThis.crypto?.randomUUID?.() ??
  Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
export function newProject(address: string, center: Coordinates): Project {
  return {
    id: newId(),
    name: address.split(",").slice(0, 2).join(", "),
    address,
    center,
    demo: false,
    roofs: [],
    obstacles: [],
    manual: null,
    model: "standard-residential",
    landscape: false,
    setback: 0.4,
    target: null,
    inputs: { ...defaults },
  };
}
let shapeId = Date.now();
export const nextShapeId = () => ++shapeId;
export function shape(
  geometry: GeoJSON.Geometry,
  exclusion = false,
): RoofElement {
  const id = nextShapeId();
  return {
    id,
    layerId: id,
    type: exclusion ? "exclusion" : "roof",
    geoJSON: { type: "Feature", geometry, properties: {} },
    style: { color: exclusion ? "#ef7d9b" : mapPalette.roof },
    source: "manual",
  };
}
// Synthetic image, 30 m across. The anchor supplies scale and an illustrative solar latitude.
const anchor = { lat: 37.4, lng: -122.1 };
export function samplePoint(x: number, y: number): [number, number] {
  const degrees = 30 / 800 / 111195;
  return [
    anchor.lng + ((x - 400) * degrees) / Math.cos((anchor.lat * Math.PI) / 180),
    anchor.lat + (360 - y) * degrees,
  ];
}
export function sample(): Project {
  const ring = [
    [167, 306],
    [600, 246],
    [635, 461],
    [510, 479],
    [504, 437],
    [191, 479],
    [167, 306],
  ].map(([x, y]) => samplePoint(x, y));
  return {
    ...newProject("Illustrative property", anchor),
    id: "sample",
    name: "Oakwood Residence",
    demo: true,
    target: 24,
    landscape: true,
    roofs: [shape({ type: "Polygon", coordinates: [ring] })],
  };
}
export type Library = { active: string; projects: Project[] };
export const storageKey = "solar-studio.v2";
export function loadLibrary(): Library {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (Array.isArray(data?.projects)) {
      const projects = data.projects.filter(
        (p: Project) =>
          p &&
          typeof p.id === "string" &&
          typeof p.name === "string" &&
          typeof p.address === "string" &&
          p.center &&
          Number.isFinite(p.center.lat) &&
          Number.isFinite(p.center.lng) &&
          Array.isArray(p.roofs) &&
          Array.isArray(p.obstacles) &&
          Array.isArray(p.manual ?? []) &&
          p.inputs &&
          (p.model === "standard-residential" ||
            p.model === "large-commercial") &&
          Number.isFinite(p.setback),
      );
      if (!projects.some((p: Project) => p.id === "sample"))
        projects.push(sample());
      return {
        active: projects.some((p: Project) => p.id === data.active)
          ? data.active
          : "sample",
        projects,
      };
    }
  } catch {
    /* Storage may be unavailable in private browsing. */
  }
  return { active: "sample", projects: [sample()] };
}
export function parseCoordinates(query: string): Coordinates | null {
  const match = query
    .trim()
    .match(/^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]),
    lng = Number(match[2]);
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
export const number = (n: number, digits = 0) =>
  n.toLocaleString("en-US", { maximumFractionDigits: digits });
export const money = (n: number) =>
  (n < 0 ? "âˆ’" : "") + "$" + number(Math.abs(n));
