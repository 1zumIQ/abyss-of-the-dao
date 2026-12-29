"""The golden figure with three heads and six arms: its layout for the painter, and from the paintings what the map
gets.

    uv run --env-file ../../../.env python -m suns.giant [whole] [arms]

It is the pilgrim himself, as large as a mountain: the same body in clay, with two more heads that look to the other
suns, an arm more on each side for each of them, and a cloak that falls like the flank of a hill. The painter gets
flat masses, as for every other sheet (`guides.py`): the whole figure once (`giant-guide.webp`), and the drawings in
which its arms go up (`arms-guide.webp`). The whole figure was then painted once more in the blaze of the three suns.
From that come `giant.png`, `arms.png` with the arms at our left alone, and `melt.png`, which tells how late melt gets
to a spot as it climbs, how much brighter it is in that blaze, and which spots are arms. All of it goes to
`.daoyuan/world-map/suns`.
"""

import sys
from concurrent.futures import ProcessPoolExecutor
from functools import cache
from itertools import pairwise, repeat
from typing import NamedTuple

import cv2
import numpy as np
from scipy.spatial import cKDTree

from kit.chart import chart
from kit.facts import facts
from kit.paths import MADE, ORIGINALS, original
from kit.pictures import LUMA, blur, bytes_of, eased, keep, read
from suns.cels import brushed, lifted, shift_between
from suns.clay import (
    BOOT,
    CLOAK,
    CLOTH,
    LAMES,
    PLATE,
    RING,
    SKIN,
    TUFT,
    Body,
    Mesh,
    Pose,
    arm_of,
    body_of,
    facing_of,
    head_of,
    joined,
    rod,
    seen,
    trunk_of,
    turned,
)
from suns.cloak import COLUMNS, ROWS, Cloak, Cut
from suns.guides import MAGENTA, Dress, flat, ink
from suns.poses import GATHER, OPEN, Key, both, pose_at

FIGURE = facts()["suns"]["avatar"]
WEST, SOUTH, EAST, NORTH = FIGURE["ground"]
TALL = FIGURE["height"]

# How it stands with its first pair of arms up. The two others have their shoulders below and behind these.
STANDS: Pose = both(lift=158, swing=6, fore=163, reach=6, shrug=-0.020, side=0.07) | {"tip": 12, "bow": -3}


class Pair(NamedTuple):
    """The arms that it raises to one of the suns, when they set out, in beats, and how far behind the first ones."""

    pose: Pose
    begins: float
    behind: float


FIRST = Pair(both(lift=158, swing=6, fore=163, reach=6, shrug=-0.020), 0, 0)
SECOND = Pair(both(lift=132, swing=5, fore=140, reach=5, shrug=-0.052), 0, 0.026)
THIRD = Pair(both(lift=108, swing=4, fore=120, reach=4, shrug=-0.086), 1.5, 0.050)
# The farthest first.
PAIRS = THIRD, SECOND, FIRST
# How much farther apart its shoulders are than those of the pilgrim, on each side.
BROAD = 0.056
# The painted drawings of their way up: at which beat of it the first pair is, and at which the others are. After the
# last one all of them stand as in the whole figure.
RISES = (0, 2, 3.5, 5, 6.5, 8, 9.5, 11.5)
DRAWN = [*((beat, 0) for beat in RISES), *((99, beat) for beat in (*RISES[1:], 13))]
# After that they sink back a little, the third pair last. These beats have the paint of the last drawing.
SINKS = 13.9, 14.8, 15.7
# What of it these show, in map units from its foot, and how they stand on their sheet.
CHEST = 100
ACROSS, DOWN = 4, 4


# All of it is one stone, a little lighter or darker from part to part, with gold leaf on the rims.
STONE = Dress(
    {
        CLOAK: ink("352621")[0],
        PLATE: ink("4f3f2c")[0],
        LAMES: ink("42341f")[0],
        CLOTH: ink("3a2c22")[0],
        SKIN: ink("56422e")[0],
        TUFT: ink("33241f")[0],
        RING: ink("7c5f2f")[0],
        BOOT: ink("1a1518")[0],
    },
    ink("6d532b")[0],
    4.1,
    hemmed=False,
)


