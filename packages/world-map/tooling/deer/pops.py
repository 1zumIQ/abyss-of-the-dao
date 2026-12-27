"""Finds what appears or vanishes in a film from one frame to the next. After `frames.py`, and before the dust.

    uv run packages/world-map/tooling/deer/deer.py pops rise|lie|wake

**Run it after every change.** In ten minutes it found what sheets of chosen moments had not shown in three hours: an
ear that was gone for half a second, holes in a leg, earth beside the clod that belonged there. Whatever moves differs
as well, so a place counts only as far as it differs more than just before and after, and more than what is around it.
The worst are printed, and shown in `look/pops-<film>.jpg`: before, after, and the difference.
"""

import sys

import cv2
import numpy as np
from breakout import Clods
from clods import DUSK
from figure import Figure
from space import FILM_SCALE, FRAMES_A_SECOND, KEPT, MADE, NORTH, UNIT, WEST, Frame
from times import BEGINS_BEFORE

# It looks at half the size, at squares of so many pixels.
SQUARE = 20
MOST = 8
# Everything lies over grey, so that what comes and goes is seen whatever its colour.
GREY = 118.0


class Film:
    def __init__(self, name: str) -> None:
        self.name, self.figure = name, Figure(Frame(FILM_SCALE))
        frame = self.figure.frame
        pictures = np.memmap(MADE / f"{name}/body.rgba8", np.uint8, "r")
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
    count, (width, height) = len(film.pictures), film.size
    rows, columns = height // SQUARE, width // SQUARE
    differs = np.zeros((count, rows, columns), np.float32)
    last = film.picture(0)
    for number in range(1, count):
        now = film.picture(number)
        by = np.abs(now - last).max(2)[: rows * SQUARE, : columns * SQUARE]
        differs[number] = by.reshape(rows, SQUARE, columns, SQUARE).mean((1, 3))
        last = now
    around = np.zeros_like(differs)
    around[1:-1] = np.maximum(differs[:-2], differs[2:])
    around = np.stack([cv2.dilate(one, np.ones((3, 3))) for one in around])
    score = differs - 1.35 * around - 2.2
    worst, shown, seen = score.reshape(count, -1).max(1), [], np.zeros(count, bool)
    for number in np.argsort(-worst):
        if worst[number] <= 0.8 or len(shown) == MOST:
            break
        if seen[max(number - 3, 0) : number + 4].any():
            continue
        seen[number] = True
        row, column = divmod(int(score[number].argmax()), columns)
        x, y = ((2 * at + 1) * SQUARE for at in (column, row))
        frame = film.figure.frame
        east, north = WEST + (x - frame.left) / frame.fine * UNIT, NORTH - (y - frame.top) / frame.fine * UNIT
        print(f"{number / FRAMES_A_SECOND:.2f} s at E {east:.0f} N {north:.0f}: {worst[number]:.1f}")
        top, left = np.clip(row * SQUARE - 100, 0, height - 220), np.clip(column * SQUARE - 150, 0, width - 320)
        spot = np.s_[top : top + 220, left : left + 320]
        before, after = film.picture(number - 1)[spot], film.picture(number)[spot]
        shown.append(np.hstack([before, after, np.abs(before - after) * 3]))
    if shown:
        out = KEPT / f"look/pops-{film.name}.jpg"
        out.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(out), np.uint8(np.clip(np.vstack(shown), 0, 255)))
        print(out)
    else:
        print(f"{film.name}: nothing pops")
