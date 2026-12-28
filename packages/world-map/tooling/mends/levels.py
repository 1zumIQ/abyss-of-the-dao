"""Recover the painting on either side of the dragon, before later work on the land.

    uv run mends/levels.py before
    uv run mends/levels.py ruin

The old programs worked on a whole third level and sparse blocks of four sheets on the finer ones. Rebuild these in
.daoyuan/world-map/mends, using the painting itself everywhere that it still has the same pixels.
"""

import argparse
import tomllib
from pathlib import Path

import cv2
import numpy as np

from kit.chart import PIXELS
from kit.painting import FINEST, WHOLE, piece
from kit.paths import MADE, original
from kit.pictures import read

LEVELS = tomllib.loads(Path(__file__).with_suffix(".toml").read_text())
BLOCK = 2 * PIXELS


def block(version: str, level: int, column: int, row: int) -> np.ndarray:
    """The four sheets of a block. Keep the original colour even where a level shows no paint."""
    x, y = column * BLOCK, row * BLOCK
    paint = piece(level, x, y, x + BLOCK, y + BLOCK)
    changes = LEVELS["sheets"]
    for i in range(2):
        for j in range(2):
            name = f"{level}-{2 * column + i}-{2 * row + j}"
            folder = "both" if name in changes["both"] else version
            if name in changes.get(folder, ()):
                old = read(original(f"mends/levels/{folder}/{name}.webp"))
                if old.shape[2] == 3:
                    old = cv2.cvtColor(old, cv2.COLOR_BGR2BGRA)
                paint[j * PIXELS : (j + 1) * PIXELS, i * PIXELS : (i + 1) * PIXELS] = old
    return paint


def rebuild(version: str) -> None:
    letter = "r" if version == "before" else "w"
    folder = MADE / "mends" / f"{letter}{WHOLE}"
    folder.mkdir(parents=True, exist_ok=True)
    # The northern realm has two rows of blocks above row zero. The mortal world has four below it.
    base = np.lib.format.open_memmap(folder / "all.npy", "w+", np.uint8, (6 * BLOCK, 4 * BLOCK, 3))
    for row in range(-2, 4):
        for column in range(4):
            at = np.s_[(row + 2) * BLOCK : (row + 3) * BLOCK, column * BLOCK : (column + 1) * BLOCK]
            base[at] = block(version, WHOLE, column, row)[..., :3]
    base.flush()
    np.save(folder / "open.npy", np.load(original("mends/levels/open.npz"))["sea"])

    for level in range(WHOLE + 1, FINEST + 1):
        folder = MADE / "mends" / f"{letter}{level}"
        folder.mkdir(exist_ok=True)
        groups = LEVELS["before"][str(level)]
        if version == "ruin":
            groups = groups + LEVELS["added"][str(level)]
        for column, *rows in groups:
            for row in rows:
                paint = block(version, level, column, row)
                np.savez(folder / f"{column}_{row}.npz", c=paint[..., :3], h=paint[..., 3] > 0)
        print(f"{folder.name}: {sum(len(group) - 1 for group in groups)} blocks")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", choices=["before", "ruin"])
    rebuild(parser.parse_args().version)
