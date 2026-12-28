"""Packs the finished film for the map, and writes down how much each of its pictures hides of the land. After
`kit/clouds/bake.ts`.

    uv run army/films.py [FOLDER]

`fall/covers.npy` tells the same small, for `times.py`.
"""

import cv2
import numpy as np

from kit.films import baked, beside, pack
from kit.paths import art_folder, made
from space import FILM, FILM_SCALE, MADE, View

# So many pixels of it make one there.
COARSER = 4

if __name__ == "__main__":
    view = View(*FILM, FILM_SCALE)

    def pictures():
        return baked(made(MADE / "fall/film.mkv", "army/make.sh fall"), view.size)

    size = view.width // COARSER, view.height // COARSER
    np.save(
        MADE / "fall/covers.npy",
        np.array([cv2.resize(one[..., 3], size, interpolation=cv2.INTER_AREA) for one in pictures()]),
    )
    pack("army-fall", lambda: map(beside, pictures()), art_folder("wonders"))
