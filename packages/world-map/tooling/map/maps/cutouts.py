"""Cuts out of the painting what moves by itself, completes the ground behind it, and lays both on a sheet.

    uv run map/maps/cutouts.py [FOLDER] [--only PLACE ...]

`things.toml` says what is cut out. Each place has a sheet, cutouts/<place>.avif, and cutouts.ts tells where on it each
piece is. Both go into the package's own art, or into another folder to look at them first. With `--only` that table
keeps what it has of all other places. What `motion.py` and `fronts.py` have to know of it all goes to
.daoyuan/world-map/map/maps (`moving.py`).

At rest every piece lies over its ground just where it was painted, and both together are the painting again. How far
they are from that is told of the worst thing of each place: so much is one pixel in a thousand off, out of 255. All
colours are those of the published tiles, so a sheet has to be made anew when its ground is painted over.
"""

import argparse
import re
from collections.abc import Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field, replace
from functools import partial
from pathlib import Path
from typing import Any

import cv2
import numba
import numpy as np
from PIL import Image

import moving
import wheels
from boats import Afloat, afloat
from cut import Crop, Cut, around, cut, falls_of, ground_behind, softly
from ground import CLOSEST, Point, distance, filled
from kit.paths import ART
from kit.pictures import LUMA, blur, bytes_of, disc, eased, grown
from matting import needed, own_colour
from things import Part, Place, Thing, places

# Pixels between two pictures on a sheet, so that none shines into another from afar.
GAP = 3
# The largest side of a sheet, and how much longer than wide it may be.
LARGEST, SLIMMEST = 2048, 2.2
# So many pixels of a wheel's band and of its veil stand at their beginning and at their end once more.
BAND_RIM, VEIL_RIM = 4, 1
# The boat on 青音湖 that is under way and draws the wake of all boats: the water behind it, and its stern.
UNDER_WAY, STERN = (-531, -738, -467, -712), (-472.6, -723.4)

HEAD = """import type { Sheet } from '../life/movement';

/** What was cut out of the painting to move by itself, by the picture in `./cutouts` that holds it. */
export const CUTOUTS: Readonly<Record<string, Sheet>> = {
"""


@dataclass
class Piece:
    """A piece as `life/movement.ts` knows it, with the number of its picture and where on that it begins, and that of
    the ground behind it, which may be a smaller picture."""

    kind: str
    hinge: Point
    end: Point
    at: Point
    size: tuple[int, int]
    picture: int
    begins: int = 0
    ground: int | None = None
    smaller: int = 1
    body: Point | None = None
    more: dict[str, Any] = field(default_factory=dict)


class Sheet:
    """The pictures of one place, blue, green, red and share from 0 to 1, and what is known of them."""

    def __init__(self) -> None:
        self.pictures: list[np.ndarray] = []
        self.pieces: list[Piece] = []
        self.wheels: list[tuple[int, wheels.Wheel, float]] = []
        self.wake: int | None = None

    def add(self, colours: np.ndarray, share: np.ndarray, box: Sequence[int] = (0, 0, None, None)) -> int:
        """A picture, or what a box holds of it."""
        x0, y0, x1, y1 = box
        self.pictures.append(np.dstack([colours, share])[y0:y1, x0:x1].astype(np.float32))
        return len(self.pictures) - 1

    def put(self, corner: Point, box: Sequence[int], picture: int, part: Part, **told) -> None:
        """A piece that shows this box of the painting, counted from a corner."""
        x0, y0, x1, y1 = box
        at = corner[0] + x0 / CLOSEST, corner[1] - y0 / CLOSEST
        self.pieces.append(Piece(part.kind, part.hinge, part.end, at, (x1 - x0, y1 - y0), picture, **told))


def shown(share: np.ndarray) -> tuple[int, int, int, int]:
    """The box that holds everything of a picture that shows, with a rim."""
    rows, columns = np.nonzero(share > 0.004)
    left, top, right, bottom = columns.min() - 3, rows.min() - 3, columns.max() + 4, rows.max() + 4
    return max(0, left), max(0, top), min(share.shape[1], right), min(share.shape[0], bottom)


