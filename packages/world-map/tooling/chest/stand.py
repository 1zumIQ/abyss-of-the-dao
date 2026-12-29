"""Where every drawing of the chest stands, so that they can be laid on each other.

A painter keeps the figures of a sheet in place only roughly. So the coffer is found again in each drawing by its near
corner with the handle and the paw, to a fraction of a pixel. Where it rears, swells or is pulled along, that corner
looks different, and it stands where the painter was shown it. People stand on the ground of their row, under their head
or, as long as they sit, on the boot that never moves. What only the eye can tell lies in `traced.toml`.
"""

import re
import tomllib
from functools import cache
from typing import NamedTuple

import cv2
import numpy as np

from chest.cels import Cel, apart
from chest.gaps import SHEET, layout, planned
from kit.cels import lifted
from kit.facts import facts
from kit.paths import TOOLING, original
from kit.pictures import read

# The sheet in whose first cell the coffer is looked up, and its near corner there.
KNOWN = "stuck"
CORNER = 100, 345, 335, 548
# The foot of its near front paw in the cells of that sheet, by column and by row. All sheets of four by three were
# painted after it and have the coffer in the same places, to a pixel.
PAWS = (268.5, 243, 224.5, 198.5), (554, 518, 474.5)
# How alike a corner has to look to be one that stands still. A talisman on it takes a fifth off.
ALIKE = 0.72
# How much of a figure is its head, from above.
HEAD = 0.16
# How far to the right of her seat the boot of a sitting treasure hunter was painted, and how high above the spot the
# middle of a flying one lies on the map, both in map units.
SEAT, AIRBORNE = 1.0, facts()["chest"]["sheet"]["people"]["airborne"]
# Pixels to a map unit on a sheet of four by three.
UNIT = 156


class Sheet(NamedTuple):
    """A sheet as it came from the painter, with the ground gone, and how it is divided."""

    paint: np.ndarray
    columns: int
    rows: int
    unit: float

    def cell(self, number: int) -> tuple[float, float]:
        """The north-west corner of the cell of a drawing, counted from 0."""
        return number % self.columns * SHEET[0] / self.columns, number // self.columns * SHEET[1] / self.rows


class Standing(NamedTuple):
    """A drawing, the spot in its cell that touches the ground, and how many of its pixels make a map unit."""

    cel: Cel
    x: float
    y: float
    unit: float


@cache
def traced(what: str, name: str) -> dict[int, float]:
    """What the eye says about the drawings of a sheet, by their numbers. One that is only named counts as 1."""
    text = tomllib.loads((TOOLING / "chest/traced.toml").read_text())[what].get(name, "")
    return {
        number: float(share or 1)
        for first, last, share in re.findall(r"(\d+)(?:-(\d+))?(?: (-?[\d.]+))?", text)
        for number in range(int(first), int(last or first) + 1)
    }


@cache
def sheet(name: str) -> Sheet:
    paint = lifted(read(original(f"chest/{name}.avif")))
    if name not in tomllib.loads((TOOLING / "chest/between.toml").read_text()):
        return Sheet(paint, 4, 3, UNIT)
    rows = layout(name)
    return Sheet(paint, len(rows[0]), len(rows), UNIT * planned(rows).share)


