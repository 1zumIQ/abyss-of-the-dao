"""Shows moments of a film on one sheet before that is made, over the land.

    uv run deer/look.py rise|lie|wake FROM TO COUNT [WEST SOUTH EAST NORTH] [dust]

FROM and TO are seconds, and the borders are map units, for a closer look. Without its dust a moment is worked out from
scratch, and with that it is taken out of what `frames.py` and `dust.py` have made. Writes `look/<film>.jpg`. **Go in
fine steps, a few frames wide**: what is wrong with a movement cannot be seen in steps of half a second. And look at it
from near: what is a fine cloud from afar may be chips and stains.
"""

import multiprocessing
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np

from breakout import Breakout
from clods import DUSK
from figure import Figure
from kit.paths import TOOLING
from kit.pictures import eased
from motion import Motion
from scenes import LiesOrWakes, Scene
from space import FILM_SCALE, FRAMES_A_SECOND, MADE, Frame, made

COLUMNS, CELL = 4, 640

figure: Figure
scene: Scene
spot: tuple[slice, slice]


def land_at(name: str, time: float) -> np.ndarray:
    """The land under it, about as it is then."""
    around = figure.around
    land = around.of_film("open")
    if isinstance(scene, Breakout):
        coast = np.clip(around.of_film("coast") * 2 - 0.3, 0, 1)
        broken = (time > scene.clods.since + 0.08).astype(np.float32)
        new = (coast * broken + (1 - coast) * float(eased((time - 5.0) / 1.4)))[..., None]
        land = around.of_film("untouched") * (1 - new) + land * new
    return around.lifted((land * DUSK).astype(np.float32), around.swell(name, time))


def shown(asked: tuple[str, float, np.ndarray | None]) -> np.ndarray:
    cv2.setNumThreads(1)
    name, time, picture = asked
    picture = scene.moment(time)[0] if picture is None else picture[..., [2, 1, 0, 3]].astype(np.float32) / 255
    picture = picture[..., :3] + land_at(name, time) * (1 - picture[..., 3:])
    picture = np.uint8(np.clip(picture[spot] * 1.22, 0, 1) * 255)
    size = CELL, round(CELL * picture.shape[0] / picture.shape[1])
    how = cv2.INTER_AREA if picture.shape[1] > CELL else cv2.INTER_CUBIC
    picture = cv2.resize(picture, size, interpolation=how)
    cv2.putText(picture, f"{time:.2f}", (6, 20), 0, 0.6, (255, 255, 255), 2, cv2.LINE_AA)
    return picture


def with_dust(name: str, times: list[float], frame: Frame) -> np.ndarray:
    # The frames are there if this is, which was made out of them.
    made(name, f"{name}/clouds.json")
    command = [
        "pnpm",
        "exec",
        "tsx",
        str(TOOLING / "kit/clouds/bake.ts"),
        "deer",
        name,
        *(f"{time:.3f}" for time in times),
    ]
    subprocess.run(command, check=True, stdout=subprocess.DEVNULL)
    return np.memmap(MADE / f"{name}/look.rgba8", np.uint8, "r").reshape(-1, *frame.shape, 4)


if __name__ == "__main__":
    dusty = sys.argv[-1] == "dust"
    name, first, last, count, *borders = sys.argv[1 : -1 if dusty else None]
    figure = Figure(Frame(FILM_SCALE))
    motion, frame = Motion(figure.body), figure.frame
    scene = Breakout(figure, motion) if name == "rise" else LiesOrWakes(figure, motion, name)
    west, south, east, north = map(float, borders) if borders else (3420, 1240, 5750, 3130)
    x0, x1 = (int((v - Frame.WEST) * frame.scale) for v in (west, east))
    y0, y1 = (int((Frame.NORTH - v) * frame.scale) for v in (north, south))
    spot = np.s_[max(y0, 0) : y1, max(x0, 0) : x1]
    times = [float(time) for time in np.linspace(float(first), float(last), int(count))]
    if dusty:
        times = [round(time * FRAMES_A_SECOND) / FRAMES_A_SECOND for time in times]
        asked = [(name, time, picture) for time, picture in zip(times, with_dust(name, times, frame), strict=True)]
    else:
        asked = [(name, time, None) for time in times]
    shown(asked[0])
    workers = max(2, multiprocessing.cpu_count() // 2)
    # A `Pool` would wait for ever for a worker that finds something missing and ends.
    with ProcessPoolExecutor(workers, multiprocessing.get_context("fork")) as pool:
        cells = list(pool.map(shown, asked))
    cells += [np.zeros_like(cells[0])] * (-len(cells) % COLUMNS)
    rows = [np.hstack(cells[i : i + COLUMNS]) for i in range(0, len(cells), COLUMNS)]
    out = MADE / f"look/{name}.jpg"
    out.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out), np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 90])
    print(out)
