"""Pictures as all of these programs have them, blue before green before red: how they are read and kept, and the few
things that are done to them everywhere.
"""

import subprocess
from collections.abc import Iterable
from pathlib import Path
from tempfile import NamedTemporaryFile

import cv2
import numpy as np
from PIL import Image

# How much blue, green and red count for how bright a picture looks.
LUMA = np.float32([0.114, 0.587, 0.299])


def read(path: Path) -> np.ndarray:
    """What a file holds, as bytes."""
    if path.suffix == ".avif":
        # OpenCV comes without a decoder for these.
        return np.asarray(Image.open(path).convert("RGB"))[..., ::-1]
    picture = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if picture is None:
        raise FileNotFoundError(f"There is no picture {path}")
    return picture


def keep(picture: np.ndarray, path: Path) -> None:
    """Writes bytes down so that every pixel stays what it is, and nothing but the pixels gets into the file."""
    if picture.ndim == 3:
        picture = picture[..., [2, 1, 0, 3][: picture.shape[2]]]
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(picture).save(path, "WEBP", lossless=True, quality=100, method=6, exact=True)


def keep_smaller(picture: np.ndarray, path: Path, wide: int) -> None:
    """Writes a painting down only so many pixels wide, for drawings that get far smaller still on the map. That takes
    a twentieth of the room, and what is lost on the way to the map cannot be seen."""
    size = wide, round(picture.shape[0] * wide / picture.shape[1])
    small = cv2.resize(picture[..., :3], size, interpolation=cv2.INTER_AREA)
    path.parent.mkdir(parents=True, exist_ok=True)
    # With half as many colours as pixels the magenta behind a figure would creep into its edges.
    Image.fromarray(small[..., ::-1]).save(path, "AVIF", quality=80, subsampling="4:4:4", speed=4)


def keep_numbers(picture: np.ndarray, path: Path, quality: int) -> None:
    """Packs three separate numbers for each pixel, bytes that the map finds in its blue, green and red. Pillow only
    knows colours and mixes them, which takes a quarter more and leaves the smoothest of the three uneven."""
    with NamedTemporaryFile(suffix=".png") as whole:
        cv2.imwrite(whole.name, picture)
        apart = ["--cicp", "1/13/0", "-y", "444"]
        command = ["avifenc", *apart, "-q", str(quality), "-s", "2", "-j", "4", whole.name, str(path)]
        subprocess.run(command, stdout=subprocess.DEVNULL, check=True)


def bytes_of(picture: np.ndarray) -> np.ndarray:
    """From 0 to 1 to whole numbers up to 255."""
    return np.uint8(np.clip(picture, 0, 1) * 255 + 0.5)


def grey(picture: np.ndarray) -> np.ndarray:
    """How bright a picture looks."""
    return cv2.cvtColor(picture, cv2.COLOR_BGR2GRAY)


def eased(x, begins: float = 0.0, ends: float = 1.0):
    """From 0 where it begins to 1 where it ends, at rest at both."""
    t = np.clip((x - begins) / (ends - begins), 0, 1)
    return t * t * (3 - 2 * t)


def blur(picture: np.ndarray, sigma: float, across: float | None = None) -> np.ndarray:
    return cv2.GaussianBlur(picture, (0, 0), sigma if across is None else across, sigmaY=sigma)


def disc(size: int) -> np.ndarray:
    """The round spot by which a mask grows or shrinks, so many pixels wide."""
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))


def grown(mask: np.ndarray, spot: np.ndarray) -> np.ndarray:
    """A mask with all that a spot covers whose middle lies in it."""
    return cv2.dilate(mask.astype(np.uint8), spot) > 0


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
