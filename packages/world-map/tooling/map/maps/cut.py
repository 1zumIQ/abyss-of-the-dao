"""A thing that is cut out of the painting: how much of each pixel around it belongs to it, and what lies behind it.

The originals in `things/<place>/<name>.webp` are its rough outline, twice as fine as the closest tiles. Everything else
follows from the painting as the reader sees it. Where the thing lies at rest over its ground, both together have to be
the painting again.
"""

from collections.abc import Sequence
from dataclasses import dataclass

import cv2
import numpy as np

from behind import cloned, folded, patched
from ground import CLOSEST, PLACE, WINDOWS, Point, distance, filled, grown, inside, layer, parts, there
from kit.pictures import blur, disc, eased
from matting import share_of
from seen import seen
from things import Thing

LUMA = np.float32([0.114, 0.587, 0.299])


class Crop:
    """A piece of the painting with as many pixels as the closest tiles have."""

    def __init__(self, look: Sequence[float]) -> None:
        west, south, east, north = look
        self.west, self.north = self.corner = west, north
        self.paint = seen(west, north, round((east - west) * CLOSEST), round((north - south) * CLOSEST))
        self.shape = self.height, self.width = self.paint.shape[:2]

    def spot(self, point: Point) -> tuple[float, float]:
        return (point[0] - self.west) * CLOSEST, (self.north - point[1]) * CLOSEST

    def within(self, outline: Sequence[Point], soft: float = 1.2) -> np.ndarray:
        return blur(inside(outline, self.west, self.north, CLOSEST, self.shape), soft)

    def fitted(self, name: str) -> np.ndarray:
        """An original of this piece that is finer, or not as fine."""
        picture = layer(name).astype(np.float32) / 255
        return cv2.resize(picture, (self.width, self.height), interpolation=cv2.INTER_AREA)


@dataclass
class Cut:
    """A thing on its piece of the painting. All of these say how much of each pixel, from 0 to 1."""

    thing: Thing
    crop: Crop
    # What is solid, and that with all that it throws on the water.
    core: np.ndarray
    firm: np.ndarray
    # That with the water that falls from it.
    whole: np.ndarray


# ---- Shares


def holes_in(mask: np.ndarray) -> np.ndarray:
    """Where a mask leaves something out that it surrounds on all sides."""
    _, numbers, told, _ = cv2.connectedComponentsWithStats((mask < 0.5).astype(np.uint8), connectivity=4)
    left, top, width, height, _ = told.T
    shut_in = (left > 0) & (top > 0) & (left + width < mask.shape[1]) & (top + height < mask.shape[0])
    shut_in[0] = False
    return shut_in[numbers]


def softly(mask: np.ndarray, reach: int) -> np.ndarray:
    """A soft mask that reaches so many pixels farther, or less far."""
    change = cv2.dilate if reach > 0 else cv2.erode
    return blur(change(mask, disc(2 * abs(reach) + 1)), 1.2)


def spirit(paint: np.ndarray, near: np.ndarray) -> np.ndarray:
    """It has no outline. It is as dense as it is brighter than the dark around it, near where the models saw it."""
    near = softly((near > 0.5).astype(np.float32), 7)
    dark = filled(paint, grown(near > 0.1, disc(7)))
    need = ((paint - dark) / np.maximum(1 - dark, 0.02)).max(2)
    return (eased(need, 0.01, 0.10) * np.clip(need * 1.15, 0, 1) * near).astype(np.float32)


def warmth(paint: np.ndarray) -> np.ndarray:
    return paint[..., 2] - paint[..., 0]


def joined(mask: np.ndarray, seed: np.ndarray, reach: int) -> np.ndarray:
    """The parts of a mask that hang together with a seed, over gaps of so many pixels."""
    numbers, _ = parts(grown((mask > 0.1) | seed, disc(2 * reach + 1)))
    found = np.unique(numbers[seed])
    return mask * np.isin(numbers, found[found > 0])


def with_lamps(paint: np.ndarray, share: np.ndarray) -> np.ndarray:
    """A boat with the lamps on it, which burn too brightly to have an outline."""
    numbers, sizes = parts(share > 0.5)
    hull = numbers == 1 + np.argmax(sizes[1:])
    lamp = eased(warmth(paint), -0.02, 0.12) * eased(paint.max(2), 0.35, 0.6)
    lamp *= eased(paint[..., 2] - paint[..., 1], 0, 0.05)
    rows, columns = np.nonzero(hull)
    near = np.zeros_like(share)
    near[max(0, rows.min() - 30) : rows.max() - 4, max(0, columns.min() - 6) : columns.max() + 7] = 1
    core = joined(np.maximum(share, lamp * near), hull, 3)
    # The white heart of a lamp.
    closed = cv2.morphologyEx((core > 0.3).astype(np.uint8), cv2.MORPH_CLOSE, disc(9)) > 0
    core = np.maximum(core, closed * eased(paint.min(2), 0.6, 0.75) * near)
    numbers, sizes = parts(core < 0.5, corners=False)
    small = sizes < 60
    small[0] = False
    core[small[numbers]] = 1
    return core.astype(np.float32)


