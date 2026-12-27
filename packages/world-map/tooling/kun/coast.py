"""Finds where the land of the map hides the water of a film.

    uv run kun/coast.py breach|dive

Everything comes from the map as it is published: how far the coast is from `art/sea.webp`, and the ice from the tiles
of the painting. Writes coast.f32 to .daoyuan/world-map/kun/<film>: for each pixel of the ground on which the film lies
how near the land there is to the viewer, in map units, -1e9 on water.
"""

import sys

import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

from kit.chart import MIDDLE, NORTH, SIDE, WEST, chart
from kit.facts import facts
from kit.paths import ART, MADE
from kit.pictures import blur, disc, grown

# How much of a step towards the viewer goes down the picture, and how much of one upwards goes up.
TILT, RISE = facts()["kun"]["tilt"], facts()["kun"]["rise"]
# What the red of sea.webp says at the coast, and how far out on the water it has come half of the way from there to 1.
COAST, HALFWAY = facts()["shores"]["sea"]["at"], facts()["shores"]["sea"]["halfway"]
# So far from the middle of the mortal world the wall of heaven begins.
WALL = facts()["scroll"]["wall"]
NOTHING = -1e9
# Pixels to a map unit. `landOf` in `water/artist.ts` tells from the length of the file how wide the picture is.
FINELY = 0.857142857
# How much blue, green and red count for how bright the ice is. With the weights of the kit, which have one digit more,
# a few of its pixels would change sides, and the films with them.
LUMA = np.float32([0.11, 0.59, 0.30])


def distance_to_coast(east: np.ndarray, north: np.ndarray) -> np.ndarray:
    """In map units, below 0 on land. The map reads that red in the same way (`render/shaders/water.ts`)."""
    red = np.asarray(Image.open(ART / "sea.webp"), np.float32)[..., 0] / 255
    size = red.shape[0]
    x, y = (east - WEST) / SIDE * size - 0.5, (NORTH - north) / SIDE * size - 0.5
    code = cv2.remap(red, x.astype(np.float32), y.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    out = (code - COAST) / (1 - COAST)
    distance = np.where(out > 0, HALFWAY * out / np.maximum(1 - out, 1e-3), HALFWAY * (code - COAST))
    beyond = np.hypot(east - MIDDLE[0], north - MIDDLE[1]) > WALL
    return np.where(beyond, np.maximum(distance, 1), distance)


def coast_in_picture(area: list[float], crossing: list[float], scale: float) -> np.ndarray:
    west, south, east, north = area
    width, height = round((east - west) * scale), round((north - south) * scale)
    # Farther south than the picture goes, for land in it may have its foot there.
    beyond = int(1500 * scale)
    x = (west + east) / 2 + (np.arange(width) + 0.5 - width / 2) / scale
    y = (south + north) / 2 - (np.arange(height + beyond) + 0.5 - height / 2) / scale
    dry = distance_to_coast(*np.meshgrid(x, y)) < 0
    # The land at a spot stands about as far back as the nearest water beside it.
    far, (row, _) = distance_transform_edt(dry, return_indices=True)
    foot = y[row] - crossing[1]
    depth = np.where(dry, -foot * RISE / TILT - 0.12 * far / scale, NOTHING)[:height]
    print(f"land in {100 * dry[:height].mean():.1f} % of the picture")
    return depth.astype(np.float32)


def add_ice(depth: np.ndarray, picture: np.ndarray) -> np.ndarray:
    """The sides of the ice hang over the coast. What is plainly paler than all the mist around it is as solid as
    land."""
    dry = depth > NOTHING / 10
    light = picture @ LUMA
    free = (~grown(dry, np.ones((7, 7)))).astype(np.float32)
    around = blur(light * free, 16) / np.maximum(blur(free, 16), 1e-3)
    side = ~dry & grown(dry, disc(27)) & (light > around + 0.05) & (light > 0.17)
    side = (cv2.morphologyEx(side.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3))) > 0) & ~dry
    row, column = distance_transform_edt(~dry, return_distances=False, return_indices=True)
    print(f"{side.sum()} pixels of ice are solid")
    return np.where(side, depth[row, column], depth).astype(np.float32)


if __name__ == "__main__":
    name = sys.argv[1]
    area, crossing = facts()["films"][f"kun-{name}"]["area"], facts()["kun"]["crossings"][f"kun-{name}"]
    folder = MADE / "kun" / name
    folder.mkdir(parents=True, exist_ok=True)
    add_ice(coast_in_picture(area, crossing, FINELY), chart(*area, FINELY) / 255).tofile(folder / "coast.f32")
