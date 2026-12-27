"""The clay model shown to the painter of the whole dragon, lit from the upper left.

    uv run dragon/studies/model.py

The outlines are those of the skeleton. This drawing also needs the order in which bones hide one another, the
shadow of each joint, the eye and the markings of the skull. Colours below are blue, green, red.
"""

import cv2
import numpy as np

from dragon import skeleton as bones
from dragon.studies.body import FOLDER
from kit.paths import original
from kit.pictures import keep, read

RIM = (48, 50, 58)
IVORY = (166, 184, 196)
NEAR = {bones.EDGE: RIM, bones.SHADED: (98, 106, 116), bones.LIT: IVORY}
FAR = {bones.EDGE: RIM, bones.SHADED: (78, 84, 92), bones.LIT: (124, 138, 150)}


class Model(bones.Clay):
    """The same tapered bones in colour, at twice the scale of the stage."""

    def __init__(self, ground: np.ndarray) -> None:
        self.picture = ground.copy()
        self.palette = FAR

    def pixels(self, points: np.ndarray | list) -> np.ndarray:
        return super().pixels(np.float64(points) * 2)

    def fill(self, points: np.ndarray | list, light: int | tuple) -> None:
        cv2.fillPoly(self.picture, [self.pixels(points)], self.palette.get(light, light), cv2.LINE_AA, 4)

    def line(self, points: list, light: tuple, width: float) -> None:
        cv2.polylines(self.picture, [self.pixels(points)], False, light, round(width * 2), cv2.LINE_AA, 4)

    def joint(self, x: float, y: float, width: float, turn: float) -> None:
        for along, across, colour, inset in (
            (0.285, 0.50, RIM, 0),
            (0.235, 0.45, (112, 122, 134), 0),
            (0.17, 0.31, (170, 188, 200), 0.05),
        ):
            middle = tuple(self.pixels([(x - width * inset, y - width * inset * 2)])[0])
            size = int(width * along * 32), int(width * across * 32)
            cv2.ellipse(self.picture, middle, size, turn, 0, 360, colour, -1, cv2.LINE_AA, 4)


def model(ground: np.ndarray) -> np.ndarray:
    clay = Model(ground)
    for rib in bones.RIBS_BEHIND:
        clay.rib(rib, 13)
    clay.palette = NEAR
    for antler in bones.FAR_ANTLER:
        clay.bone(antler)
    places, ways = bones.vertebrae()
    clay.palette = {**NEAR, bones.SHADED: (156, 174, 186)}
    for (x, y, thick), (dx, dy) in zip(places, ways, strict=True):
        clay.spike(x, y, thick, dx, dy)
    clay.palette = NEAR
    for bone in bones.HINDLEG:
        clay.bone(bone)
    for (x, y, width), (dx, dy) in zip(places, ways, strict=True):
        clay.joint(x, y, width, np.degrees(np.arctan2(dy, dx)))
    for rib in bones.RIBS:
        clay.rib(rib, 15)
    for bone in [*bones.FORELEG, *bones.NEAR_ANTLER]:
        clay.bone(bone)
    for plate, colour, width in ((bones.JAW, (122, 138, 150), 1.6), (bones.SKULL, IVORY, 1.8)):
        clay.fill(plate, colour)
        clay.line([*plate, plate[0]], RIM, width)
    cv2.ellipse(clay.picture, (3424, 1696), (48, 26), 35, 0, 360, (26, 22, 24), -1, cv2.LINE_AA)
    clay.line([(1690, 812), (1740, 836), (1776, 868), (1840, 906)], (100, 110, 120), 2.4)
    for tooth in bones.TEETH:
        clay.line(tooth, (186, 204, 214), 3.4)
    return clay.picture


if __name__ == "__main__":
    keep(model(read(original("dragon/studies/ground.webp"))), FOLDER / "model.webp")
