"""Finds what appears or vanishes in the sea of the Kun from one picture to the next. After `water/bake.ts`.

    uv run kun/pops.py breach|dive

**Run it after every change**, it takes a second. Whatever moves differs as well, so a place counts only as far as it
differs more than just before and after, and more than what is around it. The worst are printed, and shown in
.daoyuan/world-map/kun/<film>/pops.jpg: before, after, and the difference. The feet of walls that begin to fall are
among them every time, and nobody sees that.
"""

import sys
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

from films import sheet_of
from kit.facts import facts
from kit.films import Film
from kit.paths import MADE

# It looks at a quarter of the size, at squares of so many pixels, and shows so much around the worst of them.
SMALLER, SQUARE = 4, 10
WIDE, HIGH = 160, 120
MOST = 8


def colours(film: Film, name: str, number: int) -> np.ndarray:
    """The part of a sheet that holds the colours, blue, green and red."""
    left, top, wide, high = facts()["sheets"]["water"]["colour"]
    width, height = film.size
    part = sheet_of(film, name, number)[round(top * height) : round((top + high) * height)]
    part = part[:, round(left * width) : round((left + wide) * width)]
    size = part.shape[1] // SMALLER, part.shape[0] // SMALLER
    return cv2.resize(part, size, interpolation=cv2.INTER_AREA).astype(np.float32)


if __name__ == "__main__":
    name = sys.argv[1]
    film = Film(f"kun-{name}")
    with ThreadPoolExecutor() as pool:
        pictures = np.stack(list(pool.map(lambda number: colours(film, name, number), range(film.frames))))
    rows, columns = pictures.shape[1] // SQUARE, pictures.shape[2] // SQUARE
    differs = np.abs(np.diff(pictures, axis=0)).max(3)[:, : rows * SQUARE, : columns * SQUARE]
    differs = differs.reshape(-1, rows, SQUARE, columns, SQUARE).mean((2, 4))
    around = np.zeros_like(differs)
    around[1:-1] = np.maximum(differs[:-2], differs[2:])
    around = np.stack([cv2.dilate(one, np.ones((3, 3))) for one in around])
    score = differs - 1.4 * around - 4

    begins, shown = facts()["kun"]["begins"][f"kun-{name}"], []
    for _ in range(MOST):
        number, row, column = np.unravel_index(score.argmax(), score.shape)
        if score[number, row, column] <= 0:
            break
        time = begins + number / facts()["framesASecond"]
        print(f"{score[number, row, column]:5.1f} after picture {number}, {time:.2f} seconds after the press")
        y = np.clip(row * SQUARE - HIGH // 2, 0, pictures.shape[1] - HIGH)
        x = np.clip(column * SQUARE - WIDE // 2, 0, pictures.shape[2] - WIDE)
        before, after = pictures[number : number + 2, y : y + HIGH, x : x + WIDE]
        shown.append(np.hstack([before, after, np.abs(after - before) * 3]))
        score[max(0, number - 1) : number + 2, max(0, row - 4) : row + 5, max(0, column - 4) : column + 5] = -np.inf
    if shown:
        sheet = np.clip(np.vstack(shown), 0, 255).astype(np.uint8)
        path = MADE / f"kun/{name}/pops.jpg"
        cv2.imwrite(str(path), cv2.resize(sheet, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC))
        print(path)
