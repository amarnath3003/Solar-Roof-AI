import { useRef, useState, type PointerEvent } from "react";
import L from "leaflet";

type BoxProps = { map: L.Map; onSelect: (bounds: L.LatLngBounds) => void };

// Keep the box in viewport pixels until commitment. This supports dragging
// and two independent taps without allowing Leaflet to pan between corners.
export function RoofBox({ map, onSelect }: BoxProps) {
  const [anchor, setAnchor] = useState<L.Point | null>(null);
  const [end, setEnd] = useState<L.Point | null>(null);
  const pointer = useRef<number | null>(null);
  function point(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return L.point(
      Math.round(Math.max(0, Math.min(rect.width, e.clientX - rect.left))),
      Math.round(Math.max(0, Math.min(rect.height, e.clientY - rect.top))),
    );
  }
  return (
    <div
      className="box-surface"
      aria-label="Choose two opposite corners of the rooftop"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        pointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        const next = point(e);
        if (!anchor) setAnchor(next);
        setEnd(next);
      }}
      onPointerMove={(e) => {
        if (e.isPrimary && anchor) setEnd(point(e));
      }}
      onPointerCancel={() => {
        pointer.current = null;
        setAnchor(null);
        setEnd(null);
      }}
      onPointerUp={(e) => {
        if (e.pointerId !== pointer.current || !anchor) return;
        pointer.current = null;
        const next = point(e);
        setEnd(next);
        if (Math.abs(next.x - anchor.x) < 8 || Math.abs(next.y - anchor.y) < 8)
          return;
        onSelect(
          L.latLngBounds(
            map.containerPointToLatLng(anchor),
            map.containerPointToLatLng(next),
          ),
        );
      }}
    >
      {anchor && end && (
        <span
          style={{
            left: Math.min(anchor.x, end.x),
            top: Math.min(anchor.y, end.y),
            width: Math.max(6, Math.abs(anchor.x - end.x)),
            height: Math.max(6, Math.abs(anchor.y - end.y)),
          }}
        />
      )}
    </div>
  );
}
