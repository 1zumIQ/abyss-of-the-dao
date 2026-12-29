"""The crater that the spell leaves in the bend of the river: its form, and what the painter is shown of it.

    uv run python -m explosion.crater

Its form is a height for every spot of the ground (`crater.toml`), seen from where the map looks at its land. That tears
the meadow open in the tones of the rocks around and in the light of the map, and the river falls in over the broken
rim: `crater-guide.webp`, over which the painter paints. `crater-mask.webp` is where it may, and all else stays as it
is. Both go to `.daoyuan/world-map/explosion`.
"""

import math
import tomllib
from functools import cached_property

import cv2
import numpy as np

from kit.chart import chart
from kit.facts import facts
from kit.paths import MADE, TOOLING
from kit.pictures import blur, bytes_of, eased

FORM = tomllib.loads((TOOLING / "explosion/crater.toml").read_text())
EXPLOSION, KUN = facts()["explosion"], facts()["kun"]
EAST, NORTH = EXPLOSION["impact"]
RADIUS, DEPTH, FLOOR = (EXPLOSION[name] for name in ("crater", "depth", "floor"))
LIP, SEED = FORM["lip"], FORM["seed"]
SLIDES = FORM["slides"]
# How much of a way to the north and of a way up goes up the picture.
TILT, RISE = KUN["tilt"], KUN["rise"]
# The sun of the map stands in the west and a little to the north: to the east, to the north and up.
SUN = np.float32([-0.62, 0.30, 0.72]) / np.linalg.norm([-0.62, 0.30, 0.72])


def colour(red: float, green: float, blue: float) -> np.ndarray:
    return np.float32([blue, green, red])


def mixed(one, other, share: np.ndarray) -> np.ndarray:
    return one + (other - one) * share[..., None]


def field(seed: int, size: float, octaves: int, x: np.ndarray, n: np.ndarray) -> np.ndarray:
    """Noise from about -1 to 1 with features so many map units wide."""
    source, out, share, whole = np.random.default_rng(seed), np.zeros_like(x), 1.0, 0.0
    for octave in range(octaves):
        grid = np.pad(source.uniform(-1, 1, (256, 256)).astype(np.float32), ((0, 4), (0, 4)), mode="wrap")
        u, v = ((at / (size / 2**octave) + 37.3 + 11.7 * octave) % 256 for at in (x, n))
        out += share * cv2.remap(grid, np.float32(u), np.float32(v), cv2.INTER_CUBIC)
        whole += share
        share /= 2
    return out / whole * 1.6


def around(turn: np.ndarray, seed: int, cells: int, octaves: int = 3) -> np.ndarray:
    """The same along a circle."""
    source, out, share = np.random.default_rng(seed), np.zeros_like(turn), 1.0
    for octave in range(octaves):
        many = cells * 2**octave
        grid = source.uniform(-1, 1, many).astype(np.float32)
        at = (turn / math.tau % 1) * many
        cell = np.floor(at).astype(int)
        part = eased(at - cell)
        out += share * (grid[cell % many] * (1 - part) + grid[(cell + 1) % many] * part)
        share /= 2
    return out


def apart(turn: np.ndarray, degrees: float) -> np.ndarray:
    """How far a direction lies from another, in radians."""
    return np.abs((turn - math.radians(degrees) + math.pi) % math.tau - math.pi)


class Way:
    """How the river finds its way down the wall: its direction and half its width at each share of the way out."""

    def __init__(self) -> None:
        way = np.float32(FORM["falls"]["way"])[::-1]
        self.shares, self.wide = way[:, 0], way[:, 2]
        self.turns = np.radians(FORM["falls"]["enters"] + way[:, 1])

    def beside(self, r: np.ndarray, turn: np.ndarray, share: np.ndarray) -> np.ndarray:
        """How far to one side of the middle of the water a spot lies, in halves of its width: 1 is its edge."""
        middle, wide = (np.interp(share, self.shares, of).astype(np.float32) for of in (self.turns, self.wide))
        off = ((turn - middle + math.pi) % math.tau - math.pi) * r / wide
        return np.where((share > self.shares[0]) & (share < self.shares[-1]), off, 9.0).astype(np.float32)


