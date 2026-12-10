import type { Map as LeafletMap } from "leaflet";

const MAX_CAPTURE_EDGE = 1536;
// Leave room in Vercel's request limit for the bounds and detection settings.
const MAX_DETECTION_IMAGE_BYTES = 4_000_000;
type Rect = { x: number; y: number; width: number; height: number };
export type SnapshotResult = {
  snapshotBase64: string;
  width: number;
  height: number;
  region: Rect;
};

function intersection(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

// Use the union of valid tile rectangles so overlapping zoom tiles cannot
// disguise missing imagery. Work in map CSS pixels and preserve source detail.
export function coveredArea(rects: Rect[]) {
  const boundaries = Array.from(
    new Set(rects.flatMap((r) => [r.x, r.x + r.width])),
  ).sort((a, b) => a - b);
  let area = 0;
  for (let i = 1; i < boundaries.length; i++) {
    const left = boundaries[i - 1],
      right = boundaries[i];
    const spans = rects
      .filter((r) => r.x <= left && r.x + r.width >= right)
      .sort((a, b) => a.y - b.y);
    let end = -Infinity;
    for (const span of spans) {
      area +=
        (right - left) *
        Math.max(0, span.y + span.height - Math.max(span.y, end));
      end = Math.max(end, span.y + span.height);
    }
  }
  return area;
}

function settleImage(image: HTMLImageElement): Promise<void> {
  if (image.complete) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      image.removeEventListener("load", done);
      image.removeEventListener("error", done);
      resolve();
    };
    const timer = window.setTimeout(done, 4500);
    image.addEventListener("load", done, { once: true });
    image.addEventListener("error", done, { once: true });
  });
}

export async function captureMapSnapshot(
  container: HTMLDivElement,
  _map?: LeafletMap,
  requested?: Rect,
): Promise<SnapshotResult> {
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  const view = container.getBoundingClientRect();
  const viewport = { x: 0, y: 0, width: view.width, height: view.height };
  const region = intersection(requested ?? viewport, viewport);
  if (!region || region.width < 16 || region.height < 16)
    throw new Error("Zoom in and select a larger area for detection.");
  const readTiles = () =>
    Array.from(
      container.querySelectorAll<HTMLImageElement>(
        "img.leaflet-tile, img.sample-image",
      ),
    ).flatMap((image) => {
      const bounds = image.getBoundingClientRect();
      const rect = {
        x: bounds.left - view.left,
        y: bounds.top - view.top,
        width: bounds.width,
        height: bounds.height,
      };
      const visible = intersection(rect, region);
      return visible && getComputedStyle(image).visibility !== "hidden"
        ? [{ image, rect, visible }]
        : [];
    });
  await Promise.all(readTiles().map((tile) => settleImage(tile.image)));
  const tiles = readTiles().filter(
    ({ image }) =>
      image.complete && image.naturalWidth > 0 && image.naturalHeight > 0,
  );
  if (
    coveredArea(tiles.map((tile) => tile.visible)) <
    region.width * region.height * (requested ? 0.99 : 0.9)
  ) {
    throw new Error(
      "Part of the selected imagery is missing. Let the map load, zoom out, or try another view.",
    );
  }
  const native = Math.max(
    1,
    ...tiles.map(({ image, rect }) => image.naturalWidth / rect.width),
  );
  const scale = Math.min(
    native,
    3,
    MAX_CAPTURE_EDGE / Math.max(region.width, region.height),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(region.width * scale));
  canvas.height = Math.max(1, Math.round(region.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to initialize the image capture.");
  context.scale(canvas.width / region.width, canvas.height / region.height);
  for (const { image, rect } of tiles)
    context.drawImage(
      image,
      rect.x - region.x,
      rect.y - region.y,
      rect.width,
      rect.height,
    );
  let snapshotBase64: string;
  try {
    snapshotBase64 = canvas.toDataURL("image/png").split(",")[1];
    if (requested && snapshotBase64.length > MAX_DETECTION_IMAGE_BYTES) {
      snapshotBase64 = canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
    }
  } catch {
    throw new Error(
      "The map imagery provider did not allow image capture. Try tracing the roof manually.",
    );
  }
  return { snapshotBase64, width: canvas.width, height: canvas.height, region };
}
