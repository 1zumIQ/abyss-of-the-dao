"""Draws grey dummies that show the painter how 苏灿灿 stands in every drawing of a sheet, and where her sword is.

    uv run python -m explosion.poses [SHEET ...]

`poses.toml` has the poses and the sheets. They go to `.daoyuan/world-map/explosion/<sheet>-poses.webp`, where
`kit/paint.py` finds them as `made/<sheet>-poses`. All of them have her measures: 1.35 m are 2.33 亿里, and her head is
a quarter of that less a little. Elbows and knees follow from hands and feet.
"""

import re
import sys
import tomllib
from concurrent.futures import ProcessPoolExecutor
from math import atan2, cos, degrees, hypot, radians, sin
from typing import NamedTuple

import cv2
import numpy as np

from kit.paths import MADE, TOOLING
from kit.pictures import keep

# How many pixels a plan has, how many of them an 亿里 and how many columns and rows, unless its sheet says otherwise,
# and how far over the lower edge of its cell the ground lies, in 亿里.
WIDE, HIGH, UNIT, GRID, GROUND = 2496, 1664, 160, (4, 3), 0.26
# Drawn so many times larger and then made smaller, for smooth edges.
FINER = 2
# In 亿里: from the hips to the shoulders, half the width of these seen from the front, from there to the chin, half her
# head, and the two parts of an arm and of a leg.
BACK, SHOULDERS, NECK, HEAD = 0.60, 0.20, 0.13, (0.215, 0.28)
ARM, LEG = (0.37, 0.41), (0.51, 0.47)
# The knot of her hair sits at the back of her head, high up.
KNOT = -0.17, 0.24
MAGENTA, NEAR, FAR, LINE, ROD = (255, 0, 255), (178, 174, 174), (138, 134, 134), (96, 90, 90), (255, 0, 0)

Spot = tuple[float, float]


class Pose(NamedTuple):
    hip: Spot
    lean: float
    nod: float
    turn: float
    look: float
    near: Spot
    far: Spot
    feet: tuple[tuple[float, ...], tuple[float, ...]]
    rod: tuple[float, float, float] | None
    long: float
    behind: bool
    over: bool


LISTED = tomllib.loads((TOOLING / "explosion/poses.toml").read_text())


def pose_of(name: str) -> Pose:
    own = dict(LISTED["pose"][name])
    base = pose_of(own.pop("as"))._asdict() if "as" in own else {"rod": None, "long": 0, "behind": False, "over": False}
    if own.get("rod") == []:
        own["rod"] = None
    return Pose(**{**base, **own})


def between(one: Pose, other: Pose, share: float) -> Pose:
    def mixed(a: object, b: object) -> object:
        if a is None or b is None or isinstance(a, bool):
            return a if share < 0.5 else b
        if isinstance(a, (list, tuple)):
            return tuple(mixed(x, y) for x, y in zip(a, b, strict=True))
        return a + (b - a) * share

    mix = Pose(*(mixed(a, b) for a, b in zip(one, other, strict=True)))
    # A rod that stands in the ground and one that is held are told in two ways.
    if one.long != other.long:
        nearer = one if share < 0.5 else other
        mix = mix._replace(long=nearer.long, rod=nearer.rod)
    return mix


def cell(told: str) -> Pose:
    found = re.fullmatch(r"([\w-]+)(?:~([\w-]+) (\.\d+))?", told)
    if not found:
        raise SystemExit(f"What is {told!r}?")
    one, other, share = found.groups()
    return between(pose_of(one), pose_of(other), float(share)) if other else pose_of(one)


class Joints(NamedTuple):
    """Where her body is, in 亿里 from the middle between her feet: along her back and across her shoulders, both as
    ways, the root of her neck, the middle of her head, which way that points, and the knot of her hair."""

    up: Spot
    across: Spot
    neck: Spot
    head: Spot
    tip: Spot
    knot: Spot


def joints(pose: Pose) -> Joints:
    lean, nod, turn, look = (radians(one) for one in (pose.lean, pose.lean + pose.nod, pose.turn, pose.look))
    up, tip = (sin(lean), cos(lean)), (sin(nod), cos(nod))
    broad = SHOULDERS * abs(sin(turn)) + 0.03
    neck = pose.hip[0] + up[0] * BACK, pose.hip[1] + up[1] * BACK
    low, high = NECK * 0.6, NECK * 0.4 + HEAD[1]
    head = neck[0] + up[0] * low + tip[0] * high, neck[1] + up[1] * low + tip[1] * high
    return Joints(
        up, (up[1] * broad, -up[0] * broad), neck, head, tip, on_head(head, tip, KNOT[0] * cos(look), KNOT[1])
    )


