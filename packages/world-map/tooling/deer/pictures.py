"""Makes the pictures that the map shows between and under the films. After `carried.py`.

    uv run packages/world-map/tooling/deer/deer.py pictures [FOLDER]

Writes `deer-standing.avif`, the deer as it stands there, finer than the films are, and the changed land without it:
`deer-open.avif` while it stands and `deer-asleep.avif` while it lies down and gets up. All go into the package's own
art, or into another folder.
"""

import sys
from pathlib import Path

import cv2
import numpy as np
from body import Pose
from figure import Figure
from originals import untouched_sheet
from PIL import Image
from space import ART, MADE, Frame, bytes_of
from surroundings import known
from tiles import published

# Pixels in a map unit, and how large the lands are.
STANDING_SCALE, LAND_SIZE = 1.28, (2560, 2816)


def standing() -> np.ndarray:
    """The same body that moves in the films."""
    figure = Figure(Frame(STANDING_SCALE))
    picture, _ = figure.whole(Pose(), figure.around.shows)
    west, south, east, north = known()["shows"]["standing"]
    left, top = round((west - Frame.WEST) * STANDING_SCALE), round((Frame.NORTH - north) * STANDING_SCALE)
    width, height = round((east - west) * STANDING_SCALE), round((north - south) * STANDING_SCALE)
    picture = picture[top : top + height, left : left + width]
    cover = picture[..., 3:]
    assert max(cover[0].max(), cover[-1].max(), cover[:, 0].max(), cover[:, -1].max()) < 0.05, "Something is cut off"
    colours = np.where(cover > 0.004, picture[..., 2::-1] / np.maximum(cover, 1e-3), 0)
    return bytes_of(np.dstack([colours, cover]))


def land(name: str) -> np.ndarray:
    """As the tiles of the map show it, and only what is new from the painting."""
    untouched = np.uint8(untouched_sheet() * 255 + 0.5).astype(np.float32)
    new = cv2.imread(str(MADE / f"{name}.png")).astype(np.float32) - untouched
    new[np.abs(new).max(2) < 1.5] = 0
    west, south, east, north = known()["shows"]["lands"]
    ground = published(west, south, east, north, LAND_SIZE[0] / (east - west))
    ground = cv2.resize(ground, LAND_SIZE, interpolation=cv2.INTER_AREA)
    picture = ground + cv2.resize(new, LAND_SIZE, interpolation=cv2.INTER_AREA)
    return np.uint8(np.clip(picture[..., ::-1], 0, 255) + 0.5)


if __name__ == "__main__":
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ART / "wonders"
    pictures = {"standing": (standing(), 78), "open": (land("standing-in"), 72), "asleep": (land("open"), 72)}
    for name, (picture, quality) in pictures.items():
        path = folder / f"deer-{name}.avif"
        Image.fromarray(picture).save(path, quality=quality, speed=4)
        print(f"{path.name}: {picture.shape[1]} x {picture.shape[0]}, {path.stat().st_size // 1024} KB")
