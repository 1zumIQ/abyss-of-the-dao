"""What the ruin of the dragon has covered. It was painted over a land of lava and mist after the maps of that were
made, and where bone and dunes lie now, no lava runs and no mist hangs.

Two pictures of its piece of the map tell it, which the programs of the ruin make (`dragon/ruin`): how far the ruin
covers each spot, and where lava glows in the painting of the ruin itself, which runs on.
"""

from functools import cache

import cv2
import numpy as np

from ground import layer, window_grid
from kit.chart import SCROLL
from kit.pictures import blur, eased
from kit.piece import Piece

PIECE = Piece("dragon/ruin")
# The glow has a quarter of the pixels of the piece.
COARSER = 4


@cache
def cover() -> np.ndarray:
    return layer("ruin/cover")


def _in_window(picture: np.ndarray, soft: float, name: str, size: int) -> np.ndarray:
    """What a coarse picture of the ruin shows in a window."""
    east, north = window_grid(name, size)
    scale = PIECE.scale / COARSER
    x, y = (east - PIECE.west) * scale - 0.5, (PIECE.north - north) * scale - 0.5
    share = blur(picture.astype(np.float32) / 255, soft)
    return cv2.remap(share, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)


def _covered(name: str, size: int) -> np.ndarray:
    return _in_window(cover()[::COARSER, ::COARSER], 1.2, name, size)


def held_still(flow: np.ndarray, name: str) -> np.ndarray:
    """A flow in which nothing runs under the ruin."""
    still = (_covered(name, len(flow)) > 0.06) & (_in_window(layer("ruin/glow"), 1.0, name, len(flow)) < 0.35)
    return np.where(still[..., None], 128, flow).astype(np.uint8)


def cleared(mist: np.ndarray, name: str) -> np.ndarray:
    """Mist that keeps off the ruin."""
    return (mist * (1 - eased(_covered(name, len(mist)), 0.08, 0.38))).astype(np.uint8)


def on_scroll(scale: float, shape: tuple[int, int]) -> np.ndarray:
    """How much of each pixel the ruin covers on a small picture of the whole scroll."""
    finer = 4 * scale
    west, _, _, north = SCROLL["bounds"]
    height, width = (round(side / PIECE.scale * finer) for side in cover().shape)
    x, y = round((PIECE.west - west) * finer), round((north - PIECE.north) * finer)
    whole = np.zeros((4 * shape[0], 4 * shape[1]), np.float32)
    share = cover().astype(np.float32) / 255
    whole[y : y + height, x : x + width] = cv2.resize(share, (width, height), interpolation=cv2.INTER_AREA)
    return cv2.resize(whole, shape[::-1], interpolation=cv2.INTER_AREA)
