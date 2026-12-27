"""The paintings from which all of this is made. They lie outside of Git and cannot be painted again as they are."""

import cv2
import numpy as np
from space import ABOVE, NORTH, PAINTINGS, SHEET_SCALE, SHEET_WIDTH, UNIT, WEST
from tiles import published


def painting(name: str) -> np.ndarray:
    """Its colours from 0 to 1."""
    path = PAINTINGS / f"{name}.png"
    if not path.exists():
        raise SystemExit(f"{path} is not there: see README.md for where the paintings are kept")
    return cv2.imread(str(path)).astype(np.float32) / 255


def above() -> np.ndarray:
    """What the map shows north of the canvas."""
    east, north = WEST + 2048 * UNIT, NORTH + ABOVE * UNIT
    strip = (published(WEST, NORTH, east, north, SHEET_SCALE) / 255).astype(np.float32)
    return cv2.resize(strip, (SHEET_WIDTH, 2 * ABOVE))


def untouched_sheet() -> np.ndarray:
    """The land before the deer ever rose."""
    return np.vstack([above(), painting("untouched")])
