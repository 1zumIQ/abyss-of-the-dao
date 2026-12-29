"""Lays the painted land over the tiles: what lies around as fine as a reader needs it who comes closer, its middle as
fine as the map ever shows it, and that once more small for whoever is far away. And writes down what of it is water,
gives way to the wind or lies in mist.
"""

import cv2
import numpy as np

from ginseng.collage import AROUND, BANK, GINSENG, MEND, SPOT, STONE
from kit.chart import chart
from kit.paint import picture_of
from kit.paths import MADE, original
from kit.pictures import blur, eased, read

# Pixels to a map unit: of the land around, of its middle, of that from afar, and in the matching of the colours.
WIDE, FINE, FAR, COARSE = GINSENG["scales"]["land"], GINSENG["fine"], GINSENG["scales"]["far"], 4
# In the drawing of the water and in the map that is made of it, and up to how many units away that tells how far the
# waterline is.
DRAWN, KEPT, REACH = 16, GINSENG["scales"]["lie"], GINSENG["reach"]
# What was painted anew and has no likeness in the tiles: middle, to the whole map unit, half width and half height.
RIGHT, UP, *HALF = GINSENG["anew"]
NEW = (round(STONE[0] + RIGHT), round(STONE[1] + UP), *HALF)


def sized(picture: np.ndarray, borders: tuple, scale: float) -> np.ndarray:
    west, south, east, north = borders[:4]
    size = round((east - west) * scale), round((north - south) * scale)
    way = cv2.INTER_AREA if size[0] < picture.shape[1] else cv2.INTER_CUBIC
    return cv2.resize(picture, size, interpolation=way)


def spots(borders: tuple, scale: float) -> tuple[np.ndarray, np.ndarray]:
    """Where each pixel of a view lies on the map."""
    west, south, east, north = borders[:4]
    x = west + (np.arange(round((east - west) * scale)) + 0.5) / scale
    y = north - (np.arange(round((north - south) * scale)) + 0.5) / scale
    return np.meshgrid(x, y)


def toned(paint: np.ndarray, borders: tuple) -> np.ndarray:
    """A painter gets the colours of the tiles right to a few steps. The rest is evened out softly, so that no brushwork
    is lost, and what is new takes on the correction of what lies around it."""
    tiles = chart(*borders[:4], COARSE)
    x, y = spots(borders, COARSE)
    known = np.float32(eased(np.hypot((x - NEW[0]) / NEW[2], (y - NEW[1]) / NEW[3]), 0.95, 1.1))
    soft = 7 * COARSE
    off = blur((tiles - sized(paint, borders, COARSE)) * known[..., None], soft) / (blur(known, soft) + 1e-3)[..., None]
    return np.clip(paint + cv2.resize(off, paint.shape[1::-1], interpolation=cv2.INTER_CUBIC), 0, 255)


def wet(paint: np.ndarray) -> np.ndarray:
    """What of a painting is open water: that is teal, and whatever stands before it has more red."""
    return np.float32(eased(np.minimum(paint[..., 0], paint[..., 1]) - paint[..., 2], 28, 58))


def mended() -> np.ndarray:
    """The bank with the spots that were painted once more. They take on its colours, as far as those of the piece
    around them have drifted, and the water behind the new reeds is as dark as it was behind the old ones."""
    bank = read(original("ginseng/bank.avif")).astype(np.float32)
    left, top = (MEND[0] - SPOT[0]) * BANK, (SPOT[3] - MEND[3]) * BANK
    size = (MEND[2] - MEND[0]) * BANK, (MEND[3] - MEND[1]) * BANK
    part = np.s_[top : top + size[1], left : left + size[0]]
    again = cv2.resize(read(original("ginseng/mend.avif")), size, interpolation=cv2.INTER_AREA).astype(np.float32)
    share = cv2.resize(picture_of("ginseng", "guides/mend.svg")[..., 0], size).astype(np.float32) / 255
    known = np.float32(share < 0.01)
    again += blur((bank[part] - again) * known[..., None], 60) / (blur(known, 60) + 1e-3)[..., None]
    before, after = (blur(paint * wet(paint)[..., None], 34) for paint in (bank[part], again))
    much, now = (blur(wet(paint), 34)[..., None] for paint in (bank[part], again))
    trust = eased(np.minimum(much, now), 0.05, 0.3)
    again += (before / (much + 1e-3) - after / (now + 1e-3)) * trust * blur(wet(again), 1.5)[..., None]
    bank[part] += (np.clip(again, 0, 255) - bank[part]) * share[..., None]
    return bank


def lie() -> np.ndarray:
    """Red says how far the paint gives way to the wind, blue how much mist hangs there, and green how far the waterline
    is: half of it on that, and more in the water."""
    outlines = picture_of("ginseng", "guides/lie.svg")[..., :3]
    water = np.uint8(outlines[..., 1] > 127)
    far = cv2.distanceTransform(water, cv2.DIST_L2, 5) - cv2.distanceTransform(1 - water, cv2.DIST_L2, 5)
    shore = np.clip(0.5 + blur(np.float32(far), 5) / DRAWN / REACH / 2, 0, 1) * 255
    picture = np.dstack([outlines[..., 0], shore, outlines[..., 2]]).astype(np.float32)
    return np.uint8(cv2.resize(picture, None, fx=KEPT / DRAWN, fy=KEPT / DRAWN, interpolation=cv2.INTER_AREA) + 0.5)


if __name__ == "__main__":
    folder = MADE / "ginseng"
    near = toned(mended(), SPOT)
    land = toned(sized(read(original("ginseng/around.avif")).astype(np.float32), AROUND, WIDE), AROUND)
    # The close view goes over into the wide one well inside its own borders.
    x, y = spots(SPOT, WIDE)
    inside = np.minimum(np.minimum(x - SPOT[0], SPOT[2] - x), np.minimum(y - SPOT[1], SPOT[3] - y))
    left, top = round((SPOT[0] - AROUND[0]) * WIDE), round((AROUND[3] - SPOT[3]) * WIDE)
    part = np.s_[top : top + x.shape[0], left : left + x.shape[1]]
    over = np.float32(eased(inside, 1, 7))[..., None]
    land[part] = land[part] * (1 - over) + sized(near, SPOT, WIDE) * over
    for name, picture in {
        "land": land,
        "bank": sized(near, SPOT, FINE),
        "far": sized(near, SPOT, FAR),
        "lie": lie(),
    }.items():
        cv2.imwrite(str(folder / f"{name}.png"), np.uint8(np.clip(picture, 0, 255) + 0.5))
