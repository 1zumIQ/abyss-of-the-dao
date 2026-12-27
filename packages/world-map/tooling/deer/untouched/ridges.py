"""Lets two ridges of the land over the deer hint at its antlers, and makes the lake over its eye larger.

    uv run deer/untouched/ridges.py

Peaks were cut out of this very land and laid by hand along the bows of two great antlers, one behind the other, up from
the crests of the ridges. At the end of each spur stands a giant tree of this land. This is only the under-drawing, and
five painters' windows make it one with the land. Writes

  ridges.png             the ground with all of that, in the light of the map
  <window>-before.webp   what the painters are shown
"""

from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

from kit.pictures import blur, bytes_of, eased
from kit.piece import Piece

LAND = Piece("deer/untouched")
RIDGES, LAKE, WINDOWS = (LAND.placed[name] for name in ("ridges", "lake", "windows"))
WEST, SOUTH, EAST, NORTH = RIDGES["ground"]
# Pixels in a map unit.
SCALE = 2.56
# The windows as they are shown are so wide.
SHOWN = 2400


def on_ground(east: float, north: float) -> tuple[float, float]:
    return (east - WEST) * SCALE, (NORTH - north) * SCALE


def with_larger_lake(land: np.ndarray) -> np.ndarray:
    """Its banks move outwards, and all that lies farther off stays where it was."""
    y, x = np.mgrid[0 : land.shape[0], 0 : land.shape[1]] + 0.5
    east, north = np.float32(x / SCALE + WEST), np.float32(NORTH - y / SCALE)
    (middle_east, middle_north), (wide, high) = LAKE["middle"], LAKE["half"]
    far = np.hypot((east - middle_east) / wide, (north - middle_north) / high)
    nearer = 1 / (1 + (LAKE["grows"] - 1) * (1 - eased((far - 1.25) / 2.6)))
    from_x, from_y = on_ground(
        middle_east + (east - middle_east) * nearer, middle_north + (north - middle_north) * nearer
    )
    from_x, from_y = np.float32(from_x - 0.5), np.float32(from_y - 0.5)
    return cv2.remap(land, from_x, from_y, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


class Cut:
    """Something cut out of the land along an outline. It fades towards its foot."""

    def __init__(self, land: np.ndarray, outline: list, fades: float) -> None:
        points = np.array(outline, float)
        west, north = points[:, 0].min() - 6, points[:, 1].max() + 6
        self.wide, high = points[:, 0].max() + 6 - west, north - (points[:, 1].min() - 6)
        self.size = np.array([self.wide, high]) * SCALE
        x, y = on_ground(west, north)
        self.colours = land[int(y) : int(y + self.size[1]), int(x) : int(x + self.size[0])]
        inside = np.zeros(self.colours.shape[:2], np.uint8)
        cv2.fillPoly(inside, [np.int32((points - [west, north]) * [SCALE, -SCALE])], 1)
        up = 1 - np.linspace(0, 1, len(inside), dtype=np.float32)[:, None]
        self.cover = blur(inside.astype(np.float32), 2.2) * eased(up / fades)
        self.top = points[np.argmax(points[:, 1]), 0] - west

    def lay(self, onto: np.ndarray, east: float, north: float, size: float, mirrored: bool, light: float) -> None:
        """With its top at a place of the map."""
        step = -1 if mirrored else 1
        top = self.wide - self.top if mirrored else self.top
        whole = tuple(int(side) for side in self.size * size)
        colours, cover = (
            cv2.resize(values[:, ::step], whole, interpolation=cv2.INTER_AREA) for values in (self.colours, self.cover)
        )
        left, up = (round(place) for place in on_ground(east - top * size, north + 6 * size))
        spot = np.s_[up : up + whole[1], left : left + whole[0]]
        onto[spot] = onto[spot] * (1 - cover[..., None]) + colours * light * cover[..., None]


if __name__ == "__main__":
    land = LAND.seen(WEST, SOUTH, EAST, NORTH, SCALE)
    picture = with_larger_lake(land)
    peaks = [Cut(land, outline, 0.42) for outline in RIDGES["peaks"]]
    tree = Cut(land, RIDGES["tree"], 0.30)
    for spur in RIDGES["spurs"]:
        for number, (east, north, size, which, mirrored) in enumerate(spur["peaks"]):
            peaks[which].lay(picture, east, north, size, mirrored, 0.96)
            if number == 0:
                # It stands on the farthest peak, and all others stand before it.
                tree.lay(picture, *spur["tree"], 0.97)
    picture = bytes_of(picture)
    cv2.imwrite(str(LAND.made / "ridges.png"), picture)

    def show(name: str) -> None:
        west, south, wide = WINDOWS[name]
        left, top = (round(place) for place in on_ground(west, south + wide))
        window = picture[top : top + round(wide * SCALE), left : left + round(wide * SCALE)]
        window = cv2.resize(window.astype(np.float32) / 255, (SHOWN, SHOWN), interpolation=cv2.INTER_CUBIC)
        LAND.show(name, bytes_of(window))

    with ThreadPoolExecutor() as pool:
        list(pool.map(show, [name for name in WINDOWS if name != "stones"]))
    print(f"{sum(len(spur['peaks']) for spur in RIDGES['spurs'])} peaks are laid along the ridges")
