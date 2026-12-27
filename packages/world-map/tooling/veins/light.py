"""Picks the light of the nine dragon veins out of the rock under which they run.

    uv run veins/light.py [FOLDER]

A vein has no form of its own. It is what the painted rock beside a crest offers: its slabs, edges and cracks, and the
gold of the outcrops (`stone.py`). It breaks off where trees, mist or water lie over that. Writes two sheets into the
package's own art, or into another folder to look at them first:

  veins.avif       red holds the seams, green the light that they shed around them, and blue when the light gets to each
                   spot, from 0 at the first spring to 1 under the palace. `VEINS.body` says which ground it covers
  veins-hint.avif  the two passes that glimmer at rest (`VEIN_PASSES`), cut out of that and laid one below the other
"""

from itertools import pairwise
from math import ceil, floor
from typing import NamedTuple

import cv2
import numpy as np

from kit.paths import art_folder
from kit.pictures import bytes_of, eased, keep_numbers
from stage import EAST, HEIGHT, NORTH, TRACED, VEINS, WEST, WIDTH, X, Y, ground, shrunk, softened
from stone import outcrops, with_rock

SHEET = (2048, 1536)
# When the light reaches the walls, on its way from 0 to 1.
WALLS = VEINS["walls"]
# How far from its middle anything is known of a current, outside the walls and under them.
REACH, REACH_INSIDE = 154, 93


class Chance:
    """Numbers without any order, but the same ones every time."""

    def __init__(self, seed: int) -> None:
        self.state = seed

    def __call__(self, low: float = 0, high: float = 1) -> float:
        self.state = (self.state * 1664525 + 1013904223) % 2**32
        return low + (high - low) * self.state / 2**32


class Way:
    """A line from spot to spot, measured along it."""

    def __init__(self, spots) -> None:
        self.spots = np.array(spots, float)
        self.along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(self.spots, axis=0).T))])
        self.length = self.along[-1]

    def spot(self, at: float, beside: float = 0) -> np.ndarray:
        """Where it is after so many pixels, or so many to the right of that."""
        part = min(max(int(np.searchsorted(self.along, at)), 1), len(self.spots) - 1)
        start, step = self.spots[part - 1], self.spots[part] - self.spots[part - 1]
        length = self.along[part] - self.along[part - 1]
        share = min(max((at - self.along[part - 1]) / length, 0), 1)
        return start + step * share + np.array([-step[1], step[0]]) * beside / length


class Current(NamedTuple):
    """Of every spot, for the current that is nearest to it: the square of how far that is, when the light gets there,
    and from 0 to 1 how near to the ground it runs."""

    far: np.ndarray
    late: np.ndarray
    shallow: np.ndarray


def currents() -> Current:
    far = np.full((HEIGHT, WIDTH), np.inf, np.float32)
    nearest = Current(far, np.zeros_like(far), np.ones_like(far))

    def lay(way: Way, begins: float, ends: float, reach: int, sinks: list) -> None:
        for at in np.arange(0, way.length, 3):
            x, y = way.spot(at)
            there = np.s_[max(0, floor(y - reach)) : ceil(y + reach), max(0, floor(x - reach)) : ceil(x + reach)]
            square = (Y[there[0]] - y) ** 2 + (X[there[1]] - x) ** 2
            nearer = square < far[there]
            when = begins + (ends - begins) * at / way.length
            shallow = np.prod([0.16 + 0.84 * eased(abs(when - sunk), 0, fades) for sunk, fades in sinks])
            for known, told in zip(nearest, (square[nearer], when, shallow), strict=True):
                known[there][nearer] = told

    palace = np.array(TRACED["palace"])
    for current in TRACED["currents"]:
        way = Way(current["way"])
        lay(way, current["begins"], WALLS, REACH, current["sinks"])
        # Under the walls it bends round to the stair of the palace.
        gate = way.spots[-1]
        ahead, aside = gate - palace, (gate - palace)[::-1]
        bends = [palace + 0.7 * ahead + [-0.16, 0.092] * aside, palace + 0.3 * ahead + [-0.24, 0.106] * aside]
        lay(Way([gate, *bends, palace]), WALLS, 1, REACH_INSIDE, [])
    return nearest


