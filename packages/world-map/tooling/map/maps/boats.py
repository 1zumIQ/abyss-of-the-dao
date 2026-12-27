"""The boats of a place, with everything on the water that goes with them: the shade that they throw, the light of their
lamps, and what lies between their parts. The water is one surface, so it is completed once for all of them, as if
nothing had ever lain on it.
"""

from dataclasses import dataclass

import cv2
import numpy as np

from behind import patched
from cut import LUMA, Crop, Cut, around, joined, warmth
from ground import CLOSEST, WINDOWS, colours, filled, grown, parts
from kit.pictures import blur, disc, eased
from matting import needed
from things import Place


@dataclass
class Afloat(Cut):
    """A boat as well with the water under it, with how much there is of that and of the shore before it."""

    water: np.ndarray
    wet: np.ndarray
    shore: np.ndarray


# ---- One boat


def gapless(mask: np.ndarray, reach: int = 9) -> np.ndarray:
    """A mask without the gaps between its parts: narrow ones are closed, and small ones that are shut in."""
    closed = cv2.morphologyEx((mask > 0.05).astype(np.uint8), cv2.MORPH_CLOSE, disc(2 * reach + 1))
    numbers, sizes = parts(1 - closed, corners=False)
    small = sizes < 1500
    small[0] = False
    return (closed > 0) | small[numbers]


def keel_of(share: np.ndarray, high: int = 24) -> np.ndarray:
    """The lower part of a boat. It floats, so there is water behind that wherever it lies."""
    hull = share > 0.5
    foot = np.where(hull.any(0), len(hull) - 1 - np.argmax(hull[::-1], 0), -high - 1)
    return (hull & (np.arange(len(hull))[:, None] > foot[None] - high)).astype(np.float32)


def glow_of_lamps(paint: np.ndarray, share: np.ndarray) -> np.ndarray:
    """How far the lamps on a boat light the air around them."""
    return grown((share > 0.3) & (paint[..., 2] > 0.88) & (warmth(paint) > 0.03), disc(23))


def surroundings(paint: np.ndarray, share: np.ndarray) -> np.ndarray:
    """A boat with the gaps between its parts, its rims and the glow of its lamps."""
    return blur((grown(gapless(share), disc(11)) | glow_of_lamps(paint, share)).astype(np.float32), 3)


def thrown(paint: np.ndarray, share: np.ndarray, others: np.ndarray, wet: np.ndarray, deep: float) -> tuple:
    """Where a boat throws its shade on the water, and where the light of its lamps lies on that."""
    hull, (height, width) = share > 0.5, share.shape
    x, columns = np.arange(width), np.flatnonzero(hull.any(0))
    foot = np.interp(x, columns, [height - 1 - np.argmax(hull[::-1, column]) for column in columns])
    below, far = np.arange(height)[:, None] - foot[None], deep * CLOSEST
    on_water = (below > -2) * eased(wet, 0.4, 0.7) * (1 - others)
    beside = np.minimum(x - columns[0], columns[-1] - x)[None]
    shade = on_water * eased(beside, -34, -14) * (1 - eased(below, 0.35 * far, far))
    light = eased(warmth(paint), -0.13, -0.02) * (1 - eased(below, far, 1.35 * far)) * eased(beside, -9, -3)
    light *= cv2.erode(wet, disc(5)) > 0.8
    light = joined(light, (below > -2) & (below < 14) & hull.any(0)[None], 9) * on_water
    return blur(shade.astype(np.float32), 1.5), blur(light.astype(np.float32), 1.2)


# ---- The water


