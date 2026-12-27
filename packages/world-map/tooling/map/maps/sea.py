"""The sea and the great lakes of the mortal world as one small picture. After `coast.py`.

    uv run map/maps/sea.py [FOLDER]

Writes sea.webp into the package's own art, or into another folder to look at it first. It has .16 pixels in a map unit:

  red    how far it is to the coast, coded as `SEA_SHORE` in the map's `art/motion.ts` says: `at` at the coast itself,
         less on land, and at + (1 - at) d / (d + halfway) at d map units from it on water. It is corrected until the
         line that a shader reads between its pixels is the painted one
  green  the same, but smooth and without rocks and floes: the fronts of the waves lie along it
  blue   how much surf runs up the coast: full where rock, sand and ice end sharply at the water and one sees their
         foot, none along the outline of a peak that hides its foot, none where mist hides the coast, none at floes,
         little on lakes, and none far from any coast

The file is without loss, for a lossy one moves the coast by 3 to 6 map units. What nobody sees is told in coarser
steps.
"""

from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt

from coast import LAKE, SCALE, SEA, from_middle, whole_coast
from ground import distance, grid, parts
from kit.chart import NORTH, SIDE, WEST, chart
from kit.facts import facts
from kit.paths import art_folder
from kit.pictures import blur, bytes_of, disc, eased, grown, keep

SIZE = 2048
# Fronts and surf are worked out on a coarser picture than the coast, with so many pixels in a map unit.
COARSE = SCALE / 2
# What that code is at the coast itself, and at how many map units from it on water it has come half of its way to 1.
AT_COAST, HALFWAY = (facts()["shores"]["sea"][told] for told in ("at", "halfway"))
# Islands of so many pixels and more bend the fronts of the waves.
BENDS_WAVES = 2600
# Floes drift, and nothing breaks at them. They have less than so many square map units.
FLOE = 600
# 蓬莱 and the ruin beside it hang over the sea, and what seems to be their coast is the rim of the mist under them.
HANGING = (5600, -28), (5615, 158)
# The whirl of 归墟 is foam all over already: its middle and its half axes.
WHIRL, WHIRL_REACH = (5589, -35), (300, 190)
# How plainly the paint of land and water differs is looked at in pieces of so many map units, with a rim in pixels.
PIECE, RIM = 800, 25


def code(distance: np.ndarray) -> np.ndarray:
    on_water = AT_COAST + (1 - AT_COAST) * distance / (distance + HALFWAY)
    return np.where(distance > 0, on_water, np.maximum(AT_COAST + distance / HALFWAY, 0)).astype(np.float32)


def shrunk(picture: np.ndarray) -> np.ndarray:
    return cv2.resize(picture.astype(np.float32), (SIZE, SIZE), interpolation=cv2.INTER_AREA)


def eighth(picture: np.ndarray) -> np.ndarray:
    return cv2.resize(picture, None, fx=0.125, fy=0.125, interpolation=cv2.INTER_AREA)


def spread(picture: np.ndarray, like: np.ndarray) -> np.ndarray:
    return cv2.resize(picture, like.shape[::-1], interpolation=cv2.INTER_LINEAR)


def coast_line(signed: np.ndarray) -> np.ndarray:
    """The red. Step by step what lies between its pixels is made the same as in the fine picture."""
    wanted = code(signed)
    near = np.abs(signed) < 16
    now = shrunk(wanted)
    for _ in range(6):
        off = wanted - spread(now, wanted)
        now = np.clip(now + 1.4 * shrunk(np.where(near, off, off * 0.3)), 0, 1)
    return now


def wave_fronts(dry: np.ndarray, far: np.ndarray) -> np.ndarray:
    """The green. Fronts bend round lands, not round every rock, and are the straighter the farther out they are."""
    islands, sizes = parts(dry)
    open_ = ~dry | (sizes < BENDS_WAVES)[islands] | (far >= 5840)
    away = (distance_transform_edt(open_) / COARSE).astype(np.float32)
    fronts, coarser = blur(away, 6), eighth(away)
    for reach, softness in ((60, 4), (180, 10), (460, 24)):
        share = np.clip(away / reach - 0.5, 0, 1)
        fronts = fronts * (1 - share) + spread(blur(coarser, softness), away) * share
    return code(np.maximum(fronts, 0))


