"""How the deer moves in its three films: a few joints over time, on which everything else hangs.

- `rise`, the first time: its head comes out of the ground and heaves out all the rest. The body hangs on a neck that
  keeps its length, and its back follows from the front to the rear.
- `lie`, as with any heavy animal: it draws breath, its foreleg gives way, and the front of its body goes down faster
  and faster until that strikes the ground. Then it slowly lays down its neck and its head.
- `wake`, every time after that: first a breath, and an ear that twitches. It lifts its head out of the sea, and only
  when that is up it gathers itself and pushes with its leg, slowly while the weight is against it, and then all at
  once.

**Nothing solid goes up by itself, and nothing trembles that is as large as a mountain.**
"""

from functools import lru_cache

import numpy as np

from body import HIP, KNEE, SHOULDER, Body, Pose, Trunk
from cutouts import POLL
from kit.pictures import eased
from space import FRAMES_A_SECOND, TOLD, now, smoothed, spring, track, turned

# How it lies in the end: its trunk, where the neck carries the head and how that is turned, its leg and its ear. The
# head is a little nearer to us then, and so larger.
LYING_TRUNK, LYING_POLL, LYING_TURN, NEARER = Trunk(11.0, 24.0, 3.0), np.array([1392.0, 1066.0]), 13.0, 0.06
LYING_HIP, LYING_KNEE, LYING_SHIN, LYING_EAR = np.array([1345.0, 1330.0]), np.array([1552.0, 1392.0]), 78.0, -84.0

# (seconds, value). `body` is how far the front of its body has gone down, `leg` how far its leg has given way and
# `neck` how far its neck has swung forward, each from 0 to 1. `turn` are the degrees by which its head is turned, and
# `ear` those by which its ear is. For `roll` and `breath` see `Trunk`.
LIE = {
    "body": [
        *((0, 0), (0.25, 0), (1.05, -0.055), (1.55, -0.02), (2.05, 0.10), (2.65, 0.40), (3.12, 0.80), (3.40, 1.040)),
        *((3.66, 0.984), (4.0, 1.008), (4.5, 0.997), (5.6, 1.004), (6.8, 1), (8, 1)),
    ],
    "leg": [(0, 0), (1.2, 0), (1.75, 0.16), (2.35, 0.72), (2.62, 0.97), (2.9, 0.99), (3.4, 1), (8, 1)],
    "neck": [
        *((0, 0), (0.3, 0), (1.05, -0.030), (1.9, -0.020), (2.7, 0.02), (3.35, 0.11), (3.62, 0.17), (4.2, 0.56)),
        *((4.72, 0.93), (4.98, 1.012), (5.3, 0.994), (6.0, 1), (8, 1)),
    ],
    "turn": [
        *((0, 0), (0.3, 0), (1.05, -3.2), (2.0, 1.5), (3.1, 3.0), (3.50, 9.5), (4.05, 9.0), (4.7, 14.0), (4.98, 11.6)),
        *((5.35, 13.3), (6.2, LYING_TURN), (8, LYING_TURN)),
    ],
    "ear": [(0, 0), (1.0, 6), (1.7, 0), (2.3, -14), (3.5, -58), (4.4, LYING_EAR), (8, LYING_EAR)],
    "roll": [(0, 0), (1.2, -0.6), (2.2, 0), (3.4, 2.5), (4.2, 3.2), (5.4, LYING_TRUNK.roll), (8, LYING_TRUNK.roll)],
    "breath": [
        *((0, 0), (0.3, 0), (1.05, 0.016), (1.7, 0.008), (3.4, -0.006), (4.6, 0.004), (5.7, -0.003), (7.0, 0), (8, 0)),
    ],
}
WAKE = {
    "body": [
        *((0, 1), (0.6, 1), (1.25, 0.982), (1.95, 1.0), (2.45, 1.032), (2.80, 0.985), (3.25, 0.70), (3.72, 0.27)),
        *((4.08, 0.035), (4.40, -0.050), (4.85, 0.014), (5.4, 0), (8, 0)),
    ],
    "leg": [(0, 1), (2.45, 1), (2.85, 0.95), (3.35, 0.62), (3.80, 0.20), (4.05, 0.02), (4.25, 0), (8, 0)],
    "neck": [
        *((0, 1), (0.6, 1), (1.2, 0.992), (1.55, 0.955), (2.05, 0.70), (2.5, 0.50), (2.95, 0.44), (3.5, 0.30)),
        *((4.0, 0.10), (4.42, -0.030), (4.9, 0.010), (5.5, -0.004), (6.2, 0), (8, 0)),
    ],
    "turn": [
        *((0, LYING_TURN), (0.6, LYING_TURN), (1.2, 12.4), (1.7, 7.5), (2.3, 12.0), (2.9, 14.0), (3.5, 9.0)),
        *((4.1, 2.0), (4.55, -6.0), (5.1, 1.6), (5.7, -0.5), (6.3, 0), (8, 0)),
    ],
    "ear": [
        *((0, LYING_EAR), (0.62, LYING_EAR), (0.80, -70), (0.98, LYING_EAR), (1.5, -78), (2.6, -58), (3.6, -34)),
        *((4.4, 6), (4.9, -5), (5.4, 0), (8, 0)),
    ],
    "roll": [(0, LYING_TRUNK.roll), (0.6, LYING_TRUNK.roll), (2.4, 4.0), (3.6, 0.8), (4.4, -0.6), (5.2, 0), (8, 0)],
    "breath": [
        *((0, 0), (0.6, 0), (1.30, 0.030), (1.95, 0.010), (2.45, 0.022), (3.6, -0.004), (4.6, 0.012), (5.6, 0), (8, 0)),
    ],
}
# Here `head` is how far its head has come up, `body` how far its body has, and `leg` how far its leg is still folded.
RISE = {
    "head": [
        *((0, 0), (0.95, 0), (1.35, 0.05), (1.75, 0.20), (2.2, 0.335), (2.6, 0.385), (4.95, 0.935), (5.4, 0.957)),
        *((6.15, 1.010), (7.0, 1), (10.4, 1)),
    ],
    "turn": [(0, 21), (2.2, 21), (3.6, 17), (4.7, 12), (5.7, -5), (6.5, 1.2), (7.1, 0), (10.4, 0)],
    "body": [(0, 0), (2.3, 0), (3.1, 0.16), (4.1, 0.62), (4.9, 0.97), (5.3, 1.03), (5.9, 0.996), (6.4, 1), (10.4, 1)],
    "leg": [(0, 1), (3.15, 1), (3.65, 0.86), (4.15, 0.42), (4.55, 0.06), (4.74, -0.02), (4.95, 0), (10.4, 0)],
}

