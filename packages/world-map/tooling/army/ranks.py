"""Lays out the army in the ice: where each soldier stands, how deep in it, and where each spear points.

    uv run army/ranks.py WEST SOUTH EAST NORTH SCALE OUT.webp

draws a piece of it. Nobody painted these ranks by eye: they stand in rows along the broken edge of the snowfield and in
files that climb to the upper right, all spears at one angle, the farther up the slope the smaller. So what shows of
them through the ice before that falls, what the wind lays bare, and what stands there afterwards are the same men.
"""

import sys
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

from figures import Figure, banners, soldiers
from kit.pictures import bytes_of, eased, keep
from space import FOOT, FRONT, TRACED, WALL, View, noise

RANKS, BANNERS = TRACED["ranks"], TRACED["banners"]
WAY, SPEARS = np.radians(RANKS["way"]), np.radians(RANKS["spears"])
POINTS = np.array([np.cos(SPEARS), np.sin(SPEARS)])
# The ice in which they stand, near its upper edge, in its middle and at its foot: blue, green and red.
ICE = np.float32([[0.510, 0.385, 0.178], [0.432, 0.322, 0.143], [0.362, 0.268, 0.118]])
# Which figures of the sheet are taken how often. Few of them wear red, or the banners would not stand out.
OFTEN = (0.19, 0.035, 0.20, 0.16, 0.07, 0.17, 0.025, 0.15)


@dataclass(frozen=True)
class Soldier:
    """Where he stands on the map, how tall he is, how far up the slope from 0 to 1, whether one sees his spear,
    and four numbers of his own."""

    at: tuple[float, float]
    tall: float
    high: float
    rank: int
    armed: bool
    luck: tuple[float, float, float, float]

    @property
    def hand(self) -> np.ndarray:
        return np.array(self.at) + np.array([0.12, 0.56]) * self.tall

    @property
    def tip(self) -> np.ndarray:
        return self.hand + POINTS * self.tall * RANKS["long"] * (0.96 + 0.08 * self.luck[3])


