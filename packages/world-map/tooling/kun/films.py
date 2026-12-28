"""Packs the sheets that `water/bake.ts` has drawn into the films that the map plays.

    uv run kun/films.py breach|dive [FOLDER]

They go into the package's own art, or into another folder to look at them first.
"""

import sys
from collections.abc import Iterator

import numpy as np

from kit.films import Film, pack
from kit.paths import MADE, art_folder, made


def sheet_of(film: Film, name: str, number: int) -> np.ndarray:
    """A sheet of a film: blue, green and red of each pixel."""
    path = made(MADE / f"kun/{name}/sheets/{number:04d}.rgb", f"pnpm exec tsx kun/water/bake.ts {name}")
    return np.ascontiguousarray(np.fromfile(path, np.uint8).reshape(*film.size[::-1], 3)[..., ::-1])


def sheets(name: str) -> Iterator[np.ndarray]:
    film = Film(f"kun-{name}")
    return (sheet_of(film, name, number) for number in range(film.frames))


if __name__ == "__main__":
    name = sys.argv[1]
    pack(f"kun-{name}", lambda: sheets(name), art_folder("wonders", 2))
