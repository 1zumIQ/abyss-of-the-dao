"""Finds the numbers that the map's code needs of the sleeping deer, and says whether it still has them. After
`resting.py`.

    uv run packages/world-map/tooling/deer/deer.py measures

These are the outline that a reader points at (`WONDERS.deer.changed` in `art/wonders.ts`), and the shores of the three
waters that are its eye (`EYES` in `art/deer.ts`).
"""

import json

import cv2
import numpy as np
from maps import eye_asleep
from space import ABOVE, CANVAS_HEIGHT, CANVAS_WIDTH, MADE, NORTH, UNIT, WEST
from surroundings import known
from tracing import TRACED

# Pixels in a map unit, for what is measured here.
FINE = 3
ANGLES = np.linspace(0, 2 * np.pi, 720, endpoint=False)


def disc(size: int) -> np.ndarray:
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))


def outline() -> list[list[int]]:
    """Generous, for it is there to be found, and without gaps between boughs."""
    cover = np.load(MADE / "resting-plain.npy")[..., 3]
    cover = cv2.resize(cover, (CANVAS_WIDTH // 2, CANVAS_HEIGHT // 2), interpolation=cv2.INTER_AREA)
    mask = cv2.morphologyEx(cv2.dilate(np.uint8(cover > 60), disc(13)), cv2.MORPH_CLOSE, disc(41))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    points = cv2.approxPolyDP(max(contours, key=cv2.contourArea), 6.5, True)[:, 0] * 2.0 + 1
    x, y = points.T
    places = np.stack([WEST + UNIT * x, NORTH - UNIT * (y - ABOVE)], 1)
    return [[round(float(v) / 10) * 10 for v in place] for place in places]


def shore(points: np.ndarray) -> dict:
    """An ellipse, and by how much the shore is farther out than that at every angle: the first six waves round it."""
    points = np.stack([WEST + UNIT * points[:, 0], NORTH - UNIT * points[:, 1]], 1)
    corner, mask = points.min(0) - 20, np.zeros((900, 1400), np.uint8)
    cv2.fillPoly(mask, [np.int32(np.round((points - corner) * FINE))], 1)
    rows, columns = np.nonzero(mask)
    inside = np.stack([columns, rows], 1) / FINE + corner
    middle = inside.mean(0)
    values, axes = np.linalg.eigh(np.cov((inside - middle).T))
    lean = (np.arctan2(axes[1, 1], axes[0, 1]) + np.pi / 2) % np.pi - np.pi / 2
    half = 2 * np.sqrt(values[::-1])
    turn = np.array([[np.cos(lean), -np.sin(lean)], [np.sin(lean), np.cos(lean)]])
    out = np.linspace(0, 1.8, 900)
    far = []
    for angle in ANGLES:
        way = middle + out[:, None] * (turn @ (np.array([np.cos(angle), np.sin(angle)]) * half))
        column, row = np.int32(np.round((way - corner) * FINE)).T
        there = (column >= 0) & (row >= 0) & (column < mask.shape[1]) & (row < mask.shape[0])
        wet = np.zeros(len(out), bool)
        wet[there] = mask[row[there], column[there]] > 0
        far.append(out[np.nonzero(wet)[0].max()])
    waves = np.fft.rfft(far) / len(far)
    mean = waves[0].real
    parts = [part for wave in waves[1:7] for part in (2 * wave.real / mean, -2 * wave.imag / mean)]
    return {
        "at": [round(float(v), 1) for v in middle],
        "half": [round(float(v * mean), 1) for v in half],
        "leans": round(float(-lean), 3),
        "shore": [round(float(v), 3) + 0.0 for v in parts],
    }


def alike(one, other) -> bool:
    if isinstance(one, dict):
        return one.keys() == other.keys() and all(alike(one[name], other[name]) for name in one)
    return np.shape(one) == np.shape(other) and np.allclose(one, other, atol=2e-3)


if __name__ == "__main__":
    asleep = eye_asleep()[::6].round(2)
    waters = {"untouched": TRACED["shore"]["untouched"], "changed": asleep, "standing": TRACED["shore"]["standing"]}
    found = {f"eyes.{name}": shore(np.array(points, float)) for name, points in waters.items()}
    found["outline"] = outline()
    has = {f"eyes.{name}": eye for name, eye in known()["eyes"].items()} | {"outline": known()["outline"]}
    for name, value in found.items():
        print(f"{name}: as the map has it" if alike(value, has[name]) else f"{name} is new: {json.dumps(value)}")
