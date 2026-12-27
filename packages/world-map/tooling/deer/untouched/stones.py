"""Sets the stump of a gate and three standing stones into the saddle between the ridges. After `windows.py`.

    uv run deer/untouched/stones.py

They were laid in as flat grey shapes, and a painter finished them. Only what lies within their outlines and close to
these is taken over. Writes

  stones-before.webp   what the painter is shown
  new.png              the piece as it is to be, in the light of the map
"""

import cv2
import numpy as np

from kit.joining import aligned, blended, seam, toned
from kit.pictures import blur, bytes_of, disc
from kit.piece import Piece

LAND = Piece("deer/untouched")
WEST, SOUTH, WIDE = LAND.placed["windows"]["stones"]
OUTLINES = LAND.placed["stones"]["outlines"]
SHOWN = 2400
# The window on the piece.
SIDE = round(WIDE * LAND.scale)
LEFT, TOP = round((WEST - LAND.west) * LAND.scale), round((LAND.north - SOUTH - WIDE) * LAND.scale)
SPOT = np.s_[TOP : TOP + SIDE, LEFT : LEFT + SIDE]


def stones(side: int, grown: int = 0) -> np.ndarray:
    """Where they stand in the window if that has so many pixels, and so many of these around them."""
    mask = np.zeros((side, side), np.uint8)
    for outline in OUTLINES:
        points = (np.array(outline, float) - [WEST, SOUTH + WIDE]) * [side / WIDE, -side / WIDE]
        cv2.fillPoly(mask, [np.int32(np.round((points - 0.5) * 16))], 255, cv2.LINE_AA, 4)
    return cv2.dilate(mask, disc(2 * grown + 1)).astype(np.float32) / 255


def drawn(window: np.ndarray) -> np.ndarray:
    """Flat grey stones with a pale left side, and their shade on the ground."""
    there = stones(SHOWN)
    shade = np.roll(blur(there, 14), (12, 26), (0, 1)) * (1 - there) * 0.5
    lit = blur(np.clip(there - np.roll(blur(there, 6), 26, 1), 0, 1), 5)[..., None]
    grey = np.float32([0.30, 0.31, 0.29]) + np.float32([0.24, 0.25, 0.25]) * lit
    return window * (1 - shade[..., None]) * (1 - there[..., None]) + grey * there[..., None]


if __name__ == "__main__":
    picture = cv2.imread(str(LAND.made / "windows.png"))
    old = picture[SPOT].astype(np.float32) / 255
    LAND.show("stones", bytes_of(drawn(cv2.resize(old, (SHOWN, SHOWN), interpolation=cv2.INTER_CUBIC))))

    painted = LAND.painting("stones")
    side = painted.shape[0]
    painted = aligned(LAND.shown("stones"), painted, cv2.resize(stones(side, 10), (SHOWN, SHOWN)) < 0.01)
    new = cv2.resize(blur(painted, 0.42 * side / SIDE), (SIDE, SIDE), interpolation=cv2.INTER_AREA)
    new = toned(old, new, cv2.resize(stones(SHOWN, 120), (SIDE, SIDE)) < 0.01)
    inside, near = (stones(SIDE, int(beyond * LAND.scale)) > 0.5 for beyond in (1.2, 9))
    share = np.clip(blur(seam(old, new, inside, ~near, 640), 2.5), 0, 1)
    picture[SPOT] = bytes_of(blended(old, new, share, levels=4, soft=1.6))
    cv2.imwrite(str(LAND.made / "new.png"), picture)
    print(f"{len(OUTLINES)} stones are set")