def crack(chance: Chance, spots, width: float, strength: float) -> np.ndarray:
    """The dabs of a brush that draw one crack: where, how wide and how strong each is. It breaks once more between any
    two of its spots."""
    broken = [spots[0]]
    for one, other in pairwise(spots):
        most = min(5, 0.16 * np.hypot(*(other - one)))
        broken += [(one + other) / 2 + [chance(-most, most), chance(-most, most)], other]
    dabs = []
    for number, (one, other) in enumerate(pairwise(broken)):
        count = ceil(1.5 * np.hypot(*(other - one)))
        share = np.arange(count) / count
        press = 0.52 + 0.48 * np.sin(np.pi * (number + share) / (len(broken) - 1)) ** 0.44
        dabs.append(np.column_stack([one + (other - one) * share[:, None], width * press, strength * press]))
    return np.concatenate(dabs)


def cracks(chance: Chance) -> np.ndarray:
    """Fine cracks in the rock on both sides of the crests, from 0 to 1."""
    dabs = []
    for current in TRACED["currents"]:
        way = Way(current["way"])
        for number in range(ceil(way.length / 8)):
            at, length = way.length * chance(0.04, 0.98), chance(8, 80)
            falls, beside = chance(-22, 22), chance(-24, 24)
            shares = np.arange(6) / 5
            spots = [way.spot(at + length * t, beside + falls * t**0.78 + chance(-3, 3)) for t in shares]
            dabs.append(crack(chance, spots, chance(0.23, 1.2), chance(0.4, 1)))
            if number % 3 == 0:
                # Every third has a branch that runs down the face of the rock.
                lean = 9 * chance(-1.1, 0.54) + 1
                down = [spots[2] + [lean * step + chance(-4, 4), 8.7 * step + chance(-5, 5)] for step in range(8)]
                dabs.append(crack(chance, down, chance(0.38, 1.03), chance(0.33, 0.74)))

    x, y, width, strength = np.concatenate(dabs).T
    drawn = np.zeros((HEIGHT, WIDTH), np.float32)
    # No dab reaches farther than to the second pixel.
    for row in range(-1, 3):
        for column in range(-1, 3):
            rows, columns = np.int32(np.floor(y)) + row, np.int32(np.floor(x)) + column
            shows = np.clip(0.6 + width - np.hypot(x - columns, y - rows), 0, 1) * strength
            on = (rows >= 0) & (rows < HEIGHT) & (columns >= 0) & (columns < WIDTH)
            np.maximum.at(drawn, (rows[on], columns[on]), np.float32(shows[on]))
    return drawn


def patches(chance: Chance, size: int) -> np.ndarray:
    """Light and dark patches of about so many pixels, from 0 to 1, for no rock is the same everywhere."""
    knots = np.array([[chance() for _ in range(ceil(WIDTH / size) + 1)] for _ in range(ceil(HEIGHT / size) + 1)])

    def between(rows: np.ndarray, count: int) -> np.ndarray:
        whole, part = np.divmod(np.arange(count) / size, 1)
        whole, part = whole.astype(int), eased(part)[:, None]
        return rows[whole] * (1 - part) + rows[whole + 1] * part

    return between(between(knots, HEIGHT).T, WIDTH).T.astype(np.float32)


def clipped(x: np.ndarray) -> np.ndarray:
    return np.clip(x, 0, 1)


class Face(NamedTuple):
    """What the painted ground offers, from 0 to 1: slabs that stand out of the slope, ridges that catch the light, the
    finest edges, dark clefts, and how little lies over all that."""

    slabs: np.ndarray
    ridges: np.ndarray
    edges: np.ndarray
    clefts: np.ndarray
    bare: np.ndarray


