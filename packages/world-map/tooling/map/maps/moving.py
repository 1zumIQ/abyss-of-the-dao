"""What was cut out of the painting to move by itself, as `cutouts.py` leaves it for the maps of the windows, for where
it was painted there is something else now.

Of each thing it keeps three pictures with one north-west corner and as many pixels in a map unit as the closest tiles:
how much of each pixel is solid, which pixels moved away with it, and which of those are water that falls from it.
"""

from collections.abc import Iterator
from functools import cache

import cv2
import numpy as np

from ground import CLOSEST, MADE, WINDOWS

FOLDER = MADE / "cutouts"


def keep(place: str, name: str, corner: tuple[float, float], **pictures: np.ndarray) -> None:
    FOLDER.mkdir(exist_ok=True)
    np.savez_compressed(FOLDER / f"{place}-{name}.npz", corner=corner, **pictures)


@cache
def things() -> list[dict[str, np.ndarray]]:
    return [dict(np.load(path)) for path in sorted(FOLDER.glob("*.npz"))]


def in_window(name: str, size: int) -> Iterator[tuple[dict[str, np.ndarray], np.ndarray, float]]:
    """The things that a window shows, each with its place on a picture of the window and how many pixels one of its own
    has there."""
    east, north, half = WINDOWS[name]
    scale = size / (2 * half)
    finer = scale / CLOSEST
    for thing in things():
        west, top = thing["corner"]
        x, y = (west - east + half) * scale, (north + half - top) * scale
        height, width = thing["moves"].shape
        if x <= size and y <= size and x + width * finer >= 0 and y + height * finer >= 0:
            yield thing, np.float32([[finer, 0, x], [0, finer, y]]), finer


def lay(whole: np.ndarray, own: np.ndarray, place: np.ndarray) -> None:
    """Lays a picture of a thing over that of a window, where it is the stronger."""
    shown = cv2.warpAffine(own.astype(np.float32), place, whole.shape[::-1], flags=cv2.INTER_LINEAR)
    np.maximum(whole, shown, out=whole)
