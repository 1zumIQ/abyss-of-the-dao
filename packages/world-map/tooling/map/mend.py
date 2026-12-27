"""Repairs a spot of the painting: has it painted anew and lays that into every level, so that nobody sees where.

    uv run map/mend.py look NAME          the spot with a ruler in map units, and what is marked on it
    uv run map/mend.py cut NAME           what the painter is shown
    uv run --env-file ../../../.env map/mend.py paint NAME [TAKES]
    uv run map/mend.py lay NAME TAKE      a take in its place, before and after, and nothing is written yet
    uv run map/mend.py commit NAME TAKE   the same, written into the sheets

`mends.toml` describes the spot by its name, and README.md says how a repair is made and when it is good. All pictures
go to .daoyuan/world-map/map/mends. New paint stays within its outline, its tone reaches three map units farther, and
everything else is as it was.

EVERY TAKE COSTS MONEY. TAKES says how many there are to be, one if nothing is said, and **those that are there already
count**. TAKE is the number of one. A take belongs to what its painter was told and shown (`mark_of` in `kit/paint.py`):
after another `cut`, or with other words, those from before are neither counted nor laid.
"""

import math
import sys
import tomllib

import cv2
import numpy as np

from kit.chart import NORTH, WEST
from kit.joining import aligned, flow_between
from kit.paint import mark_of, paint, prose
from kit.painting import FADES, FINEST, WHOLE, graded, painting, piece, put, scale_of, shows
from kit.paths import MADE, TOOLING, made
from kit.pictures import bytes_of, carried_on, disc, eased, grown, read
from laying import depth, laid, resized, toned

FOLDER = MADE / "map/mends"
FINE = scale_of(FINEST)
# Every level has whole pixels at the corners of a window if level 7 has a multiple of so many there.
STEP = 2 ** (FINEST - WHOLE)
# The painter is shown a window with so many pixels on each side. What it gives back is larger, and is made as small.
SHOWN = 2048
PAINTER = {"by": "nano-banana", "aspect": "1:1", "resolution": "4K"}
# In map units: how far within the outline the seam may look for its way, over how much new detail gives way to softer
# paint around it, how far the tone reaches, and how far around the hole light and colours are measured.
BAND, SOFTLY, BEYOND, MEASURED = 3, 8, 3, 26


class Mend:
    """A square window of the painting on the pixels of level 7, and what is marked on it."""

    def __init__(self, name: str) -> None:
        told = tomllib.loads((TOOLING / "map/mends.toml").read_text())
        self.name, self.told, self.rules = name, told[name], told["painter"]
        east, north = self.told["at"]
        self.side = round(self.told["side"] * FINE / STEP) * STEP
        middle = (east - WEST) * FINE, (NORTH - north) * FINE
        self.x, self.y = (round((at - self.side / 2) / STEP) * STEP for at in middle)
        self.west, self.north = WEST + self.x / FINE, NORTH - self.y / FINE
        self.wide = self.side / FINE

    def painting(self) -> np.ndarray:
        return painting(self.west, self.north - self.wide, self.west + self.wide, self.north, FINE)

    def spots(self, line: list[list[float]], side: int) -> np.ndarray:
        """Map units on the window when it has so many pixels, in sixteenths of these."""
        spots = (np.array(line) - [self.west, self.north]) * [1, -1] * (side / self.wide)
        return np.int32(np.round((spots - 0.5) * 16))

    def marked(self, what: str, side: int) -> np.ndarray:
        """What lies inside of outlines."""
        mask = np.zeros((side, side), np.uint8)
        for line in self.told[what]:
            cv2.fillPoly(mask, [self.spots(line, side)], 1, shift=4)
        return mask > 0

    def asked(self) -> tuple[str, list[bytes]]:
        """What the painter is told, and what it is shown, as `cut` has left that."""
        kind = "soft" if "empty" in self.told else "hole"
        prompt = "\n".join(prose(text) for text in (self.rules[kind], self.rules["world"], self.told["say"]))
        shown = [FOLDER / f"{self.name}-{picture}.png" for picture in ("hole", "before")]
        return prompt, [made(path, f"uv run map/mend.py cut {self.name}").read_bytes() for path in shown]

    def take(self, number: int | str) -> str:
        """The name of one of its takes."""
        return f"{self.name}-{mark_of(PAINTER, *self.asked())}-{number}"


def save(name: str, picture: np.ndarray) -> None:
    FOLDER.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(FOLDER / f"{name}.png"), bytes_of(picture))
    print(FOLDER / f"{name}.png")


def load(file: str) -> np.ndarray:
    return resized(read(FOLDER / file)[..., :3].astype(np.float32) / 255, SHOWN)


# ---- What the painter is shown


def look(mend: Mend) -> None:
    side, step = 1536, 10
    shown = bytes_of(resized(graded(mend.painting()), side))
    ink = {"color": (0, 255, 255), "lineType": cv2.LINE_AA}
    for east in range(math.ceil(mend.west / step) * step, math.ceil(mend.west + mend.wide), step):
        x = round((east - mend.west) * side / mend.wide)
        cv2.line(shown, (x, 0), (x, 12), thickness=2, **ink)
        cv2.putText(shown, str(east), (x + 4, 14), 0, 0.5, **ink)
    for north in range(math.ceil((mend.north - mend.wide) / step) * step, math.ceil(mend.north), step):
        y = round((mend.north - north) * side / mend.wide)
        cv2.line(shown, (0, y), (12, y), thickness=2, **ink)
        cv2.putText(shown, str(north), (16, y + 5), 0, 0.5, **ink)
    for what, colour in {"mask": (80, 80, 255), "lay": (80, 255, 80), "empty": (255, 200, 60)}.items():
        lines = [mend.spots(line, side) for line in mend.told.get(what, [])]
        cv2.polylines(shown, lines, True, colour, 2, cv2.LINE_AA, 4)
    save(f"{mend.name}-look", shown / 255)


