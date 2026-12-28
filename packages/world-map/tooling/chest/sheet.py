"""Cuts the drawings of the chest out of their sheets, lays them on one spot and packs them for the map.

    uv run --env-file ../../../.env python -m chest.sheet

`runs.toml` says which drawings follow each other, `CHEST_SHEET` in `src/ui/art/chest.ts` how they lie on the map's
sheets. The three sheets go to `.daoyuan/world-map/chest`, from where `make.sh` packs them.
"""

import re
import tomllib
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np

from chest.build import built, told
from chest.stand import Standing, coffers, people
from kit.facts import facts
from kit.paths import MADE, TOOLING, made
from kit.pictures import LUMA, bytes_of, eased

SHEET = facts()["chest"]["sheet"]
FINE = SHEET["scale"]
KINDS = "coffer", "people"


def runs(kind: str) -> dict[str, list[tuple[str, int]]]:
    """The drawings of each run, by the sheet they come from and their number on it."""
    listed = tomllib.loads((TOOLING / "chest/runs.toml").read_text())[kind]
    drawings = {
        run: [
            (name, number)
            for name, first, last in re.findall(r"([a-z-]+) (\d+)(?:-(\d+))?", told)
            for number in range(int(first), int(last or first) + 1)
        ]
        for run, told in listed.items()
    }
    known = {run: one["count"] for run, one in SHEET[kind]["runs"].items()}
    counted = {run: len(one) for run, one in drawings.items()}
    if known != counted:
        raise SystemExit(f"`CHEST_SHEET` has {known} for {kind}, and `runs.toml` {counted}")
    return drawings


def laid(standing: Standing, kind: str) -> np.ndarray:
    """A drawing in its cell on the map, as light times cover, and the cover."""
    foot, share = SHEET[kind]["foot"], FINE / standing.unit
    paint = np.dstack([standing.cel.paint[..., :3] * standing.cel.paint[..., 3:], standing.cel.paint[..., 3]])
    # Fine strokes would come and go between the pixels of the map if they were not spread over them first.
    edge = 40
    paint = cv2.GaussianBlur(cv2.copyMakeBorder(paint, *[edge] * 4, cv2.BORDER_CONSTANT), (0, 0), 0.42 / share)
    x, y = standing.x - standing.cel.left + edge, standing.y - standing.cel.top + edge
    place = np.float32([[share, 0, foot[0] - x * share], [0, share, foot[1] - y * share]])
    return cv2.warpAffine(paint, place, SHEET[kind]["cell"], flags=cv2.INTER_LINEAR)


def cells_of(job: tuple[str, str]) -> list[np.ndarray]:
    kind, name = job
    return [laid(one, kind) for one in (coffers if kind == "coffer" else people)(name)]


def rebuilt(drawing: str) -> np.ndarray:
    name, number = drawing.split()
    return built(name, int(number))


def yellow(cell: np.ndarray) -> np.ndarray:
    """How much of each spot is the paper of the talisman or gold."""
    blue, green, red = np.moveaxis(cell[..., :3], -1, 0)
    return eased(np.minimum(red, green * 1.35) - blue, 0.24, 0.4)


def rubbed(mask: np.ndarray) -> np.ndarray:
    """The same with a soft rim, wide enough for the dark line around it."""
    return cv2.GaussianBlur(cv2.dilate(np.float32(mask), np.ones((3, 3))), (0, 0), 0.7)[..., None]


def rising(drawn: dict, number: int) -> np.ndarray:
    """She straightens up again after the slap: the drawings of it backwards, but the paper stays where it sticks."""
    here, stuck, bare = (drawn["coffer", "heave-last"][one - 1] for one in (number, 15, 10))
    left, top, right, bottom = PAPER
    spot = np.zeros(here.shape[:2], np.float32)
    spot[top:bottom, left:right] = yellow(stuck)[top:bottom, left:right]
    # The paper in her hand: all that is yellow on the front of the coffer and was not there before she took it out.
    held = np.zeros_like(spot)
    held[HELD[1] : HELD[3], HELD[0] : HELD[2]] = np.maximum(yellow(here) - yellow(bare), 0)[
        HELD[1] : HELD[3], HELD[0] : HELD[2]
    ]
    empty = here * (1 - rubbed(held)) + bare * rubbed(held)
    return empty * (1 - rubbed(spot)) + stuck * rubbed(spot)


