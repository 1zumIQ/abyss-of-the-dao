"""Says where dust rises in a film, and how each of its billows goes. After `frames.py`.

    uv run deer/dust.py rise|lie|wake

Something as large as a mountain cannot move without dust, **and dust hides what would give it away**: the line on which
it goes into the ground, the joints and the plates of its neck, holes in the earth, and torn edges. So it comes out of
these very places, and there one has to see it. It never hides the deer itself, and `kit/clouds/bake.ts` measures that.
Writes `<film>/clouds.json` (`Plan` in `kit/clouds/plan.ts`).

There are six sorts:

- A **boil** comes out of a crack or from under a weight, with crisp lobes, and stays where it is.
- A **roll** goes away over the ground from where something struck it.
- A **jet** shoots up out of a crack that opens.
- A **veil** hangs softly about a joint in which stone grinds on stone.
- A **stream** is earth that pours down from a ledge.
- **Haze** is what sweeps over the land far around, so thin that one looks through it.
"""

import json
import sys
from collections.abc import Callable, Iterator

import numpy as np

from body import AXIS, PLATES, SHOULDER
from breakout import LOOSE_BEHIND, Breakout, Clods
from cutouts import POLL
from figure import Figure
from frames import LINES
from kit.physics import RATE
from kit.pictures import eased
from motion import Motion, frames_of
from scenes import OF_LEG
from space import COS, FILM_SCALE, FRAMES_A_SECOND, MADE, SIN, Frame, made, on, seen, through
from surroundings import MEETS

# Where the wind takes it in the end, and how fast it settles: canvas pixels a second to the east, the south and up.
WIND = np.array([30.0, 8.0, 3.0])
# How dust looks, and spray, in the shade, between and in the light: a cool shadow, and a warm light where it catches
# the sun. Red, green and blue.
TONES = {
    "dry": [[0.190, 0.262, 0.270], [0.330, 0.402, 0.394], [0.610, 0.668, 0.648]],
    "wet": [[0.330, 0.450, 0.500], [0.520, 0.650, 0.690], [0.840, 0.915, 0.925]],
}
LIGHT = 0.18, 0.88
# In how many layers it lies one behind the other, and the ground lines of the farthest and the nearest of them.
DEEP = 96, 880, 1580
# From the left and from above the light comes, as in the painting: to the east, the south and up.
SUN = -0.690, 0.100, 0.717
# So near the deer it gets thin.
NEAR = 26
# So much of the deer may be behind dust at most: it hides seams and never the deer, of which three quarters are to be
# seen at every moment.
HIDES = 0.25
# How fast earth falls that pours down.
FALLS = np.array([10.0, 3.0, -300.0])
LONG_NECK = float(np.hypot(*(np.array(POLL) - SHOULDER)))
# What rolls over the open is torn up from the beginning, or it looks like a ball of cotton.
TORN = {"soft": 0.32, "wisp": 0.30, "thick": 1.15, "uneven": 1.6}
# The edge of the turf on its head, and the edge of its jaw, on the standing deer.
TURF = through([(1052, 408), (1100, 432), (1180, 452), (1240, 470), (1300, 436), (1400, 408), (1480, 440), (1530, 462)])
# Hisses out of the ground before anything is seen: where, and when.
VENTS = [
    *(((1230, 1262), 0.75), ((1120, 1236), 1.0), ((1340, 1262), 1.05), ((1000, 1212), 1.3), ((1450, 1240), 1.35)),
    *(((880, 1176), 1.6), ((700, 1106), 2.3), ((520, 1070), 2.8), ((300, 1062), 3.2)),
]


def in_sea(x: float, line: float) -> bool:
    """There it is water, which makes no dust but spray."""
    return x > 1400 and 1238 < line < 1470


def in_the_hole(x: float) -> float:
    """A ground line on which dust lies before all that breaks loose there, and behind the deer that comes out of it. In
    the west only its rear does, which is low, and there it lies before that as well."""
    return float(MEETS(x)) + float(np.interp(x, [720, 880], [12, -LOOSE_BEHIND / 2]))


def before_the_leg(x: float, line: float) -> float:
    """Its leg comes up through the coast while that still breaks up before it, so dust lies before both there."""
    return max(line, float(np.interp(x, [1360, 1400, 1680, 1740], [0, OF_LEG + 8, OF_LEG + 8, 0])))


