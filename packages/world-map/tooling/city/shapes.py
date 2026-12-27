"""Draws shapes over each other: what was traced on the paintings of the city, and what is drawn from nothing.

Every outline is a path of SVG. So any drawing program can show and change it, and people can still read it: `M` begins
at a spot, `L`, `H` and `V` go on straight, `Q`, `T` and `C` in a bend, `A` along half a circle, and `Z` goes back to
where the line began. Small letters count from the spot that was reached.
"""

import math
import re
from itertools import pairwise

import numpy as np
from numba import njit

# So many numbers follow each letter.
TAKES = {"M": 2, "L": 2, "H": 1, "V": 1, "Q": 4, "T": 2, "C": 6, "A": 7}
# A bend becomes so many straight pieces, and every row of pixels is measured along so many lines.
PIECES, LINES = 24, 16
# The place of a shape says what is right in it, what is down, and where it begins. This one is the drawing as it is.
HERE = np.array([[1.0, 0.0, 0.0], [0.0, 1.0, 0.0]])
CIRCLE = "M-1 0A1 1 0 0 1 1 0A1 1 0 0 1-1 0Z"


def moved(place: np.ndarray, right: float, down: float) -> np.ndarray:
    """A place that begins elsewhere, as far away as it says itself."""
    return np.column_stack([place[:, :2], place @ [right, down, 1]])


def lines_of(path: str) -> list[np.ndarray]:
    """The lines of a path, by the spots through which they go. One that is closed ends where it began."""
    lines: list[list[np.ndarray]] = []
    here = bend = np.zeros(2)
    t = np.linspace(0, 1, PIECES + 1)[1:, None]
    for letter, numbers in re.findall(r"([MLHVQTCAZ])([^MLHVQTCAZ]*)", path, re.IGNORECASE):
        kind = letter.upper()
        if kind == "Z":
            here = lines[-1][0]
            lines[-1].append(here)
            continue
        for given in np.array(re.findall(r"-?[\d.]+(?:e-?\d+)?", numbers), float).reshape(-1, TAKES[kind]):
            start = here if letter.islower() else np.zeros(2)
            if kind == "H":
                to = np.array([start[0] + given[0], here[1]])
            elif kind == "V":
                to = np.array([here[0], start[1] + given[0]])
            else:
                to = start + given[-2:]
            if kind == "M":
                lines.append([to])
            elif kind in "QT":
                bend = start + given[:2] if kind == "Q" else 2 * here - bend
                lines[-1].extend((1 - t) ** 2 * here + 2 * t * (1 - t) * bend + t**2 * to)
            elif kind == "C":
                near, far = start + given[:2], start + given[2:4]
                begins, ends = (1 - t) ** 2 * ((1 - t) * here + 3 * t * near), t**2 * (3 * (1 - t) * far + t * to)
                lines[-1].extend(begins + ends)
            elif kind == "A":
                middle, turn = (here + to) / 2, math.pi * t * (1 if given[4] else -1)
                right, down = here - middle
                lines[-1].extend(middle + np.cos(turn) * [right, down] + np.sin(turn) * [-down, right])
            else:
                lines[-1].append(to)
            here = to
    return [np.array(line) for line in lines]


def drawn_along(line: np.ndarray, width: float) -> list[np.ndarray]:
    """What a round pen covers on its way along a line, in outlines that all go round in the same direction."""
    turn = np.linspace(0, 2 * math.pi, 8 + int(12 * math.sqrt(width)), endpoint=False)
    dot = width / 2 * np.stack([np.cos(turn), np.sin(turn)], 1)
    outlines = [spot + dot for spot in line]
    for one, other in pairwise(line):
        right, down = other - one
        if far := math.hypot(right, down):
            side = np.array([-down, right]) * width / 2 / far
            outlines.append(np.array([one - side, other - side, other + side, one + side]))
    return outlines


@njit(cache=True)
def _inside(edges: np.ndarray, width: int, height: int, holes: bool) -> np.ndarray:
    """How much of each pixel lies inside of outlines, from 0 to 1. Coming from the left one is inside wherever one has
    crossed more of them one way than the other, or with `holes` an odd number of them."""
    out = np.zeros((height, width))
    spots, ways = np.empty(len(edges)), np.empty(len(edges), np.int64)
    for line in range(height * LINES):
        y, count = (line + 0.5) / LINES, 0
        for x0, y0, x1, y1 in edges:
            if (y0 <= y) != (y1 <= y):
                spots[count] = x0 + (y - y0) * (x1 - x0) / (y1 - y0)
                ways[count] = 1 if y1 > y0 else -1
                count += 1
        order, crossed = np.argsort(spots[:count]), 0
        for k in range(count - 1):
            crossed += ways[order[k]]
            if crossed % 2 if holes else crossed:
                begins, ends = max(spots[order[k]], 0.0), min(spots[order[k + 1]], float(width))
                for x in range(int(begins), math.ceil(ends)):
                    out[line // LINES, x] += min(ends, x + 1.0) - max(begins, float(x))
    return out / LINES


class Drawing:
    """How much of each pixel is covered by the shapes that were laid on it, and their colours times that: blue before
    green before red."""

    def __init__(self, width: int, height: int) -> None:
        self.cover, self.colours = np.zeros((height, width)), np.zeros((height, width, 3))

    def shape(
        self,
        path: str,
        colour: str = "#ffffff",
        edge: tuple[str, float] | None = None,
        opacity: float = 1,
        place: np.ndarray = HERE,
        holes: bool = False,
    ) -> None:
        """Fills an outline, and goes round it with an edge that has a colour and a width."""
        self._lay(lines_of(path), colour, opacity, place, holes)
        if edge:
            self.line(path, *edge, place=place)

    def line(self, path: str, colour: str, width: float, opacity: float = 1, place: np.ndarray = HERE) -> None:
        outlines = [outline for line in lines_of(path) for outline in drawn_along(line, width)]
        self._lay(outlines, colour, opacity, place, False)

    def _lay(self, outlines: list[np.ndarray], colour: str, opacity: float, place: np.ndarray, holes: bool) -> None:
        there = [outline @ place[:, :2].T + place[:, 2] for outline in outlines]
        edges = np.concatenate([np.hstack([outline, np.roll(outline, -1, 0)]) for outline in there])
        left, top = np.maximum(np.floor(edges.min(0)[:2]), 0).astype(int)
        right, bottom = np.minimum(np.ceil(edges.max(0)[:2]), self.cover.shape[::-1]).astype(int)
        window = np.s_[top:bottom, left:right]
        more = opacity * _inside(edges - [left, top, left, top], right - left, bottom - top, holes)
        self.cover[window] = self.cover[window] * (1 - more) + more
        light = np.array([int(colour[at : at + 2], 16) for at in (5, 3, 1)])
        self.colours[window] = self.colours[window] * (1 - more[..., None]) + more[..., None] * light

    def picture(self) -> np.ndarray:
        """Its colours and how much it covers, up to 255."""
        return np.dstack([self.colours / np.maximum(self.cover, 1e-9)[..., None], self.cover * 255])

    def over(self, picture: np.ndarray) -> np.ndarray:
        """A picture with these shapes on it."""
        return self.colours + picture * (1 - self.cover[..., None])
