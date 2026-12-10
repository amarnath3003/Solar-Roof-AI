import { mapPalette } from "@/lib/mapPalette";
import { canCloseTrace, canTraceTo } from "@/lib/traceGeometry";
import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet-draw";
import circle from "@turf/circle";
import {
  samplePoint,
  shape,
  nextShapeId,
  newId,
  type Project,
} from "@/lib/project";
import {
  createPanelFeatureAtCenter,
  validatePanelPlacement,
} from "@/lib/panelLayout";
import type { SolarHeatmap } from "@/lib/solarHeatmap";
import type {
  ObstacleMarker,
  AutoDetectedObstacle,
  AutoDetectedRoofLine,
  PanelLayoutContext,
  PlacedPanel,
  ViewMode,
} from "@/types";

export type Tool =
  | "box"
  | "trace"
  | "pan"
  | "polygon"
  | "rectangle"
  | "circle"
  | "polyline"
  | "marker"
  | "edit"
  | "delete"
  | "place"
  | "erase";
type Props = {
  project: Project;
  change: (patch: Partial<Project>) => void;
  context: PanelLayoutContext;
  angle: number;
  panels: PlacedPanel[];
  heat: SolarHeatmap | null;
  view: ViewMode;
  preview?: GeoJSON.Polygon;
  previewLines?: AutoDetectedRoofLine[];
  previewObstacles?: AutoDetectedObstacle[];
  onTrace: (geometry: GeoJSON.Polygon) => void;
  showPanels: boolean;
  showSetback: boolean;
  selection: L.LatLngBounds | null;

  notify: (message: string) => void;
};
const ll = ([lng, lat]: number[]): L.LatLngTuple => [lat, lng];
const outline = {
  color: mapPalette.roof,
  weight: 3,
  fillColor: mapPalette.roofFill,
  fillOpacity: 0.09,
};
const obstacleIcon = L.divIcon({ className: "obstacle", iconSize: [16, 16] });
const demoBounds = L.latLngBounds(
  ll(samplePoint(0, 800)),
  ll(samplePoint(800, 0)),
);
function geometry(layer: L.Layer) {
  if (layer instanceof L.Circle) {
    const c = layer.getLatLng();
    return circle([c.lng, c.lat], layer.getRadius(), {
      units: "meters",
      steps: 64,
    }).geometry;
  }
  return (layer as L.Polygon).toGeoJSON(10).geometry;
}
function obstacle(position: [number, number]): ObstacleMarker {
  const id = nextShapeId();
  return {
    id,
    layerId: id,
    type: "obstacle",
    position,
    label: "Obstacle",
    source: "manual",
  };
}
function drawModule(
  group: L.FeatureGroup,
  p: PlacedPanel,
  remove?: (id: string) => void,
  dim = false,
) {
  const ring = p.feature.geometry.coordinates[0];
  const tile = L.polygon(ring.map(ll), {
    color: mapPalette.panelFrame,
    weight: 1.4,
    fillColor: mapPalette.panelFill,
    fillOpacity: dim ? 0.28 : 0.99,
    interactive: !!remove,
    bubblingMouseEvents: false,
    className: "module",
  }).addTo(group);
  if (remove) tile.on("click", () => remove(p.id));
  if (dim) return;
  const blend = (a: number, b: number, t: number) =>
    ll(ring[a].map((v, i) => v + (ring[b][i] - v) * t));
  const lines: L.LatLngTuple[][] = [];
  for (let i = 1; i < 6; i++)
    lines.push([blend(0, 1, i / 6), blend(3, 2, i / 6)]);
  for (let i = 1; i < 10; i++)
    lines.push([blend(0, 3, i / 10), blend(1, 2, i / 10)]);
  L.polyline(lines, {
    color: mapPalette.panelCells,
    weight: 0.68,
    opacity: 0.68,
    interactive: false,
    smoothFactor: 0,
  }).addTo(group);
}
export function useLeafletDraw(props: Props) {
  const latest = useRef(props);
  latest.current = props;
  const { project: p, view, heat, panels, preview, context } = props;
  const container = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null);
  const [groups] = useState(() => ({
    shapes: L.featureGroup(),
    panels: L.featureGroup(),
    heat: L.featureGroup(),
    details: L.featureGroup(),
    preview: L.featureGroup(),
  }));
  const [vertices, setVertices] = useState(0);
  const [tool, setTool] = useState<Tool>("pan"),
    [tileError, setTileError] = useState(false);
  const [imageryLoading, setImageryLoading] = useState(true);
  const handler = useRef<any>(null);
  const traceControls = useRef<{ finish: () => void; undo: () => void }>();
  const [traceReady, setTraceReady] = useState(false);
  const ids = useRef(new Map<L.Layer, number>());
  function center() {
    const m = map.current;
    if (!m) return;
    const project = latest.current.project;
    if (project.demo) {
      const width = m.getSize().x,
        height = m.getSize().y;
      const side = Math.max(width * 1.045, height * 1.16);
      const metersPerPixel =
        156543.034 * Math.cos((project.center.lat * Math.PI) / 180);
      const zoom = Math.log2((metersPerPixel * side) / 30);
      m.setMinZoom(1);
      m.setView(project.center, zoom, { animate: false });
      m.setMinZoom(m.getZoom());
    } else if (groups.shapes.getLayers().length)
      m.fitBounds(groups.shapes.getBounds(), {
        padding: [65, 100],
        maxZoom: 22,
      });
    else m.setView(project.center, 20);
  }
  useEffect(() => {
    const el = container.current!;
    const m = L.map(el, {
      zoomControl: false,
      zoomSnap: 0.01,
      zoomDelta: 0.5,
      maxZoom: 24,
      attributionControl: false,
      preferCanvas: false,
    });
    map.current = m;
    L.control.attribution({ prefix: false, position: "bottomright" }).addTo(m);
    L.control
      .scale({ imperial: false, maxWidth: 85, position: "bottomleft" })
      .addTo(m);
    m.on("draw:drawvertex", (event: any) =>
      setVertices(event.layers.getLayers().length),
    );
    Object.values(groups).forEach((g) => g.addTo(m));
    if (p.demo) {
      m.setMaxBounds(demoBounds);
      m.options.maxBoundsViscosity = 1;
    }
    center();
    if (!p.demo && p.roofs.length) {
      const bounds = L.geoJSON(p.roofs[0].geoJSON).getBounds();
      if (bounds.isValid())
        m.fitBounds(bounds, { padding: [64, 85], maxZoom: 22, animate: false });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]"))
        setTool("pan");
    };
    document.addEventListener("keydown", onKey);
    const resize = new ResizeObserver(() => {
      m.invalidateSize();
      if (p.demo) m.panInsideBounds(demoBounds, { animate: false });
    });
    resize.observe(el);
    const stop = () => setTool("pan");
    m.on("draw:drawstop", stop);
    m.on("draw:created", (e: any) => {
      const { project, change } = latest.current;
      if (e.layer instanceof L.Marker) {
        const { lat, lng } = e.layer.getLatLng();
        change({ obstacles: [...project.obstacles, obstacle([lat, lng])] });
      } else if (
        e.layer instanceof L.Polygon ||
        e.layer instanceof L.Circle ||
        project.roofs.length
      ) {
        change({
          roofs: [
            ...project.roofs,
            shape(geometry(e.layer), !!project.roofs.length),
          ],
        });
      }
      stop();
    });
    const save = () => {
      const layers = new Map(
        groups.shapes.getLayers().map((l) => [ids.current.get(l), l]),
      );
      const { project, change } = latest.current;
      const roofs = project.roofs.flatMap((r) => {
        const l = layers.get(r.id);
        return l
          ? [{ ...r, geoJSON: { ...r.geoJSON, geometry: geometry(l) } }]
          : [];
      });
      const obstacles = project.obstacles.flatMap((o) => {
        const l = layers.get(o.id);
        if (!(l instanceof L.Marker)) return [];
        const { lat, lng } = l.getLatLng();
        const footprint = o.footprint
          ? {
              ...o.footprint,
              coordinates: o.footprint.coordinates.map((ring) =>
                ring.map(([x, y]) => [
                  x + lng - o.position[1],
                  y + lat - o.position[0],
                ]),
              ),
            }
          : undefined;
        return [{ ...o, position: [lat, lng] as [number, number], footprint }];
      });
      change(
        roofs[0]?.type === "roof"
          ? { roofs, obstacles }
          : { roofs: [], obstacles: [], manual: null, target: null },
      );
    };
    m.on("draw:edited draw:deleted", save);
    return () => {
      document.removeEventListener("keydown", onKey);
      resize.disconnect();
      handler.current?.disable();
      handler.current = null;
      m.remove();
      map.current = null;
    };
  }, [groups, p.id]);
  useEffect(() => {
    const m = map.current!;
    setTileError(false);
    setImageryLoading(view !== "blueprint");
    if (view === "blueprint") return;
    const layer = p.demo
      ? L.imageOverlay("/sample.webp", demoBounds, {
          className: "sample-image",
          attribution: "Illustrative demo imagery",
        })
      : view === "normal"
        ? L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxNativeZoom: 19,
            maxZoom: 24,
            className: "street-tiles",
            attribution:
              '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          })
        : L.tileLayer(
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
            {
              maxNativeZoom: 19,
              maxZoom: 24,
              crossOrigin: "anonymous",
              attribution: "Imagery © Esri and contributors",
            },
          );
    layer.on("tileerror error", () => {
      setTileError(true);
      setImageryLoading(false);
    });
    layer.on("load", () => setImageryLoading(false));
    layer.addTo(m);
    return () => {
      layer.remove();
    };
  }, [p.demo, view]);
  useEffect(() => {
    const g = groups.shapes;
    g.clearLayers();
    ids.current.clear();
    for (const r of p.roofs) {
      const layer = L.GeoJSON.geometryToLayer(r.geoJSON, {}) as L.Path;
      layer.setStyle(
        r.type === "roof"
          ? outline
          : r.type === "roof-line" || r.geoJSON.geometry.type === "LineString"
            ? {
                color: mapPalette.interior,
                weight: 2.2,
                dashArray: "7 4",
                fill: false,
              }
            : { color: mapPalette.obstacle, weight: 2, fillOpacity: 0.3 },
      );
      layer.addTo(g);
      ids.current.set(layer, r.id);
    }
    for (const o of p.obstacles) {
      const l = L.marker(o.position, { icon: obstacleIcon }).addTo(g);
      ids.current.set(l, o.id);
    }
  }, [groups, p.roofs, p.obstacles]);
  useEffect(() => {
    const g = groups.details;
    g.clearLayers();
    if (tool === "edit" || tool === "delete") return;
    const roof = context.primaryRoof?.geometry;
    if (roof?.type === "Polygon")
      roof.coordinates[0].slice(1).forEach((pt) =>
        L.circleMarker(ll(pt), {
          radius: 4.6,
          weight: 2,
          color: mapPalette.roof,
          fillColor: "white",
          fillOpacity: 1,
          interactive: false,
        }).addTo(g),
      );
    if (
      props.showSetback &&
      context.edgeBufferMeters > 0 &&
      context.usableRoof
    ) {
      L.geoJSON(context.usableRoof, {
        interactive: false,
        style: {
          color: mapPalette.roof,
          weight: 1,
          opacity: 0.8,
          dashArray: "4 5",
          fill: false,
        },
      }).addTo(g);
    }
    context.exclusionZones
      .filter((z) => z.properties?.obstacleId)
      .forEach((z) =>
        L.geoJSON(z, {
          interactive: false,
          style: { color: mapPalette.obstacle, weight: 1, fillOpacity: 0.21 },
        }).addTo(g),
      );
  }, [groups, context, tool, props.showSetback]);
  useEffect(() => {
    const g = groups.heat;
    g.clearLayers();
    heat?.cells.forEach((c) =>
      L.polygon(c.corners, {
        stroke: false,
        fillColor: c.fillColor,
        fillOpacity: 0.8,
        interactive: false,
      }).addTo(g),
    );
  }, [groups, heat]);
  useEffect(() => {
    groups.preview.clearLayers();
    if (props.selection && !preview)
      L.rectangle(props.selection, {
        color: mapPalette.roof,
        weight: 2,
        dashArray: "8 5",
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(groups.preview);
    if (preview)
      L.polygon(preview.coordinates[0].map(ll), {
        color: mapPalette.preview,
        weight: 3,
        dashArray: "7 4",
        interactive: false,
      }).addTo(groups.preview);
    for (const line of props.previewLines ?? []) {
      L.polyline(line.geometry.coordinates.map(ll), {
        color: mapPalette.interior,
        weight: 2.2,
        dashArray: "7 4",
        interactive: false,
      }).addTo(groups.preview);
    }
    for (const obstacle of props.previewObstacles ?? []) {
      if (obstacle.footprint) {
        L.geoJSON(obstacle.footprint, {
          interactive: false,
          style: { color: mapPalette.obstacle, weight: 2, fillOpacity: 0.37 },
        }).addTo(groups.preview);
      } else {
        L.circleMarker(ll(obstacle.geometry.coordinates), {
          color: "#ffb28a",
          radius: 6,
          weight: 2,
          fillOpacity: 0.8,
          interactive: false,
        }).addTo(groups.preview);
      }
    }
  }, [
    groups,
    preview,
    props.selection,
    props.previewLines,
    props.previewObstacles,
  ]);
  useEffect(() => {
    const g = groups.panels;
    g.clearLayers();
    panels.forEach((panel) =>
      drawModule(
        g,
        panel,
        tool === "erase"
          ? (id) =>
              latest.current.change({
                manual: panels.filter((x) => x.id !== id),
              })
          : undefined,
        !!heat,
      ),
    );
  }, [groups, panels, tool, heat]);
  useEffect(() => {
    const m = map.current!;
    setVertices(0);
    if (tool === "pan" || tool === "erase" || tool === "box") return;
    if (tool === "trace") {
      const points: L.LatLng[] = [];
      const projection = () =>
        points.map((point) => m.latLngToContainerPoint(point));
      const layer = L.featureGroup().addTo(m);
      const confirmed = L.polyline([], {
        ...outline,
        interactive: false,
      }).addTo(layer);
      const guide = L.polyline([], {
        color: mapPalette.roof,
        weight: 2,
        dashArray: "5 6",
        interactive: false,
      }).addTo(layer);
      const dots = L.featureGroup().addTo(layer);
      const finish = () => {
        if (!canCloseTrace(projection())) {
          latest.current.notify(
            "The roof outline needs three corners and edges that don't cross.",
          );
          return;
        }
        const ring = points.map(({ lat, lng }) => [lng, lat]);
        latest.current.onTrace({
          type: "Polygon",
          coordinates: [[...ring, ring[0]]],
        });
        setTool("pan");
      };
      const update = () => {
        confirmed.setLatLngs(points);
        guide.setLatLngs([]);
        dots.clearLayers();
        points.forEach((point, i) =>
          L.circleMarker(point, {
            radius: i === 0 ? 5 : 3.5,
            weight: 2,
            color: mapPalette.roof,
            fillColor: i === 0 ? mapPalette.roof : mapPalette.vertex,
            fillOpacity: 1,
            interactive: false,
          }).addTo(dots),
        );
        setVertices(points.length);
        setTraceReady(canCloseTrace(projection()));
      };
      const snap = (event: L.LeafletMouseEvent) => {
        if (
          points.length >= 3 &&
          event.containerPoint.distanceTo(m.latLngToContainerPoint(points[0])) <
            13
        )
          return points[0];
        return event.latlng;
      };
      const click = (event: L.LeafletMouseEvent) => {
        const next = snap(event);
        if (next === points[0]) {
          finish();
          return;
        }
        if (!canTraceTo(projection(), m.latLngToContainerPoint(next))) {
          latest.current.notify(
            "That edge crosses the outline or is too close to the last point.",
          );
          return;
        }
        points.push(next);
        update();
      };
      const move = (event: L.LeafletMouseEvent) => {
        if (!points.length) return;
        const next = snap(event);
        const valid =
          next === points[0]
            ? canCloseTrace(projection())
            : canTraceTo(projection(), m.latLngToContainerPoint(next));
        guide.setStyle({ color: valid ? mapPalette.roof : "#ffa07d" });
        guide.setLatLngs([points[points.length - 1], next]);
      };
      traceControls.current = {
        finish,
        undo: () => {
          points.pop();
          update();
        },
      };
      const dbl = m.doubleClickZoom.enabled();
      m.doubleClickZoom.disable();
      m.getContainer().classList.add("is-tracing");
      m.on("click", click).on("mousemove", move);
      m.on("zoomend resize", update);
      return () => {
        traceControls.current = undefined;
        m.off("click", click).off("mousemove", move);
        m.off("zoomend resize", update);
        if (dbl) m.doubleClickZoom.enable();
        m.getContainer().classList.remove("is-tracing");
        layer.remove();
      };
    }
    if (tool === "place") {
      const ghost = L.featureGroup().addTo(m);
      const place = (event: L.LeafletEvent) => {
        const e = event as L.LeafletMouseEvent;
        const { project, angle, context, panels, change, notify } =
          latest.current;
        const feature = createPanelFeatureAtCenter(
          e.latlng,
          project.model,
          angle,
        );
        const valid = validatePanelPlacement(
          feature,
          context,
          panels.map((x) => x.feature),
        ).isValid;
        ghost.clearLayers();
        L.polygon(feature.geometry.coordinates[0].map(ll), {
          color: valid ? "#34d399" : "#ff3939",
          interactive: false,
        }).addTo(ghost);
        if (e.type === "click") {
          if (!valid) {
            notify(
              "Keep panels inside the setback and clear of other panels and obstacles.",
            );
            return;
          }
          change({
            manual: [
              ...(project.manual ?? panels),
              {
                id: newId(),
                feature,
                source: "manual",
                panelTypeId: project.model,
              },
            ],
          });
        }
      };
      m.on("mousemove click", place);
      return () => {
        m.off("mousemove click", place);
        ghost.remove();
      };
    }
    const plugin = L as any;
    const editing = tool === "edit" || tool === "delete";
    const Action = editing
      ? plugin.EditToolbar[tool === "edit" ? "Edit" : "Delete"]
      : plugin.Draw[tool[0].toUpperCase() + tool.slice(1)];
    const action = new Action(
      m,
      editing
        ? {
            featureGroup: groups.shapes,
            selectedPathOptions: { maintainColor: true },
            poly: { allowIntersection: false },
          }
        : {
            allowIntersection: false,
            shapeOptions: outline,
            icon: obstacleIcon,
            showArea: false,
          },
    );
    handler.current = action;
    action.enable();
    return () => {
      if (editing && action.enabled()) action.revertLayers();
      action.disable();
      handler.current = null;
    };
  }, [groups, tool]);
  const choosing =
    tool === "box" || tool === "trace" || !!props.selection || !!preview;
  useEffect(() => {
    if (p.demo || p.roofs.length || choosing || tool !== "pan") return;
    const point = L.circleMarker(p.center, {
      radius: 6,
      color: "#f9fafb",
      weight: 2,
      fillColor: "#518aff",
      fillOpacity: 1,
      interactive: false,
    }).addTo(map.current!);
    return () => {
      point.remove();
    };
  }, [p.center, p.demo, p.roofs.length, choosing, tool]);
  useEffect(() => {
    const m = map.current!;
    const layers = [groups.shapes, groups.panels, groups.details, groups.heat];
    for (const layer of layers) {
      if (choosing || (layer === groups.panels && !props.showPanels))
        m.removeLayer(layer);
      else if (!m.hasLayer(layer)) layer.addTo(m);
    }
  }, [choosing, groups, props.showPanels]);
  function finish() {
    if (tool === "trace") {
      traceControls.current?.finish();
      return;
    }
    const h = handler.current;
    if (tool === "edit" || tool === "delete") {
      h?.save();
      h?.disable();
      setTool("pan");
    } else h?.completeShape?.();
  }
  return {
    container,
    map,
    center,
    tool,
    setTool,
    finish,
    tileError,
    imageryLoading,
    vertices,
    traceReady,
    undoVertex: () => {
      if (tool === "trace") traceControls.current?.undo();
      else handler.current?.deleteLastVertex?.();
    },
  };
}