def water_in(place: Place, crop: Crop, hulls: np.ndarray, shore: np.ndarray, keels: np.ndarray) -> np.ndarray:
    """Where there is water: from the flow of the window, and in its rim, which that leaves out, by the colour of the
    paint. Under the boats the bank goes on as it comes."""
    east, north, half = WINDOWS[place.name]
    flow = (colours(f"windows/{place.name}/flow")[..., 2] < 115).astype(np.float32)
    finer = CLOSEST * 2 * half / len(flow)
    onto = np.float32(
        [[finer, 0, (east - half - crop.west) * CLOSEST], [0, finer, (crop.north - north - half) * CLOSEST]]
    )
    known = cv2.warpAffine(flow, onto, (crop.width, crop.height), flags=cv2.INTER_LINEAR) > 0.5

    paint = blur(crop.paint, 0.8)
    colour = np.ptp(paint, 2)
    blue = (paint[..., 0] > paint[..., 1] + 0.01) & (colour > 0.17 * paint.max(2))
    lamp = paint[..., 2] > paint[..., 1] + 0.02
    # Close to a roof only light stone and leaves are no water.
    plain = ((paint.min(2) < 0.45) | (colour > 0.15)) & (paint[..., 1] < paint[..., 0] + 0.02)
    blue |= grown(shore > 0.3, disc(19)) & plain
    wider, narrower = grown(known, disc(17)), cv2.erode(known.astype(np.uint8), disc(17)) > 0
    wet = np.where(wider & ~narrower, (blue | lamp & known) & wider, known)
    wet = cv2.morphologyEx(wet.astype(np.uint8), cv2.MORPH_OPEN, disc(5)) > 0
    # The map also leaves out shaded water between a boat and its bank.
    free = (hulls < 0.05) & (shore < 0.3)
    by_boats = grown(hulls > 0.05, disc(91)) & blue & free
    numbers, _ = parts(cv2.morphologyEx((wet | by_boats).astype(np.uint8), cv2.MORPH_OPEN, disc(7)))
    found = np.unique(numbers[wet])
    wet = np.where(by_boats, np.isin(numbers, found[found > 0]), wet).astype(np.float32)
    wet = filled(wet, grown(hulls > 0.05, disc(17)))
    wet[_islands(wet, hulls)] = 1
    wet[cv2.dilate(keels, disc(7)) > 0.5] = 1
    for outline in place.dry:
        wet[crop.within(outline, 0.5) > 0.3] = 0
    wet[shore > 0.3] = 0
    return blur(wet, 1)


def _islands(wet: np.ndarray, hulls: np.ndarray) -> np.ndarray:
    """An island beside a hull is the light of its lamps."""
    _, numbers, told, _ = cv2.connectedComponentsWithStats((wet < 0.6).astype(np.uint8))
    left, top, width, height, size = told.T
    shut_in = (left > 0) & (top > 0) & (left + width < wet.shape[1]) & (top + height < wet.shape[0])
    lights = np.zeros(len(told), bool)
    for reach, most in ((25, 1500), (91, 90)):
        beside = np.unique(numbers[grown(hulls > 0.05, disc(reach))])
        lights[beside[size[beside] < most]] = True
    lights[0] = False
    return (lights & shut_in)[numbers]


def water_under(
    crop: Crop, hulls: np.ndarray, shade: np.ndarray, light: np.ndarray, wet: np.ndarray, boats: list[Cut]
) -> np.ndarray:
    """First the shade is taken out of the painted waves, which stay where they are. Then hulls and lights are filled
    from beside them."""
    paint, sea = crop.paint, wet > 0.5
    low = np.maximum.reduce([np.roll(gapless(hulls), down, 0) for down in range(7)])
    hole = grown(np.maximum(low, light) > 0.05, disc(13)) | glow_of_lamps(paint, hulls)
    soft = blur(paint, 1)
    lamp = (warmth(soft) > -0.05) & (soft[..., 2] > soft[..., 1])
    # Waves lie flat, so the shade is measured in narrow upright strips: they even out the waves and keep its sides.
    lit = blur(filled(paint, hole | (shade > 0.02), ~sea | lamp), 0.8 * CLOSEST)

    def evened(
        water: np.ndarray, known: np.ndarray, where: np.ndarray, wide: float, high: float, limits: tuple
    ) -> np.ndarray:
        known = known.astype(np.float32)
        now = blur(water * known[..., None], high, across=wide)
        now /= np.maximum(blur(known, high, across=wide), 1e-3)[..., None]
        change = np.clip(lit / np.maximum(now, 0.02), *limits) - 1
        return np.clip(water * (1 + change * where[..., None]), 0, 1).astype(np.float32)

    water = paint
    for high in (11, 5):
        water = evened(water, ~hole & ~lamp & sea, shade, 3.5, high, (1, 2.2))
    # The sharp edge of the shade.
    dim = blur(water @ LUMA, 1.2) < 0.84 * (lit @ LUMA)
    hole |= grown(dim & sea & (shade > 0.3), disc(7))
    # On a larger water a patch from far away costs as much as before.
    reach = 0.03 * (max(paint.shape) / 420) ** 2
    water = patched(water, hole & sea, ~hole & ~lamp & sea, reach).copy()
    land = hole & ~sea
    for boat in boats:
        # A bank goes on from what lies higher up than the boat before it.
        x, y = round((boat.crop.west - crop.west) * CLOSEST), round((crop.north - boat.crop.north) * CLOSEST)
        at = np.s_[y : y + boat.crop.height, x : x + boat.crop.width]
        if land[at].any():
            above = np.arange(boat.crop.height)[:, None] < np.flatnonzero((boat.core > 0.5).any(1))[-1] - 10
            bank = (~hole & ~lamp & ~sea)[at] & above
            enough = cv2.erode(bank.astype(np.uint8), np.ones((25, 25))).any()
            water[at] = patched(water[at], land[at], bank if enough else (~hole & ~lamp)[at])
            land[at] = False
    # What was filled and what was only lit get the same light.
    where = np.maximum(shade, blur(hole.astype(np.float32), 3) * eased(wet, 0.4, 0.7))
    for size in (7, 4):
        water = evened(water, sea, where, size, size, (0.8, 1.3))
    return water


