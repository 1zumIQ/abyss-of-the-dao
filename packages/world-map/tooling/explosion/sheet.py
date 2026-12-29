"""Packs the drawings of 苏灿灿 for the map, and writes down what the map has to know of each.

    uv run --env-file ../../../.env python -m explosion.sheet [FOLDER]

The drawings of a quiet map go to one sheet and all others to a second, both into `.daoyuan/world-map/explosion`, from
where `make.sh` packs them. `explosion-cels.ts` goes into the package's own art, or into the folder given to look at it
there.
"""

import base64
import textwrap
from concurrent.futures import ProcessPoolExecutor
from itertools import accumulate, chain
from math import atan2, cos, hypot, radians, sin

import cv2
import numpy as np

from explosion.arms import mended
from explosion.cels import Cel
from explosion.poses import LISTED, joints
from kit.paths import MADE, art_folder
from kit.pictures import LUMA, bytes_of, eased

# Pixels of the map's sheets to an 亿里, how wide each sheet is, how far apart the drawings stand, and in how many steps
# an 亿里 and a turn are told.
FINE, WIDE, APART, STEPS = 150, {"rest": 1536, "acts": 2880}, 6, 200
QUIET = "wait"
MODULE = """/**
 * The drawings of 苏灿灿, as `tooling/explosion/sheet.py` has packed them: {fine} pixels to an 亿里, and for each a row
 * of numbers that `life/explosion-drawings.ts` unpacks. `sheets` says where those of each sheet begin, and so many from
 * the first on are on the picture for a quiet map.
 */
export const CELS = {{
  fine: {fine}, steps: {steps}, rest: {rest}, acts: {acts}, quiet: {quiet},
  sheets: {{ {sheets} }},
  packed: [
{lines}
  ],
}} as const;
"""


def aired(paint: np.ndarray) -> np.ndarray:
    """The colours as they look up here in the mist: the lines less black, the brown less warm."""
    grey = (paint[..., :3] @ LUMA)[..., None]
    muted = grey + 0.90 * (paint[..., :3] - grey)
    veil = 0.12 - 0.09 * eased(grey, 0.05, 0.6)
    return np.dstack([muted * (1 - veil) + np.float32([0.52, 0.50, 0.42]) * veil, paint[..., 3]])


def smaller(cel: Cel) -> tuple[np.ndarray, tuple[float, float]]:
    """A drawing in the size of the map's sheets, its colours as they are where it covers, and where her feet are."""
    share = FINE / cel.unit
    paint = np.dstack([aired(cel.paint)[..., :3] * cel.paint[..., 3:], cel.paint[..., 3]])
    rim = 12
    paint = cv2.GaussianBlur(cv2.copyMakeBorder(paint, *[rim] * 4, cv2.BORDER_CONSTANT), (0, 0), 0.36 / share)
    size = round(paint.shape[1] * share), round(paint.shape[0] * share)
    paint = cv2.resize(paint, size, interpolation=cv2.INTER_AREA)
    ups, sides = np.flatnonzero(paint[..., 3].max(1) > 0.01), np.flatnonzero(paint[..., 3].max(0) > 0.01)
    paint = paint[ups[0] : ups[-1] + 1, sides[0] : sides[-1] + 1]
    colours = paint[..., :3] / np.maximum(paint[..., 3:], 1e-3)
    return np.dstack([colours, paint[..., 3]]), (
        (cel.foot[0] + rim) * share - sides[0],
        (cel.foot[1] + rim) * share - ups[0],
    )


def told(cel: Cel) -> list[float]:
    """Where on her things are held, in 亿里 from the middle between her feet, and ways in radians: her knot and which
    way her hair leaves it, her belt at the hip and how far her back leans, the sword where she holds it and which way
    it points, both her hands, and which of these hold it (1 and 2), whether it is behind her (4), stands in the ground
    (8), and is in the drawing at all (16)."""
    pose, body = cel.pose, joints(cel.pose)
    # Where the dot is seen, it sits on the cord, a little below the middle of the knot.
    knot = cel.knot or (body.knot[0] - 0.05, body.knot[1] - 0.07)
    way = atan2(knot[1] - body.head[1], knot[0] - body.head[0])
    belt = pose.hip[0] + 0.115 * body.up[0], pose.hip[1] + 0.115 * body.up[1]
    rod, flags = (0.0, 0.0, 0.0), 0
    if pose.rod:
        x, y, turn = pose.rod[0], pose.rod[1], radians(pose.rod[2])
        near, far = (
            abs((hand[0] - x) * sin(turn) - (hand[1] - y) * cos(turn)) < 0.2
            and (pose.long > 0 or hypot(hand[0] - x, hand[1] - y) < 0.4)
            for hand in (pose.near, pose.far)
        )
        rod, flags = (x, y, turn), near + 2 * far + 4 * pose.behind + 8 * (pose.long > 0) + 16
    hands = [
        (cel.rod, hand[1]) if cel.rod is not None and flags & which else hand
        for which, hand in ((1, pose.near), (2, pose.far))
    ]
    return [*knot, way, *belt, radians(pose.lean), *rod, *hands[0], *hands[1], flags]


def drawings(name: str) -> list[tuple[np.ndarray, tuple[float, float], list[float]]]:
    return [(*smaller(cel), told(cel)) for cel in mended(name)]


def packed(paints: list[np.ndarray], wide: int) -> tuple[np.ndarray, list[tuple[int, int]]]:
    """All of them on one sheet, the tallest first, row after row."""
    spots, x, y, tall = [(0, 0)] * len(paints), APART, APART, 0
    for index in sorted(range(len(paints)), key=lambda one: -paints[one].shape[0]):
        high, across = paints[index].shape[:2]
        if x + across + APART > wide:
            x, y, tall = APART, y + tall + APART, 0
        spots[index], x, tall = (x, y), x + across + APART, max(tall, high)
    sheet = np.zeros(((y + tall + APART + 3) // 4 * 4, wide, 4), np.float32)
    for paint, (left, top) in zip(paints, spots, strict=True):
        sheet[top : top + paint.shape[0], left : left + paint.shape[1]] = paint
    return sheet, spots


if __name__ == "__main__":
    names = [QUIET, *(name for name in LISTED["sheet"] if name != QUIET)]
    with ProcessPoolExecutor(5) as hands:
        found = list(hands.map(drawings, names))
    begins = accumulate(map(len, found), initial=0)
    sheets = ", ".join(f"{name}: {begin}" for name, begin in zip(names, begins, strict=False))
    sizes, rows = {}, []
    for name, part in (("rest", found[0]), ("acts", list(chain(*found[1:])))):
        sheet, spots = packed([paint for paint, _, _ in part], WIDE[name])
        sizes[name] = [sheet.shape[1], sheet.shape[0]]
        path = MADE / "explosion" / f"girl-{name}.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(path), bytes_of(sheet))
        for (paint, (x, y), numbers), (left, top) in zip(part, spots, strict=True):
            box = [left, top, paint.shape[1], paint.shape[0], x * 8, y * 8]
            rows.append([*box, *(one * STEPS for one in numbers[:-1]), numbers[-1]])
    data = base64.b64encode(np.round(np.array(rows)).astype("<i2").tobytes()).decode()
    lines = "\n".join(f"    '{line}'," for line in textwrap.wrap(data, 160))
    text = MODULE.format(fine=FINE, steps=STEPS, quiet=len(found[0]), sheets=sheets, lines=lines, **sizes)
    (art_folder() / "explosion-cels.ts").write_text(text)
    print(len(rows), "drawings", sizes)
