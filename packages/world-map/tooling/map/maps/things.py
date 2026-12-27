"""What is cut out of the painting to move by itself, as `things.toml` tells it place by place, and what each kind of it
brings with it: which piece of the painting is looked at, about what it turns, and what one sees behind it.
"""

import tomllib
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ground import WINDOWS, Point

type Box = tuple[float, float, float, float]
type Outline = list[Point]


@dataclass(frozen=True)
class Part:
    """What moves in one piece, in the words of `life/movement.ts`. `more` holds what that wants to know besides."""

    kind: str
    hinge: Point
    end: Point
    # What of the thing it is, if not all: what lies west or east of a line, or inside an outline.
    beyond: tuple[str, float] | None = None
    outline: Outline | None = None
    more: dict[str, Any] = field(default_factory=dict)


@dataclass
class Thing:
    place: str
    name: str
    # The piece of the painting that its pictures are taken from: west, south, east and north.
    look: Box
    parts: list[Part]
    # The middle and the span of the whole to which it belongs.
    body: Point | None = None

    # ---- Its outline, beyond what the original of it says
    masked: bool = True
    # Outlines of what belongs to it as well, of what does not, and of all in which it lies.
    add: list[Outline] = field(default_factory=list)
    less: list[Outline] = field(default_factory=list)
    keep: Outline | None = None
    # An emblem in it is no hole.
    solid: bool = False
    # So many pixels more all round, for a hem of another colour.
    grow: int = 0
    # Only what is red belongs to it, so that no post and no bead beside it goes along.
    dyed: bool = False
    # A spirit has no outline: it is as dense as it is brighter than the dark water around it.
    glow: bool = False
    # Over so many pixels its rim is soft.
    soft: int = 1
    # Its rim is taken as it is, without the last traces of its colour beside it.
    plain: bool = False

    # ---- The ground behind it
    # It goes on evenly, as mist, light and still water do, but not from what stands inside of these outlines, or of
    # those that the window has of all that stands there (`fronts.py`).
    even: bool = False
    never: list[Outline] = field(default_factory=list)
    spares: bool = False
    # It leaves its place for good, so all of the ground is seen: light goes on from around, only the grain is made up.
    leaves: bool = False
    # It never goes farther than so many map units, so only a rim of the ground is ever seen.
    strays: float | None = None
    # Boxes in which upright lines go on behind it, and a parallel above which nothing is made of what lies below.
    folds: list[Box] = field(default_factory=list)
    level: float | None = None
    # Rock that can be told by eye: the outline of all of it, and pieces with the way to where they are taken from.
    clones: dict[str, Any] | None = None
    # Below this parallel nothing of it moves, and its shadow stays.
    rests_below: float | None = None
    # What lies before it and hides where it begins to move.
    beneath: list[str] = field(default_factory=list)
    # The picture of the ground is so many times smaller. If nothing is told, an even one has a quarter of the size.
    smaller: int | None = None

    # Pixels over which a part goes on under what holds it, and how far under a boat the water shows its lamps.
    joint: float = 9
    deep: float = 6.5
    # What `wheels.py` has to know of a wheel. A disc is a plate that turns in its frame: its middle and half axes.
    wheel: dict[str, Any] | None = None
    disc: Box | None = None

    @property
    def boat(self) -> bool:
        return any(part.kind == "boat" for part in self.parts)

    @property
    def turns(self) -> bool:
        """A wheel or a disc: it goes round where it was painted, and leaves no gap there."""
        return bool(self.wheel or self.disc)


def around(
    box: Box, west: float, south: float | None = None, east: float | None = None, north: float | None = None
) -> Box:
    """A box with a margin on each side, or with the first of them on all."""
    south, east, north = (west if margin is None else margin for margin in (south, east, north))
    return box[0] - west, box[1] - south, box[2] + east, box[3] + north


def across(box: Box) -> float:
    return (box[0] + box[2]) / 2


