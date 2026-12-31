"""Makes the pictures that the map shows under the film and through the ice. After `land.py`.

    uv run army/pictures.py [FOLDER]

Writes `army-bared.avif`, the land that the ice leaves behind, and `army-glimpse.avif`, the piece of it that one sees
through the ice under the pointer. Both go into the package's own art, or into another folder.
"""

import cv2
import numpy as np
from PIL import Image

from kit.chart import chart
from kit.paths import art_folder
from map.changed import Changed
from space import TOLD


def land(extent: list[float], size: tuple[int, int]) -> np.ndarray:
    """As the tiles of the changed land show it."""
    west, south, east, north = extent
    scale = size[0] / (east - west)
    ground = cv2.resize(chart(west, south, east, north, scale), size, interpolation=cv2.INTER_AREA).astype(np.float32)
    side = max(size)
    square = np.pad(ground, ((0, side - size[1]), (0, side - size[0]), (0, 0)))
    picture, _ = Changed.of("army").over(square, west, north, side, scale)
    return np.uint8(np.clip(picture[: size[1], : size[0], ::-1], 0, 255) + 0.5)


if __name__ == "__main__":
    folder, glimpsed = art_folder("wonders"), TOLD["glimpsedSize"]
    pictures = {
        "bared": (TOLD["bared"], tuple(TOLD["baredSize"]), 62),
        "glimpse": (TOLD["glimpsed"], (glimpsed, glimpsed), 58),
    }
    for name, (extent, size, quality) in pictures.items():
        path = folder / f"army-{name}.avif"
        Image.fromarray(land(extent, size)).save(path, quality=quality, speed=4)
        print(f"{path.name}: {size[0]} x {size[1]}, {path.stat().st_size // 1024} KB")
