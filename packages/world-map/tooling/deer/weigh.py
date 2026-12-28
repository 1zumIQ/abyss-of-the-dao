"""Gives the clods that `physics.py` has moved the weight of land. After that.

    uv run deer/weigh.py

In a world as large as this the bodies of a game still behave like pebbles: some are flung about, some hang on the deer,
and some are knocked aside within a single frame. What does so slides off to the front and falls instead, turning
slowly. Then each follows its way no faster than something so heavy can be set in motion. No slab of the coast stands on
its edge. Writes `weighed.npz`.
"""

import pickle
from dataclasses import dataclass

import numpy as np

from clods import kept_clods
from kit.physics import RATE
from space import MADE, made

# How far the slabs of the coast lean over at most, or they would stand on end in the water: as they are thrown about,
# and then once more on the way that they take. **Both together leave 26 degrees**, so whoever wants more raises both.
STEEPEST_THROWN, STEEPEST = np.radians(44), np.radians(38)
# How eagerly a clod follows its way, and by how much its speed and its turning can change at most, in space, in the
# square of a second.
EAGER, HARDEST, HARDEST_TURN = 15.0, 24.0, 16.0


@dataclass(frozen=True)
class Bounds:
    """What is still believed of a clod: how fast and high it goes, how far it is pushed aside, after how many seconds
    it lies lower than `gone`, from when on it slides if it does not, how deep it has to be to stay there, and how fast
    it falls then."""

    fast: float
    high: float
    aside: float
    late: float
    gone: float
    slides: float
    sunk: float
    falls: float


FOREST = Bounds(6.0, 3.6, 2.6, 2.7, -0.3, 1.25, -1.3, 3.4)
COAST = Bounds(4.6, 1.1, 1.7, 0.95, -0.8, 0.62, -0.75, 5.6)


def slides_from(place: np.ndarray, free: int, bounds: Bounds) -> int | None:
    """The frame from which on a clod has to go its own way, if there is one."""
    last = len(place) - 1
    speed = np.linalg.norm(np.gradient(place, 1 / RATE, axis=0), axis=1)
    aside = np.hypot(place[:, 0] - place[0, 0], place[:, 1] - place[0, 1])
    wild = (speed > bounds.fast) | (place[:, 2] > bounds.high) | (aside > bounds.aside)
    wild = np.nonzero(wild & (place[:, 2] > -0.5))[0]
    when = [max(int(wild[0]) - 5, free)] if len(wild) else []
    if place[min(int(free + bounds.late * RATE), last), 2] > bounds.gone:
        when.append(min(int(free + bounds.slides * RATE), last))
    # What has gone down stays there.
    sunk = np.nonzero(place[free:, 2] < bounds.sunk)[0]
    if len(sunk) and (place[free + sunk[0] :, 2] > place[free + sunk[0], 2] + 0.05).any():
        when.append(free + int(sunk[0]))
    return min(when) if when and min(when) < last else None


def turned_by(turn: np.ndarray, first: np.ndarray) -> np.ndarray:
    """Quaternions (w, x, y, z), each after a first one."""
    w, v = first[0], first[1:]
    real = turn[:, :1] * w - (turn[:, 1:] * v).sum(1, keepdims=True)
    return np.concatenate([real, turn[:, :1] * v + w * turn[:, 1:] + np.cross(turn[:, 1:], v)], 1)


def about(axis: np.ndarray, angle: np.ndarray) -> np.ndarray:
    return np.concatenate([np.cos(angle / 2)[:, None], np.sin(angle / 2)[:, None] * axis], 1)


def tame(place: np.ndarray, turn: np.ndarray, number: int, free: int, bounds: Bounds) -> bool:
    """Sends a clod that misbehaves off to the front."""
    begins = slides_from(place, free, bounds)
    if begins is None:
        return False
    own = np.random.default_rng(number)
    speed = np.gradient(place, 1 / RATE, axis=0)[begins]
    speed = speed * min(1.0, 1.6 / max(np.linalg.norm(speed), 1e-6))
    since = np.maximum(np.arange(len(place)) - begins, 0) / RATE
    way = np.stack(
        [
            own.uniform(-0.25, 0.25) * since**2 * 0.5,
            -(0.25 * since + 0.55 * since**2),
            -0.5 * bounds.falls * since**2 * (1 - np.exp(-since / 0.25)),
        ],
        1,
    )
    way = place[begins] + speed * (0.5 * (1 - np.exp(-since / 0.5)))[:, None] + way
    axis = np.array([1.0, own.normal() * 0.35, own.normal() * 0.3])
    axis /= np.linalg.norm(axis)
    angle = own.uniform(0.5, 1.2) * (since - 0.3 * (1 - np.exp(-since / 0.3)))
    place[begins:] = way[begins:]
    turn[begins:] = turned_by(about(axis, angle), turn[begins])[begins:]
    return True