def share_in(thing: Thing, crop: Crop) -> np.ndarray:
    """How much of each pixel belongs to a thing."""
    paint = crop.paint
    mask = crop.fitted(f"things/{thing.place}/{thing.name}") if thing.masked else np.zeros(crop.shape, np.float32)
    if thing.dyed:
        red = blur(paint[..., 2] - paint[..., :2].mean(2), 0.7)
        dyed = cv2.morphologyEx((mask * eased(red, 0.035, 0.11)).astype(np.float32), cv2.MORPH_CLOSE, disc(7))
        mask = dyed * (mask > 0.02)
    if thing.keep:
        mask *= crop.within(thing.keep, 0.6) > 0.5
    if thing.solid:
        mask[holes_in(mask)] = 1
    for outline in thing.add:
        mask = np.maximum(mask, crop.within(outline, 0.8))
    if thing.grow:
        mask = softly(mask, thing.grow)
    if thing.glow:
        return spirit(paint, mask)
    share = share_of(paint, mask, 2 * thing.soft)
    if thing.boat:
        return with_lamps(paint, share)
    # Specks far from the thing itself were never part of it.
    numbers, sizes = parts(share > 0.1)
    large = sizes > 0.004 * (share > 0.1).sum()
    large[0] = False
    share = share * large[numbers]
    for outline in thing.less:
        share *= 1 - crop.within(outline, 0.6)
    return share.astype(np.float32)


def falls_of(thing: Thing, crop: Crop) -> np.ndarray:
    """The water that comes down from an isle: soft at its sides, and lost in the mist at its foot."""
    out = np.zeros(crop.shape, np.float32)
    for part in thing.parts:
        if "runs" in part.more:
            foot = crop.spot((0, min(north for _, north in part.outline)))[1]
            above = eased(foot - np.arange(crop.height), 0, 7 * CLOSEST)[:, None]
            out = np.maximum(out, softly(crop.within(part.outline, 0.6), 2) * above)
    return out.astype(np.float32)


def cut(thing: Thing) -> Cut:
    look = thing.look
    if thing.boat:
        # All boats of a place lie on one water, so their pixels have to be the same.
        look = [round(border * CLOSEST) / CLOSEST for border in look]
    crop = Crop(look)
    share = share_in(thing, crop)
    return Cut(thing, crop, share, share, np.maximum(share, falls_of(thing, crop)))


def around(crop: Crop, others: Sequence[tuple[Crop, np.ndarray]]) -> np.ndarray:
    """What pictures of other pieces hold over this one, the strongest of them."""
    out = np.zeros(crop.shape, np.float32)
    for other, picture in others:
        x, y = round((other.west - crop.west) * CLOSEST), round((crop.north - other.north) * CLOSEST)
        x0, y0, x1, y1 = max(0, x), max(0, y), min(crop.width, x + other.width), min(crop.height, y + other.height)
        if x1 > x0 and y1 > y0:
            here = out[y0:y1, x0:x1]
            np.maximum(here, picture[y0 - y : y1 - y, x0 - x : x1 - x], out=here)
    return out


# ---- The ground


def edges_of(paint: np.ndarray, whole: np.ndarray, soft: int) -> np.ndarray:
    """What is left of things just outside of their outline: the pale or dark edge that was painted around them, and the
    last trace of their own colour. What stands there by itself is neither."""
    mask = (whole > 0.02).astype(np.uint8)
    away = distance(1 - mask)
    reach = 4 * soft + 2
    room = cv2.dilate(away, disc(2 * reach + 1))
    # The middle of a gap between two parts stays, for nothing else is known of the ground there.
    near = away <= np.where(room < 4 * soft, reach, np.minimum(reach, 0.6 * room))
    level = filled(paint, near)
    own = filled(paint, cv2.erode(mask, disc(4 * soft + 1)) == 0) - level
    off = paint - level
    much = (off * own).sum(2) / np.maximum((own * own).sum(2), 1e-3)
    rest = np.abs(off - much[..., None] * own).max(2)
    trace = (rest < 0.04 + 0.05 * np.clip(much, 0, 1)) & (np.abs(much) < 0.95)
    edge = ((np.abs(off).max(2) < 0.07) | trace).astype(np.uint8)
    edge = cv2.morphologyEx(cv2.morphologyEx(edge, cv2.MORPH_CLOSE, disc(3)), cv2.MORPH_OPEN, disc(3))
    # What stays has to go on outside, like a pole or a chain. Flecks that end here were part of the thing.
    stays = (edge == 0) & (cv2.dilate(mask, disc(2 * soft + 1)) == 0)
    numbers, sizes = parts(stays & near)
    goes_on = np.zeros(len(sizes), bool)
    goes_on[numbers[grown(~near, disc(3)) & stays]] = True
    goes_on &= sizes > 12
    goes_on[0] = False
    return near & (mask == 0) & ~goes_on[numbers]


