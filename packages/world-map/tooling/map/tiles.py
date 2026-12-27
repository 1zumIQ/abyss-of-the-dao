"""Cuts the painting into the tiles that the map shows.

    uv run map/tiles.py [FOLDER] [--levels LEVEL ...] [--over WEST SOUTH EAST NORTH]

Without more it cuts all of them. After a repair those are enough that show anything of the repaired ground, whose
borders are in map units. Writes `tiles/<level>-<column>-<row>.avif` into the package's own art, or into another folder
to look at them first.

A tile is made of the painting itself and never of another tile. It is there where its level has paint of its own, and
shows a rim of RIM pixels beyond its square, in which the map hands over from one to the next. The levels 0 to 2 are
level 3 made smaller, and up to level 3 the painting is drawn softer than it is, as one sees things from afar.
"""

import argparse
import math
import multiprocessing
import os
from collections.abc import Iterator
from functools import lru_cache, partial
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from dragon import skeleton
from kit.chart import NORTH, PIXELS, RIM, SCROLL, SIDE, WEST
from kit.facts import facts
from kit.painting import FADES, PAINTING, WHOLE, graded, on_scroll, painting, piece, scale_of, shows
from kit.paths import ART, original
from kit.pictures import blur, bytes_of, grey

# How well each level is kept.
QUALITY = {0: 58, 1: 56, 2: 50, 3: 44, 4: 38, 5: 37, 6: 36, 7: 36}
# There is no tile where a level shows no more than this of its own.
LEAST = 0.02

# How the painting is drawn from afar: how much of its small contrasts goes, how wide the brush is, and how much lighter
# it becomes. The brush sees so many pixels around a tile.
FAR = {0: (0.80, 0.9, 0.86), 1: (0.58, 1.0, 0.88), 2: (0.36, 1.5, 0.93), 3: (0.16, 2.0, 0.97)}
AROUND = 320
# What keeps its contrast there, so that a reader finds it: the places, by their middle and how far they reach, and the
# bones of the dragon. Of a place that is larger than all others no more is kept than so many map units.
PLACES, LARGEST = facts()["places"], 230

Place = tuple[int, int, int]


# ---- From close by


def has_paint(place: Place) -> bool:
    level, column, row = place
    around = FADES[level] + 8
    left, top = column * PIXELS - around, row * PIXELS - around
    wide = PIXELS + 2 * around
    share = shows(level, piece(level, left, top, left + wide, top + wide)[..., 3])
    return share[around:-around, around:-around].max() > LEAST


def close_tile(place: Place) -> np.ndarray:
    level, column, row = place
    side = SIDE / 2**level
    rim = side * RIM / PIXELS
    west, north = WEST + column * side, NORTH - row * side
    return graded(painting(west - rim, north - side - rim, west + side + rim, north + rim, scale_of(level), level))


# ---- From afar


@lru_cache(1)
def bones(level: int) -> np.ndarray:
    smaller = scale_of(level) / skeleton.PIXELS
    drawn = np.clip(np.load(original("map/bones.npz"))["bones"] * 1.2, 0, 1)
    return cv2.resize(drawn, None, fx=smaller, fy=smaller, interpolation=cv2.INTER_AREA)


def kept(level: int, x0: int, y0: int, x1: int, y1: int) -> np.ndarray:
    """How much each spot of a piece keeps of its contrast and its colour."""
    scale, end = scale_of(level), SCROLL["bounds"][3]
    y, x = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    # Counted from the end of the scroll, the rows are rounded as they were when the tiles were first cut.
    y += (end - NORTH) * scale
    keep = np.zeros(x.shape, np.float32)
    for east, north, reach in PLACES.values():
        far = np.hypot(x - (east - WEST) * scale, y - (end - north) * scale) / (min(reach, LARGEST) * scale * 1.05)
        keep = np.maximum(keep, np.exp(-(far**4)))
    left, top = round((skeleton.WEST - WEST) * scale) - x0, round((NORTH - skeleton.NORTH) * scale) - y0
    laid = cv2.warpAffine(
        bones(level), np.float32([[1, 0, left], [0, 1, top]]), keep.shape[::-1], flags=cv2.INTER_NEAREST
    )
    return np.maximum(keep, laid * 0.9)


