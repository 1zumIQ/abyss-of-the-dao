"""Lays what is left of the city into the dunes: `city-ruins.avif`.

    uv run city/ruins.py [FOLDER]

An image model painted the dunes once more with the ruins in them (`ruins`). Of that only the stones, the old roads and
the sand around them are taken, with soft edges, so all else stays the map as it is. The broken paving south of the
pillars comes from a closer painting. A lamp stood there, which was painted over afterwards: so `lamp` gives the paving,
and `paving` what lies under the lamp and in its light.

The sheet holds only those rows in which something lies, from `top` to `bottom` in `CITY_SHEET`.
"""

import numpy as np

from kit.chart import chart
from kit.facts import facts
from kit.pictures import eased
from sheet import SHEET, TRACED, WIDTH, X, Y, laid, mask, over, pack, painting, smaller, soft, whole

# The paving is laid down so many times smaller than it was painted, with its corner here.
SMALLER, CORNER = 8, (402, 698)
# Blue, green and red that make the paint of the ruins look like that of the map.
TONE = np.array([1.0, 4.0, 0.0])


def paving() -> np.ndarray:
    lamp, stones = (mask(TRACED["paving"][what]) for what in ("lamp", "stones"))
    before, after = painting("lamp"), painting("paving")
    colours = whole(before + eased(lamp, 0, 255)[..., None] * (after - before))
    cover = np.floor(stones * 0.83)[..., None]
    # While it shrinks each colour counts by its cover, or the sand would come into its edge.
    small = smaller(np.dstack([colours * cover // 255, cover]), SMALLER)
    return np.dstack([small[..., :3] * 255 // np.maximum(small[..., 3:], 1), small[..., 3]])


def stones() -> np.ndarray:
    """All that comes from the painting of the ruins."""
    painted = painting("ruins")
    west, south, east, north = facts()["city"]["body"]
    land = whole(chart(west, south, east, north, WIDTH / (east - west)))
    near, roads, sand = (mask(TRACED["ruins"][what]) for what in ("stones", "roads", "sand"))
    roads *= 1.32
    # The shrine south of the road, the acacias in the west and the crests of the dunes stay those of the map.
    roads *= np.where((Y > 740) & (X < 332), eased(np.abs(X - 255), 7, 28), 1)
    roads *= (X >= 410) | (Y >= 620)
    # Stone keeps the colours of its painting. Sand takes on those that the land has there.
    stone = eased(near, 0, 229)[..., None]
    shift = stone * TONE + (1 - stone) * ((soft(land, 24) - soft(painted, 24)) * 0.67 + 0.33 * TONE)
    return laid(painted + shift, np.maximum.reduce([near * 1.22, roads, sand * 0.97]))


def ruins() -> np.ndarray:
    sheet, piece, (left, top) = stones(), paving(), CORNER
    window = np.s_[top : top + piece.shape[0], left : left + piece.shape[1]]
    sheet[window] = over(piece, sheet[window])
    return sheet[SHEET["top"] : SHEET["bottom"]]


if __name__ == "__main__":
    pack(ruins(), "city-ruins", quality=76, cover=82, speed=5)
