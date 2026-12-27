"""How a take of a painter becomes a piece of the painting, once it lies over that to the pixel (`aligned` in the kit):
it gets its light, and is joined to it along the line on which one sees least of that. All pictures are squares, blue,
green and red from 0 to 1.
"""

import cv2
import numpy as np

from kit.joining import blended, seam
from kit.pictures import blur, disc, eased, grey


def resized(picture: np.ndarray, side: int) -> np.ndarray:
    how = cv2.INTER_AREA if side < picture.shape[0] else cv2.INTER_CUBIC
    return cv2.resize(picture, (side, side), interpolation=how)


def depth(mask: np.ndarray) -> np.ndarray:
    """How many pixels each spot lies inside."""
    return cv2.distanceTransform(np.uint8(mask), cv2.DIST_L2, 5)


def grown(picture: np.ndarray, pixels: float) -> np.ndarray:
    return cv2.dilate(picture, disc(2 * int(pixels) + 1))


# ---- Its light


def mixing(given: np.ndarray, wanted: np.ndarray) -> np.ndarray:
    """The one mixing of blue, green, red and 1 by which some colours become others. Dark and bright count alike."""
    light = grey(wanted[None])[0]
    counts, ends = np.histogram(light, 24)
    rare = 1 / np.maximum(counts[np.clip(np.digitize(light, ends[1:-1]), 0, 23)], len(light) * 0.004)
    weight = np.sqrt(rare / rare.mean()).astype(np.float32)[:, None]
    some = np.s_[:: max(1, len(light) // 160000)]
    given = np.concatenate([given, np.ones((len(given), 1), np.float32)], 1)
    given, wanted = (given * weight)[some], (wanted * weight)[some]
    # Held near to no mixing at all where the measured colours do not decide it.
    tie = np.sqrt(len(given) * 2e-4)
    given, wanted = np.concatenate([given, tie * np.eye(4)]), np.concatenate([wanted, tie * np.eye(4, 3)])
    return np.linalg.lstsq(given, wanted, rcond=None)[0].astype(np.float32)


def toned(old: np.ndarray, new: np.ndarray, same: np.ndarray) -> np.ndarray:
    """Gives a take the light and the colours of the painting, measured where both show the same: first by one mixing of
    the channels, then by what differs slowly from place to place. `toned` in the kit, with which the dragon was made,
    goes by what there is most of. In a repair the darkest and the brightest paint would stay a little off with that."""
    by = mixing(blur(new, 2.2)[same], blur(old, 2.2)[same])
    mixed = np.clip(new @ by[:3] + by[3], 0, 1)
    side = old.shape[0] // 4
    differs, known = resized((old - mixed) * same[..., None], side), resized(same.astype(np.float32), side)
    near, wide = blur(known, 16)[..., None], blur(known, 60)[..., None]
    share = np.clip(near * 4, 0, 1)
    slowly = blur(differs, 16) / (near + 1e-6) * share + blur(differs, 60) / (wide + 1e-6) * (1 - share)
    return np.clip(mixed + cv2.resize(blur(slowly, 5), old.shape[1::-1], interpolation=cv2.INTER_LINEAR), 0, 1)


# ---- Its seam


def fineness(picture: np.ndarray) -> np.ndarray:
    light = grey(picture)
    return blur(np.abs(light - blur(light, 1.6)), 16)


def laid(old: np.ndarray, new: np.ndarray, limit: np.ndarray, band: float, softly: float, beyond: float) -> np.ndarray:
    """Joins what is new within a limit. The seam finds its way in a band inside of that. Where the old picture is
    softer, new detail gives way to it over some pixels more, and the tone may change some pixels beyond the paint."""
    inside = depth(limit)
    # What is narrower than the band is new almost to its edges.
    core = limit & (inside > np.minimum(band, 0.4 * grown(inside, band) + 0.6))
    chosen = seam(old, new, core, ~limit, min(700, old.shape[0])) > 0.5
    softer = blur(np.clip(1.15 - 1.25 * fineness(old) / (fineness(new) + 1e-4), 0, 1), 10)
    inside = depth(chosen)
    reach = np.minimum(3 + softer * softly, inside + depth(~core))
    share = np.maximum(eased(inside / np.maximum(reach, 1e-3)) * chosen, core)
    out = blended(old, new, share, 5, 0.9)
    far = eased((depth(share < 0.002) - 2) / beyond)[..., None]
    return out * (1 - far) + old * far
