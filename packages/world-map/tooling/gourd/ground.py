"""The ground under the scene: the published slope restored finer, with the clearing in it, in the tone of the map.

    uv run --env-file ../../../.env python -m gourd.ground [shown]

With `shown` it only cuts out what the painter of the clearing is to see. Else it writes the two beds that the map lays
over its own ground, the wide one and the fine one in its middle, and the sleeping dragon behind that. All of it goes to
`.daoyuan/world-map/gourd`.
"""

import sys

import cv2
import numpy as np
from PIL import Image

from kit.facts import facts
from kit.joining import aligned, blended, seam, toned
from kit.paths import ART, MADE, original
from kit.pictures import blur, bytes_of, disc, eased, keep, read

FOLDER = MADE / "gourd"
GOURD = facts()["gourd"]
# The borders of the restored slope in map units: west, south, east and north.
SLOPE = 1453.4, -822.0, 1501.4, -790.0
# The same of the clearing, on the view of 48 pixels to a map unit on which its guide was drawn.
CLEARING = 1461.0, -794.6333333 - 1024 / 48, 1493.0, -794.6333333


def cut(picture: np.ndarray, whole: tuple, piece: tuple, size: tuple[int, int]) -> np.ndarray:
    """A piece of a picture that shows the ground between some borders, as large as is wanted."""
    height, width = picture.shape[:2]
    across, down = width / (whole[2] - whole[0]), height / (whole[3] - whole[1])
    kx, ky = (piece[2] - piece[0]) * across / size[0], (piece[3] - piece[1]) * down / size[1]
    if kx > 1.05:
        picture = blur(picture, 0.42 * kx)
    place = np.float32(
        [
            [kx, 0, (piece[0] - whole[0]) * across + kx / 2 - 0.5],
            [0, ky, (whole[3] - piece[3]) * down + ky / 2 - 0.5],
        ]
    )
    flags = cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
    return cv2.warpAffine(picture, place, size, flags=flags, borderMode=cv2.BORDER_REPLICATE)


def slope() -> np.ndarray:
    """The restored slope in the place and the broad tone of the published one."""
    views = "before/slope.webp", "bed.avif"
    published, painted = (np.float32(read(original(f"gourd/{name}"))) / 255 for name in views)
    size = published.shape[1::-1]
    painted = cv2.resize(painted, size, interpolation=cv2.INTER_AREA)
    painted = aligned(published, painted, np.ones(published.shape[:2]))
    # The painter makes the whole a little darker each time. Only what is broader than a hump of the meadow counts.
    return painted + blur(published, 44) - blur(painted, 44)


def oval(shape: tuple[int, int], middle: tuple[float, float], across: float, down: float) -> np.ndarray:
    """How far each spot is from a middle, by the half axes of an oval around it."""
    y, x = np.mgrid[0 : shape[0], 0 : shape[1]].astype(np.float32)
    return np.hypot((x - middle[0]) / across, (y - middle[1]) / down)


def laid(over: np.ndarray, picture: np.ndarray, here: tuple, there: tuple, across: float, down: float) -> np.ndarray:
    """Lays an oval piece of a picture down at another place. All lengths are pixels of the clearing's guide."""
    k = over.shape[1] / 1536
    moved = np.float32([[1, 0, (there[0] - here[0]) * k], [0, 1, (there[1] - here[1]) * k]])
    piece = cv2.warpAffine(picture, moved, over.shape[1::-1], borderMode=cv2.BORDER_REPLICATE)
    inside = eased(oval(over.shape[:2], (there[0] * k, there[1] * k), across * k, down * k), 1, 0.72)
    return blended(over, piece, inside, 4, 1.5)


def cleared(painted: np.ndarray) -> np.ndarray:
    """The painter grew a thicket of his own where the map grows one that moves. Only the dark inside of that stays. Its
    leaves in front give way to turf from higher up, which lies in the shade."""
    k = painted.shape[1] / 1536
    turf = laid(painted, painted, (640, 506), (966, 654), 176, 36)
    for there in (892, 652), (1036, 654):
        turf = laid(turf, painted, (725, 548), there, 80, 22)
    y, x = np.mgrid[0 : painted.shape[0], 0 : painted.shape[1]].astype(np.float32) / k
    # The brush left a dry border, and the grain of the turf shows where.
    grain = (turf - blur(turf, 5 * k)) @ np.float32([0.0722, 0.7152, 0.2126])
    far = np.hypot((x - 978) / 196, (y - 634) / 44) + 1.6 * blur(grain, 0.8 * k)
    shade = 0.5 * eased(far, 0.98, 0.84) + 0.5 * eased(far, 0.80, 0.52)
    turf = turf * (1 - shade[..., None] * (1 - np.float32([0.66, 0.60, 0.45])))
    # Along the curve on which the foremost blades stand, but not over the slabs of the path.
    before = eased(637 - 26 * ((x - 955) / 158) ** 2 - y, 3, -5) * eased(y + 0.5 * np.maximum(0, x - 1040), 679, 671)
    before *= eased(np.hypot((x - 970) / 176, (y - 640) / 48), 1, 0.86)
    return blended(painted, turf, before, 3, 1.2)


