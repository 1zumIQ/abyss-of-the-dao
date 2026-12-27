"""Where water, fire and mist may move, over the whole scroll, for whoever sees it from afar.

    uv run map/maps/effects.py [FOLDER]

Writes effects.webp into the package's own art, or into another folder to look at it first: 25 map units in a pixel,
water in red, embers and lava in green and drifting mist in blue, each in 31 steps. The shader finds the very spots by
their colour, so this has to be right only at large.

It needs no original but the cover of the dragon's ruin, where no mist hangs. The lands reach as far as the lore says,
and their borders are the painted ones, for the painting began with the very noise that bends them here.
"""

import sys
from pathlib import Path

import cv2
import numpy as np
from numba import njit, prange

import ruin
from coast import from_middle
from ground import grid
from kit.chart import NORTH, SCROLL, SIDE, WEST
from kit.facts import facts
from kit.paths import ART
from kit.pictures import blur, eased, keep

# Pixels in a map unit here, and in the finer picture on which the lands are worked out.
SCALE, FINE = 1 / 25, 1 / 10
# The strips between the lands, as west, south, east and north: the mountains before the forest, the sand before the
# desert, and the ash before the land of fire.
STRIPS = {"ridge": (1500, -1560, 1800, 1560), "sand": (-1620, -1500, -1500, 1500), "ash": (-1540, -1580, 1540, -1500)}
# How round the corners of each land are, in map units.
ROUND = {"zhongzhou": 60, "ridge": 60, "qingmu": 760, "sand": 20, "ximo": 640, "beiming": 640, "ash": 10, "nanli": 700}
# How much mist drifts over each land.
MISTY = {"zhongzhou": 1, "qingmu": 1, "ridge": 0.8, "nanli": 0.7, "ximo": 0.35, "beiming": 0.3}
# Water and fire that no land tells of: their middle, how far they reach, and how much of them there is.
WATERS = [
    *((-405, -690, 120, 1), (215, -800, 150, 0.8), (3010, 1040, 105, 1), (3010, 1345, 85, 1), (20, -1955, 90, 1)),
    *((-330, -2150, 130, 1), (0, 2890, 170, 1), (5600, 0, 420, 1), (760, 12150, 330, 1), (4105, 9250, 260, 1)),
    (800, 10880, 260, 0.7),
]
EMBERS = [
    *((-930, -300, 60, 1), (8, -1085, 130, 1), (215, -792, 160, 0.5), (-10, -260, 130, 0.5), (760, 12180, 220, 0.4)),
    (1095, -768, 150, 0.5),
]
# The land of fire in the immortal realm goes over into the next from one of these parallels to the other.
FIERY, ENDS = (740, 7700, 1700), (8350, 8650)
# What was built stands still, and mist only drifts around it. How much of it stays away, if not nearly all.
KEEPS_OFF, OTHERWISE = 0.85, {"shushan": 0.35, "biyu": 0.3, "tianyuan": 0, "huangquan": 0.4}
# Three places keep it off in another square than the one that shows them.
SQUARES = {"taiyang": (-40, -2050, 92), "guanghan": (0, 3070, 130), "xumi": (-1915, -200, 230)}


# ---- The noise that bends coasts and borders


@njit(cache=True)
def _slope(x, y, seed, right, down):
    """What a corner of the grid says of a spot so far from it."""
    mixed = (x * 374761393 + y * 668265263 + seed * 2147483647) & 0xFFFFFFFF
    mixed = ((mixed ^ (mixed >> 13)) * 1274126177) & 0xFFFFFFFF
    angle = ((mixed ^ (mixed >> 16)) & 0xFFFFFFFF) * (6.283185307179586 / 4294967296.0)
    return np.cos(angle) * right + np.sin(angle) * down


@njit(parallel=True, cache=True)
def noise(east, north, size, octaves, seed):
    """Perlin's noise, from a wave of so many map units on in ever smaller ones."""
    out = np.empty(east.shape, np.float32)
    for row in prange(east.shape[0]):
        for column in range(east.shape[1]):
            x, y = east[row, column] / size, north[row, column] / size
            strength, total, whole = 1.0, 0.0, 0.0
            for octave in range(octaves):
                left, top, own = int(np.floor(x)), int(np.floor(y)), seed + octave * 17
                right, down = x - left, y - top
                across = right * right * right * (right * (right * 6 - 15) + 10)
                along = down * down * down * (down * (down * 6 - 15) + 10)
                above = _slope(left, top, own, right, down)
                above += (_slope(left + 1, top, own, right - 1, down) - above) * across
                below = _slope(left, top + 1, own, right, down - 1)
                below += (_slope(left + 1, top + 1, own, right - 1, down - 1) - below) * across
                total += strength * (above + (below - above) * along) * 1.5
                whole += strength
                strength *= 0.5
                x, y = x * 2.03 + 13.7, y * 2.03 - 7.3
            out[row, column] = total / whole
    return out


# ---- Lands and lakes, as distances in map units, below 0 inside


def outside(east: np.ndarray, north: np.ndarray, box: tuple[float, ...], corner: float) -> np.ndarray:
    """How far it is to a box with round corners."""
    west, south, right, top = box
    x = np.abs(east - (west + right) / 2) - ((right - west) / 2 - corner)
    y = np.abs(north - (south + top) / 2) - ((top - south) / 2 - corner)
    return np.hypot(np.maximum(x, 0), np.maximum(y, 0)) + np.minimum(np.maximum(x, y), 0) - corner


