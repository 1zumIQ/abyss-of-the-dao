"""Fits the maps of the two wide windows over the deer to the land there, which was painted anew after they were made
(`deer/untouched`). After `motion.py`.

    uv run map/maps/over_deer.py [FOLDER]

`motion.py` leaves both in .daoyuan/world-map/map/maps/motion, as they belong to the land before. Here the lake gets as
large as it is painted now, the crowns of the trees on the ridges sway, and nothing drifts over the ridges, trees and
stones that stand in the mist. Writes motion/<window>.avif into the package's own art, or into another folder to look at
it first.

The maps of the land that the deer leaves behind start from these two (`deer/maps.py`).
"""

import cv2
import numpy as np
from PIL import Image

from ground import distance, layer, window_grid
from kit.chart import chart
from kit.paths import art_folder, made
from kit.pictures import blur, eased
from kit.piece import Piece
from motion import APART, OF_THE_DEER, SIZE, save

# The piece of the map that was painted anew, looked at with so many pixels in a map unit.
LAND, FINE = Piece("deer/untouched"), 1.024
# The original `solid` says what of it stands in its mist: the west and the north of its corner, and its pixels in a map
# unit.
SOLID = 3800, 2060, 0.72
# The shore of the lake, and where its water leaves it. All places are map units.
SHORE = [
    *((4740, 1110), (4752, 1120), (4775, 1126), (4800, 1131), (4834, 1133), (4872, 1130), (4906, 1122), (4946, 1108)),
    *((4944, 1101), (4928, 1105), (4912, 1094), (4895, 1080), (4878, 1064), (4862, 1056), (4838, 1055), (4816, 1066)),
    *((4796, 1084), (4768, 1090), (4746, 1098)),
]
OUTLET = 4822.0, 1050.0
# A flow that stands still, and how low its blue is so many pixels from the shore.
STILL = 128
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
    flow, air, leaves = (part.astype(np.float32) for part in np.split(picture, 3))
    east, north = window_grid(name, SIZE)
    unit = east[0, 1] - east[0, 0]

    def on_window(of: np.ndarray, west: float, top: float, fine: float) -> np.ndarray:
        x, y = (east - west) * fine - 0.5, (top - north) * fine - 0.5
        return cv2.remap(of, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)

    def within(outline: list[tuple[float, float]], soft: float = 0.0) -> np.ndarray:
        finer = 4
        points = (np.array(outline, float) - [east[0, 0], north[0, 0]]) / [unit, -unit]
        mask = np.zeros((SIZE * finer, SIZE * finer), np.uint8)
        cv2.fillPoly(mask, [np.int32((points + 0.5) * finer)], 255)
        mask = cv2.resize(mask, (SIZE, SIZE), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
        return blur(mask, soft) if soft else mask

    corner = LAND.west, LAND.north
    colours = on_window(land, *corner, FINE)
    painted = on_window(np.ones(land.shape[:2], np.float32), *corner, FINE) > 0.99
    rock = on_window(blur(solid, 1.0), *SOLID)
    stones = np.max([within(stone, 0.6) for stone in STONES], 0)
    blue, green, red = np.moveaxis(colours, 2, 0)
    leafy = eased((green - np.maximum(red, blue * 0.92) - 0.015) / 0.07) * eased((green - 0.20) / 0.14)

    # Mist lies behind what stands in it.
    stands = np.maximum(eased((rock - 0.30) / 0.3), eased((stones - 0.2) / 0.3))
    air[..., 0] *= 1 - stands
    flow[stones > 0.35] = STILL
    # The lake, with the way that its water takes to the outlet.
    wet = within(SHORE) > 0.5
    deep = distance(wet)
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
    return np.uint8(np.clip(np.vstack([flow, air, leaves]) + 0.5, 0, 255))


if __name__ == "__main__":
    before = [made(APART / f"{name}.avif", "uv run map/maps/motion.py") for name in OF_THE_DEER]
    folder = art_folder() / "motion"
    folder.mkdir(exist_ok=True)
    land = (chart(LAND.west, LAND.south, LAND.east, LAND.north, FINE) / 255).astype(np.float32)
    solid = layer("solid").astype(np.float32) / 255
    for path in before:
        picture = np.asarray(Image.open(path).convert("RGB"))
        print(save(fitted(picture, path.stem, land, solid), folder / path.name))
