"""Lifts the drawings of 苏灿灿 off their sheets and takes out the technical marks.

The painter keeps to the dummies of `poses.py` within a fiftieth of an 亿里, so where her feet, her hands, her belt and
her sword are is read off these and not off the paint. Only her head may be turned a little further or less than
planned, so the knot of her hair is where the green dot is, if one sees that, and a rod that stands in the ground is
where she really has it in her hands. The blue rod goes, for the map draws the sword itself, and both dots are painted
over with what lies around them.
"""

from typing import NamedTuple

import cv2
import numpy as np

from chest.cels import lifted
from explosion.poses import UNIT, WIDE, Pose, plan
from kit.paths import original
from kit.pictures import eased, read


class Cel(NamedTuple):
    """A drawing with its cover, how many of its pixels an 亿里 has, where in it the middle between her feet is, how she
    stands, and where the knot of her hair and a rod that stands in the ground were seen, in 亿里 from her feet."""

    paint: np.ndarray
    unit: float
    foot: tuple[float, float]
    pose: Pose
    knot: tuple[float, float] | None
    rod: float | None


def unmarked(sheet: np.ndarray, fine: float) -> np.ndarray:
    """The sheet without its marks, as light from 0 to 1 with its cover. It is so many times finer than the plan of a
    sheet of twelve."""
    picture = np.float32(sheet[..., :3]) / 255
    blue, green, red = np.moveaxis(picture, -1, 0)
    dots = eased(green - np.maximum(red, blue), 0.14, 0.34) + eased(np.minimum(green, blue) - red, 0.22, 0.42)
    brush = max(3, round(2.8 * fine) | 1)
    spots = cv2.dilate(np.uint8(dots > 0.3), np.ones((brush, brush), np.uint8), iterations=2)
    # Specks of green that the painter mixed into the fur are no marks.
    count, names, facts, _ = cv2.connectedComponentsWithStats(spots)
    for one in range(1, count):
        if facts[one, cv2.CC_STAT_AREA] < (5.94 * fine) ** 2:
            spots[names == one] = 0
    # A rod that runs right beside a dot must not run into what is painted over it.
    beside = cv2.dilate(spots, np.ones((brush * 4 + 1, brush * 4 + 1), np.uint8))
    spots |= beside & cv2.dilate(np.uint8(blue - np.maximum(green, red) > 0.2), np.ones((brush, brush), np.uint8))
    picture = np.float32(cv2.inpaint(np.uint8(picture * 255 + 0.5), spots, brush * 2, cv2.INPAINT_TELEA)) / 255
    # The rod is as blue as the ground is, but has none of its red.
    rod = eased(blue - np.maximum(green, red), 0.30, 0.62)
    rod = np.maximum(
        rod, cv2.GaussianBlur(cv2.dilate(np.float32(rod > 0.6), np.ones((3, 3))), (0, 0), 0.8) * (blue > green + 0.1)
    )
    whole = lifted(np.uint8(picture * 255 + 0.5))
    whole[..., 3] *= 1 - np.clip(rod, 0, 1)
    return whole


def green_dot(cell: np.ndarray, fine: float) -> tuple[float, float] | None:
    """The middle of the green dot in a cell of the painted sheet, in pixels."""
    blue, green, red = np.moveaxis(np.float32(cell[..., :3]) / 255, -1, 0)
    count, _, facts, middles = cv2.connectedComponentsWithStats(np.uint8(green - np.maximum(red, blue) > 0.45))
    largest = max(range(1, count), key=lambda one: facts[one, cv2.CC_STAT_AREA], default=None)
    return tuple(middles[largest]) if largest and facts[largest, cv2.CC_STAT_AREA] > (3 * fine) ** 2 else None


def upright(cell: np.ndarray) -> float | None:
    """Where across a cell of the painted sheet the blue rod stands, in pixels."""
    blue, green, red = np.moveaxis(np.float32(cell[..., :3]) / 255, -1, 0)
    sides = np.nonzero(blue - np.maximum(green, red) > 0.6)[1]
    return float(np.median(sides)) if len(sides) > 200 else None


def cels(name: str) -> list[Cel]:
    """The drawings of a sheet, each cut close."""
    painted, laid = read(original(f"explosion/{name}.avif")), plan(name)
    share = painted.shape[1] / WIDE
    across, down, unit = laid.across * share, laid.down * share, laid.unit * share
    fine = unit / UNIT
    sheet = unmarked(painted, fine)
    drawings = []
    for pose, row, column, (x, y) in laid.places:
        # A boot or a hand may hang over the lower edge of its cell. Whatever is mostly in another one belongs there.
        left, top = round(column * across), max(0, round((row - 0.15) * down))
        cell = sheet[top : round((row + 1.15) * down), left : round((column + 1) * across)].copy()
        solid = np.uint8(cell[..., 3] > 0.5)
        count, names, facts, middles = cv2.connectedComponentsWithStats(cv2.dilate(solid, np.ones((9, 9), np.uint8)))
        inside = [row * down < top + middles[one, 1] < (row + 1) * down for one in range(count)]
        keep = [one for one in range(1, count) if inside[one] and facts[one, cv2.CC_STAT_AREA] > across * down / 400]
        cell[..., 3] *= np.isin(names, keep)
        ups, sides = np.flatnonzero(cell[..., 3].max(1) > 0.02), np.flatnonzero(cell[..., 3].max(0) > 0.02)
        box = np.s_[ups[0] : ups[-1] + 1, sides[0] : sides[-1] + 1]
        zero = x * share - left, y * share - top
        own = painted[round(row * down) : round((row + 1) * down), left : left + cell.shape[1]]
        stood = upright(own) if pose.rod and pose.long > 0 else None
        dot = green_dot(painted[top : top + cell.shape[0], left : left + cell.shape[1]], fine)
        knot = ((dot[0] - zero[0]) / unit, (zero[1] - dot[1]) / unit) if dot else None
        rod = (stood - zero[0]) / unit if stood else None
        drawings.append(Cel(cell[box], unit, (zero[0] - sides[0], zero[1] - ups[0]), pose, knot, rod))
    return drawings
