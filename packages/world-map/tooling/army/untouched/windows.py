"""Lays the painted windows of the wide glacier into the map. After `folds.py`.

    uv run army/untouched/windows.py [WINDOW]

Each takes over where one sees least of that. A later one is painted over the land as it is by then, in which some spots
are wiped. So with the name of a window it stops there and only writes what the painter of that one is shown. Otherwise
it writes, on the pixels of the piece,

  land.png    the land, in the light of the map
  share.png   how much of it is new
"""

import sys

import cv2
import numpy as np

from folds import FLOW, LAND, SHOWN, WINDOWS, drawn, flowing, places, show, within
from kit.joining import aligned, blended, seam, toned
from kit.pictures import blur, bytes_of, disc, eased
from lobes import SNOW, drifting, lobes

WIPED, AGAIN = LAND.placed["wiped"], LAND.placed["again"]
LOBES, DRIFTS = LAND.placed["lobes"], LAND.placed["drifts"]


def sketched(name: str, picture: np.ndarray) -> np.ndarray:
    """What the painter of a window is shown: the land as it is by then, with all that was drawn there by hand."""
    if name in WIPED:
        gone = within(WIPED[name])[..., None]
        if name in LOBES:
            colours, cover = lobes(LOBES[name], picture)
            gone = gone * cover[..., None]
        else:
            colours, _ = drawn(*places())
        picture = picture * (1 - gone) + colours * gone
    if name in DRIFTS:
        snow = drifting(DRIFTS[name])[..., None]
        picture = picture * (1 - snow) + SNOW * snow
    return picture


def wanted(name: str, spot: tuple[slice, slice]) -> np.ndarray:
    """Where a window is to be new."""
    outlines = (WIPED | AGAIN).get(name, [])
    if outlines or name in DRIFTS:
        return np.uint8((within(outlines) > 0.5) | (drifting(DRIFTS.get(name, [])) > 0.25))[spot]
    source, along = flowing(*places())
    return np.uint8((along > 0.03) & (along < 0.97) & (source > 4) & (source < FLOW["folds"][-1][0]))[spot]


if __name__ == "__main__":
    until = sys.argv[1] if len(sys.argv) > 1 else None
    picture, share = LAND.was.copy(), np.zeros((LAND.height, LAND.width), np.float32)
    for name, (west, south, wide, high) in WINDOWS.items():
        # What the first one is shown is drawn by `folds.py`.
        if name != "front":
            show(name, sketched(name, picture))
        if name == until:
            sys.exit()
        shown, painted = LAND.shown(name), LAND.painting(name)
        left, top = (west - LAND.west) * LAND.scale, (LAND.north - south - high) * LAND.scale
        size = wide * LAND.scale, high * LAND.scale
        spot = np.s_[round(top) : round(top + size[1]), round(left) : round(left + size[0])]
        new_there = wanted(name, spot)
        same = cv2.resize(1 - cv2.dilate(new_there, disc(61)), SHOWN, interpolation=cv2.INTER_NEAREST) > 0
        # Nothing around what is new was to change its place.
        painted = aligned(shown, painted, same)
        finer = painted.shape[1] / size[0], painted.shape[0] / size[1]
        spot, new = LAND.drawn_on(painted, (left, top), (left + size[0], top + size[1]), finer)
        old, there = picture[spot], wanted(name, spot)
        new = toned(old, new, cv2.dilate(there, disc(61)) == 0, by_place=False)
        height, width = there.shape
        y, x = np.mgrid[0:height, 0:width].astype(np.float32)
        rim = np.minimum.reduce([x, y, width - 1 - x, height - 1 - y]) / LAND.scale
        may = (cv2.dilate(there, disc(141)) > 0) & (rim > 6)
        takes = np.clip(blur(seam(old, new, cv2.erode(there, disc(41)) > 0, ~may, 640), 4), 0, 1)
        if name == "front":
            # The sketch ended in a faint line in the mist, which the painter has kept. The old mist lies over that.
            east, north = (each[spot] for each in places())
            ends = np.array([way[-1] for way in FLOW["ways"]]).T
            takes = takes * eased(north - np.interp(east, *ends).astype(np.float32), 9, 30)
        picture[spot] = blended(old, new, takes, levels=5, soft=2.0)
        share[spot] = np.maximum(share[spot], takes)
        print(f"{name} is laid: {100 * takes.mean():.0f} % of its window", flush=True)
    picture = np.where((share > 0.003)[..., None], picture, LAND.was)
    cv2.imwrite(str(LAND.made / "land.png"), bytes_of(picture))
    cv2.imwrite(str(LAND.made / "share.png"), bytes_of(share))
