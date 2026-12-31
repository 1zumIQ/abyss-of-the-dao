"""Works out every frame of the collapse but for its snow. After `fall.py` and `kit/physics.py`.

    uv run army/frames.py

Half a minute on an M-series Mac. Writes `body.rgba8` and `lines.f16` to `fall/`, as `kit/clouds/bake.ts` takes them.
"""

import multiprocessing
import time

import cv2
import numpy as np

from blocks import Blocks
from fall import TIMES_OF_FALL
from kit.pictures import bytes_of
from space import FILM, FILM_SCALE, FILMED, FOOT, MADE, SHOWS, SIN, UP, VALLEY, View

# How far before the foot of the wall the hills stand that hide it.
HILLS_BEFORE = 80.0
WORKERS = max(2, multiprocessing.cpu_count() * 2 // 3)

blocks: Blocks
nothing: tuple[np.ndarray, np.ndarray]
wall: np.ndarray
hills: np.ndarray


def lines_of(north: np.ndarray) -> np.ndarray:
    """The ground line of what stands so far to the north in space, as a share of the height of the film."""
    return (FILM[3] - VALLEY - north * SIN) / (FILM[3] - FILM[1])


def painted(frame: int) -> tuple[bytes, bytes]:
    cv2.setNumThreads(1)
    second = FILMED[0] + frame / 30
    picture, line = blocks.picture(second) if second < TIMES_OF_FALL[-1] else nothing
    hidden = 1 - blocks.free
    lines = np.dstack([lines_of(np.where(np.isnan(line), wall, line)), hidden, lines_of(hills), hidden])
    return bytes_of(picture[..., [2, 1, 0, 3]]).tobytes(), lines.astype(np.float16).tobytes()


if __name__ == "__main__":
    begun, view = time.time(), View(*FILM, FILM_SCALE)
    folder = MADE / "fall"
    folder.mkdir(parents=True, exist_ok=True)
    blocks = Blocks(view)
    east, north = view.places
    wall = np.maximum((north - VALLEY) / SHOWS * UP[1] + 34, 0)
    hills = (np.float32(FOOT(east)) - VALLEY) / SHOWS * UP[1] - HILLS_BEFORE
    # All that stays the same is worked out once, before the work is divided.
    blocks.picture(4.0)
    nothing = np.zeros((*view.shape, 4), np.float32), np.full(view.shape, np.nan, np.float32)
    count = round((FILMED[1] - FILMED[0]) * 30)
    with (
        multiprocessing.get_context("fork").Pool(WORKERS) as pool,
        (folder / "body.rgba8").open("wb") as body,
        (folder / "lines.f16").open("wb") as lines,
    ):
        for picture, line in pool.imap(painted, range(count), chunksize=3):
            body.write(picture)
            lines.write(line)
    print(f"fall: {count} frames in {time.time() - begun:.0f} seconds")
