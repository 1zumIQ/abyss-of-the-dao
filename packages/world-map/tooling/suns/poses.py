"""How the pilgrim moves: key poses, and the runs of drawings between them.

Every run is a stretch of one long performance, so his cloak comes into it as the movement before has left it. Beats
are twenty-fourths of a second, as in `src/ui/life/suns.ts`, which says how long each drawing is seen.
"""

from typing import NamedTuple

import numpy as np
from scipy.interpolate import PchipInterpolator

from kit.facts import facts
from suns.clay import STAND, Pose


def both(**values: float) -> Pose:
    return {f"{name}{hand}": value for name, value in values.items() for hand in "lr"}


def left(**values: float) -> Pose:
    return {f"{name}l": value for name, value in values.items()}


def right(**values: float) -> Pose:
    return {f"{name}r": value for name, value in values.items()}


# On his toes, heels together, and both arms as straight as they go.
PRAISE = both(lift=149, swing=6, fore=150, reach=6, shrug=0.010, point=26, side=0.034) | {
    "tip": 17,
    "bow": -6,
    "z": 0.030,
}
# The same with all that he has.
STRETCH = both(lift=156, swing=4, fore=157, reach=4, shrug=0.030, point=44, side=0.030) | {
    "tip": 26,
    "bow": -9,
    "z": 0.049,
}
SINK = both(lift=137, swing=14, fore=150, reach=14, shrug=0, point=0, side=0.036, splay=26) | {
    "tip": 8,
    "bow": 3,
    "z": -0.045,
}
# Hands together before his breast and knees bent, before it goes up.
GATHER = both(lift=38, swing=48, fore=118, reach=128, point=0, side=0.045, splay=22) | {
    "nod": 16,
    "bow": 11,
    "z": -0.040,
}
OPEN = both(lift=84, swing=46, fore=138, reach=62, point=8, side=0.042, splay=12) | {
    "nod": 0,
    "tip": 4,
    "bow": 2,
    "z": -0.008,
}
# On one knee, with a hand on the other.
KNEELS = {"yaw": 34} | left(front=0.150, side=0.075, splay=16, lift=34, swing=74, fore=66, reach=92)
KNEELS |= right(front=-0.175, side=0.060, splay=22, point=52, lift=12, swing=20, fore=20, reach=60)
# Up to here he gets when he does not know which way to turn.
HALF = both(lift=88, swing=14, fore=163, reach=10, shrug=0.008, side=0.050, splay=12) | {
    "tip": 5,
    "bow": -1,
    "z": -0.006,
}
SHRUG = both(lift=80, swing=16, fore=150, reach=20, shrug=0.030, side=0.050, splay=14) | {
    "tip": 2,
    "bow": 2,
    "z": -0.012,
}
PALMS = both(lift=30, swing=22, fore=94, reach=24, palm=1, side=0.052, splay=12) | {"nod": 22, "bow": 7, "z": -0.012}
SLUMP = both(lift=14, swing=18, fore=26, reach=58, shrug=-0.018, side=0.052, splay=16) | {
    "nod": 34,
    "bow": 15,
    "z": -0.026,
}
SIT = both(lift=36, swing=24, fore=62, reach=48, side=0.030, front=0.055, splay=88, point=10) | {
    "nod": 26,
    "bow": 17,
    "z": -0.428,
}
MUSE = both(lift=26, swing=20, fore=58, reach=52, side=0.030, front=0.055, splay=88, point=10) | {
    "nod": 4,
    "bow": 1,
    "z": -0.424,
}


def at_yaw(pose: Pose, yaw: float) -> Pose:
    return {**pose, "yaw": yaw}


def mirrored(pose: Pose) -> Pose:
    """The same to the other side."""
    turned = {"yaw", "twist", "lean", "look", "x"}
    other = {"l": "r", "r": "l"}
    return {
        name[:-1] + other[name[-1]]
        if name[-1] in other and name[:-1] + "l" in STAND and name[:-1] + "r" in STAND
        else name: -value if name in turned else value
        for name, value in pose.items()
    }


# How far he turns from the middle sun to one at the side, and how far when he trots across the picture.
ASIDE, ACROSS = 36, 80


class Key(NamedTuple):
    beat: float
    pose: Pose


