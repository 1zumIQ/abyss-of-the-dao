"""Lifts the drawings off a pose sheet of the chest.

Nano Banana cannot leave the ground of a sheet transparent, so its sheets stand on plain magenta: nothing in the cast
has more red AND more blue than green, which makes the ground easy to take out again, also where it shines through the
edge of a brush mark.

    uv run --env-file ../../../.env python -m chest.cels SHEET ...

shows the drawings of these sheets in `.daoyuan/world-map/chest/<sheet>`, each as it stood in its cell.
"""

import sys
from functools import cache
from typing import NamedTuple

import cv2
import numpy as np

from kit.paths import MADE, original
from kit.pictures import bytes_of, eased, read

# Below this much magenta it is the tongue or a rosy cheek, above it the ground shines through.
ROSY, GROUND = 0.16, 0.93


class Cel(NamedTuple):
    """One drawing with its cover, and where its north-west corner lies in the cell from which it was cut."""

    paint: np.ndarray
    left: float
    top: float


def lifted(sheet: np.ndarray) -> np.ndarray:
    """The sheet as light from 0 to 1 with its cover, and the ground gone."""
    picture = np.float32(sheet) / 255
    # The painter's magenta is never quite the one that was asked for.
    ground = np.median(np.concatenate([picture[:20].reshape(-1, 3), picture[-20:].reshape(-1, 3)]), axis=0)
    magenta = np.minimum(picture[..., 0], picture[..., 2]) - picture[..., 1]
    magenta /= min(ground[0], ground[2]) - ground[1]
    cover = 1 - eased(magenta, ROSY, GROUND)
    paint = (picture - (1 - cover[..., None]) * ground) / np.maximum(cover[..., None], 0.05)
    # What is left of it on an edge or in a puff of breath goes as well. Only what is truly red may keep its rosy tint.
    rosy = 0.12 * eased(paint[..., 2] - paint[..., 0], 0.08, 0.3)
    spill = np.maximum(np.minimum(paint[..., 0], paint[..., 2]) - paint[..., 1] - rosy, 0)
    paint[..., 0] -= spill
    paint[..., 2] -= spill
    return np.dstack([np.clip(paint, 0, 1), cover])


def golden(paint: np.ndarray) -> bool:
    """Whether something small is a coin or a scrap of yellow paper."""
    blue, _, red = paint.mean(0)
    return red - blue > 0.25


def apart(sheet: np.ndarray, columns: int = 4, rows: int = 3, *, coins: bool = True) -> list[Cel]:
    """The drawings in reading order. The coins that fly near a figure belong to it, unless the map throws its own."""
    height, width = sheet.shape[:2]
    across, down = width / columns, height / rows
    reach = width // 300
    solid = np.uint8(sheet[..., 3] > 0.25)
    count, names, facts, centres = cv2.connectedComponentsWithStats(
        cv2.dilate(solid, np.ones((reach, reach), np.uint8))
    )
    figures = [one for one in range(1, count) if facts[one, cv2.CC_STAT_AREA] > across * down / 14]
    # Two people of one drawing need not touch, so what counts is the cell in which each of them stands.
    cells = [int(centres[one][1] / down) * columns + int(centres[one][0] / across) for one in figures]
    if set(cells) != set(range(columns * rows)):
        raise ValueError(f"The figures stand in the cells {sorted(cells)}")
    owner = np.zeros(count, int) - 1
    for one in range(1, count):
        left, top, wide, high, area = facts[one]
        if area < reach * reach * 6:
            continue
        if area < reach * reach * 200:
            box = np.s_[top : top + high, left : left + wide]
            spot = (names[box] == one) & (solid[box] > 0)
            # Neither the painter's dust nor the dashes with which he shows that it trembles are part of anything.
            if not coins or not spot.any() or not golden(sheet[..., :3][box][spot]):
                continue
        owner[one] = cells[int(np.argmin([np.hypot(*(centres[one] - centres[figure])) for figure in figures]))]
    owners = owner[names]
    drawings = []
    for number in range(columns * rows):
        mine = np.where(owners == number, sheet[..., 3], 0)
        up, bottom = np.flatnonzero(mine.max(1) > 0.02)[[0, -1]]
        west, east = np.flatnonzero(mine.max(0) > 0.02)[[0, -1]]
        box = np.s_[up : bottom + 1, west : east + 1]
        # Five cells do not divide a sheet into whole pixels, and a rounded corner would make the figure tremble.
        paint = np.dstack([sheet[..., :3][box], mine[box]])
        drawings.append(Cel(paint, west - number % columns * across, up - number // columns * down))
    return drawings


def smaller(paint: np.ndarray, share: float) -> np.ndarray:
    """A smaller drawing. Colours count by how much they cover, or the black under the ground would creep in."""
    size = max(1, round(paint.shape[1] * share)), max(1, round(paint.shape[0] * share))
    light = cv2.resize(paint[..., :3] * paint[..., 3:], size, interpolation=cv2.INTER_AREA)
    cover = cv2.resize(paint[..., 3], size, interpolation=cv2.INTER_AREA)
    return np.dstack([light / np.maximum(cover[..., None], 1e-3), cover])


@cache
def cels(name: str, columns: int = 4, rows: int = 3) -> list[Cel]:
    """The drawings of an accepted sheet."""
    return apart(lifted(read(original(f"chest/{name}.avif"))), columns, rows)


if __name__ == "__main__":
    for name in sys.argv[1:]:
        folder = MADE / "chest" / name
        folder.mkdir(parents=True, exist_ok=True)
        for number, cel in enumerate(cels(name), 1):
            cv2.imwrite(str(folder / f"{number}.png"), bytes_of(cel.paint))
        print(name, [(cel.left, cel.top) for cel in cels(name)])