def slurping(drawn: dict, number: int) -> np.ndarray:
    """The tongue whips back with the coin: the drawings of its coming backwards, with the hand that is left empty."""
    here, empty = drawn["coffer", "coin"][number - 1], drawn["coffer", "coin"][4]
    green, red = here[..., 1], here[..., 2]
    tongue = eased(red - 1.55 * green, 0.1, 0.22) * eased(red, 0.3, 0.45)
    hand = np.zeros(here.shape[:2], np.float32)
    hand[HAND[1] : HAND[3], HAND[0] : HAND[2]] = 1
    hand = cv2.GaussianBlur(hand, (0, 0), 1.2) * (1 - cv2.GaussianBlur(tongue, (0, 0), 0.8))
    return here * (1 - hand[..., None]) + empty * hand[..., None]


# Boxes in a cell of the coffer, from its north-west corner: where the talisman sticks, where she may hold it on the way
# there, and the hand with the coin.
PAPER = 50, 78, 76, 112
HELD = 44, 34, 92, 112
HAND = 104, 14, 150, 62


def aired(sheet: np.ndarray) -> np.ndarray:
    """The colours as they look through the thin air under the ribs: the lines less black, the red less loud, and the
    shadows a little bluer than the light."""
    grey = (sheet[..., :3] @ LUMA)[..., None]
    muted = grey + 0.88 * (sheet[..., :3] - grey)
    air = np.float32([0.60, 0.58, 0.52])
    veil = 0.13 - 0.09 * eased(grey, 0.05, 0.6)
    return np.dstack([muted * (1 - veil) + air * veil, sheet[..., 3]])


def packed(cells: list[np.ndarray], grid: list[int]) -> np.ndarray:
    high, wide = cells[0].shape[:2]
    sheet = np.zeros((grid[1] * high, grid[0] * wide, 4), np.float32)
    for at, cell in enumerate(cells):
        row, column = divmod(at, grid[0])
        sheet[row * high : (row + 1) * high, column * wide : (column + 1) * wide] = cell
    # A picture file has the colours without their cover.
    return aired(np.dstack([sheet[..., :3] / np.maximum(sheet[..., 3:], 1e-3), sheet[..., 3]]))


def moved(cell: np.ndarray, kind: str) -> np.ndarray:
    """A drawing of the sisters in a cell of the coffer."""
    (x, y), (east, down), size = SHEET[kind]["foot"], SHEET["coffer"]["foot"], SHEET["coffer"]["cell"]
    return cv2.warpAffine(cell, np.float32([[1, 0, east - x], [0, 1, down - y]]), size, flags=cv2.INTER_NEAREST)


if __name__ == "__main__":
    order = {kind: runs(kind) for kind in KINDS}
    alone = {"rise": rising, "slurp": slurping}
    jobs = sorted({(kind, name) for kind in KINDS for run in order[kind].values() for name, _ in run})
    anew = list(told()["drawing"])
    with ProcessPoolExecutor(8) as pool:
        drawn = dict(zip(jobs, pool.map(cells_of, jobs), strict=True))
        for drawing, cell in zip(anew, pool.map(rebuilt, anew, chunksize=4), strict=True):
            name, number = drawing.split()
            drawn[told()["sheet"][name]["kind"], name][int(number) - 1] = cell
    cells = {
        kind: {
            run: [
                alone[run](drawn, number) if run in alone else drawn[kind, name][number - 1]
                for name, number in drawings
            ]
            for run, drawings in order[kind].items()
        }
        for kind in KINDS
    }
    folder = MADE / "chest"
    fringe = np.float32(cv2.imread(str(made(folder / "fringe.png", "chest/ground.py")), cv2.IMREAD_GRAYSCALE)) / 255
    quiet = [
        *cells["coffer"]["rest"],
        *cells["coffer"]["coin"][:2],
        *(moved(cell, "people") for cell in cells["people"]["idle"]),
        np.dstack([fringe] * 4),
    ]
    sheets = {kind: [cell for run in cells[kind].values() for cell in run] for kind in KINDS} | {"quiet": quiet}
    for name, one in sheets.items():
        sheet = packed(one, SHEET[name]["grid"])
        cv2.imwrite(str(folder / f"{name}.png"), bytes_of(sheet))
        print(name, len(one), "drawings,", f"{sheet.shape[1]} x {sheet.shape[0]}")
