# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.5", "opencv-python-headless==5.1.0.95", "pillow==13.0.0", "scipy==1.18.1"]
# ///
"""Puts the coast of the map into the tank in which the sea of a leap is worked out, and into its picture.

    uv run packages/world-map/tooling/kun/coast.py breach|dive

Everything comes from the map as it is published: how far the coast is from `art/sea.webp`, and the ice from the tiles
of the painting. Writes three lists of 32-bit numbers to .daoyuan/world-map/kun/<film>:

  land.f32   for each column of the tank how far the land is, in map units, below 0 on it
  coast.f32  for each pixel of the picture how near the land there is to the viewer, in map units, -1e9 on water
  ice.f32    for each pixel how much of what the painting shows is ice that its coast leaves out
"""

import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

sys.path.append(str(Path(__file__).resolve().parents[1]))
from ground import ART, NORTH, SIDE, WEST, painted

MADE = Path(__file__).resolve().parents[4] / ".daoyuan/world-map/kun"

# The map is seen from the south and from above: TILT of a step towards the viewer goes down the picture.
TILT = 0.51
RISE = (1 - TILT**2) ** 0.5
# The middle of the mortal world, and how far from it the wall of heaven stands.
HEAVEN, WALL = (740, -122), 5150
NOTHING = -1e9
# Blue, green and red, as OpenCV has them.
LUMA = np.float32([0.11, 0.59, 0.30])
SEA = np.float32([0.185, 0.108, 0.045])
MIST = np.float32([0.69, 0.64, 0.62])


def ellipse(size: int) -> np.ndarray:
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))


def blur(picture: np.ndarray, sigma: float) -> np.ndarray:
    return cv2.GaussianBlur(picture.astype(np.float32), (0, 0), sigma)


def grown(mask: np.ndarray, kernel: np.ndarray) -> np.ndarray:
    return cv2.dilate(mask.astype(np.uint8), kernel) > 0


def distance_to_coast(east: np.ndarray, north: np.ndarray) -> np.ndarray:
    """In map units, below 0 on land. The map reads the red of sea.webp in the same way (`render/shaders/water.ts`)."""
    red = np.asarray(Image.open(ART / "sea.webp"), np.float32)[..., 0] / 255
    size = red.shape[0]
    x, y = (east - WEST) / SIDE * size - 0.5, (NORTH - north) / SIDE * size - 0.5
    code = cv2.remap(red, x.astype(np.float32), y.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    out = (code - 0.12) / 0.88
    distance = np.where(out > 0, 90 * out / np.maximum(1 - out, 1e-3), 90 * (code - 0.12))
    beyond = np.hypot(east - HEAVEN[0], north - HEAVEN[1]) > WALL
    return np.where(beyond, np.maximum(distance, 1), distance)


def land_in_tank(film: dict, tank: dict) -> np.ndarray:
    west, south, east, north = film["area"]
    across, _, deep = tank["cells"]
    cell, finer = tank["cell"], 2
    x = (np.arange(across * finer) + 0.5) / finer - across / 2
    z = (np.arange(deep * finer) + 0.5) / finer - deep / 2
    x, z = np.meshgrid((west + east) / 2 + x * cell, tank["near"] + z * cell)
    dry = distance_to_coast(x, film["crossing"][1] - z * TILT) <= 0
    # What is smaller than the grid can hold is left out.
    _, islands, facts, _ = cv2.connectedComponentsWithStats(dry.astype(np.uint8), connectivity=8)
    small = facts[:, cv2.CC_STAT_AREA] * (cell / finer) ** 2 < (2.6 * cell) ** 2
    dry &= ~small[islands]
    distance = (distance_transform_edt(~dry) - distance_transform_edt(dry)) * cell / finer
    print(f"land on {100 * dry.mean():.1f} % of the tank")
    return cv2.resize(distance.astype(np.float32), (across, deep), interpolation=cv2.INTER_AREA)


def coast_in_picture(film: dict, scale: float) -> np.ndarray:
    west, south, east, north = film["area"]
    width, height = round((east - west) * scale), round((north - south) * scale)
    # Farther south than the picture goes, for land in it may have its foot there.
    beyond = int(1500 * scale)
    x = (west + east) / 2 + (np.arange(width) + 0.5 - width / 2) / scale
    y = (south + north) / 2 - (np.arange(height + beyond) + 0.5 - height / 2) / scale
    dry = distance_to_coast(*np.meshgrid(x, y)) < 0
    # The land at a spot stands about as far back as the nearest water beside it.
    far, (row, _) = distance_transform_edt(dry, return_indices=True)
    foot = y[row] - film["crossing"][1]
    depth = np.where(dry, -foot * RISE / TILT - 0.12 * far / scale, NOTHING)[:height]
    print(f"land in {100 * dry[:height].mean():.1f} % of the picture")
    return depth.astype(np.float32)


def add_ice(depth: np.ndarray, picture: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The sides of the ice hang over the coast. What is plainly paler than all the mist around it is as solid as land,
    and how much of the rest is ice is told apart from sea and mist by its colour."""
    dry = depth > NOTHING / 10
    light = picture @ LUMA
    free = (~grown(dry, np.ones((7, 7)))).astype(np.float32)
    around = blur(light * free, 16) / np.maximum(blur(free, 16), 1e-3)
    side = ~dry & grown(dry, ellipse(27)) & (light > around + 0.05) & (light > 0.17)
    side = (cv2.morphologyEx(side.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3))) > 0) & ~dry
    row, column = distance_transform_edt(~dry, return_distances=False, return_indices=True)
    depth = np.where(side, depth[row, column], depth)
    dry |= side

    wet = (~grown(dry, np.ones((9, 9)))).astype(np.float32)
    calm = blur(picture * wet[..., None], 2.5) + 0.02 * blur(picture * wet[..., None], 9)
    calm /= np.maximum(blur(wet, 2.5) + 0.02 * blur(wet, 9), 1e-4)[..., None]
    mist = np.clip(((calm - SEA) @ LUMA - 0.02) / ((MIST - SEA) @ LUMA - 0.02), 0, 0.96)[..., None]
    expected = SEA * (1 - mist) + np.maximum(calm - SEA * (1 - mist), 0) * (mist > 0)
    own = np.maximum(light, 1e-3)
    ice = np.where(dry, 0, np.clip((own - expected @ LUMA - 0.012) / own, 0, 1))
    share = (ice > 0.3).sum() / wet.sum()
    print(f"{side.sum()} pixels of ice are solid, and there is ice on {100 * share:.2f} % of the sea")
    return depth.astype(np.float32), ice.astype(np.float32)


if __name__ == "__main__":
    name = sys.argv[1]
    film = json.loads((MADE / "leap.json").read_text())["films"][name]
    common, own = (json.loads(Path(__file__).with_name(f"{file}.json").read_text()) for file in ("common", name))
    scale = common["picture"]["scale"]
    folder = MADE / name
    folder.mkdir(parents=True, exist_ok=True)
    land_in_tank(film, common["tank"] | own["tank"]).tofile(folder / "land.f32")
    depth, ice = add_ice(coast_in_picture(film, scale), painted(*film["area"], scale))
    depth.tofile(folder / "coast.f32")
    ice.tofile(folder / "ice.f32")
