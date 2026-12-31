"""The map as it is published: any piece of it at any size, put together from its tiles.

    uv run kit/chart.py WEST SOUTH EAST NORTH SCALE OUT.webp [ruled] [changed=WONDER]

cuts such a piece out, to trace on it or to have it painted over. The borders are in map units (亿里), and SCALE says
how many pixels make one of them. The finest tiles have 10.24. `ruled` puts a ruler in map units along its borders, to
read off where something lies, and `changed` shows the land as that wonder leaves it behind.
"""

import math
import sys
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from kit.facts import facts
from kit.paths import ART
from kit.pictures import keep

SCROLL = facts()["scroll"]
# The west and the north of the square that the tiles divide and that `sea.webp` covers, and its side, in map units.
WEST, NORTH, SIDE = SCROLL["west"], SCROLL["north"], SCROLL["units"]
# The mortal world is round and lies in the middle of it.
MIDDLE = WEST + SIDE / 2, NORTH - SIDE / 2
# Each tile has so many pixels, and a rim that shows a little of its neighbours. The coarsest level has so many in
# a map unit, and every other twice as many as the one before.
PIXELS, RIM = SCROLL["pixels"], SCROLL["overlap"]
COARSEST = PIXELS / SIDE


@lru_cache(400)
def tile(level: int, column: int, row: int, changed: str = "") -> np.ndarray | None:
    """What a file holds, rim and all: blue, green and red up to 255. A wonder has only those that it has changed."""
    path = ART / f"tiles/{level}-{column}-{row}.avif"
    own = ART / f"changed/{changed}/tiles" / path.name
    path = own if changed and own.exists() else path
    if not path.exists():
        return None
    return np.asarray(Image.open(path).convert("RGB"))[..., ::-1].astype(np.float32)


def chart(west: float, south: float, east: float, north: float, scale: float, changed: str = "") -> np.ndarray:
    """The map between these borders with so many pixels in a map unit: blue, green and red up to 255. If a wonder is
    named, its land lies there as that has changed it."""
    width, height = round((east - west) * scale), round((north - south) * scale)
    out = np.zeros((height, width, 3), np.float32)
    # Up to the first level that is as fine. Those up to `whole` have paint everywhere.
    top = min(SCROLL["finest"], max(0, int(np.ceil(np.log2(scale / COARSEST) - 1e-6))))
    for level in range(min(SCROLL["whole"], top), top + 1):
        side = SIDE / 2**level
        own = PIXELS / side
        for column in range(int((west - WEST) // side), int((east - WEST) // side) + 1):
            for row in range(int((NORTH - north) // side), int((NORTH - south) // side) + 1):
                picture = tile(level, column, row, changed)
                if picture is None:
                    continue
                k, left, up = own / scale, WEST + column * side, NORTH - row * side
                x0, x1 = max(0, int((left - west) * scale)), min(width, int(np.ceil((left + side - west) * scale)) + 1)
                y0, y1 = max(0, int((north - up) * scale)), min(height, int(np.ceil((north - up + side) * scale)) + 1)
                if x1 <= x0 or y1 <= y0:
                    continue
                place = np.float32(
                    [
                        [k, 0, (west - left) * own + RIM + k / 2 - 0.5],
                        [0, k, (up - north) * own + RIM + k / 2 - 0.5],
                    ]
                )
                place[0, 2] += k * x0
                place[1, 2] += k * y0
                source = picture if k <= 1.01 else cv2.GaussianBlur(picture, (0, 0), k * 0.42)
                how = (cv2.INTER_CUBIC if k < 1 else cv2.INTER_LINEAR) | cv2.WARP_INVERSE_MAP
                out[y0:y1, x0:x1] = cv2.warpAffine(
                    source, place, (x1 - x0, y1 - y0), flags=how, borderMode=cv2.BORDER_REPLICATE
                )
    return np.clip(out, 0, 255)


def ruled(picture: np.ndarray, west: float, north: float, scale: float, step: int = 0) -> np.ndarray:
    """A piece of the map, as bytes, with a ruler along its western and northern border, on the picture itself. It has a
    line every so many map units, or as many as leave room for the numbers."""
    height, width = picture.shape[:2]
    step = step or next(many for many in (1, 2, 5, 10, 20, 50, 100, 200, 500, 1000) if many * scale >= 60)
    ink = {"color": (0, 255, 255), "lineType": cv2.LINE_AA}
    for east in range(math.ceil(west / step) * step, math.ceil(west + width / scale), step):
        x = round((east - west) * scale)
        cv2.line(picture, (x, 0), (x, 12), thickness=2, **ink)
        cv2.putText(picture, str(east), (x + 4, 14), 0, 0.5, **ink)
    for up in range(math.ceil((north - height / scale) / step) * step, math.ceil(north), step):
        y = round((north - up) * scale)
        cv2.line(picture, (0, y), (12, y), thickness=2, **ink)
        cv2.putText(picture, str(up), (16, y + 5), 0, 0.5, **ink)
    return picture


if __name__ == "__main__":
    *place, out = sys.argv[1:7]
    west, south, east, north, scale = map(float, place)
    wonder = next((word.removeprefix("changed=") for word in sys.argv[7:] if word.startswith("changed=")), "")
    if wonder and not (ART / f"changed/{wonder}/tiles").exists():
        raise SystemExit(f"There is no land that {wonder} has changed")
    piece = np.uint8(chart(west, south, east, north, scale, wonder) + 0.5)
    piece = ruled(piece, west, north, scale) if "ruled" in sys.argv[7:] else piece
    keep(piece, Path(out))
    print(f"{out}: {piece.shape[1]} x {piece.shape[0]}")