def plainness_in(corner: tuple[int, int]) -> np.ndarray | None:
    """How plainly the paint of the land differs from that of the water beside it, along the coast in one piece."""
    west, north = corner
    side = round(PIECE * SCALE)
    x, y = round((west - WEST) * SCALE), round((NORTH - north) * SCALE)
    left, top = max(0, x - RIM), max(0, y - RIM)
    known = whole_coast()[top : y + side + RIM, left : x + side + RIM] > 0
    wet = np.zeros((side + 2 * RIM, side + 2 * RIM), np.uint8)
    wet[top - y + RIM :, left - x + RIM :][: known.shape[0], : known.shape[1]] = known
    if wet.min() == wet.max():
        return None
    beyond = RIM / SCALE
    paint = chart(west - beyond, north - PIECE - beyond, west + PIECE + beyond, north + beyond, SCALE)
    lab = cv2.cvtColor(blur(paint / 255, 0.6), cv2.COLOR_BGR2LAB)

    def colour_of(share: np.ndarray) -> np.ndarray:
        reach = 1.9 * SCALE
        return blur(lab * share[..., None], reach) / np.maximum(blur(share, reach), 1e-3)[..., None]

    water = wet.astype(np.float32)
    differs = np.sqrt(((colour_of(water) - colour_of(1 - water)) ** 2 * np.float32([1, 1.5, 1.5])).sum(2))
    differs[cv2.dilate(wet, disc(5)) == cv2.erode(wet, disc(5))] = 0
    inner = differs[RIM:-RIM, RIM:-RIM].astype(np.float32)
    return cv2.resize(inner, None, fx=COARSE / SCALE, fy=COARSE / SCALE, interpolation=cv2.INTER_AREA)


def plainness(size: int) -> np.ndarray:
    out = np.zeros((size, size), np.float32)
    corners = [(WEST + x, NORTH - y) for x in range(0, SIDE, PIECE) for y in range(0, SIDE, PIECE)]
    with ProcessPoolExecutor(6) as workers:
        for (west, north), piece in zip(corners, workers.map(plainness_in, corners, chunksize=4), strict=True):
            if piece is not None:
                x, y = round((west - WEST) * COARSE), round((NORTH - north) * COARSE)
                out[y : y + piece.shape[0], x : x + piece.shape[1]] = piece
    return out


def surf(kind: np.ndarray, east: np.ndarray, north: np.ndarray, far: np.ndarray) -> np.ndarray:
    """The blue. Surf stands where the coast is painted."""
    plain = plainness(len(kind))
    edge = plain > 0
    plain = blur(np.clip((plain - 5) / 5, 0, 1) * edge, 13) / (blur(edge.astype(np.float32), 13) + 1e-4)
    # A lake has it only where it is as wide as a sea. Canals and ponds lap.
    lakes = kind == LAKE
    wide = cv2.dilate(eighth(distance(lakes) / COARSE), disc(21))
    of_lakes = 0.5 * spread(blur(np.clip((wide - 55) / 30, 0, 1), 2), kind) * grown(lakes, disc(7))
    most = np.where(grown(kind == SEA, disc(7)), 1, of_lakes)
    dry = kind == 0
    islands, sizes = parts(dry)
    hanging = [islands[int((NORTH - y) * COARSE), int((x - WEST) * COARSE)] for x, y in HANGING]
    most[grown(np.isin(islands, hanging), disc(7))] = 0
    away, nearest = distance_transform_edt(~edge, return_indices=True)
    out = blur((plain * most)[tuple(nearest)], 8) * np.clip((60 - away / COARSE) / 25, 0, 1)

    # The map is seen from the south and from above, so only there does one see where water and land meet.
    large = (sizes / COARSE**2 >= FLOE)[islands]
    land, floes = dry & large, dry & ~large
    from_land = blur(np.clip(distance(~land) - distance(land), -60, 60), 4.5)
    southwards, eastwards = np.gradient(from_land)
    facing = southwards / (np.hypot(eastwards, southwards) + 1e-4)
    out *= blur(eased((facing + 0.30) / 0.65), 2) * eased((distance(~floes) / COARSE - 2) / 6)

    # None at the wall of heaven, and none in the whirl.
    out *= np.clip((5330 - far) / 60, 0, 1)
    whirl = np.hypot((east - WHIRL[0]) / WHIRL_REACH[0], (north - WHIRL[1]) / WHIRL_REACH[1])
    return out * np.clip((whirl - 0.78) / 0.2, 0, 1)


def in_steps(values: np.ndarray, step: int) -> np.ndarray:
    return np.minimum((values + step // 2) // step * step, 255)


if __name__ == "__main__":
    whole, path = whole_coast(), art_folder() / "sea.webp"
    signed = (distance(whole > 0) - distance(whole == 0)) / SCALE
    fine = round(SIDE * COARSE)
    kind = cv2.resize(whole, (fine, fine), interpolation=cv2.INTER_NEAREST)
    east, north = grid(WEST, NORTH, COARSE, fine)
    far = from_middle(east, north)

    channels = coast_line(signed), shrunk(wave_fronts(kind == 0, far)), shrunk(surf(kind, east, north, far))
    red, green, blue = (bytes_of(channel).astype(int) for channel in channels)
    # How far it is from far out, the fronts, how much surf there is, and all of it beyond the wall of heaven.
    away, far = shrunk(signed), from_middle(*grid(WEST, NORTH, SIZE / SIDE, SIZE))
    red = np.where(away < 20, red, np.where(away < 60, in_steps(red, 2), in_steps(red, 4)))
    red = np.where(far > 5760, np.where(red > 0, in_steps(red, 8), 0), red)
    green = in_steps(green, 4)
    green = np.where(far > 5600, int(np.median(green[(far > 5500) & (far < 5600)])), green)
    keep(np.dstack([in_steps(blue, 17), green, red]).astype(np.uint8), path)
    print(f"{path.name}: {path.stat().st_size // 1024} KB")
