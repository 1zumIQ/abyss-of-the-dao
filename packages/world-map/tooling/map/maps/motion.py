"""What moves in each window of the painting, packed into one picture. After `coast.py` and `cutouts.py`.

    uv run map/maps/motion.py [FOLDER]

Writes motion/<window>.avif into the package's own art, or into another folder to look at it first. A picture holds
three squares of 1024 pixels one under the other, and `render/shaders` reads from their red, green and blue:

  flow    the way and pace of what runs, 128 where it stands still, red to the east and green to the north. Blue is 128
          where nothing runs, higher where something else than water does, and lower on water, the farther from the
          shore
  air     how much mist hangs there, where falling water breaks into spray, and where dry sand runs or blows
  things  how far leaves give way to the wind, lamps and lit windows, and edges that can flash

The originals of a window hold each of these by itself. What is done to them here follows from elsewhere: nothing runs
under the ruin of the dragon (`ruin.py`), the shore is that of the painted coast (`shore.py`), and where something was
painted that now moves by itself, water and mist go on as if it had never been there.

**`wide-e10` and `wide-e20` do not go into the art but to .daoyuan/world-map/map/maps/motion**, for the land over the
deer has been painted anew since these were made: `over_deer.py` fits them to it.
"""

from concurrent.futures import ProcessPoolExecutor
from functools import cache, partial
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

import moving
import ruin
from coast import whole_coast
from ground import CLOSEST, MADE, WINDOWS, colours, layer, there
from kit.facts import facts
from kit.paths import art_folder
from kit.pictures import blur, carried_on, disc
from shore import at_the_coast, with_coast

SIZE = facts()["mapPixels"]
AIR, THINGS = ("mist", "spray", "sand"), ("sway", "lamp", "shine")
# The windows whose land the deer has changed.
OF_THE_DEER = [name for name in WINDOWS if name in facts()["deer"]["windows"]]
# A window fades into those under it within so much of its width. There, and a little farther in, it says what they say.
EDGE = facts()["windowEdge"]
RIM = EDGE + 0.01
# Where the maps of the windows of the deer wait to be fitted to its land.
APART = MADE / "motion"
# How much of a pixel has to have moved away to be filled, how much to be no source for that, and how much of it has to
# be falling water to stay as it is.
MOVED, BESIDE, FALLS = 61 / 255, 21 / 255, 0.4


def flow_of(name: str) -> np.ndarray:
    flow = ruin.held_still(colours(f"windows/{name}/flow"), name)
    if at_the_coast(name):
        flow = with_coast(flow, name)
    if there(f"windows/{name}/way"):
        # The way of dry sand and of steam. Where they run nothing else does.
        way = cv2.resize(colours(f"windows/{name}/way"), (SIZE, SIZE), interpolation=cv2.INTER_NEAREST)
        runs = np.hypot(way[..., 0] - 128.0, way[..., 1] - 128.0) > 40
        flow = np.where(runs[..., None], way, flow)
    return flow


@cache
def mist_of(name: str) -> np.ndarray:
    return ruin.cleared(layer(f"windows/{name}/mist"), name)


def fitted(picture: np.ndarray) -> np.ndarray:
    return cv2.resize(picture, (SIZE, SIZE), interpolation=cv2.INTER_AREA)


def rimmed(mist: np.ndarray, name: str) -> np.ndarray:
    """The value of the mist is a code, and two codes that are mixed mean a third thing. So where a window fades into
    those under it, it says what they say."""
    at = (np.arange(SIZE) + 0.5) / SIZE
    own_east, own_north, own_half = WINDOWS[name]
    east, north = own_east - own_half + 2 * own_half * at, own_north + own_half - 2 * own_half * at
    east, north = np.float32(np.meshgrid(east, north))
    gap = np.minimum(at, 1 - at)
    outer = np.minimum.outer(gap, gap) < RIM
    out = mist.copy()
    coarse_to_fine = sorted(WINDOWS, key=lambda window: -WINDOWS[window][2])
    for other in coarse_to_fine[: coarse_to_fine.index(name)]:
        middle_east, middle_north, half = WINDOWS[other]
        x, y = (east - middle_east + half) / (2 * half), (middle_north + half - north) / (2 * half)
        inside = outer & (np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y)) > EDGE)
        if inside.any():
            under, size = mist_of(other), len(mist_of(other))
            says = cv2.remap(under, x * size - 0.5, y * size - 0.5, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            out = np.where(inside, says, out)
    return np.where(outer, out, mist)


# ---- Under what moves by itself


def vacated(name: str) -> tuple[np.ndarray, np.ndarray]:
    """Where in a window something was painted that now moves by itself; and where nothing may be taken from to fill
    that, which are its rim and the water that falls from it: that keeps its own current, which goes no farther."""
    moved, falls = np.zeros((2, SIZE, SIZE), np.float32)
    for thing, place, finer in moving.in_window(name, SIZE):
        around = cv2.dilate(thing["moves"], disc(2 * round(0.9 * CLOSEST) + 1))
        moving.lay(moved, blur(around.astype(np.float32), 0.35 / finer), place)
        moving.lay(falls, blur(thing["falls"].astype(np.float32), 0.35 / finer), place)
    return (moved >= MOVED) & (falls <= FALLS), (moved >= BESIDE) | (falls > FALLS)


def packed(name: str) -> np.ndarray:
    own = {}
    for kind in AIR + THINGS:
        path = f"windows/{name}/{kind}"
        own[kind] = fitted(layer(path)) if there(path) else np.zeros((SIZE, SIZE), np.uint8)
    own["mist"] = rimmed(fitted(mist_of(name)), name)
    flow, air, things = flow_of(name), np.dstack([own[n] for n in AIR]), np.dstack([own[n] for n in THINGS])
    gone, strange = vacated(name)
    if gone.any():
        flow, air = (
            np.where(gone[..., None], carried_on(picture.astype(np.float32), ~strange, (2, 5, 12, 30, 80)), picture)
            for picture in (flow, air)
        )
    return np.vstack([flow, air, things]).astype(np.uint8)


def save(picture: np.ndarray, path: Path) -> str:
    # One thread alone would give another file than several.
    Image.fromarray(picture).save(path, quality=74, speed=4, subsampling="4:4:4", max_threads=2)
    return f"{path.name}: {path.stat().st_size // 1024} KB"


def pack(folder: Path, name: str) -> str:
    cv2.setNumThreads(2)
    return save(packed(name), (APART if name in OF_THE_DEER else folder) / f"{name}.avif")


if __name__ == "__main__":
    # What is missing has to be told before anything is written.
    whole_coast()
    moving.files()
    folder = art_folder() / "motion"
    for place in (folder, APART):
        place.mkdir(exist_ok=True)
    with ProcessPoolExecutor(3) as workers:
        for line in workers.map(partial(pack, folder), WINDOWS):
            print(line, flush=True)
