"""Cuts the city out of its painting and draws the travellers in its streets: `city.avif`.

    uv run city/restored.py [FOLDER]

An image model painted the dunes once more with the whole city in them (`city`). Its ridges, shrines, trees and mist are
left out, for those are on the map already. Below the city, where the painting is empty then, lie the travellers
(`travellers.py`).
"""

import numpy as np

from kit.pictures import eased
from sheet import SHEET, TRACED, X, Y, laid, mask, pack, painting, whole
from travellers import travellers

# Blue, green and red that make its paint look like that of the map. The middle of the city keeps more of its own gold.
TONE = np.array([4.0, 1.0, -4.0])


def city() -> np.ndarray:
    """Its colours and how much it covers."""
    ground, buildings, skyline, road = (
        mask(TRACED["restored"][what]) for what in ("ground", "buildings", "skyline", "road")
    )
    cover = np.minimum(np.maximum.reduce([ground * 1.14, buildings * 1.25, road * 1.15]), 255)
    # Nothing of the painting may show over the roofs: it lay round them as a bright fringe.
    cover *= np.minimum(skyline / 246, 1)
    # What stays before it: the pagoda in the west, the shrine south of the road, and the crest in the south-east.
    pagoda = eased(X - 0.42 * np.maximum(Y - 540, 0), 233, 249)
    cover *= np.where((X < 300) & (Y > 500) & (Y < 623), pagoda, 1)
    shrine = eased(X, 144, 220) * (1 - eased(Y - 0.48 * np.abs(X - 255), 746, 764))
    cover *= np.where((X < 373) & (Y > 700), shrine, 1)
    cover *= 1 - eased(Y + 0.234 * (X - 920), 738, 772) * eased(X, 833, 938)
    # It ends above the travellers.
    cover *= 1 - eased(Y, 804, 829)
    gold = eased(X, 321, 481) * eased(X, 1405, 1315) * eased(Y, 754, 674)
    return laid(painting("city") + TONE * (1 - 0.7 * gold[..., None]), cover)


def restored() -> np.ndarray:
    bottom = SHEET["bottom"]
    return np.vstack([city()[:bottom], whole(travellers()[bottom:])])


if __name__ == "__main__":
    pack(restored(), "city", quality=78, cover=87, speed=5)
