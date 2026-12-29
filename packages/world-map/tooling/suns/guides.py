"""What the painter of the pilgrim paints over: sheets of his drawings in flat colours with their outlines, on
magenta.

    uv run --env-file ../../../.env python -m suns.guides [SHEET or SAMPLE ...]

The clay figure only says where everything is and how large. Whoever is shown a figure with light and shade on it
paints a figure of clay, so the painter gets neither. `sheets.toml` says which drawings stand on which sheet. They
go to `.daoyuan/world-map/suns/<sheet>-guide.webp`, where `kit/paint.py` finds them, and beside them go the pieces of
the map from which the painter takes its hand.
"""

import sys
import tomllib
from concurrent.futures import ProcessPoolExecutor
from functools import cache
from typing import NamedTuple

import cv2
import numpy as np

from kit.chart import chart
from kit.paths import MADE, TOOLING
from kit.pictures import blur, bytes_of, disc, eased, keep
from suns.clay import BOOT, CLOAK, CLOTH, LAMES, PLATE, RING, SKIN, TUFT, Mesh, seen
from suns.perform import played


def ink(*tones: str) -> np.ndarray:
    """Colours as one writes them, dark to light: blue, green and red from 0 to 1."""
    return np.array([[int(tone[at : at + 2], 16) / 255 for at in (4, 2, 0)] for tone in tones], np.float32)


SHEETS = tomllib.loads((TOOLING / "suns/sheets.toml").read_text())
# How large the guides are, by the shape of the sheet, and how much of the height of a cell he takes to his crown.
SIZES = {"1:1": (2400, 2400), "3:2": (2880, 1920), "4:3": (2560, 1920), "3:4": (1440, 1920)}
TALL = 0.64
# Where he stands in a cell, from its north-west corner.
STANDS = 0.5, 0.865
MAGENTA = np.float32([1, 0, 1])
FLAT = {
    CLOAK: ink("451b18")[0],
    PLATE: ink("55432c")[0],
    LAMES: ink("443421")[0],
    CLOTH: ink("241c20")[0],
    SKIN: ink("5e4234")[0],
    TUFT: ink("5c1f19")[0],
    RING: ink("7f6131")[0],
    BOOT: ink("1a1518")[0],
}
LINE, THREAD = ink("140d10")[0], ink("6e5029")[0]


def line(value: np.ndarray, at: float | np.ndarray, wide: float | np.ndarray, soft: float) -> np.ndarray:
    """1 on a line and 0 beside it."""
    return 1 - eased(np.abs(value - at), wide, wide + soft)


@cache
def wear() -> np.ndarray:
    """Heights without order, from 0 to 1, that belong to the cloth: where its gold has gone, and how far fire has
    eaten into its hem."""
    source, out = np.random.default_rng(17), np.zeros((512, 512), np.float32)
    for size, share in ((9, 0.5), (22, 0.3), (60, 0.2)):
        out += share * cv2.resize(
            source.uniform(0, 1, (size, size)).astype(np.float32), (512, 512), interpolation=cv2.INTER_CUBIC
        )
    return np.clip((out - out.mean()) / (4.4 * out.std()) + 0.5, 0, 1)


def worn(u: np.ndarray, v: np.ndarray) -> np.ndarray:
    return cv2.remap(
        wear(),
        np.float32((u + 1) * 255.5),
        np.float32(np.clip(v, 0, 1) * 511),
        cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_REFLECT,
    )


