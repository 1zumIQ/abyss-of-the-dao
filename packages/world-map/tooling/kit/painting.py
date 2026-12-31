"""The painting itself, before it is cut into tiles: any piece of it at any size, and the way back into its sheets.

    uv run kit/painting.py WEST SOUTH EAST NORTH SCALE OUT.webp

shows such a piece in the light of the map. The borders are in map units, and SCALE says how many pixels make one.

The painting has the levels 3 to 7 of the map. Level 3 is whole, and all coarser ones are made of it. A finer one has
paint only where something was painted as closely as that, and lies over those before it. **Every tile of these levels
has a sheet of its own name**: `originals/map/painting/7-57-56.webp` is the square of `tiles/7-57-56.avif`, without its
rim and without the light of the map. Where a sheet is transparent its level has no paint. Pixels of a level are counted
eastwards from WEST and southwards from NORTH, so the immortal realm has rows below 0.
"""

import math
import sys
from collections.abc import Callable, Iterator
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

from kit.chart import COARSEST, NORTH, PIXELS, SCROLL, WEST
from kit.paths import ORIGINALS, original
from kit.pictures import bytes_of, eased, grey, keep, read

PAINTING = ORIGINALS / "map/painting"
WHOLE, FINEST = SCROLL["whole"], SCROLL["finest"]
# So many of its pixels from where the paint of a level ends it shows in full, or one would see a line there.
FADES = {4: 120, 5: 190, 6: 60, 7: 120}
# The open sea is one for all coasts and lies on level 3. These levels are painted up to it and leave it as it is.
COASTS = (4, 5)
SEA_SCALE = COARSEST


def scale_of(level: int) -> float:
    """Pixels in a map unit."""
    return COARSEST * 2**level


def on_scroll(level: int, x0: int, y0: int, x1: int, y1: int) -> tuple[int, int, int, int]:
    """What of a piece lies on the scroll."""
    west, south, east, north = SCROLL["bounds"]
    own = scale_of(level)
    x0, y0 = max(x0, round((west - WEST) * own)), max(y0, round((NORTH - north) * own))
    return x0, y0, min(x1, round((east - WEST) * own)), min(y1, round((NORTH - south) * own))


@lru_cache(64)
def sheet(level: int, column: int, row: int) -> np.ndarray | None:
    """Blue, green, red and 255 where there is paint, as bytes."""
    path = PAINTING / f"{level}-{column}-{row}.webp"
    if not path.exists():
        return None
    picture = read(original(str(path.relative_to(ORIGINALS))))
    return picture if picture.shape[2] == 4 else cv2.cvtColor(picture, cv2.COLOR_BGR2BGRA)


