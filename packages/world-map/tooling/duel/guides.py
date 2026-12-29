"""Lays out what the painter of the duel is shown.

    uv run python -m duel.guides

`steel.webp` has the eight swords as they were lifted off the map, `gold.webp` the golden weapons as they were forged,
both large, in rows and on a magenta that no weapon has. `field.webp` is the ground on which the eight stand, without
them: where they were it is only smeared. All of them go to `.daoyuan/world-map/duel`.
"""

import cv2
import numpy as np

from duel.arms import FINE, TRACED, Arm, lifted
from duel.forge import forged
from kit.chart import chart
from kit.paths import MADE
from kit.pictures import blur, bytes_of, disc, keep

# How many pixels wide and high a sheet is, how many of these a map unit has, and where the north-west corner of each
# cell of the map's own sheet comes to lie.
SIZE, LARGE = (2496, 1664), 40
PLACES = {
    "steel": {
        "great": (60, 10),
        "rusty": (1700, 60),
        "grey": (1700, 330),
        "tassel": (60, 610),
        "brass": (1330, 640),
        "brown": (60, 1010),
        "dark": (1330, 1020),
        "olive": (60, 1340),
    },
    "gold": {
        "king": (300, 40),
        "spear": (60, 520),
        "sword": (1530, 510),
        "halberd": (60, 780),
        "axe": (1300, 760),
        "sabre": (100, 1330),
        "late": (1330, 1300),
    },
}
MAGENTA = np.float32([1, 0, 1])
# The ground under the eight, in map units, and how finely it is shown.
FIELD, FIELD_FINE = (-1667, -36, -1598, 56), 22


def rows(places: dict[str, tuple[int, int]], arm_of) -> np.ndarray:
    out = np.zeros((*SIZE[::-1], 3), np.float32) + MAGENTA
    for name, (left, top) in places.items():
        arm: Arm = arm_of(name)
        size = round(arm.cover.shape[1] * LARGE / FINE), round(arm.cover.shape[0] * LARGE / FINE)
        cover = cv2.resize(arm.cover, size, interpolation=cv2.INTER_CUBIC)[..., None].clip(0, 1)
        box = np.s_[top : top + size[1], left : left + size[0]]
        out[box] = cv2.resize(arm.paint, size, interpolation=cv2.INTER_CUBIC) * cover + out[box] * (1 - cover)
    return out


def stood(name: str, wider: float, scale: float, ground: tuple[float, float, float, float]) -> np.ndarray:
    """Where a sword stands on a piece of the ground, and so many map units around it."""
    west, south, east, north = ground
    mask = np.zeros((round((north - south) * scale), round((east - west) * scale)), np.uint8)
    for part in TRACED["swords"][name].values():
        if len(part) > 2:
            line = np.int32([[(x - west) * scale * 16, (north - y) * scale * 16] for x, y in part])
            cv2.fillPoly(mask, [line], 1, cv2.LINE_8, 4)
    for x, y, u, v in TRACED["cords"].get(name, []):
        ends = [(round((a - west) * scale), round((north - b) * scale)) for a, b in ((x, y), (u, v))]
        cv2.line(mask, *ends, 1, round(0.5 * scale))
    return cv2.dilate(mask, disc(round(2 * wider * scale) | 1))


def field() -> np.ndarray:
    land = np.float32(chart(*FIELD, FIELD_FINE) / 255)
    gone = np.maximum.reduce([stood(name, 0.45, FIELD_FINE, FIELD) for name in TRACED["swords"]])
    smeared = np.float32(cv2.inpaint(bytes_of(land), gone, 0.8 * FIELD_FINE, cv2.INPAINT_TELEA)) / 255
    share = blur(np.float32(gone), 2)[..., None]
    return land * (1 - share) + blur(smeared, 7) * share


if __name__ == "__main__":
    folder = MADE / "duel"
    sheets = {"steel": rows(PLACES["steel"], lifted), "gold": rows(PLACES["gold"], forged), "field": field()}
    for name, sheet in sheets.items():
        keep(bytes_of(sheet), folder / f"{name}.webp")
        print(name, *sheet.shape[1::-1])
