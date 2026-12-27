"""What stands before water, mist and spray, outlined as finely as it is painted. After `cutouts.py`.

    uv run map/maps/fronts.py [FOLDER]

Writes fronts/<window>.avif for the windows of the places into the package's own art, or into another folder to look at
it first: white where something is solid. The originals show the outlines of all that is painted there. What moves by
itself is taken out of them, for the map draws the outline of that where it is just now.
"""

from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

import moving
from ground import CLOSEST, WINDOWS, filled, layer, parts, there
from kit.facts import facts
from kit.paths import art_folder
from kit.pictures import bytes_of, disc, eased, grown

SIZE = facts()["outlinePixels"]
# Something smaller than so many square map units, beside a thing that was taken out, was a part of it.
CRUMB = 6


def outline(name: str) -> np.ndarray:
    solid = layer(f"fronts/{name}").astype(np.float32) / 255
    moved = np.zeros_like(solid)
    for thing, place, _ in moving.in_window(name, len(solid)):
        moving.lay(moved, thing["solid"].astype(np.float32) / 255, place)
    hole = grown(moved > 0.06, disc(15))
    if hole.any():
        solid = np.where(hole, eased(filled(solid, hole), 0.35, 0.65), solid)
        numbers, sizes = parts(solid > 0.3)
        beside = np.zeros(len(sizes), bool)
        beside[numbers[grown(hole, disc(17))]] = True
        crumbs = beside & (sizes < CRUMB * CLOSEST**2)
        crumbs[0] = False
        solid = np.where(grown(crumbs[numbers], disc(7)), 0, solid)
    how = cv2.INTER_AREA if len(solid) > SIZE else cv2.INTER_LINEAR
    return cv2.resize(solid.astype(np.float32), (SIZE, SIZE), interpolation=how)


def draw(folder: Path, name: str) -> str:
    cv2.setNumThreads(2)
    path = folder / f"{name}.avif"
    picture = Image.fromarray(bytes_of(outline(name))).convert("RGB")
    picture.save(path, quality=50, speed=2, subsampling="4:0:0", max_threads=2)
    return f"{path.name}: {path.stat().st_size // 1024} KB"


if __name__ == "__main__":
    # What is missing has to be told before anything is written.
    moving.files()
    folder = art_folder() / "fronts"
    folder.mkdir(exist_ok=True)
    with ProcessPoolExecutor(3) as workers:
        for line in workers.map(partial(draw, folder), [name for name in WINDOWS if there(f"fronts/{name}")]):
            print(line, flush=True)