def with_water(
    boat: Afloat,
    shade: np.ndarray,
    light: np.ndarray,
    near: np.ndarray,
    other_shade: np.ndarray,
    others_near: np.ndarray,
) -> np.ndarray:
    """A boat with what lies on the water and around and between its parts, as dense as its darkest and brightest spots
    ask for. What two boats throw on the same water is shared between them: light belongs to the boat whose lamp it is,
    and darkness to the one that casts it."""
    paint, water, core = boat.crop.paint, boat.water, boat.core
    need = needed(paint, water)
    dark = paint @ LUMA < water @ LUMA
    close = blur(grown(gapless(core), disc(7)).astype(np.float32), 1)
    between = blur(gapless(core, 3).astype(np.float32), 1)
    # Lighter water beside it is no light of its own.
    warm = eased(warmth(paint - water), 0.01, 0.06)
    cast = need * np.maximum(eased(shade, 0, 0.06), eased(light, 0.02, 0.1))
    cast = cast * np.where(other_shade > 0.02, shade**2 / (shade**2 + other_shade**2 + 1e-6), 1)
    cast = cast * np.where(dark, 1, 1 - others_near)
    rims = need * eased(need, 0.03, 0.1) * near * (1 - boat.shore)
    rims = rims * np.where(dark, 1 - eased(other_shade, 0, 0.06) * (1 - close), np.maximum(between, warm))
    return np.maximum.reduce([core, cast, rims]).astype(np.float32)


# ---- All of them


def afloat(place: Place, boats: list[Cut]) -> list[Afloat]:
    crops = [boat.crop for boat in boats]
    west, north = min(crop.west for crop in crops), max(crop.north for crop in crops)
    east = max(crop.west + crop.width / CLOSEST for crop in crops)
    south = min(crop.north - crop.height / CLOSEST for crop in crops)
    whole = Crop((west, south, east, north))

    def over(pictures: list[np.ndarray], crop: Crop = whole, but: int | None = None) -> np.ndarray:
        """The pictures of all boats over a piece of the painting, but for those of one of them."""
        return around(crop, [pair for number, pair in enumerate(zip(crops, pictures, strict=True)) if number != but])

    def part(picture: np.ndarray, crop: Crop) -> np.ndarray:
        x, y = round((crop.west - west) * CLOSEST), round((north - crop.north) * CLOSEST)
        return picture[y : y + crop.height, x : x + crop.width]

    cores = [boat.core for boat in boats]
    hulls = over(cores)
    shore = over(
        [crop.fitted(f"things/{place.name}/{boat.thing.name}-shore") for crop, boat in zip(crops, boats, strict=True)]
    )
    shore = cv2.erode(shore, disc(3)) * (1 - grown(hulls > 0.05, disc(5)))
    wet = water_in(place, whole, hulls, shore, over([keel_of(core) for core in cores]))
    beside = [cv2.dilate(over(cores, crop, number), disc(7)) for number, crop in enumerate(crops)]
    shades, lights = zip(
        *(
            thrown(boat.crop.paint, boat.core, others, part(wet, boat.crop), boat.thing.deep)
            for boat, others in zip(boats, beside, strict=True)
        ),
        strict=True,
    )
    water = water_under(whole, hulls, over(shades), over(lights), wet, boats)
    near = [surroundings(boat.crop.paint, boat.core) for boat in boats]
    out = []
    for number, boat in enumerate(boats):
        own = Afloat(
            boat.thing, boat.crop, boat.core, boat.firm, boat.whole, *(part(m, boat.crop) for m in (water, wet, shore))
        )
        others = over(shades, boat.crop, number), over(near, boat.crop, number)
        own.firm = own.whole = with_water(
            own, shades[number], lights[number], near[number] * (1 - beside[number]), *others
        )
        out.append(own)
    return out
