"""Lays the baked fires of the dragon on the sheets from which the map plays them.

    uv run dragon/flames.py eye|ridge [FOLDER]

Writes into the package's own art, or into another folder to look at it first. If the fire of the eye shows another
ground than the map's code has for it, it says what to write there and stops.

Frame after frame, row by row from the top: red is the root of how much the fire glows, green how hot it is, and blue
the glow of what burns behind the skull. Below them lies one small cell for each frame that says how far the fire moves
until the next, to the right in red and up in green. The first frames show how it catches, the others go round. The
sheet of the eye has one cell more, which says where on the skull of both one sees anything. How the map reads all that
is in `render/shaders/dragon.ts`, and `FIRES` in `art/dragon.ts` says how a sheet is divided.
"""

import json
import sys

import cv2
import numpy as np
from PIL import Image

from kit.facts import facts
from kit.paths import MADE, art_folder
from kit.pictures import blur, bytes_of, eased
from socket_of_skull import PIXELS, SOCKET, covers, where_fire_shows

# The file of each fire, and its name in the map's code.
SHEETS = {"eye": ("dragon-eye.avif", "eyes"), "ridge": ("dragon-flames.avif", "bones")}
# So many frames take over from each other where the fire goes round.
SOFT = {"eye": 10, "ridge": 8}
# The most that a sheet can say of a glow, and the farthest that it can say the fire moves, as a share of a frame.
MOST_GLOW, REACH = facts()["dragon"]["light"], facts()["dragon"]["reach"]


def shrunk(picture: np.ndarray, width: int, height: int) -> np.ndarray:
    return cv2.resize(picture, (width, height), interpolation=cv2.INTER_AREA)


