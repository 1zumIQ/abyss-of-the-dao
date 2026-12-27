"""Lays the paintings of the Kun on the two sheets from which the map draws it.

    uv run kun/body/sheets.py skin|deep [FOLDER]

Writes into the package's own art, or into another folder to look at it first:

  kun.avif       the Kun as it leaps. Above lies the skin of its trunk, unrolled: from the nose to the tail, and from
                 the back over the flank to the belly. Both flanks have the same. Below it lie the flukes, the pectoral
                 fin and the crest, cut out. `render/shaders/kun.ts` lays all of them round its spine
  kun-deep.avif  what shows of it through the sea while it sleeps, on the ground of `KUN.body`: its shadow in red, and
                 in green the glints on that, of which the shader lets only a few through at a time. Blue is the same as
                 red, and nothing reads it

It takes these originals: the `whole` Kun, its trunk seen from the `side`, its head and back seen from above (`crown`),
and its `fins`.
"""

import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from kit.facts import facts
from kit.paths import ART, original
from kit.pictures import blur, eased, read

# The sheet of the skin, and where the shader finds each part on it: its left and upper edge, its width and its height.
SHEET = facts()["kun"]["sheet"]
TRUNK, FLUKES, FIN, CREST = (SHEET[part] for part in ("trunk", "flukes", "fin", "crest"))
# The first and the last column that are taken from the `side`, and how much of the way between them the `crown` covers.
NOSE, TAIL, CROWNED = 30, 2141, 0.602
# This far within its outline a painting is solid, in pixels.
WITHIN = 4
# Where the upper left corner of the `whole` lies on the map, and how wide a pixel of it is there, in map units.
CORNER, PIXEL = (1800, 4560), 1.2
DEEP = (768, 480)
# Blue, green and red, as OpenCV has them.
LUMA = np.float32([0.114, 0.587, 0.299])


def painting(name: str) -> np.ndarray:
    """Its colours and how much each pixel covers, as bytes."""
    return read(original(f"kun/body/{name}.webp"))


def in_bytes(picture: np.ndarray) -> np.ndarray:
    return np.clip(picture, 0, 255).astype(np.uint8)


# ---- The skin


def cleaned(paint: np.ndarray) -> np.ndarray:
    """Takes out the grain that the painter leaves, draws the strokes a little sharper, and makes them bluer and their
    gold warmer."""
    paint = paint[..., :3]
    paint = cv2.bilateralFilter(paint, 7, 13, 2).astype(np.float32) * 0.77 + paint * 0.23
    paint += (paint - blur(paint, 3)) * 0.18
    blue, green, red = np.moveaxis(paint, 2, 0)
    gold = eased((red - blue + 7) / 30) * eased((green - 42) / 71)
    return in_bytes(paint * [1.115, 1.055, 0.945] + gold[..., None] * [-8, 8, 25])