# ---- One thing


def without_halo(own: Cut, ground: np.ndarray, hole: np.ndarray, others: np.ndarray, near: np.ndarray) -> None:
    """The last trace of its own colour beside a thing goes with it, as dense as it has to be, and so does a dark
    contour. A pale edge that was painted around it does not: it would stay in the air when the thing moves."""
    paint, soft = own.crop.paint, own.thing.soft
    inner = cv2.erode((own.core > 0.5).astype(np.uint8), disc(6 * soft + 1)) > 0
    colour, off = filled(paint, ~inner) - ground, paint - ground
    much = (off * colour).sum(2) / np.maximum((colour * colour).sum(2), 1e-3)
    pale = (off @ LUMA > 0) & (much < 0)
    # Falling water is pale by itself.
    dry = ~grown(falls_of(own.thing, own.crop) > 0.02, disc(8 * soft + 5))
    halo = blur((pale & dry & ~inner).astype(np.float32), 0.6) * eased(-much, 0, 0.05)
    halo *= 1 - eased(np.abs(off).max(2), 0.12, 0.2)
    need = needed(paint, ground)
    trace = blur((near & hole & dry & ~pale & (others < 0.02)).astype(np.float32), 0.8)
    fades = 1 - eased(distance(own.firm <= 0.02), 1.5 * soft, 4 * soft + 1)
    trace = fades * (1 - (1 - need) ** 2.5) * eased(need, 0.02, 0.06) * trace
    own.whole, own.firm = (np.maximum(share * (1 - halo), trace).astype(np.float32) for share in (own.whole, own.firm))


def hidden_under(own: Cut, colour: np.ndarray, others: list[Cut]) -> np.ndarray:
    """A thing goes on a little under what stands before it, so that nothing opens between the two."""
    before = around(own.crop, [(other.crop, other.whole) for other in others])
    reach = int(1.3 * own.thing.strays * CLOSEST)
    zone = grown(own.whole > 0.5, disc(2 * reach + 1)) & (before > 0.3) & (own.whole < 0.98)
    colour = filled(colour, zone, own.whole < 0.97)
    more = blur(zone.astype(np.float32), 0.7)
    own.whole, own.firm = np.maximum(own.whole, more), np.maximum(own.firm, more)
    return colour


def held(share: np.ndarray, hinge: tuple[float, float], joint: float) -> np.ndarray:
    """A part goes on a little under what holds it, so that nothing opens there when it turns."""
    y, x = np.mgrid[0 : share.shape[0], 0 : share.shape[1]]
    near = np.clip(2.2 - np.hypot(x - hinge[0], y - hinge[1]) / joint, 0, 1).astype(np.float32)
    return np.maximum(share, blur(cv2.dilate(share, disc(19)), 1) * near)


def fall_of(own: Cut, part: Part) -> np.ndarray:
    """One of the falls of an isle by itself."""
    return falls_of(Thing(own.thing.place, own.thing.name, own.thing.look, [part]), own.crop)


@dataclass
class Apart:
    """A thing taken off its ground: its own colours, the painting without it, and how much of that is ever seen."""

    own: Cut
    colour: np.ndarray
    ground: np.ndarray
    behind: np.ndarray

    def off_at_rest(self) -> float:
        """How far one pixel in a thousand is from the painting when it lies over its ground again."""
        paint = self.own.crop.paint
        behind, over = self.behind[..., None], self.own.whole[..., None]
        again = paint * (1 - behind) + self.ground * behind
        again = again * (1 - over) + self.colour * over
        return float(np.percentile(np.abs(again - paint).max(2) * 255, 99.9))


