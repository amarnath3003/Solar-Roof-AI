export type TracePoint = { x: number; y: number };

function orientation(a: TracePoint, b: TracePoint, c: TracePoint) {
  const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return Math.abs(cross) < 1e-7 ? 0 : Math.sign(cross);
}

function onSegment(a: TracePoint, b: TracePoint, p: TracePoint) {
  return (
    p.x >= Math.min(a.x, b.x) &&
    p.x <= Math.max(a.x, b.x) &&
    p.y >= Math.min(a.y, b.y) &&
    p.y <= Math.max(a.y, b.y)
  );
}

function intersects(
  a: TracePoint,
  b: TracePoint,
  c: TracePoint,
  d: TracePoint,
) {
  const first = orientation(a, b, c),
    second = orientation(a, b, d);
  const third = orientation(c, d, a),
    fourth = orientation(c, d, b);
  return (
    (first * second < 0 && third * fourth < 0) ||
    (first === 0 && onSegment(a, b, c)) ||
    (second === 0 && onSegment(a, b, d)) ||
    (third === 0 && onSegment(c, d, a)) ||
    (fourth === 0 && onSegment(c, d, b))
  );
}

export function canTraceTo(
  points: TracePoint[],
  next: TracePoint,
  close = false,
) {
  const last = points[points.length - 1];
  if (!last) return true;
  if (Math.hypot(next.x - last.x, next.y - last.y) < 2) return false;
  const previous = points[points.length - 2];
  if (
    previous &&
    orientation(previous, last, next) === 0 &&
    (last.x - previous.x) * (next.x - last.x) +
      (last.y - previous.y) * (next.y - last.y) <
      0
  )
    return false;
  for (let i = close ? 1 : 0; i < points.length - 2; i++) {
    if (intersects(last, next, points[i], points[i + 1])) return false;
  }
  return true;
}

export function canCloseTrace(points: TracePoint[]) {
  if (points.length < 3 || !canTraceTo(points, points[0], true)) return false;
  // Translate to the first point to keep the shoelace calculation precise.
  const origin = points[0];
  let twiceArea = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1];
    twiceArea +=
      (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
  }
  return Math.abs(twiceArea) >= 12;
}
