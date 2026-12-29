"""Lifts the painted drawings of the pilgrim off their sheets and packs them for the map.

    uv run --env-file ../../../.env python -m suns.cels

The painter keeps to the layout (`guides.py`) to within a few pixels, so every drawing is moved by one shift until
it lies on its layout again, and never turned or stretched. In the rounds in which he stands or sits absolutely
still, only his cloak comes from each drawing, and all the rest of him from the first. Where his cloak unfurls too
fast for the eye, half steps are made from the drawings before and after them. Writes `pilgrim.png`, and `stone.png`
with him as he is found, to `.daoyuan/world-map/suns`.
"""

from concurrent.futures import ProcessPoolExecutor
from functools import cache

import cv2
import numpy as np
from scipy.spatial import cKDTree

from kit.facts import facts
from kit.paths import MADE, original
from kit.pictures import blur, bytes_of, disc, eased, read
from suns.clay import Seen, seen
from suns.guides import SHEETS, STANDS, TALL, cells_of
from suns.perform import played

SUNS = facts()["suns"]
SHEET = SUNS["sheet"]
(WIDE, HIGH), FOOT, GRID = SHEET["cell"], SHEET["foot"], SHEET["grid"]
# Pixels of the map's sheet to his height.
UNIT = SUNS["height"] * SHEET["scale"]
STILL = "praise", "praise-aside", "sulk", "gaze"
# Half steps between the drawings of a painted run.
HALVES = {"unfurl": "muse"}
# How far a drawing may lie beside its layout, as a share of the height of its cell.
ASTRAY = 0.03


def lifted(sheet: np.ndarray) -> np.ndarray:
    """A sheet as light times cover, and its cover, without the magenta on which it was painted."""
    picture = np.float32(sheet) / 255
    ground = np.median(np.concatenate([picture[:20].reshape(-1, 3), picture[-20:].reshape(-1, 3)]), axis=0)
    # Nothing on him has more red and more blue than green, so the ground can be told from him in the edge of a brush
    # mark too.
    magenta = (np.minimum(picture[..., 0], picture[..., 2]) - picture[..., 1]) / (min(ground[0], ground[2]) - ground[1])
    cover = 1 - eased(magenta, 0.10, 0.92)
    paint = np.clip(picture - (1 - cover[..., None]) * ground, 0, 1)
    # What is left of it in his own colours.
    spill = np.maximum(np.minimum(paint[..., 0], paint[..., 2]) - paint[..., 1], 0)
    paint[..., 0] -= spill
    paint[..., 2] -= spill
    return np.dstack([np.minimum(paint, cover[..., None]), cover])


def brushed(picture: np.ndarray, radius: int) -> np.ndarray:
    """The same in patches as wide as a brush, for the map is painted broadly and the drawings are not. Around every
    spot eight wedges are looked at, and the calmest of them say what it becomes, so edges stay and thin lines go."""
    y, x = np.mgrid[-radius : radius + 1, -radius : radius + 1].astype(np.float32)
    far, turn = np.hypot(x, y), np.arctan2(y, x)
    total, weight = np.zeros_like(picture), np.zeros((*picture.shape[:2], 1), np.float32)
    for wedge in range(8):
        aside = np.abs((turn - wedge * np.pi / 4 + np.pi) % (2 * np.pi) - np.pi)
        share = np.exp(-1.5 * (far / (0.62 * radius)) ** 2) * np.clip(1.25 - aside / (np.pi / 4), 0, 1)
        share[far > radius + 0.3] = 0
        share[radius, radius] = 0.8 * share.max()
        share /= share.sum()
        mean = cv2.filter2D(picture, -1, share)
        unrest = np.clip(cv2.filter2D(picture**2, -1, share) - mean**2, 0, None)[..., :3].sum(2)
        calm = 1 / (1 + 1e-3 * (255 * np.sqrt(unrest)) ** 4)[..., None]
        total += mean * calm
        weight += calm
    return total / weight


def shift_between(layout: np.ndarray, painted: np.ndarray, most: int) -> tuple[float, float]:
    """How far a painted figure lies to the right of its layout and below it."""
    one, other = (blur(np.float32(cover), 1.5) for cover in (layout, painted))
    likeness = cv2.matchTemplate(other, one[most:-most, most:-most], cv2.TM_CCOEFF_NORMED)
    _, _, _, (x, y) = cv2.minMaxLoc(likeness)

    def between(before: float, here: float, after: float) -> float:
        bend = before - 2 * here + after
        return 0.5 * (before - after) / bend if bend else 0.0

    inner = 0 < x < likeness.shape[1] - 1 and 0 < y < likeness.shape[0] - 1
    if not inner:
        raise ValueError(f"A drawing lies more than {most} pixels beside its layout")
    return x - most + between(*likeness[y, x - 1 : x + 2]), y - most + between(*likeness[y - 1 : y + 2, x])


@cache
def sheet_of(name: str) -> tuple[np.ndarray, np.ndarray]:
    return lifted(read(original(f"suns/{name}.avif"))), lifted(read(MADE / "suns" / f"{name}-guide.webp"))


