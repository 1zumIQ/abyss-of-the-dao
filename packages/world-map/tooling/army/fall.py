"""Says how the outer ice comes down, for `kit/physics.py`. After `slabs.py`.

    uv run army/fall.py

First a fissure runs along the edge of the snowfield, from the middle to both ends, and what stands under it settles.
Then some lumps at that edge lose their hold and roll down over the ice. And then all of it goes, the middle first and
the foot before the head: each slab tears loose as a whole, leans out and breaks up as it comes down on the valley
floor. **How the slabs go is designed**, for there is no weight that would do it as grandly. Only what is small enough
to roll and to be thrown about falls by its weight: the lumps, and the splinters that come out of every crack. Writes
`loose.pkl`, and `starts.npy`: from which second on the film holds a block, for until then the map shows its own ice.
"""

import pickle

import numpy as np

from kit.physics import RATE
from kit.pictures import eased
from slabs import Block, kept_blocks
from space import FALLS, FILMED, FOOT, MADE, OUT, SHOWS, TIMES, TRACED, UP, on_slope

# Ten map units are one of the bodies.
UNIT = 10.0
# How fast it all falls, in map units and the square of a second: slowly, for it is as high as the sky.
GRAVITY = 92.0
# Where along the edge the fissure begins, and how far it is from there to its ends.
BEGINS, REACH = -790.0, 262.0
# How much smaller the bodies are than what they stand for, or they would burst apart where they touch.
SMALLER = 0.86
EAST = np.array([1.0, 0, 0])
# When each of the lumps goes, in seconds after the first of them.
FIRST = [late for late, *_ in TRACED["slabs"]["first"]]
# The moments for which it is told where everything is.
TIMES_OF_FALL = FILMED[0] + np.arange(round(FALLS * RATE) + 1) / RATE


def turned(angles: np.ndarray) -> np.ndarray:
    """Turns about the east, about the way out of the slope and about the way up it, one after the other and in radians,
    as (w, x, y, z)."""
    out = np.tile([1.0, 0, 0, 0], (len(angles), 1))
    for axis, angle in zip((EAST, OUT, UP), angles.T, strict=True):
        out = both(np.concatenate([np.cos(angle / 2)[:, None], np.sin(angle / 2)[:, None] * axis], 1), out)
    return out


def both(second: np.ndarray, first: np.ndarray) -> np.ndarray:
    """One turn after another."""
    w, v, a, b = second[:, :1], second[:, 1:], first[:, :1], first[:, 1:]
    return np.concatenate([w * a - (v * b).sum(1, keepdims=True), w * b + a * v + np.cross(v, b)], 1)


def after_turn(turn: np.ndarray, places: np.ndarray) -> np.ndarray:
    w, v = turn[..., :1], turn[..., 1:]
    return places + 2 * np.cross(v, np.cross(v, places) + w * places)


def cracks_at(east: float) -> float:
    """When the fissure gets there."""
    return TIMES["cracks"] + (TIMES["cracked"] - TIMES["cracks"]) * min(abs(east - BEGINS) / REACH, 1.1) ** 0.85


