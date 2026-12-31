"""Worn bones, cut out of the finished neck and back of the dragon, to be laid down elsewhere.

`placed.toml` has a rough outline around each of them. The edge itself goes along the pale bone.
"""

from typing import NamedTuple

import cv2
import numpy as np

from kit.pictures import blur
from stage import FINER, PLACED, on_piece, spot_of


class Laid(NamedTuple):
    """How a bone lies: which it is, where its middle is on the stage, its size, its turn in degrees, and whether it is
    mirrored."""

    name: str
    x: float
    y: float
    size: float
    turn: float
    mirrored: bool


def cut_out(laid: Laid, picture: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The colours of a bone out of the picture of the piece, and how much each pixel belongs to it."""
    outline = np.array(PLACED["bones"][laid.name], float)
    spot = spot_of([*(outline.min(0) - 6), *(outline.max(0) + 6)])
    colours = picture[spot]
    points = np.stack(on_piece(*outline.T), 1) - [spot[1].start, spot[0].start]
    rough = np.zeros(colours.shape[:2], np.uint8)
    cv2.fillPoly(rough, [np.int32(points)], 1)
    inside, outside = (cv2.distanceTransform(part, cv2.DIST_L2, 5) for part in (rough, 1 - rough))
    guess = np.full(rough.shape, cv2.GC_BGD, np.uint8)
    guess[outside < 7] = cv2.GC_PR_BGD
    guess[inside > 0] = cv2.GC_PR_FGD
    guess[inside > 26] = cv2.GC_FGD
    models = np.zeros((1, 65)), np.zeros((1, 65))
    cv2.grabCut(blur(colours, 2), guess, None, *models, 4, cv2.GC_INIT_WITH_MASK)
    bone = np.uint8((guess == cv2.GC_FGD) | (guess == cv2.GC_PR_FGD))
    bone = cv2.morphologyEx(bone, cv2.MORPH_CLOSE, np.ones((13, 13), np.uint8))
    bone = cv2.morphologyEx(bone, cv2.MORPH_OPEN, np.ones((7, 7), np.uint8))
    _, parts, facts, _ = cv2.connectedComponentsWithStats(bone)
    largest = parts == 1 + np.argmax(facts[1:, cv2.CC_STAT_AREA])
    colours, cover = colours.astype(np.float32) / 255, np.clip(blur(largest.astype(np.float32), 1.6) * 1.6 - 0.4, 0, 1)
    return (colours[:, ::-1], cover[:, ::-1]) if laid.mirrored else (colours, cover)


def place_of(laid: Laid, shape: tuple[int, int], window: list[float]) -> np.ndarray:
    """Takes a bone of this height and width to where it lies in a window of the piece."""
    height, width = shape
    place = cv2.getRotationMatrix2D((width / 2, height / 2), laid.turn, laid.size)
    place[:, 2] += (laid.x - window[0]) * FINER - width / 2, (laid.y - window[1]) * FINER - height / 2
    return place


def set_down(
    ground: np.ndarray, colours: np.ndarray, cover: np.ndarray, right: float, down: float, soft: float, deep: float = 1
) -> np.ndarray:
    """A bone on the ground, with its shade so many pixels to the lower right of it."""
    shade = cv2.warpAffine(cover, np.float32([[1, 0, right], [0, 1, down]]), cover.shape[::-1])
    shade = np.clip(blur(shade, soft) * deep, 0, 1) * (1 - cover)
    ground = ground * (1 - 0.50 * shade[..., None])
    return ground * (1 - cover[..., None]) + colours * cover[..., None]
