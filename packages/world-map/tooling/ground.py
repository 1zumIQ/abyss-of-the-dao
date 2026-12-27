# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.5", "opencv-python-headless==5.1.0.95", "pillow==13.0.0"]
# ///
"""Cuts a piece out of the map as it is published, to trace on it or to have it painted over.

    uv run packages/world-map/tooling/ground.py WEST SOUTH EAST NORTH SCALE OUT.png

The borders are in map units (亿里), and SCALE says how many pixels make one of them. The finest tiles have 5.12.
"""

import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ART = Path(__file__).resolve().parents[1] / "src/ui/art"
# The square that the tiles divide and that sea.webp covers: its west, its north and its side.
WEST, NORTH, SIDE = -5660, 6278, 12800


def painted(west: float, south: float, east: float, north: float, scale: float) -> np.ndarray:
    """The map between these borders, put together from its tiles: blue, green and red from 0 to 1."""
    width, height = round((east - west) * scale), round((north - south) * scale)
    result = np.zeros((height, width, 3), np.float32)
    # From level 3 on, where there are tiles for all of the mortal world, up to the finest.
    for level in range(3, 7):
        side = SIDE / 2**level
        # A tile shows a little of its neighbours, so that its filters have something to reach for.
        rim = side * 12 / 1024
        for column in range(int((west - WEST) // side), int((east - WEST) // side) + 1):
            for row in range(int((NORTH - north) // side), int((NORTH - south) // side) + 1):
                path = ART / f"tiles/{level}-{column}-{row}.avif"
                if not path.exists():
                    continue
                tile = np.asarray(Image.open(path).convert("RGB"), np.float32)[..., ::-1] / 255
                own = (side + 2 * rim) / tile.shape[1] * scale
                left, top = WEST + column * side, NORTH - row * side
                x, y = (left - rim - west) * scale, (north - top - rim) * scale
                laid = cv2.warpAffine(
                    tile,
                    np.float32([[own, 0, x + own / 2 - 0.5], [0, own, y + own / 2 - 0.5]]),
                    (width, height),
                    flags=cv2.INTER_AREA if own < 1 else cv2.INTER_CUBIC,
                    borderMode=cv2.BORDER_REPLICATE,
                )
                across = [min(max(round((v - west) * scale), 0), width) for v in (left, left + side)]
                down = [min(max(round((north - v) * scale), 0), height) for v in (top, top - side)]
                spot = np.s_[down[0] : down[1], across[0] : across[1]]
                result[spot] = laid[spot]
    return np.clip(result, 0, 1)


if __name__ == "__main__":
    *place, out = sys.argv[1:]
    piece = painted(*map(float, place))
    cv2.imwrite(out, (piece * 255 + 0.5).astype(np.uint8))
    print(f"{out}: {piece.shape[1]} x {piece.shape[0]}")
