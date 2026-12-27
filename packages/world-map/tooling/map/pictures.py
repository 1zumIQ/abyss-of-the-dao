"""Makes the two pictures beside the tiles.

    uv run map/pictures.py thumbnail|wanderer [FOLDER]

Writes into the package's own art, or into another folder to look at it first:

  thumbnail.webp    a piece of the painting around its middle, on the folded button
  wanderer.webp     天机阁, which drifts over the map on a bank of mist

A painter gave the wanderer a small bank of cloud with a hard end. Here it gives way to a wider one that thins out into
nothing and into which the lowest halls sink.
"""

import sys

import numpy as np
from PIL import Image

from kit.facts import facts
from kit.painting import graded, painting
from kit.paths import art_folder, original
from kit.pictures import blur, bytes_of, eased, read
from noise import billows

# West, south, east and north of the thumbnail, and its pixels in a map unit.
THUMBNAIL, THUMBNAIL_SCALE = (-1230, -905, 1010, -205), 0.5

# The wanderer is put together on so many pixels, its picture so far from the top, and then made smaller.
WIDTH, HEIGHT, TOP = 1600, 1400, 190
WANDERER = tuple(facts()["wanderer"])
# Its mist in shade and in light, as cool as the painted one and as rosy: blue, green and red.
COOL = np.float32([0.52, 0.40, 0.36]), np.float32([0.93, 0.88, 0.86])
ROSY = np.float32([0.50, 0.37, 0.42]), np.float32([0.92, 0.88, 0.95])


def thumbnail() -> np.ndarray:
    return graded(painting(*THUMBNAIL, THUMBNAIL_SCALE))


# ---- The wanderer


def placed() -> tuple[np.ndarray, np.ndarray, int]:
    """The painted wanderer in its place: its light, how much it covers, and how high it is."""
    painted = read(original("map/wanderer.webp")).astype(np.float32) / 255
    rows, columns = np.nonzero(painted[..., 3] > 0.02)
    painted = painted[rows.min() : rows.max() + 1, columns.min() : columns.max() + 1]
    high, wide = painted.shape[:2]
    left = (WIDTH - wide) // 2
    light, cover = np.zeros((HEIGHT, WIDTH, 3), np.float32), np.zeros((HEIGHT, WIDTH), np.float32)
    light[TOP : TOP + high, left : left + wide] = painted[..., :3] * painted[..., 3:]
    cover[TOP : TOP + high, left : left + wide] = painted[..., 3]
    return light, cover, high


def pale(light: np.ndarray, cover: np.ndarray) -> np.ndarray:
    """What of it is as bright and as grey as cloud."""
    brightest = light.max(2)
    grey = np.clip((0.34 - (brightest - light.min(2)) / np.maximum(brightest, 0.01)) / 0.12, 0, 1)
    return np.clip((brightest / np.maximum(cover, 0.01) - 0.46) / 0.16, 0, 1) * grey


def mist(broad: np.ndarray, fine: np.ndarray, tints: np.ndarray) -> np.ndarray:
    """The colours of a bank with light from the upper left, here cool and there rosy."""
    lit = np.clip(0.60 + 0.55 * (broad - np.roll(broad, (26, 26), (0, 1))) * 2.4 + 0.22 * fine, 0, 1)[..., None]
    rosy = eased(tints, -0.3, 0.4)[..., None] * 0.45
    cool, warm = (shade * (1 - lit) + bright * lit for shade, bright in (COOL, ROSY))
    return cool * (1 - rosy) + warm * rosy


def wanderer() -> np.ndarray:
    light, cover, high = placed()
    y, x = np.mgrid[0:HEIGHT, 0:WIDTH].astype(np.float32)

    def below(share: float) -> np.ndarray:
        """How many pixels each row lies below this share of its height."""
        return y - (TOP + high * share)

    # Most of its own cloud goes.
    halls = cover * (1 - blur(pale(light, cover) * np.clip(below(0.36) / 70, 0, 1), 5) * 0.92)
    halls = np.minimum(halls, blur(halls, 1.0) * 1.05)

    east, south = x.astype(np.float64), y.astype(np.float64)
    broad = billows(east, south * 1.7, 330, 6, 3001)
    fine = billows(east, south * 1.5, 130, 5, 3011)
    colours = mist(broad, fine, billows(east, south * 2.1, 620, 4, 3023))
    far = np.hypot((x - WIDTH / 2) / 690, below(0.66) / 430) + broad * 0.34 + fine * 0.13
    bank = blur((1 - eased(far, 0.30, 1.02)) ** 1.15, 3)

    # The lowest halls sink into the bank, and a veil of it lies before the others.
    foot = np.clip(below(0.60) / (high * 0.40), 0, 1) * np.clip(0.62 + broad * 1.1, 0, 1)
    halls = halls * (1 - 0.80 * foot * bank)
    veil = np.clip(eased(fine + broad * 0.5, 0.05, 0.5) * bank * 0.34, 0, 1)
    veil = (veil * (1 - np.clip(-below(0.34) / 90, 0, 1)))[..., None]
    out = colours * bank[..., None] * (1 - halls[..., None])
    out = out + light / np.maximum(cover, 0.01)[..., None] * halls[..., None]
    cover = (bank * (1 - halls) * 0.94 + halls)[..., None]
    out = out * (1 - veil) + colours * veil * cover
    return np.dstack([out / np.maximum(cover, 0.004), cover])


if __name__ == "__main__":
    name = sys.argv[1]
    made, size, quality = {"thumbnail": (thumbnail, None, 78), "wanderer": (wanderer, WANDERER, 84)}[name]
    out = art_folder(word=2) / f"{name}.webp"
    picture = bytes_of(made())
    picture = Image.fromarray(picture[..., [2, 1, 0, 3][: picture.shape[2]]])
    picture = picture.resize(size, Image.LANCZOS) if size else picture
    picture.save(out, quality=quality, method=6)
    print(f"{out.name}: {picture.width} x {picture.height}, {out.stat().st_size // 1024} KB")
