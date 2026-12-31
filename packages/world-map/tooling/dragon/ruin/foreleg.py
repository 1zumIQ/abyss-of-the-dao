"""Buries the hand of the foreleg, of which a whole row of fingers was still to be seen. After `windows.py`.

    uv run dragon/ruin/foreleg.py

Heaps of ash are laid over it by hand, and a painter finishes them. The window was painted twice: the hand is taken from
one painting (`foreleg`), and some rubble that had stayed soft from the other (`rubble`). Writes

  foreleg-before.webp   what the painter is shown
  foreleg.png           the ruin with both of them
"""

import cv2
import numpy as np

from ash import heap, waves
from kit.joining import aligned, blended, toned
from kit.pictures import blur, bytes_of, eased
from stage import FINER, PLACED, RUIN, WINDOWS, depth, spot_of

FORELEG = PLACED["foreleg"]
WEST, NORTH = WINDOWS["foreleg"][:2]
# As it is shown.
SHOWN = 2600, 1560


def heaps(shape: tuple[int, int]) -> np.ndarray:
    """How much of each pixel of the window they cover."""
    y, x = np.mgrid[0 : shape[0], 0 : shape[1]].astype(np.float32) / FINER
    uneven = waves((shape[0] // 4, shape[1] // 4), ((22, 0.5), (7, 0.25)))
    uneven = cv2.resize(uneven, shape[::-1], interpolation=cv2.INTER_CUBIC)
    covers = [heap(x + WEST, y + NORTH, told, uneven, 0.66, 0.34) for told in FORELEG["heaps"]]
    return np.max(covers, 0).astype(np.float32)


def buried(window: np.ndarray, lies: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The window with ash of the dune beside it, lit from the upper left, and how much of it that covers."""
    x0, y0, x1, y1 = FORELEG["ash"]
    beside = np.s_[int((y0 - NORTH) * FINER) : int((y1 - NORTH) * FINER)]
    beside = beside, np.s_[int((x0 - WEST) * FINER) : int((x1 - WEST) * FINER)]
    dune = blur(window[beside], 3)
    tone = dune.reshape(-1, 3).mean(0)
    grain = cv2.resize(dune, lies.shape[::-1], interpolation=cv2.INTER_CUBIC) - tone
    height = blur(lies, 14)
    slope = np.roll(height, (-22, -26), (0, 1)) - np.roll(height, (22, 26), (0, 1))
    light = np.clip(slope * -0.75, -0.42, 0.30)[..., None]
    ash = np.clip((tone * 0.92 + blur(grain, 6) * 0.5) * (1 + light), 0, 1)
    covers = blur(lies, 2.5)
    return window * (1 - covers[..., None]) + ash * covers[..., None], covers


if __name__ == "__main__":
    picture = cv2.imread(str(RUIN.made / "windows.png"))
    spot = spot_of(WINDOWS["foreleg"])
    window = picture[spot].astype(np.float32) / 255
    shape = window.shape[:2]
    before, covers = buried(window, heaps(shape))
    RUIN.show("foreleg", bytes_of(cv2.resize(before, SHOWN, interpolation=cv2.INTER_CUBIC)))
    shown, covers = RUIN.shown("foreleg"), cv2.resize(covers, SHOWN)
    # Nothing of it may reach the lower rim of the window.
    above = eased((shape[0] - np.arange(shape[0])[:, None]) / (5 * FINER))
    for name, outline in FORELEG["taken"].items():
        painted = aligned(shown, RUIN.painting(name), covers < 0.05)
        painted = cv2.resize(painted, SHOWN, interpolation=cv2.INTER_AREA)
        same = (covers < 0.02) & (np.abs(blur(shown, 6) - blur(painted, 6)).max(2) < 0.05)
        painted = cv2.resize(toned(shown, painted, same), shape[::-1], interpolation=cv2.INTER_AREA)
        edge = depth((np.array(outline) - [WEST, NORTH]) * FINER, shape) / (FORELEG["soft"][name] * FINER)
        share = eased(edge) * above
        window = blended(window, painted, share, levels=6, soft=2.5)
    picture[spot] = bytes_of(window)
    cv2.imwrite(str(RUIN.made / "foreleg.png"), picture)
    print("the hand is buried")
