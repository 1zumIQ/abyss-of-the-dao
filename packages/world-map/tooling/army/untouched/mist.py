"""Fits the mist of the map to the wide glacier: no cloud rolls where the ice stands now, and powder snow drifts at its
foot.

    uv run army/untouched/mist.py [FOLDER]

It goes into the originals of the maps (`originals/map/maps/windows/<window>/mist.webp`), or as one picture for each
window into another folder, to look at it first. The value of the mist is a code, which `map/maps/README.md` tells.
"""

import sys
from pathlib import Path

import cv2
import numpy as np

from folds import LAND
from kit.facts import facts
from kit.paths import ORIGINALS, original
from kit.pictures import eased, keep, read

MIST = LAND.placed["mist"]
# From here on something hangs there. Low mist holds the paint still, from its thinnest to its densest.
HANGS, THIN, DENSE = 90, 194, 250
# So many map units from its rim a drift is as dense as it gets.
DEEP = 11


def fitted(mist: np.ndarray, window: list[float]) -> np.ndarray:
    """The mist of a window: its middle and half its width are given, in map units."""
    side, (middle_east, middle_north, half) = len(mist), window
    scale = side / (2 * half)
    # Reckoned finely, or a pixel right on a line falls to its other side.
    y, x = np.mgrid[0:side, 0:side]
    east, north = middle_east - half + (x + 0.5) / scale, middle_north + half - (y + 0.5) / scale
    west, end, top = MIST["within"]
    line = np.interp(east, *np.array(MIST["foot"], float).T)
    ice = (east > west) & (east < end) & (north > line) & (north < top)
    # What hung right at the foot goes on hanging there, thin and low.
    foot = ice & (north < line + MIST["low"]) & (mist > HANGS)
    out = np.where(foot, THIN, np.where(ice, 0, mist)).astype(np.uint8)
    for drift in MIST["drifts"]:
        spots = (np.array(drift) - [middle_east - half, middle_north + half]) * [scale, -scale] - 0.5
        inside = np.zeros_like(out)
        cv2.fillPoly(inside, [np.int32(np.round(spots))], 255)
        far = cv2.distanceTransform(inside, cv2.DIST_L2, 5) / scale
        dense = THIN + np.round((DENSE - THIN) * eased(far, 0, DEEP)).astype(np.uint8)
        # A cloud that rolls there keeps its own code, for two that are mixed mean a third thing.
        out = np.where(
            (inside > 0) & (out < HANGS), dense, np.where((inside > 0) & (out >= THIN), np.maximum(out, dense), out)
        )
    return out


if __name__ == "__main__":
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    for name in MIST["windows"]:
        mist = fitted(read(original(f"army/untouched/mist-{name}.webp"))[..., 0], facts()["windows"][name])
        path = folder / f"mist-{name}.webp" if folder else ORIGINALS / f"map/maps/windows/{name}/mist.webp"
        keep(np.dstack([mist] * 3), path)
        print(path)
