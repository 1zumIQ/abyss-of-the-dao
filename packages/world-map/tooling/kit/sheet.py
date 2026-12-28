"""Lays pictures side by side on one sheet, each with its name: the takes of a painting to choose from, or moments of a
scene to compare.

    uv run kit/sheet.py [columns=3] [wide=640] [crop=X,Y,WIDTH,HEIGHT] PICTURE ...

Each is as many pixels `wide` as is said, and with `crop` only that piece of it is shown, in its own pixels. What is
transparent lies on grey. Writes `sheet.jpg` to .daoyuan/world-map.
"""

import sys
from pathlib import Path

import cv2
import numpy as np

from kit.paths import MADE
from kit.pictures import read

GREY, GAP = 200, 4


def shown(path: Path, wide: int, crop: list[int] | None) -> np.ndarray:
    picture = read(path)
    if picture.ndim == 2:
        picture = cv2.cvtColor(picture, cv2.COLOR_GRAY2BGR)
    if crop:
        x, y, width, height = crop
        picture = picture[y : y + height, x : x + width]
    if picture.shape[2] == 4:
        cover = picture[..., 3:] / 255
        picture = np.uint8(picture[..., :3] * cover + GREY * (1 - cover) + 0.5)
    height = round(picture.shape[0] * wide / picture.shape[1])
    how = cv2.INTER_AREA if wide < picture.shape[1] else cv2.INTER_CUBIC
    picture = cv2.resize(picture, (wide, height), interpolation=how)
    for ink, thickness in (((0, 0, 0), 4), ((255, 255, 255), 1)):
        cv2.putText(picture, path.stem, (8, 22), 0, 0.6, ink, thickness, cv2.LINE_AA)
    return picture


def sheet(pictures: list[np.ndarray], columns: int) -> np.ndarray:
    high, wide = max(len(picture) for picture in pictures) + GAP, pictures[0].shape[1] + GAP
    rows = -(-len(pictures) // columns)
    out = np.full((rows * high, columns * wide, 3), 255, np.uint8)
    for number, picture in enumerate(pictures):
        y, x = number // columns * high, number % columns * wide
        out[y : y + picture.shape[0], x : x + picture.shape[1]] = picture
    return out


if __name__ == "__main__":
    told = dict(word.split("=", 1) for word in sys.argv[1:] if word.startswith(("columns=", "wide=", "crop=")))
    files = [Path(word) for word in sys.argv[1:] if word.split("=", 1)[0] not in told]
    crop = [int(number) for number in told["crop"].split(",")] if "crop" in told else None
    pictures = [shown(path, int(told.get("wide", 640)), crop) for path in files]
    out = MADE / "sheet.jpg"
    out.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out), sheet(pictures, int(told.get("columns", 3))), [cv2.IMWRITE_JPEG_QUALITY, 90])
    print(out)