def outline(paint: np.ndarray, solid: int, columns: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The first and the last row of each column in which the paint covers more than that. Beyond lies its soft rim."""
    inside = paint[..., 3] > solid
    first, last = inside.argmax(0), len(inside) - 1 - inside[::-1].argmax(0)
    return first[columns.astype(int)], last[columns.astype(int)]


def taken(paint: np.ndarray, columns: np.ndarray, rows: np.ndarray) -> np.ndarray:
    """What a painting shows at these spots."""
    return cv2.remap(cleaned(paint), columns.astype(np.float32), rows.astype(np.float32), cv2.INTER_LANCZOS4)


def trunk() -> np.ndarray:
    """The skin from the nose to the tail. Down the sheet goes the angle round the body, from 0 at the back to half a
    turn at the belly."""
    width, height = TRUNK[2:]
    x, y = np.meshgrid(np.arange(width, dtype=np.float32), np.arange(height, dtype=np.float32))
    angle = y / (height - 1) * np.pi

    # Seen from the side a spot shows how high it lies between the belly and the back.
    side = painting("side")
    columns = x * ((TAIL - NOSE) / (width - 1)) + NOSE
    top, bottom = outline(side, 135, columns)
    top, bottom = top + WITHIN, bottom - WITHIN
    flank = taken(side, columns, top + (1 - np.cos(angle)) / 2 * (bottom - top))

    # Seen from above it shows how far it lies from the ridge. A little less than half the width leaves out the rim.
    crown = painting("crown")
    painted = np.flatnonzero((crown[..., 3] > 150).any(0))
    first, last = painted[0] + WITHIN, painted[-1] - WITHIN
    columns = np.clip(x / (width * CROWNED), 0, 1) * (last - first) + first
    top, bottom = outline(crown, 150, columns)
    above = taken(crown, columns, (top + bottom) / 2 + (bottom - top) * 0.493 * np.sin(angle))

    # The crown ends at the temples and behind the shoulders, and a little of the cold light of the flank stays on it.
    above = above * [1.006, 0.996, 0.99] * 0.91 + flank * 0.09
    share = ((1 - eased((angle - 0.57) / 0.43)) * (1 - eased((x / width - 0.397) / 0.203)))[..., None]
    both = in_bytes(above * share + flank * (1 - share))
    # At the nose a few pixels of the paintings are drawn out over whole columns, and would show as bands.
    both[:, :32] = cv2.GaussianBlur(both[:, :32], (3, 7), 1)
    return both


def cut_out() -> list[np.ndarray]:
    """The flukes, the pectoral fin and the crest, each with a little room around it. They are bluer than the trunk."""
    paint = painting("fins")
    colours, cover = cleaned(paint) * [1, 0.965, 0.931], paint[..., 3]
    _, spots, boxes, _ = cv2.connectedComponentsWithStats((cover > 110).astype(np.uint8))
    parts = []
    # They are counted from the top of the painting, after the empty ground. Whatever else is there are specks.
    for spot in np.flatnonzero(boxes[:, cv2.CC_STAT_AREA] > 1000)[1:]:
        left, top, width, height = boxes[spot, :4]
        around = np.s_[top - 12 : top + height + 12, left - 12 : left + width + 12]
        # Its soft rim belongs to it, and specks and its neighbours do not.
        own = cv2.dilate((spots[around] == spot).astype(np.uint8), np.ones((9, 9)))
        part = np.dstack([colours[around], cover[around] * own])
        # Dark water where nothing covers, or the edges would take on the stray colours that the painter left there.
        part[part[..., 3] < 8, :3] = 45, 31, 19
        parts.append(part.astype(np.uint8))
    return parts


def skin() -> np.ndarray:
    sheet = np.full((SHEET["height"], SHEET["width"], 4), (28, 19, 12, 0), np.uint8)
    unrolled = trunk()
    unrolled = np.dstack([unrolled, np.full(unrolled.shape[:2], 255, np.uint8)])
    # Its paint goes on beyond its edges, or smaller copies of the sheet would mix them with what lies next to them.
    rim = TRUNK[0]
    unrolled = cv2.copyMakeBorder(unrolled, rim, rim, rim, rim, cv2.BORDER_REPLICATE)
    sheet[: len(unrolled)] = unrolled
    for (x, y, across, down), part in zip((FLUKES, FIN, CREST), cut_out(), strict=True):
        sheet[y : y + down, x : x + across] = cv2.resize(part, (across, down), interpolation=cv2.INTER_AREA)
    return sheet


# ---- What shows of it through the sea


def on_its_ground() -> np.ndarray:
    """The painting of the whole Kun on the ground of its shadow."""
    west, south, east, north = facts()["kun"]["body"]
    paint = painting("whole")
    height, width = paint.shape[:2]
    left, above = round((CORNER[0] - west) / PIXEL), round((north - CORNER[1]) / PIXEL)
    right, below = round((east - west) / PIXEL) - left - width, round((north - south) / PIXEL) - above - height
    return cv2.copyMakeBorder(paint, above, below, left, right, cv2.BORDER_CONSTANT)


def glints(paint: np.ndarray, cover: np.ndarray) -> np.ndarray:
    """How much light each spot still catches down there: what is pale, the ridges, and most of all the gold."""
    colours = paint[..., :3]
    smooth = cv2.bilateralFilter(colours, 7, 14, 2).astype(np.float32)
    light = smooth @ LUMA
    gold = eased((smooth[..., 2] - smooth[..., 0] + 8) / 23) * eased((light - 44) / 62)
    toned = smooth * 0.77 + colours * 0.23 + ((light - blur(light, 5)) * 0.22)[..., None]
    toned = in_bytes(toned * [1.18, 1.075, 0.94] + gold[..., None] * [-10, 10, 25])
    # Dark water where nothing covers, or what the painter left there would shine around every edge.
    toned[paint[..., 3] < 4] = 41, 26, 12

    toned = toned.astype(np.float32)
    light = toned @ LUMA
    pale, ridges = eased((light - 62) / 133), eased((light - blur(light, 6)) / 72)
    gold = eased((toned[..., 2] - toned[..., 0] - 1) / 29)
    # The water over them softens them.
    return blur((pale * 0.24 + ridges * 0.4 + gold * 0.53) * cover, 2.1)


def deep() -> np.ndarray:
    paint = on_its_ground()
    cover = paint[..., 3].astype(np.float32) / 255
    layers = blur(cover, 33), glints(paint, cover)
    shadow, shine = (cv2.resize(layer, DEEP, interpolation=cv2.INTER_AREA) for layer in layers)
    # It covers everywhere, which is not packed. But libavif takes in colours that come without a cover less exactly.
    return in_bytes(np.dstack([shadow, shine, shadow, np.ones_like(shadow)]) * 255)


if __name__ == "__main__":
    name = sys.argv[1]
    made, file, quality = {"skin": (skin, "kun", 75), "deep": (deep, "kun-deep", 58)}[name]
    out = (Path(sys.argv[2]) if len(sys.argv) > 2 else ART / "wonders") / f"{file}.avif"
    picture = Image.fromarray(cv2.cvtColor(made(), cv2.COLOR_BGRA2RGBA))
    # The outlines of the fins lie in the cover. So that is packed more finely than the colours, with a quality of 86.
    picture.save(out, quality=quality, speed=4, subsampling="4:4:4", advanced={"alpha:cq-level": "9"})
    print(f"{out.name}: {picture.width} x {picture.height}, {out.stat().st_size // 1024} KB")