STEP = 1 / FRAMES_A_SECOND
# From the shoulder to the head while it stands: how far, and in which direction.
_UP = np.array(POLL) - SHOULDER
LONG_UP, STEEP_UP = float(np.hypot(*_UP)), float(np.degrees(np.arctan2(_UP[1], _UP[0])))


def frames_of(scene: str) -> int:
    return int(TOLD["scenes"][scene] * FRAMES_A_SECOND)


def times_of(scene: str) -> np.ndarray:
    """The seconds of all its frames, and of the end."""
    return np.arange(frames_of(scene) + 1) / FRAMES_A_SECOND


def pull_of(values: np.ndarray) -> np.ndarray:
    """How hard something is set in motion, without the small jerks."""
    pull = np.gradient(np.gradient(values, STEP), STEP)
    return np.convolve(np.pad(pull, 3, "edge"), np.ones(7) / 7, "valid")


def calms(times: np.ndarray, before_end: float, within: float) -> np.ndarray:
    """What still swings comes to rest before the film ends."""
    return 1 - eased((times - times[-1] + before_end) / within)


def swaying(times: np.ndarray, east: np.ndarray, south: np.ndarray, turn: np.ndarray) -> np.ndarray:
    """The trees hang on the head and whip after it: two angles for the left one, and two for the right."""
    across, down, turns = (pull_of(values) for values in (east, south, turn))
    drive, down = (-across * 0.055 - turns * 1.1 - down * 0.012) * 0.58, down * 0.58
    return (
        np.stack(
            [
                spring(drive * 1.05 - down * 0.020, 0.55, 0.17),
                spring(drive * 2.0 - down * 0.03, 0.98, 0.15),
                spring(drive * 0.92 + down * 0.024, 0.64, 0.18),
                spring(drive * 1.8 + down * 0.034, 1.14, 0.15),
            ],
            1,
        )
        * calms(times, 1.1, 1.05)[:, None]
    )


