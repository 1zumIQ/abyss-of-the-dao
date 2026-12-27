"""Cuts the changed land into tiles, on every level of the map and only where something is new. After `land.py`.

    uv run deer/changed.py [FOLDER]

A tile is the published one with what is new laid over it. From afar the map is painted softer than close up, and so is
what is new there. Writes `art/changed/<level>-<column>-<row>.avif` into the package, or the same into another folder.
"""

import multiprocessing
import os
import sys
from functools import partial
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from kit.chart import NORTH, PIXELS, RIM, SIDE, WEST, chart, tile
from kit.paths import ART
from kit.pictures import blur
from land import FINEST, HEIGHT, SCALE, WIDTH
from space import MADE

# How well each level is kept.
QUALITY = {0: 58, 1: 56, 2: 50, 3: 44, 4: 40, 5: 40, 6: 38}
# A tile of these levels is left out if no more than this share of it is new.
CLOSE = {4: 0.0, 5: 0.0, 6: 0.004}
# How the map is painted from afar: how much of its small contrasts goes, how wide the brush is, and how much lighter it
# becomes.
FAR = {0: (0.80, 0.9, 0.86), 1: (0.58, 1.0, 0.88), 2: (0.36, 1.5, 0.93), 3: (0.16, 2.0, 0.97)}
WHOLE = PIXELS + 2 * RIM


def kept(name: str) -> np.ndarray:
    return np.load(MADE / f"{name}.npy", mmap_mode="r")