class Bake:
    """A fire as it was worked out: in each frame and layer how much every pixel glows, how hot it is, how it moves."""

    def __init__(self, name: str) -> None:
        self.shape = json.loads((MADE / f"dragon/{name}.json").read_text())
        width, height = self.shape["picture"]
        size = (self.shape["frames"], self.shape["layers"], height, width, 4)
        self.numbers = np.memmap(MADE / f"dragon/{name}.f16", np.float16, "r", shape=size)
        self.film, self.soft = facts()["dragon"]["fires"][SHEETS[name][1]], SOFT[name]
        self.width, self.height = self.film["frame"]
        assert (self.width, self.height) == (width // 2, height // 2), "A frame is half as large as the picture"
        self.shows = self.seen() if name == "eye" else None

    def seen(self) -> list[np.ndarray]:
        """Where on the skull the fire in front and the one behind show, on the pixels of a frame."""
        (left, _, right, top), socket = self.shape["view"], self.shape["socket"]
        scale = self.width / (right - left)
        size = scale / PIXELS
        # The piece of the skull shrinks to that size, and then moves until the two sockets lie on each other.
        x, y = scale * (socket[0] - left) - SOCKET[0] * size, scale * (top - socket[1]) - SOCKET[1] * size
        covers("fire", (-x / size, (self.height - y) / size), ((self.width - x) / size, -y / size))
        onto = np.float32([[size, 0, x], [0, size, y]])
        frame = (self.width, self.height)
        masks = [mask.astype(np.float32) for mask in where_fire_shows()]
        return [cv2.warpAffine(mask, onto, frame, flags=cv2.INTER_AREA) for mask in masks]

    def frame(self, index: int) -> np.ndarray:
        """The glow of each layer, and of all together its heat and its motion, each times the glow."""
        beyond = self.film["beyond"]
        layers = []
        for layer in np.asarray(self.numbers[index], np.float32):
            small = shrunk(layer, self.width, self.height)
            if beyond:
                # A fire that comes round again shows a little of its other end at each side.
                small = shrunk(small, self.width - 2 * beyond, self.height)
                small = cv2.copyMakeBorder(small, 0, 0, beyond, beyond, cv2.BORDER_WRAP)
            layers.append(small)
        layers = np.stack(layers)
        glow = layers[..., 0]
        if self.shows is not None:
            wide = np.ones((41, 41))
            glow = glow * np.stack([np.clip(blur(cv2.dilate(mask, wide), 4) * 1.2, 0, 1) for mask in self.shows])
        return np.concatenate([glow, *((glow * layers[..., what]).sum(0)[None] for what in (1, 2, 3))])

    def turn(self) -> int:
        """The frame from which on the fire goes round: where what follows looks most like what went before."""
        catches, round_, soft = self.film["catches"], self.film["round"], self.soft
        small = np.stack(
            [
                shrunk(np.asarray(frame[..., 0], np.float32).sum(0), self.width // 4, self.height // 4)
                for frame in self.numbers
            ]
        )

        def unlike(one: int, other: int) -> float:
            return np.abs(small[one] - small[other]).mean()

        def cost(at: int) -> float:
            again = np.mean([unlike(at + round_ - back, at - back) for back in range(1, soft + 1)])
            begins = np.mean([unlike(catches - back, at - back) for back in range(1, soft + 1)])
            return again + 0.6 * begins

        return min(range(catches + soft + 4, len(small) - round_ + 1), key=cost)

    def frames(self) -> list[np.ndarray]:
        catches, round_, soft = self.film["catches"], self.film["round"], self.soft
        at = self.turn()
        print(f"it goes round from frame {at} of {len(self.numbers)}")

        def joined(count: int, first: int, other: int) -> list[np.ndarray]:
            """So many frames from the first on. The last of them turn into those that lead up to the other."""
            frames = [self.frame(first + index) for index in range(count)]
            for step in range(soft):
                # A plain number, for one of numpy would have the frames worked out in double precision from here on.
                share, index = float(eased((step + 1) / (soft + 1))), count - soft + step
                frames[index] = frames[index] * (1 - share) + self.frame(other - count + index) * share
            return frames

        return joined(catches, 0, at) + joined(round_, at, at)


def sheet_of(bake: Bake) -> np.ndarray:
    film, width, height = bake.film, bake.width, bake.height
    frames = bake.frames()
    columns, (across, down) = film["columns"], film["flow"]
    # Under the frames lie their small cells, so many in a row.
    below, in_row = film["sheet"]["frames"], film["sheet"]["most"]
    sheet = np.zeros((film["sheet"]["height"], film["sheet"]["width"], 3), np.float32)
    sheet[below : below - (-len(frames) // in_row) * down, :, :2] = 0.5

    def cell(index: int) -> np.ndarray:
        row, column = divmod(index, columns)
        return sheet[row * height : (row + 1) * height, column * width : (column + 1) * width]

    left, bottom, right, top = bake.shape["view"]
    a_frame = np.float32([1 / (right - left), 1 / (top - bottom)]) / bake.shape["fine"] / bake.shape["pace"]
    layers = bake.shape["layers"]
    fastest = 0
    for index, frame in enumerate(frames):
        glow = frame[:layers]
        heat, to_right, up = frame[layers:]
        whole = glow.sum(0)

        def spread(sums: np.ndarray, sigma: float, weight: np.ndarray = whole + 1e-5) -> np.ndarray:
            """What holds for the fire holds a little beyond it, or its edges would come from nowhere."""
            return (blur(sums, sigma) + 1e-6) / (blur(weight, sigma) + 1e-5)

        hot = np.where(whole > 0.02, heat / (whole + 1e-5), spread(heat, 5))
        moves = np.stack([spread(to_right, 5), spread(up, 5)], -1) * a_frame
        burning = whole > 0.1
        if burning.any():
            fastest = max(fastest, float(np.percentile(np.abs(moves)[burning], 99.5)))
        cell(index)[..., 0] = np.sqrt(np.clip(glow[0] / MOST_GLOW, 0, 1))
        cell(index)[..., 1] = np.clip(hot, 0, 1)
        if layers > 1:
            cell(index)[..., 2] = np.sqrt(np.clip(glow[1] / MOST_GLOW, 0, 1))
        row, column = divmod(index, in_row)
        y, x = below + row * down, column * across
        sheet[y : y + down, x : x + across, :2] = 0.5 + shrunk(moves, across, down) / (2 * REACH)
    for channel, mask in enumerate(bake.shows or []):
        cell(len(frames))[..., channel] = mask
    print(f"at its fastest it moves by {fastest:.3f} of a frame, and {REACH} can be told")
    return sheet


if __name__ == "__main__":
    name = sys.argv[1]
    out = art_folder("wonders", 2) / SHEETS[name][0]
    picture = bytes_of(sheet_of(Bake(name)))
    Image.fromarray(picture).save(out, quality=60, speed=4, subsampling="4:4:4")
    print(f"{out.name}: {picture.shape[1]} x {picture.shape[0]}, {out.stat().st_size // 1024} KB")
