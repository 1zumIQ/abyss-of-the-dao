"""Makes the pictures that the map shows between and under the films. After `carried.py`.

    uv run deer/pictures.py [FOLDER]

Writes `deer-standing.avif`, the deer as it stands there, finer than the films are, and the changed land without it:
`deer-open.avif` while it stands and `deer-asleep.avif` while it lies down and gets up. All go into the package's own
art, or into another folder.
"""

import cv2
import numpy as np
from PIL import Image

from body import Pose
from figure import Figure
from kit.chart import chart
from kit.paths import art_folder
from kit.pictures import bytes_of, read
from originals import untouched_sheet
from space import TOLD, Frame, made


def standing() -> np.ndarray:
    """The same body that moves in the films."""
    scale = TOLD["standingScale"]
    figure = Figure(Frame(scale))
    picture, _ = figure.whole(Pose(), figure.around.shows)
    west, south, east, north = TOLD["standsOn"]
    left, top = round((west - Frame.WEST) * scale), round((Frame.NORTH - north) * scale)
    width, height = round((east - west) * scale), round((north - south) * scale)
    picture = picture[top : top + height, left : left + width]
    cover = picture[..., 3:]
    assert max(cover[0].max(), cover[-1].max(), cover[:, 0].max(), cover[:, -1].max()) < 0.05, "Something is cut off"
    colours = np.where(cover > 0.004, picture[..., 2::-1] / np.maximum(cover, 1e-3), 0)
    return bytes_of(np.dstack([colours, cover]))


def land(name: str) -> np.ndarray:
    """As the tiles of the map show it, and only what is new from the painting."""
    untouched = bytes_of(untouched_sheet()).astype(np.float32)
    new = read(made("body", f"{name}.png")).astype(np.float32) - untouched
    new[np.abs(new).max(2) < 1.5] = 0
    (west, south, east, north), size = TOLD["lands"], tuple(TOLD["landsSize"])
    ground = cv2.resize(chart(west, south, east, north, size[0] / (east - west)), size, interpolation=cv2.INTER_AREA)
    picture = ground + cv2.resize(new, size, interpolation=cv2.INTER_AREA)
    return np.uint8(np.clip(picture[..., ::-1], 0, 255) + 0.5)


if __name__ == "__main__":
    folder = art_folder("wonders")
    pictures = {"standing": (standing(), 78), "open": (land("standing-in"), 72), "asleep": (land("open"), 72)}
    for name, (picture, quality) in pictures.items():
        path = folder / f"deer-{name}.avif"
        Image.fromarray(picture).save(path, quality=quality, speed=4)
        print(f"{path.name}: {picture.shape[1]} x {picture.shape[0]}, {path.stat().st_size // 1024} KB")
