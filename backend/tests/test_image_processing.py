import base64
from pathlib import Path

import cv2
import numpy as np
import pytest
from shapely.geometry import shape

from app.schemas.detection import DetectionRequest
from app.services import ml_detector
from app.services.image_processing import analyze_snapshot


def _encode_png(image: np.ndarray) -> str:
    success, encoded = cv2.imencode(".png", image)
    assert success
    return base64.b64encode(encoded.tobytes()).decode("ascii")


def _request_payload(snapshot_base64: str, width: int, height: int) -> dict:
    return {
        "center": {"lat": 12.34, "lng": 77.59},
        "bounds": {
            "west": 77.58,
            "south": 12.33,
            "east": 77.60,
            "north": 12.35,
        },
        "snapshot_base64": snapshot_base64,
        "width": width,
        "height": height,
        "min_roof_area_px": 80,
        "min_obstacle_area_px": 5,
        "roof_confidence_threshold": 0.0,
        "obstacle_confidence_threshold": 0.0,
        "min_roof_solidity": 0.1,
        "min_roof_rectangularity": 0.05,
    }


def test_analyze_snapshot_returns_consistent_metadata(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ml_detector, "model_available", lambda: False)
    image = np.zeros((256, 256, 3), dtype=np.uint8)
    cv2.rectangle(image, (50, 60), (210, 200), (200, 200, 200), thickness=-1)
    cv2.rectangle(image, (100, 110), (130, 135), (60, 60, 60), thickness=-1)
    snapshot = _encode_png(image)

    request = DetectionRequest(**_request_payload(snapshot, 256, 256))
    response = analyze_snapshot(request)

    assert response.metadata.input_width == 256
    assert response.metadata.input_height == 256
    assert response.metadata.processing_ms >= 0
    assert response.metadata.filtered_roof_planes == len(response.roof_planes)
    assert response.metadata.filtered_obstacles == len(response.obstacles)
    assert response.metadata.model.startswith("opencv-edge-segmentation")

    for roof in response.roof_planes:
        ring = roof.geometry.coordinates[0]
        assert len(ring) >= 4
        assert ring[0] == ring[-1]
        assert roof.area_sq_m >= 0.0


def test_analyze_snapshot_rejects_invalid_snapshot_payload() -> None:
    request = DetectionRequest(**_request_payload("@@@this-is-not-valid-base64@@@", 64, 64))

    with pytest.raises(ValueError):
        analyze_snapshot(request)


@pytest.mark.parametrize("left,top,right,bottom", [(118, 204, 682, 570), (94, 161, 707, 558)])
def test_opencv_recovers_the_sample_roof_from_textured_surroundings(
    monkeypatch: pytest.MonkeyPatch, left: int, top: int, right: int, bottom: int,
) -> None:
    monkeypatch.setattr(ml_detector, "model_available", lambda: False)
    path = Path(__file__).resolve().parents[2] / "frontend" / "public" / "sample.webp"
    image = cv2.imread(str(path))
    assert image is not None
    image = cv2.resize(image, (800, 800), interpolation=cv2.INTER_AREA)[top:bottom, left:right]
    height, width = image.shape[:2]
    payload = _request_payload(_encode_png(image), width, height)
    payload.update(
        roof_confidence_threshold=0.4,
        min_roof_solidity=0.72,
        min_roof_rectangularity=0.25,
    )
    request = DetectionRequest(**payload)
    result = analyze_snapshot(request)

    assert result.roof_planes
    roof = result.roof_planes[0]
    assert shape(roof.geometry.model_dump()).is_valid
    ring = np.array([
        (
            round(width * (lng - request.bounds.west) / (request.bounds.east - request.bounds.west)),
            round(height * (request.bounds.north - lat) / (request.bounds.north - request.bounds.south)),
        )
        for lng, lat in roof.geometry.coordinates[0]
    ], np.int32)
    expected_ring = np.array([[167, 306], [600, 246], [635, 461], [510, 479], [504, 437], [191, 479]])
    expected_ring -= (left, top)
    detected = cv2.fillPoly(np.zeros((height, width), np.uint8), [ring], 255)
    expected = cv2.fillPoly(np.zeros_like(detected), [expected_ring], 255)
    assert cv2.countNonZero(detected & expected) / cv2.countNonZero(detected | expected) >= 0.85
    assert roof.roof_lines
    assert all(obstacle.footprint is not None for obstacle in result.obstacles)


