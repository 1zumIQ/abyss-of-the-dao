"""Lays finished drawings out on a sheet with empty cells between them, for Nano Banana to paint what comes between.

    uv run --env-file ../../../.env python -m chest.gaps [NAME ...]

`between.toml` says which drawings stand where. The sheets go to `.daoyuan/world-map/chest/<name>-gaps.webp`, where
`kit/paint.py` finds them as `made/<name>-gaps`. Every drawing keeps the place that it had in its own cell, so that the
coffer stands still from one cell to the next.
"""

import sys
import tomllib
from typing import NamedTuple

import numpy as np

from chest.cels import Cel, cels, smaller
from kit.paths import MADE, TOOLING
from kit.pictures import bytes_of, keep

# As large as the sheets are kept (see `keeps` in `paintings.toml`).
SHEET = 2496, 1664
# How much of a cell its drawing may take.
FILLED = 0.9
MAGENTA = np.float32([1, 0, 1])


def layout(name: str) -> list[list[str]]:
    rows = tomllib.loads((TOOLING / "chest/between.toml").read_text())[name]["rows"]
    return [[cell.strip() for cell in row.split(",")] for row in rows]


def drawing(cell: str) -> Cel:
    """A finished drawing by the name that `between.toml` has for it."""
    sheet, number = cell.split()
    return cels(sheet)[int(number) - 1]


class Plan(NamedTuple):
    """How the drawings of a sheet were fitted into its cells: by one scale, then moved so far within the cell."""

    share: float
    left: float
    top: float


def planned(rows: list[list[str]]) -> Plan:
    """What all of them need together lies in the middle of a cell, with a gutter around it."""
    across, down = SHEET[0] / len(rows[0]), SHEET[1] / len(rows)
    drawings = [drawing(cell) for row in rows for cell in row if cell != "."]
    west = min(cel.left for cel in drawings)
    north = min(cel.top for cel in drawings)
    wide = max(cel.left + cel.paint.shape[1] for cel in drawings) - west
    high = max(cel.top + cel.paint.shape[0] for cel in drawings) - north
    share = min(FILLED * across / wide, FILLED * down / high, 1)
    return Plan(share, (across - wide * share) / 2 - west * share, (down - high * share) / 2 - north * share)


def laid_out(rows: list[list[str]]) -> np.ndarray:
    across, down = SHEET[0] / len(rows[0]), SHEET[1] / len(rows)
    share, west, north = planned(rows)
    sheet = np.tile(MAGENTA, (SHEET[1], SHEET[0], 1))
    for row, cells in enumerate(rows):
        for column, cell in enumerate(cells):
            if cell == ".":
                continue
            cel = drawing(cell)
            paint = smaller(cel.paint, share) if share < 1 else cel.paint
            left = round(column * across + west + cel.left * share)
            top = round(row * down + north + cel.top * share)
            area = np.s_[top : top + paint.shape[0], left : left + paint.shape[1]]
            sheet[area] = sheet[area] * (1 - paint[..., 3:]) + paint[..., :3] * paint[..., 3:]
    return sheet


if __name__ == "__main__":
    names = sys.argv[1:] or tomllib.loads((TOOLING / "chest/between.toml").read_text())
    for name in names:
        keep(bytes_of(laid_out(layout(name))), MADE / "chest" / f"{name}-gaps.webp")
        print(name)
