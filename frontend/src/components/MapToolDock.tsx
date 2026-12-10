import {
  Circle,
  Ellipsis,
  Eraser,
  MousePointer2,
  PenTool,
  Plus,
  Square,
  SquareDashed,
  Waypoints,
  MapPin,
  Trash2,
} from "lucide-react";
import type { Tool } from "@/hooks/useLeafletDraw";

export function MapToolDock({
  hasRoof,
  manual,
  layout,
  draw,
}: {
  hasRoof: boolean;
  manual: boolean;
  layout: boolean;
  draw: (tool: Tool) => void;
}) {
  if (layout)
    return manual ? (
      <div className="map-dock" role="group" aria-label="Manual panel tools">
        <button className="dock-primary" onClick={() => draw("place")}>
          <Plus />
          <span>Place panel</span>
        </button>
        <button onClick={() => draw("erase")}>
          <Eraser />
          <span>Remove panel</span>
        </button>
      </div>
    ) : null;

  return (
    <div className="map-dock" role="group" aria-label="Manual roof tools">
      <button className="dock-primary" onClick={() => draw("trace")}>
        <PenTool />
        <span>Trace roof</span>
      </button>
      <button onClick={() => draw("box")}>
        <SquareDashed />
        <span>Box roof</span>
      </button>
      {hasRoof && (
        <button onClick={() => draw("edit")}>
          <MousePointer2 />
          <span>Edit shapes</span>
        </button>
      )}
      <details className="dock-more">
        <summary aria-label="More map tools" title="More map tools">
          <Ellipsis />
          <span>More</span>
        </summary>
        <div className="dock-flyout">
          {hasRoof && (
            <>
              <button onClick={() => draw("marker")}>
                <MapPin />
                Mark obstacle
              </button>
              <button onClick={() => draw("polyline")}>
                <Waypoints />
                Draw interior line
              </button>
              <button onClick={() => draw("polygon")}>
                <PenTool />
                Draw exclusion
              </button>
            </>
          )}
          <button onClick={() => draw("rectangle")}>
            <Square />
            {hasRoof ? "Rectangle exclusion" : "Rectangle roof"}
          </button>
          <button onClick={() => draw("circle")}>
            <Circle />
            {hasRoof ? "Circular exclusion" : "Circular roof"}
          </button>
          {hasRoof && (
            <button onClick={() => draw("delete")}>
              <Trash2 />
              Remove shapes
            </button>
          )}
        </div>
      </details>
    </div>
  );
}