def pose_at(keys: list[Key], beat: float) -> Pose:
    """Between two keys every joint goes its way at ease, and never beyond them."""
    if len(keys) == 1:
        return {**STAND, **keys[0].pose}
    beats = [key.beat for key in keys]
    now = np.clip(beat, beats[0], beats[-1])
    names = {name for key in keys for name in key.pose} | set(STAND)
    return {name: float(PchipInterpolator(beats, [{**STAND, **key.pose}[name] for key in keys])(now)) for name in names}


# ---- The trot

# How far a step carries him, in heights of himself, and the beats of two of them.
STRIDE, ROUND = facts()["suns"]["stride"], 16
# The beat of the trot in which he stops to look back, one knee in the air.
CAUGHT = 5


def trotting(beat: float, yaw: float = ACROSS) -> Pose:
    """Two earnest steps with high knees and a very straight back."""
    phase, stance = beat / ROUND, 0.36
    # Both feet leave the ground twice in a round.
    pose: Pose = {"yaw": yaw, "bow": -3, "z": 0.040 * abs(np.sin(2 * np.pi * phase + 0.35)) ** 1.3 - 0.016}
    reach = STRIDE * stance
    for foot, ahead in (("l", 0.0), ("r", 0.5)):
        t = (phase + ahead) % 1
        if t < stance:
            front, up, point = reach * (1 - 2 * t / stance), 0.0, -14 * (1 - t / stance) ** 3 + 34 * (t / stance) ** 4
        else:
            u = (t - stance) / (1 - stance)
            front = reach * (2 * u * u * (3 - 2 * u) - 1) + 0.075 * np.sin(np.pi * u) ** 2
            up = 0.215 * np.sin(np.pi * u**0.86) ** 1.25
            point = 34 + 14 * np.sin(np.pi * u) - 48 * u**2
        pose |= {f"side{foot}": 0.036, f"front{foot}": front, f"up{foot}": up, f"point{foot}": point, f"splay{foot}": 4}
    for hand, ahead in (("l", 0.5), ("r", 0.0)):
        # Elbows bent and tight at his sides, fists going up and down like a drill sergeant's.
        swing = np.cos(2 * np.pi * (phase + ahead) - 0.45)
        pose |= {
            f"lift{hand}": 6 + 32 * swing,
            f"swing{hand}": 86,
            f"fore{hand}": 116 + 22 * swing,
            f"reach{hand}": 104,
        }
        pose |= {f"shrug{hand}": 0.014, f"fist{hand}": 1}
    return pose | {"twist": 7 * np.sin(2 * np.pi * phase)}


# ---- The runs


class Run(NamedTuple):
    """A stretch of the performance: keys from its first beat on, and the beats at whose ends a drawing is made."""

    keys: list[Key]
    drawn: list[float]
    # Heights of himself that he moves in a beat towards where he faces.
    speed: float = 0
    # A round is played until the cloak comes round as well. Any other run may have to end as another begins.
    turns: int = 0
    ends_as: str = ""


# The wind comes in waves so many beats long.
GUST = 36


def every(step: float, last: float, first: float | None = None) -> list[float]:
    return [float(beat) for beat in np.arange(step if first is None else first, last + 0.01, step)]


def praising(yaw: float) -> Run:
    return Run([Key(0, at_yaw(PRAISE, yaw))], every(3, GUST - 3, 0), turns=5)


def dropping(yaw: float) -> Run:
    """Both arms fall, and he falls back on his heels."""
    wide = both(lift=104, swing=-4, fore=98, reach=-4, point=4, side=0.042) | {"tip": 6, "bow": 0, "z": -0.012}
    low = both(lift=6, swing=20, fore=16, reach=60, side=0.047, splay=16) | {"nod": 8, "bow": 4, "z": -0.026}
    return Run(
        [Key(0, at_yaw(PRAISE, yaw)), Key(4, at_yaw(wide, yaw)), Key(7, at_yaw(low, yaw)), Key(10, at_yaw({}, yaw))],
        every(2, 10),
    )


def raising(yaw: float, round_: str) -> Run:
    """Hands together, a breath, and up it goes, a little beyond what he can hold."""
    beyond = both(lift=153, swing=5, fore=154, reach=5, shrug=0.026, point=38, side=0.032) | {
        "tip": 22,
        "bow": -9,
        "z": 0.043,
    }
    keys = [
        (0, {}),
        (6, GATHER),
        (10, {**GATHER, "z": -0.050}),
        (14, OPEN),
        (18, PRAISE),
        (20, beyond),
        (25, PRAISE),
        (38, PRAISE),
    ]
    drawn = [2, 4, 6, 10, 12, 14, 16, 18, 20, 23, 26, 29, 32, 35, 38]
    return Run([Key(beat, at_yaw(pose, yaw)) for beat, pose in keys], [float(beat) for beat in drawn], ends_as=round_)


