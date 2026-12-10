"""Convert local model instances into the API's geo-referenced DetectionResponse.

This is the replacement for the Roboflow path: it drives the in-house
instance-segmentation model, straightens every roof mask into a vector outline,
and reuses the geo/measurement helpers that already back the OpenCV pipeline.
"""

from __future__ import annotations

import json
import logging
import time
from typing import List, Optional, Tuple

import cv2
import numpy as np

logger = logging.getLogger(__name__)

from app.schemas.detection import (
    DetectionMetadata,
    DetectionRequest,
    DetectionResponse,
    Obstacle,
    RoofPlane,
)
from app.services.image_processing import (
    PixelToGeoContext,
    _area_px_to_sq_m,
    _estimate_slope,
    _image_quality_score,
    _prepare_grayscale,
)
from ml import config as ml_config
from app.services.roof_refinement import (
    combine_footprints, contrast_obstacles, ellipse, exterior, geo_polygon, make_obstacle,
    pixel_ring, roof_lines,
)

_MODEL_NAME = "roof-seg-yolo11-local"


def model_available() -> bool:
    """True when a trained checkpoint exists on disk."""

    try:
        from ml.inference import RoofSegmenter

        return RoofSegmenter.shared().available()
    except Exception:
        logger.exception("ML model availability check failed; treating model as unavailable")
        return False


def analyze_snapshot_ml(
    req: DetectionRequest,
    image: np.ndarray,
    source_width: int,
    source_height: int,
    started: float,
    warning_codes: List[str],
    warnings: List[str],
) -> DetectionResponse:
    from ml.inference import RoofSegmenter

    segmenter = RoofSegmenter.shared()
    gray = _prepare_grayscale(image)
    image_quality = _image_quality_score(gray)

    instances = segmenter.predict(
        image,
        conf=max(0.10, min(req.roof_confidence_threshold, req.obstacle_confidence_threshold, 0.18)),
        imgsz=_infer_imgsz(source_width, source_height),
    )

    ctx = PixelToGeoContext(
        width=source_width,
        height=source_height,
        west=req.bounds.west,
        south=req.bounds.south,
        east=req.bounds.east,
        north=req.bounds.north,
        projection=req.projection,
    )

    faces = [
        (item.mask, item.confidence)
        for item in instances
        if item.category == "roof" and item.confidence >= req.roof_confidence_threshold
        and cv2.countNonZero(item.mask) >= req.min_roof_area_px
    ]
    roof_candidate_count = sum(item.category == "roof" for item in instances)
    obstacle_candidate_count = sum(item.category == "obstacle" for item in instances)
    footprint_candidates = combine_footprints(image, faces, min(6, req.max_roof_planes))
    roof_planes: list[RoofPlane] = []
    obstacle_roofs = np.zeros((source_height, source_width), np.uint8)
    raw_gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    for i, candidate in enumerate(footprint_candidates):
        contour = exterior(candidate.mask)
        ring = pixel_ring(candidate.mask, snap=True)
        if contour is None or ring is None:
            continue
        # Details use the same vectorized footprint that the browser applies.
        vector_mask = cv2.fillPoly(np.zeros_like(candidate.mask), [np.rint(ring).astype(np.int32)], 255)
        roof_id = f"roof_{i}"
        pitch, aspect = _estimate_slope(gray, contour)
        roof_planes.append(RoofPlane(
            id=roof_id, confidence=round(candidate.confidence, 3),
            estimated_pitch_degrees=pitch, aspect_degrees=aspect,
            area_sq_m=round(_area_px_to_sq_m(cv2.countNonZero(vector_mask), req, source_width, source_height), 2),
            geometry=geo_polygon(ring, ctx),
            roof_lines=roof_lines(raw_gray, vector_mask, candidate.faces, ctx, roof_id),
        ))
        obstacle_roofs |= vector_mask
    obstacles: list[Obstacle] = []
    occupied = np.zeros_like(obstacle_roofs)
    lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
    for item in sorted(instances, key=lambda item: item.confidence, reverse=True):
        if item.category != "obstacle" or item.confidence < max(0.18, req.obstacle_confidence_threshold - 0.3):
            continue
        clipped = item.mask & obstacle_roofs
        area = cv2.countNonZero(clipped)
        if area < req.min_obstacle_area_px or area < 0.45 * cv2.countNonZero(item.mask):
            continue
        if cv2.countNonZero(clipped & occupied) > 0.45 * area:
            continue
        confidence = item.confidence
        if confidence < req.obstacle_confidence_threshold:
            radius = max(3, min(15, round(area ** 0.5 * 0.27)))
            margin = (cv2.dilate(clipped, ellipse(radius)) > 0) & (clipped == 0) & (obstacle_roofs > 0)
            if np.count_nonzero(margin) < 12:
                continue
            difference = np.median(lab[clipped > 0], axis=0) - np.median(lab[margin], axis=0)
            # A weak model response needs independent colour/brightness support.
            contrast = float(np.linalg.norm(difference))
            contour = exterior(clipped)
            (_, _), (w, h), _ = cv2.minAreaRect(contour)
            rectangular = area / max(1, w * h)
            broad_rectangle = (area >= cv2.countNonZero(obstacle_roofs) * 0.025
                               and rectangular >= 0.78 and contrast >= 15
                               and min(w, h) > 10 and max(w, h) / min(w, h) < 4)
            confidence = min(0.78, confidence + max(0, contrast - 5) / 105 + (0.13 if broad_rectangle else 0))
            if confidence < req.obstacle_confidence_threshold:
                continue
        entry = make_obstacle(clipped, confidence, "model", item.label, req, ctx, f"ml_obstacle_{len(obstacles)}")
        if entry:
            obstacles.append(entry)
            occupied |= clipped
        if len(obstacles) >= req.max_obstacles:
            break
    if len(obstacles) < req.max_obstacles and roof_planes:
        # Contrast proposals are secondary. The primary footprint supplies the
        # search area, so trees and vehicles outside the target are ignored.
        more = contrast_obstacles(raw_gray, footprint_candidates[0].mask, req, ctx, "visual", occupied)
        obstacles.extend(more[:req.max_obstacles - len(obstacles)])
        obstacle_candidate_count += len(more)

    _append_warnings(
        warning_codes,
        warnings,
        roof_candidate_count,
        obstacle_candidate_count,
        len(roof_planes),
        len(obstacles),
        req,
        image_quality,
    )

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    metadata = DetectionMetadata(
        processing_ms=elapsed_ms,
        roof_candidates=roof_candidate_count,
        obstacle_candidates=obstacle_candidate_count,
        filtered_roof_planes=len(roof_planes),
        filtered_obstacles=len(obstacles),
        model=_MODEL_NAME,
        image_quality=image_quality,
        input_width=source_width,
        input_height=source_height,
        warning_codes=warning_codes,
        warnings=warnings,
        estimated_metrics=["estimated_pitch_degrees", "aspect_degrees", "estimated_height_m"],
    )
    return DetectionResponse(roof_planes=roof_planes, obstacles=obstacles, metadata=metadata)