def from_afar(picture: np.ndarray, level: int, keep: np.ndarray) -> np.ndarray:
    """A painting loses its small contrasts there, keeps its great forms and gains air. What is kept reads a little
    stronger than it is painted."""
    much, wide, lift = FAR[level]
    calm = picture
    for reach, edges in ((10, 0.42), (5, 0.30)):
        calm = (np.clip(calm, 0, 1) * 255).astype(np.uint8)
        calm = cv2.edgePreservingFilter(calm, flags=cv2.RECURS_FILTER, sigma_s=reach * wide, sigma_r=edges)
        calm = calm.astype(np.float32) / 255
    light, light_calm = grey(picture), grey(calm)
    small = (light - light_calm) * (1 - 0.86 * much)
    forms = (blur(light_calm, 3.2 * wide) - blur(light_calm, 26 * wide)) * 0.55 * much
    soft = calm + small[..., None] * (picture / np.maximum(light, 0.04)[..., None]) * 0.9
    soft = soft + forms[..., None] * (calm / np.maximum(light_calm, 0.06)[..., None])
    share = (much * (1 - keep))[..., None]
    soft = np.clip(picture * (1 - share) + soft * share, 0, 1)

    strong = np.clip(picture + (picture - blur(picture, 1.1 * wide)) * 0.7, 0, 1)
    light = grey(strong)[..., None]
    strong = np.clip((light + (strong - light) * 1.28) * 1.10, 0, 1)
    return (soft * (1 - keep[..., None] * 0.8) + strong * keep[..., None] * 0.8) ** lift


def seen_from_afar(picture: np.ndarray, level: int, keep: np.ndarray) -> np.ndarray:
    """A piece of the painting as the map shows it there, in a little less than its full light."""
    return graded(from_afar(picture, level, keep), 0.8)


def far_tile(place: Place) -> np.ndarray:
    level, column, row = place
    left, top = column * PIXELS, row * PIXELS
    x0, y0, x1, y1 = on_scroll(level, left - AROUND, top - AROUND, left + PIXELS + AROUND, top + PIXELS + AROUND)
    finer = 2 ** (WHOLE - level)
    land = piece(WHOLE, x0 * finer, y0 * finer, x1 * finer, y1 * finer)[..., :3].astype(np.float32) / 255
    if finer > 1:
        land = cv2.resize(land, (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA)
    seen = seen_from_afar(land, level, kept(level, x0, y0, x1, y1))
    # The rim of a tile at the end of the scroll goes on as that ends.
    rows, columns = (np.arange(-RIM, PIXELS + RIM) + first for first in (top, left))
    tile = seen[np.clip(rows, y0, y1 - 1) - y0][:, np.clip(columns, x0, x1 - 1) - x0]
    if level == 0:
        # The scroll is a square and a half high, and north of it lies nothing but the colour of its corner.
        tile[rows < y0] = seen[0, 0]
    return tile


# ---- All of them


def places(levels: list[int], over: list[float]) -> Iterator[Place]:
    """The tiles that there can be and that are worked out from anything of this ground."""
    west, south, east, north = over
    _, first, _, last = SCROLL["bounds"]
    for level in levels:
        side, scale = SIDE / 2**level, scale_of(level)
        fade = max(pixels / scale_of(of) for of, pixels in FADES.items())
        around = AROUND / scale if level <= WHOLE else RIM / scale + fade
        for column in range(2**level):
            for row in range(math.floor((NORTH - last) / side), math.ceil((NORTH - first) / side)):
                left, top = WEST + column * side, NORTH - row * side
                near = left - around < east and left + side + around > west
                near = near and top - side - around < north and top + around > south
                if near and (level <= WHOLE or (PAINTING / f"{level}-{column}-{row}.webp").exists()):
                    yield level, column, row


def cut(folder: Path, place: Place) -> tuple[int, int] | None:
    """Writes a tile, if there is one, and says of which level it is and how large."""
    cv2.setNumThreads(1)
    level, column, row = place
    path = folder / f"{level}-{column}-{row}.avif"
    if level > WHOLE and not has_paint(place):
        path.unlink(missing_ok=True)
        return None
    tile = far_tile(place) if level <= WHOLE else close_tile(place)
    Image.fromarray(bytes_of(tile)[..., ::-1]).save(path, quality=QUALITY[level], speed=3, subsampling="4:2:0")
    return level, path.stat().st_size


if __name__ == "__main__":
    told = argparse.ArgumentParser()
    told.add_argument("folder", nargs="?", type=Path, default=ART)
    told.add_argument("--levels", nargs="+", type=int, default=list(QUALITY))
    told.add_argument("--over", nargs=4, type=float, default=SCROLL["bounds"])
    told = told.parse_args()
    folder = told.folder / "tiles"
    folder.mkdir(parents=True, exist_ok=True)
    # A process of the pool could not say that the originals have not been fetched.
    original("map/bones.npz")
    with multiprocessing.get_context("spawn").Pool(max(2, os.cpu_count() // 3)) as pool:
        done = pool.map(partial(cut, folder), places(told.levels, told.over), chunksize=4)
    for level in told.levels:
        sizes = [tile[1] for tile in done if tile and tile[0] == level]
        print(f"level {level}: {len(sizes)} tiles, {sum(sizes) // 1024} KB")
