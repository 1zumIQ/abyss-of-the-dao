"""Lays the five painted windows of the land over the deer into the map. After `ridges.py`.

    uv run deer/untouched/windows.py

Each window shows some of those beside it, and the later one takes over where one sees least of that. Writes, on the
pixels of the piece,

  windows.png   the land, in the light of the map
  share.png     how much of it is new
"""

import cv2
import numpy as np

from kit.joining import aligned, blended, seam
from kit.pictures import blur, bytes_of
from kit.piece import Piece, Spot
from ridges import NORTH, SCALE, WEST

LAND = Piece("deer/untouched")
WINDOWS = LAND.placed["windows"]
# In this order they are laid, each over those before it.
ORDER = ("lower-west", "lower-east", "upper-west", "upper-middle", "upper-east")
# The tone is measured on pixels so many times as large.
COARSER = 8


def shown_there(ground: np.ndarray, spot: Spot) -> np.ndarray:
    """What the painters were shown of a spot of the piece, all windows alike."""
    rows, columns = spot
    step = SCALE / LAND.scale
    left = (columns.start / LAND.scale + LAND.west - WEST) * SCALE
    top = (NORTH - (LAND.north - rows.start / LAND.scale)) * SCALE
    place = np.float32([[step, 0, left + step / 2 - 0.5], [0, step, top + step / 2 - 0.5]])
    size = columns.stop - columns.start, rows.stop - rows.start
    return cv2.warpAffine(ground, place, size, flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)


def in_tone(new: np.ndarray, shown: np.ndarray) -> np.ndarray:
    """The broad tone of the map comes back: a painter makes a whole window a little lighter or darker."""
    size = new.shape[1::-1]
    small = size[0] // COARSER, size[1] // COARSER
    one, other = (cv2.resize(picture, small, interpolation=cv2.INTER_AREA) for picture in (shown, new))
    return np.clip(new + cv2.resize(blur(one - other, 7), size) * 0.9, 0, 1)


if __name__ == "__main__":
    ground = cv2.imread(str(LAND.made / "ridges.png")).astype(np.float32) / 255
    picture, share = LAND.was.copy(), np.zeros((LAND.height, LAND.width), np.float32)
    for name in ORDER:
        west, south, wide = WINDOWS[name]
        shown, painted = LAND.shown(name), LAND.painting(name)
        # Nothing in it was to change its place.
        painted = aligned(shown, painted, np.ones(shown.shape[:2], bool))
        left, top = (west - LAND.west) * LAND.scale, (LAND.north - south - wide) * LAND.scale
        side, finer = int(wide * LAND.scale), painted.shape[1] / wide / LAND.scale
        spot, new = LAND.drawn_on(painted, (left, top), (left + side, top + side), (finer, finer))
        new = in_tone(new, shown_there(ground, spot))

        height, width = new.shape[:2]
        y, x = np.mgrid[0:height, 0:width].astype(np.float32)
        rim = np.minimum.reduce([x, y, width - 1 - x, height - 1 - y]) / LAND.scale
        # Deep into a window that is laid already, or only just inside of the land around.
        inside = rim > np.where(share[spot] > 0.5, 112, 26)
        takes = np.clip(blur(seam(picture[spot], new, inside, rim < 6, 640), 5), 0, 1)
        picture[spot] = blended(picture[spot], new, takes, levels=5, soft=2.2)
        share[spot] = np.maximum(share[spot], takes)
        print(f"{name} is laid", flush=True)
    picture = np.where((share > 0.003)[..., None], picture, LAND.was)
    cv2.imwrite(str(LAND.made / "windows.png"), bytes_of(picture))
    cv2.imwrite(str(LAND.made / "share.png"), bytes_of(share))
