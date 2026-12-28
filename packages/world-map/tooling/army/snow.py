"""Says where snow is thrown up as the outer ice comes down, and how each of its clouds goes. After `fall.py`.

    uv run army/snow.py

Ice that has hung there for ages is full of snow. It bursts out of the fissure, trails behind every lump, pours off the
shoulders of the slabs, and where they strike the valley it rises into a cloud that hides the whole wall. **Behind that
the land changes**, so for a moment nothing else may be seen. Then the wind takes it to the east, and the first banner
comes out of it before everything else. Writes `fall/clouds.json` (`Plan` in `kit/clouds/plan.ts`).
"""

import json

import numpy as np

from fall import EAST, TIMES_OF_FALL, cracks_at, slabs_of
from kit.physics import RATE
from kit.pictures import eased
from slabs import kept_blocks
from space import (
    CANVAS,
    COS,
    FILM,
    FILM_SCALE,
    FILMED,
    FOOT,
    MADE,
    OUT,
    SHOWS,
    SIN,
    TIMES,
    TRACED,
    UP,
    VALLEY,
    View,
    on_slope,
    through,
)

# The wind, in map units a second to the east, the north and up.
WIND = np.array([21.0, 3.0, 3.0])
SECONDS = FILMED[1] - FILMED[0]
# How snow looks in the shade, between and in the light: red, green and blue.
TONES = {
    "dry": [[0.44, 0.58, 0.74], [0.68, 0.80, 0.90], [0.955, 0.98, 1.0]],
    "wet": [[0.54, 0.68, 0.81], [0.79, 0.88, 0.95], [0.985, 0.995, 1.0]],
}
LIGHT = 0.05, 0.94
# The light comes from the upper left and from before: to the east, the south and up.
SUN = -0.55, 0.27, 0.79
# In how many layers it lies one behind the other, and the farthest and the nearest of them, to the north in space.
DEEP = 96, 190.0, -290.0
BANNERS = np.array([banner["tip"] for banner in TRACED["banners"]], float) - [[-26, 48], [-22, 42], [-20, 38]]


# The clouds that reach the edge of the snowfield: how far to the east, when they begin, and how far up the wall they
# go.
COVERS = [
    (-812, 5.30, 0.92),
    (-868, 5.42, 1.12),
    (-752, 5.46, 1.00),
    (-926, 5.60, 1.00),
    (-694, 5.62, 1.17),
    (-976, 5.82, 0.98),
    (-636, 5.80, 0.97),
    (-582, 5.98, 1.13),
    (-1020, 6.05, 0.70),
    (-524, 6.14, 0.86),
    (-840, 6.02, 1.03),
    (-722, 6.10, 0.80),
    (-900, 6.16, 0.90),
    (-660, 6.22, 0.86),
    (-548, 6.30, 1.02),
    (-955, 6.26, 1.10),
    # Over the broken rim of the snowfield, which takes the place of the old one just then.
    (-946, 5.72, 1.19),
    (-906, 5.90, 1.14),
    (-784, 5.60, 1.15),
    (-744, 5.86, 1.12),
    (-606, 5.90, 1.17),
    (-560, 6.02, 1.20),
    (-528, 6.12, 1.10),
]


def clears_at(east: float, north: float) -> float:
    """When one is to see again what lies there: the first banner before all, then on to the others, the foot last."""
    from_first = np.hypot((east - BANNERS[0][0]) * 0.9, (north - BANNERS[0][1]) * 1.25)
    return TIMES["clears"] + 0.35 + 3.2 * float(eased(from_first / 420)) + 0.9 * float(eased((1500 - north) / 110))


