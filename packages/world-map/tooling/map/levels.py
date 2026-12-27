"""Puts what a wonder changes into every level of the painting. After its other programs.

    uv run map/levels.py WONDER [FOLDER]

WONDER is `dragon/ruin` or `deer/untouched`. Its programs have written `new.png`, its piece of the map as it is to be,
and `share.png`, how much of that counts. The levels 6 and 5 get paint of their own, and the coarser ones the same
picture made smaller. On each of them this takes the place of all that is in the piece by now
(`originals/map/painting`), also of repairs that were made there since. A sheet that stays as it is is not written. And
what other programs of the map have to know of the wonder goes to where they look for it (`tells` in `placed.toml`).

With a FOLDER it goes there instead: `<level>-<x>-<y>.png` begins on these pixels of the level, counted as in
`kit/painting.py`, and is transparent where the level has no paint.
"""

import shutil
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

from kit.chart import PIXELS
from kit.painting import PAINTING, sheet, squares
from kit.paths import ORIGINALS, made
from kit.pictures import keep, read
from kit.piece import Piece, Spot


def replace(level: int, x: int, y: int, picture: np.ndarray) -> int:
    """Puts a piece into the sheets of a level, and says how many of them that changes."""

    def into(square: tuple[int, int, Spot, Spot]) -> bool:
        column, row, here, there = square
        before = sheet(level, column, row)
        before = np.zeros((PIXELS, PIXELS, 4), np.uint8) if before is None else before
        after = before.copy()
        after[there] = picture[here]
        if np.array_equal(before, after):
            return False
        keep(after, PAINTING / f"{level}-{column}-{row}.webp")
        return True

    with ThreadPoolExecutor(6) as pool:
        return sum(pool.map(into, squares(x, y, x + picture.shape[1], y + picture.shape[0])))


if __name__ == "__main__":
    piece, folder = Piece(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None
    new, share = (read(made(piece.made / f"{name}.png", f"{piece.folder}/make.sh")) for name in ("new", "share"))
    for level, x, y, picture in piece.levels(new, share):
        if folder is None:
            print(f"level {level}: {replace(level, x, y, picture)} sheets are new")
        else:
            folder.mkdir(parents=True, exist_ok=True)
            cv2.imwrite(str(folder / f"{level}-{x}-{y}.png"), picture)
            print(f"level {level}: {picture.shape[1]} x {picture.shape[0]} pixels from {x}, {y} on")
    if folder is None:
        for name, told in piece.placed.get("tells", {}).items():
            shutil.copyfile(piece.made / name, ORIGINALS / told)
    west, south, east, north = (round(border) for border in (piece.west, piece.south, piece.east, piece.north))
    print(f"now cut its tiles: uv run map/tiles.py --over {west} {south} {east} {north}")