def grey(paint: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(np.float32(paint[..., :3] * paint[..., 3:] + 0.5 * (1 - paint[..., 3:])), cv2.COLOR_BGR2GRAY)


@cache
def corner() -> np.ndarray:
    left, top, right, bottom = CORNER
    return grey(lifted(read(original(f"chest/{KNOWN}.avif"))[: SHEET[1] // 3, : SHEET[0] // 4]))[top:bottom, left:right]


def found(cell: np.ndarray, wanted: np.ndarray) -> tuple[float, float] | None:
    """Where a piece lies in a cell, to a small fraction of a pixel, if it is there at all."""
    likeness = cv2.matchTemplate(cell, wanted, cv2.TM_CCOEFF_NORMED)
    _, best, _, (x, y) = cv2.minMaxLoc(likeness)
    if best < ALIKE:
        return None
    here = cell[y : y + wanted.shape[0], x : x + wanted.shape[1]]
    _, aside = cv2.findTransformECC(wanted, here, np.eye(2, 3, dtype=np.float32), cv2.MOTION_TRANSLATION)
    return x + float(aside[0, 2]), y + float(aside[1, 2])


@cache
def coffers(name: str) -> list[Standing]:
    """The coffer with whoever is stuck in it or pulls at them, on its near front paw."""
    whole, columns, rows, unit = sheet(name)
    drawings = apart(whole, columns, rows, coins=False)
    sizes = traced("size", name)
    light = grey(whole)
    left, top, *_ = CORNER
    spots = []
    for number in range(columns * rows):
        x, y = sheet(name).cell(number)
        share = unit / UNIT * sizes.get(number + 1, 1)
        wanted = cv2.resize(corner(), None, fx=share, fy=share, interpolation=cv2.INTER_AREA)
        west, north = max(0, round(x) - 30), max(0, round(y) - 30)
        here = light[north : round(y + SHEET[1] / rows) + 30, west : round(x + SHEET[0] / columns) + 30]
        if spot := found(here, wanted):
            u, v = spot
            spots.append((west + u + (PAWS[0][0] - left) * share - x, north + v + (PAWS[1][0] - top) * share - y))
        else:
            spots.append(shown(name, number))
    return [
        Standing(cel, *spot, unit * sizes.get(number, 1))
        for number, (cel, spot) in enumerate(zip(drawings, spots, strict=True), 1)
    ]


def shown(name: str, number: int) -> tuple[float, float]:
    """Where the coffer stood on what the painter was shown, and for an in-between on the way from one to the next."""
    if name not in tomllib.loads((TOOLING / "chest/between.toml").read_text()):
        return PAWS[0][number % 4], PAWS[1][number // 4]
    rows = layout(name)
    share, left, top = planned(rows)
    cells = rows[number // len(rows[0])]
    finished = [at for at, cell in enumerate(cells) if cell != "."]
    paws = [shown(sheet, int(own) - 1) for sheet, own in (cells[at].split() for at in finished)]
    x, y = (float(np.interp(number % len(cells), finished, [paw[axis] for paw in paws])) for axis in (0, 1))
    return left + x * share, top + y * share


@cache
def people(name: str) -> list[Standing]:
    """One of the sisters alone, under the middle of her head or of her whole body in the air."""
    whole, columns, rows, unit = sheet(name)
    drawings = apart(whole, columns, rows, coins=False)
    sizes, aside = traced("size", name), traced("aside", name)
    seated, flying, running = (traced(what, name) for what in ("seated", "flying", "running"))
    grounds = [
        float(np.median([cel.top + cel.paint.shape[0] for cel in drawings[row : row + columns]]))
        for row in range(0, columns * rows, columns)
    ]
    standing = []
    for number, cel in enumerate(drawings, 1):
        cover = cel.paint[..., 3] > 0.5
        down, across = np.nonzero(cover)
        y, size = grounds[(number - 1) // columns], unit * sizes.get(number, 1)
        if number in flying:
            x, y = across.mean(), down.mean() + cel.top + AIRBORNE * size
        elif number in running:
            x = across.mean()
        elif number in seated:
            # The far boot is the one thing that keeps its place while she looks about, and the near one lies lowest.
            x, y = np.percentile(across[down > 0.6 * cover.shape[0]], 99.5) - SEAT * unit, cel.top + cover.shape[0]
        else:
            x = across[down < HEAD * cover.shape[0]].mean()
        x += aside.get(number, 0) * unit
        standing.append(Standing(cel, float(x) + cel.left, float(y), size))
    return standing
