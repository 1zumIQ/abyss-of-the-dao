"""Maps of how the changed land moves, for both windows of the map over the glacier. After `land.py`.

    uv run army/maps.py [FOLDER]

**Needed again whenever `art/motion/ground-g3.avif` or `ground-g4.avif` changes**, for what is not new comes from these.
Mist hung over the foot of the ice, and none hangs before what stands there now. Writes `motion/*.avif`
(`kit/windows.py`) into `art/changed/army`, or into another folder.
"""

import cv2
import numpy as np

from kit.paths import art_folder
from kit.pictures import blur, eased
from kit.windows import SIDE, STILL, before, grid, save_maps
from map.changed import Changed
from space import TOLD

if __name__ == "__main__":
    land, maps = Changed.of("army"), {}
    mask = np.asarray(land.pictures["changed-mask"]).astype(np.float32) / 255
    for name, window in TOLD["windows"].items():
        east, north = grid(window)
        coarser = 2 * window[2] / SIDE * land.scale
        x, y = (east - land.west) * land.scale - 0.5, (land.north - north) * land.scale - 0.5
        new = cv2.remap(blur(mask, coarser / 2), np.float32(x), np.float32(y), cv2.INTER_LINEAR, borderValue=0)
        rests = eased(new * 1.5)[..., None]
        flow, air, leaves = before(name)
        maps[name] = [flow * (1 - rests) + STILL * rests, air * (1 - rests), leaves * (1 - rests)]
    save_maps(maps, art_folder("changed/army"))
