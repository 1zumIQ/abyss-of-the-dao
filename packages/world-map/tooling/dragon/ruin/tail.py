"""Lays the tail anew, as a broken wall of worn bones. After `foreleg.py`.

    uv run dragon/ruin/tail.py

It was a row of equal vertebrae at first, and a smooth cone stood on the spine above the ribs: both looked like a model.
So the old ground comes back there. Worn bones out of the finished neck and back are laid on it by hand, one by one,
turned and shrunk, no two alike, and sunk into dunes. This is only the under-drawing: a painter finishes it, with a
finished part of the dragon beside it to go by. Writes

  tail.png               the ruin with the under-drawing
  laid.npy               where in the window of the tail anything of it is, on spots of four pixels
  <window>-before.webp   what the painters of `tail-west`, `tail-east` and `stump` are shown, and with it `like`
"""

from collections.abc import Iterable

import cv2
import numpy as np

from ash import Ash, waves
from kit.joining import blended
from kit.pictures import blur, bytes_of, eased
from pieces import Laid, cut_out, place_of, set_down
from stage import FINER, PLACED, RUIN, WINDOWS, depth, spot_of

TAIL, STUMP = PLACED["tail"], PLACED["stump"]
# Outlines and ash are soft, so they are worked out on spots of so many pixels.
COARSE = 4


def on_window(outline: list, window: list[float], coarse: int = 1) -> np.ndarray:
    """An outline of the stage on the pixels of a window, or on spots of several."""
    return (np.array(outline) - window[:2]) * FINER / coarse


class Tail:
    """The window of the tail, on the pixels of the piece."""

    def __init__(self, ruin: np.ndarray, land: np.ndarray) -> None:
        self.window, spot = TAIL["window"], spot_of(TAIL["window"])
        self.ruin, self.picture, self.land = ruin, *(whole[spot].astype(np.float32) / 255 for whole in (ruin, land))
        self.shape = self.picture.shape[:2]
        self.coarse = self.shape[0] // COARSE, self.shape[1] // COARSE
        y, x = np.mgrid[0 : self.coarse[0], 0 : self.coarse[1]].astype(np.float32) * COARSE / FINER
        uneven = waves(self.coarse, ((22, 15), (8, 8), (3, 4)))
        self.ash = Ash(x + self.window[0], y + self.window[1], uneven, of_dunes=0.5, of_heaps=0.014, thins=0.8)
        self.bones = np.zeros(self.shape, np.float32)

    def fine(self, picture: np.ndarray, how: int = cv2.INTER_LINEAR) -> np.ndarray:
        return cv2.resize(picture, self.shape[::-1], interpolation=how)

    def smaller(self, picture: np.ndarray) -> np.ndarray:
        return cv2.resize(picture, self.coarse[::-1], interpolation=cv2.INTER_AREA).astype(np.float32)

    def clear(self, outlines: Iterable[list]) -> np.ndarray:
        """The ground comes back that was there before, and where."""
        far = [depth(on_window(outline, self.window, COARSE), self.coarse) * COARSE / FINER for outline in outlines]
        share = np.max([eased(one / 7 + 0.5) for one in far], 0)
        self.picture = blended(self.picture, self.land, self.fine(share), levels=4, soft=2.5)
        return share

    def lay(self, bone: Laid) -> None:
        colours, cover = cut_out(bone, self.ruin)
        place = place_of(bone, cover.shape, self.window)
        if bone.size < 0.9:
            # What gets smaller has to get softer first.
            colours, cover = (blur(values, max(0.01, 0.45 / bone.size - 0.35)) for values in (colours, cover))
        colours, cover = (
            cv2.warpAffine(values, place, self.shape[::-1], flags=cv2.INTER_CUBIC) for values in (colours, cover)
        )
        cover = np.clip(cover, 0, 1)
        far = int(9 * FINER * bone.size)
        self.picture = set_down(self.picture, colours, cover, far * 0.55, far * 0.45, 9 * bone.size + 3, 1.1)
        self.bones = np.maximum(self.bones, cover)

    def sink(self) -> None:
        """Into the ash, which is the ground of before once more. Only the river of lava stays free."""
        for dune in TAIL["dunes"]:
            self.ash.dune(dune["crest"], dune["deep"], soft=3, fade=18)
        for heap in TAIL["heaps"]:
            self.ash.heap(heap)
        calm = self.fine(blur(self.smaller(self.land), 6), cv2.INTER_CUBIC) * 0.72 + self.land * 0.28
        light = self.fine(self.ash.crests(2.2, 4))[..., None]
        ground = np.clip(calm * (1 + light * 1.1) + np.float32([0.016, 0.020, 0.024]) * light.clip(0), 0, 1)
        hot = eased((blur(self.land[..., 2], 3) - blur(self.land[..., 0], 3) - 0.30) / 0.18)[..., None]
        covers = self.fine(blur(self.ash.lies.astype(np.float32), 1.1))[..., None]
        self.picture = self.picture * (1 - covers * 0.95 * (1 - hot)) + ground * covers * 0.95 * (1 - hot)

    def ridge(self, begins: list[float], ends: list[float], light: float, shade: float) -> None:
        """A dune with a sharp crest that the wind has drawn out from a bone. Its western slope lies in the light."""
        (x0, y0), (x1, y1) = begins, ends
        east, south, long = self.ash.x - x0, self.ash.y - y0, np.hypot(x1 - x0, y1 - y0)
        projection = east * (x1 - x0) + south * (y1 - y0)
        along = projection / long**2
        # The bow was drawn on single-precision coordinates, the widths on the full distance.
        bow = np.clip(projection / ((x1 - x0) ** 2 + (y1 - y0) ** 2), 0, 1)
        on = np.clip(along, 0, 1)
        # The crest is a little bent, and nowhere quite smooth.
        west = (east * (y1 - y0) - south * (x1 - x0)) / long + np.sin(bow * np.pi) * 3 + self.ash.uneven * 0.10
        there = eased(along / 0.12 + 0.3) * eased((1 - along) / 0.45)
        wide = 0.25 + 0.75 * np.sin(on * np.pi * 0.72)
        lit = there * eased(west / 1.2 + 0.5) * (1 - eased(west / (light * wide)))
        shaded = there * eased(-west / 1.2 + 0.5) * (1 - eased(-west / (shade * wide)))
        lit, shaded = self.fine(lit)[..., None], self.fine(shaded)[..., None]
        ash = self.fine(blur(self.smaller(self.picture), 7))
        self.picture = np.clip(self.picture * (1 - 0.8 * lit) + (ash * (1 + 0.30) + 0.02) * 0.8 * lit, 0, 1)
        self.picture = self.picture * (1 - 0.8 * shaded) + ash * (1 - 0.42) * 0.8 * shaded