def apart(own: Cut, everything: list[Cut]) -> Apart:
    thing, crop, soft = own.thing, own.crop, own.thing.soft
    # Its neighbours have to know it as it is.
    own, floats = replace(own), isinstance(own, Afloat)
    ground, hole = (own.water, np.zeros(crop.shape, bool)) if floats else ground_behind(own, everything)
    near = grown(own.firm > 0.02, disc(8 * soft + 3))
    behind = grown(own.firm > 0.02, disc(5 if floats else 2 * soft + 1)) | near & hole
    behind = blur(behind.astype(np.float32), 0.8 * soft)
    if not (floats or thing.glow or thing.plain):
        others = around(crop, [(other.crop, other.whole) for other in everything if other.thing is not thing])
        without_halo(own, ground, hole, others, near)
    exactly = np.ones(crop.shape, bool) if floats or thing.glow else near & hole & (own.core < 0.5)
    colour = own_colour(crop.paint, own.whole, ground, exactly.astype(np.float32))
    if floats:
        # What stands beside the water is no water.
        wet = blur(grown(own.core > 0.02, disc(7)).astype(np.float32), 1)
        behind *= np.maximum(eased(own.wet, 0.4, 0.7), wet) * (1 - own.shore)
    if thing.strays is not None:
        always = cv2.erode((own.whole > 0.9).astype(np.uint8), disc(2 * int(thing.strays * CLOSEST) + 1))
        behind *= 1 - blur(always.astype(np.float32), 1.5)
    if thing.beneath:
        colour = hidden_under(own, colour, [other for other in everything if other.thing.name in thing.beneath])
    if thing.rests_below is not None:
        behind *= eased(crop.spot((0, thing.rests_below))[1] - np.arange(crop.height), -5, 5)[:, None]
    behind *= 1 - softly(falls_of(thing, crop), -1)
    return Apart(own, colour, ground, behind)


def add_thing(sheet: Sheet, thing: Apart) -> None:
    """Lays a thing and its ground on the sheet, part by part."""
    own, crop, told = thing.own, thing.own.crop, thing.own.thing
    # The sides of both pictures can be divided by four, for the ground may be a smaller one.
    x0, y0, x1, y1 = shown(thing.behind)
    box = x0, y0, x0 + (x1 - x0 + 3) // 4 * 4, y0 + (y1 - y0 + 3) // 4 * 4
    beyond = (0, max(0, box[3] - crop.height)), (0, max(0, box[2] - crop.width)), (0, 0)

    def boxed(colours: np.ndarray, share: np.ndarray) -> np.ndarray:
        return np.pad(np.dstack([colours, share]), beyond, mode="edge")[box[1] : box[3], box[0] : box[2]]

    smaller = told.smaller or (4 if told.even else 1)
    ground = boxed(thing.ground * thing.behind[..., None], thing.behind)
    if smaller > 1:
        ground = cv2.resize(ground, None, fx=1 / smaller, fy=1 / smaller, interpolation=cv2.INTER_AREA)
    under = sheet.add(ground[..., :3] / np.maximum(ground[..., 3:], 1e-3), ground[..., 3])
    # What moves in a picture of its own is not in that of the whole.
    rest = np.ones(crop.shape, np.float32)
    for part in told.parts:
        if part.outline and "plate" not in part.more:
            rest -= softly(fall_of(own, part), -5) if "runs" in part.more else crop.within(part.outline)
    together = boxed(thing.colour, own.firm * np.clip(rest, 0, 1))
    whole = sheet.add(together[..., :3], together[..., 3])
    for part in told.parts:
        if part.outline:
            add_part(sheet, thing, part)
            continue
        left, right = box[0], box[2]
        if part.beyond:
            side, line = part.beyond
            line = round((line - crop.west) * CLOSEST)
            left, right = (left, line) if side == "west" else (line, right)
        half = left, box[1], right, box[3]
        more = {"begins": left - box[0], "ground": under, "smaller": smaller, "body": told.body, "more": part.more}
        sheet.put(crop.corner, half, whole, part, **more)


