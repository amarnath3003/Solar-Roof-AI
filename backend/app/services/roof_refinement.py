"""Refine footprint masks and extract reviewable roof details in image space."""

from __future__ import annotations

import math
import time
from dataclasses import dataclass

import cv2
import numpy as np
from shapely.geometry import Polygon

from app.schemas.detection import (
    DetectionRequest, DetectionResponse, LineGeometry, Obstacle, PointGeometry,
    PolygonGeometry, RoofLine,
)
from app.services.image_processing import (
    PixelToGeoContext, _area_px_to_sq_m, _pixel_to_geo,
)
from ml.vectorize import regularize_polygon


@dataclass
class Footprint:
    mask: np.ndarray
    faces: list[np.ndarray]
    confidence: float
    score: float


def ellipse(radius: int) -> np.ndarray:
    size = 2 * radius + 1
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))


def exterior(mask: np.ndarray) -> np.ndarray | None:
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    return max(contours, key=cv2.contourArea, default=None)


def solid(mask: np.ndarray) -> np.ndarray:
    result = np.zeros_like(mask)
    contour = exterior(mask)
    if contour is not None:
        cv2.drawContours(result, [contour], -1, 255, cv2.FILLED)
    return result


def pixel_ring(mask: np.ndarray, *, snap: bool = False) -> np.ndarray | None:
    contour = exterior(mask)
    if contour is None or cv2.contourArea(contour) < 5:
        return None
    # Keep short wings and notches. The epsilon follows the perimeter but never
    # grows enough to erase a small extension on a long building.
    epsilon = max(0.9, min(3.4, cv2.arcLength(contour, True) * 0.0035))
    ring = cv2.approxPolyDP(contour, epsilon, True).reshape(-1, 2)
    if len(ring) < 3:
        return None
    if snap and len(ring) >= 4:
        candidate = regularize_polygon([tuple(map(float, xy)) for xy in ring], snap_tolerance_deg=12)
        if candidate:
            shape = Polygon(candidate)
            original = Polygon(ring)
            if (shape.is_valid and original.is_valid and shape.area > 0
                    and shape.intersection(original).area / shape.union(original).area >= 0.965):
                ring = np.array(candidate)
    return ring


def geo_polygon(ring: np.ndarray, ctx: PixelToGeoContext) -> PolygonGeometry:
    geo = [_pixel_to_geo((float(x), float(y)), ctx) for x, y in ring]
    return PolygonGeometry(coordinates=[geo + [geo[0]]])


def footprint_score(mask: np.ndarray, confidence: float) -> float:
    height, width = mask.shape
    contour = exterior(mask)
    if contour is None:
        return 0.0
    proximity = cv2.pointPolygonTest(contour, (width / 2, height / 2), True)
    central = math.exp(-2 * abs(min(0, proximity)) / max(1, min(width, height)) * 4)
    area = cv2.contourArea(contour) / mask.size
    x, y, w, h = cv2.boundingRect(contour)
    touches = x <= 2 or y <= 2 or x + w >= width - 2 or y + h >= height - 2
    return 0.38 * confidence + 0.43 * central + 0.50 * math.sqrt(area) - (0.11 if touches else 0)