def test_analyze_snapshot_prioritizes_center_house_region(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ml_detector, "model_available", lambda: False)
    image = np.zeros((256, 256, 3), dtype=np.uint8)

    # Main house roof near center.
    cv2.rectangle(image, (92, 88), (176, 172), (195, 195, 195), thickness=-1)
    cv2.rectangle(image, (118, 116), (136, 132), (30, 30, 30), thickness=-1)

    # Neighboring roof and dark objects away from center should be deprioritized.
    cv2.rectangle(image, (12, 12), (72, 72), (190, 190, 190), thickness=-1)
    cv2.rectangle(image, (24, 24), (34, 34), (20, 20, 20), thickness=-1)

    snapshot = _encode_png(image)
    request = DetectionRequest(**_request_payload(snapshot, 256, 256))
    response = analyze_snapshot(request)

    assert response.roof_planes
    assert response.metadata.model.startswith("opencv-edge-segmentation-v3")

    for roof in response.roof_planes:
        ring = roof.geometry.coordinates[0][:-1]
        centroid_lng = sum(point[0] for point in ring) / len(ring)
        centroid_lat = sum(point[1] for point in ring) / len(ring)

        # All roof planes should remain near the selected center house.
        assert abs(centroid_lng - request.center.lng) < 0.006
        assert abs(centroid_lat - request.center.lat) < 0.006

    for obstacle in response.obstacles:
        lng, lat = obstacle.geometry.coordinates
        assert abs(lng - request.center.lng) < 0.0055
        assert abs(lat - request.center.lat) < 0.0055


def _stub_ml_response(model: str = "roof-seg-yolo11-local"):
    from app.schemas.detection import DetectionMetadata, DetectionResponse

    def _run(req, image, source_width, source_height, started, warning_codes, warnings):
        return DetectionResponse(
            roof_planes=[],
            obstacles=[],
            metadata=DetectionMetadata(
                processing_ms=1,
                roof_candidates=0,
                obstacle_candidates=0,
                filtered_roof_planes=0,
                filtered_obstacles=0,
                model=model,
                image_quality=0.5,
                input_width=source_width,
                input_height=source_height,
                warning_codes=warning_codes,
                warnings=warnings,
            ),
        )

    return _run


def test_analyze_snapshot_uses_local_model_when_available(monkeypatch: pytest.MonkeyPatch) -> None:
    image = np.zeros((256, 256, 3), dtype=np.uint8)
    cv2.rectangle(image, (70, 72), (188, 190), (205, 205, 205), thickness=-1)
    request = DetectionRequest(**_request_payload(_encode_png(image), 256, 256))

    monkeypatch.setattr(ml_detector, "model_available", lambda: True)
    monkeypatch.setattr(ml_detector, "analyze_snapshot_ml", _stub_ml_response())

    response = analyze_snapshot(request)

    assert response.metadata.model == "roof-seg-yolo11-local"
    assert "ML_FALLBACK" not in response.metadata.warning_codes


def test_analyze_snapshot_falls_back_to_opencv_when_model_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    image = np.zeros((256, 256, 3), dtype=np.uint8)
    cv2.rectangle(image, (70, 72), (188, 190), (205, 205, 205), thickness=-1)
    request = DetectionRequest(**_request_payload(_encode_png(image), 256, 256))

    def _boom(*args, **kwargs):
        raise RuntimeError("model exploded")

    monkeypatch.setattr(ml_detector, "model_available", lambda: True)
    monkeypatch.setattr(ml_detector, "analyze_snapshot_ml", _boom)

    response = analyze_snapshot(request)

    assert response.metadata.model.startswith("opencv-edge-segmentation")
    assert "ML_FALLBACK" in response.metadata.warning_codes
