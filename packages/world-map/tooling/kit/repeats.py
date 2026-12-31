"""Looks for a pattern that lies side by side like tiles in what moves on the map.

    pnpm exec tsx ../testing/stage/stage.ts look map 2 4.7 8.9 1440x900x1 at=872,-2310,9
    uv run kit/repeats.py ../../../.daoyuan/world-map/stage/map-{2.00,4.70,8.90}.png

It takes pictures of one view at different moments, for what differs between them is what the shaders do and not the
painting, and lays that over itself, moved by every step there is. It prints the steps that fit best, over the whole
view and in the windows where a small lake would else be lost. Chance alone gets to 0.06 over the whole view and to 0.2
in a window, each time by another step. **A grid fits better, or by the same step wherever it is seen.** Do this at
several zooms, for a pattern may change its size with them.
"""

import sys
from itertools import combinations, product

import cv2
import numpy as np

# The side of a window, how far they lie apart, and the shortest step told from the pattern itself, in pixels.
WINDOW, APART, SHORTEST = 420, 250, 30
# How many grey values a spot has to change to count as moving, and the most that counts: sparks are no pattern.
MOVES, MOST = 0.35, 12


def moved(one: np.ndarray, other: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """What differs between two pictures, everywhere as strong, and where that is anything at all."""
    apart = np.clip(one - other, -MOST, MOST)
    apart = cv2.GaussianBlur(apart, (0, 0), 1) - cv2.GaussianBlur(apart, (0, 0), 26)
    strong = np.sqrt(cv2.GaussianBlur(apart * apart, (0, 0), 40))
    moves = (strong > MOVES).astype(np.float32)
    return apart / np.maximum(strong, MOVES) * moves, moves


def fits(field: np.ndarray, moves: np.ndarray) -> np.ndarray:
    """How well a field fits itself moved by each step, from -1 to 1, with no step in the middle."""
    size = [2 * side for side in field.shape]
    alike, shared = (np.fft.irfft2(np.abs(np.fft.rfft2(one, size)) ** 2) for one in (field, moves))
    fit = np.where(shared > field.size / 4, alike / np.maximum(shared, 1), 0)
    return np.fft.fftshift(fit / max(fit[0, 0], 1e-6)).astype(np.float32)


def best(fit: np.ndarray) -> tuple[float, int, int]:
    """By how much a step fits better than those around it, and which. Long strokes fit nearby, but in no peak."""
    down, right = np.mgrid[: fit.shape[0], : fit.shape[1]]
    down, right = down - fit.shape[0] // 2, right - fit.shape[1] // 2
    sharp = cv2.GaussianBlur(fit, (0, 0), 1.5) - cv2.GaussianBlur(fit, (0, 0), 12)
    peaks = (
        (sharp == cv2.dilate(sharp, np.ones((25, 25)))) & (np.hypot(right, down) > SHORTEST) & (down >= 0) & (fit != 0)
    )
    at = np.unravel_index(np.where(peaks, sharp, 0).argmax(), fit.shape)
    return float(sharp[at]), int(right[at]), int(down[at])


if __name__ == "__main__":
    pictures = [cv2.imread(path, cv2.IMREAD_GRAYSCALE).astype(np.float32) for path in sys.argv[1:]]
    if len(pictures) < 2:
        raise SystemExit("It takes at least two pictures of one view")
    fields = [moved(*pair) for pair in combinations(pictures, 2)]
    high, wide = pictures[0].shape
    corners = product(range(0, high - WINDOW + 1, APART), range(0, wide - WINDOW + 1, APART))
    views = {"whole": np.s_[:, :]} | {f"{x},{y}": np.s_[y : y + WINDOW, x : x + WINDOW] for y, x in corners}
    found = {
        name: best(np.mean([fits(field[view], moves[view]) for field, moves in fields], axis=0))
        for name, view in views.items()
        if np.mean([moves[view].mean() for _, moves in fields]) > 0.3
    }
    windows = sorted((name for name in found if name != "whole"), key=lambda name: -found[name][0])
    for name in [name for name in found if name == "whole"] + windows[:5]:
        fit, right, down = found[name]
        print(f"{name:>9}: {fit:.2f} at a step of {right} across and {down} down")
