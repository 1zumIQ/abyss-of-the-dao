"""Where the ruin lies: on the stage (`dragon/skeleton.py`), in whose pixels everything was placed by hand, and on the
piece of the map that it changes."""

import cv2
import numpy as np

from dragon.skeleton import HEIGHT, NORTH, PIXELS, WEST, WIDTH
from kit.piece import Piece, Spot

RUIN = Piece("dragon/ruin")
PLACED = RUIN.placed
WINDOWS = PLACED["windows"]
# Pixels of the piece in one of the stage.
FINER = RUIN.scale / PIXELS


def on_piece(x: float, y: float) -> tuple[float, float]:
    """A place of the stage, in pixels of the piece."""
    return (WEST + x / PIXELS - RUIN.west) * RUIN.scale, (RUIN.north - NORTH + y / PIXELS) * RUIN.scale


def spot_of(window: list[float]) -> Spot:
    """The pixels of the piece that a window of the stage shows."""
    x0, y0, x1, y1 = window
    (left, top), (right, bottom) = on_piece(x0, y0), on_piece(x1, y1)
    return np.s_[round(top) : round(bottom), round(left) : round(right)]


def from_stage(picture: np.ndarray) -> np.ndarray:
    """What a picture of the stage shows of the piece, on the pixels of that."""
    left, top = (RUIN.west - WEST) * PIXELS, (NORTH - RUIN.north) * PIXELS
    place = np.float32([[1 / FINER, 0, left + 0.5 / FINER - 0.5], [0, 1 / FINER, top + 0.5 / FINER - 0.5]])
    how = cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
    return cv2.warpAffine(picture.astype(np.float32), place, (RUIN.width, RUIN.height), flags=how)


def on_stage(picture: np.ndarray) -> np.ndarray:
    """A picture of all of the stage, on its pixels."""
    return cv2.resize(picture, (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)


def depth(outline: np.ndarray, shape: tuple[int, int]) -> np.ndarray:
    """How many pixels it is from each spot of a picture to an outline, and below 0 outside of that."""
    inside = np.zeros(shape, np.uint8)
    cv2.fillPoly(inside, [np.int32(outline)], 1)
    return cv2.distanceTransform(inside, cv2.DIST_L2, 5) - cv2.distanceTransform(1 - inside, cv2.DIST_L2, 5)
