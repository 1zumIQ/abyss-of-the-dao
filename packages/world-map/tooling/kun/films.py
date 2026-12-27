"""Packs the sheets that `water/bake.ts` has drawn into the films that the map plays.

    uv run kun/films.py breach|dive [FOLDER]

They go into the package's own art, or into another folder to look at them first.
"""

import sys
from collections.abc import Iterator

import numpy as np

from kit.films import Film, pack
from kit.paths import MADE, art_folder


def sheets(name: str) -> Iterator[np.ndarray]:
    film = Film(f"kun-{name}")
    for number in range(film.frames):
        sheet = np.fromfile(MADE / f"kun/{name}/sheets/{number:04d}", np.uint8)
        yield np.ascontiguousarray(sheet.reshape(*film.size[::-1], 3)[..., ::-1])


if __name__ == "__main__":
    name = sys.argv[1]
    pack(f"kun-{name}", lambda: sheets(name), art_folder("wonders", 2))
