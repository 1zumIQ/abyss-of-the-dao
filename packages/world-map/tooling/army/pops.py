"""Finds what appears or vanishes in the film of the collapse from one frame to the next. After `frames.py`, and before
the snow.

    uv run army/pops.py

What it finds is shown in `pops.jpg` (`kit/pops.py`).
"""

import cv2
import numpy as np

from blocks import Blocks
from kit.paths import made
from kit.pops import pops
from look import lands
from space import FILM, FILM_SCALE, FILMED, MADE, View

if __name__ == "__main__":
    view, half = View(*FILM, FILM_SCALE), View(*FILM, FILM_SCALE / 2)
    pictures = np.memmap(made(MADE / "fall/body.rgba8", "army/make.sh fall"), np.uint8, "r").reshape(-1, *view.shape, 4)
    blocks, (before, after) = Blocks(half), lands(half)

    def picture(number: int) -> np.ndarray:
        """It lies over the land of which it is a piece, and what it takes over of that may not be seen to change."""
        body = cv2.resize(pictures[number], half.size, interpolation=cv2.INTER_AREA).astype(np.float32)
        body *= blocks.free[..., None]
        land = np.where((blocks.since <= FILMED[0] + number / 30)[..., None], after, before) * 255
        return body[..., 2::-1] + land * (1 - body[..., 3:] / 255)

    def where(number: int, x: int, y: int) -> str:
        east, north = half.west + x / half.scale, half.north - y / half.scale
        return f"{FILMED[0] + number / 30:.2f} s after the press at E {east:.0f} N {north:.0f}"

    # Later nothing is left of it but snow.
    pops("fall", picture, 215, where, MADE / "pops.jpg")
