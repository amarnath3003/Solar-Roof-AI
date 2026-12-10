import { useCallback, useState } from "react";
import {
  AutoDetectedRoofLine,
  AutoDetectedObstacle,
  AutoRoofDetectionRequest,
  AutoRoofDetectionResult,
} from "@/types";

/**
 * Use the same-origin detection API in production, or a separate FastAPI
 * server configured with VITE_BACKEND_URL. Local dev defaults to port 8000.
 */

const BACKEND_URL = (
  import.meta.env.VITE_BACKEND_URL ||
  (import.meta.env.DEV ? "http://localhost:8000" : "")
).replace(/\/$/, "");
const DETECT_ENDPOINT = `${BACKEND_URL}/api/v1/roof/detect`;

type BackendPolygon = { type: "Polygon"; coordinates: number[][][] };
type BackendPoint = { type: "Point"; coordinates: number[] };

type BackendRoofPlane = {
  id: string;
  confidence: number;
  estimated_pitch_degrees: number;
  aspect_degrees: number;
  area_sq_m: number;
  geometry: BackendPolygon;
  roof_lines?: AutoDetectedRoofLine[];
};

type BackendObstacle = {
  id: string;
  confidence: number;
  obstacle_type: string;
  estimated_height_m: number;
  geometry: BackendPoint;
  footprint?: BackendPolygon | null;
  source?: AutoDetectedObstacle["source"];
};

type BackendMetadata = {
  processing_ms: number;
  roof_candidates: number;
  obstacle_candidates: number;
  filtered_roof_planes: number;
  filtered_obstacles: number;
  model: string;
  image_quality: number;
  input_width: number;
  input_height: number;
  warning_codes: string[];
  warnings: string[];
  estimated_metrics: string[];
};

type BackendDetectionResponse = {
  roof_planes: BackendRoofPlane[];
  obstacles: BackendObstacle[];
  metadata: BackendMetadata;
};

function removeDataUrlPrefix(value: string): string {
  if (!value.includes(",")) return value;
  return value.split(",", 2)[1] ?? value;
}

function toBackendRequest(request: AutoRoofDetectionRequest) {
  const minRoofAreaPx = Math.max(50, request.minRoofAreaPx ?? 500);
  const minObstacleAreaPx = Math.min(
    minRoofAreaPx - 1,
    Math.max(5, request.minObstacleAreaPx ?? 35),
  );

  return {
    center: { lat: request.center.lat, lng: request.center.lng },
    bounds: {
      west: request.bounds.west,
      south: request.bounds.south,
      east: request.bounds.east,
      north: request.bounds.north,
    },
    snapshot_base64: removeDataUrlPrefix(request.snapshotBase64),
    width: request.width,
    height: request.height,
    zoom: request.zoom,
    projection: request.projection ?? "geographic",
    min_roof_area_px: minRoofAreaPx,
    min_obstacle_area_px: minObstacleAreaPx,
    roof_confidence_threshold: Math.max(
      0,
      Math.min(1, request.roofConfidenceThreshold ?? 0.4),
    ),
    obstacle_confidence_threshold: Math.max(
      0,
      Math.min(1, request.obstacleConfidenceThreshold ?? 0.45),
    ),
  };
}

function mapBackendResponse(
  payload: BackendDetectionResponse,
): AutoRoofDetectionResult {
  return {
    roofPlanes: payload.roof_planes.map((plane) => ({
      id: plane.id,
      confidence: plane.confidence,
      estimatedPitchDegrees: plane.estimated_pitch_degrees,
      aspectDegrees: plane.aspect_degrees,
      areaSqM: plane.area_sq_m,
      geometry: plane.geometry,
      roofLines: plane.roof_lines ?? [],
    })),
    obstacles: payload.obstacles.map((obstacle) => ({
      id: obstacle.id,
      confidence: obstacle.confidence,
      obstacleType: obstacle.obstacle_type,
      estimatedHeightM: obstacle.estimated_height_m,
      geometry: obstacle.geometry,
      footprint: obstacle.footprint ?? undefined,
      source: obstacle.source ?? "model",
    })),
    metadata: {
      processingMs: payload.metadata.processing_ms,
      roofCandidates: payload.metadata.roof_candidates,
      obstacleCandidates: payload.metadata.obstacle_candidates,
      filteredRoofPlanes: payload.metadata.filtered_roof_planes,
      filteredObstacles: payload.metadata.filtered_obstacles,
      model: payload.metadata.model,
      imageQuality: payload.metadata.image_quality,
      inputWidth: payload.metadata.input_width,
      inputHeight: payload.metadata.input_height,
      warningCodes: payload.metadata.warning_codes ?? [],
      warnings: payload.metadata.warnings ?? [],
      estimatedMetrics: payload.metadata.estimated_metrics ?? [],
    },
  };
}

function toErrorMessage(error: unknown): string {
  if (error instanceof TypeError) {
    return import.meta.env.DEV
      ? `Cannot reach the roof detection backend at ${BACKEND_URL}. Start the local API or set VITE_BACKEND_URL.`
      : "The roof detection service is unavailable. Try again or trace the roof on the map.";
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Detection request failed.";
}

export function useAutoRoofDetection() {
  const [isDetecting, setIsDetecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const detectFromSnapshot = useCallback(
    async (request: AutoRoofDetectionRequest) => {
      setIsDetecting(true);
      setError(null);

      try {
        const response = await fetch(DETECT_ENDPOINT, {
          method: "POST",
          signal: AbortSignal.timeout(60000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(toBackendRequest(request)),
        });

        if (!response.ok) {
          const detail = await response
            .json()
            .then((body: { detail?: string }) => body.detail)
            .catch(() => null);
          throw new Error(
            typeof detail === "string"
              ? detail
              : `Roof detection failed (${response.status}). Try a smaller crop.`,
          );
        }

        const payload = (await response.json()) as BackendDetectionResponse;
        return mapBackendResponse(payload);
      } catch (requestError) {
        const message = toErrorMessage(requestError);
        setError(message);
        throw new Error(message);
      } finally {
        setIsDetecting(false);
      }
    },
    [],
  );

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    detectFromSnapshot,
    isDetecting,
    error,
    clearError,
  };
}