def stretching(yaw: float, round_: str) -> Run:
    """Once more, with all that he has. His arms tremble at the top."""
    shaken = [
        (at, {**STRETCH, "lean": 1.1 * sign, "liftl": 156 + 1.6 * sign, "liftr": 156 - 1.6 * sign})
        for at, sign in ((10, 1), (12, -1), (14, 1))
    ]
    keys = [(0, PRAISE), (4, SINK), (8, STRETCH), *shaken, (16, STRETCH), (21, PRAISE), (28, PRAISE)]
    drawn = [2, 4, 6, 8, 10, 12, 14, 17, 20, 24, 28]
    return Run([Key(beat, at_yaw(pose, yaw)) for beat, pose in keys], [float(beat) for beat in drawn], ends_as=round_)


def halting(yaw: float) -> Run:
    """He brakes with a straight leg, brings the other one up to it, and stands as if on parade."""
    brake = {**trotting(CAUGHT + 1), "yaw": yaw * 0.5 + ACROSS * 0.5, "lean": 0, "bow": -9, "z": -0.030}
    brake |= (
        left(front=0.13, up=0, point=-12)
        | right(front=-0.03, up=0, point=6)
        | both(lift=22, swing=70, fore=88, reach=96, fist=1)
    )
    return Run(
        [
            Key(0, trotting(CAUGHT)),
            Key(3, brake),
            Key(6, at_yaw(both(fist=0.6) | {"z": -0.016, "nod": 5}, yaw)),
            Key(9, at_yaw({}, yaw)),
        ],
        [2, 4, 6, 9],
    )


# Both feet on the rock and far apart, on his way to the left.
PARTED = both(fist=0.6, lift=16, swing=60, fore=58, reach=88) | {"yaw": ACROSS, "z": -0.040}
PARTED |= left(front=0.135, side=0.045, point=0) | right(front=-0.125, side=0.045, point=30, splay=14)
LONGING = {"twist": -46, "look": -50, "tip": 12, "bow": -5, "lean": 4}
LONGING |= left(lift=12, swing=30, fore=30, reach=60)
LONGING |= right(lift=78, swing=34, fore=122, reach=30, fist=0, shrug=0.010)

WAVER = {**OPEN, "z": -0.006, "nod": 0, "tip": 6}
LOOKS = {"look": 58, "nod": 34, "lean": -3}