def add_part(sheet: Sheet, thing: Apart, part: Part) -> None:
    """What an outline holds of a thing has a picture of its own."""
    own, crop, under = thing.own, thing.own.crop, None
    if "plate" in part.more:
        # A piece of the ground itself, chains and all, that stretches.
        share = crop.within(part.outline, 1.6 * CLOSEST)
        box, colours = shown(share), thing.ground
    elif "runs" in part.more:
        share = fall_of(own, part)
        wider = np.clip(blur(cv2.dilate(share, disc(9)), 1.5) * 1.3, 0, 1)
        box, colours = shown(np.maximum(share, wider)), thing.colour
        under = sheet.add(thing.ground, wider, box)
    else:
        share = held(crop.within(part.outline), crop.spot(part.hinge), own.thing.joint) * own.whole
        box, colours = shown(share), thing.colour
    more = {key: value for key, value in part.more.items() if key != "plate"}
    sheet.put(crop.corner, box, sheet.add(colours, share, box), part, ground=under, body=own.thing.body, more=more)


def keep_for_maps(own: Cut) -> None:
    """What `motion.py` and `fronts.py` have to know of a thing."""
    thing, crop, floats = own.thing, own.crop, isinstance(own, Afloat)
    solid = own.firm if floats else own.core
    for part in thing.parts:
        if part.kind == "chain":
            # Chains only stretch a little between what they hold and the ground: they stand where they were painted.
            solid = solid * (1 - crop.within(part.outline))
    moving.keep(
        *(thing.place, thing.name, crop.corner),
        # Under a boat there is water anyway.
        moves=((own.firm > 0.02) & (not floats)).astype(np.uint8),
        falls=(falls_of(thing, crop) > 0.3).astype(np.uint8),
        solid=(np.clip(solid, 0, 1) * 255).astype(np.uint8),
    )


# ---- Wheels, discs and wakes


def add_wheel(sheet: Sheet, thing: Thing) -> None:
    wheel = wheels.build(thing.wheel)

    def halved(picture: np.ndarray) -> np.ndarray:
        return cv2.resize(picture, None, fx=1 / wheels.FINER, fy=1 / wheels.FINER, interpolation=cv2.INTER_AREA)

    corner = wheel.west, wheel.north
    for kind, colours, share in (("ground", wheel.ground, wheel.area), ("front", wheel.paint, wheel.front)):
        share = halved(share)
        if share.max() > 0.02:
            box = shown(share)
            part = Part(kind, corner, (wheel.west + 1, wheel.north))
            sheet.put(corner, box, sheet.add(halved(colours), share, box), part)
    band, veil = (
        np.concatenate([picture[:, -rim:], picture, picture[:, :rim]], 1)
        for picture, rim in ((wheel.band, BAND_RIM), (wheel.veil, VEIL_RIM))
    )
    sheet.wheels.append((sheet.add(band[..., :3], band[..., 3]), wheel, thing.wheel["turn"]))
    sheet.add(veil[..., :3], veil[..., 3])


def add_disc(sheet: Sheet, thing: Thing) -> None:
    crop = Crop(thing.look)
    east, north, wide, high = thing.disc
    y, x = np.mgrid[0 : crop.height, 0 : crop.width] + 0.5
    middle = crop.spot((east, north))
    away = np.hypot((x - middle[0]) / (wide * CLOSEST), (y - middle[1]) / (high * CLOSEST))
    share = np.clip((1 - away) * wide * CLOSEST + 0.5, 0, 1).astype(np.float32)
    part = thing.parts[0]
    sheet.put(crop.corner, shown(share), sheet.add(crop.paint, share, shown(share)), part, more=part.more)


