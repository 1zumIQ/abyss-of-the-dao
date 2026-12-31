"""Cuts the land that a wonder has changed into tiles, on every level of the map and only where something is new.

    uv run map/changed.py WONDER [FOLDER]

WONDER is `deer`, `army` or `explosion`. Its `land.py` has written the land (`Changed`). A tile is the published one
with what is new laid over it. From afar the map is painted softer than close up, and so is what is new there. Writes
`art/changed/<wonder>/tiles/<level>-<column>-<row>.avif` into the package, or the same into another folder. After it
`together.py` has to see to the tiles that another wonder has changed as well.
"""

import json
import math
import multiprocessing
import os
import sys
from dataclasses import asdict, dataclass
from functools import cached_property, partial
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from kit.chart import COARSEST, NORTH, PIXELS, RIM, SIDE, WEST, chart, tile
from kit.painting import ungraded
from kit.paths import MADE, art_folder, made
from kit.pictures import blur
from map import tiles

# How well each level is kept: up close a little better than the map's own tiles, for their paint is packed once more.
QUALITY = tiles.QUALITY | {4: 40, 5: 40, 6: 38, 7: 38}
# A tile of one of the closer levels is left out if no more than this share of it is new.
LEAST = {4: 0.0, 5: 0.0, 6: 0.004, 7: 0.004}
WHOLE = PIXELS + 2 * RIM


