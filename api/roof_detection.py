"""Expose the FastAPI detection service alongside the Vite build."""

import os
import sys
from pathlib import Path

os.environ.setdefault("OPENCV_IO_MAX_IMAGE_PIXELS", str(4096 * 4096))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.main import app