def refine_edges(image: np.ndarray, mask: np.ndarray, gap: int) -> np.ndarray:
    """Adjust the boundary only within a band around the model-supported roof."""
    radius = max(4, gap + 2)
    core = cv2.erode(mask, ellipse(max(2, gap // 2)))
    outer = cv2.dilate(mask, ellipse(radius))
    if cv2.countNonZero(core) < 40 or cv2.countNonZero(outer) >= mask.size * 0.96:
        return mask
    x, y, w, h = cv2.boundingRect(outer)
    x0, y0 = max(0, x - 4), max(0, y - 4)
    x1, y1 = min(image.shape[1], x + w + 4), min(image.shape[0], y + h + 4)
    roi = np.s_[y0:y1, x0:x1]
    labels = np.full((y1 - y0, x1 - x0), cv2.GC_BGD, np.uint8)
    labels[outer[roi] > 0] = cv2.GC_PR_BGD
    labels[mask[roi] > 0] = cv2.GC_PR_FGD
    labels[core[roi] > 0] = cv2.GC_FGD
    if np.count_nonzero(labels == cv2.GC_BGD) < 40:
        return mask
    bg = np.zeros((1, 65), np.float64)
    fg = np.zeros((1, 65), np.float64)
    cv2.grabCut(np.ascontiguousarray(image[roi]), labels, None, bg, fg, 2, cv2.GC_INIT_WITH_MASK)
    rebuilt = np.zeros_like(mask)
    rebuilt[roi] = np.where((labels & 1) != 0, 255, 0).astype(np.uint8)
    rebuilt = solid(cv2.morphologyEx(rebuilt, cv2.MORPH_CLOSE, ellipse(2)))
    original = cv2.countNonZero(mask)
    intersection = cv2.countNonZero(cv2.bitwise_and(mask, rebuilt))
    if intersection < 0.88 * original or cv2.countNonZero(rebuilt) > 1.27 * original:
        return mask
    return rebuilt


def combine_footprints(image: np.ndarray, faces: list[tuple[np.ndarray, float]], limit: int) -> list[Footprint]:
    """Join adjoining face masks with broad shared edges, leaving detached roofs separate."""
    if not faces:
        return []
    gap = max(3, min(14, round(min(image.shape[:2]) * 0.027)))
    join_kernel = ellipse(gap)
    ranked = sorted(faces, key=lambda item: footprint_score(*item), reverse=True)[:24]
    prepared = [(solid(mask), confidence) for mask, confidence in ranked]
    lab = cv2.cvtColor(cv2.GaussianBlur(image, (5, 5), 0), cv2.COLOR_BGR2LAB)
    stats = [(cv2.countNonZero(mask), np.median(lab[mask > 0], axis=0)) for mask, _ in prepared]
    boxes = [cv2.boundingRect(mask) for mask, _ in prepared]
    height, width = image.shape[:2]
    def clipped(index: int) -> bool:
        x, y, w, h = boxes[index]
        return x <= 2 or y <= 2 or x + w >= width - 2 or y + h >= height - 2

    output: list[Footprint] = []
    for i, (anchor, confidence) in enumerate(prepared[:6]):
        union = anchor.copy()
        used = [i]
        for _ in range(2):
            margin = cv2.dilate(union, join_kernel)
            for j, (other, _) in enumerate(prepared):
                if j in used:
                    continue
                if clipped(j) and not clipped(i):
                    continue
                area, shade = stats[j]
                if area < max(36, stats[i][0] * 0.055):
                    continue
                anchor_shade = stats[i][1]
                # Chroma is more stable than brightness across roof faces.
                if np.linalg.norm(shade[1:] - anchor_shade[1:]) > 21 or abs(shade[0] - anchor_shade[0]) > 76:
                    continue
                overlap = cv2.countNonZero(cv2.bitwise_and(other, union))
                if overlap > area * 0.64:
                    continue
                contact = cv2.countNonZero(cv2.bitwise_and(other, margin)) - overlap
                required = 1.35 if area >= stats[i][0] * 0.20 else 0.48
                if len(used) > 1 and not clipped(j) and np.linalg.norm(shade[1:] - anchor_shade[1:]) <= 13:
                    required = min(required, 0.98)
                if contact < max(20, math.sqrt(area) * gap * required):
                    continue
                joined = cv2.bitwise_or(union, other)
                if cv2.countNonZero(joined) > stats[i][0] * (2.85 if len(used) > 1 else 2.45):
                    continue
                closed = cv2.morphologyEx(joined, cv2.MORPH_CLOSE, join_kernel)
                main = solid(closed)
                if cv2.countNonZero(cv2.bitwise_and(main, other)) < area * 0.72:
                    continue
                if cv2.countNonZero(main) > cv2.countNonZero(joined) * 1.18:
                    continue
                union = main
                used.append(j)
        for candidate, indices in [(union, used), (anchor, [i])]:
            area = cv2.countNonZero(candidate)
            if any(cv2.countNonZero(cv2.bitwise_and(candidate, kept.mask)) /
                   max(1, area + cv2.countNonZero(kept.mask) -
                       cv2.countNonZero(cv2.bitwise_and(candidate, kept.mask))) > 0.84 for kept in output):
                continue
            conf = float(np.average([prepared[k][1] for k in indices], weights=[stats[k][0] for k in indices]))
            score = footprint_score(candidate, conf)
            if len(indices) > 1:
                score += 0.062
            output.append(Footprint(candidate, [prepared[k][0] for k in indices], conf, score))
    output.sort(key=lambda item: item.score, reverse=True)
    selected = output[:limit]
    # Graph-cut is useful at the boundary of the strongest proposals. Alternate
    # masks remain available as a recovery path when the image has deep shadow.
    for item in selected[:3]:
        item.mask = refine_edges(image, item.mask, gap)
    return selected


def _samples(start: np.ndarray, end: np.ndarray, count: int = 30) -> np.ndarray:
    return np.linspace(start, end, count)


def _inside(mask: np.ndarray, points: np.ndarray) -> np.ndarray:
    xy = np.rint(points).astype(int)
    x = np.clip(xy[:, 0], 0, mask.shape[1] - 1)
    y = np.clip(xy[:, 1], 0, mask.shape[0] - 1)
    return mask[y, x]


def roof_lines(gray: np.ndarray, mask: np.ndarray, faces: list[np.ndarray], ctx: PixelToGeoContext, prefix: str) -> list[RoofLine]:
    contour = exterior(mask)
    if contour is None:
        return []
    _, _, width, height = cv2.boundingRect(contour)
    minimum = max(20, min(width, height) * 0.26, math.sqrt(cv2.countNonZero(mask)) * 0.24)
    interior = cv2.erode(mask, ellipse(max(3, round(min(width, height) * 0.025))))
    vicinity = cv2.dilate(mask, ellipse(3))
    candidates: list[tuple[np.ndarray, np.ndarray, str]] = []
    seam_kernel = ellipse(max(3, min(10, round(min(width, height) * 0.052))))
    for i, one in enumerate(faces):
        for two in faces[i + 1:]:
            if cv2.countNonZero(cv2.bitwise_and(one, two)) > min(cv2.countNonZero(one), cv2.countNonZero(two)) * 0.35:
                continue
            seam = cv2.dilate(one, seam_kernel) & cv2.dilate(two, seam_kernel) & vicinity
            ys, xs = np.where(seam)
            if len(xs) < 20:
                continue
            samples = np.column_stack((xs, ys)).astype(np.float32)
            direction = cv2.fitLine(samples, cv2.DIST_L2, 0, 0.01, 0.01).ravel()[:2]
            center = samples.mean(axis=0)
            projected = (samples - center) @ direction
            lo, hi = np.percentile(projected, [2, 98])
            spread = np.std((samples - center) @ np.array([-direction[1], direction[0]]))
            if hi - lo >= minimum and spread / (hi - lo) < 0.092:
                candidates.append((center + lo * direction, center + hi * direction, "face-seam"))

    filtered = cv2.GaussianBlur(gray, (5, 5), 1.35)
    detected, *_ = cv2.createLineSegmentDetector().detect(filtered)
    if detected is not None:
        long_lines = sorted(detected[:, 0, :], key=lambda v: np.linalg.norm(v[2:] - v[:2]), reverse=True)[:100]
        for x1, y1, x2, y2 in long_lines:
            start, end = np.array([x1, y1]), np.array([x2, y2])
            length = float(np.linalg.norm(end - start))
            if length < minimum:
                break
            pts = _samples(start, end)
            if np.mean(_inside(interior, pts) > 0) < 0.93:
                continue
            offset = np.array([-(y2 - y1), x2 - x1]) * (max(3, min(width, height) * 0.023) / length)
            first, second = _inside(filtered, pts + offset).astype(float), _inside(filtered, pts - offset).astype(float)
            sides = first - second
            if abs(np.median(sides)) >= 7 and np.mean(np.sign(sides) == np.sign(np.median(sides))) >= 0.75:
                candidates.append((start, end, "image-edge"))

    unique: list[tuple[np.ndarray, np.ndarray, str]] = []
    for start, end, source in candidates:
        d = end - start
        length = np.linalg.norm(d)
        if length < minimum or np.mean(_inside(vicinity, _samples(start, end)) > 0) < 0.95:
            continue
        unit = d / length
        normal = np.array([-unit[1], unit[0]])
        duplicate = False
        for a, b, _ in unique:
            v = b - a
            if abs(unit @ (v / np.linalg.norm(v))) < 0.966:
                continue
            projections = sorted(((a - start) @ unit, (b - start) @ unit))
            shared = max(0.0, min(length, projections[1]) - max(0.0, projections[0]))
            if shared >= 0.38 * min(length, np.linalg.norm(v)) and abs(((a + b) / 2 - start) @ normal) <= max(4, min(width, height) * 0.055):
                duplicate = True
                break
        if not duplicate:
            unique.append((start, end, source))
        if len(unique) >= 8:
            break
    return [
        RoofLine(id=f"{prefix}_line_{i}", source=source, geometry=LineGeometry(
            coordinates=[_pixel_to_geo(tuple(start), ctx), _pixel_to_geo(tuple(end), ctx)]))
        for i, (start, end, source) in enumerate(unique)
    ]


def make_obstacle(mask: np.ndarray, confidence: float, source: str, label: str, req: DetectionRequest,
                  ctx: PixelToGeoContext, identifier: str) -> Obstacle | None:
    ring = pixel_ring(mask)
    contour = exterior(mask)
    if ring is None or contour is None:
        return None
    moments = cv2.moments(contour)
    if moments["m00"] <= 0:
        return None
    x, y = moments["m10"] / moments["m00"], moments["m01"] / moments["m00"]
    area_m2 = _area_px_to_sq_m(moments["m00"], req, ctx.width, ctx.height)
    return Obstacle(id=identifier, confidence=round(confidence, 3), obstacle_type=label,
                    estimated_height_m=round(max(0.25, min(2.5, math.sqrt(area_m2) * 0.65)), 2),
                    geometry=PointGeometry(coordinates=_pixel_to_geo((x, y), ctx)),
                    footprint=geo_polygon(ring, ctx), source=source)


def contrast_obstacles(gray: np.ndarray, roof: np.ndarray, req: DetectionRequest, ctx: PixelToGeoContext,
                       prefix: str, blocked: np.ndarray | None = None) -> list[Obstacle]:
    roof_area = cv2.countNonZero(roof)
    if roof_area < 300:
        return []
    size = math.sqrt(roof_area)
    smoothed = cv2.GaussianBlur(gray, (3, 3), 0.65)
    inside = cv2.erode(roof, ellipse(max(3, round(size * 0.035))))
    if blocked is not None:
        inside[cv2.dilate(blocked, ellipse(3)) > 0] = 0
    bright = np.zeros_like(roof)
    dark = np.zeros_like(roof)
    for radius in {max(4, round(size * 0.027)), max(6, round(size * 0.052)), max(8, round(size * 0.075))}:
        kernel = ellipse(min(32, radius))
        bright = cv2.max(bright, cv2.morphologyEx(smoothed, cv2.MORPH_TOPHAT, kernel))
        dark = cv2.max(dark, cv2.morphologyEx(smoothed, cv2.MORPH_BLACKHAT, kernel))
    contours = []
    for response in (bright, dark):
        mask = cv2.morphologyEx(cv2.inRange(response, 15, 255) & inside, cv2.MORPH_CLOSE, ellipse(1))
        components, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        contours.extend(components)
    accepted = np.zeros_like(roof)
    obstacles: list[Obstacle] = []
    min_area = max(7, min(req.min_obstacle_area_px, roof_area * 0.002), roof_area * 0.00024)
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:50]:
        area = cv2.contourArea(contour)
        if not min_area <= area <= roof_area * 0.036:
            continue
        (_, _), (w, h), _ = cv2.minAreaRect(contour)
        if min(w, h) < 3 or max(w, h) / min(w, h) > 3.4 or area / max(1, w * h) < 0.60:
            continue
        blob = cv2.drawContours(np.zeros_like(roof), [contour], -1, 255, cv2.FILLED)
        if cv2.countNonZero(blob & accepted) > area * 0.32:
            continue
        halo = (cv2.dilate(blob, ellipse(max(3, round(min(w, h) * 0.45)))) > 0) & (blob == 0) & (inside > 0)
        if np.count_nonzero(halo) < area * 0.45:
            continue
        delta = abs(float(np.median(smoothed[blob > 0])) - float(np.median(smoothed[halo])))
        if delta < max(16, np.std(smoothed[halo]) * 1.7):
            continue
        score = min(0.79, 0.46 + delta / 280)
        if score < req.obstacle_confidence_threshold:
            continue
        candidate = make_obstacle(blob, score, "image-contrast", "Possible rooftop obstacle",
                                  req, ctx, f"{prefix}_obstacle_{len(obstacles)}")
        if candidate:
            obstacles.append(candidate)
            accepted |= blob
        if len(obstacles) >= min(12, req.max_obstacles):
            break
    return obstacles


def detail_fallback(result: DetectionResponse, req: DetectionRequest, image: np.ndarray, started: float) -> DetectionResponse:
    if not result.roof_planes:
        return result
    height, width = image.shape[:2]
    ctx = PixelToGeoContext(width, height, req.bounds.west, req.bounds.south, req.bounds.east, req.bounds.north, req.projection)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    north = math.asinh(math.tan(math.radians(ctx.north)))
    south = math.asinh(math.tan(math.radians(ctx.south)))
    union = np.zeros((height, width), np.uint8)
    for plane in result.roof_planes[:4]:
        pixels = []
        for lng, lat in plane.geometry.coordinates[0]:
            fx = (lng - ctx.west) / (ctx.east - ctx.west)
            fy = ((north - math.asinh(math.tan(math.radians(lat)))) / (north - south)
                  if ctx.projection == "web-mercator" else (ctx.north - lat) / (ctx.north - ctx.south))
            pixels.append((round(fx * width), round(fy * height)))
        mask = cv2.fillPoly(np.zeros_like(union), [np.array(pixels, np.int32)], 255)
        plane.roof_lines = roof_lines(gray, mask, [], ctx, plane.id)
        union |= mask
    # Use full obstacle outlines when the compact contrast detector has supporting evidence.
    detailed = contrast_obstacles(gray, union, req, ctx, "cv")
    if detailed:
        result.obstacles = detailed
    result.metadata.filtered_obstacles = len(result.obstacles)
    result.metadata.obstacle_candidates = max(result.metadata.obstacle_candidates, len(result.obstacles))
    result.metadata.processing_ms = int((time.perf_counter() - started) * 1000)
    return result