def standing(crop: Crop) -> np.ndarray:
    """A balustrade, a rock or what else stands beside a thing, by the outlines of the closest window that shows it."""
    south, east = crop.north - crop.height / CLOSEST, crop.west + crop.width / CLOSEST
    shows = [
        (half, name)
        for name, (x, y, half) in WINDOWS.items()
        if half < PLACE
        and x - half <= crop.west
        and east <= x + half
        and y - half <= south
        and crop.north <= y + half
        and there(f"fronts/{name}")
    ]
    if not shows:
        return np.zeros(crop.shape, bool)
    half, name = min(shows)
    x, y, _ = WINDOWS[name]
    front = layer(f"fronts/{name}")
    finer = CLOSEST / (len(front) / (2 * half))
    place = np.float32([[finer, 0, (x - half - crop.west) * CLOSEST], [0, finer, (crop.north - y - half) * CLOSEST]])
    return cv2.dilate(cv2.warpAffine(front, place, (crop.width, crop.height)), disc(7)) > 90


def ground_behind(own: Cut, everything: Sequence[Cut]) -> tuple[np.ndarray, np.ndarray]:
    """The painting without anything that was cut out of it, and where it had to be completed."""
    thing, crop, paint = own.thing, own.crop, own.crop.paint
    whole = around(crop, [(other.crop, other.whole) for other in everything])
    if thing.glow:
        hole = grown(whole > 0.02, disc(6 * thing.soft + 1))
    else:
        hole = grown(whole > 0.02, disc(2 * thing.soft + 1)) | edges_of(paint, whole, thing.soft)
    for outline in thing.less:
        hole &= crop.within(outline, 0.5) < 0.3
    if thing.even:
        never = standing(crop) if thing.spares else np.zeros(crop.shape, bool)
        for outline in thing.never:
            never |= crop.within(outline) > 0.1
        return filled(paint, hole, never), hole

    # Upright lines go on through the whole of a box.
    upright = np.zeros(crop.shape, bool)
    for west, south, east, north in thing.folds:
        (x0, y0), (x1, y1) = crop.spot((west, north)), crop.spot((east, south))
        box = np.zeros(crop.shape, bool)
        box[max(0, int(y0)) : int(y1), max(0, int(x0)) : int(x1)] = True
        box &= hole
        closed = cv2.morphologyEx(np.pad(box.astype(np.uint8), 60), cv2.MORPH_CLOSE, disc(75))
        upright |= (blur(closed.astype(np.float32), 7)[60:-60, 60:-60] > 0.35) | box
    ground, source = paint, ~grown(hole, disc(7)) & ~upright
    level = 0 if thing.level is None else crop.spot((0, thing.level))[1]
    below = np.arange(crop.height)[:, None] >= level
    for side in (~below, below):
        missing = hole & ~upright & side
        if missing.any():
            ground = patched(ground, missing, source & side)
    if thing.leaves:
        even = filled(paint, hole)
        ground = np.where(hole[..., None], even + ground - blur(ground, 3), paint).astype(np.float32)
    if upright.any():
        ground = np.where(upright[..., None], blur(folded(ground, upright), 0.4, across=1.1), ground)
    if thing.clones:
        area = crop.within(thing.clones["outline"])[..., None]
        hole |= (area[..., 0] > 0.5) & grown(whole > 0.02, disc(9))
        pieces = [
            (crop.within(piece["outline"]), (piece["from"][0] * CLOSEST, -piece["from"][1] * CLOSEST))
            for piece in thing.clones["pieces"]
        ]
        ground = ground * (1 - area) + cloned(paint, hole, pieces) * area
    if thing.strays is not None:
        # First evenly on from the paint beside it, and only then with a texture of its own.
        deep = eased(distance(hole), 3, 14)[..., None]
        ground = filled(paint, hole) * (1 - deep) + ground * deep
    return ground.astype(np.float32), hole
