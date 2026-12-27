"""Packs a finished film for the map, and writes down how much each of its pictures hides of the land. After
`dust/bake.ts`.

    uv run deer/films.py rise|lie|wake [FOLDER]

A sheet has the colours of a picture, times how much of it there is, in its left half, and in its right half that
itself (`SHEETS.body`). `<film>/covers.npy` tells the same small, for `times.py`.
"""

import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path

import cv2
import numpy as np

from kit.films import pack
from kit.paths import ART
from motion import frames_of
from space import FILM_SCALE, MADE, Frame

SMALL = 600, 512


def pictures(name: str) -> Iterator[np.ndarray]:
    """What `dust/bake.ts` has made: blue, green, red and how much of it there is."""
    frame = Frame(FILM_SCALE)
    command = ["ffmpeg", "-loglevel", "error", "-i", str(MADE / f"{name}/film.mkv")]
    with subprocess.Popen([*command, "-f", "rawvideo", "-pix_fmt", "bgra", "-"], stdout=subprocess.PIPE) as film:
        for _ in range(frames_of(name)):
            picture = np.frombuffer(film.stdout.read(frame.width * frame.height * 4), np.uint8)
            yield picture.reshape(*frame.shape, 4)


def sheets(name: str) -> Iterator[np.ndarray]:
    for picture in pictures(name):
        yield np.hstack([picture[..., :3], np.dstack([picture[..., 3]] * 3)])


if __name__ == "__main__":
    name = sys.argv[1]
    covers = [cv2.resize(picture[..., 3], SMALL, interpolation=cv2.INTER_AREA) for picture in pictures(name)]
    np.save(MADE / f"{name}/covers.npy", np.array(covers))
    pack(f"deer-{name}", lambda: sheets(name), Path(sys.argv[2]) if len(sys.argv) > 2 else ART / "wonders")
