"""Counts how often a film of the stage flashes, for readers whom flashing light can harm.

    uv run kit/flashes.py [FOLDER]

**Run it over the whole of a bright scene before calling that done**, after `testing/stage/stage.ts film`. It reads the
frames in .daoyuan/world-map/stage/frames, or in the folder that it is given, and goes by the web guidelines (WCAG
2.3.1): light flashes where it grows and falls again, or falls and grows, by a tenth of the brightest there is while the
darker of both is below 0.8. That counts once more than a quarter of any field a third as wide and as high as the
picture does so. Saturated red counts by itself. The guidelines allow three of these in any one second, and the map only
two.
"""

import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np

from kit.paths import MADE, made

# The frames of the stage in a second, and how many flashes there may be in that time.
FRAMES, MOST = 60, 2
# The picture is looked at in so many cells across and down, and a field has a third of them each way.
ACROSS, DOWN = 36, 24
FIELD, SHARE = (ACROSS // 3, DOWN // 3), 0.25
# How far light has to go to count, below which its darker side has to lie, and the same for how red it is.
STEP, DARKER, REDDER = 0.1, 0.8, 20 / 320


def looked_at(path: Path) -> np.ndarray:
    """How bright each cell of a frame is, from 0 to 1, and how strongly it shines in saturated red."""
    small = cv2.resize(cv2.imread(str(path), cv2.IMREAD_REDUCED_COLOR_4), (ACROSS, DOWN), interpolation=cv2.INTER_AREA)
    shown = small[..., ::-1].astype(np.float32) / 255
    light = np.where(shown <= 0.04045, shown / 12.92, ((shown + 0.055) / 1.055) ** 2.4)
    red, green, blue = np.moveaxis(light, -1, 0)
    saturated = red / np.maximum(red + green + blue, 1e-6) >= 0.8
    return np.stack([red * 0.2126 + green * 0.7152 + blue * 0.0722, np.maximum(red - green - blue, 0) * saturated])


def turns(cells: np.ndarray, step: float, darker: float) -> np.ndarray:
    """In which frame which cell has gone far enough the other way since it last turned."""
    low, high = cells[0].copy(), cells[0].copy()
    # 1 while a cell grows brighter, -1 while it falls, and 0 until it has done either.
    way = np.zeros(cells.shape[1:], np.int8)
    turned = np.zeros(cells.shape, bool)
    for at, now in enumerate(cells):
        rises = (way <= 0) & (now - low >= step) & (low < darker)
        falls = (way >= 0) & (high - now >= step) & (now < darker)
        turned[at] = rises | falls
        way = np.where(rises, 1, np.where(falls, -1, way)).astype(np.int8)
        # From a turn on only what comes after it counts, and on the way there the farthest that it has been.
        low = np.where(turned[at], now, np.minimum(low, now))
        high = np.where(turned[at], now, np.maximum(high, now))
    return turned


def flashes(turned: np.ndarray) -> np.ndarray:
    """How many flashes the worst field shows in the second that begins with each frame."""
    sums = np.cumsum(np.concatenate([np.zeros_like(turned[:1], int), turned.astype(int)]), axis=0)
    starts = np.arange(len(turned))
    # Two turns are one flash.
    within = (sums[np.minimum(starts + FRAMES, len(turned))] - sums[starts]) // 2
    worst = np.zeros(len(turned), int)
    for many in range(1, within.max(initial=0) + 1):
        # A field lies within the picture. One that reached beyond its edge would only count for less.
        lit = (within >= many).astype(np.float32)
        share = np.stack([cv2.blur(one, FIELD, borderType=cv2.BORDER_CONSTANT) for one in lit])
        worst[share.max(axis=(1, 2)) > SHARE] = many
    return worst


if __name__ == "__main__":
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else MADE / "stage/frames"
    frames = sorted(made(folder, "pnpm exec tsx ../testing/stage/stage.ts film").glob("*.jpg"))
    with ProcessPoolExecutor() as workers:
        seen = np.array(list(workers.map(looked_at, frames, chunksize=16)))
    most = 0
    for kind, cells, step, darker in (("light", seen[:, 0], STEP, DARKER), ("red", seen[:, 1], REDDER, 1.0)):
        worst = flashes(turns(cells, step, darker))
        most = max(most, int(worst.max(initial=0)))
        print(f"{kind}: {worst.max(initial=0)} flashes in the worst second, from {int(worst.argmax()) / FRAMES:.2f} on")
    if most > MOST:
        raise SystemExit(f"That is more than the {MOST} a second that the map allows")
