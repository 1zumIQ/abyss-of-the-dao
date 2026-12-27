"""The piece of the painting that a wonder changes: the land there as it was before, what the painters are shown of it,
and what is new on every level. `map/levels.py` puts that into the painting.
"""

import math
import tomllib
from collections.abc import Iterator
from functools import cached_property

import cv2
import numpy as np

from kit.chart import NORTH, WEST
from kit.painting import FADES, SEA_SCALE, View, graded, open_sea, scale_of, ungraded
from kit.paths import MADE, TOOLING, original
from kit.pictures import blur, bytes_of, disc, eased, read

Spot = tuple[slice, slice]
# Level 6 is the finest on which anything of a wonder was painted.
FINEST = 6


class Piece:
    """The piece of the map that a wonder changes, on the pixels of level 6.

    `placed.toml` says where it lies, on borders between pixels of level 3, so that every level has whole ones there.
    Its originals `land-3` and `land-4` are the painting on these levels as it was before, and a little of what is
    around. Nothing had been painted there that is closer than that.
    """

    def __init__(self, folder: str) -> None:
        self.folder, self.made = folder, MADE / folder
        self.made.mkdir(parents=True, exist_ok=True)
        self.placed = tomllib.loads((TOOLING / folder / "placed.toml").read_text())
        self.west, self.south, self.east, self.north = self.placed["piece"]
        self.scale = scale_of(FINEST)
        self.width = round((self.east - self.west) * self.scale)
        self.height = round((self.north - self.south) * self.scale)

    def painting(self, name: str) -> np.ndarray:
        """An original, from 0 to 1."""
        return read(original(f"{self.folder}/{name}.webp")).astype(np.float32) / 255

    def show(self, name: str, picture: np.ndarray) -> None:
        """Keeps the bytes that the painter of `name` is shown, without any loss."""
        cv2.imwrite(str(self.made / f"{name}-before.webp"), picture, [cv2.IMWRITE_WEBP_QUALITY, 101])

    def shown(self, name: str) -> np.ndarray:
        return read(self.made / f"{name}-before.webp").astype(np.float32) / 255

    @cached_property
    def lands(self) -> dict[int, np.ndarray]:
        return {level: self.painting(f"land-{level}") for level in (3, 4)}

    def rim(self, level: int) -> int:
        """So many pixels around the piece an original of the land shows as well."""
        return (self.lands[level].shape[1] - round((self.east - self.west) * scale_of(level))) // 2

    def before(self, west: float, south: float, east: float, north: float, scale: float) -> np.ndarray:
        """The painting as it was, like `painting` in `kit/painting.py`."""
        view = View(west, south, east, north, scale)

        def drawn(level: int, land: np.ndarray, beyond: int) -> np.ndarray:
            own, rim = scale_of(level), self.rim(level)
            left, top = round((self.west - WEST) * own) - rim, round((NORTH - self.north) * own) - rim
            # It is cut out just as `View` does that, and then it is the same to the last digit.
            x0, y0, x1, y1 = view.around(level, beyond)
            land = land[y0 - top : y1 - top, x0 - left : x1 - left]
            return np.clip(view.drawn(land, own, x0, y0, cv2.BORDER_REPLICATE, cv2.INTER_CUBIC), 0, 1)

        # The fourth number is how much of the level shows, which is all of it but over the open sea.
        near = np.dstack([self.lands[4], np.ones(self.lands[4].shape[:2], np.float32)])
        wet = view.drawn(open_sea(), SEA_SCALE, 0, 0, cv2.BORDER_CONSTANT, cv2.INTER_LINEAR)
        near = drawn(4, near, FADES[4] + 30) * (1 - np.clip(wet, 0, 1))[..., None]
        return np.clip(drawn(3, self.lands[3], 8) * (1 - near[..., 3:]) + near[..., :3], 0, 1)

    def seen(self, west: float, south: float, east: float, north: float, scale: float) -> np.ndarray:
        """The same in the light of the map, in which all painters are shown it."""
        return graded(self.before(west, south, east, north, scale))

    @cached_property
    def was(self) -> np.ndarray:
        """All of the piece as it was, in the light of the map."""
        return self.seen(self.west, self.south, self.east, self.north, self.scale)

    def drawn_on(
        self, painted: np.ndarray, corner: tuple[float, float], end: tuple[float, float], finer: tuple[float, float]
    ) -> tuple[Spot, np.ndarray]:
        """A painted window on the pixels of the piece: the spot that it covers, and what it shows there. It goes from
        its north-western corner to its end, and has so many pixels for one of these."""
        x0, y0 = (max(0, math.ceil(at) + 2) for at in corner)
        x1, y1 = (min(whole, int(at) - 2) for whole, at in zip((self.width, self.height), end, strict=True))
        place = np.float32(
            [
                [finer[0], 0, (x0 - corner[0]) * finer[0] + finer[0] / 2 - 0.5],
                [0, finer[1], (y0 - corner[1]) * finer[1] + finer[1] / 2 - 0.5],
            ]
        )
        # A trace softer before it gets smaller, so that nothing glitters.
        soft, how = blur(painted, 0.42 * finer[0]), cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP
        drawn = cv2.warpAffine(soft, place, (x1 - x0, y1 - y0), flags=how, borderMode=cv2.BORDER_REPLICATE)
        return np.s_[y0:y1, x0:x1], drawn

    def levels(self, new: np.ndarray, share: np.ndarray) -> Iterator[tuple[int, int, int, np.ndarray]]:
        """The painting with what is new on every level: which level that is, on which of its pixels the picture begins
        to the east and to the south, and blue, green, red and 255 where it has paint, as bytes. `new` is the piece in
        the light of the map, and `share` how much of that counts."""
        old, new, share = (picture.astype(np.float32) / 255 for picture in (bytes_of(self.was), new, share))
        # Only the difference is added to the painting, so all else stays as it was painted.
        change = (ungraded(new) - ungraded(old)) * eased(share * 1.02)[..., None]
        changed = (share > 0.004).astype(np.float32)
        for level in range(3, FINEST + 1):
            own = scale_of(level)
            size = round((self.east - self.west) * own), round((self.north - self.south) * own)
            more, where = (cv2.resize(picture, size, interpolation=cv2.INTER_AREA) for picture in (change, changed))
            if level in self.lands:
                rim, inner = 0, self.rim(level)
                land, painted = self.lands[level][inner:-inner, inner:-inner], np.ones(size[::-1], bool)
            else:
                # Its paint goes on around that for as far as it takes to fade out over the coarser one.
                rim = FADES[level] + 12
                painted = cv2.dilate(np.pad(np.uint8(where > 0), rim), disc(2 * rim - 1)) > 0
                more, wide = np.pad(more, ((rim, rim), (rim, rim), (0, 0))), rim / own
                land = self.before(self.west - wide, self.south - wide, self.east + wide, self.north + wide, own)
            picture = np.dstack([bytes_of(land + more), np.uint8(painted) * 255])
            picture[~painted] = 0
            x, y = round((self.west - WEST) * own) - rim, round((NORTH - self.north) * own) - rim
            yield level, x, y, picture
