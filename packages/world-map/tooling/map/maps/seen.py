"""The painting as a reader sees it, for what is cut out of it.

It is put together from the published tiles in the way of `render/shaders`: neighbours hand over to each other across
what both show, and where a level ends, the coarser one under it comes through softly. The tiles are a little softer
than the painting from which they were made. So whatever is laid over them has to take its colours from here, or it
stands out.
"""

import cv2
import numpy as np

from ground import CLOSEST
from kit.chart import NORTH, PIXELS, RIM, SCROLL, SIDE, WEST, tile
from kit.pictures import eased

# What a tile shows beyond its square, and how far before its end the paint of a level begins to fade, as shares of a
# square.
OVER, FADES = RIM / PIXELS, SCROLL["fades"]


def seen(west: float, north: float, width: int, height: int, scale: float = CLOSEST) -> np.ndarray:
    """So many pixels of the map from this corner on: blue, green and red up to 1."""
    out = np.zeros((height, width, 3), np.float32)
    east, up = west + (np.arange(width) + 0.5) / scale, north - (np.arange(height) + 0.5) / scale
    for level in range(SCROLL["whole"], SCROLL["finest"] + 1):
        side = SIDE / 2**level
        columns, rows = (east - WEST) / side, (NORTH - up) / side
        colour, share = np.zeros_like(out), np.zeros((height, width), np.float32)
        for column in range(int(np.floor(columns[0] - OVER)), int(np.floor(columns[-1] + OVER)) + 1):
            for row in range(int(np.floor(rows[0] - OVER)), int(np.floor(rows[-1] + OVER)) + 1):
                picture = tile(level, column, row)
                if picture is None:
                    continue
                x, y = (columns - column)[None], (rows - row)[:, None]
                own = _hands_over(x) * _hands_over(y)
                if own.max() <= 0:
                    continue
                own = (own * eased(_from_bare(level, column, row, x, y), 0, FADES)).astype(np.float32)
                along = [np.broadcast_to(_on_tile(v, len(picture)), (height, width)) for v in (x, y)]
                # It is sampled once more on the screen, and two soft samplings would show.
                sharp = cv2.remap(picture / 255, *along, cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)
                colour += sharp * own[..., None]
                share += own
        out = out * (1 - share[..., None]) + colour
    return np.clip(out, 0, 1)


def _hands_over(at: np.ndarray) -> np.ndarray:
    """How much a tile counts at a share of its square, along one side."""
    inside = np.abs(at - 0.5) <= 0.5 + OVER
    return np.where(inside, eased(at, -OVER, OVER) - eased(at, 1 - OVER, 1 + OVER), 0)


def _on_tile(at: np.ndarray, size: int) -> np.ndarray:
    return ((at + OVER) / (1 + 2 * OVER) * size - 0.5).astype(np.float32)


def _from_bare(level: int, column: int, row: int, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """How far it is, in squares, to the next square around a tile that this level does not paint."""
    side = 2**level
    gap = np.ones(np.broadcast_shapes(x.shape, y.shape))
    for down in (-1, 0, 1):
        for right in (-1, 0, 1):
            on_scroll = 0 <= column + right < side and -side / 2 <= row + down < side
            if on_scroll and tile(level, column + right, row + down) is None:
                beside = np.maximum(np.maximum(right - x, x - right - 1), 0)
                above = np.maximum(np.maximum(down - y, y - down - 1), 0)
                gap = np.minimum(gap, np.hypot(beside, above))
    return gap
