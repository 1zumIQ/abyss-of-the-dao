"""Pictures as all of these programs have them, blue before green before red: how they are read and kept, and the few
things that are done to them everywhere.
"""

from pathlib import Path

import cv2
import numpy as np
from PIL import Image


def read(path: Path) -> np.ndarray:
    """What a file holds, as bytes."""
    return cv2.imread(str(path), cv2.IMREAD_UNCHANGED)


def keep(picture: np.ndarray, path: Path) -> None:
    """Writes bytes down so that every pixel stays what it is, and nothing but the pixels gets into the file."""
    if picture.ndim == 3:
        picture = picture[..., [2, 1, 0, 3][: picture.shape[2]]]
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(picture).save(path, "WEBP", lossless=True, quality=100, method=6, exact=True)


def eased(x, begins: float = 0.0, ends: float = 1.0):
    """From 0 where it begins to 1 where it ends, at rest at both."""
    t = np.clip((x - begins) / (ends - begins), 0, 1)
    return t * t * (3 - 2 * t)


def blur(picture: np.ndarray, sigma: float, across: float | None = None) -> np.ndarray:
    return cv2.GaussianBlur(picture, (0, 0), sigma if across is None else across, sigmaY=sigma)


def disc(size: int) -> np.ndarray:
    """The round spot by which a mask grows or shrinks, so many pixels wide."""
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))
