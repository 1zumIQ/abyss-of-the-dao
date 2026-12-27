"""The painted coast in the flow of a window: the waves of the close-up maps end where those of `sea.webp` do."""

import cv2
import numpy as np

from coast import open_sea
from ground import PLACE, WINDOWS, distance, parts, window_grid
from kit.chart import NORTH
from kit.facts import facts
from kit.pictures import bytes_of, disc, grown

# The flow of a window has so many pixels a side, and its shore is worked out on a picture twice as fine, which goes on
# for so many map units beyond the window.
SIZE = facts()["mapPixels"]
FINE, BEYOND = 2 * SIZE, 60
# The bay with the whirl of 归墟, 蓬莱 and the ruin, where the maps are finer than the coast was read: its middle and
# its half axes.
BAY, BAY_REACH = (5589, 20), (430, 345)
# How a window codes the way to the shore (`WINDOW_SHORE` in the map's `art/motion.ts`): what it says at the shore
# itself, and at how many map units from there it has come half of its way to 1.
AT_SHORE, HALFWAY = (facts()["shores"]["window"][told] for told in ("at", "halfway"))


def at_the_coast(name: str) -> bool:
    """The maps of the places are finer than the coast was read, and the immortal realm has no sea."""
    _, north, half = WINDOWS[name]
    return half > PLACE and north < NORTH


def from_shore(distance: np.ndarray) -> np.ndarray:
    """How strongly something is water at so many map units from the shore. A shader takes the shore to be where
    AT_SHORE lies between two pixels. So the value goes on evenly into the land, and the line that it reads is the
    painted one, however coarse the map is."""
    on_land = np.maximum(AT_SHORE + (1 - AT_SHORE) / HALFWAY * distance, 0)
    on_water = AT_SHORE + (1 - AT_SHORE) * distance / (np.maximum(distance, 0) + HALFWAY)
    return np.where(distance > 0, on_water, on_land)


def enlarged(picture: np.ndarray) -> np.ndarray:
    return cv2.resize(picture, (FINE, FINE), interpolation=cv2.INTER_LINEAR)


def shrunk(picture: np.ndarray) -> np.ndarray:
    return cv2.resize(picture.astype(np.float32), (SIZE, SIZE), interpolation=cv2.INTER_AREA)


def with_coast(flow: np.ndarray, name: str) -> np.ndarray:
    """Tells the blue of a flow anew at the open sea. Rivers, falls, whirls, lakes and lava stay as they are."""
    east, north, half = WINDOWS[name]
    scale = FINE / (2 * half)
    around = open_sea(east - half - BEYOND, north + half + BEYOND, 2 * (half + BEYOND), scale)
    rim = round(BEYOND * scale)
    inner = np.s_[rim : rim + FINE, rim : rim + FINE]
    sea = around[inner]
    if not sea.any() or sea.all():
        return flow

    before = 1 - 2 * flow[..., 2].astype(np.float32) / 255
    was = enlarged(before)
    pace = np.hypot(*((flow[..., i].astype(np.float32) - 128) / 127 for i in (0, 1)))
    runs = enlarged(grown(pace > 0.05, disc(3)).astype(np.float32)) > 0.5
    # What the map held of water beside the sea and is land goes. What lies or runs farther inland stays.
    held = (was > 0.15) & ~sea
    bodies, _ = parts(held & ~runs)
    touching = np.unique(bodies[grown(sea, disc(5)) & (bodies > 0)])
    strip = np.isin(bodies, touching[touching > 0]) & (distance(~sea) / scale < 26)
    inland = held & ~strip

    water = around.copy()
    water[inner] |= inland
    deep = (distance(water) / scale - distance(~water) / scale)[inner]
    deep -= np.sign(deep) * 0.5 / scale
    verge = (deep <= 0) & (deep > -1.3) & (was <= 0.15) & grown(sea, disc(2 * int(1.6 * scale) + 3)) | strip
    now = np.where(sea | verge & ~inland, from_shore(deep), np.where(strip, 0, was))
    x, y = window_grid(name, FINE)
    in_bay = ((x - BAY[0]) / BAY_REACH[0]) ** 2 + ((y - BAY[1]) / BAY_REACH[1]) ** 2 < 1
    stays = runs | in_bay | (was < -0.02)
    now = shrunk(np.where(stays, was, now))
    now = np.where(shrunk(stays) > 0.99, before, now)

    old = flow[..., 2]
    blue = bytes_of(0.5 - 0.5 * now)
    # A change that nobody sees is none.
    blue = np.where(np.abs(blue.astype(int) - old) <= 2, old, blue)
    if (blue != old).mean() < 0.0004:
        return flow
    return np.dstack([flow[..., :2], blue])
