"""Lays out what is painted over: the drawn shore on the tiles, on this spot and on more of the land around it, then
the middle of that land as it was painted, for a painter who comes closer, and what of that was painted once more."""

from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

from kit.cels import covering
from kit.chart import chart
from kit.facts import facts
from kit.paint import picture_of
from kit.paths import MADE, original
from kit.pictures import keep, read

GINSENG = facts()["ginseng"]
# West, south, east and north of the close view and of the land around it, and pixels to a map unit in each. The tiles
# have so many of their own, and are no finer than that however large they are drawn.
SPOT, AROUND = (*GINSENG["bank"], 16), (*GINSENG["land"], 8)
TILES = 2.56
# How fine the land around and the bank were painted.
PAINTED, BANK = 26, 39
# The piece of the bank in which something was painted once more (`guides/mend.svg`), and the stone from which its
# spots are measured. One clump of reeds had come out as reeds are: its outline, its foot, and where softer copies of it
# show how the other two are to stand, how much broader and higher, and how far they lean.
MEND, STONE = (3012, -297, 3060, -265), GINSENG["stone"]
CLUMP = (
    (10.9, -3.4),
    (11.4, 1.2),
    (13.6, 4.4),
    (15.8, 4.4),
    (20.8, 0),
    (21.4, -4.2),
    (19, -5.8),
    (15, -5.4),
    (12.2, -4.6),
)
FOOT, COPIES = (15.8, -4.6), (((-17.3, -0.7), 1.02, 1.18, 0.02), ((8.5, -0.7), 0.74, 1.02, -0.05))
# How far to the right of the other bad spots, in map units, lies the water and mist that one is to see there.
ASIDE = 8

# A finished piece of the same forest, by whose hand the ground is painted. Then parts of the designs, by their corner,
# width and height: the creature that was chosen among eight, and a beach without anybody on it. And the ring as it was
# painted, for all that lies in it.
HAND, DESIGN, BEACH = (2904, 292, 3056, 393, 10), (1130, 60, 380, 400), (400, 524, 760, 236)
RING = (1510, 1150, 740, 470)


def as_soft_as_the_tiles(drawn: np.ndarray) -> np.ndarray:
    """Whatever is crisper than the ground around it, a painter takes for finished and only goes over its outlines."""
    small = cv2.resize(drawn, None, fx=TILES / SPOT[4], fy=TILES / SPOT[4], interpolation=cv2.INTER_AREA)
    return cv2.resize(small, drawn.shape[1::-1], interpolation=cv2.INTER_CUBIC)


def near() -> np.ndarray:
    """The middle of the painted land, with the burrow under the flat stone."""
    west, south, east, north = (round(border * PAINTED) for border in SPOT[:4])
    left, top = round(AROUND[0] * PAINTED), round(AROUND[3] * PAINTED)
    crop = read(original("ginseng/around.avif"))[top - north : top - south, west - left : east - left].astype(float)
    lines = picture_of("ginseng", "guides/burrow.svg").astype(float)
    cover = lines[..., 3:] / 255
    return np.uint8(crop * (1 - cover) + lines[..., :3] * cover)


def mend() -> np.ndarray:
    """A piece of the bank without what had come out badly there, and soft copies of the best clump in its place."""
    west, south, east, north = MEND
    bank = read(original("ginseng/bank.avif"))
    left, top = (west - SPOT[0]) * BANK, (SPOT[3] - north) * BANK
    crop = bank[top : top + (north - south) * BANK, left : left + (east - west) * BANK]
    size = crop.shape[1::-1]
    bad = cv2.resize(picture_of("ginseng", "guides/mend.svg")[..., 0], size, interpolation=cv2.INTER_LINEAR)
    small = cv2.resize(crop, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    empty = cv2.inpaint(small, np.uint8(cv2.resize(bad, small.shape[1::-1]) > 40), 4, cv2.INPAINT_TELEA)
    clear = cv2.GaussianBlur(cv2.resize(empty, size, interpolation=cv2.INTER_CUBIC), (0, 0), 9).astype(np.float32)
    beside = bank[top : top + size[1], left + ASIDE * BANK :][:, : size[0]]
    clear[:, size[0] // 2 :] = cv2.GaussianBlur(beside, (0, 0), 6, sigmaY=30)[:, size[0] // 2 :]

    def at(spot: tuple[float, float], corner: tuple[int, int]) -> tuple[float, float]:
        return (STONE[0] + spot[0] - corner[0]) * BANK, (corner[1] - STONE[1] - spot[1]) * BANK

    outline = np.int32([at(spot, (SPOT[0], SPOT[3])) for spot in CLUMP])
    cover = np.zeros(bank.shape[:2], np.float32)
    cv2.fillPoly(cover, [outline], 1)
    clump = np.dstack([bank.astype(np.float32), cv2.GaussianBlur(cover, (0, 0), 9)])
    clump = cv2.GaussianBlur(covering(clump), (0, 0), 5)
    x, y = at(FOOT, (SPOT[0], SPOT[3]))
    for foot, broad, high, leans in COPIES:
        u, v = at(foot, (west, north))
        way = np.float32([[broad, -leans, u - broad * x + leans * y], [0, high, v - high * y]])
        copy = cv2.warpAffine(clump, way, size)
        clear = clear * (1 - copy[..., 3:]) + copy[..., :3]
    share = np.float32(bad)[..., None] / 255
    return np.uint8(crop * (1 - share) + clear * share)


def part(name: str, box: tuple[int, int, int, int]) -> np.ndarray:
    left, top, wide, high = box
    return read(original(f"ginseng/{name}.avif"))[top : top + high, left : left + wide]


if __name__ == "__main__":
    folder = MADE / "ginseng"
    hand, spot, around = (np.uint8(chart(*view) + 0.5) for view in (HAND, SPOT, AROUND))
    keep(spot, folder / "spot.webp")
    drawn = as_soft_as_the_tiles(picture_of("ginseng", {"lines": "guides/shore.svg", "over": "made/spot"}))
    # The same on the wider view: its middle, half as fine.
    small = cv2.resize(drawn, None, fx=AROUND[4] / SPOT[4], fy=AROUND[4] / SPOT[4], interpolation=cv2.INTER_AREA)
    x, y = round((SPOT[0] - AROUND[0]) * AROUND[4]), round((AROUND[3] - SPOT[3]) * AROUND[4])
    around[y : y + small.shape[0], x : x + small.shape[1]] = small
    pictures = {"hand": hand, "design": part("designs", DESIGN), "beach": part("concept", BEACH)}
    pictures |= {"shore": drawn, "around-shore": around, "near": near(), "ring": part("bank", RING), "mend": mend()}
    with ThreadPoolExecutor() as workers:
        list(workers.map(lambda one: keep(one[1], folder / f"{one[0]}.webp"), pictures.items()))
