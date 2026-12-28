"""Lets a row of spears show deep in the ice, by which a reader who comes close may guess what stands there. After
`untouched/windows.py`.

    uv run army/streaks.py

They are the spears of the ranks at the foot of the first banner, exactly where they are bared later. Through so much
ice one sees no more of them than dark streaks that slant upwards, and none at all behind snow. Takes `land.png` and
writes `new.png`, the piece as it is to be.
"""

import cv2
import numpy as np

from kit.pictures import LUMA, blur, bytes_of, eased, read
from kit.piece import Piece
from ranks import POINTS, RANKS, Soldier, army
from space import TRACED, View

LAND = Piece("army/untouched")
SEEN = TRACED["streaks"]
# What so much ice leaves of black iron: blue, green and red.
DARK = np.float32([0.42, 0.26, 0.09])


def rows() -> list[tuple[list[Soldier], float]]:
    """The ranks whose spears show, each with how strongly."""
    west, east = SEEN["between"]
    out = []
    for north, strong in SEEN["rows"]:
        middle = (west + east) / 2
        ranks: dict[int, list[Soldier]] = {}
        for one in army():
            ranks.setdefault(one.rank, []).append(one)
        near = min(ranks.values(), key=lambda row: abs(min(row, key=lambda one: abs(one.at[0] - middle)).at[1] - north))
        out.append(([one for one in near if one.armed and west < one.at[0] < east], strong))
    return out


if __name__ == "__main__":
    picture = read(LAND.made / "land.png").astype(np.float32) / 255
    view = View(LAND.west, LAND.south, LAND.east, LAND.north, LAND.scale)
    cover, count = np.zeros(view.shape, np.float32), 0
    for row, strong in rows():
        count += len(row)
        for one in row:
            tip, long = one.tip, one.tall * RANKS["long"]
            aside = np.array([-POINTS[1], POINTS[0]])
            mask = np.zeros(view.shape, np.uint8)
            # One streak, a little wider where the blade is.
            wide = np.array([(1.0, 0.0), (0.93, 0.045), (0.84, 0.058), (0.76, 0.034), (0.0, 0.034)]) * [long, one.tall]
            foot = tip - POINTS * long
            outline = [foot + POINTS * up + side * aside * half for side in (1, -1) for up, half in wide[::side]]
            cv2.fillPoly(mask, [np.int32(np.round((view.on(outline) - 0.5) * 16))], 255, cv2.LINE_AA, 4)
            # Downwards it is lost in the depth.
            east, north = view.places
            up = ((east - tip[0]) * POINTS[0] + (north - tip[1]) * POINTS[1]) / long
            cover = np.maximum(cover, mask.astype(np.float32) / 255 * eased(1 + up, -0.05, 0.62) * strong)
    # The ice blurs them and bends them a little.
    x, y = np.meshgrid(np.arange(view.width, dtype=np.float32), np.arange(view.height, dtype=np.float32))
    bend = blur(np.random.default_rng(5).normal(0, 1, view.shape).astype(np.float32), 12) * 34
    cover = cv2.remap(blur(cover, 0.62 * view.scale), x + np.float32(bend), y, cv2.INTER_LINEAR)
    light = blur(picture, 0.5 * view.scale) @ LUMA
    cover = np.clip(cover * SEEN["strong"] * (1 - eased(light, 0.66, 0.90)), 0, 1)[..., None]
    cv2.imwrite(str(LAND.made / "new.png"), bytes_of(picture * (1 - cover) + DARK * cover))
    print(f"{count} spears show in the ice")
