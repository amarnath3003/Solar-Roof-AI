import { useEffect, useState } from "react";
import type { Request } from "@/workers/panelLayout.worker";
type Result = { panels?: GeoJSON.Feature<GeoJSON.Polygon>[]; error?: string };
// A changed roof cancels expensive work. Bill and count changes reuse the ranked grid.
export function usePanelLayoutWorker(request: Request) {
  const [result, set] = useState<{ request: Request; data: Result }>();
  useEffect(() => {
    if (!request.context.primaryRoof) return;
    const worker = new Worker(
      new URL("../workers/panelLayout.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.onmessage = (e) => set({ request, data: e.data });
    worker.onerror = () =>
      set({
        request,
        data: { error: "Layout calculation failed. Try a smaller outline." },
      });
    worker.postMessage(request);
    return () => worker.terminate();
  }, [request]);
  return !request.context.primaryRoof
    ? { panels: [] }
    : result?.request === request
      ? result.data
      : {};
}
