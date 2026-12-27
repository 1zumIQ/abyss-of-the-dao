"""Where everything lies on the map, and what several of these programs do with pictures of it.

    uv run map/maps/ground.py EAST NORTH

says which windows show a spot, and where in their originals it lies.

All places are told in map units (亿里), east and north. North is up in every picture. A window is a square of the
ground of which the map knows what moves in it: the map's own code says where it lies (`art/motion.ts`), and the
originals of a window cover exactly this square, whatever their size.
"""

import sys
from collections.abc import Iterable, Sequence

import cv2
import numpy as np

from kit import paths
from kit.chart import COARSEST
from kit.facts import facts
from kit.pictures import blur, read

type Point = tuple[float, float]

# What these programs make on the way.
MADE = paths.MADE / "map/maps"
MADE.mkdir(parents=True, exist_ok=True)

# The windows by name: the middle of each, and half its width.
WINDOWS: dict[str, tuple[float, float, float]] = {name: tuple(at) for name, at in facts()["windows"].items()}
# Half the width of the largest window that shows a single place.
PLACE = 260
# Pixels of the closest tiles in a map unit. What is cut out of the painting has as many.
CLOSEST = COARSEST * 2 ** facts()["scroll"]["finest"]


def grid(west: float, north: float, scale: float, width: int, height: int = 0) -> tuple[np.ndarray, np.ndarray]:
    """East and north of the middles of the pixels of a picture, by its north-west corner."""
    y, x = np.mgrid[0 : height or width, 0:width].astype(np.float32)
    return west + (x + 0.5) / scale, north - (y + 0.5) / scale


def window_grid(name: str, size: int) -> tuple[np.ndarray, np.ndarray]:
    east, north, half = WINDOWS[name]
    return grid(east - half, north + half, size / (2 * half), size)


# ---- Originals


def layer(name: str) -> np.ndarray:
    """An original that holds one number for each pixel."""
    return read(paths.original(f"map/maps/{name}.webp"))[..., 0]


def colours(name: str) -> np.ndarray:
    """An original that holds three numbers for each pixel. Here red comes first, as a shader reads them."""
    return read(paths.original(f"map/maps/{name}.webp"))[..., ::-1]


def there(name: str) -> bool:
    """Whether there is such an original: a window has no picture of what it does not show."""
    return (paths.ORIGINALS / f"map/maps/{name}.webp").exists()


# ---- Pictures


def inside(outline: Sequence[Point], west: float, north: float, scale: float, shape: tuple[int, int]) -> np.ndarray:
    """How much of each pixel of a picture lies inside an outline on the ground."""
    mask = np.zeros(shape, np.uint8)
    points = np.round([((x - west) * scale * 16, (north - y) * scale * 16) for x, y in outline])
    cv2.fillPoly(mask, [np.int32(points)], 255, cv2.LINE_AA, 4)
    return mask.astype(np.float32) / 255


def grown(mask: np.ndarray, kernel: np.ndarray) -> np.ndarray:
    return cv2.dilate(mask.astype(np.uint8), kernel) > 0


def distance(mask: np.ndarray) -> np.ndarray:
    """How many pixels it is from each spot of a mask to where it ends."""
    return cv2.distanceTransform(mask.astype(np.uint8), cv2.DIST_L2, 5)


def parts(mask: np.ndarray, corners: bool = True) -> tuple[np.ndarray, np.ndarray]:
    """The number of the part to which each pixel of a mask belongs, 0 outside, and how many pixels each part has."""
    _, numbers, told, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8 if corners else 4)
    return numbers, told[:, cv2.CC_STAT_AREA]


def carried_on(picture: np.ndarray, known: np.ndarray, sizes: Iterable[float], gain: float = 8) -> np.ndarray:
    """Carries what is known of a picture on into the rest of it, evenly and the nearest first."""

    def of(share: np.ndarray) -> np.ndarray:
        return share if picture.ndim == 2 else share[..., None]

    known = known.astype(np.float32)
    near, done = np.zeros_like(picture), np.zeros_like(known)
    for size in sizes:
        weight = blur(known, size)
        share = np.clip(weight * gain, 0, 1) * (1 - done)
        near += blur(picture * of(known), size) / (of(weight) + 1e-5) * of(share)
        done += share
    return near / np.maximum(of(done), 1e-3)


def filled(picture: np.ndarray, hole: np.ndarray, never: np.ndarray | None = None) -> np.ndarray:
    """What is around a hole goes on smoothly into it, but for what may never be carried on."""
    known = ~hole if never is None else ~hole & ~never
    share = blur(hole.astype(np.float32), 1)
    share = share if picture.ndim == 2 else share[..., None]
    return (carried_on(picture, known, (2, 4, 8, 16, 40, 90)) * share + picture * (1 - share)).astype(np.float32)


if __name__ == "__main__":
    spot_east, spot_north = map(float, sys.argv[1:])
    for name, (east, north, half) in WINDOWS.items():
        x, y = (spot_east - east + half) / (2 * half), (north + half - spot_north) / (2 * half)
        if 0 <= x <= 1 and 0 <= y <= 1:
            print(f"{name}: {x:.1%} from the left and {y:.1%} from the top")
