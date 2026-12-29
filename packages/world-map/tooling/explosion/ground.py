"""The ridge under 苏灿灿: the published view restored finer, with a ledge for her to stand on, and that once more as
fine as one sees it from closest by.

    uv run python -m explosion.ground

It writes `ridge.png` and `ledge.png`, which the map lays over its own ground, to `.daoyuan/world-map/explosion`, and
`stage-before.webp`, over which the painter painted the second of them. Everything keeps the tone of the map.
"""

import subprocess

import cv2
import numpy as np

from kit.facts import facts
from kit.paths import MADE, ORIGINALS, TOOLING, original
from kit.pictures import blur, bytes_of, keep, read

EXPLOSION = facts()["explosion"]
WHOLE, CLOSE = EXPLOSION["ridge"], EXPLOSION["ledge"]
# Pixels to an 亿里 of what the map gets, and the side of the square that the painter is shown.
RIDGE, LEDGE, SHOWN = EXPLOSION["fine"]["ridge"], EXPLOSION["fine"]["ledge"], 1536


def broadly(paint: np.ndarray, wide: float) -> np.ndarray:
    """Only what is broader than so many pixels. For that an eighth of them will do."""
    size = paint.shape[1::-1]
    small = blur(cv2.resize(paint, None, fx=1 / 8, fy=1 / 8, interpolation=cv2.INTER_AREA), wide / 8)
    return cv2.resize(small, size, interpolation=cv2.INTER_CUBIC)


def light(name: str) -> np.ndarray:
    return np.float32(read(original(f"explosion/{name}"))[..., :3]) / 255


def cover(size: tuple[int, int]) -> np.ndarray:
    """How much of the ridge is laid in anew, from 0 to 1."""
    command = ["pnpm", "exec", "tsx", "kit/draw.ts", "explosion/guides/cover.svg"]
    drawn = subprocess.run(command, cwd=TOOLING, stdout=subprocess.PIPE, check=True).stdout
    shape = np.float32(cv2.imdecode(np.frombuffer(drawn, np.uint8), cv2.IMREAD_UNCHANGED)[..., 3]) / 255
    return blur(cv2.resize(shape, size, interpolation=cv2.INTER_LINEAR), size[0] / 380)


def ridge() -> np.ndarray:
    """The restored ridge in the tone of the map, with the ledge in it."""
    bed, ledge = light("bed.avif"), light("ledge.avif")
    size = bed.shape[1::-1]
    published = cv2.resize(light("before/ridge.webp"), size, interpolation=cv2.INTER_CUBIC)
    # Only what is broader than a tree counts for the tone.
    broad = size[0] / 32
    bed += broadly(published, broad) - broadly(bed, broad)
    laid = cover(size)
    # The ledge has its own tone from what lies around it, for behind it something is gone.
    rim = np.clip(broadly(laid, broad / 3) * (1 - laid) * 4, 0, 1)[..., None]
    ledge = cv2.resize(ledge, size, interpolation=cv2.INTER_AREA)
    ledge += ((bed - ledge) * rim).sum((0, 1)) / rim.sum()
    return bed + (ledge - bed) * laid[..., None]


def part(whole: np.ndarray) -> np.ndarray:
    """What of the ridge is painted once more, in its own pixels."""
    unit = whole.shape[1] / (WHOLE[2] - WHOLE[0])
    left, top = (CLOSE[0] - WHOLE[0]) * unit, (WHOLE[3] - CLOSE[3]) * unit
    wide, high = (CLOSE[2] - CLOSE[0]) * unit, (CLOSE[3] - CLOSE[1]) * unit
    return whole[round(top) : round(top + high), round(left) : round(left + wide)]


if __name__ == "__main__":
    folder = MADE / "explosion"
    folder.mkdir(parents=True, exist_ok=True)
    whole = ridge()
    size = round((WHOLE[2] - WHOLE[0]) * RIDGE), round((WHOLE[3] - WHOLE[1]) * RIDGE)
    cv2.imwrite(str(folder / "ridge.png"), bytes_of(cv2.resize(whole, size, interpolation=cv2.INTER_AREA)))
    before = part(whole)
    keep(bytes_of(cv2.resize(before, (SHOWN, SHOWN), interpolation=cv2.INTER_CUBIC)), folder / "stage-before.webp")
    if (ORIGINALS / "explosion/stage.avif").exists():
        close = light("stage.avif")
        side = close.shape[0]
        before = cv2.resize(before, (side, side), interpolation=cv2.INTER_CUBIC)
        close += broadly(before, side / 40) - broadly(close, side / 40)
        size = round((CLOSE[2] - CLOSE[0]) * LEDGE), round((CLOSE[3] - CLOSE[1]) * LEDGE)
        cv2.imwrite(str(folder / "ledge.png"), bytes_of(cv2.resize(close, size, interpolation=cv2.INTER_AREA)))
        print("ledge", *size)
