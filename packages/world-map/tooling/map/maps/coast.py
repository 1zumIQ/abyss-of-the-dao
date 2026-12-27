"""The coast of the mortal world, put together from the squares in which it was read from the painting and looked at.

    uv run map/maps/coast.py

The squares in `originals/map/maps/coast` are the only place where the coast is told. `sea.py` makes `sea.webp` of it,
and `motion.py` the shore in the maps of the windows. A square is named after the west and the north of its corner,
covers 800 map units and has 2.56 pixels in one: white is the open sea, grey a lake and black land. Where nobody read
the coast, `rest.webp` says how far it is, with .16 pixels in a map unit: .12 at the coast itself, more on water and
less on land.

Writes coast.npy to .daoyuan/world-map/map/maps: 1 for the sea, 2 for a lake and 0 for land, with 1.28 pixels in a map
unit over the whole mortal world.
"""

from functools import cache

import cv2
import numpy as np

from ground import MADE, layer, parts
from kit.chart import MIDDLE, NORTH, SIDE, WEST
from kit.paths import ORIGINALS, made
from kit.pictures import blur, grown

LAND, SEA, LAKE = 0, 1, 2
WHOLE, SCALE = MADE / "coast.npy", 1.28
# The squares, and what their greys mean.
SQUARE, FINE = 800, 2.56
WHITE, GREY = 255, 128
# What `rest.webp` says at the coast itself. An original keeps its code, whatever `sea.webp` may have one day.
REST_AT_COAST = 0.12
# So far from the middle of the mortal world the sea ends in the void beyond the wall of heaven.
VOID = 5850
# A spot of the ocean. Water that does not join it is a lake.
OCEAN = 4000, -4000


@cache
def squares() -> dict[tuple[int, int], np.ndarray]:
    """What was read in each square, by its west and its north."""
    names = sorted(path.stem for path in (ORIGINALS / "map/maps/coast").glob("*_*.webp"))
    return {tuple(map(int, name.split("_"))): layer(f"coast/{name}") for name in names}


def from_middle(east: np.ndarray, north: np.ndarray) -> np.ndarray:
    return np.hypot(east - MIDDLE[0], north - MIDDLE[1])


def put_together() -> np.ndarray:
    size, side = round(SIDE * SCALE), round(SQUARE * SCALE)
    coded = layer("coast/rest").astype(np.float32) / 255
    whole = (cv2.resize(coded, (size, size), interpolation=cv2.INTER_LINEAR) > REST_AT_COAST).astype(np.uint8)
    for (west, north), square in squares().items():
        x, y = round((west - WEST) * SCALE), round((NORTH - north) * SCALE)
        sea, lake = (
            cv2.resize((square == told).astype(np.float32), (side, side), interpolation=cv2.INTER_AREA) >= 0.5
            for told in (WHITE, GREY)
        )
        whole[y : y + side, x : x + side] = np.where(sea, SEA, np.where(lake, LAKE, LAND))
    along = (np.arange(size) + 0.5) / SCALE
    whole[from_middle(WEST + along, NORTH - along[:, None]) >= VOID] = LAND

    small = cv2.resize(whole, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_NEAREST)
    waters, _ = parts(small == SEA)
    ocean = waters == waters[int((NORTH - OCEAN[1]) * SCALE / 2), int((OCEAN[0] - WEST) * SCALE / 2)]
    ocean = cv2.resize(ocean.astype(np.uint8), (size, size), interpolation=cv2.INTER_NEAREST)
    whole[(whole == SEA) & ~grown(ocean, np.ones((5, 5), np.uint8))] = LAKE
    return whole


@cache
def whole_coast() -> np.ndarray:
    """All of it, as this program leaves it for the others."""
    return np.load(made(WHOLE, "uv run map/maps/coast.py"), mmap_mode="r")


def open_sea(west: float, north: float, side: float, scale: float) -> np.ndarray:
    """Where the open sea is in a square of the ground, as finely as it was read. A square of the coast ends at its
    border and is not mixed with what lies beyond, for that drew a line of land through the sea."""
    size, whole = round(side * scale), whole_coast()
    x0, x1 = (round((value - WEST) * SCALE) for value in (west, west + side))
    y0, y1 = (round((NORTH - value) * SCALE) for value in (north, north - side))
    here = np.zeros((y1 - y0, x1 - x0), np.float32)
    left, right, top, bottom = max(0, x0), min(whole.shape[1], x1), max(0, y0), min(whole.shape[0], y1)
    here[top - y0 : bottom - y0, left - x0 : right - x0] = whole[top:bottom, left:right] == SEA
    sea = cv2.resize(here, (size, size), interpolation=cv2.INTER_LINEAR)
    finer, along = scale / FINE, (np.arange(size) + 0.5) / scale
    for (corner_west, corner_north), square in squares().items():
        if not (west - SQUARE <= corner_west <= west + side and north - side <= corner_north <= north + SQUARE):
            continue
        shift = (finer - 1) / 2
        place = np.float32(
            [[finer, 0, (corner_west - west) * scale + shift], [0, finer, (north - corner_north) * scale + shift]]
        )
        read = blur((square == WHITE).astype(np.float32), max(0.7, 0.5 / finer))
        read = cv2.warpAffine(read, place, (size, size), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        x, y = along + west - corner_west, along + corner_north - north
        inside = np.outer((y >= 0) & (y <= SQUARE), (x >= 0) & (x <= SQUARE))
        sea = np.where(inside, read, sea)
    return sea > 0.5


if __name__ == "__main__":
    whole = put_together()
    np.save(WHOLE, whole)
    print(f"{len(squares())} squares, {(whole == SEA).mean():.1%} sea and {(whole == LAKE).mean():.2%} lakes")
