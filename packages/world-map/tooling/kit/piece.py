"""The piece of the painting that a wonder changes: the land there as it was before, what the painters are shown of it,
and what is new on every level. `map/levels.py` puts that into the painting.

    uv run kit/piece.py FOLDER

**Run this once, before anything of a new wonder gets into the painting**, for that forgets what it covers. FOLDER is
that of the programs which paint the land, such as `army/untouched`, and its `placed.toml` has to say where the `piece`
lies. It keeps the land there as the originals `land-3` to `land-5`, and never writes over one.
"""

import math
import sys
import tomllib
from collections.abc import Iterator
from functools import cached_property, lru_cache

import cv2
import numpy as np

from kit.chart import NORTH, WEST
from kit.painting import FADES, graded, painting, piece, scale_of, ungraded
from kit.paths import MADE, ORIGINALS, TOOLING, original
from kit.pictures import blur, bytes_of, disc, eased, keep, read

Spot = tuple[slice, slice]
# Level 6 is the finest on which anything of a wonder was painted.
FINEST = 6
# So many map units of land around the piece are kept with it, for the windows of the painters show more than that.
AROUND = 225


class Piece:
    """The piece of the map that a wonder changes, on the pixels of level 6.

    `placed.toml` says where it lies, on borders between pixels of level 3, so that every level has whole ones there.
    Its originals `land-3`, `land-4` and, where something had been painted as closely as that, `land-5` are the painting
    on these levels as it was before, and a little of what is around.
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
        """What was painted there before on each level, as bytes: blue, green, red and 255 where there is paint."""
        out = {}
        for level in range(3, FINEST):
            if (ORIGINALS / self.folder / f"land-{level}.webp").exists():
                land = read(original(f"{self.folder}/land-{level}.webp"))
                out[level] = land if land.shape[2] == 4 else cv2.cvtColor(land, cv2.COLOR_BGR2BGRA)
        return out

    def rim(self, level: int) -> int:
        """So many pixels around the piece an original of the land shows as well."""
        return (self.lands[level].shape[1] - round((self.east - self.west) * scale_of(level))) // 2

    def paint(self, level: int, x0: int, y0: int, x1: int, y1: int) -> np.ndarray:
        """The paint of a level as it was, like `piece` in `kit/painting.py`."""
        out, land, own, rim = piece(level, x0, y0, x1, y1), self.lands[level], scale_of(level), self.rim(level)
        x, y = round((self.west - WEST) * own) - rim, round((NORTH - self.north) * own) - rim
        left, top, right, bottom = max(x0, x), max(y0, y), min(x1, x + land.shape[1]), min(y1, y + land.shape[0])
        if right > left and bottom > top:
            out[top - y0 : bottom - y0, left - x0 : right - x0] = land[top - y : bottom - y, left - x : right - x]
        return out

    def before(
        self, west: float, south: float, east: float, north: float, scale: float, finest: int = FINEST
    ) -> np.ndarray:
        """The painting as it was up to a level, like `painting` in `kit/painting.py`."""
        return painting(west, south, east, north, scale, min(finest, max(self.lands)), self.paint)

    def seen(
        self, west: float, south: float, east: float, north: float, scale: float, finest: int = FINEST
    ) -> np.ndarray:
        """The same in the light of the map, in which all painters are shown it."""
        return graded(self.before(west, south, east, north, scale, finest))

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
        new, share = (picture.astype(np.float32) / 255 for picture in (new, share))
        counts, changed = eased(share * 1.02)[..., None], (share > 0.004).astype(np.float32)
        closest = max(self.lands)

        # Only the difference is added to the painting, so all else stays as it was painted.
        @lru_cache(1)
        def change(finest: int) -> np.ndarray:
            old = bytes_of(self.seen(self.west, self.south, self.east, self.north, self.scale, finest))
            return (ungraded(new) - ungraded(old.astype(np.float32) / 255)) * counts

        for level in range(3, FINEST + 1):
            own = scale_of(level)
            size = round((self.east - self.west) * own), round((self.north - self.south) * own)
            # The levels 3 and 4 are one picture. Not so where level 5 had been painted as well: there each shows the
            # place in its own way and is told from that, or things that only a coarser one had shown would still stand.
            differs = change(min(level, closest) if closest > 4 else closest)
            more, where = (cv2.resize(picture, size, interpolation=cv2.INTER_AREA) for picture in (differs, changed))
            # The coarser levels stay as they are painted. On a finer one the paint goes on around what is new for as
            # far as it takes to fade out over the coarser one.
            rim = 0 if level < 5 else FADES[level] + 12
            x, y = round((self.west - WEST) * own) - rim, round((NORTH - self.north) * own) - rim
            wide, high = size[0] + 2 * rim, size[1] + 2 * rim
            old = (
                self.paint(level, x, y, x + wide, y + high)
                if level in self.lands
                else np.zeros((high, wide, 4), np.uint8)
            )
            if level < 5:
                land, painted = old[..., :3].astype(np.float32) / 255, old[..., 3] > 0
            else:
                painted = cv2.dilate(np.pad(np.uint8(where > 0), rim), disc(2 * rim - 1)) > 0
                more, around = np.pad(more, ((rim, rim), (rim, rim), (0, 0))), rim / own
                land = self.before(
                    self.west - around, self.south - around, self.east + around, self.north + around, own
                )
            picture = np.dstack([bytes_of(land + more), np.full((high, wide), 255, np.uint8)])
            picture[~painted] = old[~painted]
            yield level, x, y, picture


def keep_land(folder: str) -> None:
    """Keeps what is painted there on every level that has paint."""
    land = Piece(folder)
    paths = {level: ORIGINALS / folder / f"land-{level}.webp" for level in range(3, FINEST)}
    if there := [path for path in paths.values() if path.exists()]:
        raise SystemExit(f"{there[0]} is there, and the painting may not be the old one any more")
    for level, path in paths.items():
        own = scale_of(level)
        rim = round(AROUND * own)
        x, y = round((land.west - WEST) * own), round((NORTH - land.north) * own)
        wide, high = round((land.east - land.west) * own), round((land.north - land.south) * own)
        paint = piece(level, x - rim, y - rim, x + wide + rim, y + high + rim)
        if paint[..., 3].any():
            keep(paint[..., :3] if paint[..., 3].all() else paint, path)
            print(path)


if __name__ == "__main__":
    keep_land(sys.argv[1])
