"""Cuts the nine outcrops of rock in which the dragons hide out of the paintings that show them.

    uv run veins/stone.py [FOLDER]

An image model painted the hills around 神都洛阳 twice with gold in their rock (`paintings.toml`). It also changed what
it should have kept, so only the outcrops are taken: each is cut along its contour (`traced.toml`), takes on the tones
of the map around it and thins out into the old stone. Writes `veins-stone.avif`, which covers the middle half of the
light map each way, into the package's own art, or into another folder to look at it first.

It takes the originals `north` and `south`.
"""

from math import ceil, floor
from typing import NamedTuple

import cv2
import numpy as np
from PIL import Image
from skimage.draw import polygon

from kit.paths import art_folder, original
from kit.pictures import eased, read
from stage import HEIGHT, TRACED, WIDTH, X, Y, ground, shrunk, softened

SHEET = (1344, 1008)


class Rock(NamedTuple):
    """The outcrops on the stage: their paint up to 255, and from 0 to 1 how much of the map that covers and how golden
    it is."""

    paint: np.ndarray
    cover: np.ndarray
    gold: np.ndarray


def crisper(picture: np.ndarray, within: float, times: float) -> np.ndarray:
    """Strengthens the edges in the lightness of a picture. What differs from the pixels around it by less than 2 of
    100 is grain, and hardly grows."""
    colours = cv2.cvtColor(picture.astype(np.float32) / 255, cv2.COLOR_BGR2Lab)
    light = colours[..., 0]
    differs = light - cv2.GaussianBlur(light, (3, 3), within)
    grain = np.clip(differs, -2, 2)
    more = np.clip(0.35 * grain + times * (differs - grain), -20, 10)
    colours[..., 0] = np.clip(light + more, 0, 100)
    return np.clip(cv2.cvtColor(colours, cv2.COLOR_Lab2BGR), 0, 1) * 255


def laid(painting: dict) -> np.ndarray:
    """A painting where it lies on the stage. Beyond its border it goes on as it ends there."""
    picture = Image.fromarray(read(original(f"veins/{painting['name']}.webp")))
    west, north, width, height = painting["place"]
    across, down = picture.width / width, picture.height / height
    # The pixels of the stage that it covers whole, and what of it lies under them.
    left, top, right, bottom = ceil(west), ceil(north), floor(west + width), floor(north + height)
    part = ((left - west) * across, (top - north) * down, (right - west) * across, (bottom - north) * down)
    how = Image.BICUBIC if across < 1 else Image.LANCZOS
    fitted = np.asarray(picture.resize((right - left, bottom - top), how, part))
    fitted = crisper(fitted, *painting["crisp"])
    return cv2.copyMakeBorder(fitted, top, HEIGHT - bottom, left, WIDTH - right, cv2.BORDER_REPLICATE)


def inside(outlines: dict[str, list]) -> np.ndarray:
    """What lies inside of any of these, from 0 to 1, with a soft edge."""
    mask = np.zeros((HEIGHT, WIDTH), np.float32)
    for outline in outlines.values():
        # An outline counts from the corner of a pixel, and scikit-image from its middle.
        columns, rows = np.array(outline).T - 0.5
        mask[polygon(rows, columns, mask.shape)] = 1
    return softened(mask, 9)


def open_ground() -> np.ndarray:
    """Where rock may lie, from 0 to 1. It ends before its sheet does in the west and the east and before the first
    painting in the north and the south, and leaves out the brook."""
    _, north, _, height = TRACED["paintings"][0]["place"]
    across = np.minimum(X - WIDTH / 4, WIDTH * 3 / 4 - X)
    down = np.minimum(Y - floor(north), floor(north + height) - Y)
    (east, south), (wide, high) = TRACED["brook"]["middle"], TRACED["brook"]["reach"]
    away = np.hypot((X - east) / wide, (Y - south) / high)
    return eased(across, 3, 65) * eased(down, 0, 58) * eased(away, 0.45, 1)


def outcrops(hills: np.ndarray) -> Rock:
    """All of them, as they lie over these hills."""
    first, *others = ((laid(painting), inside(painting["outcrops"])) for painting in TRACED["paintings"])
    paint, within = first
    for other, mask in others:
        paint = np.where((mask > within)[..., None], other, paint)
        within = np.maximum(mask, within)
    blue, _, red = cv2.split(paint)
    # Seams of gold run on a little beyond the outlines.
    seams = eased(red - blue, 13, 49) * eased(red, 122, 205) * eased(within, 0.034, 0.454)
    cover = np.maximum(0.96 * within, seams) * open_ground()
    gold = eased(red - blue, 9, 52) * eased(red, 85, 179) * cover
    # The painter did not hit the tones of the map everywhere. What is golden keeps more of its own.
    drift = softened(hills, 29) - softened(paint, 29)
    return Rock(np.clip(paint + drift * (0.55 - 0.42 * gold)[..., None], 0, 255), cover, gold)


def with_rock(hills: np.ndarray, rock: Rock) -> np.ndarray:
    return hills + (rock.paint - hills) * rock.cover[..., None]


def sheet_of(rock: Rock) -> Image.Image:
    middle = np.s_[HEIGHT // 4 : HEIGHT * 3 // 4, WIDTH // 4 : WIDTH * 3 // 4]
    cover = shrunk(rock.cover[middle], *SHEET)
    paint = shrunk((rock.paint * rock.cover[..., None])[middle], *SHEET)
    # Nobody sees less than this, but it would have to be packed.
    seen = np.maximum(cover, 4.5 / 255)
    sheet = np.dstack([paint[..., ::-1] / seen, 255 * cover]) * (cover >= seen)
    return Image.fromarray(np.uint8(np.clip(sheet, 0, 255) + 0.5))


if __name__ == "__main__":
    out = art_folder("wonders") / "veins-stone.avif"
    sheet = sheet_of(outcrops(ground()))
    sheet.save(out, quality=59, speed=2, subsampling="4:4:4")
    print(f"{out.name}: {sheet.width} x {sheet.height}, {out.stat().st_size // 1024} KB")
