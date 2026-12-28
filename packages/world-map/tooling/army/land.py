"""The land as the fallen ice leaves it, as fine as the closest tiles. After `wall.py`, and after the tiles of the
glacier over it have been cut.

    uv run army/land.py

The painted wall takes over from the published map where one sees least of that. Only what the ice has laid bare, its
broken faces and the ruins at the foot are new. Writes it down for `map/changed.py`, which cuts it into tiles.
"""

import cv2
import numpy as np

from figures import banners
from kit.chart import chart
from kit.joining import aligned, blended, seam, toned
from kit.paths import made, original
from kit.pictures import blur, bytes_of, disc, eased, read
from map.changed import Changed
from space import FOOT, MADE, TOLD, TRACED, WALL, View
from wall import HILLS, SHOWN, window

# The piece of the map that changes, on whole pixels of level 7.
LAND = Changed("army", *TOLD["bared"], scale=10.24)
VIEW = View(LAND.west, LAND.south, LAND.east, LAND.north, LAND.scale)


def bared(view: View) -> np.ndarray:
    """What the outer ice lays bare as it falls: the wall down to where the ruins lie, and the faces beside it."""
    mask = np.zeros(view.shape, np.float32)
    for outline in (WALL["outline"], *(face["outline"] for face in WALL["faces"])):
        mask = np.maximum(mask, view.filled(outline))
    high = round(16 * view.scale)
    return cv2.dilate(mask, np.ones((high, 1)), anchor=(0, high - 1))


def new_there(view: View) -> np.ndarray:
    """Where the land has to be new: there, and where the ruins lie."""
    east, north = view.places
    foot = FOOT(east).astype(np.float32)
    ruins = (north < foot + 12) & (north > foot - 60) & (north > HILLS(east) + 1) & (east > -1034) & (east < -496)
    return np.maximum(bared(view), ruins)


def banner_there(banner: dict) -> np.ndarray:
    """How much of each spot a banner covers. It was painted where it had been drawn."""
    picture, left, top = banners()[banner["which"]].sized(round(banner["long"] * VIEW.scale))
    x, y = VIEW.on(banner["tip"])
    place = np.float32([[1, 0, x - left], [0, 1, y - top]])
    return blur(cv2.warpAffine(picture[..., 3], place, VIEW.size), 0.2 * VIEW.scale)


if __name__ == "__main__":
    whole = window("wall")
    shown = read(made(MADE / "wall-before.webp", "army/make.sh wall")).astype(np.float32) / 255
    painted = read(original("army/wall.webp")).astype(np.float32) / 255
    # Nothing but that was to change, so all else tells how the take has to be laid.
    same = cv2.resize(cv2.dilate(new_there(whole), disc(61)), SHOWN, interpolation=cv2.INTER_NEAREST) < 0.5
    painted = aligned(shown, painted, same)
    finer = painted.shape[1] / (whole.east - whole.west) / LAND.scale
    left, top = (LAND.west - whole.west) * LAND.scale, (whole.north - LAND.north) * LAND.scale
    place = np.float32([[finer, 0, left * finer + finer / 2 - 0.5], [0, finer, top * finer + finer / 2 - 0.5]])
    new = cv2.warpAffine(painted, place, VIEW.size, flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP)
    old = chart(LAND.west, LAND.south, LAND.east, LAND.north, LAND.scale).astype(np.float32) / 255
    there = new_there(VIEW)
    near = cv2.dilate(there, disc(121)) > 0.5
    new = toned(old, np.clip(new, 0, 1), ~near, by_place=False)
    y, x = np.mgrid[0 : VIEW.height, 0 : VIEW.width].astype(np.float32)
    rim = np.minimum.reduce([x, y, VIEW.width - 1 - x, VIEW.height - 1 - y]) / VIEW.scale
    may = (cv2.dilate(there, disc(301)) > 0.5) & (rim > 5)
    share = np.clip(blur(seam(old, new, cv2.erode(there, disc(41)) > 0.5, ~may, 900), 6), 0, 1)
    out = blended(old, new, share, levels=5, soft=3.0)
    for banner in TRACED["banners"]:
        lifted = (banner["lifted"] * banner_there(banner))[..., None]
        out = out * (1 + lifted * np.float32([0.22, 0.28, 1.0])) + lifted * np.float32([0, 0, 0.045])
    mask = eased(cv2.dilate(share, disc(41)) * 1.02)
    mask = np.where(mask < 0.004, 0, blur(mask, 5) * (rim > 3))
    # From afar the wall is to be dark blue ice and no black hole.
    kept = 0.62 * blur(VIEW.filled(WALL["outline"]), 5 * VIEW.scale)
    LAND.keep(bytes_of(out), bytes_of(mask), bytes_of(kept))
    cv2.imwrite(str(MADE / "land.png"), cv2.resize(bytes_of(out), None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA))
    print(f"{100 * (mask > 0).mean():.0f} % of this piece of the map is new")
