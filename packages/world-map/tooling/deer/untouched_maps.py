"""Fits the motion maps of the two wide windows to the untouched land over the deer.

    uv run packages/world-map/tooling/deer/deer.py untouched_maps BASE [FOLDER]

BASE is a folder with `wide-e10.avif` and `wide-e20.avif` **as they would be without the deer**. Whoever makes these two
anew for another reason runs this over them and then `maps.py`. Its lake is as large as it is painted, the crowns of the
trees on its ridges sway, and nothing drifts over the ridges, trees and stones that stand in the mist now. Writes the
fitted ones into `art/motion`, or into another folder. **Never fit a map twice.**
"""

import sys
from pathlib import Path

import cv2
import numpy as np
from maps import SIDE, STILL, WIDE, save, window_grid
from PIL import Image
from space import ART, PAINTINGS, blur, eased
from tiles import published

# All places here are map units. What of the land was painted for the deer: west, south, east and north, looked at with
# so many pixels in one of them; and the ground that `solid.png` covers.
PAINTED, FINE = (3799.375, 940.5, 5440.0, 2120.1875), 1.024
SOLID_WEST, SOLID_EAST, SOLID_NORTH = 3800, 3800 + 2432 / 1.44, 2060
# The shore of the lake, and where its water leaves it.
SHORE = [
    *((4740, 1110), (4752, 1120), (4775, 1126), (4800, 1131), (4834, 1133), (4872, 1130), (4906, 1122), (4946, 1108)),
    *((4944, 1101), (4928, 1105), (4912, 1094), (4895, 1080), (4878, 1064), (4862, 1056), (4838, 1055), (4816, 1066)),
    *((4796, 1084), (4768, 1090), (4746, 1098)),
]
OUTLET = 4822.0, 1050.0
# How low the blue of the flow is so many pixels from the shore.
DEEP = [128, 93, 54, 37, 30, 25, 21.6, 18.6, 16.3, 14, 12.5, 11, 10]
# The crowns of the trees at the ends of the ridges: their middle, and how far they reach.
CROWNS = [
    *(((3932, 1899), (84, 38)), ((4144, 1984), (84, 34)), ((3975, 1995), (88, 40)), ((4455, 1812), (80, 32))),
    *(((4915, 1900), (102, 40)), ((5303, 1784), (70, 28)), ((5372, 1672), (56, 30))),
]
# Stones that stand in the mist.
STONES = [
    [(4714, 1470), (4734, 1470), (4732, 1500), (4716, 1504)],
    [(4744, 1482), (4772, 1482), (4766, 1566), (4748, 1566)],
    [
        *((4790, 1500), (4814, 1500), (4812, 1590), (4840, 1594), (4838, 1608), (4780, 1608), (4780, 1590)),
        (4792, 1586),
    ],
    [(4848, 1496), (4874, 1496), (4870, 1590), (4850, 1590)],
    [(4892, 1504), (4912, 1504), (4908, 1545), (4896, 1545)],
]


def fitted(picture: np.ndarray, name: str, land: np.ndarray, solid: np.ndarray) -> np.ndarray:
    flow, air, leaves = (picture[i * SIDE : (i + 1) * SIDE].astype(np.float32) for i in range(3))
    east, north = window_grid(name, SIDE)
    unit = east[0, 1] - east[0, 0]

    def on_window(of: np.ndarray, west: float, top: float, fine: float) -> np.ndarray:
        x, y = (east - west) * fine - 0.5, (top - north) * fine - 0.5
        return cv2.remap(of, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)

    def filled(outline, soft: float = 0.0) -> np.ndarray:
        finer = 4
        points = (np.array(outline, float) - [east[0, 0], north[0, 0]]) / [unit, -unit]
        mask = np.zeros((SIDE * finer, SIDE * finer), np.uint8)
        cv2.fillPoly(mask, [np.int32((points + 0.5) * finer)], 255)
        mask = cv2.resize(mask, (SIDE, SIDE), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
        return blur(mask, soft) if soft else mask

    west, _, _, top = PAINTED
    colours = on_window(land, west, top, FINE)
    painted = on_window(np.ones(land.shape[:2], np.float32), west, top, FINE) > 0.99
    rock = on_window(blur(solid, 1.0), SOLID_WEST, SOLID_NORTH, solid.shape[1] / (SOLID_EAST - SOLID_WEST))
    stones = np.max([filled(stone, 0.6) for stone in STONES], 0)
    blue, green, red = np.moveaxis(colours, 2, 0)
    leafy = eased((green - np.maximum(red, blue * 0.92) - 0.015) / 0.07) * eased((green - 0.20) / 0.14)

    # Mist lies behind what stands in it.
    stands = np.maximum(eased((rock - 0.30) / 0.3), eased((stones - 0.2) / 0.3))
    air[..., 0] *= 1 - stands
    flow[stones > 0.35] = STILL
    # The lake, with the way that its water takes to the outlet.
    wet = filled(SHORE) > 0.5
    deep = cv2.distanceTransform(wet.astype(np.uint8), cv2.DIST_L2, 5)
    lower = np.interp(deep, range(len(DEEP)), DEEP)
    new = wet & (lower < flow[..., 2])
    to_east, to_north = OUTLET[0] - east, OUTLET[1] - north
    pace = 17 * np.clip(deep / 3, 0, 1) / (np.hypot(to_east, to_north) + 1e-3)
    for channel, value in enumerate((STILL + to_east * pace, STILL + to_north * pace, lower)):
        flow[..., channel] = np.where(new, value, flow[..., channel])
    air[..., 0] *= 1 - blur(wet.astype(np.float32), 1.0)
    # What swayed there and is rock now stands still, and the new crowns give way to the wind.
    crowns = np.zeros_like(east)
    for (x, y), (wide, high) in CROWNS:
        crowns = np.maximum(crowns, eased(1.25 - np.hypot((east - x) / wide, (north - y) / high)))
    sway = leaves[..., 0] * (1 - stands * (1 - crowns) * (1 - blur(leafy, 2)))
    leaves[..., 0] = np.where(painted, np.maximum(sway, 92 * crowns * blur(leafy, 1.6)), leaves[..., 0])
    return np.vstack([flow, air, leaves])


if __name__ == "__main__":
    base, folder = Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else ART / "motion"
    land = (published(*PAINTED, FINE) / 255).astype(np.float32)
    solid = cv2.imread(str(PAINTINGS / "solid.png"), cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255
    for name in WIDE:
        picture = np.asarray(Image.open(base / f"{name}.avif").convert("RGB"))
        save(fitted(picture, name, land, solid), folder / f"{name}.avif", quality=74, subsampling="4:4:4")
