"""Works out every frame of a film but for its dust. After `carried.py`, and `weigh.py` for the rise.

    uv run packages/world-map/tooling/deer/deer.py frames rise|lie|wake

A minute and a half for each on an M-series Mac. Writes to `<film>/`, frame after frame

  body.rgba8   the deer: colours times cover and cover, as bytes
  lines.f16    where dust lies before it and where behind. Of what is seen the ground line on the canvas, as a share of
               LINES and below 0 where that is no part of the deer, and how much of it the map hides. Of what the map
               has there that hides dust the ground line and how much there is.
"""

import multiprocessing
import sys
import time

import cv2
import numpy as np
from breakout import Breakout
from figure import Figure
from motion import Motion, frames_of
from scenes import LiesOrWakes, Scene
from space import FILM_SCALE, FRAMES_A_SECOND, MADE, Frame, bytes_of

# What stands for the ground line of a pixel is this share of it.
LINES = 2040
# So many moments make one frame, for what moves leaves a trace.
SAMPLES = 4
WORKERS = max(2, multiprocessing.cpu_count() * 2 // 3)

name: str
scene: Scene


def painted(frame: int) -> tuple[bytes, bytes]:
    cv2.setNumThreads(1)
    second, around = frame / FRAMES_A_SECOND, scene.figure.around
    picture, lines = scene.moment(second, SAMPLES)
    swell = around.swell(name, second)
    # The map has nothing before what is seen of the deer.
    stands, before = (around.lifted(one, swell) for one in around.before_dust)
    stands = stands * (1 - np.clip(picture[..., 3], 0, 1))
    lines = np.dstack([lines / LINES, around.hides(name, swell), before / LINES, stands])
    return bytes_of(picture[..., [2, 1, 0, 3]]).tobytes(), lines.astype(np.float16).tobytes()


if __name__ == "__main__":
    name, begun = sys.argv[1], time.time()
    folder = MADE / name
    folder.mkdir(parents=True, exist_ok=True)
    figure = Figure(Frame(FILM_SCALE))
    motion = Motion(figure.body)
    scene = Breakout(figure, motion) if name == "rise" else LiesOrWakes(figure, motion, name)
    # All that stays the same is worked out once, before the work is divided.
    for moment in (0.0, 1.5, 3.4, 5.2, 7.6):
        scene.moment(moment)
    count = frames_of(name)
    with (
        multiprocessing.get_context("fork").Pool(WORKERS) as pool,
        (folder / "body.rgba8").open("wb") as body,
        (folder / "lines.f16").open("wb") as lines,
    ):
        for picture, line in pool.imap(painted, range(count), chunksize=3):
            body.write(picture)
            lines.write(line)
    print(f"{name}: {count} frames in {time.time() - begun:.0f} seconds")