WAY = Way()


def out_of(x: np.ndarray, n: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """How far a spot of the ground is from the middle, in which direction, and which share of the way to the rim that
    is."""
    r, turn = np.hypot(x, n), np.arctan2(n, x)
    return r, turn, r / (RADIUS * (1 + FORM["uneven"] * around(turn, SEED, 6) + slid(turn, "gives")))


def slid(turn: np.ndarray, what: str) -> np.ndarray:
    """How much of that the rim has done in a direction, where pieces of it have slid in."""
    return sum(one[what] * np.exp(-((apart(turn, one["at"]) / math.radians(one["wide"])) ** 2)) for one in SLIDES)


def height(x: np.ndarray, n: np.ndarray) -> np.ndarray:
    """How high the ground is there over the meadow."""
    r, turn, share = out_of(x, n)
    # Steep under the rim, and then down over ledges on which slabs have come to rest. Where a piece of the rim has slid
    # in it lies in a slope down to the floor.
    slides = slid(turn, "reaches")
    down = np.clip((1 - share) / (1 - FLOOR * (1 - slides)), 0, 1)
    crooked = FORM["crooked"] * around(turn, SEED + 5, 5) * eased(r, 6, 20)
    step = down**0.72 * FORM["ledges"] + crooked
    ledge = (np.floor(step) + eased(step - np.floor(step), 0.10, 0.72) - crooked) / FORM["ledges"]
    stepped = FORM["stepped"] * eased(around(turn, SEED + 7, 4, 2), -0.45, 0.25) * np.clip(1 - 4 * slides, 0, 1)
    wall = np.clip(down ** (0.72 + 0.5 * slides) * (1 - stepped) + ledge * stepped, 0, 1) * (down > 0)
    level = eased(down, 0.55, 1.0) * (x * FORM["slopes"][0] + n * FORM["slopes"][1]) / (2 * RADIUS * FLOOR)
    inside = LIP - (DEPTH + LIP) * wall + level
    # Beyond the rim lies what it has thrown out, in heaps and in rays.
    beyond = LIP * np.exp(-np.clip(share - 1, 0, None) / 0.18)
    rays = np.clip(around(turn, SEED + 9, 26) - 0.05, 0, 1) * eased(share, 1.0, 1.12) * (1 - eased(share, 1.15, 1.85))
    lumps = field(3, 10, 3, x, n) * 1.7 + field(5, 3.2, 2, x, n) * 0.35
    rough = np.where(share < 1, 0.62 + 0.38 * np.sin(math.pi * down), 1 - eased(share, 1.15, 1.75))
    out = np.where(share < 1, inside, beyond) + lumps * rough + 2.2 * rays
    # Where the river breaks in, and where its bed has led on, the rim is down. The water has already cut its way.
    for degrees, wide, deep in ((FORM["falls"]["enters"], 0.10, LIP + 1.2), (FORM["bed"]["leaves"], 0.11, LIP + 0.5)):
        out -= deep * np.exp(-((apart(turn, degrees) / wide) ** 2)) * np.exp(-(((share - 1) / 0.16) ** 2))
    return out - 0.8 * np.clip(1 - np.abs(WAY.beside(r, turn, share)), 0, 1) * (share < 0.97)


class Seen:
    """All of it as the map sees it from its height, on the pixels of a window."""

    def __init__(self, window: list[float], scale: float) -> None:
        self.window, self.scale = window, scale
        west, south, east, north = window
        self.wide, self.high = round((east - west) * scale), round((north - south) * scale)
        self.depth, self.pool = DEPTH, -DEPTH + FORM["falls"]["pool"]

    @cached_property
    def spots(self) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """For every pixel which spot of the ground shows there, to the east and to the north of the blast, and how high
        that is."""
        across = (np.arange(self.wide, dtype=np.float32) + 0.5) / self.scale + self.window[0] - EAST
        south = self.window[1] - NORTH
        rows = np.arange(self.high)[:, None]
        # All around it lies the meadow, as level as it is painted.
        far = np.broadcast_to(np.float32((rows + 0.5) / self.scale + south) / TILT, (self.high, self.wide)).copy()
        high = np.zeros_like(far)
        reach = RADIUS * 1.9
        filled = np.full(self.wide, max(0, int((-reach * TILT - south) * self.scale)))
        # From the nearest ground on, whatever rises above all before it is seen.
        for n in np.arange(-reach, reach, 1.0 / self.scale, dtype=np.float32):
            up = np.maximum(height(across[None], np.full_like(across, n)[None])[0], self.pool)
            top = np.minimum(np.floor((n * TILT + up * RISE - south) * self.scale).astype(int) + 1, self.high)
            if (new := top > filled).any():
                low, last = filled[new].min(), top[new].max()
                here = (rows[low:last] >= filled) & (rows[low:last] < top)
                far[low:last][here] = n
                high[low:last][here] = np.broadcast_to(up, here.shape)[here]
                filled = np.maximum(filled, top)
        return np.broadcast_to(across, far.shape).copy(), far[::-1], high[::-1]

    @cached_property
    def shares(self) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        return out_of(*self.spots[:2])

    @cached_property
    def light(self) -> tuple[np.ndarray, np.ndarray]:
        """How squarely each spot faces the sun, where 1 is level ground, and how much of its light gets there."""
        x, n, high = self.spots
        step = 0.35
        slope = [(height(x + a, n + b) - height(x - a, n - b)) / (2 * step) for a, b in ((step, 0), (0, step))]
        slope = [np.where(high <= self.pool + 1e-3, 0, one) for one in slope]
        faces = (-slope[0] * SUN[0] - slope[1] * SUN[1] + SUN[2]) / np.sqrt(slope[0] ** 2 + slope[1] ** 2 + 1)
        # Shadows are soft, so a third of the pixels tell them.
        x, n, high = (one[1::3, 1::3] for one in (x, n, high))
        open_ = np.ones_like(x)
        for up in np.arange(1.2, DEPTH + 2 * LIP, 2.0):
            before = height(x + SUN[0] / SUN[2] * up, n + SUN[1] / SUN[2] * up) - high - up
            open_ = np.minimum(open_, 1 - np.clip(before / 2.0, 0, 1))
        open_ = cv2.resize(open_, (self.wide, self.high), interpolation=cv2.INTER_LINEAR)
        return np.clip(faces, 0, None) / SUN[2], blur(open_, 0.3 * self.scale)

    @cached_property
    def water(self) -> tuple[np.ndarray, np.ndarray]:
        """Where the river falls and where it stands on the floor, from 0 to 1."""
        r, turn, share = self.shares
        soft = 0.12 * self.scale
        falls = blur(np.float32((np.abs(WAY.beside(r, turn, share)) < 1) & (share > 0.2)), soft)
        return falls, blur(np.float32((self.spots[2] <= self.pool + 1e-3) & (share < 1)), soft)


def torn_open(seen: Seen, land: np.ndarray) -> np.ndarray:
    """The land with the crater in it, as a rough layout in the tones of the map."""
    x, n, _ = seen.spots
    r, turn, share = seen.shares
    faces, open_ = seen.light
    down = np.clip((1 - share) / (1 - FLOOR), 0, 1)
    broad, fine = field(21, 16, 4, x, n), field(23, 5, 3, x, n)
    # Under the turf a pale band of soil, then slate, then darker stone, and a floor that has been burnt.
    rock = mixed(colour(0.47, 0.46, 0.37), colour(0.40, 0.445, 0.43), eased(down + 0.05 * broad, 0.07, 0.16))
    rock = mixed(rock, colour(0.335, 0.365, 0.350), 0.8 * eased(down + 0.10 * broad, 0.40, 0.62))
    rock = mixed(rock, colour(0.195, 0.220, 0.220), eased(down + 0.08 * broad, 0.80, 1.0))
    rock *= 1 + 0.10 * fine[..., None]
    # The shade is cool, as everywhere on this land.
    sunny = np.clip(faces * open_, 0, 1.4)
    inside = rock * (0.42 + 0.66 * faces * (0.25 + 0.75 * open_))[..., None]
    inside *= 1 + np.float32([0.06, 0.0, -0.08]) * (1 - np.clip(sunny, 0, 1))[..., None]
    # Beyond the rim earth lies on the grass, less of it the farther out, and the grass between it is singed.
    rays = np.clip(around(turn, SEED + 9, 26) * 0.9 + 0.25, 0, 1)
    reach = FORM["thrown"]["reach"]
    lies = (1 - eased(share, 1.03, 1.16 + (reach - 1.10) * rays)) * (0.72 + 0.28 * eased(fine, -0.5, 0.4))
    singed = 0.40 * (1 - eased(share + 0.14 * broad, 1.12, reach + 0.12))
    earth = mixed(colour(0.385, 0.395, 0.325), colour(0.255, 0.285, 0.260), eased(broad, -0.4, 0.6))
    ground = land * (1 - singed[..., None] * np.float32([0.38, 0.34, 0.38]))
    lit = np.clip(faces, 0.45, 1.45)
    outside = mixed(ground, earth, lies) * (1 + (lit - 1) * np.clip(1.9 - share, 0, 1))[..., None]
    out = np.where((share < 1)[..., None], inside, outside)
    # The river comes as it was, breaks over the rim and goes down white, and stands dark on the floor.
    comes = blur(np.float32((np.abs(WAY.beside(r, turn, share)) < 1.25) & (share > 1.0)), 0.5 * seen.scale)
    out = mixed(out, land, comes * eased(share, 1.08, 1.22))
    falls, stands = seen.water
    streaks = 0.5 + 0.5 * field(31, 1.0, 2, WAY.beside(r, turn, share) * 1.5, r * 0.10)
    white = mixed(colour(0.47, 0.64, 0.70), colour(0.86, 0.92, 0.93), eased(streaks, 0.2, 0.8))
    dark = mixed(colour(0.20, 0.33, 0.36), colour(0.42, 0.56, 0.60), eased(faces * open_ + 0.3 * fine, 0.5, 1.4))
    out = mixed(mixed(out, white, falls), dark, stands * (1 - falls))
    # The air of the valley lies over all of it.
    return np.where(share[..., None] < 1.9, out * 0.94 + colour(0.52, 0.62, 0.62) * 0.06, out)


def may_change(seen: Seen) -> np.ndarray:
    """Where the painter may paint, from 0 to 1: the crater and what it has thrown out."""
    x, n, _ = seen.spots
    return blur(np.float32(seen.shares[2] + 0.12 * field(41, 30, 3, x, n) < FORM["thrown"]["reach"]), 1.2 * seen.scale)


def layout(land: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """What the painter paints over, and where it may. A rough layout is soft, so half the pixels tell it. The land
    around stays as it is."""
    seen = Seen(FORM["window"], FORM["fine"] / 2)
    before = cv2.resize(land, (seen.wide, seen.high), interpolation=cv2.INTER_AREA)
    size = land.shape[1::-1]
    after = torn_open(seen, before)
    whole, more, share, may = (
        cv2.resize(np.float32(one), size, interpolation=cv2.INTER_CUBIC)
        for one in (after, after - before, seen.shares[2], may_change(seen))
    )
    return mixed(land + more, whole, 1 - eased(share, 0.99, 1.02)), np.clip(may, 0, 1)


def show(name: str, picture: np.ndarray) -> None:
    """Keeps what the painter is shown without any loss, and faster than an original."""
    path = MADE / f"explosion/{name}.webp"
    path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(path), bytes_of(picture), [cv2.IMWRITE_WEBP_QUALITY, 101])


if __name__ == "__main__":
    land = np.float32(chart(*FORM["window"], FORM["fine"])) / 255
    guide, may = layout(land)
    show("crater-guide", guide)
    show("crater-before", land)
    # A mask as GPT Image takes it: transparent where it may paint.
    show("crater-mask", np.dstack([land, 1 - may]))
    # How stone is painted on this land, enlarged: the crags to the north-west and the rock that floats beside.
    stones = [cv2.resize(chart(*piece, 10), (1200, 900), interpolation=cv2.INTER_CUBIC) for piece in FORM["stones"]]
    show("crater-stones", np.float32(np.hstack(stones)) / 255)
    print("crater", *guide.shape[1::-1])
