"""Ash that is laid over a picture by hand: dunes below a crest, and heaps that swallow what lies in them.

It is told in pixels of the stage and worked out on a coarse grid, for all of it is soft.
"""

from collections.abc import Sequence

import numpy as np

from dragon.skeleton import smooth_line
from kit.pictures import blur, eased


def waves(shape: tuple[int, int], kinds: Sequence[tuple[float, float]]) -> np.ndarray:
    """Chance around 0, always the same: for each kind of wave how wide it is, and how much it counts."""
    out = np.zeros(shape, np.float32)
    for seed, (wide, much) in enumerate(kinds, 1):
        values = blur(np.random.default_rng(seed).random(shape).astype(np.float32), wide)
        out += ((values - values.min()) / (values.max() - values.min()) - 0.5) * much
    return out


def heap(
    x: np.ndarray, y: np.ndarray, told: list[float], uneven: np.ndarray, begins: float, fades: float
) -> np.ndarray:
    """How much of each spot a heap covers. `told` is where its middle is, how far it reaches along and across, and its
    turn in degrees. In shares of that it `begins` to thin out somewhere, and `fades` over so much."""
    east, south, along, across, turn = told
    cos, sin = np.cos(np.radians(turn)), np.sin(np.radians(turn))
    right, down = x - east, y - south
    far = np.hypot((right * cos + down * sin) / along, (-right * sin + down * cos) / across)
    return 1 - eased((far - begins + uneven) / fades)


class Ash:
    """How much ash lies on each spot of a grid, from 0 to 1. `x` and `y` say where on the stage these are.

    None of it has a smooth edge: dunes and heaps go so many times as far astray as `uneven` says. A dune `thins` out
    over so many times its depth.
    """

    def __init__(
        self, x: np.ndarray, y: np.ndarray, uneven: np.ndarray, of_dunes: float, of_heaps: float, thins: float
    ) -> None:
        self.x, self.y, self.uneven = x, y, uneven
        self.of_dunes, self.of_heaps, self.thins = of_dunes, of_heaps, thins
        self.lies = np.zeros(x.shape)

    def dune(self, crest: list[list[float]], deep: float, soft: float, fade: float) -> None:
        """What stands above the crest stays bare. That goes from west to east, and at both ends the dune fades."""
        line = smooth_line(crest)
        order = np.argsort(line[:, 0])
        top = np.interp(self.x[0], line[order, 0], line[order, 1])[None]
        below = self.y - top + self.uneven * self.of_dunes
        ends = eased((self.x - crest[0][0]) / fade) * eased((crest[-1][0] - self.x) / fade)
        dune = eased(below / soft) * (1 - eased((below - deep) / (deep * self.thins))) * ends
        self.lies = np.maximum(self.lies, dune)

    def heap(self, told: list[float]) -> None:
        """With how much of it there is behind its turn, if that is not all."""
        covers = heap(self.x, self.y, told[:5], self.uneven * self.of_heaps, 0.62, 0.42)
        self.lies = np.maximum(self.lies, (told[5] if len(told) > 5 else 1) * covers)

    def crests(self, soft: float, step: int) -> np.ndarray:
        """Above 0 along the crests, which lie in the light, and below 0 where the ash thins out."""
        height = blur(self.lies.astype(np.float32), soft)
        return np.clip(height - np.roll(height, step, 0), -1, 1)