def drawing(name: str, row: int, column: int) -> np.ndarray:
    """One drawing in a cell of the map's sheet."""
    sheet, guide = sheet_of(name)
    rows = cells_of(name)
    down, across = sheet.shape[0] / len(rows), sheet.shape[1] / len(rows[0])
    guide = cv2.resize(guide, sheet.shape[1::-1], interpolation=cv2.INTER_AREA)
    area = np.s_[round(row * down) : round((row + 1) * down), round(column * across) : round((column + 1) * across)]
    x, y = shift_between(guide[area][..., 3], sheet[area][..., 3], round(ASTRAY * down))
    # Twice as fine first, for the brush. There it is four pixels wide.
    share, fine = TALL * down / UNIT, 2
    left, top = (column + STANDS[0]) * across + x, (row + STANDS[1]) * down + y
    place = np.float32([[share / fine, 0, left - FOOT[0] * share], [0, share / fine, top - FOOT[1] * share]])
    # Of a neighbour nothing gets into the cell.
    own = np.zeros_like(sheet)
    own[area] = sheet[area]
    own = blur(own, 0.42 * share / fine)
    drawn = cv2.warpAffine(own, place, (WIDE * fine, HIGH * fine), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
    return cv2.resize(brushed(drawn, 4), (WIDE, HIGH), interpolation=cv2.INTER_AREA)


def cloaked(run: str) -> np.ndarray:
    """Where his cloak is in any drawing of a round, and a little beyond."""
    where = np.zeros((HIGH, WIDE), bool)
    for drawn in played(run).drawings:
        piece = seen(drawn.mesh, (WIDE, HIGH), tuple(FOOT), UNIT).piece
        where |= piece == drawn.mesh.piece.max()
    return blur(np.float32(cv2.dilate(np.uint8(where), disc(9))), 1.2)


def unfurled(now: Seen, beside: list[tuple[np.ndarray, Seen]]) -> np.ndarray:
    """His cloak alone between two painted drawings of it. Every stroke lies where it does on the cloth and goes along
    with that. The cloth has its paint from the nearer of the two, and from the other what that does not show."""
    cloak = now.piece.max()
    spots = now.piece == cloak
    paint, far = np.zeros((spots.sum(), 4), np.float32), np.full(spots.sum(), np.inf)
    for cell, view in beside:
        there = (view.piece == cloak) & (cell[..., 3] > 0.9)
        away, nearest = cKDTree(view.marks[there]).query(now.marks[spots], k=3)
        share = 1 / (away + 1e-4)
        better = away[:, 0] + 0.02 < far
        paint[better] = ((cell[there][nearest] * share[..., None]).sum(1) / share.sum(1)[:, None])[better]
        far = np.where(better, away[:, 0], far)
    out = np.zeros((*now.piece.shape, 4), np.float32)
    out[spots] = paint
    return out


def halves(run: str) -> list[np.ndarray]:
    """All half steps of a run. Only his cloak goes on in them, and all the rest of him waits."""
    of, fine = HALVES[run], 2
    size, foot = (WIDE * fine, HIGH * fine), (FOOT[0] * fine, FOOT[1] * fine)

    def views(name: str) -> list[Seen]:
        return [seen(one.mesh, size, foot, UNIT * fine) for one in played(name).drawings]

    cells, out = drawn(of), []
    # Twice as fine, for its edges are soft.
    large = [cv2.resize(cell, size, interpolation=cv2.INTER_CUBIC) for cell in cells]
    beside = list(zip(large, views(of), strict=True))
    for at, now in enumerate(views(run)):
        # It gets wider, so the later drawing shows more of it, and the earlier one more of his arms.
        cloth = cv2.resize(unfurled(now, [beside[at + 1], beside[at]]), (WIDE, HIGH), interpolation=cv2.INTER_AREA)
        out.append(cloth + cells[at] * (1 - cloth[..., 3:]))
    return out


def names() -> list[tuple[str, int]]:
    """The runs of the map in their order, by the names that they have here, each with its number of drawings."""
    return [
        ("".join(f"-{letter.lower()}" if letter.isupper() else letter for letter in name), run["count"])
        for name, run in SHEET["runs"].items()
    ]


def drawn(run: str) -> list[np.ndarray]:
    """All drawings of a run."""
    if run in HALVES:
        return halves(run)
    places = {
        cell: (name, row, column)
        for name in SHEETS
        if name not in ("model", "stone")
        for row, cells in enumerate(cells_of(name))
        for column, cell in enumerate(cells)
    }
    cells = [drawing(*places[f"{run} {number + 1}"]) for number in range(len(played(run).drawings))]
    if run in STILL:
        share = cloaked(run)[..., None]
        cells = [cells[0] + (cell - cells[0]) * share for cell in cells]
    return cells


def packed(cells: list[np.ndarray], grid: list[int]) -> np.ndarray:
    sheet = np.zeros((grid[1] * HIGH, grid[0] * WIDE, 4), np.float32)
    for at, cell in enumerate(cells):
        row, column = divmod(at, grid[0])
        sheet[row * HIGH : (row + 1) * HIGH, column * WIDE : (column + 1) * WIDE] = cell
    # A picture file has the colours without their cover.
    return np.dstack([sheet[..., :3] / np.maximum(sheet[..., 3:], 1e-3), sheet[..., 3]])


if __name__ == "__main__":
    order = names()
    with ProcessPoolExecutor(6) as pool:
        cells = dict(zip([name for name, _ in order], pool.map(drawn, [name for name, _ in order]), strict=True))
    counted = [(name, len(cells[name])) for name, _ in order]
    if counted != order:
        raise SystemExit(f"`SUNS_SHEET` has {order}, and `poses.py` {counted}")
    cut = [
        f"{name} {at + 1}"
        for name, run in cells.items()
        for at, cell in enumerate(run)
        if cell[[0, -1], :, 3].max() + cell[:, [0, -1], 3].max() > 0.05
    ]
    if cut:
        print("do not fit into their cells:", ", ".join(cut))
    for name, some, grid in (
        ("pilgrim", [cell for run in cells.values() for cell in run], GRID),
        ("stone", [drawing("stone", 0, 0)], SHEET["stone"]),
    ):
        sheet = packed(some, grid)
        cv2.imwrite(str(MADE / "suns" / f"{name}.png"), bytes_of(sheet))
        print(name, len(some), "drawings,", f"{sheet.shape[1]} x {sheet.shape[0]}")