def clearing(under: np.ndarray) -> np.ndarray:
    """The slope with the clearing in it. What was painted anew gives way to the restored slope where it shows least."""
    painted = np.float32(read(original("gourd/clearing.avif"))) / 255
    # The painter dug the hollow a little beside the spot on which the gourd rocks. Turf from the right fills its place.
    turfed = laid(painted, painted, (742, 603), (594, 609), 66, 24)
    hollow = laid(turfed, painted, (594, 609), (654, 619), 62, 21)
    # He also left its floor as pale as a plate. Trodden earth has the tone of what lies around it.
    k = painted.shape[1] / 1536
    inside = eased(oval(painted.shape[:2], (654 * k, 621 * k), 78 * k, 25 * k), 1, 0.35)[..., None]
    painted = hollow + 0.62 * inside * (blur(turfed, 30 * k) - blur(hollow, 7 * k))
    painted = cleared(painted)
    size = painted.shape[1::-1]
    shown = cut(under, SLOPE, CLEARING, size)
    k = size[0] / 1536
    # Where the ground has changed nothing can be compared: around the trodden turf, the grass and the slabs.
    around = oval(size[::-1], (800 * k, 610 * k), 440 * k, 135 * k)
    # The dragon breathes in a cutout of its own, so the slope behind it has to stay what it was.
    dragon = oval(size[::-1], (820 * k, 215 * k), 640 * k, 175 * k)
    same = (around > 1) & (dragon > 1)
    painted = aligned(shown, painted, same)
    painted = toned(shown, painted, same)
    y, x = np.mgrid[0 : size[1], 0 : size[0]].astype(np.float32) / k
    edge = np.minimum(np.minimum(x, 1536 - x), np.minimum(y, 1024 - y))
    new = seam(shown, painted, around < 1, (dragon < 0.9) | (edge < 60), 768)
    joined = blended(shown, painted, new, 5, 1.2)
    # Back into the whole of it, at the size of this.
    across = size[0] / (CLEARING[2] - CLEARING[0])
    whole = round((SLOPE[2] - SLOPE[0]) * across), round((SLOPE[3] - SLOPE[1]) * across)
    out = cv2.resize(under, whole, interpolation=cv2.INTER_CUBIC)
    left, top = round((CLEARING[0] - SLOPE[0]) * across), round((SLOPE[3] - CLEARING[3]) * across)
    out[top : top + size[1], left : left + size[0]] = joined
    return np.clip(out, 0, 1)


def dragon(under: np.ndarray) -> np.ndarray:
    """The sleeping dragon out of the restored slope, with a soft border. It breathes in a coarser cutout, and the map
    takes only the finer strokes from this."""
    (west, south, east, north), fine = GOURD["dragon"]["ground"], GOURD["dragon"]["scale"]
    size = round((east - west) * fine), round((north - south) * fine)
    paint = cut(under, SLOPE, (west, south, east, north), size)
    sheet = np.asarray(Image.open(ART / "cutouts/lingxu.avif").convert("RGBA"))[..., 3]
    x, y, wide, high = GOURD["sleeper"]["sheet"]
    left, top = GOURD["sleeper"]["at"]
    tiles = facts()["scroll"]["pixels"] / facts()["scroll"]["units"] * 2 ** facts()["scroll"]["finest"]
    k = fine / tiles
    place = np.float32([[k, 0, (left - west) * fine], [0, k, (north - top) * fine]])
    cover = cv2.warpAffine(np.float32(sheet[y : y + high, x : x + wide]) / 255, place, size, flags=cv2.INTER_LINEAR)
    # The halo of the coarse cutout and the ground that was filled in behind it lie within this border.
    cover = cv2.dilate(np.uint8(cover > 0.1), disc(round(1.5 * fine)))
    return np.dstack([paint, blur(np.float32(cover), 0.22 * fine)])


if __name__ == "__main__":
    FOLDER.mkdir(parents=True, exist_ok=True)
    restored = slope()
    if "shown" in sys.argv[1:]:
        keep(bytes_of(cut(restored, SLOPE, CLEARING, (1536, 1024))), FOLDER / "slope.webp")
        raise SystemExit
    whole = clearing(restored)
    for name, bed in GOURD["beds"].items():
        (west, south, east, north), fine = bed["ground"], bed["scale"]
        size = round((east - west) * fine), round((north - south) * fine)
        # A graphics card packs blocks of four by four, and from farther off the map loads a bed at a quarter.
        if size[0] % 16 or size[1] % 16:
            raise SystemExit(f"The {name} bed has {size}, and a quarter of that cannot be packed")
        cv2.imwrite(str(FOLDER / f"{name}.png"), bytes_of(cut(whole, SLOPE, (west, south, east, north), size)))
        print(name, *size)
    asleep = dragon(restored)
    cv2.imwrite(str(FOLDER / "dragon.png"), bytes_of(asleep))
    print("dragon", *asleep.shape[1::-1])