def squares(level: int, least: float) -> list[tuple[int, int, int]]:
    """The tiles of a level in which something is new, with what they show beyond their edges."""
    side, step = SIDE / 2**level, 16
    rim, wide = side * RIM / PIXELS, step / SCALE
    new = (np.asarray(kept("changed-mask")[::4, ::4]) > 1).astype(np.float32)
    new = cv2.resize(new, (WIDTH // step, HEIGHT // step), interpolation=cv2.INTER_AREA)
    shares = {}
    for y, x in zip(*np.nonzero(new > 0), strict=True):
        west, north = FINEST["west"] + x * wide, FINEST["north"] - y * wide
        columns = range(int((west - rim - WEST) // side), int((west + wide + rim - WEST) // side) + 1)
        rows = range(int((NORTH - north - rim) // side), int((NORTH - north + wide + rim) // side) + 1)
        for column in columns:
            for row in rows:
                shares[column, row] = shares.get((column, row), 0) + new[y, x] * wide**2 / side**2
    return [(level, *place) for place in sorted(shares) if shares[place] > least]


def piece(west: float, north: float, side: int, scale: float, name: str) -> np.ndarray:
    """A square of the new land, or of where it is new, at any size."""
    k, of = SCALE / scale, kept(name)
    left, top = (west - FINEST["west"]) * SCALE, (FINEST["north"] - north) * SCALE
    y0, y1 = int(max(0, top - 8 * k)), int(min(HEIGHT, top + side * k + 8 * k))
    x0, x1 = int(max(0, left - 8 * k)), int(min(WIDTH, left + side * k + 8 * k))
    if y1 <= y0 or x1 <= x0:
        return np.zeros((side, side, *of.shape[2:]), np.float32)
    part = np.asarray(of[y0:y1, x0:x1]).astype(np.float32)
    part = blur(part, k * 0.42) if k > 1.01 else part
    place = np.float32([[k, 0, left - x0 + k / 2 - 0.5], [0, k, top - y0 + k / 2 - 0.5]])
    how = cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
    return cv2.warpAffine(part, place, (side, side), flags=how, borderMode=cv2.BORDER_CONSTANT)


def save(folder: Path, level: int, column: int, row: int, picture: np.ndarray) -> tuple[int, int]:
    path = folder / f"{level}-{column}-{row}.avif"
    picture = np.uint8(np.clip(picture, 0, 255) + 0.5)[..., ::-1]
    Image.fromarray(picture).save(path, quality=QUALITY[level], speed=4, subsampling="4:2:0")
    return level, path.stat().st_size


def close_tile(folder: Path, place: tuple[int, int, int]) -> tuple[int, int]:
    cv2.setNumThreads(2)
    level, column, row = place
    side = SIDE / 2**level
    scale = PIXELS / side
    west, north = WEST + column * side - RIM / scale, NORTH - row * side + RIM / scale
    before = tile(*place)
    if before is None:
        before = chart(west, north - WHOLE / scale, west + WHOLE / scale, north, scale)[:WHOLE, :WHOLE]
    new = np.clip(piece(west, north, WHOLE, scale, "changed-mask") / 255, 0, 1)[..., None]
    return save(folder, *place, before * (1 - new) + piece(west, north, WHOLE, scale, "changed") * new)


# ---- From afar


def grey(picture: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(picture.astype(np.float32), cv2.COLOR_BGR2GRAY)


def simplified(picture: np.ndarray, much: float, wide: float, lift: float) -> np.ndarray:
    """From afar a painting loses its small contrasts, keeps its great forms, and gains air."""
    calm = picture.astype(np.float32)
    for reach, edges in ((10, 0.42), (5, 0.30)):
        calm = (np.clip(calm, 0, 1) * 255).astype(np.uint8)
        calm = cv2.edgePreservingFilter(calm, flags=cv2.RECURS_FILTER, sigma_s=reach * wide, sigma_r=edges)
        calm = calm.astype(np.float32) / 255
    light, light_calm = grey(picture), grey(calm)
    small = (light - light_calm) * (1 - 0.86 * much)
    forms = (blur(light_calm, 3.2 * wide) - blur(light_calm, 26 * wide)) * 0.55 * much
    out = calm + small[..., None] * (picture / np.maximum(light, 0.04)[..., None]) * 0.9
    out = out + forms[..., None] * (calm / np.maximum(light_calm, 0.06)[..., None])
    return np.clip(picture * (1 - much) + out * much, 0, 1) ** lift


def graded(picture: np.ndarray, much: float) -> np.ndarray:
    """The light of the map: deeper shadows, brighter mist and a little more colour."""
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


def far_tiles(folder: Path, level: int) -> list[tuple[int, int]]:
    """What is new changes a tile by as much as it changes the painting seen from there."""
    side, beyond = SIDE / 2**level, 200
    scale, whole = PIXELS / side, WHOLE + 2 * beyond
    much, wide, lift = FAR[level]

    def seen(land: np.ndarray) -> np.ndarray:
        return graded(simplified(np.clip(ungraded(land / 255), 0, 1), much, wide, lift), 0.8) * 255

    done = []
    for place in squares(level, 0.0):
        _, column, row = place
        west, north = WEST + column * side - (RIM + beyond) / scale, NORTH - row * side + (RIM + beyond) / scale
        # The painting itself, and not what it is from afar.
        fine = 0.64 if level < 3 else scale
        land = chart(west, north - whole / scale, west + whole / scale, north, fine)
        land = land if level == 3 else cv2.resize(land, (whole, whole), interpolation=cv2.INTER_AREA)
        new = np.clip(piece(west, north, whole, scale, "changed-mask") / 255, 0, 1)[..., None]
        after = seen(land * (1 - new) + piece(west, north, whole, scale, "changed") * new)
        near = np.clip(cv2.dilate(blur(new[..., 0], 1.2), np.ones((9, 9))) * 1.5, 0, 1)
        inner = np.s_[beyond : beyond + WHOLE, beyond : beyond + WHOLE]
        changes = ((after - seen(land)) * blur(near, 2)[..., None])[inner]
        done.append(save(folder, *place, tile(*place) + changes))
    return done


if __name__ == "__main__":
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ART / "changed"
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob("*.avif"):
        old.unlink()
    close = [place for level, least in CLOSE.items() for place in squares(level, least)]
    with multiprocessing.get_context("spawn").Pool(max(2, os.cpu_count() // 2)) as pool:
        far = pool.map_async(partial(far_tiles, folder), sorted(FAR, reverse=True), chunksize=1)
        sizes = pool.map(partial(close_tile, folder), close, chunksize=1)
        sizes += [size for level in far.get() for size in level]
    for level in QUALITY:
        some = [size for one, size in sizes if one == level]
        print(f"level {level}: {len(some)} tiles, {sum(some) // 1024} KB")