class Slab:
    """How a slab goes, and how its blocks part from each other in the end."""

    def __init__(self, number: int, blocks: list[Block], times: np.ndarray, under: int) -> None:
        own, self.times = np.random.default_rng(700 + number), times
        self.at = np.average([one.at for one in blocks], 0, [one.size**2 for one in blocks])
        rims = np.concatenate([one.rim[:, 1] for one in blocks])
        lowest, highest = rims.min(), rims.max()
        self.long = (highest - lowest) / SHOWS
        self.middle = on_slope(*self.at) - OUT * 14 - UP * 0.12 * self.long
        side = (self.at[0] - BEGINS) / REACH
        away = abs(side)
        # The top one of a pillar, the ones between, and the one on the floor.
        self.top, self.on_floor = number % 4 == 1, under == 0
        self.cracks = cracks_at(self.at[0])
        self.goes = TIMES["goes"] + 0.86 * away**1.15 + 0.17 * under + own.normal(0, 0.045)

        since = times - self.cracks
        sinks = (6.4 if self.top else 0.0 if self.on_floor else 2.2) * own.uniform(0.85, 1.15)
        settles = sinks * (eased(since / 0.22) - 0.22 * eased(since / 0.22) * (1 - eased((since - 0.18) / 0.30)))
        creeps = 0.26 * sinks * np.clip(since, 0, 4) ** 1.2
        tau = np.clip(times - self.goes, 0, None)
        # It tears loose slowly.
        falls = 0.5 * GRAVITY * own.uniform(0.94, 1.05) * tau**2 * (0.35 + 0.65 * eased(tau / 0.55))
        high = 0.0 if self.on_floor else 1.0 if self.top else 0.6
        lean = np.radians(own.uniform(15, 27) * high - own.uniform(4, 10) * (1 - high)) * (tau / 1.3) ** 1.7
        roll = np.radians(own.uniform(3, 9) * own.choice([-1, 1]) - 8 * side) * (tau / 1.3) ** 1.5
        yaw = np.radians(own.uniform(6, 19) * own.choice([-1, 1])) * (tau / 1.3) ** 1.5
        lean = lean + np.radians(own.uniform(0.3, 1.0)) * eased(since / 0.5) * self.top
        out = 5.0 * eased(tau / 0.45) + 17 * tau**1.35 * own.uniform(0.7, 1.3)
        aside = (own.uniform(-5, 5) + 13 * side) * tau**1.5
        self.moved = self.middle - UP * (settles + creeps + falls)[:, None] + OUT * out[:, None] + EAST * aside[:, None]
        self.turn = turned(np.stack([lean, roll, yaw], 1))
        # It breaks up as its foot comes down on the floor.
        room = max(float((lowest - FOOT(self.at[0])) / SHOWS), 0.0)
        self.breaks = self.goes + (own.uniform(0.30, 0.45) if room < 8 else 0.80 * float(np.interp(room, falls, tau)))
        self.starts = self.goes if sinks == 0 else self.cracks

    def carries(self, block: Block, number: int) -> np.ndarray:
        """The way of one of its blocks: its place and its turn at every moment."""
        own = np.random.default_rng(900 + number)
        since = np.clip(self.times - self.breaks - own.uniform(0, 0.10), 0, None)
        since = since**2 / (since + 0.22)
        apart = block.place - on_slope(*self.at)
        apart = (
            apart / max(np.linalg.norm(apart), 1.0) * own.uniform(16, 34)
            + OUT * own.uniform(0, 26)
            + EAST * own.normal(0, 7)
        )
        spin = own.normal(0, 1, 3) * np.radians([34, 26, 26]) + np.radians([22, 0, 0])
        turn = both(turned(since[:, None] * spin), self.turn)
        place = self.moved + after_turn(self.turn, (block.place - self.middle)[None]) + apart * since[:, None]
        return np.concatenate([place, turn], 1)


def solid(spots: np.ndarray, triangles: np.ndarray, way: np.ndarray, friction: float) -> dict:
    return {"spots": spots / UNIT, "triangles": triangles, "way": way, "friction": friction}


def lands() -> list[dict]:
    """The wall behind the ice and the valley floor before it, which stand still."""
    still = np.tile([0, 0, 0, 1.0, 0, 0, 0], (2, 1))
    east = np.arange(-1400.0, -199.0, 40)
    foot = on_slope(east, FOOT(east))
    # The floor falls away to the south, first gently and then more.
    floor = np.stack([foot + [0, y, z] for y, z in ((90, 2), (-70, -5), (-170, -30), (-420, -130))])
    wall = np.stack([on_slope(east, np.full(len(east), north)) - OUT * 40 for north in (1330, 1800)])

    def quads(rows: int) -> np.ndarray:
        many = len(east)
        corner = (np.arange(rows)[:, None] * many + np.arange(many - 1)).ravel()
        return np.concatenate(
            [
                np.stack([corner, corner + 1, corner + many + 1], 1),
                np.stack([corner, corner + many + 1, corner + many], 1),
            ]
        )

    return [solid(wall.reshape(-1, 3), quads(1), still, 0.3), solid(floor.reshape(-1, 3), quads(3), still, 0.8)]