def broad(pose: Pose) -> Body:
    body = body_of(pose)
    aside = {hand: np.array([sign * BROAD, 0, 0]) for hand, sign in (("l", -1), ("r", 1))}
    return body._replace(
        joints={
            name: at + aside[name[-1]] if name[:-1] in ("shoulder", "elbow", "wrist", "hand") else at
            for name, at in body.joints.items()
        }
    )


def raised(pair: Pair, beat: float) -> Pose:
    """An arm on its way up from before the breast, a little beyond where it stays, and back."""
    beyond = {name: value + 4 if name[:4] in ("lift", "fore") else value for name, value in pair.pose.items()}
    keys = [(0, both(**{name: GATHER[f"{name}l"] for name in ("lift", "swing", "fore", "reach")}))]
    keys += [(4.5, both(**{name: OPEN[f"{name}l"] for name in ("lift", "swing", "fore", "reach")}))]
    keys += [(9, pair.pose), (11, beyond), (15, pair.pose)]
    return pose_at([Key(at + pair.begins, STANDS | pose) for at, pose in keys], beat)


def face_of(skull: np.ndarray, head: np.ndarray) -> list[Mesh]:
    """A calm face with its nose, its mouth and its chin, for a head that is seen from the side."""
    parts = [
        ((0, 0.014, -0.060), (0, 0.020, -0.020), 0.040, 0.044),
        ((-0.02, 0.047, -0.024), (0.02, 0.047, -0.024), 0.010, 0.010),
        ((0, 0.052, -0.034), (0, 0.071, -0.056), 0.007, 0.009),
        ((0, 0.053, -0.071), (0, 0.056, -0.0715), 0.0105, 0.0105),
        ((0, 0.045, -0.092), (0, 0.047, -0.093), 0.0155, 0.0140),
    ]
    return [rod(skull + head @ np.array(a), skull + head @ np.array(b), *wide, PLATE) for a, b, *wide in parts]


def headed(skull: np.ndarray, head: np.ndarray, size: float, face: bool) -> list[Mesh]:
    neck, bowl, brim, falls, *rest = head_of(skull - head @ np.array([0, 0.008, 0.073]), skull, head)
    if face:
        # The rows of plates are open in front of it.
        ahead = ((falls.spots - skull) @ head)[falls.faces][:, :, 1].mean(1)
        back = ahead < 0.018
        falls = falls._replace(faces=falls.faces[back], made=falls.made[back], piece=falls.piece[back])
    parts = [neck, bowl, brim, falls, *rest, *(face_of(skull, head) if face else [])]
    return [part._replace(spots=skull + (part.spots - skull) * size) for part in parts]


@cache
def cloaked() -> Mesh:
    """Its cloak, which lies over a hill behind its back and runs out into the rock."""
    body = broad(STANDS)
    hill = np.array([[0, -0.02, 0.70, 0, 0.02, 0, 0.07, 0.33], [0, -0.01, 0.80, 0, -0.02, 0.45, 0.09, 0.15]])
    body = body._replace(solid=np.concatenate([body.solid[:4], hill]))
    cloak = Cloak(body, Cut(1.0, 0.226, 0.66, 0.020))
    down, turn = np.linspace(0, 1, ROWS)[:, None], np.linspace(-0.52, 0.52, COLUMNS)[None] * np.pi
    cone = [np.sin(turn) * (0.17 + 0.27 * down), -0.05 - np.cos(turn) * (0.05 + 0.33 * down), 0.87 - 0.86 * down]
    cloak.spots.reshape(ROWS, COLUMNS, 3)[1:] = np.stack(np.broadcast_arrays(*cone), -1)[1:]
    cloak.before = cloak.spots.copy()
    for beat in range(150):
        cloak.step(body, np.array([0, -1.0, 0.4]), np.array([0, -0.10, 0]), beat, 36)
        cloak.even()
    return cloak.mesh()


