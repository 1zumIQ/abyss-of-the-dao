# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.5", "opencv-python-headless==5.1.0.95", "pillow==13.0.0"]
# ///
"""Reads the outlines of the fins off the painting of the Kun, for the simulation to move water with them.

    uv run packages/world-map/tooling/kun/fins.py

Writes fins.json: for each fin the spots of an even grid at which it is there, across and down its own picture.
"""

import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

REPOSITORY = Path(__file__).resolve().parents[4]
PAINTING = REPOSITORY / "packages/world-map/src/ui/art/wonders/kun.avif"
MADE = REPOSITORY / ".daoyuan/world-map/kun"
# Where each lies on the sheet, in the same parts of 2048 as in `render/shaders/kun.ts` (left, top, width, height), and
# how many spots across and down are looked at.
FINS = {"pectoral": ((16, 632, 916, 488), (72, 36)), "flukes": ((1072, 616, 752, 552), (64, 44))}


def spots(alpha: np.ndarray, box: tuple[int, ...], grid: tuple[int, int]) -> list[list[float]]:
    scale = alpha.shape[1] / 2048
    left, top, width, height = (int(side * scale) for side in (box[0], box[1], box[0] + box[2], box[1] + box[3]))
    there = cv2.resize(alpha[top:height, left:width], grid, interpolation=cv2.INTER_AREA) > 0.42
    across, down = grid
    return [[round((x + 0.5) / across, 4), round((y + 0.5) / down, 4)] for y, x in np.argwhere(there)]


if __name__ == "__main__":
    alpha = np.asarray(Image.open(PAINTING).convert("RGBA"), np.float32)[..., 3] / 255
    found = {name: spots(alpha, *where) for name, where in FINS.items()}
    (MADE / "fins.json").write_text(json.dumps(found))
    print(", ".join(f"{len(list_)} spots of the {name}" for name, list_ in found.items()))
