"""The ground under the chest: the published view restored finer, with the lair in it, in the tone of the map.

    uv run --env-file ../../../.env python -m chest.ground

It writes `bed.png`, which the map lays over its own ground, and `fringe.png`: how much of a figure the grass in front
of it hides, in a cell of the coffer. Both go to `.daoyuan/world-map/chest`.
"""

import subprocess

import cv2
import numpy as np

from kit.facts import facts
from kit.paths import MADE, TOOLING, original
from kit.pictures import blur, bytes_of, eased, read

# Pixels to a map unit of the views in `originals/chest/before`, and of what the map gets. A graphics card packs blocks
# of four by four, so both sides of that have to be divisible by four.
VIEW, BED = 48, 36


def outline(name: str) -> np.ndarray:
    """How much a hand-drawn shape covers, from 0 to 1."""
    command = ["pnpm", "exec", "tsx", "kit/draw.ts", f"chest/guides/{name}.svg"]
    drawn = subprocess.run(command, cwd=TOOLING, stdout=subprocess.PIPE, check=True).stdout
    return np.float32(cv2.imdecode(np.frombuffer(drawn, np.uint8), cv2.IMREAD_UNCHANGED)[..., 3]) / 255


def ground() -> np.ndarray:
    names = "before/ribs.webp", "bed.avif", "lair.avif"
    published, bed, lair = (np.float32(read(original(f"chest/{name}"))) / 255 for name in names)
    # The painter makes the whole a little darker each time. Only what is broader than a rib counts for that.
    bed += blur(published, 40) - blur(bed, 40)
    lair += blur(bed, 40) - blur(lair, 40)
    cover = blur(outline("cover"), 5)[..., None]
    return bed * (1 - cover) + lair * cover


def fringe(bed: np.ndarray) -> np.ndarray:
    """The blades along the near edge of the hollow stand before the paws. They are what is green and light there."""
    chest = facts()["chest"]
    (west, _, _, north), (east, foot), sheet = chest["bed"], chest["foot"], chest["sheet"]
    fine, (x, y), (wide, high) = VIEW / sheet["scale"], sheet["coffer"]["foot"], sheet["coffer"]["cell"]
    place = np.float32([[fine, 0, (east - west) * VIEW - x * fine], [0, fine, (north - foot) * VIEW - y * fine]])
    paint = cv2.warpAffine(blur(bed, 0.6), place, (wide, high), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
    blue, green, red = np.moveaxis(paint, -1, 0)
    # A blade is a light stroke on darker turf. The turf itself hides nothing.
    blades = eased(green - np.maximum(red, blue), 0.02, 0.08) * eased(green - blur(green, 5), 0, 0.045)
    # Only those count that grow in front of the coffer: not above its paws, and not beyond the last of them.
    before = eased(np.arange(high) + 0.5 - y, -22, -11)[:, None] * eased(np.arange(wide) - x, 72, 62)
    return blades * before


if __name__ == "__main__":
    whole = ground()
    folder = MADE / "chest"
    folder.mkdir(parents=True, exist_ok=True)
    size = round(whole.shape[1] * BED / VIEW), round(whole.shape[0] * BED / VIEW)
    cv2.imwrite(str(folder / "bed.png"), bytes_of(cv2.resize(whole, size, interpolation=cv2.INTER_AREA)))
    cv2.imwrite(str(folder / "fringe.png"), bytes_of(fringe(whole)))
    print("bed", *size)
