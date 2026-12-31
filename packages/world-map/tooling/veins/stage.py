"""The stage of the nine veins: the ground that their light covers, with three pixels to a map unit (亿里), counted from
its north-west corner. Everything that was drawn by hand for them lies on it (`traced.toml`)."""

import tomllib

import cv2
import numpy as np
from PIL import Image

from kit.chart import chart
from kit.facts import facts
from kit.paths import TOOLING

TRACED = tomllib.loads((TOOLING / "veins/traced.toml").read_text())
VEINS = facts()["veins"]
WEST, SOUTH, EAST, NORTH = VEINS["body"]
UNIT = 3
WIDTH, HEIGHT = (EAST - WEST) * UNIT, (NORTH - SOUTH) * UNIT
# The column and the row in which each pixel lies.
X = np.arange(WIDTH, dtype=np.float32)
Y = np.arange(HEIGHT, dtype=np.float32)[:, None]


def shrunk(picture: np.ndarray, width: int, height: int) -> np.ndarray:
    """A picture on fewer pixels, with its finest strokes as sharp as these can show them."""
    channels = [Image.fromarray(channel).resize((width, height), Image.LANCZOS) for channel in cv2.split(picture)]
    return np.dstack([np.asarray(channel) for channel in channels])


def softened(picture: np.ndarray, sigma: float) -> np.ndarray:
    """Blurs by a bell that ends where it has sunk to a fifth. All widths here were found with such a one."""
    reach = int(sigma * np.sqrt(2 * np.log(5)))
    size = (2 * reach + 1, 2 * reach + 1)
    return cv2.GaussianBlur(picture, size, sigma, borderType=cv2.BORDER_REPLICATE)


def ground() -> np.ndarray:
    """The hills as the map shows them. The light is picked out of their finest strokes, so they are cut out twice as
    fine and then shrunk."""
    return shrunk(chart(WEST, SOUTH, EAST, NORTH, 2 * UNIT), WIDTH, HEIGHT)