RUNS: dict[str, Run] = {
    "praise": praising(0),
    "praise-aside": praising(ASIDE),
    "drop": dropping(0),
    "drop-aside": dropping(ASIDE),
    # Two steps on the spot for a sun that he faces already.
    "mark": Run(
        [
            Key(0, {}),
            Key(
                3,
                left(front=0.10, up=0.17, point=26)
                | right(lift=22, swing=80, fore=80, reach=100, fist=1)
                | left(fist=1)
                | {"z": 0.012},
            ),
            Key(6, both(fist=1) | {"z": -0.014}),
            Key(
                9,
                right(front=0.10, up=0.17, point=26)
                | left(lift=22, swing=80, fore=80, reach=100, fist=1)
                | right(fist=1)
                | {"z": 0.012},
            ),
            Key(12, both(fist=0.4) | {"z": -0.014}),
            Key(14, {}),
        ],
        every(2, 14),
    ),
    # Off to the left, and from the left to the right. Both end in the middle of the first step.
    "turn": Run(
        [Key(0, {}), Key(3, both(fist=1) | {"yaw": 26, "z": -0.022, "bow": 5}), Key(8, trotting(CAUGHT))], every(2, 8)
    ),
    "about": Run(
        [
            Key(0, at_yaw({}, ASIDE)),
            Key(3, both(fist=1) | {"yaw": 12, "z": -0.024, "bow": 6, "look": -26}),
            Key(10, mirrored(trotting(CAUGHT))),
        ],
        every(2, 10),
    ),
    # The first step is made, and he looks back at the sun that he leaves. One of his arms goes up by itself.
    "glance": Run(
        [
            Key(0, trotting(CAUGHT)),
            Key(4, {**PARTED, "bow": 5}),
            Key(8, {**PARTED, **LONGING}),
            Key(17, {**PARTED, **LONGING, "liftr": 96, "forer": 138, "tip": 15, "z": -0.046}),
            Key(21, {**PARTED, "bow": 9, "nod": 6}),
            Key(24, trotting(CAUGHT)),
        ],
        [2, 4, 6, 8, 12, 17, 19, 21, 24],
    ),
    "trot": Run(
        [Key(beat, trotting(CAUGHT + beat)) for beat in range(2 * ROUND + 1)],
        every(2, 2 * ROUND),
        speed=2 * STRIDE / ROUND,
    ),
    "halt": halting(0),
    "halt-aside": halting(ASIDE),
    "raise": raising(0, "praise"),
    "raise-aside": raising(ASIDE, "praise-aside"),
    "stretch": stretching(0, "praise"),
    "stretch-aside": stretching(ASIDE, "praise-aside"),
    # Arms stuck half-way, from the left sun to the right one, and then to neither.
    "sway": Run(
        [
            Key(0, at_yaw(WAVER, ASIDE)),
            Key(4, at_yaw({**WAVER, "z": -0.026, "look": -24}, ASIDE * 0.4)),
            Key(10, at_yaw(WAVER, -ASIDE - 3)),
            Key(14, at_yaw(WAVER, -ASIDE)),
        ],
        [2, 4, 6, 8, 10, 14],
    ),
    "stop": Run([Key(0, at_yaw(WAVER, -ASIDE)), Key(6, at_yaw(HALF, 4)), Key(10, HALF)], [2, 4, 6, 10]),
    # So there are two hands.
    "palms": Run([Key(0, HALF), Key(5, {**PALMS, "z": -0.022}), Key(8, PALMS)], every(2, 8)),
    "look": Run([Key(0, PALMS), Key(7, {**PALMS, **LOOKS})], [2, 4, 7]),
    "slump": Run([Key(0, PALMS), Key(9, SLUMP)], [2, 5, 9]),
    "sit": Run(
        [
            Key(0, SLUMP),
            Key(
                6, both(lift=26, swing=62, fore=62, reach=78, side=0.06, splay=34) | {"nod": 26, "bow": 24, "z": -0.13}
            ),
            Key(
                12,
                both(lift=46, swing=50, fore=80, reach=70, side=0.03, front=0.05, splay=58)
                | {"nod": 14, "bow": 26, "z": -0.30},
            ),
            Key(16, {**SIT, "z": -0.442, "bow": 8, "nod": 10} | both(lift=44, swing=34, fore=70, reach=54)),
            Key(21, {**SIT, "bow": 14}),
            Key(30, SIT),
        ],
        [2, 4, 6, 8, 10, 12, 14, 16, 18, 21, 25, 30],
        ends_as="sulk",
    ),
    "sulk": Run([Key(0, SIT), Key(12, {**SIT, "nod": 30, "bow": 19}), Key(24, SIT)], every(4, 20, 0), turns=4),
    "muse": Run([Key(0, SIT), Key(6, {**MUSE, "nod": 8, "bow": 4}), Key(12, MUSE)], [3, 6, 9, 12], ends_as="gaze"),
    "gaze": Run([Key(0, MUSE)], every(4.5, GUST - 4.5, 0), turns=5),
    # He leans over, plants one foot, and pushes himself up with a hand on that knee.
    "rise": Run(
        [
            Key(0, MUSE),
            Key(4, {**SIT, "yaw": 12, "bow": 27, "nod": 6, "z": -0.405} | both(lift=38, swing=62, fore=52, reach=74)),
            Key(9, {**KNEELS, "z": -0.262, "bow": 17, "nod": 10}),
            Key(14, {**KNEELS, "z": -0.205, "bow": 30, "nod": 2} | right(front=-0.13, point=42)),
            Key(
                19,
                {**KNEELS, "yaw": 17, "z": -0.075, "bow": 17, "nod": 4}
                | right(front=-0.06, side=0.055, point=16, splay=10)
                | left(front=0.05, lift=22, swing=60, fore=30, reach=80),
            ),
            Key(24, {"yaw": 4, "bow": 3, "z": -0.014}),
            Key(28, {}),
        ],
        [2, 4, 6, 8, 10, 13, 16, 18, 20, 23, 28],
        ends_as="raise",
    ),
}
# The half steps of that. Nobody has painted them: `cels.py` carries the strokes of the drawings beside them over.
RUNS["unfurl"] = RUNS["muse"]._replace(drawn=[4.5, 7.5, 10.5])
