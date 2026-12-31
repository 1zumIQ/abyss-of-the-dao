"""Packs a finished film for the map, and writes down how much each of its pictures hides of the land. After
`kit/clouds/bake.ts`.

    uv run deer/films.py rise|lie|wake [FOLDER]

`<film>/covers.npy` tells the same small, for `times.py`.
"""

import sys
from collections.abc import Iterator

import cv2
import numpy as np

from kit.films import baked, beside, pack
from kit.paths import art_folder
from space import FILM_SCALE, MADE, Frame, made

SMALL = 600, 512

if __name__ == "__main__":
    name = sys.argv[1]

    def pictures() -> Iterator[np.ndarray]:
        return baked(made(name, f"{name}/film.mkv"), Frame(FILM_SCALE).size)

    covers = [cv2.resize(picture[..., 3], SMALL, interpolation=cv2.INTER_AREA) for picture in pictures()]
    np.save(MADE / f"{name}/covers.npy", np.array(covers))
    pack(f"deer-{name}", lambda: map(beside, pictures()), art_folder("wonders", 2))
