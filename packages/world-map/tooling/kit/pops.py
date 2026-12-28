"""Finds what appears or vanishes in a film from one frame to the next.

**Run it after every change** (`<wonder>/pops.py`). In ten minutes it found what sheets of chosen moments had not shown
in three hours: an ear that was gone for half a second, holes in a leg, earth beside the clod that belonged there.
Whatever moves differs as well, so a place counts only as far as it differs more than just before and after, and more
than what is around it. The worst are printed, and shown side by side: before, after, and the difference.
"""

from collections.abc import Callable
from pathlib import Path

import cv2
import numpy as np

# It looks at squares of so many pixels, and shows so many of the worst.
SQUARE = 20
MOST = 8


def pops(
    name: str, picture: Callable[[int], np.ndarray], count: int, where: Callable[[int, int, int], str], out: Path
) -> None:
    """`picture` gives a frame by its number, best at half its size, and `where` says what lies at its pixel x and y in
    a frame."""
    last = picture(0)
    height, width = last.shape[:2]
    rows, columns = height // SQUARE, width // SQUARE
    differs = np.zeros((count, rows, columns), np.float32)
    for number in range(1, count):
        now = picture(number)
        by = np.abs(now - last).max(2)[: rows * SQUARE, : columns * SQUARE]
        differs[number] = by.reshape(rows, SQUARE, columns, SQUARE).mean((1, 3))
        last = now
    around = np.zeros_like(differs)
    around[1:-1] = np.maximum(differs[:-2], differs[2:])
    around = np.stack([cv2.dilate(one, np.ones((3, 3))) for one in around])
    score = differs - 1.35 * around - 2.2
    worst, shown, seen = score.reshape(count, -1).max(1), [], np.zeros(count, bool)
    for number in np.argsort(-worst):
        if worst[number] <= 0.8 or len(shown) == MOST:
            break
        if seen[max(number - 3, 0) : number + 4].any():
            continue
        seen[number] = True
        row, column = divmod(int(score[number].argmax()), columns)
        print(f"{where(number, *((2 * at + 1) * SQUARE // 2 for at in (column, row)))}: {worst[number]:.1f}")
        top, left = np.clip(row * SQUARE - 100, 0, height - 220), np.clip(column * SQUARE - 150, 0, width - 320)
        spot = np.s_[top : top + 220, left : left + 320]
        before, after = picture(number - 1)[spot], picture(number)[spot]
        shown.append(np.hstack([before, after, np.abs(before - after) * 3]))
    if shown:
        out.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(out), np.uint8(np.clip(np.vstack(shown), 0, 255)))
        print(out)
    else:
        print(f"{name}: nothing pops")