def figure(first: float | None, others: float | None) -> tuple[Mesh, int]:
    """All of it with its arms at a beat of their way up, or without them, and how many of its pieces are arms. Those
    come first."""
    body = broad(STANDS)
    up, right = np.array([0.0, 0, 1]), np.array([1.0, 0, 0])
    arms = []
    for pair, beat in zip(PAIRS, (others, others, first), strict=True):
        if beat is None:
            continue
        pose = raised(pair, beat)
        for hand in "lr":
            sleeve, *plates, over, guard, elbow, wrist, palm, a, b, c, d, thumb = arm_of(broad(pose), pose, hand)
            # Only over the first ones all of the plates of a shoulder can be seen.
            parts = [sleeve, *(plates if pair is FIRST else []), over, guard, elbow, wrist, palm, a, b, c, d, thumb]
            arms += [part._replace(spots=part.spots + np.array([0, pair.behind, 0])) for part in parts]
    skull = body.joints["skull"] + np.array([0, 0, 0.082])
    heads = headed(skull + np.array([0, -0.006, 0.004]), facing_of(body, STANDS), 0.80, face=False)
    for sign in (-1, 1):
        way = body.chest @ turned(up, -sign * 76) @ turned(right, 8)
        heads += headed(skull + body.chest @ np.array([sign * 0.083, -0.004, -0.010]), way, 0.82, face=True)
    return joined([*arms, *trunk_of(body, 0), *heads, cloaked()]), len(arms)


def laid() -> np.ndarray:
    """The whole figure for the painter."""
    wide = 2400
    unit = wide / (EAST - WEST)
    high = round((NORTH - SOUTH) * unit)
    drawn = flat(figure(99, 99)[0], (wide, high), (-WEST * unit, NORTH * unit), TALL * unit, dress=STONE)
    return MAGENTA * (1 - drawn[..., 3:]) + drawn[..., :3]


def laid_arms() -> np.ndarray:
    """The drawings in which its arms go up for the painter, each from its chest to the fingertips."""
    wide, high = 4096 // ACROSS, 2304 // DOWN
    unit = wide / (EAST - WEST)
    sheet = np.tile(MAGENTA, (high * DOWN, wide * ACROSS, 1))
    for at, (first, others) in enumerate(DRAWN):
        row, column = divmod(at, ACROSS)
        # Its cloak is cut off below, with a little room to the next row.
        foot = -WEST * unit, high - 3 * unit + CHEST * unit
        drawn = flat(figure(first, others)[0], (wide, high), foot, TALL * unit, dress=STONE)
        drawn[round(high - 3 * unit) :] = 0
        area = np.s_[row * high : (row + 1) * high, column * wide : (column + 1) * wide]
        sheet[area] = sheet[area] * (1 - drawn[..., 3:]) + drawn[..., :3]
    return sheet


def painted(name: str, guide: np.ndarray) -> np.ndarray:
    """A painting without its ground, as large as its layout and moved by one shift until it lies on that."""
    sheet = cv2.resize(lifted(read(original(f"suns/{name}.avif"))), guide.shape[1::-1], interpolation=cv2.INTER_AREA)
    x, y = shift_between(lifted(guide)[..., 3], sheet[..., 3], 24)
    return cv2.warpAffine(
        sheet, np.float32([[1, 0, x], [0, 1, y]]), guide.shape[1::-1], flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
    )


def stony(picture: np.ndarray) -> np.ndarray:
    """In the tones of the rock around it: at every brightness its colour is what it is there, but for its gold."""
    land = np.float32(chart(752, 7580, 830, 7655, 6)) / 255
    cover = picture[..., 3:]
    colour = picture[..., :3] / np.maximum(cover, 1e-3)
    light, steps = colour @ LUMA, np.linspace(0.06, 0.6, 12)

    def hue(paint: np.ndarray) -> np.ndarray:
        bright = paint @ LUMA
        near = np.exp(-(((bright[:, None] - steps) / 0.06) ** 2))
        return (near.T @ (paint / np.maximum(bright[:, None], 0.02))) / near.sum(0)[:, None]

    own = colour[(cover[..., 0] > 0.95) & (colour[..., 2] - colour[..., 0] < 0.24)][::11]
    change = hue(land.reshape(-1, 3)[::3]) / hue(own)
    turned_ = np.dstack([np.interp(light, steps, change[:, channel]) for channel in range(3)])
    gold = eased(colour[..., 2] - colour[..., 0], 0.18, 0.40)[..., None]
    colour = colour * (turned_ + (1 - turned_) * 0.75 * gold)
    return np.dstack([np.clip(colour, 0, 1) * cover, cover])


