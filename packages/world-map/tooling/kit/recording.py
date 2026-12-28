"""Looks through a film of the stage frame by frame: how much moves in it from second to second, and where it jumps.

    uv run kit/recording.py [FOLDER]

**Run it over the whole of a scene before calling that done**, after `testing/stage/stage.ts film`. It found a wind that
changed at once when somebody pressed in the middle of a gust, and no chosen moment had shown that. How much moves tells
which effect is the loudest: what only answers the pointer may not be louder than what a press does.

It reads the frames themselves, which the stage leaves in .daoyuan/world-map/stage/frames, for in a packed film every
key frame is a jump of its own. What it finds is shown in `recording.jpg` beside that folder (`kit/pops.py`).
"""

import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np

from kit.paths import MADE, made
from kit.pops import pops

# So many frames of the stage make a second, and it looks at every other one: the film of a scene shows thirty pictures
# in that time, so from one frame to the next it would stand still and leap by turns.
FRAMES, EVERY = 60, 2
PACE = FRAMES // EVERY
# How many of its neighbours on each side a frame is compared with, and how much more than these is a jump of all.
BESIDE, JUMP = 3, 0.35


def moved(pair: tuple[Path, Path]) -> float:
    """How much of 255 a pixel changes on average from one frame to the next."""
    last, now = (cv2.imread(str(path), cv2.IMREAD_REDUCED_GRAYSCALE_4).astype(np.float32) for path in pair)
    return float(np.abs(now - last).mean())


def jumps(moves: np.ndarray) -> list[tuple[int, float, float]]:
    """The steps in which all of the picture changes more than just before and after: which, how much, and those."""
    padded = np.pad(moves, BESIDE, mode="reflect")
    near = np.array([np.median(np.delete(padded[at : at + 2 * BESIDE + 1], BESIDE)) for at in range(len(moves))])
    more = (moves - near) / np.maximum(near, JUMP)
    return [(int(at), float(moves[at]), float(near[at])) for at in np.argsort(-more)[:8] if more[at] > JUMP]


if __name__ == "__main__":
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else MADE / "stage/frames"
    frames = sorted(made(folder, "pnpm exec tsx ../testing/stage/stage.ts film").glob("*.jpg"))[::EVERY]
    with ProcessPoolExecutor() as workers:
        moves = np.array(list(workers.map(moved, list(zip(frames, frames[1:], strict=False)), chunksize=16)))
    for second in range(0, len(moves), PACE):
        much = moves[second : second + PACE].mean()
        print(f"second {second // PACE:3}: {much:6.2f} {'#' * round(much * 12)}")
    for at, much, near in jumps(moves):
        print(f"all of it jumps after {(at + 1) / PACE:.2f} seconds: by {much:.2f}, and beside that by {near:.2f}")
    pops(
        "the recording",
        lambda number: cv2.imread(str(frames[number]), cv2.IMREAD_REDUCED_COLOR_2).astype(np.float32),
        len(frames),
        lambda number, x, y: f"after {number / PACE:.2f} seconds, at {2 * x}, {2 * y} of the picture",
        folder.parent / "recording.jpg",
    )
