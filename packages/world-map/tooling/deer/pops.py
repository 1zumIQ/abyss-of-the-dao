"""Finds what appears or vanishes in a film from one frame to the next. After `frames.py`, and before the dust.

    uv run deer/pops.py rise|lie|wake

What it finds is shown in `look/pops-<film>.jpg` (`kit/pops.py`).
"""

import sys

import cv2
import numpy as np

from breakout import Clods
from clods import DUSK
from figure import Figure
from kit.pops import pops
from space import FILM_SCALE, FRAMES_A_SECOND, MADE, NORTH, UNIT, WEST, Frame, made
from times import BEGINS_BEFORE

# Everything lies over grey, so that what comes and goes is seen whatever its colour.
GREY = 118.0


class Film:
    def __init__(self, name: str) -> None:
        self.name, self.figure = name, Figure(Frame(FILM_SCALE))
        frame = self.figure.frame
        pictures = np.memmap(made(name, f"{name}/body.rgba8"), np.uint8, "r")
        self.pictures = pictures.reshape(-1, *frame.shape, 4)
        self.size = frame.width // 2, frame.height // 2
        self.x = self.smaller(frame.x)[..., None]
        if name == "rise":
            # There it lies over the land of which it is a piece, and what it takes over of that may not be seen to
            # change.
            around = self.figure.around
            self.before, self.after = (self.smaller(around.of_film(n) * DUSK) * 255 for n in ("untouched", "open"))
            since = Clods(self.figure).since
            self.since = cv2.resize(since, self.size, interpolation=cv2.INTER_NEAREST)[..., None]

    def smaller(self, picture: np.ndarray) -> np.ndarray:
        return cv2.resize(picture.astype(np.float32), self.size, interpolation=cv2.INTER_AREA)

    def under(self, number: int) -> np.ndarray | float:
        if self.name != "rise":
            return GREY
        time = number / FRAMES_A_SECOND
        broken = (time > self.since + BEGINS_BEFORE) & (self.x > 1240)
        land = np.where(broken, self.after, self.before).astype(np.float32)
        swell = self.figure.around.swell("rise", time)
        if swell is None:
            return land
        rows, columns = np.mgrid[0 : self.size[1], 0 : self.size[0]].astype(np.float32)
        rows += self.smaller(swell) * self.figure.frame.fine / 2
        return cv2.remap(land, columns, rows, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

    def picture(self, number: int) -> np.ndarray:
        picture = self.smaller(np.asarray(self.pictures[number]))
        return picture[..., 2::-1] + self.under(number) * (1 - picture[..., 3:] / 255)


if __name__ == "__main__":
    film = Film(sys.argv[1])

    def where(number: int, x: int, y: int) -> str:
        frame = film.figure.frame
        east, north = WEST + (2 * x - frame.left) / frame.fine * UNIT, NORTH - (2 * y - frame.top) / frame.fine * UNIT
        return f"{number / FRAMES_A_SECOND:.2f} s at E {east:.0f} N {north:.0f}"

    pops(film.name, film.picture, len(film.pictures), where, MADE / f"look/pops-{film.name}.jpg")
