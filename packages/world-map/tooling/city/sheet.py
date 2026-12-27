"""What the three sheets of the city share: their pixels, what was traced on them, and how they are packed."""

import math
import sys
import tomllib
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import correlate1d

from kit.facts import facts
from kit.paths import ART, TOOLING, original
from kit.pictures import read
from shapes import Drawing

SHEET = facts()["city"]["sheet"]
WIDTH, HEIGHT = SHEET["width"], SHEET["height"]
# How far down and to the right each pixel lies.
Y, X = np.mgrid[:HEIGHT, :WIDTH].astype(float)
TRACED = tomllib.loads((TOOLING / "city/traced.toml").read_text())
# The first half of a Lanczos curve over twelve pixels, in 4096ths.
LANCZOS = (15, 61, -139, -272, 555, 1828)


def whole(values: np.ndarray) -> np.ndarray:
    """The nearest numbers that a byte can hold."""
    return np.clip(np.floor(values + 0.5), 0, 255)


def painting(name: str) -> np.ndarray:
    return read(original(f"city/{name}.webp")).astype(float)


def soft(picture: np.ndarray, sigma: float) -> np.ndarray:
    """A blur in bytes. Its bell ends where it has sunk to a fifth, and its weights are small whole numbers. So with
    some widths what was full comes out at 250, and the numbers in these programs were found with that."""
    reach = int(sigma * math.sqrt(2 * math.log(5)))
    bell = np.rint(20 * np.exp(-(np.arange(-reach, reach + 1) ** 2) / (2 * sigma**2)))
    parts = 2 ** (6 - math.ceil(math.log2(bell.max() / bell.sum())))
    weights = np.rint(bell / bell.sum() * parts)
    for axis in (1, 0):
        picture = whole(correlate1d(picture, weights, axis, mode="nearest") / parts)
    return picture


def smaller(picture: np.ndarray, times: int) -> np.ndarray:
    """A picture in bytes that is so many times smaller, in the last halving by a curve that keeps it sharp, and before
    that by means."""
    weights = np.array(LANCZOS + LANCZOS[::-1]) / 4096
    for axis in (0, 1):
        picture = np.moveaxis(picture, axis, 0)
        picture = whole(picture.reshape(-1, times // 2, *picture.shape[1:]).mean(1))
        picture = whole(correlate1d(picture, weights, 0, mode="nearest", origin=-1)[::2])
        picture = np.moveaxis(picture, 0, axis)
    return picture


def mask(traced: dict) -> np.ndarray:
    """What was traced, as a mask up to 255: the inside of outlines and what lies along lines, with a soft edge."""
    drawing = Drawing(WIDTH, HEIGHT)
    for outline in traced.get("outlines", []):
        drawing.shape(outline)
    for line in traced.get("lines", []):
        drawing.line(line["path"], "#ffffff", line["width"])
    return soft(whole(drawing.cover * 255), traced["soft"])


def laid(colours: np.ndarray, cover: np.ndarray) -> np.ndarray:
    """Colours with a cover, in bytes. Where nothing is covered there is no colour either, for that packs better."""
    return np.dstack([whole(colours) * (cover[..., None] >= 1), whole(cover)])


def over(piece: np.ndarray, picture: np.ndarray) -> np.ndarray:
    """Lays a piece over a picture that has a cover as well, all of it in whole numbers."""
    piece, picture = piece.astype(np.int64), picture.astype(np.int64)
    before, behind = piece[..., 3:] * 255, picture[..., 3:] * (255 - piece[..., 3:])
    cover = before + behind
    colours = (piece[..., :3] * before + picture[..., :3] * behind) // np.maximum(cover, 1)
    return np.dstack([colours, cover // 255]).astype(float)


def file_of(name: str) -> Path:
    """A sheet in the package's own art, or in the folder that is named to look at it there first."""
    return (Path(sys.argv[1]) if len(sys.argv) > 1 else ART / "wonders") / f"{name}.avif"


def pack(sheet: np.ndarray, name: str, quality: int, cover: int) -> None:
    """Writes a sheet of colours and their cover. The encoder takes the quality of that on a scale of its own, from 63
    down to 0."""
    out, picture = file_of(name), Image.fromarray(np.uint8(sheet)[..., [2, 1, 0, 3]])
    how = {"alpha:cq-level": str((100 - cover) * 63 // 100)}
    # With another number of threads the same sheet makes another file.
    picture.save(out, quality=quality, speed=5, subsampling="4:4:4", max_threads=6, advanced=how)
    print(f"{out.name}: {picture.width} x {picture.height}, {out.stat().st_size // 1024} KB")