def on_head(head: Spot, tip: Spot, x: float, y: float) -> Spot:
    return head[0] + x * tip[1] + y * tip[0], head[1] - x * tip[0] + y * tip[1]


def bent(root: Spot, end: Spot, parts: Spot, side: int) -> tuple[Spot, Spot]:
    """Where the joint between the two parts of a limb is, and its end, which is nearer where it cannot be reached."""
    dx, dy = end[0] - root[0], end[1] - root[1]
    far = max(hypot(dx, dy), 1e-6)
    reach = min(far, (parts[0] + parts[1]) * 0.995)
    end = root[0] + dx / far * reach, root[1] + dy / far * reach
    along = (parts[0] ** 2 - parts[1] ** 2 + reach**2) / (2 * reach)
    off = max(parts[0] ** 2 - along**2, 0) ** 0.5 * side
    x, y = dx / far, dy / far
    return (root[0] + x * along - y * off, root[1] + y * along + x * off), end


class Sheet:
    def __init__(self, unit: int) -> None:
        self.paint = np.full((HIGH * FINER, WIDE * FINER, 3), MAGENTA, np.uint8)
        self.zero = (0.0, 0.0)
        self.unit = unit * FINER

    def at(self, spot: Spot) -> tuple[int, int]:
        return round(self.zero[0] + spot[0] * self.unit), round(self.zero[1] - spot[1] * self.unit)

    def limb(self, spots: list[Spot], wide: tuple[float, ...], tone: tuple[int, int, int]) -> None:
        unit = self.unit
        for rim, colour in ((0.018, LINE), (0, tone)):
            for (a, b), (thick, thin) in zip(
                zip(spots, spots[1:], strict=False), zip(wide, wide[1:], strict=False), strict=True
            ):
                (ax, ay), (bx, by) = self.at(a), self.at(b)
                turn = atan2(by - ay, bx - ax)
                r, s = (thick + rim) * unit, (thin + rim) * unit
                sine, cosine = sin(turn), cos(turn)
                hull = [
                    (ax - r * sine, ay + r * cosine),
                    (bx - s * sine, by + s * cosine),
                    (bx + s * sine, by - s * cosine),
                    (ax + r * sine, ay - r * cosine),
                ]
                cv2.fillPoly(self.paint, [np.int32(np.round(hull))], colour)
                cv2.circle(self.paint, (ax, ay), round(r), colour, -1)
                cv2.circle(self.paint, (bx, by), round(s), colour, -1)

    def rod(self, pose: Pose) -> None:
        if not pose.rod:
            return
        x, y, turn = pose.rod
        way = cos(radians(turn)), sin(radians(turn))
        ends = (0, pose.long) if pose.long else (-0.20, 0.72)
        a, b = ((x + way[0] * end, y + way[1] * end) for end in ends)
        cv2.line(self.paint, self.at(a), self.at(b), ROD, round(0.05 * self.unit))

    def dummy(self, pose: Pose) -> None:
        look, turn = radians(pose.look), radians(pose.turn)
        _, across, neck, middle, tip, knot = joints(pose)
        # With both hands over her head her shoulders come up.
        lift, reach = (0.07, 1.1) if pose.over else (-0.05, 1)
        shoulders = [
            (neck[0] - across[0], neck[1] - across[1] + lift),
            (neck[0] + across[0], neck[1] + across[1] + lift),
        ]
        hips = [
            (pose.hip[0] - across[0] * 0.5, pose.hip[1] - across[1] * 0.5),
            (pose.hip[0] + across[0] * 0.5, pose.hip[1] + across[1] * 0.5),
        ]

        def arm(which: int) -> None:
            hand, shoulder = (pose.near, pose.far)[which], shoulders[which]
            # An elbow points away from a hand that is up. That of a right arm that hangs down is always behind her.
            behind = hand[0] >= shoulder[0] or (which == 0 and hand[1] < shoulder[1] - 0.3)
            side = (1, -1)[which] if pose.over else -1 if behind else 1
            elbow, end = bent(shoulder, hand, (ARM[0] * reach, ARM[1] * reach), side)
            tone = (NEAR, FAR)[which]
            self.limb([shoulders[which], elbow, end], (0.082, 0.070, 0.058), tone)
            self.limb([end, end], (0.066, 0.066), tone)

        def leg(which: int) -> None:
            foot = pose.feet[which]
            ankle = foot[0], foot[1] + 0.07
            # Knees bend the way she faces, and upwards where she lies.
            knee, end = bent(hips[which], ankle, LEG, 1)
            tone = (NEAR, FAR)[which]
            self.limb([hips[which], knee, end], (0.105, 0.085, 0.066), tone)
            down = atan2(end[1] - knee[1], end[0] - knee[0])
            ahead = down + radians(90) if abs(degrees(down) + 90) > 50 and len(foot) == 2 else 0
            toe = (
                end[0] + 0.17 * cos(ahead) * max(cos(turn), 0.55),
                end[1] + 0.17 * sin(ahead) - (0.03 if ahead == 0 else 0),
            )
            self.limb([end, toe], (0.066, 0.048), tone)

        if pose.behind:
            self.rod(pose)
        leg(1)
        if pose.over or not pose.behind:
            # The far arm lies behind the body, and the sword before both.
            arm(1)
        leg(0)
        chest = [(neck[0] - across[0], neck[1] - across[1]), (neck[0] + across[0], neck[1] + across[1])]
        body = [
            chest[0],
            chest[1],
            (hips[1][0] + across[0] * 0.55, hips[1][1] + across[1] * 0.55),
            (hips[0][0] - across[0] * 0.55, hips[0][1] - across[1] * 0.55),
        ]
        wide = 0.07 * self.unit
        hull = np.int32([self.at(spot) for spot in body])
        for rim, colour in ((0.018 * self.unit, LINE), (0, NEAR)):
            cv2.polylines(self.paint, [hull], True, colour, round(2 * (wide + rim)), cv2.LINE_8)
        cv2.fillPoly(self.paint, [hull], NEAR)
        if pose.over:
            # Both arms go up behind her head, which leaves her face free.
            arm(0)
        self.limb([neck, middle], (0.066, 0.060), NEAR)
        tilt = degrees(atan2(tip[0], tip[1]))
        axes = HEAD[0] * self.unit, HEAD[1] * self.unit
        spot = self.at(middle)

        def on_face(x: float, y: float) -> tuple[int, int]:
            return self.at(on_head(middle, tip, x, y))

        cv2.circle(self.paint, self.at(knot), round(0.085 * self.unit), LINE, -1)
        cv2.ellipse(self.paint, spot, (round(axes[0] + 9), round(axes[1] + 9)), tilt, 0, 360, LINE, -1)
        cv2.ellipse(self.paint, spot, (round(axes[0]), round(axes[1])), tilt, 0, 360, NEAR, -1)
        # Eyes and nose say which way she looks.
        for eye in (-1, 1):
            x = HEAD[0] * cos(look) * 0.72 + eye * 0.085 * sin(look)
            if abs(cos(look)) < 0.93 or eye * cos(look) > 0:
                cv2.circle(self.paint, on_face(x, 0.02), round(0.026 * self.unit), LINE, -1)
        nose = HEAD[0] * cos(look)
        cv2.line(self.paint, on_face(nose * 0.96, 0.0), on_face(nose * 1.12, -0.075), LINE, round(0.03 * self.unit))
        if pose.over:
            return
        if not pose.behind:
            self.rod(pose)
        else:
            arm(1)
        arm(0)