def lands(east: np.ndarray, north: np.ndarray) -> dict[str, np.ndarray]:
    """Their coasts wander, and the borders between them wander less."""
    wide, fine, far = (
        [noise(east, north, size, octaves, seed) for seed in seeds]
        for size, octaves, seeds in ((900, 5, (11, 29)), (260, 5, (41, 59)), (2100, 3, (211, 223)))
    )
    coast = [at + f * 420 + w * 520 + s * 190 for at, w, s, f in zip((east, north), wide, fine, far, strict=True)]
    border = [at + w * 150 + s * 95 for at, w, s in zip((east, north), wide, fine, strict=True)]
    boxes = facts()["lands"] | STRIPS
    # Which side of a land is a border, for all others are coast.
    ends = {
        "qingmu": (np.where(east < 2300, border[0], coast[0]), coast[1]),
        "ximo": (np.where(east > -2000, border[0], coast[0]), coast[1]),
        "beiming": (coast[0], np.where(north < 1900, border[1], coast[1])),
        "nanli": (coast[0], np.where(north > -1950, border[1], coast[1])),
    }
    out = {name: outside(*ends.get(name, border), boxes[name], corner) for name, corner in ROUND.items()}
    # 归墟 opens in the far east, and the coast bends round its whirl.
    whirl = np.hypot(east - 5600, north * 1.05) + noise(east, north, 200, 4, 233) * 90 - 330
    out["qingmu"] = np.maximum(out["qingmu"], -whirl)
    return out


def lakes(east: np.ndarray, north: np.ndarray) -> np.ndarray:
    """The inlet of 建康, 青音湖, and the two lakes of 青丘."""
    bent = noise(east, north, 110, 5, 77)
    inlet = np.hypot((east - 650) / 2, (north + 1015) / 0.95) + bent * 95 - 165
    lake = np.hypot((east + 412) / 1.25, (north + 694) * 1.05) + bent * 78 - 70
    fox = np.hypot((east - 2985) / 1.3, north - 1010) + bent * 26 - 30
    other = np.hypot((east - 3070) / 1.2, north - 1085) + bent * 22 - 20
    return np.minimum.reduce([inlet, lake, fox, other])


# ---- What may move


def effects() -> np.ndarray:
    """Blue is mist, green embers and red water, each from 0 to 1."""
    west, south, right, top = SCROLL["bounds"]
    size = round((right - west) * SCALE), round((top - south) * SCALE)
    east, north = (axis.astype(np.float64) for axis in grid(west, top, SCALE, *size))
    ground = [axis.astype(np.float64) for axis in grid(WEST, NORTH, FINE, round(SIDE * FINE))]
    x, y = (east - WEST) * FINE - 0.5, (NORTH - north) * FINE - 0.5
    mortal = north < NORTH

    def there(distance: np.ndarray, begins: float, full: float) -> np.ndarray:
        """How much of something lies there that begins so far outside of its border and is full so far inside."""
        at = x.astype(np.float32), y.astype(np.float32)
        distance = cv2.remap(distance.astype(np.float32), *at, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        return eased(distance, begins, full) * mortal

    def spot(middle_east: float, middle_north: float, reach: float) -> np.ndarray:
        return np.exp(-((np.hypot(east - middle_east, north - middle_north) / reach) ** 4))

    land = {name: there(distance, 60, -120) for name, distance in lands(*ground).items()}
    sea = (1 - np.max(list(land.values()), 0)) * mortal * eased(from_middle(east, north), 5650, 5200)
    water = np.maximum.reduce([sea, there(lakes(*ground), 60, -40), *(spot(*at) * much for *at, much in WATERS)])
    fire = spot(*FIERY) * eased(north, ENDS[1], ENDS[0])
    embers = np.maximum.reduce([land["nanli"], fire, *(spot(*at) * much for *at, much in EMBERS)])
    mist = sum(land[name] * much for name, much in MISTY.items()) + ~mortal * eased(north, NORTH, 7300) * 0.9
    mist = np.clip(mist, 0, 1)
    for name, view in (facts()["places"] | SQUARES).items():
        middle_east, middle_north, half = view
        mist = mist * (1 - OTHERWISE.get(name, KEEPS_OFF) * spot(middle_east, middle_north, half * 1.02))
    return np.clip(blur(np.dstack([mist, embers, water]).astype(np.float32), 1.6), 0, 1)


def in_steps(share: np.ndarray, steps: int = 31) -> np.ndarray:
    return (np.round(share * steps) / steps * 255).astype(np.uint8)


if __name__ == "__main__":
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ART
    picture = in_steps(effects())
    covered = ruin.on_scroll(SCALE, picture.shape[:2])
    clear = in_steps(picture[..., 0] / 255 * (1 - eased(covered, 0, 0.45)))
    picture[..., 0] = np.where(covered > 0, clear, picture[..., 0])
    keep(picture, folder / "effects.webp")
    print(f"effects.webp: {(folder / 'effects.webp').stat().st_size // 1024} KB")
