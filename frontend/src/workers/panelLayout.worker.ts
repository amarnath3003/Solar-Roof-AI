import { autoPackPanelsToCapacity } from "../lib/panelLayout";
import type { SolarHeatmap } from "../lib/solarHeatmap";
import type { PanelLayoutContext, PanelTypeId } from "../types";
export type Request = {
  context: PanelLayoutContext;
  model: PanelTypeId;
  angle: number;
  heat: SolarHeatmap | null;
};
self.onmessage = ({ data }: MessageEvent<Request>) => {
  try {
    const result = autoPackPanelsToCapacity(
      data.context,
      data.model,
      data.angle,
      {
        fixedOrientation: true,
        panelGapMeters: 0.08,
        solarHeatmap: data.heat?.isUniform ? null : data.heat,
      },
    );
    self.postMessage({ panels: result.panels });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error
          ? error.message
          : "Layout failed. Check the roof outline.",
    });
  }
};