def face_of(hills: np.ndarray) -> Face:
    blue, green, red = cv2.split(hills)
    # The weights are not quite those of the kit, but all limits here were found with them.
    tone = 0.12 * blue + 0.58 * green + 0.3 * red
    close, near, wide = (softened(tone, sigma) for sigma in (1.4, 6.7, 26))
    trees = eased(green - np.maximum(red, blue), 1, 19)
    mist = eased(near, 139, 203) * eased(np.abs(tone - near), 20, 1)
    water = eased(blue - red, 18, 42) * eased(blue, 128, 194)
    return Face(
        slabs=clipped((close - wide + 19) / 62),
        ridges=clipped((tone - near + 1) / 51),
        edges=clipped((tone - close - 2) / 29),
        clefts=clipped((close - tone - 5) / 52),
        bare=(1 - 0.86 * trees) * (1 - 0.78 * mist) * (1 - 0.96 * water),
    )


def light(hills: np.ndarray, gold: np.ndarray) -> np.ndarray:
    """The light map on the stage: blue, green and red from 0 to 1."""
    chance, face, (far, late, shallow) = Chance(193271), face_of(hills), currents()
    fine_cracks = cracks(chance)
    grain, broad, small = (patches(chance, size) for size in (18, 65, 7))
    crest, slope = np.exp(-far / (15 + 19 * grain + 27 * broad) ** 2), np.exp(-far / 76**2)

    seams = crest * (0.27 * face.slabs + 0.6 * face.ridges + 0.47 * face.edges + 0.3 * face.clefts)
    seams += slope * (0.3 + 0.65 * face.slabs) * fine_cracks * (0.47 + 0.53 * grain)
    seams *= np.maximum(0.13, shallow) * face.bare * (0.48 + 0.58 * broad + 0.11 * grain) * (0.65 + 0.49 * small)
    seams += 0.64 * gold * (0.87 + 0.23 * grain)
    shed = slope * (0.08 + 0.22 * face.slabs + 0.26 * crest) * (0.42 + 0.25 * grain + 0.46 * broad)
    shed = shed * face.bare * np.sqrt(shallow) + 0.16 * gold

    # Under the walls only a trace of it shows between the stones of the city.
    city = eased(late, WALLS - 0.022, WALLS + 0.031)
    traces = np.exp(-far / 11**2) * (0.13 + 0.42 * face.edges + 0.3 * face.ridges) * (0.5 + 0.3 * broad)
    seams += (traces - seams) * city
    shed += (0.29 * np.exp(-far / 27**2) - shed) * city

    # It comes up only after the springs, and nothing gets to the border of the sheet.
    border = np.minimum(np.minimum(X, WIDTH - X), np.minimum(Y, HEIGHT - Y))
    begins = eased(late, 0.066, 0.287) * eased(border, 0, 112)
    seams, shed = clipped(seams * begins), clipped(shed * begins)
    around = 0.33 * shed + 0.58 * softened(shed, 6) + 0.83 * softened(seams, 13)
    seams = 0.94 * seams + 0.27 * softened(seams, 2)
    ends = eased(border, 0, 98)
    return np.dstack([softened(late, 5), clipped(around) * ends, clipped(seams) * ends])


def passes(sheet: np.ndarray) -> np.ndarray:
    """What the map shows at rest, one pass below the other."""
    fine = sheet.shape[1] / (EAST - WEST)
    cut = []
    for west, south, east, north in VEINS["passes"]:
        borders = west - WEST, NORTH - north, east - WEST, NORTH - south
        left, top, right, bottom = (round(border * fine) for border in borders)
        cut.append(sheet[top:bottom, left:right])
    return np.concatenate(cut)


if __name__ == "__main__":
    folder = art_folder("wonders")
    hills = ground()
    rock = outcrops(hills)
    sheet = bytes_of(shrunk(light(with_rock(hills, rock), rock.gold), *SHEET))
    # The second one glimmers faintly, and every reader loads it.
    for name, picture, quality in (("veins", sheet, 59), ("veins-hint", passes(sheet), 50)):
        out = folder / f"{name}.avif"
        keep_numbers(picture, out, quality)
        print(f"{out.name}: {picture.shape[1]} x {picture.shape[0]}, {out.stat().st_size // 1024} KB")
