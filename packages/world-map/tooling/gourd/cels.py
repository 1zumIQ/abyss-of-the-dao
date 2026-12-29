"""Lifts the drawings off the sheets that the painter has finished, and lays each back over its rough.

    uv run --env-file ../../../.env python -m gourd.cels SHEET ...

The sheets stand on plain green: nothing in the cast has more green than both red and blue, which makes the ground easy
to take out again, also where it shines through the edge of a brush mark. The painter keeps the drawings in their places
to within a few pixels. In motion one would see even these as a tremble, so every drawing is moved and scaled until it
covers the rough over which it was painted. This shows how far that was, for each drawing.
"""

import json
import sys
from functools import cache
from typing import NamedTuple

import cv2
import numpy as np
from scipy.optimize import minimize

from kit.paths import MADE, made, original
from kit.pictures import blur, eased, read

FOLDER = MADE / "gourd"
# Between these shares of the green of the ground it shines through.
CLEAR, GROUND = 0.10, 0.86
# So much room there is around a drawing in a cell of its own.
ROOM = 60
# A drawing is laid over its rough at so many pixels to one of the sheet, and moved and scaled by no more than this.
SMALL, FAR, OTHER = 0.25, 26.0, 0.10


class Cel(NamedTuple):
    """A drawing as light times cover and the cover, on a cell of its own, and how it has to be laid over its rough: its
    scale, then its shift, in pixels of the sheet from the middle of the cell."""

    paint: np.ndarray
    scale: float
    aside: float
    down: float


@cache
def plan() -> dict:
    """How the drawings lie on the sheets."""
    return json.loads(made(FOLDER / "sheets.json", "pnpm exec tsx gourd/layout.ts").read_text())


def lifted(sheet: np.ndarray) -> np.ndarray:
    """The sheet as light times cover from 0 to 1, with the cover, and the ground gone."""
    picture = np.float32(sheet[..., :3]) / 255
    # The painter's green is never quite the one that was asked for.
    ground = np.median(np.concatenate([picture[:12].reshape(-1, 3), picture[-12:].reshape(-1, 3)]), axis=0)
    green = picture[..., 1] - np.maximum(picture[..., 0], picture[..., 2])
    cover = 1 - eased(green / (ground[1] - max(ground[0], ground[2])), CLEAR, GROUND)
    paint = (picture - (1 - cover[..., None]) * ground) / np.maximum(cover[..., None], 0.05)
    # What is left of it on an edge goes as well.
    paint[..., 1] = np.minimum(paint[..., 1], np.maximum(paint[..., 0], paint[..., 2]))
    return np.dstack([np.clip(paint, 0, 1) * cover[..., None], cover])


def apart(sheet: np.ndarray, grid: list[int]) -> list[np.ndarray]:
    """The drawings in reading order, each on a cell of its own with nothing of its neighbours."""
    columns, rows = grid
    height, width = sheet.shape[:2]
    across, down = width / columns, height / rows
    solid = np.uint8(sheet[..., 3] > 0.3)
    count, names, facts, centres = cv2.connectedComponentsWithStats(solid)
    cells = []
    for number in range(columns * rows):
        left, top = round(number % columns * across), round(number // columns * down)
        mine = [
            one
            for one in range(1, count)
            if left <= centres[one][0] < left + across and top <= centres[one][1] < top + down
        ]
        if not mine:
            raise ValueError(f"There is nothing in cell {number}")
        # A crumb or a stray dash is no part of the beast.
        largest = max(facts[one, cv2.CC_STAT_AREA] for one in mine)
        whole = np.isin(names, [one for one in mine if facts[one, cv2.CC_STAT_AREA] > largest * 0.01])
        near = cv2.dilate(np.uint8(whole), np.ones((7, 7), np.uint8))
        x, y = max(0, left - ROOM), max(0, top - ROOM)
        piece = (sheet * near[..., None])[y : top + round(down) + ROOM, x : left + round(across) + ROOM]
        # So that every cell has the same room around it, also at the border of the sheet.
        room = np.zeros((round(down) + 2 * ROOM, round(across) + 2 * ROOM, 4), np.float32)
        v, u = y - (top - ROOM), x - (left - ROOM)
        room[v : v + piece.shape[0], u : u + piece.shape[1]] = piece[: room.shape[0] - v, : room.shape[1] - u]
        cells.append(room)
    return cells


def moved(picture: np.ndarray, scale: float, aside: float, down: float) -> np.ndarray:
    """Scaled about its middle and then moved."""
    height, width = picture.shape[:2]
    x, y = width / 2, height / 2
    place = np.float32([[scale, 0, x - scale * x + aside], [0, scale, y - scale * y + down]])
    return cv2.warpAffine(picture, place, (width, height), flags=cv2.INTER_LINEAR)


def registered(cell: np.ndarray, rough: np.ndarray) -> Cel:
    """How a drawing has to be laid over its rough, by the outline of both and by the dark of the eyes."""
    size = round(cell.shape[1] * SMALL), round(cell.shape[0] * SMALL)

    def seen(picture: np.ndarray) -> np.ndarray:
        small = cv2.resize(picture, size, interpolation=cv2.INTER_AREA)
        return blur(small, 1.2)

    wanted, given = seen(rough), seen(cell[..., 3])

    def off(by: np.ndarray) -> float:
        scale, aside, down = 1 + by[0] * OTHER, by[1] * FAR, by[2] * FAR
        return float(((moved(given, scale, aside * SMALL, down * SMALL) - wanted) ** 2).mean()) + 1e-4 * float(
            np.maximum(np.abs(by) - 1, 0).sum()
        )

    first = np.vstack([np.zeros(3), 0.2 * np.eye(3)])
    options = {"initial_simplex": first, "xatol": 0.002, "fatol": 1e-7}
    by = minimize(off, first[0], method="Nelder-Mead", options=options).x
    return Cel(cell, 1 + by[0] * OTHER, by[1] * FAR, by[2] * FAR)


@cache
def cels(name: str) -> list[Cel]:
    """The drawings of an accepted sheet, each with its way back over the rough."""
    size = tuple(plan()["size"])
    painted = lifted(cv2.resize(read(original(f"gourd/{name}.avif")), size, interpolation=cv2.INTER_AREA))
    rough = np.float32(read(made(FOLDER / f"{name}-layout.webp", "pnpm exec tsx gourd/layout.ts")))[..., :3] / 255
    shapes = 1 - eased(rough[..., 1] - np.maximum(rough[..., 0], rough[..., 2]), 0.2, 0.8)
    grid = plan()["lies"][name]["grid"]
    outlines = apart(np.dstack([rough, shapes]), grid)
    return [registered(cell, shape[..., 3]) for cell, shape in zip(apart(painted, grid), outlines, strict=True)]


if __name__ == "__main__":
    for name in sys.argv[1:]:
        for number, cel in enumerate(cels(name)):
            print(f"{name} {number:2}: {cel.scale:.3f} times, {cel.aside:+5.1f} aside, {cel.down:+5.1f} down")