def add_wake(sheet: Sheet) -> None:
    """What a boat under way draws behind it, from its stern to the right, white on nothing."""
    crop = Crop(UNDER_WAY)
    light = crop.paint @ LUMA
    calm = cv2.erode(cv2.medianBlur((light * 255).astype(np.uint8), 21), np.ones((5, 5))).astype(np.float32) / 255
    share = np.clip((light - blur(calm, 6) - 0.035) / 0.42, 0, 1) ** 0.8
    x, y = crop.spot(STERN)
    down, away = np.arange(crop.height)[:, None] - y, x - np.arange(crop.width)[None]
    share *= eased(down + away * 0.075 + 10, -6, 0) * eased(away * 0.155 + 12 - down, -6, 0)
    share *= (away > 0) * (1 - np.clip(away / 560, 0, 1)) ** 0.8
    share = share[int(y) - 60 : int(y) + 100, int(x) - 560 : int(x)][:, ::-1]
    share = cv2.resize(blur(share.astype(np.float32), 0.7), None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
    share = np.clip(share * 1.35, 0, 1)
    colours = np.broadcast_to(np.float32([1, 0.96, 0.86]), (*share.shape, 3))
    sheet.wake = sheet.add(colours, np.clip(share * 1.25, 0, 0.95))


# ---- The sheet


def shelved(sizes: list[tuple[int, int]], side: int) -> tuple[list[tuple[int, int]], int]:
    """Where each picture lies on shelves, the highest first and each on the first with room; and how high all are."""
    shelves: list[list[int]] = []
    corners, top = [(0, 0)] * len(sizes), 0
    for number in sorted(range(len(sizes)), key=lambda number: -sizes[number][1]):
        width, height = sizes[number]
        shelf = next((shelf for shelf in shelves if shelf[0] + width <= side and height <= shelf[2]), None)
        if shelf is None:
            shelf = [0, top, height]
            shelves.append(shelf)
            top += height
        corners[number] = shelf[0], shelf[1]
        shelf[0] += width
    return corners, top


def laid(pictures: list[np.ndarray]) -> tuple[np.ndarray, list[tuple[int, int]]]:
    """All pictures on one sheet as small as can be, and where on that each begins."""
    sizes = [(picture.shape[1] + 2 * GAP, picture.shape[0] + 2 * GAP) for picture in pictures]
    fits = []
    widest = max(width for width, _ in sizes)
    for side in range(128, LARGEST + 1, 64):
        corners, high = shelved(sizes, side)
        if widest <= side and high <= LARGEST and max(high, side) <= SLIMMEST * min(high, side):
            high = (high + 7) // 8 * 8
            fits.append((high * side, side, high, corners))
    _, side, high, corners = min(fits)
    corners = [(x + GAP, y + GAP) for x, y in corners]
    out = np.zeros((high, side, 4), np.float32)
    for picture, (x, y) in zip(pictures, corners, strict=True):
        out[y : y + picture.shape[0], x : x + picture.shape[1]] = picture
    # Colour goes on under what is clear, so that neither the compression nor the filter of the map brings in black.
    known = (out[..., 3] > 0.02).astype(np.float32)
    near, done = out[..., :3] * known[..., None], known.copy()
    for size in (1.5, 4, 12):
        weight = blur(known, size)
        share = np.clip(weight * 20, 0, 1) * (1 - np.minimum(done, 1))
        near += blur(out[..., :3] * known[..., None], size) / (weight[..., None] + 1e-6) * share[..., None]
        done += share
    out[..., :3] = np.where(known[..., None] > 0, out[..., :3], near / np.maximum(done, 1e-3)[..., None])
    return out, corners


def number_text(value: float) -> str:
    text = f"{value:.2f}".rstrip("0").rstrip(".")
    return "0" if text == "-0" else text


def text_of(value: Any) -> str:
    """A value as the map's code has it."""
    if isinstance(value, bool):
        return "true"
    if isinstance(value, list | tuple):
        return f"[{', '.join(map(text_of, value))}]"
    return number_text(value)


def table_of(place: Place, sheet: Sheet, corners: list[tuple[int, int]]) -> str:
    """The entry of a place in cutouts.ts."""

    def box(picture: int, rim: int = 0) -> list[int]:
        (x, y), (height, width) = corners[picture], sheet.pictures[picture].shape[:2]
        return [x + rim, y, width - 2 * rim, height]

    lines = [f"  {place.name}: {{ at: {text_of(place.view)}, "]
    if sheet.wake is not None:
        lines[0] += f"wake: {box(sheet.wake)}, "
    if sheet.wheels:
        lines[0] += "wheels: ["
        for picture, wheel, turn in sheet.wheels:
            own = f"sheet: {box(picture, BAND_RIM)}, veil: {box(picture + 1, VEIL_RIM)}"
            lines.append(f"    {{ {own}, turn: {turn:g}, rings: {text_of(wheel.rings)} }},")
        lines.append("  ], ")
    lines[-1] += "pieces: ["
    for piece in sheet.pieces:
        x, y = corners[piece.picture]
        own = {"sheet": f"[{x + piece.begins}, {y}, {piece.size[0]}, {piece.size[1]}]"}
        if piece.ground is not None:
            x, y = corners[piece.ground]
            own["ground"] = f"[{x + piece.begins / piece.smaller:g}, {y}, {piece.smaller}]"
        own |= {key: text_of(getattr(piece, key)) for key in ("at", "hinge", "end")}
        if piece.body:
            own["body"] = text_of(piece.body)
        own |= {key: text_of(value) for key, value in piece.more.items()}
        lines.append(f"    {{ kind: '{piece.kind}', {', '.join(f'{key}: {value}' for key, value in own.items())} }},")
    return "\n".join([*lines, "  ] },\n"])


def entries_in(table: str) -> dict[str, str]:
    """What cutouts.ts has of each place."""
    return {entry[1]: entry[0] for entry in re.finditer(r"^  (\w+): .*?^  \] \},\n", table, re.MULTILINE | re.DOTALL)}


def make(folder: Path, place: Place) -> tuple[str, str]:
    """Writes the sheet of a place, and gives its entry in cutouts.ts and what there is to say of it."""
    cv2.setNumThreads(2)
    numba.set_num_threads(2)
    # Should this fail, nothing from before may pass for what it was to leave.
    for old in moving.FOLDER.glob(f"{place.name}-*.npz"):
        old.unlink()
    cuts = {name: cut(thing) for name, thing in place.things.items() if not thing.turns}
    boats = [own for own in cuts.values() if own.thing.boat]
    if boats:
        cuts |= {own.thing.name: own for own in afloat(place, boats)}
    everything, sheet, off = list(cuts.values()), Sheet(), {}
    for name, thing in place.things.items():
        if thing.wheel:
            add_wheel(sheet, thing)
        elif thing.disc:
            add_disc(sheet, thing)
        else:
            taken = apart(cuts[name], everything)
            add_thing(sheet, taken)
            keep_for_maps(taken.own)
            off[name] = taken.off_at_rest()
    if place.wake:
        add_wake(sheet)
    picture, corners = laid(sheet.pictures)
    path = folder / f"cutouts/{place.name}.avif"
    # One thread alone would give another file than several.
    picture = Image.fromarray(bytes_of(picture[..., [2, 1, 0, 3]]))
    picture.save(path, quality=78, speed=3, subsampling="4:4:4", max_threads=2)
    worst = max(off, key=off.get)
    size = f"{picture.width} x {picture.height}, {path.stat().st_size // 1024} KB"
    told = f"{path.name}: {len(sheet.pieces)} pieces, {size}, {worst} is off by {off[worst]:.0f} at rest"
    return table_of(place, sheet, corners), told


if __name__ == "__main__":
    listed = places()
    asked = argparse.ArgumentParser()
    asked.add_argument("folder", nargs="?", type=Path, default=ART)
    asked.add_argument("--only", nargs="+", metavar="PLACE", choices=listed, default=listed)
    asked = asked.parse_args()
    table = asked.folder / "cutouts.ts"
    # A new folder begins with what the art has, for whoever looks at it in the map takes the other sheets from there.
    entries = entries_in((table if table.exists() else ART / table.name).read_text())
    if new := [name for name in listed if name not in {*entries, *asked.only}]:
        raise SystemExit(f"{table.name} does not have {', '.join(new)} yet, so make them as well")
    (asked.folder / "cutouts").mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(3) as workers:
        done = workers.map(partial(make, asked.folder), [listed[name] for name in asked.only])
        for name, (entry, told) in zip(asked.only, done, strict=True):
            entries[name] = entry
            print(told, flush=True)
    table.write_text(HEAD + "".join(entries[name] for name in listed) + "};\n")
