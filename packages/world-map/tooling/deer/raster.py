"""Draws surfaces that are painted: triangles with a depth of their own, each spot lit as it is painted and darker or
lighter as it turns. Whatever lies before something else hides it, in whatever order they are drawn."""

import cv2
import numpy as np
from numba import njit

from kit.pictures import blur
from kit.raster import NOTHING, fill
from space import Frame, ground_line_of, seen

# What is drawn: loose land, which the ground before it hides, and the deer itself, of which it is settled how much
# shows.
LOOSE, BODY, THIGH, SHIN = range(4)
# The mist of the valley, and how the foot of the body darkens towards the ground. Blue, green and red, as always here.
MIST, DARKENS = (0.460, 0.420, 0.270), (0.62, 0.80, 1.12)
# The light falls from the upper left and from before.
TO_LIGHT = np.array([-0.42, -0.62, 0.66])
TO_LIGHT /= np.linalg.norm(TO_LIGHT)


@njit(cache=True)
def _gather(depth, colour, line, kinds, hides, finer, picture, nearest, lines, shows, haze, dusk):
    """Takes what was drawn finer down to the pixels of the frame: colours times cover and cover, and of what is nearest
    how far it is away and its ground line. The body goes into the ground as it was painted, darker and with the mist of
    the valley over its foot."""
    height, width = picture.shape[0], picture.shape[1]
    share = 1.0 / (finer * finer)
    for j in range(height):
        for i in range(width):
            blue = green = red = cover = 0.0
            least, at = NOTHING, 0.0
            for y in range(j * finer, j * finer + finer):
                for x in range(i * finer, i * finer + finer):
                    d = depth[y, x]
                    if d > 1e8:
                        continue
                    kind = kinds[y, x]
                    if kind == LOOSE:
                        if d >= hides[j, i]:
                            continue
                        blue += colour[y, x, 0]
                        green += colour[y, x, 1]
                        red += colour[y, x, 2]
                        cover += 1.0
                    else:
                        there = shows[kind - 1, j, i]
                        if there < 0.004:
                            continue
                        if kind == BODY:
                            q, e = haze[j, i], 1.0 - dusk[j, i]
                            blue += there * (colour[y, x, 0] * (1 - e * DARKENS[0]) * (1 - q) + MIST[0] * q)
                            green += there * (colour[y, x, 1] * (1 - e * DARKENS[1]) * (1 - q) + MIST[1] * q)
                            red += there * (colour[y, x, 2] * (1 - e * DARKENS[2]) * (1 - q) + MIST[2] * q)
                        else:
                            blue += there * colour[y, x, 0]
                            green += there * colour[y, x, 1]
                            red += there * colour[y, x, 2]
                        cover += there
                    if d < least:
                        least, at = d, line[y, x]
            picture[j, i, 0] += blue * share
            picture[j, i, 1] += green * share
            picture[j, i, 2] += red * share
            picture[j, i, 3] += cover * share
            if least < nearest[j, i]:
                nearest[j, i] = least
                lines[j, i] = at


@njit(cache=True)
def _shadows(nearest, hides, right, down, back, far):
    height, width = nearest.shape
    out = np.zeros((height, width), np.float32)
    steps = 11
    for j in range(height):
        for i in range(width):
            d = nearest[j, i]
            if d > 1e8:
                d = hides[j, i]
            dark = 0.0
            # Every pixel begins a little farther on, in an even pattern.
            begins = (52.9829189 * ((0.06711056 * i + 0.00583715 * j) % 1.0)) % 1.0
            for k in range(steps):
                u = far * ((k + begins + 0.35) / steps) ** 1.5
                x, y = int(i + right * u + 0.5), int(j + down * u + 0.5)
                if x < 0 or y < 0 or x >= width or y >= height:
                    break
                before = d + back * u - nearest[y, x]
                if 0.035 + 0.05 * u < before < 1.5:
                    dark += 1.0 - 0.6 * k / steps
            out[j, i] = min(dark / 2.6, 1.0)
    return out


def shadows(frame: Frame, nearest: np.ndarray, hides: np.ndarray, far: float = 1.15) -> np.ndarray:
    """How much of the light each spot is kept from by what lies before it, up to so far away."""
    x, y, depth = seen(TO_LIGHT)
    dark = _shadows(nearest, hides, frame.fine * x, frame.fine * y, depth / 100, far)
    return blur(cv2.medianBlur(dark, 3), 1.6)


