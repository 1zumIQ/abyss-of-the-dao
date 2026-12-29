"""Gives 苏灿灿 a right arm that can be one.

Where her right hand is down or behind her, the first plan put its elbow before her belly, and the painter followed it.
In other drawings the same arm is as it should be. `[arm]` in `poses.toml` says from which of them it is taken, together
with the side of the coat behind it, and over which wrong ones it is laid. Nothing outside its outline changes.
"""

from math import cos, radians, sin

import cv2
import numpy as np

from explosion.cels import Cel, cels
from explosion.poses import LISTED
from kit.pictures import blur

# In 亿里: how much room a new arm may need around a drawing, how soft the edge of what is laid over it is, and how far
# to the sides and up or down that may be moved to where its edge is seen the least.
ROOM, SOFT, MOVES = 0.35, 0.006, (0.05, 0.02)


def onto(good: Cel, wrong: Cel, zero: tuple[float, float]) -> np.ndarray:
    """The way from the pixels of the one drawing to those of the other, on which her hips and her back come to lie on
    each other. `zero` is where in the other the middle between her feet is."""
    turn = radians(wrong.pose.lean - good.pose.lean)
    fine = wrong.unit / good.unit
    a, b = fine * cos(turn), fine * sin(turn)
    x, y = good.foot[0] + good.pose.hip[0] * good.unit, good.foot[1] - good.pose.hip[1] * good.unit
    u, v = zero[0] + wrong.pose.hip[0] * wrong.unit, zero[1] - wrong.pose.hip[1] * wrong.unit
    return np.float32([[a, -b, u - a * x + b * y], [b, a, v - b * x - a * y]])


def covering(paint: np.ndarray) -> np.ndarray:
    """Colours as far as they cover, for that is how they are moved and mixed."""
    return np.dstack([paint[..., :3] * paint[..., 3:], paint[..., 3]])


def with_arm(wrong: Cel, good: Cel, outline: np.ndarray, moved: tuple[float, float]) -> Cel:
    """A drawing with the arm of another. The outline is told in 亿里 from the middle between her feet in that, and how
    far the arm lies from where her hips and her back would put it as well."""
    room = round(ROOM * wrong.unit)
    old = covering(cv2.copyMakeBorder(wrong.paint, *[room] * 4, cv2.BORDER_CONSTANT))
    zero = wrong.foot[0] + room, wrong.foot[1] + room
    way, size = onto(good, wrong, zero), old.shape[1::-1]
    new = cv2.warpAffine(covering(good.paint), way, size, flags=cv2.INTER_CUBIC)
    corners = cv2.transform((np.float32(good.foot) + outline * good.unit * (1, -1))[None], way)[0]
    mask = np.zeros(old.shape[:2], np.float32)
    cv2.fillPoly(mask, [np.int32(np.round(corners * 16))], 1, cv2.LINE_AA, 4)
    mask = np.clip((blur(mask, SOFT * wrong.unit) - 0.15) / 0.7, 0, 1)
    edge = np.nonzero((mask > 0) & (mask < 1))

    def differs(right: int, down: int) -> float:
        """How unlike the two are along its edge, where either of them has anything."""
        under, over = old[edge[0] + down, edge[1] + right], new[edge]
        seen = np.maximum(under[:, 3], over[:, 3]) > 0.1
        return float(np.abs(under[seen] - over[seen]).mean())

    (east, north), (wide, high) = (np.int32(np.round(np.float32(two) * wrong.unit)) for two in (moved, MOVES))
    right, down = min(
        ((east + x, y - north) for x in range(-wide, wide + 1) for y in range(-high, high + 1)),
        key=lambda one: differs(*one),
    )
    new, mask = (cv2.warpAffine(one, np.float32([[1, 0, right], [0, 1, down]]), size) for one in (new, mask))
    whole = np.clip(new * mask[..., None] + old * (1 - mask[..., None]), 0, 1)
    whole[..., :3] /= np.maximum(whole[..., 3:], 1e-3)
    ups, sides = (np.flatnonzero(whole[..., 3].max(axis) > 0.02) for axis in (1, 0))
    cut = whole[ups[0] : ups[-1] + 1, sides[0] : sides[-1] + 1]
    return wrong._replace(paint=cut, foot=(zero[0] - sides[0], zero[1] - ups[0]))


def mended(name: str) -> list[Cel]:
    """The drawings of a sheet, all of them with an arm that can be one."""
    drawings = cels(name)
    for arm in LISTED["arm"].values():
        if name in arm["over"]:
            sheet, index = arm["from"]
            good = (drawings if sheet == name else cels(sheet))[index]
            for one in arm["over"][name]:
                drawings[one] = with_arm(drawings[one], good, np.float32(arm["outline"]), arm.get("moved", (0, 0)))
    return drawings
