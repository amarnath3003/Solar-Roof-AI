import { mapPalette } from "@/lib/mapPalette";
import { MapToolDock } from "./components/MapToolDock";
import { Brand, Start } from "./components/Start";
import { RoofBox } from "./components/RoofBox";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ClipboardList,
  CloudAlert,
  FileCode,
  Focus,
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Redo2,
  Scan,
  SquareDashed,
  Grid2X2,
  Sun,
  Undo2,
} from "lucide-react";
import "leaflet/dist/leaflet.css";
import "leaflet-draw/dist/leaflet.draw.css";
import "./styles.css";
import "./studio.css";
import { Inspector, type Tab } from "./components/Inspector";
import { Modal, Projects, ProjectsButton } from "./components/Controls";
import L from "leaflet";
import booleanContains from "@turf/boolean-contains";
import { useAutoRoofDetection } from "./hooks/useAutoRoofDetection";
import { useLeafletDraw, type Tool } from "./hooks/useLeafletDraw";
import { usePanelLayoutWorker } from "./hooks/usePanelLayoutWorker";
import { useSolarFinancials } from "./hooks/useSolarFinancials";
import {
  buildPanelLayoutContext,
  getRoofOutlineAlignmentAngleDegrees,
  PANEL_TYPES,
  validatePanelPlacement,
} from "./lib/panelLayout";
import { measureRoof } from "./lib/roofArea";
import { calculateSolarHeatmap } from "./lib/solarHeatmap";
import { captureMapSnapshot } from "./lib/mapSnapshot";
import {
  loadLibrary,
  shape,
  nextShapeId,
  storageKey,
  type Library,
  type Project,
} from "./lib/project";
import type { AutoRoofDetectionResult, PlacedPanel, ViewMode } from "./types";

const basemaps = [
  ["satellite", "Satellite"],
  ["normal", "Street"],
  ["blueprint", "Blueprint"],
] as const;
const workflow = [
  ["Property", MapPin],
  ["Roof", Scan],
  ["Layout", Grid2X2],
  ["Estimate", ClipboardList],
] as const;
const noPanels: PlacedPanel[] = [];
export default function App() {
  const [library, setLibrary] = useState(loadLibrary);
  const [inWorkspace, setInWorkspace] = useState(false);
  const [showProjects, setShowProjects] = useState(false);
  const [saved, setSaved] = useState(true);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(library));
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }, [library]);
  const project = library.projects.find((item) => item.id === library.active)!;
  function openProject(next: Project) {
    setShowProjects(false);
    setInWorkspace(true);
    setLibrary((cur) => ({
      active: next.id,
      projects: cur.projects.some((p) => p.id === next.id)
        ? cur.projects
        : [next, ...cur.projects],
    }));
  }
  function removeProject() {
    setInWorkspace(false);
    setLibrary((cur) => ({
      active: "sample",
      projects: cur.projects.filter((p) => p.id !== cur.active),
    }));
  }
  if (!inWorkspace) {
    const sample = library.projects.find((item) => item.demo)!;
    const resume = project.demo
      ? library.projects.find((item) => !item.demo)
      : project;
    return (
      <>
        <Start
          open={openProject}
          sample={() => openProject(sample)}
          resume={resume}
          projects={() => setShowProjects(true)}
        />
        {showProjects && (
          <Projects
            library={library}
            close={() => setShowProjects(false)}
            select={openProject}
            create={() => {
              setShowProjects(false);
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLInputElement>(".search-form input")
                  ?.focus(),
              );
            }}
          />
        )}
      </>
    );
  }
  return (
    <Studio
      key={project.id}
      library={library}
      saved={saved}
      project={project}
      update={(next) =>
        setLibrary((cur) => ({
          ...cur,
          projects: cur.projects.map((p) => (p.id === next.id ? next : p)),
        }))
      }
      open={openProject}
      remove={removeProject}
      home={() => setInWorkspace(false)}
    />
  );
}