def scaled(picture: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    """As fine as on the map, in strokes as broad as those there."""
    fine = cv2.resize(
        blur(picture, 0.35 * picture.shape[1] / size[0] / 2), (size[0] * 2, size[1] * 2), interpolation=cv2.INTER_AREA
    )
    return cv2.resize(brushed(fine, 3), size, interpolation=cv2.INTER_AREA)


def told(whole: np.ndarray, blaze: np.ndarray) -> np.ndarray:
    """How late melt gets to a spot, in blue, how much brighter that is in the blaze of the suns, in green, and how much
    of it is an arm, in red."""
    high, wide = whole.shape[:2]
    unit = wide / (EAST - WEST)
    mesh, arms = figure(99, 99)
    piece = seen(mesh, (wide, high), (-WEST * unit, NORTH * unit), TALL * unit).piece
    arm, body = (
        cv2.dilate(np.uint8(mask), np.ones((5, 5), np.uint8)) for mask in ((piece >= 0) & (piece < arms), piece >= arms)
    )
    # Around its edge a spot belongs to the nearer of the two.
    arm = blur(np.float32((arm > 0) & ~((body > 0) & (piece >= arms))), 1.0)
    light = whole[..., :3] @ LUMA
    y = np.arange(high, dtype=np.float32)[:, None] / unit
    climbs = 1 - y * np.ones((1, wide), np.float32) / (NORTH - SOUTH)
    crown = 1 - (NORTH - 1.22 * TALL) / (NORTH - SOUTH)
    # It is ahead in the gullies and late on the ridges between them.
    ridges = blur(light, 1.2 * unit) - blur(light, 7 * unit)
    late = np.clip(climbs / crown * 0.93 + 0.22 * ridges, 0, 1)
    gain = np.clip(blur(blaze[..., :3] @ LUMA, 0.3 * unit) - blur(light, 0.3 * unit), 0, 1)
    gain = np.clip(gain / np.percentile(gain[whole[..., 3] > 0.9], 98.5), 0, 1)
    return np.dstack([late, gain, arm])


class View(NamedTuple):
    """Where in its cell of the painter's sheet an arm drawing is: how large the cell is, where in that it stands, and
    pixels to its height."""

    size: tuple[int, int]
    foot: tuple[float, float]
    unit: float


class Arms(NamedTuple):
    """For every spot which piece of an arm is there, with -1 where there is none, where on that piece it lies, and
    whether the body leaves it open."""

    piece: np.ndarray
    places: np.ndarray
    open: np.ndarray


def armed(beats: tuple[float, float], view: View) -> Arms:
    mesh, arms = figure(*beats)
    own = mesh.piece < arms
    look = seen(mesh._replace(faces=mesh.faces[own], made=mesh.made[own], piece=mesh.piece[own]), *view)
    # As far apart as the spots are on the arm: around it, and along it.
    turn, along = 2 * np.pi * look.marks[..., 0], look.marks[..., 1]
    places = np.float32(np.dstack([0.04 * np.cos(turn), 0.04 * np.sin(turn), 0.17 * along]))
    return Arms(look.piece, places, (look.piece >= 0) & (seen(mesh, *view).piece == look.piece))


def carried(beats: tuple[float, float], view: View, beside: list[tuple[np.ndarray, Arms]]) -> tuple[np.ndarray, Arms]:
    """A drawing between painted ones. Every stroke lies where it does on the stone and goes along with that. Each piece
    has its paint from one of them, and from the other only where the first does not show it."""
    now = armed(beats, view)
    out = np.zeros((*now.piece.shape, 4), np.float32)
    for own in np.unique(now.piece[now.piece >= 0]):
        spots = now.piece == own
        found = []
        for paint, arms in beside:
            there = (arms.piece == own) & arms.open & (paint[..., 3] > 0.9)
            if there.sum() < 4:
                continue
            far, nearest = cKDTree(arms.places[there]).query(now.places[spots], k=3)
            share = 1 / (far + 1e-4)
            found.append((far[:, 0], (paint[there][nearest] * share[..., None]).sum(1) / share.sum(1)[:, None]))
        if found:
            (far, paint), *others = sorted(found, key=lambda one: float(np.mean(one[0])))
            for besides, other in others:
                paint = np.where(((far > 0.012) & (besides < far))[:, None], other, paint)
            out[spots] = paint
    return out, now


def risen(sheet: np.ndarray) -> list[np.ndarray]:
    """The arms at our left from every painted drawing with one more between any two of them, as large as on the map's
    sheet. The second and the third pair have a longer way, and get three. After the last one they sink back to where
    they stand in the whole figure."""
    high, wide = sheet.shape[0] // DOWN, sheet.shape[1] // ACROSS
    unit = wide / (EAST - WEST)
    view = View((wide, high), (-WEST * unit, high - 3 * unit + CHEST * unit), TALL * unit)
    bottom, left = round(high - 3 * unit), round(-WEST * unit)
    top = bottom - round((FIGURE["arms"]["ground"][3] - CHEST) * unit)
    cells = [
        sheet[row * high : (row + 1) * high, column * wide : (column + 1) * wide]
        for row, column in (divmod(at, ACROSS) for at in range(len(DRAWN)))
    ]
    # The first pair is up when the others set out.
    beats = [(min(first, 15), others) for first, others in DRAWN]
    steps = [(0.5,) if others == 0 else (0.25, 0.5, 0.75) for _, others in beats[1:-1]] + [(0.5,)]
    ways = [
        (at, (a + (c - a) * share, b + (d - b) * share))
        for at, ((a, b), (c, d)) in enumerate(pairwise(beats))
        for share in steps[at]
    ]
    ways += [(len(DRAWN) - 1, (beats[-1][0], beat)) for beat in SINKS]
    with ProcessPoolExecutor(6) as pool:
        own = list(zip(cells, pool.map(armed, DRAWN, repeat(view)), strict=True))
        beside = [own[at : at + 2] for at, _ in ways]
        between = list(pool.map(carried, [way for _, way in ways], repeat(view), beside))
    drawn = [
        one
        for at, painted in enumerate(own)
        for one in (painted, *(new for (to, _), new in zip(ways, between, strict=True) if to == at))
    ]
    # Behind the body, which is laid over them again, a little more of them may stay.
    shown = []
    for paint, arms in drawn:
        cover = blur(np.float32(cv2.dilate(np.uint8(arms.piece >= 0), np.ones((3, 3), np.uint8))), 0.6)[..., None]
        shown.append(scaled((paint * cover)[top:bottom, :left], tuple(FIGURE["arms"]["cell"])))
    return shown


def sheeted(cells: list[np.ndarray]) -> np.ndarray:
    (columns, rows), (wide, high) = FIGURE["arms"]["grid"], FIGURE["arms"]["cell"]
    sheet = np.zeros((rows * high, columns * wide, 4), np.float32)
    for at, cell in enumerate(cells):
        row, column = divmod(at, columns)
        sheet[row * high : (row + 1) * high, column * wide : (column + 1) * wide] = cell
    return sheet


def kept(picture: np.ndarray, name: str) -> None:
    """A picture file has the colours without their cover."""
    if picture.shape[2] == 4:
        picture = np.dstack([picture[..., :3] / np.maximum(picture[..., 3:], 1e-3), picture[..., 3]])
    cv2.imwrite(str(MADE / "suns" / f"{name}.png"), bytes_of(picture))
    print(name, *picture.shape[1::-1])


def whole() -> None:
    guide = bytes_of(laid())
    keep(guide, MADE / "suns/giant-guide.webp")
    if not (ORIGINALS / "suns/blaze.avif").exists():
        return
    stands, blaze = painted("giant", guide), painted("blaze", guide)
    size = round((EAST - WEST) * FIGURE["scale"]), round((NORTH - SOUTH) * FIGURE["scale"])
    kept(scaled(stony(stands), size), "giant")
    kept(cv2.resize(told(stands, blaze), (size[0] // 2, size[1] // 2), interpolation=cv2.INTER_AREA), "melt")


def arms() -> None:
    guide = bytes_of(laid_arms())
    keep(guide, MADE / "suns/arms-guide.webp")
    if not (ORIGINALS / "suns/arms.avif").exists():
        return
    cells = risen(stony(painted("arms", guide)))
    if len(cells) != FIGURE["arms"]["drawings"]:
        raise SystemExit(f"`AVATAR.arms` has {FIGURE['arms']['drawings']} drawings, and here are {len(cells)}")
    kept(sheeted(cells), "arms")


PARTS = {"whole": whole, "arms": arms}

if __name__ == "__main__":
    for part in sys.argv[1:] or PARTS:
        PARTS[part]()
