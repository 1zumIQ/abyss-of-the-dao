"""The map as it is published: any piece of it at any size, put together from its tiles."""

from functools import lru_cache

import cv2
import numpy as np
from PIL import Image
from space import ART

# The square that the tiles divide, in map units: its west, its north and its side. Each tile has so many pixels, and a
# rim that shows a little of its neighbours.
WEST, NORTH, SIDE = -5660, 6278, 12800
PIXELS, RIM = 1024, 12


@lru_cache(400)
def tile(level: int, column: int, row: int) -> np.ndarray | None:
    path = ART / f"tiles/{level}-{column}-{row}.avif"
    if not path.exists():
        return None
    return np.asarray(Image.open(path).convert("RGB"))[..., ::-1].astype(np.float32)


def published(west: float, south: float, east: float, north: float, scale: float, finest: int = 7) -> np.ndarray:
    """The map between these borders with so many pixels in a map unit: blue, green and red up to 255."""
    width, height = round((east - west) * scale), round((north - south) * scale)
    out = np.zeros((height, width, 3), np.float32)
    top = min(finest, max(0, int(np.ceil(np.log2(scale / 0.08) - 1e-6))))
    for level in range(max(0, min(3, top)), top + 1):
        side = SIDE / 2**level
        own = PIXELS / side
        for column in range(int((west - WEST) // side), int((east - WEST) // side) + 1):
            for row in range(int((NORTH - north) // side), int((NORTH - south) // side) + 1):
                picture = tile(level, column, row)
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