def with_stump(ruin: np.ndarray, land: np.ndarray) -> np.ndarray:
    """The window of the stump: the cone goes down to its foot, and something bent and hollow stands there instead."""
    window, spot = WINDOWS["stump"], spot_of(WINDOWS["stump"])
    picture, before = (whole[spot].astype(np.float32) / 255 for whole in (ruin, land))
    shape = picture.shape[:2]
    share = eased(depth(on_window(STUMP["cleared"], window), shape) / 14 + 0.6)
    picture = blended(picture, before, share, levels=6, soft=2.5)
    for bone in (Laid(*told) for told in STUMP["laid"]):
        colours, cover = cut_out(bone, ruin)
        place = place_of(bone, cover.shape, window)
        colours, cover = (cv2.warpAffine(values, place, shape[::-1]) for values in (colours, cover))
        far = int(5 * FINER * bone.size)
        picture = set_down(picture, colours * 0.94, np.clip(cover, 0, 1), far, far * 0.7, 9)
    return picture


def show(name: str, ruin: np.ndarray, wide: int) -> None:
    """Cuts out what a painter is shown."""
    x0, y0, x1, y1 = WINDOWS[name]
    window = ruin[spot_of(WINDOWS[name])]
    how = cv2.INTER_CUBIC if wide > window.shape[1] else cv2.INTER_AREA
    RUIN.show(name, cv2.resize(window, (wide, round(wide * (y1 - y0) / (x1 - x0))), interpolation=how))


def underdrawing(ruin: np.ndarray, land: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The tail before it is rounded to bytes, and how much of it is new."""
    # Finding the edge of a bone takes chance, which begins anew here so that it is always the same.
    cv2.setRNGSeed(0)
    tail = Tail(ruin, land)
    cleared = tail.clear(TAIL["cleared"])
    for told in TAIL["laid"]:
        tail.lay(Laid(*told))
    tail.sink()
    for ridge in TAIL["ridges"]:
        tail.ridge(ridge["from"], ridge["to"], ridge["light"], ridge["shade"])
    return np.clip(tail.picture, 0, 1), np.maximum(cleared, np.maximum(tail.ash.lies, tail.smaller(tail.bones)))


if __name__ == "__main__":
    ruin, land = cv2.imread(str(RUIN.made / "foreleg.png")), bytes_of(RUIN.was)
    picture, laid = underdrawing(ruin, land)
    np.save(RUIN.made / "laid.npy", laid)

    ruin = ruin.copy()
    ruin[spot_of(TAIL["window"])] = bytes_of(picture)
    cv2.setRNGSeed(0)
    ruin[spot_of(WINDOWS["stump"])] = bytes_of(with_stump(ruin, land))
    cv2.imwrite(str(RUIN.made / "tail.png"), ruin)
    for name, wide in (("tail-west", 2400), ("tail-east", 2400), ("stump", 2400), ("like", 1500)):
        show(name, ruin, wide)
    print(f"{len(TAIL['laid'])} bones are laid along the tail, and {len(STUMP['laid'])} on the spine")