class Stage:
    """What is drawn lies here with its depth, twice as fine as the frame, and is then gathered into a picture. That can
    be done several times, for something that moves."""

    FINER = 2

    def __init__(self, frame: Frame) -> None:
        self.frame = frame
        fine = frame.height * self.FINER, frame.width * self.FINER
        self.depth, self.colour = np.empty(fine, np.float32), np.empty((*fine, 3), np.float32)
        self.line, self.kinds = np.empty(fine, np.float32), np.zeros(fine, np.uint8)
        self.picture, self.times = frame.empty(), 0
        self.nearest, self.lines = np.full(frame.shape, NOTHING, np.float32), np.zeros(frame.shape, np.float32)

    def begin(self, shows: np.ndarray, hides: np.ndarray | None = None) -> None:
        """`shows` says how much is seen of the body, the thigh and the shin, and `hides` how far away the ground is
        that hides what is loose."""
        self.depth.fill(NOTHING)
        self.shows = np.ascontiguousarray(shows, np.float32)
        self.hides = np.full(self.frame.shape, NOTHING, np.float32) if hides is None else hides
        # How near each kind has to be to be seen. What the ground hides hides nothing itself.
        self.limits = [self.hides, *(np.where(one < 0.004, -NOTHING, NOTHING).astype(np.float32) for one in self.shows)]

    def surface(self, x, y, depth, line, triangles, spots, paint, light=1.0, kind=LOOSE, tint=(1.0, 1.0, 1.0)) -> None:
        """A surface by where its spots show on the canvas, how far away they are in canvas pixels, their ground line,
        and where they are on the paint."""
        across, down = self.frame.pixel(x, y, self.FINER)
        numbers = [np.broadcast_to(np.asarray(v, np.float32), x.shape).astype(np.float32) for v in (light, line)]
        count = len(triangles)
        fill(
            self.depth,
            self.colour,
            self.line,
            self.kinds,
            self.limits[kind],
            self.FINER,
            across.astype(np.float32),
            down.astype(np.float32),
            (depth / 100).astype(np.float32),
            spots[:, 0].astype(np.float32),
            spots[:, 1].astype(np.float32),
            *numbers,
            triangles,
            np.tile(np.asarray(tint, np.float32), (count, 1)),
            np.full(count, kind, np.uint8),
            paint,
            paint.shape[2] == 4,
        )

    def piece(self, place: np.ndarray, triangles, spots, paint, light, tint=(1.0, 1.0, 1.0)) -> None:
        """Something loose, by where its spots are in space."""
        self.surface(*seen(place), ground_line_of(place), triangles, spots, paint, light, LOOSE, tint)

    def end(self, haze: np.ndarray, dusk: np.ndarray) -> None:
        _gather(
            self.depth,
            self.colour,
            self.line,
            self.kinds,
            self.hides,
            self.FINER,
            self.picture,
            self.nearest,
            self.lines,
            self.shows,
            haze,
            dusk,
        )
        self.times += 1

    def done(self) -> np.ndarray:
        return self.picture / self.times


def triangles_of(outline: np.ndarray) -> np.ndarray:
    """Cuts the inside of a simple outline into triangles, ear by ear."""
    count = len(outline)
    left, out = list(range(count)), []

    def side(a, b, c) -> float:
        return (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])

    following = np.roll(outline, -1, 0)
    if sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(outline, following, strict=True)) < 0:
        left.reverse()
    tries = 0
    while len(left) > 3 and tries < 4 * count:
        for k in range(len(left)):
            a, b, c = left[k - 1], left[k], left[(k + 1) % len(left)]
            corners = outline[a], outline[b], outline[c]
            if side(*corners) <= 1e-9:
                continue
            others = np.array([outline[j] for j in left if j not in (a, b, c)])
            inside = [
                (q[0] - p[0]) * (others[:, 1] - p[1]) - (q[1] - p[1]) * (others[:, 0] - p[0]) >= 0
                for p, q in zip(corners, (*corners[1:], corners[0]), strict=True)
            ]
            if np.logical_and.reduce(inside).any():
                continue
            out.append((a, b, c))
            left.pop(k)
            break
        else:
            left.pop(1)
        tries += 1
    if len(left) == 3:
        out.append(tuple(left))
    return np.array(out, np.int32)
