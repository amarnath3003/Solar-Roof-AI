import cv2
import numpy as np
import pytest

from app.schemas.detection import DetectionRequest
from app.services.image_processing import PixelToGeoContext, _pixel_to_geo
from app.services.roof_refinement import combine_footprints, contrast_obstacles, roof_lines


def test_joins_two_roof_faces_preserving_notch_and_leaving_neighbor_separate():
    shape = (260, 360)
    upper, lower, neighbor = (np.zeros(shape, np.uint8) for _ in range(3))
    cv2.rectangle(upper, (65, 55), (300, 119), 255, -1)
    cv2.fillPoly(lower, [np.array([[65, 122], [300, 122], [300, 181], [235, 181],
                                 [235, 208], [65, 208]], np.int32)], 255)
    cv2.rectangle(neighbor, (0, 40), (47, 207), 255, -1)
    image = np.full((*shape, 3), (55, 75, 53), np.uint8)
    image[upper > 0] = (135, 140, 142)
    image[lower > 0] = (111, 116, 118)
    image[neighbor > 0] = (135, 140, 142)

    first = combine_footprints(image, [(upper, .76), (lower, .74), (neighbor, .95)], 4)[0]
    expected = upper | lower
    assert np.count_nonzero(first.mask & expected) / np.count_nonzero(expected) > .95
    assert cv2.countNonZero(first.mask & neighbor) == 0
    assert first.mask[196, 275] == 0
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    ctx = PixelToGeoContext(360, 260, -120.0002, 37.2, -120.0, 37.2002)
    lines = roof_lines(gray, first.mask, first.faces, ctx, "test")
    seams = [line for line in lines if line.source == "face-seam"]
    assert len(seams) == 1
    assert all(abs(vertex[1] - _pixel_to_geo((0, 120),ctx)[1]) < .000012
               for vertex in seams[0].geometry.coordinates)


def test_contrast_obstacle_has_a_footprint_and_ignores_off_roof_blobs():
    image = np.full((260, 360), 120, np.uint8)
    mask = np.zeros_like(image)
    cv2.rectangle(mask, (55, 35), (310, 224), 255, -1)
    cv2.rectangle(image, (156, 133), (170, 148), 41, -1)
    cv2.rectangle(image, (15, 139), (27, 156), 220, -1)
    cv2.line(image, (57, 100), (309, 100), 192, 3)
    ctx = PixelToGeoContext(360, 260, -120.0002, 37.2, -120.0, 37.2002)
    req = DetectionRequest(center={"lat": 37.2001, "lng": -120.0001},
                           bounds={"west": ctx.west, "east": ctx.east, "south": ctx.south, "north": ctx.north},
                           width=360, height=260, snapshot_base64="a" * 30)
    candidates = contrast_obstacles(image, mask, req, ctx, "test")
    assert len(candidates) == 1
    assert candidates[0].footprint is not None
    assert candidates[0].source == "image-contrast"
    assert candidates[0].geometry.coordinates == pytest.approx(_pixel_to_geo((163,140.5), ctx), abs=0.000002)


def test_web_mercator_pixel_projection_interpolates_projected_latitude():
    ctx = PixelToGeoContext(100, 100, 0, 40, 20, 65, "web-mercator")
    assert _pixel_to_geo((50, 50), ctx) == pytest.approx([10, 54.352273], abs=.00001)
    assert _pixel_to_geo((0, 0), ctx) == pytest.approx([0, 65])
    assert _pixel_to_geo((100, 100), ctx) == pytest.approx([20, 40])