function Studio({
  library,
  saved,
  project: p,
  update,
  open,
  remove,
  home,
}: {
  library: Library;
  saved: boolean;
  project: Project;
  update: (p: Project) => void;
  open: (p: Project) => void;
  remove: () => void;
  home: () => void;
}) {
  const [requestedTab, setTab] = useState<Tab>("Roof"),
    [view, setView] = useState<ViewMode>("satellite"),
    [heat, setHeat] = useState(false);
  const [modal, setModal] = useState<
    "location" | "projects" | "export" | "summary" | null
  >(null);
  const [notice, notify] = useState(""),
    [exporting, setExporting] = useState(false);
  const [undo, setUndo] = useState<Project[]>([]),
    [redo, setRedo] = useState<Project[]>([]);
  const [selection, selectBox] = useState<L.LatLngBounds | null>(null);
  const [traceDraft, setTraceDraft] = useState<GeoJSON.Polygon>();
  const [selectionMode, setSelectionMode] = useState<"box" | "detect">("box");
  const [showPanels, setShowPanels] = useState(true);
  const [capturing, setCapturing] = useState(false);
  const [issue, setIssue] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [layers, setLayers] = useState(false);
  const layerMenu = useRef<HTMLDivElement>(null);
  const run = useRef(0);
  const sliding = useRef(false);
  const sliderChanged = useRef(false);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!layerMenu.current?.contains(event.target as Node)) setLayers(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLayers(false);
        setExpanded(false);
      }
    };
    const release = () => {
      sliding.current = false;
      sliderChanged.current = false;
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, []);
  const [detection, setDetection] = useState<AutoRoofDetectionResult | null>(
      null,
    ),
    [candidate, setCandidate] = useState(0);
  const [includeLines, setIncludeLines] = useState(true);
  const [includeObstacles, setIncludeObstacles] = useState(true);
  const [threshold, setThreshold] = useState(0.4);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => notify(""), 6500);
    return () => clearTimeout(timer);
  }, [notice]);

  const context = useMemo(
    () => buildPanelLayoutContext(p.roofs, p.obstacles, p.setback),
    [p.roofs, p.obstacles, p.setback],
  );
  const area = useMemo(
    () => measureRoof(context, p.obstacles.length),
    [context, p.obstacles.length],
  );
  const tab = p.roofs.length ? requestedTab : "Roof";
  const roof = p.roofs.find((r) => r.geoJSON === context.primaryRoof);
  const solar = useMemo(
    () =>
      roof
        ? calculateSolarHeatmap(roof, { obstacleMarkers: p.obstacles })
        : null,
    [roof, p.obstacles],
  );
  const angle =
    (getRoofOutlineAlignmentAngleDegrees(context.primaryRoof) ?? 0) +
    (p.landscape ? 0 : 90);
  const task = useMemo(
    () => ({ context, model: p.model, angle, heat: solar }),
    [context, p.model, angle, solar],
  );
  const layout = usePanelLayoutWorker(task);
  const busy = Boolean(roof && !layout.panels && !layout.error && !p.manual);
  const demand = useSolarFinancials({
    ...p.inputs,
    panelCapacityWatts: PANEL_TYPES[p.model].kw * 1000,
    shadeLossFraction: 0,
    roofMaxPanelCount: layout.panels?.length,
  });
  const target = p.target ?? demand.recommendedPanelCount;
  const panels = useMemo(() => {
    if (!context.primaryRoof) return noPanels;
    if (p.manual)
      return p.manual.filter(
        (panel) => validatePanelPlacement(panel.feature, context).isValid,
      );
    return (
      layout.panels?.slice(0, target).map(
        (feature, i): PlacedPanel => ({
          id: "auto-" + i,
          feature,
          panelTypeId: p.model,
          source: "auto",
        }),
      ) ?? noPanels
    );
  }, [context, p.manual, layout.panels, p.model, target]);
  const financials = useSolarFinancials({
    ...p.inputs,
    panelCapacityWatts: PANEL_TYPES[p.model].kw * 1000,
    shadeLossFraction: 0,
    selectedPanelCount: panels.length,
  });
  function change(patch: Partial<Project>) {
    const next = { ...p, ...patch };
    if (
      p.manual &&
      (patch.manual === null || (patch.model && patch.model !== p.model))
    ) {
      next.savedManual = { ...p.savedManual, [p.model]: p.manual };
    }
    if (patch.model && p.manual)
      next.manual = next.savedManual?.[patch.model] ?? [];
    if (patch.roofs && (!patch.roofs.length || patch.savedManual))
      next.savedManual = {};
    if (patch.roofs || patch.obstacles) setExpanded(false);
    if (
      Object.keys(patch).every((key) =>
        Object.is(p[key as keyof Project], next[key as keyof Project]),
      )
    )
      return;
    if (!sliding.current || !sliderChanged.current)
      setUndo((cur) => [...cur.slice(-39), p]);
    if (sliding.current) sliderChanged.current = true;
    setRedo([]);
    update(next);
  }
  const picked = detection?.roofPlanes[candidate];
  const selectedObstacles = useMemo(
    () =>
      picked
        ? (detection?.obstacles ?? []).filter((obstacle) =>
            booleanContains(picked.geometry, obstacle.geometry),
          )
        : [],
    [picked, detection],
  );
  const previewLines = includeLines ? picked?.roofLines : undefined;
  const previewObstacles = includeObstacles ? selectedObstacles : undefined;
  const map = useLeafletDraw({
    project: p,
    change,
    context,
    angle,
    panels,
    heat: heat ? solar : null,
    view,
    preview: traceDraft ?? picked?.geometry,
    previewLines,
    previewObstacles,
    onTrace: (geometry) => {
      setTraceDraft(geometry);
      setExpanded(false);
      focusInspector();
    },
    showPanels,
    showSetback: tab !== "Roof",
    selection,
    notify,
  });
  const { detectFromSnapshot, isDetecting } = useAutoRoofDetection();
  function focusInspector() {
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(".inspector h1")
        ?.focus({ preventScroll: true }),
    );
  }
  const go = (next: Tab) => {
    map.setTool("pan");
    setTab(next);
    setExpanded(false);
    if (next === "Panels") setShowPanels(true);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(".inspector h1")
        ?.focus({ preventScroll: true }),
    );
  };
  const draw = (tool: Tool) => {
    notify("");
    if (tool === "edit" && !roof) return;
    if (tool === "pan") setExpanded(false);
    map.setTool(map.tool === tool ? "pan" : tool);
    if (tool === "place" || tool === "erase") setShowPanels(true);
    if (tool === "trace") {
      clearSelection();
      setTab("Roof");
      setHeat(false);
    }
    if (tool === "box") {
      clearSelection();
      setView("satellite");
      setHeat(false);
      setTab("Roof");
    }
    if (
      tool !== "pan" &&
      tool !== "box" &&
      matchMedia("(max-width:700px)").matches
    )
      setExpanded(true);
    if (["polygon", "rectangle", "edit", "delete", "marker"].includes(tool))
      setTab("Roof");
  };
  function choose(bounds: L.LatLngBounds) {
    selectBox(bounds);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(".inspector h1")
        ?.focus({ preventScroll: true }),
    );
    map.setTool("pan");
    setIssue("");
    setDetection(null);
    setExpanded(false);
    requestAnimationFrame(() => {
      const active = map.map.current;
      if (active && !active.getBounds().contains(bounds))
        active.fitBounds(bounds, { padding: [35, 70], animate: false });
    });
  }
  const close = () => {
    if (!exporting) setModal(null);
  };
  function restore(direction: "undo" | "redo") {
    const stack = direction === "undo" ? undo : redo;
    const prior = stack[stack.length - 1];
    if (!prior) return;
    map.setTool("pan");
    clearSelection();
    if (direction === "undo") {
      setUndo(stack.slice(0, -1));
      setRedo((cur) => [...cur, p]);
    } else {
      setRedo(stack.slice(0, -1));
      setUndo((cur) => [...cur, p]);
    }
    update(prior);
  }
  function clearSelection() {
    run.current++;
    selectBox(null);
    setDetection(null);
    setTraceDraft(undefined);
    setIncludeLines(true);
    setIncludeObstacles(true);
    setIssue("");
    setCapturing(false);
  }
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        modal ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (
        (e.ctrlKey || e.metaKey) &&
        ["z", "y"].includes(e.key.toLowerCase())
      ) {
        e.preventDefault();
        if (map.vertices > (map.tool === "trace" ? 0 : 1)) {
          map.undoVertex();
          return;
        }
        if (!locked)
          restore(e.shiftKey || e.key.toLowerCase() === "y" ? "redo" : "undo");
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  });
  function applyRoofGeometry(geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon) {
    change({
      roofs: [shape(geometry)],
      obstacles: [],
      manual: null,
      savedManual: {},
      target: null,
    });
    clearSelection();
    go("Panels");
    notify("Roof applied.");
  }
  function applyBox() {
    if (selection)
      applyRoofGeometry(L.rectangle(selection).toGeoJSON(10).geometry);
  }
  function startRoofBox(mode: "box" | "detect") {
    setSelectionMode(mode);
    draw("box");
  }
  async function detect() {
    const active = map.map.current,
      element = map.container.current;
    if (!selection || !active || !element) return;
    const id = ++run.current;
    setIssue("");
    setCapturing(true);
    try {
      if (view !== "satellite")
        throw Error("Switch to Satellite to detect the roof.");
      const before = active.getBounds().toBBoxString();
      if (!active.getBounds().contains(selection))
        throw Error("Zoom out until the entire box is visible.");
      const nw = active.latLngToContainerPoint(selection.getNorthWest());
      const se = active.latLngToContainerPoint(selection.getSouthEast());
      const image = await captureMapSnapshot(element, active, {
        x: nw.x,
        y: nw.y,
        width: se.x - nw.x,
        height: se.y - nw.y,
      });
      if (!live.current || id !== run.current) return;
      if (before !== active.getBounds().toBBoxString())
        throw Error("The map moved. Try detection again.");
      const { x, y, width, height } = image.region;
      const upper = active.containerPointToLatLng([x, y]);
      const lower = active.containerPointToLatLng([x + width, y + height]);
      const result = await detectFromSnapshot({
        ...image,
        bounds: {
          west: upper.lng,
          east: lower.lng,
          north: upper.lat,
          south: lower.lat,
        },
        center: active.containerPointToLatLng([x + width / 2, y + height / 2]),
        projection: "web-mercator",
        zoom: Math.min(23, active.getZoom()),
        roofConfidenceThreshold: threshold,
        minRoofAreaPx: Math.max(
          90,
          Math.round(image.width * image.height * 0.003),
        ),
        minObstacleAreaPx: Math.max(
          8,
          Math.min(28, Math.round(image.width * image.height * 0.0001)),
        ),
      });
      if (!live.current || id !== run.current) return;
      if (!result.roofPlanes.length)
        throw Error(
          "No outline found. Box the entire roof with space around the edges, or lower the confidence threshold.",
        );
      setCandidate(0);
      setDetection(result);
      setTab("Roof");
      setExpanded(false);
      document.querySelector(".inspector-content")?.scrollTo(0, 0);
    } catch (e) {
      if (live.current && id === run.current)
        setIssue(
          e instanceof Error
            ? e.message
            : "Detection failed. You can still use the box or trace the roof.",
        );
    } finally {
      if (live.current && id === run.current) setCapturing(false);
    }
  }
  function applyDetection() {
    const plane = picked;
    if (!plane) return;
    const element = {
      ...shape(plane.geometry),
      source: "auto-detected" as const,
      confidence: plane.confidence,
      slope: {
        pitchDegrees: plane.estimatedPitchDegrees,
        aspectDegrees: plane.aspectDegrees,
      },
    };
    const obstacles = (previewObstacles ?? []).map((o) => ({
      id: nextShapeId(),
      layerId: nextShapeId(),
      type: "obstacle" as const,
      position: [o.geometry.coordinates[1], o.geometry.coordinates[0]] as [
        number,
        number,
      ],
      label: o.obstacleType,
      source: "auto-detected" as const,
      confidence: o.confidence,
      estimatedHeightM: o.estimatedHeightM,
      footprint: o.footprint,
    }));
    change({
      roofs: [
        element,
        ...(previewLines ?? []).map((line) => ({
          ...shape(line.geometry, true),
          type: "roof-line",
          source: "auto-detected" as const,
          style: { color: mapPalette.interior },
        })),
      ],
      obstacles,
      manual: null,
      savedManual: {},
      target: null,
    });
    clearSelection();
    go("Panels");
    notify("Detected roof added. Check the outline and obstacle positions.");
  }
  async function exportDesign(kind: "pdf" | "geojson" | "svg") {
    const element = map.container.current;
    if (!element) return;
    setIssue("");
    setExporting(true);
    try {
      const {
        buildFeatureCollection,
        downloadBlob,
        exportBlueprintPitchReport,
      } = await import("./lib/blueprintExport");
      if (kind === "geojson") {
        const data = buildFeatureCollection(
          p.roofs,
          p.obstacles,
          panels,
          context,
        );
        downloadBlob(
          new Blob([JSON.stringify(data, null, 2)], {
            type: "application/geo+json",
          }),
          p.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase() + ".geojson",
        );
      } else {
        let satelliteImage = null;
        if (kind === "pdf" && view === "satellite") {
          const image = await captureMapSnapshot(
            element,
            map.map.current ?? undefined,
          ).catch(() => null);
          if (image)
            satelliteImage = {
              dataUrl: "data:image/png;base64," + image.snapshotBase64,
              width: image.width,
              height: image.height,
            };
        }
        await exportBlueprintPitchReport({
          svgOnly: kind === "svg",
          address: p.demo ? p.name + " (illustrative demo)" : p.address,
          coordinates: p.demo ? null : p.center,
          roofElements: p.roofs,
          obstacleMarkers: p.obstacles,
          placedPanels: panels,
          panelLayoutContext: context,
          panelLayoutMode: p.manual ? "manual" : "auto",
          panelTypeId: p.model,
          roofAreaSummary: area,
          plannerInputs: {
            ...p.inputs,
            panelCapacityWatts: PANEL_TYPES[p.model].kw * 1000,
          },
          plannerFinancials: financials,
          plannerSyncMessage: "Planning estimate",
          panelLayoutMessage: null,
          solarHeatmap: solar,
          satelliteImage,
        });
      }
      setModal(null);
      notify("Design exported.");
    } catch (e) {
      setIssue(e instanceof Error ? e.message : "Export failed. Try again.");
    } finally {
      setExporting(false);
    }
  }
  const exportPlan = () => {
    setIssue("");
    setModal("export");
  };
  const detectionControls = (
    <div className="selection">
      {traceDraft ? (
        <>
          <p className="intro">
            Check the traced edges against the roof, then apply the outline to
            start placing panels.
          </p>
          <button
            className="primary wide"
            onClick={() => applyRoofGeometry(traceDraft)}
          >
            Apply traced roof <ArrowRight />
          </button>
          {area && (
            <small>
              This replaces the current outline and layout. Undo restores them.
            </small>
          )}
          <div className="selection-back">
            <button className="text-action" onClick={() => draw("trace")}>
              Trace again
            </button>
            <button className="text-action" onClick={clearSelection}>
              Cancel
            </button>
          </div>
        </>
      ) : map.tool === "box" ? (
        <>
          <div className="tool-guidance">
            <SquareDashed />
            <span>
              <strong>
                {selectionMode === "detect"
                  ? "Box a roof to scan"
                  : "Draw a box around the roof"}
              </strong>
              <small>
                {selectionMode === "detect"
                  ? "Leave a little space around the roof. Drag a box or tap two opposite corners."
                  : "Drag across the roof or tap two opposite corners."}
              </small>
            </span>
          </div>
          <button className="outline wide" onClick={() => map.setTool("pan")}>
            Cancel drawing
          </button>
        </>
      ) : selection ? (
        <>
          <p className="intro">
            {detection
              ? "Check that the highlighted outline matches the roof."
              : "Use the box as a rectangular roof, or ask AI to identify the edges inside it."}
          </p>
          {detection && picked && (
            <div className="scan-results">
              {detection.roofPlanes.length > 1 && (
                <label className="field">
                  <span>Outline to apply</span>
                  <select
                    value={candidate}
                    onChange={(e) => setCandidate(+e.target.value)}
                  >
                    {detection.roofPlanes.map((item, i) => (
                      <option key={item.id} value={i}>
                        {i === 0 ? "Recommended" : `Alternative ${i}`} ·{" "}
                        {Math.round(item.areaSqM)} m²
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="scan-feature">
                <span className="scan-symbol roof-symbol" />
                <span>Roof footprint</span>
                <strong>{picked.areaSqM.toFixed(1)} m²</strong>
              </div>
              <label className="scan-feature">
                <span className="scan-symbol line-symbol" />
                <span>
                  Interior lines <small>{picked.roofLines.length}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label="Include detected interior lines"
                  checked={includeLines && picked.roofLines.length > 0}
                  disabled={!picked.roofLines.length}
                  onChange={(e) => setIncludeLines(e.target.checked)}
                />
              </label>
              <label className="scan-feature">
                <span className="scan-symbol obstacle-symbol" />
                <span>
                  Possible obstacles <small>{selectedObstacles.length}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label="Include detected obstacles"
                  checked={includeObstacles && selectedObstacles.length > 0}
                  disabled={!selectedObstacles.length}
                  onChange={(e) => setIncludeObstacles(e.target.checked)}
                />
              </label>
              <p>
                Check the highlighted features. Included lines and obstacles
                keep panels from crossing them.
              </p>
            </div>
          )}
          {issue && (
            <div className="inline-status">
              <p role="alert">{issue}</p>
              <label className="field">
                Detection threshold · {Math.round(threshold * 100)}%
              </label>
              <input
                aria-label="Detection threshold"
                type="range"
                min=".2"
                max=".9"
                step=".05"
                value={threshold}
                onChange={(e) => setThreshold(+e.target.value)}
              />
            </div>
          )}
          {!detection && (
            <>
              {selectionMode === "box" && (
                <button className="primary wide" onClick={applyBox}>
                  Apply rectangle <ArrowRight />
                </button>
              )}
              <button
                className={
                  (selectionMode === "detect" ? "primary" : "outline") + " wide"
                }
                disabled={capturing || isDetecting}
                onClick={() => void detect()}
              >
                <Scan />
                {capturing || isDetecting
                  ? "Detecting outline…"
                  : "Detect outline with AI"}
              </button>
              {selectionMode === "detect" && (
                <button className="outline wide" onClick={applyBox}>
                  Use rectangle instead
                </button>
              )}
              <small>
                Detection sends the selected image and coordinates to the
                configured detection service.
              </small>
            </>
          )}
          {area && (
            <small>
              Applying another outline replaces the current roof and layout.
              Undo restores them.
            </small>
          )}
          {!detection && (
            <div className="selection-back">
              <button className="text-action" onClick={() => draw("box")}>
                Redraw box
              </button>
              <button className="text-action" onClick={clearSelection}>
                Cancel
              </button>
            </div>
          )}
        </>
      ) : map.tool === "pan" ? (
        <section className="scan-action">
          <div className="scan-visual" aria-hidden="true">
            <div className="scan-grid" />
            <div className="scan-target">
              <span className="scan-outline" />
              <span className="scan-ridge" />
              <span className="scan-obstacle" />
            </div>
          </div>
          <div className="scan-body">
            <h2>
              <Scan /> AI roof detection
            </h2>
            <p>
              Box one building to find its outline, interior lines, and visible
              obstacles.
            </p>
            <button
              className={(area ? "outline" : "primary") + " wide"}
              onClick={() => startRoofBox("detect")}
            >
              Select area to scan <ArrowRight />
            </button>
          </div>
        </section>
      ) : (
        <div className="tool-guidance">
          <SquareDashed />
          <span>
            <strong>
              {map.tool === "trace"
                ? "Trace the roof corners"
                : "Editing the roof"}
            </strong>
            <small>Use the controls on the map to finish or cancel.</small>
          </span>
        </div>
      )}
    </div>
  );
  const views = p.demo
    ? basemaps.filter(([mode]) => mode !== "normal")
    : basemaps;
  const drawing = [
    "box",
    "trace",
    "polygon",
    "rectangle",
    "circle",
    "polyline",
    "marker",
    "edit",
    "delete",
  ].includes(map.tool);
  const locked = drawing || !!selection || !!traceDraft;
  const stage = tab === "Roof" ? 1 : tab === "Panels" ? 2 : 3;
  const tracing =
    map.tool === "trace" || map.tool === "polygon" || map.tool === "polyline";
  return (
    <div
      className={
        "studio" +
        (tab === "Financials" ? " estimate-stage" : "") +
        (expanded ? " expanded" : "") +
        (selection || traceDraft || map.tool === "box" ? " choosing" : "")
      }
      onPointerDownCapture={(e) => {
        if (e.target instanceof HTMLInputElement && e.target.type === "range") {
          sliding.current = true;
          sliderChanged.current = false;
        }
      }}
    >
      <header className="topbar">
        <button
          className="brand-link"
          aria-label="Back to property search"
          disabled={locked}
          onClick={home}
        >
          <Brand />
        </button>
        <nav className="workflow" aria-label="Planning steps">
          {workflow.map(([label, Icon], index) => (
            <button
              key={label}
              aria-current={index === stage ? "step" : undefined}
              disabled={locked || (index > 1 && !roof)}
              onClick={() =>
                index === 0
                  ? home()
                  : go(
                      index === 1
                        ? "Roof"
                        : index === 2
                          ? "Panels"
                          : "Financials",
                    )
              }
            >
              <Icon />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <ProjectsButton
          onClick={() => setModal("projects")}
          disabled={locked}
        />
      </header>
      <main className="workspace">
        <div className="project-bar">
          <div className="project-identity">
            <span className="project-emblem" aria-hidden="true">
              <MapPin />
            </span>
            <div className="project-name">
              <strong title={p.name}>{p.name}</strong>
              <span
                className={"saved" + (saved ? "" : " problem")}
                role="status"
              >
                {saved ? <Check /> : <CloudAlert />}
                {saved ? "Saved on this device" : "Unable to save"}
              </span>
            </div>
          </div>
          <div className="history" role="group" aria-label="Edit history">
            <button
              title="Undo (Ctrl or ⌘ Z)"
              aria-label="Undo"
              disabled={!undo.length || locked}
              onClick={() => restore("undo")}
            >
              <Undo2 />
            </button>
            <button
              title="Redo (Ctrl or ⌘ Shift Z)"
              aria-label="Redo"
              disabled={!redo.length || locked}
              onClick={() => restore("redo")}
            >
              <Redo2 />
            </button>
          </div>
        </div>
        <div className="work-grid">
          <section
            aria-label="Roof map"
            className={"map-shell " + (view === "blueprint" ? "blueprint" : "")}
          >
            <div ref={map.container} className="map-viewport" />
            {map.tool === "box" && map.map.current && (
              <RoofBox map={map.map.current} onSelect={choose} />
            )}
            <div className="map-address glass" title={p.address}>
              <MapPin />
              <span>{p.demo ? "Sample imagery" : p.address}</span>
            </div>
            <div className="layer-menu" ref={layerMenu}>
              <button
                className="glass"
                aria-expanded={layers}
                aria-label="Map layers"
                onClick={() => setLayers((v) => !v)}
              >
                <Layers />
                <span>{views.find(([id]) => id === view)?.[1]}</span>
                <ChevronDown />
              </button>
              {layers && (
                <div className="layer-options glass">
                  {views.map(([id, label]) => (
                    <button
                      key={id}
                      aria-pressed={id === view}
                      onClick={() => {
                        setView(id);
                        setLayers(false);
                      }}
                    >
                      {label}
                      {id === view && <Check />}
                    </button>
                  ))}
                  <hr />
                  <button
                    disabled={!solar}
                    aria-pressed={heat}
                    onClick={() => {
                      setHeat((v) => !v);
                      setLayers(false);
                    }}
                  >
                    <Sun />
                    Solar exposure{heat && <Check />}
                  </button>
                </div>
              )}
            </div>
            {!locked && map.tool === "pan" && tab !== "Financials" && (
              <MapToolDock
                layout={tab === "Panels"}
                manual={!!p.manual}
                hasRoof={!!roof}
                draw={(tool) =>
                  tool === "box" ? startRoofBox("box") : draw(tool)
                }
              />
            )}
            {!!roof && !locked && (
              <div className="map-overlays glass" aria-label="Map overlays">
                <button
                  aria-pressed={showPanels}
                  disabled={map.tool === "erase" || map.tool === "place"}
                  onClick={() => setShowPanels((v) => !v)}
                >
                  <Grid2X2 /> Panels
                </button>
                <button
                  aria-pressed={heat}
                  disabled={!solar}
                  onClick={() => setHeat((v) => !v)}
                >
                  <Sun /> Exposure
                </button>
              </div>
            )}
            <button
              className="expand-map glass"
              aria-label={expanded ? "Show design controls" : "Expand map"}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? <Minimize2 /> : <Maximize2 />}
            </button>
            <div className="floating-tools map-nav glass">
              <button
                aria-label="Fit to site"
                title="Fit to site"
                onClick={map.center}
              >
                <Focus />
              </button>
              <hr />
              <button
                aria-label="Zoom in"
                title="Zoom in"
                onClick={() => map.map.current?.zoomIn()}
              >
                <Plus />
              </button>
              <button
                aria-label="Zoom out"
                title="Zoom out"
                onClick={() => map.map.current?.zoomOut()}
              >
                <Minus />
              </button>
            </div>
            {heat && solar && (
              <div className="exposure-legend">
                {solar.isUniform ? (
                  <span>Similar exposure across the roof</span>
                ) : (
                  <>
                    <strong>Relative exposure</strong>
                    <div className="exposure-scale" />
                    <div className="row">
                      <span>Lower</span>
                      <span>Higher</span>
                    </div>
                  </>
                )}
              </div>
            )}
            {(drawing || map.tool === "place" || map.tool === "erase") && (
              <div
                className={
                  "map-task glass" + (map.tool === "box" ? " box-task" : "")
                }
              >
                <span>
                  {map.tool === "box"
                    ? "Drag a box or tap two opposite corners"
                    : map.tool === "edit"
                      ? "Drag a shape handle"
                      : map.tool === "delete"
                        ? "Select shapes. Removing the roof clears its exclusions."
                        : map.tool === "place"
                          ? "Select a spot for the panel"
                          : map.tool === "erase"
                            ? "Select a panel to remove"
                            : map.tool === "marker"
                              ? "Select a spot for the obstacle"
                              : tracing
                                ? map.vertices + " points · Select corners"
                                : "Drag to draw a shape"}
                </span>
                {map.tool === "box" && (
                  <button
                    className="outline center-box"
                    onClick={() => {
                      const active = map.map.current!;
                      const size = active.getSize();
                      choose(
                        L.latLngBounds(
                          active.containerPointToLatLng([
                            size.x * 0.1,
                            size.y * 0.16,
                          ]),
                          active.containerPointToLatLng([
                            size.x * 0.9,
                            size.y * 0.84,
                          ]),
                        ),
                      );
                    }}
                  >
                    Select center
                  </button>
                )}
                {tracing && (
                  <button
                    aria-label="Undo last point"
                    disabled={map.vertices < (map.tool === "trace" ? 1 : 2)}
                    onClick={map.undoVertex}
                  >
                    <Undo2 />
                  </button>
                )}
                {["edit", "delete", "trace", "polygon", "polyline"].includes(
                  map.tool,
                ) && (
                  <button
                    className="primary"
                    disabled={
                      tracing &&
                      map.vertices < (map.tool === "polyline" ? 2 : 3)
                    }
                    onClick={map.finish}
                  >
                    {tracing ? "Finish" : "Save"}
                  </button>
                )}
                <button
                  className="outline"
                  onClick={() => {
                    map.setTool("pan");
                    setExpanded(false);
                  }}
                >
                  {drawing ? "Cancel" : "Done"}
                </button>
              </div>
            )}
            {map.imageryLoading && view !== "blueprint" && (
              <div className="map-loading glass" role="status">
                Loading{" "}
                {view === "satellite" ? "satellite imagery" : "street map"}…
              </div>
            )}
            {map.tileError && view !== "blueprint" && (
              <div className="tile-error">
                Imagery is incomplete. Zoom out or try Street view to locate the
                property.
              </div>
            )}
          </section>
          <Inspector
            locked={locked}
            selecting={!!selection || !!traceDraft}
            p={p}
            change={change}
            tab={tab}
            go={go}
            area={area}
            capacity={layout.panels?.length}
            f={{
              ...financials,
              recommendedPanelCount: demand.recommendedPanelCount,
            }}
            tool={map.tool}
            draw={draw}
            manual={() => {
              if (!p.manual)
                change({ manual: p.savedManual?.[p.model] ?? panels });
              setShowPanels(true);
              map.setTool("place");
              if (matchMedia("(max-width:700px)").matches) setExpanded(true);
            }}
            detect={detectionControls}
            reviewActions={
              tab === "Roof" && picked ? (
                <>
                  <button className="outline" onClick={clearSelection}>
                    Reject result
                  </button>
                  <button className="primary" onClick={applyDetection}>
                    Apply roof <ArrowRight />
                  </button>
                </>
              ) : undefined
            }
            exportPlan={exportPlan}
            busy={busy}
          />
        </div>
      </main>
      {(notice || layout.error) && (
        <div className="toast" role="status">
          {notice || layout.error}
        </div>
      )}
      {modal === "projects" && (
        <Projects
          library={library}
          p={p}
          close={close}
          select={(item) => {
            close();
            open(item);
          }}
          rename={(name) => change({ name })}
          create={home}
          remove={remove}
        />
      )}
      {modal === "export" && (
        <Modal title="Export design" icon={<ArrowDownToLine />} close={close}>
          <p>
            {p.demo
              ? "The sample uses illustrative imagery and coordinates. "
              : ""}
            Download the current roof, obstacles, and panel layout.
          </p>
          <button
            className="list-item dialog-item"
            disabled={exporting}
            aria-labelledby="export-pdf"
            aria-describedby="export-pdf-detail"
            onClick={() => void exportDesign("pdf")}
          >
            <span className="item-emblem">
              <ClipboardList />
            </span>
            <span className="item-label">
              <strong id="export-pdf">PDF estimate</strong>
              <small id="export-pdf-detail">Layout and savings report</small>
            </span>
            <ArrowDownToLine />
          </button>
          <button
            className="list-item dialog-item"
            disabled={exporting}
            aria-labelledby="export-svg"
            aria-describedby="export-svg-detail"
            onClick={() => void exportDesign("svg")}
          >
            <span className="item-emblem">
              <FileCode />
            </span>
            <span className="item-label">
              <strong id="export-svg">SVG blueprint</strong>
              <small id="export-svg-detail">
                Scalable drawing of the design
              </small>
            </span>
            <ArrowDownToLine />
          </button>
          {issue && <p role="alert">{issue}</p>}
          <button
            className="list-item dialog-item"
            disabled={exporting}
            aria-labelledby="export-geojson"
            aria-describedby="export-geojson-detail"
            onClick={() => void exportDesign("geojson")}
          >
            <span className="item-emblem">
              <Layers />
            </span>
            <span className="item-label">
              <strong id="export-geojson">GeoJSON geometry</strong>
              <small id="export-geojson-detail">
                Roof, exclusions, and panel coordinates
              </small>
            </span>
            <ArrowDownToLine />
          </button>
          {exporting && <p role="status">Preparing download…</p>}
        </Modal>
      )}
    </div>
  );
}