class Snow:
    def __init__(self) -> None:
        self.random, self.billows = np.random.default_rng(12), []

    def some(self, low: float, high: float) -> float:
        return float(self.random.uniform(low, high))

    def about(self, spread: float) -> float:
        return float(self.random.normal(0, spread))

    def billow(self, born: float, place, push, size, lives: float, **more) -> None:
        """`born` is told after the press, all lengths are map units, and `size` is its radius at first and in the end.
        For all else see `Billow`."""
        born = born - FILMED[0]
        # All of it is gone when the film ends.
        lives = min(lives, SECONDS - 0.3 - born)
        if lives < 0.3 or born < 0:
            return
        drift = more.pop("drift", WIND)
        x, y, z = place

        def on_canvas(way) -> list[float]:
            return [way[0] * CANVAS, -way[1] * CANVAS, way[2] * CANVAS]

        facts = {
            "born": born,
            "lives": lives,
            "at": [(x - FILM[0]) * CANVAS, (FILM[3] - VALLEY - y * SIN) * CANVAS / SIN, z * CANVAS],
            "push": on_canvas(push),
            "drift": on_canvas(drift),
            "held": 0.5,
            "size": [size[0] * CANVAS, size[1] * CANVAS, more.pop("within", 0.30)],
            "stretch": [1.12, 1.0, 0.86],
            "rolls": 1.8,
            "thick": 1.8,
            "uneven": 1.15,
            "soft": 0.18,
            "wisp": 0.0,
            "wet": self.some(0, 0.6),
            "luck": self.random.random(),
        }
        self.billows.append(facts | more)

    # ---- What comes out of the ice

    def out_of_fissure(self) -> None:
        """It bursts out as the fissure runs along, and goes on trickling down over the ice."""
        edge = through([tuple(spot) for spot in TRACED["wall"]["outline"][:20]])
        for east in np.arange(-968, -536, 3.4):
            east = east + self.about(2)
            born, place = cracks_at(east), on_slope(east, float(edge(east)) - self.some(0, 5)) - OUT * 6
            for _ in range(2):
                much = self.some(0.6, 1.5)
                push = UP * self.some(40, 95) * much + OUT * self.some(16, 46) + EAST * self.about(16)
                self.billow(
                    born + self.some(-0.02, 0.10),
                    place,
                    push,
                    (3, self.some(9, 17) * much),
                    self.some(1.0, 1.9),
                    held=0.34,
                    soft=0.24,
                    thick=1.9,
                    wisp=0.10,
                    wet=self.some(0.4, 1.0),
                )
            if self.random.random() < 0.55:
                push = OUT * self.some(20, 40) - UP * self.some(10, 40)
                self.billow(
                    born + self.some(0.05, 0.3),
                    place,
                    push,
                    (4, self.some(12, 20)),
                    self.some(1.3, 2.4),
                    drift=WIND * 0.4 - UP * 26,
                    soft=0.45,
                    thick=0.9,
                    wisp=0.45,
                    stretch=[0.9, 0.8, 1.6],
                )
        # What goes on falling out of it is thin.
        for born in np.arange(1.6, TIMES["goes"] + 0.4, 0.024):
            east = self.some(-960, -545)
            if born < cracks_at(east) + 0.2:
                continue
            self.billow(
                born,
                on_slope(east, float(edge(east)) - 8) + OUT * 6,
                OUT * self.some(8, 24) - UP * 20,
                (2.5, self.some(6, 12)),
                self.some(1.0, 1.9),
                drift=WIND * 0.3 - UP * self.some(50, 90),
                soft=0.5,
                thick=0.55,
                wisp=0.6,
                stretch=[0.7, 0.7, 2.6],
                rolls=0.3,
            )

    def behind_lumps(self, blocks, place: np.ndarray, starts: np.ndarray) -> None:
        """Every lump trails snow and throws it up wherever it strikes the ice."""
        for number, one in enumerate(blocks):
            way = place[number]
            if one.first < 0 and one.slab:
                continue
            speed = np.gradient(way, 1 / RATE, axis=0)
            strikes = np.linalg.norm(np.diff(speed, axis=0), axis=1)
            great = one.size / 30
            begins = int((starts[number] - FILMED[0]) * RATE)
            every = 4 if one.first >= 0 else 9
            if not one.first >= 0 and one.size < 9:
                continue
            for frame in range(begins + 2, len(way) - 2, every):
                _, y, z = way[frame]
                fast = np.linalg.norm(speed[frame])
                if z < -30 or y < -230 or fast < 12:
                    continue
                self.billow(
                    FILMED[0] + frame / RATE,
                    way[frame] + self.random.normal(0, 3 * great, 3),
                    speed[frame] * 0.28 + OUT * 8,
                    (5 * great, self.some(13, 24) * great),
                    self.some(0.9, 1.7),
                    held=0.25,
                    drift=WIND * 0.6 - [0, 0, 12],
                    soft=0.34,
                    thick=1.7 if one.first >= 0 else 0.5,
                    wisp=0.25 if one.first >= 0 else 0.6,
                    wet=self.some(0.5, 1.0),
                )
            for frame in np.nonzero(strikes > 26)[0]:
                _, y, z = way[frame]
                if frame <= begins + 4 or z < -10 or y < -200:
                    continue
                for _ in range(3 if one.first >= 0 else 0):
                    push = (
                        OUT * self.some(20, 70) * great
                        + UP * self.some(-10, 50) * great
                        + EAST * self.about(36) * great
                    )
                    self.billow(
                        FILMED[0] + frame / RATE,
                        way[frame] - OUT * one.size * 0.3,
                        push,
                        (6 * great, self.some(16, 30) * great),
                        self.some(1.1, 2.0),
                        held=0.3,
                        thick=2.0,
                        wet=self.some(0.5, 1.0),
                    )

    def off_slabs(self, slabs) -> None:
        """Out of every crack as they tear loose, and off their shoulders as they come down."""
        for slab in slabs.values():
            wide = 24
            for late in np.arange(0.0, 2.4, 0.022):
                second = slab.goes + late
                if self.random.random() > 0.55 + 0.45 * eased(late / 0.6):
                    continue
                frame = int(np.clip((second - FILMED[0]) * RATE, 0, len(slab.moved) - 1))
                speed = (slab.moved[min(frame + 1, len(slab.moved) - 1)] - slab.moved[max(frame - 1, 0)]) * RATE / 2
                share = self.some(-0.5, 0.5)
                middle = (
                    slab.moved[frame]
                    + EAST * self.some(-wide, wide)
                    + UP * share * slab.long
                    + OUT * self.some(-22, 16)
                )
                if middle[2] < 4:
                    continue
                push = speed * self.some(0.25, 0.6) + OUT * self.some(6, 34) + EAST * self.about(16)
                self.billow(
                    second,
                    middle,
                    push,
                    (6, self.some(15, 32)),
                    self.some(1.0, 1.9),
                    held=0.4,
                    drift=WIND * 0.7 + UP * 6,
                    soft=0.34,
                    thick=self.some(0.9, 1.9),
                    wisp=0.25,
                    wet=self.some(0.3, 1.0),
                )

    # ---- What rises where it strikes

    def tower(
        self,
        born: float,
        east: float,
        north: float,
        high: float,
        great: float,
        clears: float | None = None,
        before: float = 60,
    ) -> None:
        """A cloud shoots up from there, `high` map units along the wall: a round head with lobes all over it, `great`
        map units wide, and the stem on which it rises. It is gone by the time that it has to be."""
        held, foot = self.some(0.72, 0.92), on_slope(east, north) + OUT * before
        rises = UP * high / held + OUT * self.some(6, 26) + EAST * self.about(14)
        lives = (clears - born) / 0.74 if clears else self.some(3.4, 4.8)
        crisp = {"held": held, "thick": 2.6, "uneven": 1.30, "soft": 0.11}
        self.billow(born, foot, rises, (great * 0.30, great), lives, within=0.5, rolls=1.6, wet=0.5, **crisp)
        for _ in range(15):
            way = self.random.normal(0, 1, 3)
            way = way / np.linalg.norm(way)
            # Most of its lobes are where one sees them: before it and on top.
            way = way * [1, 0, 1] - [0, abs(way[1]) * 0.9, 0] if way[2] > -0.3 else way * [1, 1, 0.4]
            small = great * self.some(0.36, 0.60)
            apart = way * great * self.some(0.70, 0.95)
            self.billow(
                born + self.some(0, 0.10),
                foot + apart * 0.25,
                rises + apart * 0.80 / held,
                (small * 0.35, small),
                lives * self.some(0.86, 1.04),
                within=0.5,
                rolls=self.some(1.4, 3.0),
                wet=self.some(0.2, 1.0),
                **crisp,
            )
        for late in np.arange(0.06, 0.95, 0.075):
            strong = 1 - 0.75 * late
            self.billow(
                born + late,
                foot + [self.about(great * 0.35), self.some(-14, 14), 0],
                rises * strong * [0.6, 1, 1] + EAST * self.about(12),
                (great * 0.26, great * self.some(0.55, 0.85)),
                lives * self.some(0.80, 1.0) - late,
                within=0.5,
                rolls=2.2,
                wet=self.some(0, 0.6),
                **crisp,
            )

    def rolls_away(self, born: float, east: float, much: float) -> None:
        """And some of it goes away over the ground."""
        for _ in range(3):
            place = on_slope(east + self.about(16), float(FOOT(east)) + self.some(2, 16)) + OUT * [1, 1, 0] * self.some(
                30, 70
            )
            push = np.array([self.about(60) + 0.30 * (east + 770), -self.some(110, 220) * much, self.some(20, 60)])
            self.billow(
                born + self.some(0, 0.25),
                place,
                push,
                (14, self.some(30, 50) * much),
                self.some(3.0, 4.6),
                held=0.75,
                within=0.45,
                thick=2.2,
                uneven=1.35,
                soft=0.13,
                rolls=2.8,
                stretch=[1.25, 1.1, 0.74],
                wet=self.some(0.2, 0.9),
            )

    def towers(self, slabs) -> None:
        """Where the slabs strike the valley it shoots up, higher the farther they have come down, until it hides the
        whole wall. Then the wind opens it."""
        for slab in slabs.values():
            born, east = slab.goes + 0.08 if slab.on_floor else slab.breaks + 0.04, slab.at[0] + self.about(8)
            foot = float(FOOT(east))
            high = self.some(60, 110) if slab.on_floor else self.some(130, 215)
            self.tower(
                born,
                east,
                foot + 6,
                high,
                self.some(30, 42) if slab.on_floor else self.some(40, 56),
                clears_at(east, foot + high * 0.8),
                self.some(40, 84),
            )
            self.rolls_away(born, east, self.some(0.7, 1.1))
        # A skirt of it runs out over the valley to both sides.
        for born in np.arange(4.9, 7.0, 0.035):
            side = self.random.choice([-1, 1])
            east = -770 + side * self.some(120, 250)
            place = on_slope(east, float(FOOT(np.clip(east, -1000, -545))) + self.some(0, 18)) + OUT * [
                1,
                1,
                0,
            ] * self.some(10, 90)
            push = np.array([side * self.some(60, 190), -self.some(10, 120), self.some(12, 48)])
            self.billow(
                born,
                place,
                push,
                (14, self.some(24, 46)),
                self.some(3.2, 5.2),
                held=0.95,
                within=0.6,
                thick=2.2,
                uneven=1.4,
                soft=0.14,
                rolls=2.6,
                stretch=[1.35, 1.1, 0.70],
                wet=self.some(0.2, 0.9),
            )
        edge = through([tuple(spot) for spot in TRACED["wall"]["outline"][:20]])
        # The last ones fill the wall up to the snowfield, from the middle outwards.
        for east, born, share in COVERS:
            foot, top = float(FOOT(east)), float(edge(np.clip(east, -957, -551)))
            high = (top - foot) * share / SHOWS
            for part in (1.0, 0.62):
                self.tower(
                    born + 0.15 * (1 - part),
                    east + self.about(10) * (part < 1),
                    foot + 4,
                    high * part,
                    self.some(56, 72),
                    clears_at(east, foot + high * part * SHOWS),
                    self.some(30, 60),
                )

    def lingers(self) -> None:
        """At the foot it lies longest, thin and torn."""
        for born in np.arange(6.6, 10.6, 0.03):
            east = self.some(-1040, -480)
            place = on_slope(east, float(FOOT(east)) + self.some(-6, 40)) + OUT * self.some(20, 150) * [1, 1, 0.2]
            push = OUT * self.some(4, 50) * [1, 1, 0.2] + EAST * self.about(20)
            self.billow(
                born,
                place,
                push,
                (20, self.some(36, 66)),
                self.some(2.6, 4.2),
                held=0.9,
                within=0.8,
                thick=0.85,
                soft=0.45,
                wisp=0.5,
                stretch=[1.5, 1.2, 0.55],
            )

    def plan(self) -> dict:
        def rounded(value):
            many = isinstance(value, list | tuple | np.ndarray)
            return [round(float(one), 3) for one in value] if many else round(float(value), 3)

        billows = [{name: rounded(value) for name, value in one.items()} for one in self.billows]
        born, ends = (np.array([one["born"] + late * one["lives"] for one in billows]) for late in (0, 1))
        most = max(int(((born <= t) & (ends > t)).sum()) for t in np.arange(0, SECONDS, 0.1))
        print(f"fall: {len(billows)} billows, at most {most} at once")
        view, (layers, farthest, nearest) = View(*FILM, FILM_SCALE), DEEP
        line = lambda north: (FILM[3] - VALLEY - north * SIN) * CANVAS  # noqa: E731
        return {
            "frames": round(SECONDS * 30),
            "size": view.size,
            "corner": [0, 0],
            "fine": FILM_SCALE / CANVAS,
            "tilt": [SIN, COS],
            "lines": (FILM[3] - FILM[1]) * CANVAS,
            "deep": [layers, line(farthest), line(nearest)],
            "sun": SUN,
            "forms": 2.4,
            "near": 9,
            "light": LIGHT,
            "tones": TONES,
            "shadow": [0.09, 0.17, 0.29],
            "hides": 1,
            "billows": billows,
        }


if __name__ == "__main__":
    snow, blocks = Snow(), kept_blocks()
    slabs = slabs_of(blocks, TIMES_OF_FALL)
    place = np.load(MADE / "moved.npz")["place"].astype(float) * 10
    snow.out_of_fissure()
    snow.behind_lumps(blocks, place, np.load(MADE / "starts.npy"))
    snow.off_slabs(slabs)
    snow.towers(slabs)
    snow.lingers()
    (MADE / "fall/clouds.json").write_text(json.dumps(snow.plan()))