@lru_cache(2)
def army(behind: bool = False) -> list[Soldier]:
    """All of them, or all of the host behind, the foremost rank first, for that is the farthest away."""
    (near, far), (beside, back), random = RANKS["tall"], RANKS["apart"], np.random.default_rng(500 + behind)
    (files, ranks), (wide, deep), other = RANKS["battalion"], RANKS["aisle"], RANKS["behind"]
    if behind:
        near, far = near * other["tall"], far * other["tall"]
    first = other["files"] if behind else 0, other["ranks"] if behind else 0
    middle, out, rank, up, drift = -735.0, [], 0, 0.0, 0.0
    # The spears of the foremost rank end below the edge of the snowfield.
    reach = (0.56 + RANKS["long"] * POINTS[1]) * far + 5.0
    slope = float(FRONT(middle)) - reach - float(FOOT(middle))
    while up <= slope:
        high = up / slope
        tall = near + (far - near) * high**0.86
        for file in range(-90, 91):
            luck = random.uniform(0, 1, 4)
            place = file + wide * ((file + first[0]) // files) + (luck[0] - 0.5) * 0.16
            east = middle + drift + place * tall * beside
            south, north = float(FOOT(east)), float(FRONT(east)) - reach
            at = east, south + (north - south) * high + (luck[1] - 0.5) * 0.10 * tall
            if -1080 < east < -420:
                armed = (file + rank) % 2 == 0
                out.append(Soldier(at, tall * (0.96 + 0.08 * luck[2]), high, rank, armed, tuple(luck)))
        rise = tall * back * (1 + deep * ((rank + first[1]) % ranks == ranks - 1))
        up, drift, rank = up + rise, drift + rise / np.tan(WAY), rank + 1
    if not behind:
        east, hand = RANKS["foremost"], 0.56 + RANKS["long"] * POINTS[1]
        out.append(
            Soldier((east, float(FRONT(east + 8)) - hand * far - 1.2), far, 1.0, rank, True, (0.3, 0.5, 0.5, 0.5))
        )
    return sorted(out, key=lambda one: -one.rank)


def blade_of(tip: np.ndarray, way: np.ndarray, size: float) -> tuple[np.ndarray, np.ndarray]:
    """The leaf-shaped blade of a spear on a view, which points that way in the hand of a man of that size: all of it,
    and the side of it that lies in the light."""
    aside = np.array([-way[1], way[0]])
    blade, neck = 0.20 * size, tip - way * 0.20 * size
    wide, middle = 0.036 * size, neck + way * blade * 0.34
    lit = middle - aside * wide
    return np.array([neck, middle + aside * wide, tip, lit]), np.array([neck, lit, tip])


def box_of(shape: np.ndarray) -> tuple[int, int, int, int]:
    """The pixels that a shape may touch: how far from the left and from the top the first of them is, and how many."""
    left, top = np.floor(shape.min(0)).astype(int) - 2
    wide, high = np.ceil(shape.max(0)).astype(int) + 3 - [left, top]
    return left, top, wide, high


def lay(onto: np.ndarray, picture: np.ndarray, left: float, top: float) -> None:
    """Lays colours times cover over a view, with its corner at a spot of that."""
    x, y = round(left), round(top)
    height, width = picture.shape[:2]
    x0, y0, x1, y1 = max(x, 0), max(y, 0), min(x + width, onto.shape[1]), min(y + height, onto.shape[0])
    if x1 <= x0 or y1 <= y0:
        return
    own = picture[y0 - y : y1 - y, x0 - x : x1 - x]
    onto[y0:y1, x0:x1] = onto[y0:y1, x0:x1] * (1 - own[..., 3:]) + own[..., :3]


class Ice:
    """What the wall is made of, on a view: its colour, and how much of what stands in it is lost in that."""

    def __init__(self, view: View) -> None:
        east, north = view.places
        self.high = np.clip((north - FOOT(east)) / (FRONT(east) - FOOT(east)), 0, 1).astype(np.float32)
        light = 1 + 0.16 * noise(view, 120, 1) + 0.10 * noise(view, 38, 2)
        low, up = eased(self.high * 2)[..., None], eased(self.high * 2 - 1)[..., None]
        self.colour = ((ICE[2] * (1 - low) + ICE[1] * low) * (1 - up) + ICE[0] * up) * light[..., None]
        clouds = 0.30 + 0.22 * noise(view, 88, 3) + 0.12 * noise(view, 30, 4)
        # Around the first banner and before the lowest ranks it is as clear as glass.
        for (x, y), (wide, tall), strong in (((-885, 1622), (130, 95), 0.42), ((-790, 1450), (170, 52), 0.36)):
            clouds = clouds - strong * np.exp(-(((east - x) / wide) ** 2) - ((north - y) / tall) ** 2)
        edges = np.maximum(eased(east, -572, -520), eased(-east, 960, 1008))
        self.deep = np.clip(clouds + 0.16 * self.high + 0.22 * edges, 0.03, 0.60).astype(np.float32)


def draw(view: View, lay=lay) -> np.ndarray:
    """The wall with all of them in it, blue, green and red from 0 to 1. Outside of the wall it goes on as it is there.
    `lay` is called for each piece of it, from the farthest to the nearest, and may be another that keeps books."""
    ice = Ice(view)
    out = ice.colour.copy()
    figures, scale = soldiers(), view.scale

    def tint(x: float, y: float, more: float = 0.0) -> tuple[float, np.ndarray]:
        i, j = int(np.clip(y, 0, view.height - 1)), int(np.clip(x, 0, view.width - 1))
        return float(np.clip(ice.deep[i, j] + more, 0, 0.92)), ice.colour[i, j]

    def seen(figure: Figure, tall: int, deep: float, colour: np.ndarray, light: float = 1.0) -> tuple:
        picture, x, y = figure.sized(tall)
        lost = np.dstack([picture[..., :3] * light * (1 - deep) + colour * deep * picture[..., 3:], picture[..., 3]])
        return lost, x, y

    def spear(one: Soldier, more: float) -> None:
        hand, tip = view.on([one.hand - POINTS * one.tall * 0.25, one.tip])
        if max(hand[0], tip[0]) < -9 or min(hand[0], tip[0]) > view.width + 9 or tip[1] > view.height or hand[1] < 0:
            return
        size = one.tall * scale
        deep, colour = tint(*((hand + tip) / 2), more)
        way = (tip - hand) / np.linalg.norm(tip - hand)
        aside = np.array([-way[1], way[0]])
        # A dark shaft with a line of light along it, and a blade.
        blade, lit = blade_of(tip, way, size)
        neck = blade[0]
        shades = [
            np.float32(shade) * (1 - deep) + colour * deep
            for shade in ((0.10, 0.075, 0.055), (0.30, 0.235, 0.175), (0.47, 0.40, 0.33), (0.22, 0.175, 0.135))
        ]
        thick = max(0.030 * size, 1.0)

        def stroke(shape, shade) -> None:
            left, top, wide, high = box_of(shape)
            mask = np.zeros((high, wide), np.uint8)
            cv2.fillPoly(mask, [np.int32(np.round((shape - [left, top] - 0.5) * 256))], 255, cv2.LINE_AA, 8)
            cover = mask[..., None].astype(np.float32) / 255
            lay(out, np.dstack([shade * cover, cover]), left, top)

        def bar(begins, ends, wide, off=0.0):
            shift = aside * off
            return np.array(
                [
                    begins + aside * wide / 2 + shift,
                    ends + aside * wide / 2 + shift,
                    ends - aside * wide / 2 + shift,
                    begins - aside * wide / 2 + shift,
                ]
            )

        stroke(bar(hand, neck, thick), shades[0])
        if thick > 1.6:
            stroke(bar(hand, neck, thick * 0.34, -thick * 0.28), shades[1])
        stroke(blade, shades[3])
        stroke(lit, shades[2])

    def march(row: list[Soldier], more: float) -> None:
        for one in row:
            if one.armed:
                spear(one, more)
        for one in row:
            x, y = view.on(one.at)
            if -60 * scale < x < view.width + 60 * scale and -40 * scale < y < view.height + 40 * scale:
                deep, colour = tint(x, y - 0.6 * one.tall * scale, more)
                figure = figures[int(np.searchsorted(np.cumsum(OFTEN), one.luck[0] * 0.999))]
                light = 0.66 + 0.24 * one.luck[2]
                picture, left, top = seen(figure, max(round(one.tall * scale), 2), deep, colour, light)
                lay(out, picture, x - left, y - top)

    ranks_of = lambda host: [[one for one in host if one.rank == rank] for rank in range(host[0].rank, -1, -1)]  # noqa: E731
    for row in ranks_of(army(behind=True)):
        march(row, RANKS["behind"]["lost"])
    waiting = sorted(BANNERS, key=lambda one: -foot_of(one)[1])
    east, north = view.places
    for row in ranks_of(army()):
        line = np.array(sorted(one.at for one in row)).T
        while waiting and foot_of(waiting[0])[1] > np.interp(foot_of(waiting[0])[0], *line):
            banner = waiting.pop(0)
            x, y = view.on(banner["tip"])
            figure = banners()[banner["which"]]
            picture, left, top = seen(figure, round(banner["long"] * scale), banner["deep"], tint(x, y)[1])
            lay(out, picture, x - left, y - top)
        march(row, 0.0)
        # The feet of a battalion are lost in the ice, so that the helmets of the next one stand out before it.
        if row[0].rank % RANKS["battalion"][1] == 0 and row[0].rank:
            tall = float(np.mean([one.tall for one in row]))
            off = (north - np.interp(east, *line).astype(np.float32)) / tall
            lost = 0.50 * np.exp(-(((off - 0.05) / 0.55) ** 2))[..., None]
            out[:] = out * (1 - lost) + ice.colour * lost
    return np.clip(out, 0, 1)


def foot_of(banner: dict) -> np.ndarray:
    """Where the pole of a banner stands. It leans as it does on the sheet."""
    figure = banners()[banner["which"]]
    lowest = np.nonzero(figure.picture[-24, :, 3] > 0.5)[0].mean()
    share = banner["long"] / figure.tall
    return np.array(banner["tip"]) + [(lowest - figure.foot[0]) * share, -banner["long"]]


if __name__ == "__main__":
    *place, file = sys.argv[1:]
    view = View(*map(float, place))
    picture = draw(view)
    inside = view.filled(WALL["outline"])[..., None]
    keep(bytes_of(picture * inside + 0.5 * (1 - inside)), Path(file))
    print(f"{file}: {len(army())} soldiers in {len({one.rank for one in army()})} ranks")
