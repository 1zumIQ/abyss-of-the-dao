"""The paintings from which all of this is made. None of them can be painted again as they are."""

import cv2
import numpy as np

from kit.chart import chart
from kit.paths import original
from space import ABOVE, CANVAS_WIDTH, NORTH, SHEET_SCALE, SHEET_WIDTH, UNIT, WEST


def painting(name: str) -> np.ndarray:
    """Its colours from 0 to 1."""
    return cv2.imread(str(original(f"deer/{name}.webp"))).astype(np.float32) / 255


def above() -> np.ndarray:
    """What the map shows north of the canvas."""
    east, north = WEST + CANVAS_WIDTH * UNIT, NORTH + ABOVE * UNIT
    strip = (chart(WEST, NORTH, east, north, SHEET_SCALE) / 255).astype(np.float32)
    return cv2.resize(strip, (SHEET_WIDTH, 2 * ABOVE))


def untouched_sheet() -> np.ndarray:
    """The land before the deer ever rose."""
    return np.vstack([above(), painting("untouched")])