def up(box: Box, share: float) -> float:
    """The parallel at a share of the height of a box."""
    return box[1] + share * (box[3] - box[1])


# ---- The kinds. Each takes what is told of a thing by its own names, the box in which it lies first.


def banner(box: Box, **told) -> dict:
    part = Part("cloth", (across(box), box[3]), (across(box), box[1]), more=_taken(told, "loose"))
    return {"strays": 1.5, "solid": True, "grow": 1, "look": around(box, 3), "parts": [part], **told}


def flag(box: Box, hinge: Point, end: Point, loose: float = 2, **told) -> dict:
    return {"strays": 2.5, "look": around(box, 3), "parts": [Part("cloth", hinge, end, more={"loose": loose})], **told}


def awning(box: Box, **told) -> dict:
    part = Part("awning", (across(box), box[3]), (across(box), box[1]))
    return {"strays": 0.8, "look": around(box, 3), "parts": [part], **told}


def hanging(box: Box, hinge: Point | None = None, loose: float = 0.45, beside: Sequence[Outline] = (), **told) -> dict:
    """A bell or a lantern swings about what it hangs from. The larger and heavier, the less. What is `beside` it is no
    part of it and does not go on behind it."""
    hinge = hinge or (across(box), box[3])
    part = Part("hanging", hinge, (hinge[0], box[1]), more={"loose": loose})
    if beside:
        told |= {"less": beside, "never": beside}
    return {"strays": 1.5, "look": around(box, 3, 4), "parts": [part], **told}


def lantern(box: Box, above: float = 1.6, **told) -> dict:
    """It hangs from a hook so far above it."""
    return hanging(box, (across(box), box[3] + above), 1, **{"strays": 0.8, **told})


def cord(hook: Point, low: Point, **told) -> dict:
    """Something thin on a cord, with what is at its end: too fine for the models, so it is told by eye."""
    (x0, y0), (x1, y1) = hook, low
    half, tail = 0.275, 0.32
    line = [(x0 - half, y0), (x0 + half, y0), (x1 + half, y1 + 2.2), (x1 + tail, y1 + 1.6), (x1 + tail, y1 + 0.4)]
    line += [(x1, y1), (x1 - tail, y1 + 0.4), (x1 - tail, y1 + 1.6), (x1 - half, y1 + 2.2)]
    box = min(x0, x1) - tail, y1, max(x0, x1) + tail, y0
    return hanging(box, hook, 1, **{"even": True, "masked": False, "add": [line], **told})


def boat(box: Box, **told) -> dict:
    """`course` holds the two ends of its way, measured from where it was painted."""
    middle = across(box), up(box, 0.22)
    part = Part("boat", middle, (box[2], middle[1]), more=_taken(told, "course"))
    return {"look": around(box, 5, 9, 5, 3), "parts": [part], **told}


def bird(box: Box, flock: Point, **told) -> dict:
    """A small bird, wings up. Its flock is the middle of its round and half the width of that."""
    middle = across(box), up(box, 0.28)
    part = Part("bird", middle, (box[2], middle[1]))
    return {"leaves": True, "look": around(box, 9), "body": flock, "parts": [part], **told}


def ghost(box: Box, foot: Point, head: Point, **told) -> dict:
    part = Part("ghost", foot, head)
    return {"glow": True, "even": True, "smaller": 2, "look": around(box, 3), "parts": [part], **told}


def sleeper(box: Box, foot: Point, back: Point, **told) -> dict:
    """A beast that breathes in its sleep."""
    still = foot[1] + 0.4 * (back[1] - foot[1])
    part = Part("sleeper", foot, back)
    return {"strays": 0.7, "rests_below": still, "look": around(box, 3), "parts": [part], **told}


def beast(middle: float, west: list[Point], east: list[Point], tail: list[Point], tip: Outline, **told) -> dict:
    """A winged one with a tail: the hinge and the end of each, the tail inside of its outline. Each half is a wing with
    its share of the body."""
    wings = [Part("wing", *west, beyond=("west", middle)), Part("wing", *east, beyond=("east", middle))]
    return {"parts": [Part("tail", *tail, outline=tip), *wings], **told}


