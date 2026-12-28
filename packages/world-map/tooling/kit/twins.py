"""Finds what a painter has painted twice: for every patch of the map the place that looks most like it.

    uv run kit/twins.py WEST SOUTH EAST NORTH
    uv run kit/twins.py PICTURE

**Run it over whatever has been painted anew**, for painters copy what they are shown, and with other colours beside it
nobody sees that: over a take before it is chosen, and over the map once its tiles are cut. The borders are in map
units, and in a picture places are its pixels, to the right and down. It lists the patches that are most alike, by 1 if
they are the same.
Folds of one glacier or trees of one forest are alike by up to 0.85, and whatever comes to 0.9 is a copy. Writes
`twins.jpg` to .daoyuan/world-map, where each patch is joined to its twin.
"""

import sys
from pathlib import Path

import cv2
import numpy as np

from kit.chart import chart
from kit.paths import MADE
from kit.pictures import blur, grey, read

# So many patches fit side by side into the piece, each of so many pixels. The next begins after a quarter of one.
ACROSS, PATCH = 15, 70
# A twin is so many patches away at least, for right beside it everything looks like itself, and it does not stand much
# higher or lower.
APART, HIGHER = 1.6, 1.4
# So much alike are those that are shown.
ALIKE = 0.75


def twins(picture: np.ndarray) -> np.ndarray:
    """The middle of each patch, that of its twin, and how much they are alike. All places are pixels."""
    light = grey(picture)
    # Only the forms count, and not where it is bright.
    light = light - blur(light, 0.27 * PATCH)
    height, width = light.shape
    apart, higher, half = round(APART * PATCH), round(HIGHER * PATCH), PATCH / 2
    found = []
    for y in range(0, height - PATCH, PATCH // 4):
        top, bottom = max(0, y - higher), min(height, y + PATCH + higher)
        for x in range(0, width - PATCH, PATCH // 4):
            patch = light[y : y + PATCH, x : x + PATCH]
            if patch.std() < 0.02:
                continue
            alike = cv2.matchTemplate(light[top:bottom], patch, cv2.TM_CCOEFF_NORMED)
            alike[:, max(0, x - apart) : x + apart] = -1
            _, much, _, (column, row) = cv2.minMaxLoc(alike)
            found.append((x + half, y + half, column + half, top + row + half, much))
    return np.array(found)


if __name__ == "__main__":
    if len(sys.argv) == 2:
        whole = read(Path(sys.argv[1]))[..., :3]
        scale = ACROSS * PATCH / whole.shape[1]
        size = ACROSS * PATCH, round(whole.shape[0] * scale)
        picture = np.float32(cv2.resize(whole, size, interpolation=cv2.INTER_AREA) / 255)
    else:
        west, south, east, north = map(float, sys.argv[1:])
        scale = ACROSS * PATCH / (east - west)
        picture = np.float32(chart(west, south, east, north, scale) / 255)
    found = twins(picture)
    found = found[np.argsort(-found[:, 4])]
    shown = np.uint8(picture * 255)

    def place(right: float, down: float) -> str:
        return f"{right:.0f}, {down:.0f}" if len(sys.argv) == 2 else f"E {west + right:.0f} N {north - down:.0f}"

    for x, y, column, row, much in found[found[:, 4] > ALIKE]:
        colour = (0, 0, 255) if much > 0.9 else (0, 160, 255)
        cv2.circle(shown, (int(x), int(y)), 6, colour, 2, cv2.LINE_AA)
        cv2.line(shown, (int(x), int(y)), (int(column), int(row)), colour, 1, cv2.LINE_AA)
    cv2.imwrite(str(MADE / "twins.jpg"), shown)
    for x, y, column, row, much in found[:5]:
        places = (place(one / scale, other / scale) for one, other in ((x, y), (column, row)))
        print(f"{' is like '.join(places)}: {much:.2f}")
    print(f"half of all {len(found)} patches are like another by more than {np.median(found[:, 4]):.2f}")
