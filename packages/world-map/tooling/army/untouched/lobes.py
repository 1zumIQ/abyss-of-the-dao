"""Ice for the painter of a window to go by, put together from lobes of the icefalls of this land.

A painter who sees an icefall beside a gap sets the same one into it, and one who only sees blurred folds makes hair or
towers of them. So he is shown real ice, but none that he could copy: single lobes from here and there, each of them cut
out between two clefts and laid between two others, wider or longer than it was. At its foot snow drifts up.
"""

from itertools import pairwise

import cv2
import numpy as np

from folds import LAND, places
from kit.pictures import blur, eased

# So far up the land is shown out of which the lobes are taken: the icefall in the mountains begins there.
ABOVE = 1912
# Snow that drifts before the ice: blue, green and red.
SNOW = np.float32([0.88, 0.82, 0.76])


def crossing(line: list, north: np.ndarray) -> np.ndarray:
    """How far to the east a line from the north down lies at these places."""
    east, at = np.array(line, float)[::-1].T
    return np.interp(north, at, east).astype(np.float32)


def lobes(told: dict, picture: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The lobes on the pixels of the piece, blue, green and red, and how much of each pixel they cover. `picture` is
    the piece as it is by now."""
    above = LAND.seen(LAND.west, LAND.north, LAND.east, ABOVE, LAND.scale)
    land = np.vstack([above, picture])
    top = LAND.north + above.shape[0] / LAND.scale
    east, north = places()
    colours, cover = np.zeros_like(picture), np.full(picture.shape[:2], 1e-4, np.float32)
    for (west_to, east_to), (west_from, east_from) in zip(pairwise(told["clefts"]), told["taken"], strict=True):
        high, low = max(west_to[0][1], east_to[0][1]), min(west_to[-1][1], east_to[-1][1])
        upper, lower = west_from[0][1], west_from[-1][1]
        at = np.float32(upper - (high - north) / (high - low) * (upper - lower))
        left, right = crossing(west_to, north), crossing(east_to, north)
        first, last = crossing(west_from, at), crossing(east_from, at)
        across = first + (east - left) / (right - left) * (last - first)
        x, y = (across - LAND.west) * LAND.scale - 0.5, (top - at) * LAND.scale - 0.5
        lobe = cv2.remap(land, np.float32(x), np.float32(y), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        # Two of them meet in a cleft, and at the top each comes out of what is painted there.
        share = eased(np.minimum(east - left, right - east), -3.5, 3.5) * eased(high - north, 2, told["fades"])
        share = np.float32(share * eased(north, low - 2, low + 2))
        colours, cover = colours + lobe * share[..., None], cover + share
    return np.clip(colours / cover[..., None], 0, 1), np.clip(cover, 0, 1)


def drifting(banks: list) -> np.ndarray:
    """How much of each pixel of the piece some banks of drifting snow hide."""
    clear = np.ones((LAND.height, LAND.width), np.float32)
    for bank in banks:
        spots = (np.array(bank["line"], float) - [LAND.west, LAND.north]) * [LAND.scale, -LAND.scale]
        wide, mask = bank["wide"] * LAND.scale, np.zeros_like(clear)
        cv2.polylines(mask, [np.int32(np.round(spots))], False, 1.0, round(wide), cv2.LINE_AA)
        clear *= 1 - bank["dense"] * blur(mask, 0.32 * wide)
    return 1 - clear