def adrift(box: Box, loose: float = 1, **told) -> dict:
    """What lies on the water gives with it."""
    middle = across(box), up(box, 0.4)
    part = Part("adrift", middle, (box[2], middle[1]), more={"loose": loose})
    return {"strays": 1.6, "even": True, "look": around(box, 4), "parts": [part], **told}


def lotus(box: Box, foot: Point, heart: Point, **told) -> dict:
    part = Part("stalk", foot, heart, more={"loose": 1})
    return {"strays": 2.4, "even": True, "smaller": 2, "look": around(box, 5, 4), "parts": [part], **told}


def isle(box: Box, falls: Sequence[Outline] = (), **told) -> dict:
    """Land in the air. The falls that come down from it go with it and go on running."""
    west, south, east, north = box
    middle = across(box), (south + north) / 2
    lowest = min([south, *(y - 1 for fall in falls for _, y in fall)])
    parts = [Part("isle", middle, (east, middle[1]))]
    parts += [Part("isle", fall[0], (fall[0][0], fall[-1][1]), outline=fall, more={"runs": True}) for fall in falls]
    own = {"look": (west - 5, lowest - 4, east + 5, north + 5), "body": (*middle, east - west), "parts": parts}
    return {"strays": 2.8, "solid": True, "even": True, **own, **told}


def disc(at: Point, half: Point, turn: float, **told) -> dict:
    """Nothing shows behind it, so it needs no ground."""
    (east, north), (wide, high) = at, half
    part = Part("disc", at, (east + wide, north), more={"turn": turn, "flat": high / wide})
    look = east - wide - 1, north - high - 1, east + wide + 1, north + high + 1
    return {"look": look, "disc": (*at, *half), "masked": False, "parts": [part], **told}


def wheel(look: Box, **told) -> dict:
    return {"look": look, "masked": False, "parts": [], "wheel": {"look": look, **told}}


def other(parts: list[dict], **told) -> dict:
    """Something that is only once on the map."""
    made = []
    for part in parts:
        own = {key: part.pop(key) for key in ("kind", "hinge", "end", "outline") if key in part}
        made.append(Part(**own, more=part))
    return {"parts": made, **told}


KINDS = {
    made.__name__: made
    for made in (
        *(banner, flag, awning, hanging, lantern, cord, boat, bird, ghost, sleeper, beast, adrift, lotus, isle),
        *(disc, wheel, other),
    )
}


def _taken(told: dict, key: str) -> dict:
    return {key: told.pop(key)} if key in told else {}


def _tuples(value: Any) -> Any:
    """Points are tuples wherever they stand."""
    if isinstance(value, list):
        inner = [_tuples(each) for each in value]
        return tuple(inner) if all(isinstance(each, int | float) for each in inner) else inner
    return {key: _tuples(each) for key, each in value.items()} if isinstance(value, dict) else value


@dataclass
class Place:
    """What lies on one sheet."""

    name: str
    # The window in which it is shown.
    view: tuple[float, float, float]
    things: dict[str, Thing]
    # Outlines of what is no water though it shines like it.
    dry: list[Outline]
    # Whether its boats draw a wake behind them.
    wake: bool


def places() -> dict[str, Place]:
    """All of them, in the order of the table."""
    out = {}
    for name, told in _tuples(tomllib.loads((Path(__file__).parent / "things.toml").read_text())).items():
        everywhere, things = told.get("all", {}), {}
        for thing, own in told["things"].items():
            own = {**everywhere, **own}
            things[thing] = Thing(name, thing, **KINDS[own.pop("kind")](**own))
        out[name] = Place(
            name, told.get("view", WINDOWS.get(name)), things, told.get("dry", []), told.get("wake", False)
        )
    return out