def spot(x: float, y: float, line: float) -> np.ndarray:
    """The place of what shows at x and y and stands over a ground line."""
    return np.array([x, line / SIN, (line - y) / COS])


class Dust:
    def __init__(self, name: str, motion: Motion) -> None:
        self.name, self.motion = name, motion
        self.seconds = frames_of(name) / FRAMES_A_SECOND
        self.random = np.random.default_rng(12)
        self.billows: list[dict] = []

    def gust(self, x: float, second: float) -> float:
        """From 0 to about 1.4: dust comes in gusts, here and there and never everywhere at once."""
        waves = (
            np.sin(x / 47 + 2.6 * second) + np.sin(x / 83 - 3.7 * second + 1.3) + np.sin(x / 29 + 5.1 * second + 4.0)
        )
        return float(np.clip(0.72 + 0.26 * waves, 0.1, 1.4))

    # ---- One billow

    def billow(self, born: float, at, push, size, lives: float, **more) -> None:
        """`size` is its radius at first and in the end; for all else see `Billow`."""
        # All of it is gone when the film gives way.
        lives = min(lives, self.seconds - 0.35 - born)
        if lives < 0.3 or born < 0:
            return
        x, south, _ = at
        facts = {
            "born": born,
            "lives": lives,
            "at": at,
            "push": push,
            "drift": WIND,
            "held": 0.5,
            "size": [*size, 0.26],
            "stretch": [1.15, 1.0, 0.80],
            "rolls": 2.0,
            "thick": 1.8,
            "uneven": 1.15,
            "soft": 0.18,
            "wisp": 0.0,
            "wet": float(in_sea(x, south * SIN)),
            "luck": self.random.random(),
        }
        self.billows.append(facts | more)

    def about(self, spread: float) -> float:
        return float(self.random.normal(0, spread))

    def some(self, low: float, high: float) -> float:
        return float(self.random.uniform(low, high))

    def every(self, begins: float, ends: float, a_second: float) -> Iterator[float]:
        """So many times a second, unevenly."""
        for second in np.arange(begins, ends, 1 / a_second):
            yield second + self.some(0, 1 / a_second)

    # ---- The six sorts

    def boil(self, born: float, at, much: float, up: float, push=(0.0, 0.0, 0.0), **more) -> None:
        way = np.array(push) + [self.about(34), self.some(10, 60), up * self.some(90, 210) * much**0.6]
        size = 7 + 10 * much, self.some(26, 50) * (0.45 + 0.75 * much)
        self.billow(born, at, way, size, self.some(1.5, 2.6) * (0.7 + 0.5 * much), **{"held": 0.42} | more)

    def roll(self, born: float, at, way, much: float, **more) -> None:
        """`way` is where it goes, east and south, in canvas pixels a second."""
        push = [way[0] + self.about(30), way[1] * self.some(0.7, 1.15), self.some(50, 120) * much]
        size = 13 + 9 * much, self.some(46, 78) * (0.4 + 0.75 * much)
        facts = {"held": 0.50, "stretch": [1.3, 1.1, 0.66], "rolls": 2.8, "uneven": 1.45, "soft": 0.13}
        self.billow(born, at, push, size, self.some(2.2, 3.6) * (0.6 + 0.5 * much), **facts | more)

    def jet(self, born: float, at, much: float, lean: float = 0.0, **more) -> None:
        push = [lean + self.about(40), self.some(0, 60), self.some(380, 620) * much]
        facts = {"thick": 1.4, "held": 0.28, "stretch": [0.8, 0.8, 1.5], "rolls": 0.8, "soft": 0.36}
        self.billow(born, at, push, (6, self.some(20, 38) * (0.5 + 0.6 * much)), self.some(0.8, 1.3), **facts | more)

    def veil(self, born: float, at, push, much: float, **more) -> None:
        way = np.array(push) + [self.about(22), self.some(0, 30), self.some(-20, 50)]
        size = 12, self.some(26, 48) * (0.6 + 0.5 * much)
        facts = {
            "drift": WIND - [0, 0, 26],
            "held": 0.35,
            "thick": 0.50 * much,
            "soft": 0.55,
            "wisp": 0.45,
            "rolls": 0.7,
        }
        self.billow(born, at, way, size, self.some(0.9, 1.8), **facts | more)

    def stream(self, source: Callable, line: float, begins: float, long: float, much: float, a_second=60) -> None:
        """`source` is where it pours from at a second, as it shows on the canvas."""
        ends = min(begins + long, self.seconds - 1.0)
        for second in np.arange(begins, ends, 1 / a_second):
            # It swells, runs thin and breaks off.
            strong = much * max(np.sin(np.pi * (second - begins) / long), 0) ** 0.5
            x, y = source(second)
            at = spot(x + self.about(2.4), y + self.about(2), line)
            push = self.speed(source, second) * 0.8 + [self.about(6), self.some(2, 12), self.about(10)]
            facts = {"drift": FALLS, "held": 0.30, "stretch": [0.8, 0.8, 5.0], "thick": 0.42 * strong, "soft": 0.55}
            size = 2.6, self.some(6, 11) * (0.6 + 0.5 * much)
            self.billow(second, at, push, size, self.some(0.8, 1.4), **facts, wisp=0.6, rolls=0.0, wet=0.0)

    def haze(self, born: float, at, way, much: float) -> None:
        push = [way[0], way[1], self.some(14, 34)]
        size = 44 * (0.6 + 0.5 * much), self.some(120, 180) * (0.6 + 0.5 * much)
        facts = {
            "thick": 0.75 * much,
            "held": 0.85,
            "stretch": [1.5, 1.25, 0.42],
            "wisp": 0.55,
            "uneven": 1.5,
            "soft": 0.45,
        }
        self.billow(born, at, push, size, self.some(2.8, 4.2), **facts)

    # ---- Where they come from

    def pose(self, second: float):
        return self.motion.pose(self.name, second * FRAMES_A_SECOND)

    def speed(self, where: Callable, second: float) -> np.ndarray:
        """How fast a spot of it moves, as canvas pixels a second to the east, the south and up."""
        step = 1 / FRAMES_A_SECOND
        (x0, y0), (x1, y1) = where(max(second - step, 0)), where(min(second + step, self.seconds))
        return np.array([(x1 - x0) / 2 / step, 0.0, -(y1 - y0) / 2 / step / COS])

    def along_foot(self, second: float, x: float, much: float, away: float, **more) -> None:
        """Along the line on which it goes into the ground: some stays against the body and some goes away."""
        # Beside its breast, where the coast will break, there is no line but a stretch of land.
        y = float(MEETS(x)) + (self.some(-80, 40) if x > 1400 else 0)
        line = before_the_leg(x, y) if self.name == "rise" else y
        for _ in range(int(self.random.poisson(1.7))):
            big = much * float(self.random.choice([1.3, 0.85, 0.5], p=[0.25, 0.4, 0.35]))
            at = spot(x + self.about(18), y + 2, line + self.some(6, 22))
            self.boil(second + self.some(0, 0.08), at, big, 1.15, ((x - 1080) * 0.12, 0, 0), **more)
        for _ in range(2):
            at = spot(x + self.about(18), y - self.some(0, 16), line + 14)
            self.veil(second, at, (0, 0, 60 * much), 1.4 * much, **more)
        if self.random.random() < 0.35:
            at = spot(x + self.about(14), y + 4, line + self.some(10, 24))
            self.roll(second + self.some(0, 0.08), at, ((x - 1080) * 0.3, away * much), much, **more)
        if self.random.random() < 0.12:
            self.jet(second, spot(x + self.about(12), y, line + 14), 0.7 * much, (x - 1080) * 0.2, **more)

    def strikes(self, second: float, strong: Callable) -> None:
        """Where its weight comes down dust is pressed out from under it, first at the breast and then to the rear."""
        x = 560.0
        while x < 1405:
            much, line = float(strong(x)), float(MEETS(x))
            # The farther from the breast the later.
            born = second + 0.0006 * abs(x - 1270.0)
            # Great and small ones side by side, or it is a wall.
            big = much * float(self.random.choice([1.3, 0.95, 0.6], p=[0.3, 0.4, 0.3]))
            east = (x - 1120) * 0.5
            quick = {"held": 0.36}
            at = spot(x + self.about(8), line + 4, line + 20)
            self.roll(born, at, (east, 640 * big), big, **quick)
            self.roll(
                born + self.some(0.02, 0.12),
                spot(x + self.about(14), line + 2, line + 14),
                (east, 330 * big),
                0.8 * big,
            )
            for _ in range(3):
                at = spot(x + self.about(16), line, line + self.some(8, 18))
                self.boil(born + self.some(0, 0.25), at, big, 1.35, (east * 0.3, 0, 0))
            if self.random.random() < 0.6:
                at = spot(x + self.about(12), line - 2, line + 14)
                self.jet(born + self.some(0, 0.05), at, 0.8 * big, east * 0.5)
            if self.random.random() < 0.7:
                self.haze(born + self.some(0, 0.1), spot(x, line, line + 40), (east * 1.6, 520 * much), much)
            x += 20 + 16 * big

    def out_of_neck(self, begins: float, ends: float, strong: Callable) -> None:
        """Where the plates of its neck slide over each other: a veil out of every seam, and earth that pours from below
        them into the dark hollow under its neck."""

        def seam(number: int, along: float, across: float) -> Callable:
            own = SHOULDER + AXIS * (number + along) / PLATES * LONG_NECK + np.array([-AXIS[1], AXIS[0]]) * across
            return lambda moment: on(self.motion.body.plates(self.pose(moment))[number], own)

        for second in self.every(begins, ends, 70):
            much = float(strong(second))
            if self.random.random() > much:
                continue
            # Most of it hangs in the dark hollow under its neck.
            hollow = self.random.random() < 0.55
            number = int(self.random.integers(2 if hollow else 0, PLATES))
            source = seam(number, self.some(0.5, 1.0), self.some(70, 220) if hollow else self.some(-95, 90))
            thick = (1.6 if hollow else 0.8) * (0.4 + 0.6 * much)
            self.veil(second, spot(*source(second), 1318.0), self.speed(source, second) * 0.7, thick, wet=0.0)
        for second in self.every(begins, ends, 7):
            much = float(strong(second))
            if self.random.random() < 1.3 * much:
                source = seam(int(self.random.integers(0, PLATES)), self.some(0, 1), self.some(70, 118))
                self.stream(source, 1318.0, second, self.some(0.6, 1.5), 0.6 + 0.6 * much)

    def off_its_head(self, begins: float, ends: float, strong: Callable, a_second: float = 7) -> None:
        """Earth trickles out of the turf on its head."""
        for second in self.every(begins, ends, a_second):
            much = float(strong(second))
            if self.random.random() > 1.2 * much:
                continue
            east = self.some(1060, 1530)
            own = np.array([east, float(TURF(east)) + self.some(-2, 8)])
            self.stream(
                lambda moment, own=own: on(self.pose(moment).head, own),
                1330.0,
                second,
                self.some(0.5, 1.4),
                0.5 + 0.5 * much,
            )

    def out_of_hip(self, begins: float, ends: float, strong: Callable, a_second: float = 34) -> None:
        """Where its leg goes under its breast."""
        for second in self.every(begins, ends, a_second):
            much = float(strong(second))
            if self.random.random() > much:
                continue
            x, y = self.pose(second).hip + [self.some(-50, 100), self.some(-46, 34)]
            push = self.speed(lambda moment: self.pose(moment).hip, second) * 0.5 + [30, 20, 0]
            self.veil(second, spot(x, y, self.some(1330, 1436)), push, 1.1 * much, wet=0.0)

    def spray(self, second: float, x: float, line: float, much: float) -> None:
        """What hangs in the air where something struck the sea."""
        for _ in range(int(15 * much)):
            way = self.some(0, 6.283)
            push = [np.cos(way) * self.some(40, 140), np.sin(way) * self.some(20, 110), self.some(50, 190) * much]
            size = 14, self.some(38, 68) * (0.5 + 0.5 * much)
            at = spot(x + self.about(30), line - 6, line + self.about(8))
            torn = {"thick": 0.45, "soft": 0.55, "wisp": 0.45, "uneven": 1.5}
            self.billow(second + self.some(0, 0.22), at, push, size, self.some(1.0, 2.0), **torn, wet=1.0)

    # ---- The films

    def heaves(self, second: float, x: float) -> float:
        """How hard the body moves along its foot there, from 0 to 1."""
        own = np.array([x, float(MEETS(x)) - 60])
        speed = self.speed(lambda moment: self.motion.body.on_trunk(own, self.pose(moment).trunk), second)
        return float(eased((np.hypot(speed[0], speed[2]) - 14) / 190))

    def lies(self) -> None:
        # Its weight rests on the breast and on the fins of its side, and between them there is less.
        fins = [(760, 0.85), (820, 0.52), (880, 0.95), (940, 0.55), (1010, 1.0), (1080, 0.62)]
        weight = through([(560, 0.10), (690, 0.35), *fins, (1190, 1.1), (1290, 1.2), (1405, 0.8)])
        for second in self.every(1.3, 3.3, 30):
            x = self.some(600, 1400)
            much = self.heaves(second, x)
            if much > 0.05:
                self.along_foot(second, x, 0.75 * much, 120)
        self.strikes(3.29, lambda x: 0.88 * weight(x))
        for second in self.every(3.6, 4.7, 36):
            x = self.some(600, 1400)
            self.along_foot(second, x, 0.42 * float(weight(x)) * (4.8 - second), 90)
        self.out_of_hip(0.9, 4.4, through([(0.9, 0.3), (1.6, 0.7), (2.4, 1.0), (3.4, 1.0), (4.4, 0.0)]))
        self.out_of_neck(
            0.5, 5.5, through([(0.5, 0.1), (1.05, 0.3), (2.6, 0.2), (3.35, 0.8), (4.1, 1.0), (4.9, 0.9), (5.5, 0)])
        )
        self.off_its_head(
            0.8, 5.8, through([(0.8, 0.1), (3.3, 0.2), (3.5, 0.9), (4.1, 0.4), (4.85, 0.5), (5.0, 0.9), (5.8, 0)])
        )
        self.spray(2.44, 1560, 1426, 0.8)
        self.spray(4.90, 1796, 1266, 1.0)

    def wakes(self) -> None:
        self.out_of_neck(0.6, 4.9, through([(0.6, 0.15), (1.25, 0.5), (2.0, 1.0), (3.6, 0.8), (4.4, 0.5), (4.9, 0.0)]))
        self.off_its_head(0.8, 5.4, through([(0.8, 0.2), (1.6, 0.8), (3.2, 0.5), (4.4, 0.8), (5.4, 0.0)]))
        for second in self.every(2.3, 4.7, 100):
            x = self.some(580, 1400)
            much = self.heaves(second, x) * self.gust(x, second)
            if much > 0.08:
                self.along_foot(second, x, 1.35 * much, 230)
        self.strikes(4.02, through([(560, 0.10), (700, 0.40), (980, 0.70), (1290, 0.85), (1400, 0.60)]))
        self.out_of_hip(2.2, 5.2, through([(2.2, 0.3), (2.8, 1.0), (4.3, 1.0), (5.2, 0.0)]), 60)
        self.spray(1.5, 1794, 1266, 0.6)
        self.spray(3.98, 1630, 1438, 0.8)

    def rises(self, breakout: Breakout) -> None:
        clods = breakout.clods
        for number in range(len(clods.all)):
            self.off_a_clod(clods, number)
        self.storm(clods)
        self.fill_holes()
        # The body comes up along its foot, from the head to the rear, and later settles there once more.
        comes = through(
            [(150, 3.75), (400, 3.30), (600, 2.95), (800, 2.60), (1000, 2.15), (1240, 1.95), (1420, 2.1), (1620, 2.7)]
        )
        for second in self.every(1.9, 5.3, 110):
            x = self.some(180, 1620)
            since = second - float(comes(x))
            if since < 0 or (x > 1420 and second > 3.9):
                continue
            much = (0.55 + 0.45 * float(eased(since / 0.5))) * float(np.interp(second, [4.4, 5.3], [1.0, 0.25]))
            much *= self.gust(x, second)
            much *= float(np.interp(x, [180, 700, 1100, 1400, 1440], [0.55, 0.8, 1.0, 1.0, 0.7]))
            if much > 0.12:
                self.along_foot(second, x, much, 240, wet=0.0)
        self.strikes(4.86, through([(640, 0.0), (760, 0.40), (980, 0.62), (1400, 0.72)]))
        # In the west the hole is long and low. Dust spills over its edge there, or it would look like a box.
        for second in self.every(2.6, 5.2, 44):
            x = self.some(90, 560)
            much = float(self.random.choice([0.8, 0.6, 0.4])) * self.gust(x, second)
            if second > float(comes(x)) - 0.55:
                line = float(MEETS(x))
                at = spot(x, line - self.some(0, 24), line + self.some(8, 24))
                self.roll(second, at, ((x - 380) * 0.5, 420 * much), much, wet=0.0, **TORN)
        self.off_its_head(
            2.2, 8.9, through([(2.2, 0.6), (2.8, 1.0), (4.6, 0.9), (6.2, 0.3), (7.4, 0.2), (7.8, 0.7), (8.9, 0)]), 10
        )
        self.out_of_neck(2.9, 6.2, through([(2.9, 0.6), (4.6, 0.8), (5.6, 0.5), (6.2, 0.0)]))
        self.out_of_hip(4.3, 6.2, through([(4.3, 1.0), (5.2, 0.8), (6.2, 0.0)]))
        self.spray(4.72, 1640, 1438, 1.4)
        for (x, y), second in VENTS:
            for later in range(5):
                self.jet(second + 0.05 * later, spot(x, y, y + 6), 0.85 - 0.1 * later, wet=0.0)

    def fill_holes(self) -> None:
        """Wherever a finished picture shows a dark hole in the earth, or in the west the bare side of a clod, dust
        hangs before it, for the one has no bottom and the other is flat."""
        frame = Frame(FILM_SCALE)
        pictures = np.memmap(made(self.name, f"{self.name}/body.rgba8"), np.uint8, "r").reshape(-1, *frame.shape, 4)
        x, y = frame.x[::3, ::3], frame.y[::3, ::3]
        for number in range(40, 200):
            red, green, blue, cover = np.moveaxis(pictures[number, ::3, ::3].astype(int), 2, 0)
            # Earth is brown, the forest is green, and the hollow in its head is blue.
            dark = (np.maximum(red, blue) < 30) & (red >= blue - 1) & (x < 1480)
            bare = (red > blue + 5) & (red > green) & (red < 130) & (x < 780)
            spots = np.argwhere((dark | bare) & (cover > 230) & (y > 985))
            for _ in range(int(self.random.poisson(len(spots) / 560))):
                row, column = spots[int(self.random.integers(len(spots)))]
                # What spills over the edge of the long hole in the west does the rest there.
                if number > 116 and x[row, column] < 560 and self.random.random() < 0.45:
                    continue
                east, down = float(x[row, column]) + self.about(8), float(y[row, column]) + self.some(0, 14)
                at = spot(east, down, before_the_leg(east, in_the_hole(east)))
                born = number / FRAMES_A_SECOND - self.some(0.05, 0.30)
                self.veil(born, at, (0, 20, 50), 1.9, wet=0.0)
                if self.random.random() < 0.5:
                    self.boil(born, at, self.some(0.4, 0.8), 0.7, wet=0.0, soft=0.30, thick=1.3)

    def storm(self, clods: Clods) -> None:
        """Dust rolls out of the cracks of the coast, down to the south and out to sea, and hides how that breaks up.
        The slabs still show over it. It turns into mist as the sea takes their place."""
        slabs = np.nonzero(clods.coast)[0]
        areas = np.array([clods.all[number].area for number in slabs])
        strong = through([(3.4, 0.4), (3.8, 1.0), (4.5, 1.0), (4.9, 0.5), (5.2, 0.0)])
        for second in self.every(3.4, 5.2, 30):
            since = second - clods.starts[slabs]
            loose = areas * ((since > -0.28) & (since < 0.8))
            if self.random.random() > strong(second) or loose.sum() == 0:
                continue
            rim = clods.all[slabs[self.random.choice(len(slabs), p=loose / loose.sum())]].rim
            # Most of it comes out at the lower edge.
            x, y = max(rim[self.random.integers(len(rim), size=3)], key=lambda one: one[1])
            much = float(self.random.choice([0.85, 0.6, 0.4], p=[0.25, 0.4, 0.35])) * (1.0 if x < 1680 else 0.8)
            at = spot(x, min(y, 1440), max(before_the_leg(x, y + self.some(6, 20)), 1270))
            wet = float(np.clip((second - 4.4) / 0.5, 0, 0.9))
            self.roll(second, at, ((x - 1480) * 0.45, 190 * much), much, wet=wet, **TORN)

    def off_a_clod(self, clods: Clods, number: int) -> None:
        """Dust out of the crack about it as it is lifted, earth that pours off it while it is in the air, and what it
        throws up where it goes down again."""
        clod, coast = clods.all[number], bool(clods.coast[number])
        begins, great = float(clods.starts[number]), float(np.sqrt(clod.area / 1700))
        rim = clod.rim[:: max(1, len(clod.rim) // 10)]
        lifts = 0.4 if coast else 0.95
        for second in self.every(begins + 0.25 * lifts, begins + 1.1 * lifts, 5 * great / lifts):
            x, y = rim[int(self.random.integers(len(rim)))]
            # Some of it is seen before the clods, and some between them.
            line = in_the_hole(x) if self.random.random() < 0.6 else y + self.some(4, 12)
            at, much = spot(x, y, before_the_leg(x, line)), 0.45 + 0.4 * (second - begins) / lifts
            self.veil(second, at, (0, 0, 60), 1.4 * much, wet=0.0)
            if coast:
                continue
            if self.random.random() < 0.35:
                self.boil(second, at, 0.62 * much * great**0.5, 0.9, wet=0.0, soft=0.42, thick=1.2)
            if self.random.random() < 0.22:
                self.jet(second, at, 0.62 * much, wet=0.0)

        def source(moment: float, east: float = 0.0) -> np.ndarray:
            across, down, _ = seen(clods.at(number, max(moment, 0))[0])
            return np.array([across + east, down + 7])

        loose = begins + lifts
        under = np.nonzero(clods.place[number, int(loose * RATE) :, 2] < -0.04)[0]
        lands = loose + (under[0] / RATE if len(under) else 9.0)
        for _ in range(int(self.random.poisson(1.3 * great))):
            east, long = self.about(16 * great), max(lands - loose, 0.3) + 0.25
            line = before_the_leg(clod.at[0], in_the_hole(clod.at[0]))
            self.stream(lambda moment, east=east: source(moment, east), line, loose - 0.25, long, 0.9, 26)
        # It is flat, and so it takes dust along wherever it goes.
        for second in self.every(loose - 0.2, min(lands + 0.15, 6.6), 8 * great):
            x, y, _ = seen(clods.at(number, second)[0])
            at = spot(x + self.about(13 * great), y + self.about(8 * great), before_the_leg(x, in_the_hole(x)))
            self.veil(second, at, self.speed(source, second) * 0.5, 1.2 * great**0.5, wet=0.0)
        if lands > self.seconds - 1:
            return
        x, y, _ = seen(clods.at(number, lands)[0])
        much = float(np.clip(0.55 * great, 0.3, 0.95))
        at = spot(x + self.about(14 * great), y, before_the_leg(x, max(in_the_hole(x), y + 6)))
        if not coast:
            for _ in range(2):
                self.boil(lands - 0.05 + self.some(0, 0.1), at, much, 1.1, wet=0.0)
            return
        # The sea is there by now, and what falls into it throws up a mist.
        facts = {"thick": 0.7, "soft": 0.5, "wisp": 0.35, "wet": float(np.clip((lands - 3.6) / 0.9, 0, 0.9))}
        push = [self.about(40), self.some(0, 60), self.some(90, 200) * much]
        self.billow(lands - 0.05, at, push, (12, self.some(38, 66) * great**0.5), self.some(1.1, 1.9), **facts)

    def plan(self, frame: Frame) -> dict:
        def rounded(value):
            many = isinstance(value, list | tuple | np.ndarray)
            return [round(float(one), 3) for one in value] if many else round(float(value), 3)

        billows = [{name: rounded(value) for name, value in one.items()} for one in self.billows]
        born, ends = (np.array([one["born"] + late * one["lives"] for one in billows]) for late in (0, 1))
        most = max(int(((born <= t) & (ends > t)).sum()) for t in np.arange(0, self.seconds, 0.1))
        print(f"{self.name}: {len(billows)} billows, at most {most} at once")
        return {
            "frames": frames_of(self.name),
            "size": frame.size,
            "corner": [frame.left, frame.top],
            "fine": frame.fine,
            "tilt": [SIN, COS],
            "lines": LINES,
            "deep": DEEP,
            "sun": SUN,
            "forms": 1,
            "near": NEAR,
            "light": LIGHT,
            "tones": TONES,
            "shadow": [0, 0, 0],
            "hides": HIDES,
            "billows": billows,
        }


if __name__ == "__main__":
    name = sys.argv[1]
    figure = Figure(Frame(FILM_SCALE))
    dust = Dust(name, Motion(figure.body))
    if name == "rise":
        dust.rises(Breakout(figure, dust.motion))
    elif name == "lie":
        dust.lies()
    else:
        dust.wakes()
    (MADE / name / "clouds.json").write_text(json.dumps(dust.plan(figure.frame)))
