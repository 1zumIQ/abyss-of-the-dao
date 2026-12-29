"""The land as the spell leaves it, as fine as level 6 of the map. After the painter has painted over the layout of
`crater.py`.

    uv run python -m explosion.land

The painting is laid back over the map and gets its colours, measured where both show the same. What is new is the
crater, the earth that it has thrown out and the singed grass between that, and the farther out, the less is left of it:
the meadow beyond stays as it was painted. `map/changed.py` cuts that into tiles.

`crater.png` says what the map has to know of the crater while it cools: in red how deep a spot lies, in green how
much of a crack is there in which it still glows, and in blue where water stands or falls.
All of it goes to `.daoyuan/world-map/explosion`.
"""

import cv2
import numpy as np

from explosion.crater import FORM, SEED, WAY, Seen, around, field, mixed
from kit.chart import chart
from kit.facts import facts
from kit.joining import aligned, blended, toned
from kit.paths import MADE, original
from kit.pictures import blur, bytes_of, eased, grey, read
from map.changed import Changed

# The piece of the map that changes, on whole pixels of level 6.
LAND = Changed("explosion", *FORM["window"], scale=5.12)
SIZE = LAND.width, LAND.height
CRATER = facts()["explosion"]["cooling"]


def singed(painted: np.ndarray, x: np.ndarray, n: np.ndarray, share: np.ndarray) -> np.ndarray:
    """The painting with what is green around the rim as brown and as dark as heat leaves it, grass and leaves alike:
    most of it close by, and along the rays in which earth and soot have been thrown."""
    blue, green, red = np.moveaxis(painted, 2, 0)
    living = eased(green - np.maximum(red, blue * 0.92), 0.0, 0.07)
    rays = np.clip(around(np.arctan2(n, x), SEED + 9, 26) * 0.9 + 0.30, 0, 1)
    ragged = share + 0.10 * field(61, 12, 3, x, n)
    near = 1 - eased(ragged, 1.0, 1.24 + 0.42 * rays)
    outside = eased(share, 0.99, 1.03)
    earth = np.dstack([np.maximum(blue, green * 0.80), green, np.minimum(red, green * FORM["thrown"]["reddest"])])
    burnt = grey(painted)[..., None] * np.float32(FORM["thrown"]["burnt"])
    soot = near * (0.35 + 0.65 * rays) * outside * FORM["thrown"]["singes"]
    return mixed(mixed(painted, earth, outside), burnt, soot * np.maximum(living, 0.45))


def cooler(share: np.ndarray) -> np.ndarray:
    """How much each spot has of the blue, green and red that the painter gave it: stone is as blue as the crags."""
    return mixed(np.ones(3, np.float32), np.float32(FORM["tones"]["stone"]), 1 - eased(share, 0.97, 1.03))


def joined(land: np.ndarray, seen: Seen) -> tuple[np.ndarray, np.ndarray]:
    """The land with the crater in it, and how much of each spot is new."""
    size = land.shape[1::-1]
    x, n, share = (cv2.resize(np.float32(one), size) for one in (*seen.spots[:2], seen.shares[2]))
    # Nothing was to change beyond where earth has been thrown, so that tells how the take has to be laid.
    same = share > 1.95
    painted = np.float32(read(original("explosion/crater.avif"))) / 255
    painted = singed(toned(land, aligned(land, painted, same), same), x, n, share) * cooler(share)
    # The air of this valley is teal, and lies over what is new as well.
    painted += (np.float32([0.50, 0.50, 0.42]) - painted) * FORM["tones"]["air"]
    ragged = share + 0.17 * field(51, 34, 2, x, n) + 0.09 * field(53, 9, 2, x, n)
    new = np.float32(1 - eased(ragged, *FORM["thrown"]["fades"]))
    return blended(land, painted, new, levels=4, soft=2.0), new


def cooling(seen: Seen, land: np.ndarray) -> np.ndarray:
    """What the map has to know of the crater while it still glows: water, cracks and depth, as bytes in blue, green and
    red."""
    size = land.shape[1::-1]
    down, share = (cv2.resize(np.float32(one), size) for one in (-seen.spots[2] / seen.depth, seen.shares[2]))
    inside = 1 - eased(share, 0.94, 1.02)
    light = grey(land)
    # A crack is darker than the stone on both its sides, and the map glows only where one was painted.
    crack = eased(blur(light, 5) - blur(light, 0.8), 0.012, 0.055)
    blue, _, red = np.moveaxis(land / cooler(share), 2, 0)
    # The shade in the far wall is blue as well. Water is only on the way of the river and on the lowest of the floor.
    r, turn, own = seen.shares
    beside = WAY.beside(r, turn, own)
    way, low = np.abs(beside) < 2.6, (own < 0.52) & (seen.spots[2] < seen.pool + 2.4)
    # On the near side of the falls there is only their bank, which does not glow.
    bank = (beside > 0.6) & (beside < 9) & (own > 0.42) & (np.degrees(turn) % 360 < 242)
    inside *= 1 - cv2.resize(blur(np.float32(bank), 1.2 * seen.scale), size)
    falls, floor = (eased(cv2.resize(blur(np.float32(one), 0.8 * seen.scale), size), 0.2, 0.6) for one in (way, low))
    cool = blur(blue - red, 1.2)
    wet = np.maximum(eased(cool, 0.05, 0.13) * falls, eased(cool, 0.12, 0.17) * floor) * eased(share, 1.25, 1.1)
    # The banks are dark as well, but no water glows.
    dry = 1 - cv2.dilate(np.float32(wet), np.ones((5, 5)))
    return bytes_of(np.dstack([wet, crack * inside * dry, np.clip(down, 0, 1) * inside]))


if __name__ == "__main__":
    seen = Seen(FORM["window"], FORM["fine"] / 2)
    land, new = joined(np.float32(chart(*FORM["window"], FORM["fine"])) / 255, seen)
    coarser = FORM["fine"] / LAND.scale
    land, new = (cv2.resize(blur(one, 0.42 * coarser), SIZE, interpolation=cv2.INTER_AREA) for one in (land, new))
    LAND.keep(bytes_of(land), bytes_of(np.where(new < 0.004, 0, new)))
    cv2.imwrite(str(MADE / "explosion/land.png"), bytes_of(land))
    # Only the crater itself and its rim.
    west, south, east, north = CRATER["ground"]
    left, top = ((west - LAND.west) * LAND.scale, (LAND.north - north) * LAND.scale)
    wide, high = (east - west) * LAND.scale, (north - south) * LAND.scale
    piece = cooling(seen, land)[round(top) : round(top + high), round(left) : round(left + wide)]
    small = cv2.resize(piece, tuple(CRATER["size"]), interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(MADE / "explosion/crater.png"), small)
    print(f"{100 * (new > 0.004).mean():.0f} % of this piece of the map is new, and its crater is", *small.shape[1::-1])