def squares(x0: int, y0: int, x1: int, y1: int) -> Iterator[tuple[int, int, tuple[slice, slice], tuple[slice, slice]]]:
    """The squares of a level that a piece of it touches: column, row, and where they meet on the piece and on the
    square."""
    for column in range(x0 // PIXELS, (x1 - 1) // PIXELS + 1):
        for row in range(y0 // PIXELS, (y1 - 1) // PIXELS + 1):
            left, top = column * PIXELS, row * PIXELS
            west, east, north, south = max(left, x0), min(left + PIXELS, x1), max(top, y0), min(top + PIXELS, y1)
            here = np.s_[north - y0 : south - y0, west - x0 : east - x0]
            yield column, row, here, np.s_[north - top : south - top, west - left : east - left]


def piece(level: int, x0: int, y0: int, x1: int, y1: int) -> np.ndarray:
    """The paint of one level between these of its pixels: blue, green, red and 255 where there is any, as bytes."""
    out = np.zeros((y1 - y0, x1 - x0, 4), np.uint8)
    for column, row, here, there in squares(x0, y0, x1, y1):
        found = sheet(level, column, row)
        if found is not None:
            out[here] = found[there]
    return out


# What gives the paint of one level between some of its pixels.
Paint = Callable[[int, int, int, int, int], np.ndarray]


def put(level: int, x: int, y: int, colours: np.ndarray, where: np.ndarray) -> list[str]:
    """Paints colours from 0 to 1 into a level, only where it is said, and tells the sheets that it has written."""
    paint = np.dstack([bytes_of(colours), np.full(where.shape, 255, np.uint8)])
    written = []
    for column, row, here, there in squares(x, y, x + where.shape[1], y + where.shape[0]):
        if where[here].any():
            found = sheet(level, column, row)
            new = np.zeros((PIXELS, PIXELS, 4), np.uint8) if found is None else found.copy()
            new[there][where[here]] = paint[here][where[here]]
            keep(new, PAINTING / f"{level}-{column}-{row}.webp")
            written.append(f"{level}-{column}-{row}")
    sheet.cache_clear()
    return written


def shows(level: int, painted: np.ndarray) -> np.ndarray:
    """How much of a level shows, from 0 where its paint ends to 1. No paint is seen beyond the rims of the piece."""
    far = cv2.distanceTransform(np.pad(np.uint8(painted), 1), cv2.DIST_L2, 5)[1:-1, 1:-1]
    return eased(far, 0, FADES[level])


@lru_cache(1)
def open_sea() -> np.ndarray:
    """How much each spot of the mortal world is open sea and no coast, with SEA_SCALE pixels in a map unit."""
    return np.load(original("map/open-sea.npz"))["sea"]


class View:
    """A piece of the map with so many pixels in a map unit, onto which the levels are laid. `paint` gives the paint of
    a level as `piece` does."""

    def __init__(
        self, west: float, south: float, east: float, north: float, scale: float, paint: Paint = piece
    ) -> None:
        self.left, self.top, self.right, self.bottom = west - WEST, NORTH - north, east - WEST, NORTH - south
        self.size = round((east - west) * scale), round((north - south) * scale)
        self.scale, self.paint = scale, paint
        # There is no sea in the immortal realm.
        self.has_sea = north + south < 2 * NORTH

    def around(self, level: int, pixels: int) -> tuple[int, int, int, int]:
        """What it shows of a level, on the pixels of that and with so many of them around it."""
        own = scale_of(level)
        x0, y0 = math.floor(self.left * own) - pixels, math.floor(self.top * own) - pixels
        return x0, y0, math.ceil(self.right * own) + pixels, math.ceil(self.bottom * own) + pixels

    def drawn(self, picture: np.ndarray, own: float, x0: int, y0: int, border: int, how: int) -> np.ndarray:
        """What it shows of a picture that has its own pixels in a map unit and begins at x0, y0."""
        # Where it shrinks each pixel is the average of several.
        fine = max(1, math.ceil(own / self.scale - 1e-6))
        step = own / self.scale / fine
        x, y = self.left * own - x0, self.top * own - y0
        place = np.float32([[step, 0, x + step / 2 - 0.5], [0, step, y + step / 2 - 0.5]])
        size = self.size[0] * fine, self.size[1] * fine
        drawn = cv2.warpAffine(picture, place, size, flags=how | cv2.WARP_INVERSE_MAP, borderMode=border)
        return cv2.resize(drawn, self.size, interpolation=cv2.INTER_AREA) if fine > 1 else drawn

    def whole(self) -> np.ndarray:
        """Level 3, which goes on beyond the ends of the scroll as it ends there."""
        place = on_scroll(WHOLE, *self.around(WHOLE, 8))
        colours = self.paint(WHOLE, *place)[..., :3].astype(np.float32) / 255
        return self.drawn(colours, scale_of(WHOLE), *place[:2], cv2.BORDER_REPLICATE, cv2.INTER_CUBIC)

    def layer(self, level: int) -> np.ndarray | None:
        """A finer level: its colours times how much of them shows, and that."""
        place = self.around(level, FADES[level] + 30)
        paint = self.paint(level, *place)
        if not paint[..., 3].any():
            return None
        share = shows(level, paint[..., 3])[..., None]
        layer = np.dstack([paint[..., :3].astype(np.float32) / 255 * share, share])
        layer = self.drawn(layer, scale_of(level), *place[:2], cv2.BORDER_CONSTANT, cv2.INTER_CUBIC)
        layer = np.clip(layer, 0, 1)
        if level in COASTS and self.has_sea:
            wet = self.drawn(open_sea(), SEA_SCALE, 0, 0, cv2.BORDER_CONSTANT, cv2.INTER_LINEAR)
            layer = layer * (1 - np.clip(wet, 0, 1))[..., None]
        return layer


def painting(
    west: float, south: float, east: float, north: float, scale: float, finest: int = FINEST, paint: Paint = piece
) -> np.ndarray:
    """The painting between these borders up to a level, with so many pixels in a map unit: blue, green and red from 0
    to 1."""
    view = View(west, south, east, north, scale, paint)
    out = view.whole()
    for level in range(WHOLE + 1, finest + 1):
        # The coarser levels hold the same picture, so one that is fine enough will do.
        if scale_of(level - 1) >= scale:
            break
        layer = view.layer(level)
        if layer is not None:
            out = out * (1 - layer[..., 3:]) + layer[..., :3]
    return np.clip(out, 0, 1)


def graded(picture: np.ndarray, much: float = 1.0) -> np.ndarray:
    """The one light in which the map shows the painting: deeper shadows, brighter mist and a little more colour."""
    c = np.clip(picture, 0, 1)
    c = c * (1 - 0.34 * much) + c * c * (3 - 2 * c) * 0.34 * much
    light = grey(c)[..., None]
    return np.clip(light + (c - light) * (1 + 0.14 * much), 0, 1)


def ungraded(picture: np.ndarray) -> np.ndarray:
    """The painting as it was before it got that light."""
    light = grey(picture)[..., None]
    c = np.clip(light + (picture - light) / 1.14, 0, 1)
    x = np.linspace(0, 1, 4097)
    return np.interp(c, x * (1 - 0.34) + x * x * (3 - 2 * x) * 0.34, x).astype(np.float32)


if __name__ == "__main__":
    *place, out = sys.argv[1:]
    shown = bytes_of(graded(painting(*map(float, place))))
    keep(shown, Path(out))
    print(f"{out}: {shown.shape[1]} x {shown.shape[0]}")