class Place(NamedTuple):
    """One drawing of a sheet: how she stands in it, its row and column, and where the middle between her feet is, in
    pixels of the plan."""

    pose: Pose
    row: int
    column: int
    foot: Spot


class Plan(NamedTuple):
    """How a sheet is laid out: the size of its cells and of an 亿里, in pixels, and its drawings in reading order."""

    across: float
    down: float
    unit: int
    places: list[Place]


def plan(name: str) -> Plan:
    told = LISTED["sheet"][name]
    columns, rows = told.get("grid", GRID)
    across, down, unit = WIDE / columns, HIGH / rows, told.get("unit", UNIT)
    places = []
    for index, one in enumerate(told["cells"]):
        row, column = divmod(index, columns)
        foot = (column + told["stands"][row]) * across, (row + 1) * down - GROUND * unit
        places.append(Place(cell(one), row, column, foot))
    return Plan(across, down, unit, places)


def drawn(name: str) -> np.ndarray:
    laid = plan(name)
    sheet = Sheet(laid.unit)
    for place in laid.places:
        sheet.zero = place.foot[0] * FINER, place.foot[1] * FINER
        sheet.dummy(place.pose)
    return cv2.resize(sheet.paint, (WIDE, HIGH), interpolation=cv2.INTER_AREA)


def put(name: str) -> None:
    keep(drawn(name), MADE / "explosion" / f"{name}-poses.webp")
    print(f"{name}-poses is drawn", flush=True)


if __name__ == "__main__":
    names = sys.argv[1:] or list(LISTED["sheet"])
    with ProcessPoolExecutor(6) as hands:
        list(hands.map(put, names))
