"""Maps of how the changed land moves, for both windows of the map that meet over the crater. After `land.py`.

    uv run python -m explosion.maps [FOLDER]

**Needed again whenever `art/motion/ground-g8.avif` or `ground-h5.avif` changes**, for what is not new comes from these.
Where the river bend was, stone lies now and nothing runs. The river falls in over the rim, faster than it runs, and its
water stands on the floor. Where it strikes that it breaks into spray. Writes `motion/*.avif` (`kit/windows.py`) into
`art/changed/explosion`, or into another folder.
"""

import cv2
import numpy as np

from explosion.crater import Seen
from explosion.land import LAND
from kit.facts import facts
from kit.paths import MADE, art_folder, made
from kit.pictures import blur, eased
from kit.windows import SIDE, STILL, before, grid, save_maps

EXPLOSION = facts()["explosion"]
# How the water that falls is told: a little to the east, straight down and deep, as at the rock that floats beside.
# After that the water on the floor, which hardly moves.
FALLS, POOL = np.float32([168, 22, 44]), np.float32([140, 122, 46])
# How much spray hangs over the foot of the falls.
SPRAY = 165
# The value of the mist is a code (`map/maps/README.md`): painted cloud, by how far it is from anything solid, which
# counts up to so many map units, and low mist, by how dense it is.
CLOUD, ROOM, LOW = (102, 168), 16, (194, 255)


def on_map(picture: np.ndarray, extent: list[float], window: list[float]) -> np.ndarray:
    """A picture of a piece of the map on the pixels of a window, and nothing beyond it."""
    west, _, east, north = extent
    x, y = grid(window)
    finer = picture.shape[1] / (east - west)
    place = (x - west) * finer - 0.5, (north - y) * finer - 0.5
    soft = blur(np.float32(picture), max(0.3, window[2] / SIDE * finer))
    return cv2.remap(soft, *map(np.float32, place), cv2.INTER_LINEAR, borderValue=0)


def beside(mist: np.ndarray, new: np.ndarray, unit: float) -> np.ndarray:
    """The mist around the new land, which is as solid for it as any rock: cloud gets less room towards it, and low mist
    thins out. A code that is faded means something else, and once the mist tore there."""
    away = cv2.distanceTransform(np.uint8(new < 0.12), cv2.DIST_L2, 5) * unit
    (least, most), (thin, _) = CLOUD, LOW
    cloud = np.minimum(mist, least + (most - least) * np.sqrt(np.clip(away / ROOM, 0, 1)))
    low = thin + (mist - thin) * eased(away, 0, ROOM / 2)
    return np.where(mist >= thin, low, np.where((mist >= least) & (mist <= most), cloud, mist)) * (away > 0)


if __name__ == "__main__":
    maps = {}
    new = np.float32(LAND.pictures["changed-mask"]) / 255
    cooling = cv2.imread(str(made(MADE / "explosion/crater.png", "explosion/make.sh land")))
    seen = Seen([LAND.west, LAND.south, LAND.east, LAND.north], 2.0)
    for name, window in EXPLOSION["windows"].items():
        flow, air, leaves = before(name)
        x, y = grid(window)
        there = on_map(new, [LAND.west, LAND.south, LAND.east, LAND.north], window)
        extent = EXPLOSION["cooling"]["ground"]
        wet = np.clip(on_map(np.float32(cooling[..., 0]) / 255, extent, window) * 1.4, 0, 1)
        down = on_map(np.float32(cooling[..., 2]) / 255, extent, window)
        share = on_map(3 - seen.shares[2], [LAND.west, LAND.south, LAND.east, LAND.north], window)
        # The old bed inside the rim is gone. Outside it the river goes on, also where the grass beside it is singed.
        gone = eased(share, 3 - 1.16, 3 - 1.02)[..., None]
        flow = flow * (1 - gone) + STILL * gone
        # It is told a little beyond its banks, so that no edge of it stands still.
        falls = (wet * (1 - eased(down, 0.80, 0.92)) * eased(share, 3 - 1.22, 3 - 1.10))[..., None]
        pool = (wet * eased(down, 0.80, 0.92))[..., None]
        for much, told in ((falls, FALLS), (pool, POOL)):
            flow = flow * (1 - much) + told * much
        rests = eased(there * 1.5)[..., None]
        unit = 2 * window[2] / SIDE
        # Where water that falls and water that stands are both close by, it strikes.
        foot = blur(falls[..., 0], 5 / unit) * blur(pool[..., 0], 5 / unit)
        spray = SPRAY * eased(foot, 0.003, 0.074)
        air = np.dstack([beside(air[..., 0], there, unit), np.maximum(air[..., 1], spray), air[..., 2]])
        maps[name] = [flow, air, leaves * (1 - rests)]
    save_maps(maps, art_folder("changed/explosion"))
