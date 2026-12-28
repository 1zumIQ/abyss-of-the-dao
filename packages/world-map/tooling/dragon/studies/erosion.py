"""The gaps in the first drawing of the ruin, placed along the skeleton before the painters saw it."""

import cv2
import numpy as np

from dragon import skeleton


def missing() -> np.ndarray:
    """Where lava, weather and ash have taken whole stretches of bone back into the land."""
    mask = np.zeros((skeleton.HEIGHT, skeleton.WIDTH), np.uint8)
    path = skeleton.vertebrae(0.1)[0]

    def spine(begin: tuple, end: tuple, spread: float = 1.5) -> None:
        i, j = sorted(np.argmin(np.hypot(path[:, 0] - x, path[:, 1] - y)) for x, y in (begin, end))
        line = path[i : j + 1]
        way = np.gradient(line[:, :2], axis=0)
        way /= np.maximum(np.hypot(*way.T), 1e-6)[:, None]
        across = np.stack([-way[:, 1], way[:, 0]], 1)
        half = line[:, 2:3] * spread / 2 + 8
        edge = np.vstack([line[:, :2] + across * half, (line[:, :2] - across * (half + line[:, 2:3] * 0.7))[::-1]])
        fray = np.random.default_rng(begin[0]).normal(0, 1.5, edge.shape)
        cv2.fillPoly(mask, [np.int32(edge + fray)], 1)

    def cut(points: list, first: float, last: float, radius: int) -> None:
        line = skeleton.smooth_line(points)
        for x, y in line[int(len(line) * first) : int(len(line) * last), :2]:
            cv2.circle(mask, (int(x), int(y)), radius, 1, -1)

    for start, end in (
        ((168, 716), (212, 676)),
        ((186, 556), (150, 502)),
        ((137, 440), (150, 378)),
        ((236, 297), (316, 271)),
        ((446, 256), (500, 254)),
        ((574, 256), (640, 262)),
        ((738, 274), (762, 279)),
    ):
        spine(start, end)
    spine((1434, 714), (1486, 734), 1.3)
    for index, low, high in (
        (1, 0.52, 0.92),
        (3, 0.34, 0.80),
        (5, 0.64, 1),
        (7, 0, 0.52),
        (9, 0.12, 1),
        (11, 0.45, 0.95),
    ):
        cut(skeleton.RIBS[index], low, high, 11)
    cut(skeleton.RIBS_BEHIND[0], 0.42, 1, 16)
    cut(skeleton.RIBS_BEHIND[1], 0.35, 1, 14)
    antlers = [*skeleton.FAR_ANTLER, *skeleton.NEAR_ANTLER]
    for index, low, high in (
        (0, 0.52, 1),
        (1, 0, 1),
        (2, 0.3, 1),
        (3, 0.8, 1),
        (8, 0.25, 1),
        (7, 0.55, 1),
        (4, 0.7, 1),
    ):
        cut(antlers[index], low, high, 15)
    for at, size in (((1322, 806), (15, 24)), ((800, 366), (20, 22)), ((842, 384), (22, 26)), ((1424, 838), (22, 26))):
        cv2.ellipse(mask, at, size, 0, 0, 360, 1, -1)
    return mask