@dataclass(frozen=True)
class Changed:
    """What a wonder has made of its land: the piece of the map that this is, in map units, and how many pixels one of
    them has. `changed.npy` holds its colours in the light of the map, `changed-mask.npy` how much of each pixel is new,
    and `changed-kept.npy`, if there is one, how much of its contrast and its colour it keeps from afar, so that a
    reader finds it. All of them are bytes."""

    wonder: str
    west: float
    south: float
    east: float
    north: float
    scale: float

    @staticmethod
    def of(wonder: str) -> "Changed":
        return Changed(wonder, **json.loads(made(MADE / wonder / "changed.json", f"{wonder}/make.sh").read_text()))

    def keep(self, colours: np.ndarray, mask: np.ndarray, kept: np.ndarray | None = None) -> None:
        """Writes it down."""
        for name, picture in (("changed", colours), ("changed-mask", mask), ("changed-kept", kept)):
            if picture is not None:
                np.save(MADE / self.wonder / f"{name}.npy", picture)
        place = {name: value for name, value in asdict(self).items() if name != "wonder"}
        (MADE / self.wonder / "changed.json").write_text(json.dumps(place))

    @property
    def width(self) -> int:
        return round((self.east - self.west) * self.scale)

    @property
    def height(self) -> int:
        return round((self.north - self.south) * self.scale)

    @property
    def closest(self) -> int:
        """The level that is as fine as it is painted."""
        return round(math.log2(self.scale / COARSEST))

    @cached_property
    def pictures(self) -> dict[str, np.ndarray]:
        files = (MADE / self.wonder / f"{name}.npy" for name in ("changed", "changed-mask", "changed-kept"))
        return {path.stem: np.load(path, mmap_mode="r") for path in files if path.exists()}

    def squares(self, level: int, least: float) -> list[tuple[int, int, int]]:
        """The tiles of a level in which something is new, with what they show beyond their edges."""
        side, step = SIDE / 2**level, 16
        rim, wide = side * RIM / PIXELS, step / self.scale
        new = (np.asarray(self.pictures["changed-mask"][::4, ::4]) > 1).astype(np.float32)
        new = cv2.resize(new, (self.width // step, self.height // step), interpolation=cv2.INTER_AREA)
        shares = {}
        for y, x in zip(*np.nonzero(new > 0), strict=True):
            west, north = self.west + x * wide, self.north - y * wide
            columns = range(int((west - rim - WEST) // side), int((west + wide + rim - WEST) // side) + 1)
            rows = range(int((NORTH - north - rim) // side), int((NORTH - north + wide + rim) // side) + 1)
            for column in columns:
                for row in rows:
                    shares[column, row] = shares.get((column, row), 0) + new[y, x] * wide**2 / side**2
        return [(level, *place) for place in sorted(shares) if shares[place] > least]

    def piece(self, west: float, north: float, side: int, scale: float, name: str) -> np.ndarray:
        """A square of the new land, or of where it is new, at any size."""
        k, of = self.scale / scale, self.pictures[name]
        left, top = (west - self.west) * self.scale, (self.north - north) * self.scale
        y0, y1 = int(max(0, top - 8 * k)), int(min(self.height, top + side * k + 8 * k))
        x0, x1 = int(max(0, left - 8 * k)), int(min(self.width, left + side * k + 8 * k))
        if y1 <= y0 or x1 <= x0:
            return np.zeros((side, side, *of.shape[2:]), np.float32)
        part = np.asarray(of[y0:y1, x0:x1]).astype(np.float32)
        part = blur(part, k * 0.42) if k > 1.01 else part
        place = np.float32([[k, 0, left - x0 + k / 2 - 0.5], [0, k, top - y0 + k / 2 - 0.5]])
        how = cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
        return cv2.warpAffine(part, place, (side, side), flags=how, borderMode=cv2.BORDER_CONSTANT)

    def over(self, land: np.ndarray, west: float, north: float, side: int, scale: float) -> np.ndarray:
        """A square of the map with what is new laid over it, and how much of each of its pixels that is."""
        new = np.clip(self.piece(west, north, side, scale, "changed-mask") / 255, 0, 1)[..., None]
        return land * (1 - new) + self.piece(west, north, side, scale, "changed") * new, new


def save(folder: Path, level: int, column: int, row: int, picture: np.ndarray) -> tuple[int, int]:
    path = folder / f"{level}-{column}-{row}.avif"
    picture = np.uint8(np.clip(picture, 0, 255) + 0.5)[..., ::-1]
    Image.fromarray(picture).save(path, quality=QUALITY[level], speed=4, subsampling="4:2:0")
    return level, path.stat().st_size


def close_tile(land: Changed, folder: Path, place: tuple[int, int, int]) -> tuple[int, int]:
    cv2.setNumThreads(2)
    level, column, row = place
    side = SIDE / 2**level
    scale = PIXELS / side
    west, north = WEST + column * side - RIM / scale, NORTH - row * side + RIM / scale
    before = tile(*place)
    if before is None:
        before = chart(west, north - WHOLE / scale, west + WHOLE / scale, north, scale)[:WHOLE, :WHOLE]
    return save(folder, *place, land.over(before, west, north, WHOLE, scale)[0])


# ---- From afar


def far_tiles(land: Changed, folder: Path, level: int) -> list[tuple[int, int]]:
    """What is new changes a tile by as much as it changes the painting seen from there."""
    side, beyond = SIDE / 2**level, 200
    scale, whole = PIXELS / side, WHOLE + 2 * beyond

    def seen(picture: np.ndarray, kept: np.ndarray) -> np.ndarray:
        return tiles.seen_from_afar(ungraded(picture / 255), level, kept) * 255

    done = []
    for place in land.squares(level, 0.0):
        _, column, row = place
        west, north = WEST + column * side - (RIM + beyond) / scale, NORTH - row * side + (RIM + beyond) / scale
        # The painting itself, and not what it is from afar.
        fine = 0.64 if level < 3 else scale
        before = chart(west, north - whole / scale, west + whole / scale, north, fine)
        before = before if level == 3 else cv2.resize(before, (whole, whole), interpolation=cv2.INTER_AREA)
        after, new = land.over(before, west, north, whole, scale)
        # No place lies here that would have to keep its contrast.
        nothing = np.zeros((whole, whole), np.float32)
        kept = (
            land.piece(west, north, whole, scale, "changed-kept") / 255 if "changed-kept" in land.pictures else nothing
        )
        near = np.clip(cv2.dilate(blur(new[..., 0], 1.2), np.ones((9, 9))) * 1.5, 0, 1)
        inner = np.s_[beyond : beyond + WHOLE, beyond : beyond + WHOLE]
        changes = ((seen(after, kept) - seen(before, nothing)) * blur(near, 2)[..., None])[inner]
        done.append(save(folder, *place, tile(*place) + changes))
    return done


if __name__ == "__main__":
    land = Changed.of(sys.argv[1])
    folder = art_folder(f"changed/{land.wonder}/tiles", 2)
    close = [place for level, least in LEAST.items() if level <= land.closest for place in land.squares(level, least)]
    # Only now is it certain that there will be new ones.
    for old in folder.glob("*.avif"):
        old.unlink()
    with multiprocessing.get_context("spawn").Pool(max(2, os.cpu_count() // 2)) as pool:
        far = pool.map_async(partial(far_tiles, land, folder), sorted(tiles.FAR, reverse=True), chunksize=1)
        sizes = pool.map(partial(close_tile, land, folder), close, chunksize=1)
        sizes += [size for level in far.get() for size in level]
    for level in (*tiles.FAR, *LEAST):
        some = [size for one, size in sizes if one == level]
        print(f"level {level}: {len(some)} tiles, {sum(some) // 1024} KB")