def eaten(u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Where the cloth has gone: a singed hem, deep in some places and whole in others."""
    return v > 0.995 - 0.13 * eased(worn(u, np.full_like(v, 0.31)), 0.42, 0.95)


def embroidery(u: np.ndarray, v: np.ndarray, long: float = 2.55, hemmed: bool = True) -> np.ndarray:
    """What is left of the gold on his cloak: a hem along its sides and below, and a sun with rays like flames between
    his shoulders. So many of its half widths the cloak is `long` there, for a sun is no oval."""
    hem = np.maximum(line(v, 0.93, 0.016, 0.010), line(np.abs(u), 0.94, 0.020, 0.014) * (v < 0.94)) * hemmed
    x, y = u, (v - 0.40) * long
    far, turn = np.hypot(x, y), np.arctan2(y, x) / (2 * np.pi)
    ray = np.abs((turn * 14 + 1.1 * far) % 1 - 0.5)
    rays = 1 - eased(ray, 0.30 * np.clip((0.40 - far) / 0.17, 0, 1), 0.30 * np.clip((0.40 - far) / 0.17, 0, 1) + 0.06)
    sun = np.maximum(line(far, 0.195, 0.014, 0.012), 1 - eased(far, 0.135, 0.150))
    gold = np.maximum(hem, np.maximum(sun, rays * (far > 0.215) * (far < 0.395)))
    return gold * eased(worn(u, v), 0.34, 0.56)


class Dress(NamedTuple):
    """The colours of a figure, the one of what is worked into its cloak, how long that is in its half widths, and
    whether it has a hem, of which fire has eaten."""

    colours: dict[int, np.ndarray]
    thread: np.ndarray
    long: float
    hemmed: bool


HIS = Dress(FLAT, THREAD, 2.55, hemmed=True)


def flat(
    mesh: Mesh, size: tuple[int, int], foot: tuple[float, float], unit: float, fine: int = 2, dress: Dress = HIS
) -> np.ndarray:
    """One drawing in flat colours with its lines, and its cover."""
    at = (size[0] * fine, size[1] * fine), (foot[0] * fine, foot[1] * fine), unit * fine
    whole, cloth = seen(mesh, *at), mesh.piece.max()
    # Behind what fire has eaten of his cloak one sees the rest of him.
    bare = seen(
        mesh._replace(
            faces=mesh.faces[mesh.piece != cloth],
            made=mesh.made[mesh.piece != cloth],
            piece=mesh.piece[mesh.piece != cloth],
        ),
        *at,
    )
    gone = (whole.piece == cloth) & dress.hemmed
    gone &= eaten(np.float32(whole.marks[..., 0]), np.float32(whole.marks[..., 1]))
    # No crumb of it hangs in the air.
    _, parts, sizes, _ = cv2.connectedComponentsWithStats(np.uint8((whole.piece == cloth) & ~gone))
    gone |= (whole.piece == cloth) & (sizes[parts, cv2.CC_STAT_AREA] < (unit * fine * 0.05) ** 2)
    depth, facing, marks, what, piece = (
        np.where(gone[(...,) + (None,) * (one.ndim - 2)], other, one) for one, other in zip(whole, bare, strict=True)
    )
    # A plate that pokes through his cloak lies under it.
    _, parts, sizes, _ = cv2.connectedComponentsWithStats(np.uint8(piece != cloth))
    under = (
        (piece != cloth)
        & (sizes[parts, cv2.CC_STAT_AREA] < (unit * fine * 0.06) ** 2)
        & (cv2.dilate(np.uint8(piece == cloth), disc(9)) > 0)
    )
    under &= ~gone
    what, piece = np.where(under, CLOAK, what), np.where(under, cloth, piece)
    marks = np.where(under[..., None], 0.5, marks)
    there = what >= 0
    colour = np.stack([dress.colours[kind] for kind in range(8)])[np.where(there, what, 0)]
    wide = unit * fine * 0.0026
    u, v = np.float32(marks[..., 0]), np.float32(marks[..., 1])
    cloak = piece == cloth
    worked = embroidery(u, v, dress.long, dress.hemmed) * cloak
    colour = colour + (dress.thread - colour) * (0.85 * worked)[..., None]
    # Rows of plates.
    rows = np.where(what == LAMES, v * 4, 0.5) % 1
    colour = colour * (1 - 0.45 * (1 - eased(np.abs(rows - 0.0), 0.0, 0.16)))[..., None]
    # A line wherever one part ends and another begins, or lies in front of another.
    near = np.float32(np.where(there, depth, 9))
    kernel = np.ones((3, 3), np.uint8)
    edge = (cv2.dilate(near, kernel) - cv2.erode(near, kernel) > 0.022) & (cv2.dilate(np.uint8(there), kernel) > 0)
    kinds = np.float32(what)
    edge |= (cv2.dilate(kinds, kernel) != cv2.erode(kinds, kernel)) & (cv2.dilate(np.uint8(there), kernel) > 0)
    # The deep places between the folds of his cloak.
    x = blur(np.float32(facing[..., 0] * there), 2.0 * wide)
    bend = -cv2.Sobel(x, cv2.CV_32F, 1, 0, ksize=3) / 8 * wide * 14
    fold = eased(bend, 0.15, 0.27) * cloak * (cv2.erode(np.uint8(cloak), np.ones((9, 9), np.uint8)) > 0)
    lines = np.maximum(
        np.clip(blur(np.float32(edge), 0.5 * wide) * 2.4, 0, 1), 0.62 * blur(np.float32(fold), 0.4 * wide)
    )
    colour = colour + (LINE - colour) * (0.34 * np.clip(lines, 0, 1))[..., None]
    cover = np.maximum(np.float32(there), np.clip(blur(np.float32(edge), 0.5 * wide) * 2.4, 0, 1))
    return cv2.resize(np.float32(np.dstack([colour * cover[..., None], cover])), size, interpolation=cv2.INTER_AREA)


def cells_of(name: str) -> list[list[str]]:
    return [[cell.strip() for cell in row.split(",")] for row in SHEETS[name]["rows"]]


def laid(name: str) -> np.ndarray:
    """A sheet: every drawing on the same spot of its cell."""
    rows = cells_of(name)
    wide, high = SIZES[SHEETS[name]["aspect"]]
    across, down = wide / len(rows[0]), high / len(rows)
    sheet = np.tile(MAGENTA, (high, wide, 1))
    for row, cells in enumerate(rows):
        for column, cell in enumerate(cells):
            if cell == ".":
                continue
            run, number = cell.rsplit(" ", 1)
            left, top = round(column * across), round(row * down)
            size = round((column + 1) * across) - left, round((row + 1) * down) - top
            drawn = flat(
                played(run).drawings[int(number) - 1].mesh, size, (STANDS[0] * across, STANDS[1] * down), TALL * down
            )
            area = np.s_[top : top + size[1], left : left + size[0]]
            sheet[area] = sheet[area] * (1 - drawn[..., 3:]) + drawn[..., :3]
    return sheet


class Sample(NamedTuple):
    """Square pieces of the map by their south-west corners, row by row, how wide each is, and pixels to a map unit.
    With these its strokes are as broad as those on the sheet beside which it is shown."""

    wide: int
    scale: int
    corners: list[list[tuple[int, int]]]


SAMPLES = {
    "hand": Sample(99, 11, [[(700, 7782), (905, 7716)], [(762, 7588), (940, 7560)]]),
    "slopes": Sample(80, 12, [[(744, 7566), (906, 7556)]]),
    "spires": Sample(60, 20, [[(776, 7606)]]),
}


def made(name: str) -> str:
    if name in SAMPLES:
        wide, scale, corners = SAMPLES[name]
        size = wide * scale
        rows = [
            np.hstack([chart(west, south, west + wide, south + wide, scale)[:size, :size] for west, south in row])
            for row in corners
        ]
        keep(np.uint8(np.clip(np.vstack(rows), 0, 255)), MADE / "suns" / f"{name}.webp")
    else:
        keep(bytes_of(laid(name)), MADE / "suns" / f"{name}-guide.webp")
    return name


if __name__ == "__main__":
    with ProcessPoolExecutor(6) as pool:
        for name in pool.map(made, sys.argv[1:] or [*SAMPLES, *SHEETS]):
            print(name)