def wiped(picture: np.ndarray, hole: np.ndarray) -> np.ndarray:
    """The hole filled with nothing but the soft continuation of what lies around it."""
    side = SHOWN // 4
    known = resized((~hole).astype(np.float32), side)
    # A pixel on the rim has the colour of what of it lies outside.
    around = resized(picture * (~hole)[..., None], side) / np.maximum(known, 1e-3)[..., None]
    filled = carried_on(around, known, (1.25, 3, 6.5, 13.5, 27.5, 55), gain=5)
    share = eased(depth(hole) / 6)[..., None]
    return picture * (1 - share) + resized(filled, SHOWN) * share


def cut(mend: Mend) -> None:
    before = resized(mend.painting(), SHOWN)
    save(f"{mend.name}-before", before)
    save(f"{mend.name}-hole", wiped(before, mend.marked("empty" if "empty" in mend.told else "mask", SHOWN)))


def have_painted(mend: Mend, takes: int) -> bool:
    names = [mend.take(number + 1) for number in range(takes)]
    return all(paint(PAINTER, *mend.asked(), FOLDER / f"{name}.webp") for name in names)


# ---- Into the painting


def before_and_after(mend: Mend, take: str) -> tuple[np.ndarray, np.ndarray]:
    """The window as it is, and with a take in it."""
    old = mend.painting()
    # What the painter was not to touch, and a little less than that.
    same = ~grown(mend.marked("mask", SHOWN), disc(33))
    shown = load(f"{mend.name}-hole.png")
    painted = aligned(shown, load(f"{mend.take(take)}.webp"), same)
    off = np.hypot(*cv2.split(flow_between(shown, resized(painted, SHOWN))))
    print(f"left over: {np.median(off[same]):.1f} pixels of {SHOWN}")
    new = resized(painted, mend.side)
    same = cv2.resize(np.uint8(same), old.shape[1::-1], interpolation=cv2.INTER_NEAREST)
    new = toned(old, new, (same > 0) & (depth(same) < MEASURED * FINE))
    limit = mend.marked("lay" if "lay" in mend.told else "mask", mend.side)
    return old, laid(old, new, limit, mend.told.get("band", BAND) * FINE, SOFTLY * FINE, BEYOND * FINE)


def change(level: int, x: int, y: int, by: np.ndarray, where: np.ndarray) -> list[str]:
    """Changes what one sees of a level. The close levels are painted a little farther than that, so that it shows in
    full. Paint that ends near there would then show more than it did, so it is mixed with what lies under it until one
    sees as much of it as before."""
    side, scale = where.shape[0], scale_of(level)
    if level == WHOLE:
        return put(level, x, y, piece(level, x, y, x + side, y + side)[..., :3] / 255 + by, where)
    fade, farther = FADES[level], math.ceil(14 * scale) if level > 5 else 0
    room = fade + farther
    by, where = np.pad(by, ((room, room), (room, room), (0, 0))), np.pad(where, room)
    x, y, side = x - room, y - room, side + 2 * room
    paint = piece(level, x - fade, y - fade, x + side + fade, y + side + fade)
    own = np.s_[fade:-fade, fade:-fade]
    painted = paint[..., 3] > 0
    more = painted | np.pad(grown(where, disc(2 * farther + 1)), fade)
    before, after = shows(level, painted)[own], shows(level, more)[own]
    west, north = WEST + x / scale, NORTH - y / scale
    under = painting(west, north - side / scale, west + side / scale, north, scale, level - 1)
    share = np.where(painted[own], np.minimum(before / np.maximum(after, 1e-4), 1), 0)[..., None]
    colours = under + (paint[own][..., :3] / 255 - under) * share + by
    return put(level, x, y, colours, where | more[own] & (after > before + 1e-4))


def commit(mend: Mend, take: str) -> None:
    old, new = before_and_after(mend, take)
    where = np.abs(new - old).max(2) > 0.3 / 255
    by = np.where(where[..., None], new - old, 0)
    # From the finest on, for each lies over the coarser ones as they were.
    for level in range(FINEST, WHOLE - 1, -1):
        finer = 2 ** (FINEST - level)
        smaller = resized(by, mend.side // finer), resized(where.astype(np.float32), mend.side // finer) > 0
        print(f"level {level}: {', '.join(change(level, mend.x // finer, mend.y // finer, *smaller))}")
    rows, columns = np.nonzero(where)
    west, east = (mend.west + at / FINE for at in (columns.min(), columns.max() + 1))
    south, north = (mend.north - at / FINE for at in (rows.max() + 1, rows.min()))
    print(f"now cut the tiles: uv run map/tiles.py --over {west:.0f} {south:.0f} {east:.0f} {north:.0f}")


if __name__ == "__main__":
    what, name, *more = sys.argv[1:]
    mend = Mend(name)
    match what:
        case "look":
            look(mend)
        case "cut":
            cut(mend)
        case "paint":
            sys.exit(not have_painted(mend, int(more[0]) if more else 1))
        case "lay":
            save(f"{mend.take(more[0])}-laid", graded(np.hstack(before_and_after(mend, more[0]))))
        case "commit":
            commit(mend, more[0])