def waving(east: np.ndarray, turn: np.ndarray) -> np.ndarray:
    """The water in its eye runs to and fro after every turn of the head."""
    return np.clip(spring(-pull_of(turn) * 0.55 - pull_of(east) * 0.020, 1.05, 0.11) * 7.0, -9, 9)


def uneven(times: np.ndarray, seed: int, much: np.ndarray) -> np.ndarray:
    """Stone does not glide."""
    random = np.random.default_rng(seed)
    out = np.zeros_like(times)
    for hertz, strong in ((2.3, 1.0), (4.1, 0.7), (7.3, 0.5), (12.7, 0.35)):
        fast = np.sin(2 * np.pi * (hertz * times + random.random()))
        out += strong * fast * np.sin(2 * np.pi * (hertz * 0.37 * times + random.random()))
    return out * much


class Motion:
    def __init__(self, body: Body) -> None:
        self.body = body
        self.plan = lru_cache(None)(self._plan)

    def _plan(self, scene: str) -> dict[str, np.ndarray]:
        """All joints in every frame."""
        return self._rises() if scene == "rise" else self._goes(LIE if scene == "lie" else WAKE, times_of(scene))

    def _goes(self, keys: dict[str, list], times: np.ndarray) -> dict[str, np.ndarray]:
        at = {name: track(times, values) for name, values in keys.items()}
        down, leg, neck = at["body"], at["leg"], at["neck"]
        trunk = np.stack([LYING_TRUNK.pitch * down, LYING_TRUNK.sink * down, at["roll"], at["breath"]], 1)
        shoulder = np.array([self.body.on_trunk(SHOULDER, Trunk(*row)) for row in trunk])
        way = LYING_POLL - self.body.on_trunk(SHOULDER, LYING_TRUNK)
        long_down, steep_down = float(np.hypot(*way)), float(np.degrees(np.arctan2(way[1], way[0])))
        steep = np.radians(STEEP_UP + (steep_down - STEEP_UP) * neck)
        long = LONG_UP + (long_down - LONG_UP) * neck + 16 * np.sin(np.pi * np.clip(neck, 0, 1))
        poll = shoulder + np.stack([np.cos(steep), np.sin(steep)], 1) * long[:, None]
        # On its way the knee goes out a little.
        out = np.stack([26 * np.sin(np.pi * np.clip(leg, 0, 1)), 0 * leg], 1)
        sway = 9 * np.tanh(swaying(times, poll[:, 0], poll[:, 1], at["turn"]) * 0.8 / 9)
        wave = waving(poll[:, 0], at["turn"]) * calms(times, 1.2, 1.1)
        wave[times < 0.3] = 0
        return {
            "trunk": np.hstack([trunk, np.zeros((len(times), 2))]),
            "poll": poll,
            "turn": at["turn"],
            "size": 1 + NEARER * eased(np.clip(neck, 0, 1)),
            "ear": at["ear"],
            "hip": HIP + (LYING_HIP - HIP) * np.clip(down, -0.1, 1.1)[:, None],
            "knee": KNEE + (LYING_KNEE - KNEE) * leg[:, None] + out,
            "shin": LYING_SHIN * np.clip(leg, 0, 1.05),
            "kneels": np.clip(leg, 0, 1),
            "lies": neck,
            "sway": sway,
            "wave": wave,
        }

    def _rises(self) -> dict[str, np.ndarray]:
        times = times_of("rise")
        at = {name: track(times, values) for name, values in RISE.items()}
        poll, turn, sway = self._head_rises(times, at["head"], at["turn"])
        up, folded = at["body"], at["leg"]

        def through(begins: float, long: float) -> np.ndarray:
            return np.sin(np.pi * np.clip((times - begins) / long, 0, 1))

        pitch, roll = 7 * (1 - up) - 3.0 * through(3.4, 2.3) ** 2, 2.2 * through(3.2, 2.6)
        breath, drop = 0.02 * through(5.0, 2.2), 150 * (1 - up)
        # Until it stands the shoulders are where the neck holds them.
        steep = np.radians(STEEP_UP + pitch + 0.42 * turn)
        wanted = poll - np.stack([np.cos(steep), np.sin(steep)], 1) * LONG_UP
        rows = zip(pitch, roll, drop, strict=True)
        shoulder = np.array([self.body.on_trunk(SHOULDER, Trunk(a, 0.0, b, 0.0, c)) for a, b, c in rows])
        missing = (wanted - shoulder) * (1 - eased((times - 5.55) / 0.95))[:, None]
        side, sink = (smoothed(missing[:, axis], 2.2, 6) for axis in (0, 1))
        return {
            "trunk": np.stack([pitch, sink, roll, breath, drop, side], 1),
            "poll": poll,
            "turn": turn,
            "folded": folded,
            "low": np.clip(sink, 0, None),
            "sway": sway,
            "wave": waving(poll[:, 0], turn) * calms(times, 1.1, 1.0),
        }

    @staticmethod
    def _leg_unfolds(folded: float, low: float) -> dict[str, np.ndarray | float]:
        """The leg of the riser, which hangs on a trunk that still lies so much lower."""
        still = float(np.clip(folded, 0, 1))
        return {
            "hip": HIP + (LYING_HIP - HIP) * still * 0.6 + np.array([0, low * 0.42]),
            "knee": KNEE + (LYING_KNEE - KNEE) * folded + np.array([26 * np.sin(np.pi * still), low * 0.36]),
            "shin": LYING_SHIN * float(np.clip(folded, -0.05, 1.05)),
            "kneels": still,
        }

    @staticmethod
    def _head_rises(times: np.ndarray, up: np.ndarray, turn: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """The way of the head as it comes out of the ground, how it is turned, and how its trees sway."""
        deep = 1 - up
        # Once it is up it shakes its crown.
        shaking = np.clip((times - 7.45) / 1.75, 0, 1)
        shakes = np.sin(2 * np.pi * 2 * shaking) * np.sin(np.pi * shaking) ** 1.2
        turn = turn + 2.3 * shakes
        moves = eased(np.abs(np.gradient(up, STEP)) * 3)
        east = POLL[0] - 70 * deep - 60 * np.sin(np.pi * up) + uneven(times, 1, 1.8 * moves) + 7 * shakes
        south = POLL[1] + 1450 * deep + 24 * np.sin(np.pi * np.clip(turn / 21, 0, 1)) + uneven(times, 2, 2.2 * moves)
        sway = swaying(times, east, south, turn)
        # What is faster than that would look nervous on something so large. In the end it stands exactly.
        ends = eased((times - times[-1] + 0.5) / 0.4)
        east, south, turn = (smoothed(v, 3.1, 9) * (1 - ends) + v * ends for v in (east, south, turn))
        return np.stack([east, south], 1), turn, sway

    def pose(self, scene: str, frame: float) -> Pose:
        """How it holds itself in a frame, or between two."""
        plan = self.plan(scene)
        frame = float(np.clip(frame, 0, frames_of(scene)))
        at = {name: now(values, frame) for name, values in plan.items()}
        if scene == "rise":
            at |= self._leg_unfolds(float(at["folded"]), float(at["low"]))
        return Pose(
            trunk=Trunk(*at["trunk"]),
            head=turned(POLL, float(at["turn"]), tuple(at["poll"] - POLL), float(at.get("size", 1))),
            sway=tuple(at["sway"]),
            ear=float(at.get("ear", 0)),
            hip=at["hip"],
            knee=at["knee"],
            shin=float(at["shin"]),
            kneels=float(at["kneels"]),
            lies=float(at.get("lies", 0)),
            wave=float(at["wave"]),
            time=frame / FRAMES_A_SECOND,
        )

    def asleep(self) -> Pose:
        """How it lies in the end."""
        return self.pose("lie", frames_of("lie"))
