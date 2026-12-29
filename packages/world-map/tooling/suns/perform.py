"""Plays all runs of the pilgrim one after the other, so that his cloak goes from each into the next, and keeps the
clay figure of every drawing.
"""

from functools import cache
from typing import NamedTuple

import numpy as np

from suns.clay import Mesh, Pose, body_of, clay_of, joined, turned
from suns.cloak import Cloak, collar
from suns.poses import ASIDE, GUST, RUNS, Run, pose_at

# How hard the wind of the suns blows, in heights of himself a second.
WIND = 1.15
# Which run has gone before, and at which of its beats this one takes over. A round begins from a cloak at rest.
AFTER = {
    "drop": ("praise", 0),
    "drop-aside": ("praise-aside", 0),
    "mark": ("drop", 10),
    "turn": ("drop", 10),
    "about": ("drop-aside", 10),
    "glance": ("turn", 8),
    "trot": ("glance", 24),
    "halt": ("trot", 32),
    "halt-aside": ("trot", 32),
    "raise": ("halt", 9),
    "raise-aside": ("halt-aside", 9),
    "stretch": ("praise", 0),
    "stretch-aside": ("praise-aside", 0),
    "sway": ("raise-aside", 14),
    "stop": ("sway", 14),
    "palms": ("stop", 10),
    "look": ("palms", 8),
    "slump": ("palms", 8),
    "sit": ("slump", 9),
    "muse": ("sulk", 0),
    "unfurl": ("sulk", 0),
    "rise": ("gaze", 0),
}
# Beats in which he stands still before such a run begins, for his cloak comes to hang down in that time.
WAITS = {"sway": 12, "stop": 12, "slump": 20}


# Rounds in which he sits.
SAT = "sulk", "gaze"


class Drawn(NamedTuple):
    """One drawing in clay."""

    mesh: Mesh
    pose: Pose


class Played(NamedTuple):
    drawings: list[Drawn]
    # The cloak at each beat, to go on from.
    states: dict[int, tuple[np.ndarray, ...]]


def wind_of(name: str) -> np.ndarray:
    """It comes from the sun that he turns to, a little upwards, for the rock is hot."""
    away = turned(np.array([0.0, 0, 1]), ASIDE if name.endswith("aside") else 0) @ np.array([0.10, -1.0, 0.16])
    # As he trots he makes a wind of his own, and behind his back when he sits there is little of it.
    return (
        WIND
        * away
        * (
            0.35
            if name in ("trot", "halt", "halt-aside", "rise")
            else 0.22
            if name in ("sit", "sulk", "muse", "unfurl")
            else 0.07
            if name == "gaze"
            else 1.0
        )
    )


def hair_back(pose: Pose) -> np.ndarray:
    head = turned(np.array([0.0, 0, 1]), pose["yaw"] + pose["twist"] + pose["look"]) @ np.array([0, -1.0, 0])
    way = head + np.array([0, 0, 0.55])
    return way / np.linalg.norm(way)


def state_of(cloak: Cloak) -> tuple[np.ndarray, ...]:
    return cloak.spots.copy(), cloak.before.copy(), cloak.tuft.copy(), cloak.tuft_before.copy()


def begin(cloak: Cloak, state: tuple[np.ndarray, ...]) -> None:
    cloak.spots, cloak.before, cloak.tuft, cloak.tuft_before = (part.copy() for part in state)


def placed(run: Run, beat: float) -> Pose:
    """His pose at a beat, and how far a trot has carried him by then."""
    pose = pose_at(run.keys, beat)
    far = run.speed * beat
    turn = np.radians(pose["yaw"])
    return {**pose, "x": pose["x"] - far * np.sin(turn), "y": pose["y"] + far * np.cos(turn)}


def drawing(cloak: Cloak, pose: Pose, spots: np.ndarray | None = None) -> Drawn:
    body = body_of(pose)
    mesh = joined([clay_of(body, pose, cloak.tuft, collar(body, 0.003)), cloak.mesh(spots)])
    # Where he is on the ground is for the map to say.
    return Drawn(mesh._replace(spots=mesh.spots - np.array([pose["x"], pose["y"], 0])), pose)


@cache
def played(name: str) -> Played:
    run, wind = RUNS[name], wind_of(name)
    first = placed(run, 0)
    cloak = Cloak(body_of(placed(RUNS["sit"], 0) if name in SAT else first))
    if name in AFTER:
        before, beat = AFTER[name]
        start = placed(RUNS[before], beat)
        state = played(before).states[beat]
        shift = np.array([first["x"] - start["x"], first["y"] - start["y"], 0])
        begin(cloak, tuple(part + shift for part in state))
    if name in SAT:
        # A cloak that is hung on somebody who sits already would lie over his head. It comes down with him in still
        # air, and lies evenly on both sides.
        for beat in range(150):
            down = placed(RUNS["sit"], beat / 3)
            cloak.step(body_of(down), hair_back(down), np.zeros(3), 0, GUST)
            cloak.even()
    for beat in range(-WAITS.get(name, 0 if name in AFTER or name in SAT else 48), 0):
        cloak.step(body_of(first), hair_back(first), wind, beat, GUST)
    last = GUST if run.turns else round(run.keys[-1].beat)
    for beat in range(-GUST * (run.turns - 1) if run.turns else 0, 0):
        cloak.step(body_of(placed(run, beat % GUST)), hair_back(first), wind, beat, GUST)
        if name in SAT:
            cloak.even()
    states = {0: state_of(cloak)}
    if run.ends_as:
        goal = played(run.ends_as).states[0]
        drift = max(run.drawn[-1] - 16, 0)
    drawings = [drawing(cloak, first)] if run.drawn[0] == 0 else []
    halves = {}
    for beat in range(1, last + 1):
        pose = placed(run, beat)
        before = cloak.spots.copy()
        # A run that ends in a round has the wind that this begins with.
        cloak.step(body_of(pose), hair_back(pose), wind, beat - (last if run.ends_as else 0), GUST)
        if name in SAT:
            cloak.even()
        if run.ends_as:
            share = np.clip((beat - drift) / (last - drift), 0, 1)
            pull = share * share * (3 - 2 * share)
            if pull > 0:
                now = state_of(cloak)
                begin(cloak, tuple(a + (b - a) * pull for a, b in zip(now, goal, strict=True)))
        states[beat] = state_of(cloak)
        halves[beat - 0.5] = (before + cloak.spots) / 2
        for wanted in run.drawn:
            if wanted == beat:
                drawings.append(drawing(cloak, pose))
            elif wanted == beat - 0.5:
                drawings.append(drawing(cloak, placed(run, wanted), halves[wanted]))
    if len(drawings) != len(run.drawn):
        raise ValueError(f"{name} has {len(drawings)} drawings and not {len(run.drawn)}")
    return Played(drawings, states)
