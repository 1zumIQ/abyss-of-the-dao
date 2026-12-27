"""Perlin's noise, in which nothing comes round again. It bent the coasts and the borders of the map before anything was
painted, and gives the wanderer its bank of mist.
"""

import numpy as np


def swell(x: np.ndarray, y: np.ndarray, seed: int) -> np.ndarray:
    """Every corner of a grid has a slope that chance gave it, and between them it goes over from one to the next."""
    column, row = np.floor(x), np.floor(y)
    right, down = x - column, y - row
    column, row = column.astype(np.int64), row.astype(np.int64)

    def slope(i: int, j: int) -> np.ndarray:
        chance = ((column + i) * 374761393 + (row + j) * 668265263 + seed * 2147483647) & 0xFFFFFFFF
        chance = ((chance ^ (chance >> 13)) * 1274126177) & 0xFFFFFFFF
        angle = (chance ^ (chance >> 16)) * (2 * np.pi / 2**32)
        return np.cos(angle) * (right - i) + np.sin(angle) * (down - j)

    across, along = (t * t * t * (t * (t * 6 - 15) + 10) for t in (right, down))
    above = slope(0, 0) + (slope(1, 0) - slope(0, 0)) * across
    below = slope(0, 1) + (slope(1, 1) - slope(0, 1)) * across
    return (above + (below - above) * along) * 1.5


def billows(x: np.ndarray, y: np.ndarray, wide: float, finer: int, seed: int) -> np.ndarray:
    """Swells so wide, with others on them that are half as strong and half as wide each time, so many in all."""
    x, y = x / wide, y / wide
    total = np.zeros(x.shape)
    for step in range(finer):
        total += 0.5**step * swell(x, y, seed + step * 17)
        x, y = x * 2.03 + 13.7, y * 2.03 - 7.3
    return (total / (2 - 0.5 ** (finer - 1))).astype(np.float32)