def less_steep(turn: np.ndarray) -> np.ndarray:
    turn = turn * np.sign(np.where(turn[:, :1] == 0, 1, turn[:, :1]))
    angle = 2 * np.arccos(np.clip(turn[:, 0], -1, 1))
    axis = turn[:, 1:] / np.maximum(np.linalg.norm(turn[:, 1:], axis=1, keepdims=True), 1e-9)
    return about(axis, STEEPEST_THROWN * np.tanh(angle / STEEPEST_THROWN))


def follows(way: np.ndarray, hardest: float) -> np.ndarray:
    """Something heavy goes along a way (clod, frame, number): it is drawn towards that, but only so hard."""
    out, now, speed, step = way.copy(), way[:, 0].copy(), np.zeros_like(way[:, 0]), 1 / RATE / 2
    for frame in range(1, way.shape[1]):
        for _ in range(2):
            pull = EAGER * EAGER * (way[:, frame] - now) - 2 * EAGER * speed
            pull *= np.minimum(1, hardest / np.maximum(np.linalg.norm(pull, axis=1, keepdims=True), 1e-9))
            speed += pull * step
            now += speed * step
        out[:, frame] = now
    return out


def calmer(place: np.ndarray, turn: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """A slab of the coast leans over so far and then goes down as it is. And what is still there when the foot has been
    set down follows it soon."""
    w = np.abs(turn[..., 0]).clip(0, 1)
    angle = 2 * np.arccos(w)
    less = np.sin(STEEPEST * (1 - np.exp(-angle / STEEPEST)) / 2) / np.maximum(np.sqrt(1 - w * w), 1e-6)
    axis = turn[..., 1:] * np.sign(turn[..., :1] + 1e-12) * np.where(angle > 1e-4, less, 1.0)[..., None]
    real = np.sqrt(np.maximum(1 - (axis**2).sum(-1, keepdims=True), 0))
    late = np.maximum(np.arange(place.shape[1]) / RATE - 4.85, 0)
    place[..., 2] -= (3.4 * late**2).astype(np.float32)
    return place, np.concatenate([real, axis], -1)


if __name__ == "__main__":
    job = pickle.loads(made("ground", "loose.pkl").read_bytes())
    of_coast = np.array([clod.of_coast for clod in kept_clods()])
    moved = np.load(made("ground", "moved.npz"))
    place, turn = moved["place"].astype(float), moved["turn"].astype(float)
    tamed = 0
    for i, body in job["bodies"].items():
        tamed += tame(place[i], turn[i], i, body["free"], COAST if of_coast[i] else FOREST)
        if of_coast[i]:
            turn[i] = less_steep(turn[i])
    place, turn = (values.astype(np.float32).astype(float) for values in (place, turn))
    # A turn and its opposite are the same: it takes the nearer way.
    for frame in range(1, turn.shape[1]):
        turn[:, frame] *= np.where((turn[:, frame] * turn[:, frame - 1]).sum(-1, keepdims=True) < 0, -1, 1)
    heavy, turns = follows(place, HARDEST), follows(turn, HARDEST_TURN)
    turns[:, 1:] /= np.linalg.norm(turns[:, 1:], axis=2, keepdims=True)
    ways, turns = heavy.astype(np.float32), turns.astype(np.float32)
    ways[of_coast], turns[of_coast] = calmer(ways[of_coast], turns[of_coast].astype(float))
    np.savez(MADE / "weighed.npz", place=ways, turn=turns)

    def fastest(way: np.ndarray) -> float:
        return float(np.linalg.norm(np.diff(way, axis=1), axis=2).max() * 100)

    print(f"{tamed} of {len(job['bodies'])} slide off to the front")
    before, after = fastest(place), fastest(heavy)
    print(f"the farthest step in a sixtieth of a second was {before:.0f} canvas pixels and is {after:.0f}")