class Loose:
    """The lumps and the splinters, which go by their weight."""

    def __init__(self, blocks: list[Block], slabs: dict[int, Slab], times: np.ndarray) -> None:
        self.blocks, self.slabs, self.times = blocks, slabs, times
        self.bodies, self.starts = {}, np.zeros(len(blocks))

    def frame(self, second: float) -> int:
        return int(np.clip(round((second - FILMED[0]) * RATE), 2, len(self.times) - 3))

    def body(self, number: int, way: np.ndarray, free: float) -> None:
        one = self.blocks[number]
        way = way.copy()
        way[:, :3] /= UNIT
        spots = one.side if not len(one.face) else np.vstack([one.face[:: max(1, len(one.face) // 14)], one.side])
        self.bodies[number] = {
            "hull": spots * SMALLER / UNIT,
            "way": way,
            "free": self.frame(free),
            "mass": float((one.size / UNIT) ** 3),
            "kind": 0,
            "turns_slower": 0.12,
            "friction": 0.45,
        }

    def lump(self, number: int, free: float) -> None:
        """It tips over the edge, and what it hung on stays where it is."""
        one, own = self.blocks[number], np.random.default_rng(500 + number)
        # It goes with the first of the slabs beside it that settles, or one would see the hole before it has left that.
        beside = [
            other.slab
            for other in self.blocks
            if other.slab and other.first < 0 and np.hypot(*(other.rim[:, None] - one.rim[None]).T).min() < 4
        ]
        slab = self.slabs[min(beside, key=lambda which: self.slabs[which].starts)]
        way = slab.carries(one, number)
        tips = np.clip((self.times - (free - 0.55)) / 0.55, 0, 3)
        way[:, :3] += OUT * (one.size * 0.85 * tips**2.2)[:, None] - UP * (3.0 * tips**2)[:, None]
        angles = np.stack(
            [
                np.radians(38) * tips**1.8,
                np.radians(own.normal(0, 9)) * tips**1.5,
                np.radians(own.normal(0, 7)) * tips**1.5,
            ],
            1,
        )
        way[:, 3:] = both(turned(angles), way[:, 3:])
        self.body(number, way, free)
        self.starts[number] = min(slab.starts, free - 0.55)

    def splinter(self, number: int, at: np.ndarray, born: float, speed: np.ndarray) -> None:
        """It comes out of a crack, and nobody has seen it before."""
        own = np.random.default_rng(300 + number)
        since = self.times - born
        place = at + speed * np.clip(since, -0.2, None)[:, None]
        spin = own.normal(0, 1, 3) * np.radians(150)
        self.body(
            number, np.concatenate([place, turned(np.clip(since, -0.2, None)[:, None] * spin)], 1), born + 2 / RATE
        )
        self.starts[number] = born


def springs(slabs: dict[int, Slab], blocks: list[Block], count: int) -> list[tuple[np.ndarray, float, np.ndarray]]:
    """Where splinters come from, when, and how fast each is at first: out of the fissure as it opens, from beside the
    lumps that go, out of the breaks between slabs that part, and from where they come down."""
    random, out = np.random.default_rng(77), []
    tops = [slab for slab in slabs.values() if slab.top]
    lumps = sorted((one for one in blocks if one.first >= 0), key=lambda one: one.first)

    def add(
        east: float, north: float, deep: float, born: float, outward: float, up: float = 0.0, aside: float = 14.0
    ) -> None:
        speed = (
            OUT * outward * random.uniform(0.6, 1.3)
            + UP * up * random.uniform(0.5, 1.2)
            + EAST * random.normal(0, aside)
        )
        out.append((on_slope(east, north) - OUT * deep, born, speed))

    highest = {id(slab): max(one.rim[:, 1].max() for one in blocks if slabs.get(one.slab) is slab) for slab in tops}
    for _ in range(26):
        slab = tops[random.integers(len(tops))]
        east = slab.at[0] + random.uniform(-22, 22)
        add(east, highest[id(slab)] - random.uniform(4, 14), 10, cracks_at(east) + random.uniform(0.02, 0.5), 34)
    for one in lumps:
        born = TIMES["first"] + FIRST[one.first]
        for _ in range(5):
            add(
                one.at[0] + random.normal(0, 9),
                one.at[1] - random.uniform(0, 12),
                6,
                born + random.uniform(-0.25, 0.35),
                40,
            )
    going = [*slabs.values()]
    while len(out) < count - 46:
        slab = going[random.integers(len(going))]
        own = [one for one in blocks if slabs.get(one.slab) is slab]
        rim = own[random.integers(len(own))].rim
        east, north = rim[random.integers(len(rim))]
        add(east, north, random.uniform(4, 22), slab.goes + random.uniform(0.0, 0.7), 46, -10)
    # What is thrown out where they strike.
    while len(out) < count:
        slab = going[random.integers(len(going))]
        east = slab.at[0] + random.uniform(-26, 26)
        add(east, float(FOOT(east)) + random.uniform(4, 40), -10, slab.breaks + random.uniform(0.05, 0.8), 120, 52, 40)
    return out


def slabs_of(blocks: list[Block], times: np.ndarray) -> dict[int, Slab]:
    numbers = sorted({one.slab for one in blocks if one.slab})
    return {
        number: Slab(
            number,
            [one for one in blocks if one.slab == number and one.first < 0],
            times,
            sum(other // 4 == number // 4 and other > number for other in numbers),
        )
        for number in numbers
    }


if __name__ == "__main__":
    blocks, times = kept_blocks(), TIMES_OF_FALL
    slabs = slabs_of(blocks, times)
    loose, given = Loose(blocks, slabs, times), {}
    splinters = [i for i, one in enumerate(blocks) if one.slab == 0]
    for i, one in enumerate(blocks):
        if one.first >= 0:
            loose.lump(i, TIMES["first"] + FIRST[one.first])
        elif one.slab:
            way = slabs[one.slab].carries(one, i)
            way[:, :3] /= UNIT
            given[i], loose.starts[i] = way, slabs[one.slab].starts
    for i, (at, born, speed) in zip(splinters, springs(slabs, blocks, len(splinters)), strict=True):
        loose.splinter(i, at, born, speed)
    pushes = lands()
    for number, slab in slabs.items():
        own = [one for one in blocks if one.slab == number and one.first < 0]
        spots, triangles, start = [], [], 0
        for one in own:
            for places, corners in ((one.face, one.face_triangles), (one.side, one.side_triangles)):
                spots.append(places + one.place - slab.middle)
                triangles.append(corners + start)
                start += len(places)
        way = np.concatenate([slab.moved / UNIT, slab.turn], 1)
        pushes.append(solid(np.vstack(spots), np.vstack(triangles), way, 0.5))
    job = {"frames": len(times), "gravity": GRAVITY / UNIT, "bodies": loose.bodies, "pushes": pushes, "given": given}
    (MADE / "loose.pkl").write_bytes(pickle.dumps(job))
    np.save(MADE / "starts.npy", loose.starts)
    first, last = min(slab.goes for slab in slabs.values()), max(slab.goes for slab in slabs.values())
    print(f"{len(slabs)} slabs go between {first:.2f} and {last:.2f} s")
    print(f"{len(loose.bodies)} lumps and splinters go by their weight")