# Cache for the training-metadata imgsz: (meta file mtime, imgsz or None).
_meta_imgsz_cache: Tuple[float, Optional[int]] = (-1.0, None)


def _training_imgsz() -> Optional[int]:
    """imgsz the promoted checkpoint was trained at (from its metadata sidecar)."""

    global _meta_imgsz_cache
    try:
        mtime = ml_config.MODEL_META_PATH.stat().st_mtime
    except OSError:
        return None

    if _meta_imgsz_cache[0] == mtime:
        return _meta_imgsz_cache[1]

    imgsz: Optional[int] = None
    try:
        meta = json.loads(ml_config.MODEL_META_PATH.read_text())
        imgsz = int(meta["imgsz"])
    except Exception:
        logger.warning("Unreadable model metadata at %s; using imgsz heuristic", ml_config.MODEL_META_PATH)
    _meta_imgsz_cache = (mtime, imgsz)
    return imgsz


def _infer_imgsz(width: int, height: int) -> int:
    # Prefer the resolution the model was trained at — a train/serve imgsz
    # mismatch measurably hurts segmentation accuracy.
    trained = _training_imgsz()
    if trained:
        return int(((trained + 31) // 32) * 32)

    longest = max(width, height)
    # Round up to a multiple of 32 within the model's comfortable range.
    target = min(1280, max(640, ((longest + 31) // 32) * 32))
    return int(target)


def _append_warnings(
    warning_codes: List[str],
    warnings: List[str],
    roof_candidate_count: int,
    obstacle_candidate_count: int,
    kept_roofs: int,
    kept_obstacles: int,
    req: DetectionRequest,
    image_quality: float,
) -> None:
    if roof_candidate_count > req.max_roof_planes:
        warning_codes.append("TRUNCATED_ROOF_PLANES")
        warnings.append("Roof detections were truncated by max_roof_planes.")
    if obstacle_candidate_count > req.max_obstacles:
        warning_codes.append("TRUNCATED_OBSTACLES")
        warnings.append("Obstacle detections were truncated by max_obstacles.")
    if roof_candidate_count > 0 and kept_roofs == 0:
        warning_codes.append("FILTERED_ROOF_CANDIDATES")
        warnings.append("Roof candidates were detected but filtered by quality thresholds.")
    if obstacle_candidate_count > 0 and kept_obstacles == 0:
        warning_codes.append("FILTERED_OBSTACLE_CANDIDATES")
        warnings.append("Obstacle candidates were detected but filtered by quality thresholds.")
    if kept_roofs == 0:
        warning_codes.append("NO_ROOF_PLANES")
        warnings.append("No high-confidence roof planes found. Try a clearer satellite zoom level.")
    if image_quality < 0.2:
        warning_codes.append("LOW_IMAGE_QUALITY")
        warnings.append("Low image quality detected; roof edges may be incomplete.")
