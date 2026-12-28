"""Lets the ruin sink into ash, dune by dune, by hand. After `design.py`.

    uv run dragon/ruin/bury.py

What a dune covers is gone, and nobody paints it any more. The dunes lie over the first painting of the whole ruin
(`whole`), and what comes of it goes to the painters once more, window by window. Writes

  drift.npy              how much ash lies on each spot of a coarse grid of the stage
  <window>-before.webp   what the painters of `tail`, `bend`, `ribs`, `neck` and `skull` are shown
"""

from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

from ash import Ash, waves
from dragon.skeleton import WIDTH, body
from kit.joining import aligned
from kit.paths import original
from kit.pictures import blur, bytes_of, read
from stage import PLACED, RUIN, WINDOWS

# All of the stage as fine as the painting of the whole, and the coarse grid on which the ash is worked out.
FINE = 5224, 3136
COARSE = FINE[0] // 4, FINE[1] // 4
# The windows as they are shown are so wide.
SHOWN = 2400


def resized(picture: np.ndarray, size: tuple[int, int], how: int = cv2.INTER_CUBIC) -> np.ndarray:
    return cv2.resize(picture, size, interpolation=how)


def laid() -> Ash:
    y, x = np.mgrid[0 : COARSE[1], 0 : COARSE[0]].astype(np.float32) / (FINE[0] / WIDTH / 4)
    uneven = waves(x.shape, ((26, 16), (9, 9), (3.5, 4)))
    ash = Ash(x, y, uneven, of_dunes=0.55, of_heaps=0.012, thins=0.7)
    for dune in PLACED["ash"]["dunes"]:
        ash.dune(dune["crest"], dune["deep"], soft=dune.get("soft", 7), fade=26)
    for heap in PLACED["ash"]["heaps"]:
        ash.heap(heap)
    return ash


def buried(ruin: np.ndarray, land: np.ndarray, ash: Ash) -> np.ndarray:
    """The ash is the ground that was there before, only calmer, and a breath paler on its crests."""
    calm = resized(blur(resized(land, COARSE, cv2.INTER_AREA), 5), FINE) * 0.72 + land * 0.28
    light = resized(ash.crests(2.5, 5), FINE, cv2.INTER_LINEAR)[..., None]
    ground = np.clip(calm * (1 + light * 0.9) + np.float32([0.012, 0.016, 0.02]) * light.clip(0), 0, 1)
    covers = np.clip(resized(blur(ash.lies.astype(np.float32), 1.2), FINE), 0, 1)[..., None]
    return ruin * (1 - covers * 0.96) + ground * covers * 0.96


def underpainting() -> tuple[np.ndarray, Ash]:
    """The whole buried stage, and the heaps that cover it."""
    land = resized(read(original("dragon/land.webp")).astype(np.float32) / 255, FINE)
    ruin = resized(RUIN.painting("whole"), FINE, cv2.INTER_AREA)
    unchanged = resized(np.uint8(body(60)), FINE, cv2.INTER_NEAREST) == 0
    ash = laid()
    # Rounded to bytes, as the painters were shown it.
    return bytes_of(buried(aligned(land, ruin, unchanged), land, ash)), ash


if __name__ == "__main__":
    whole, ash = underpainting()
    np.save(RUIN.made / "drift.npy", ash.lies)
    picture = whole.astype(np.float32) / 255

    def show(name: str) -> None:
        x0, y0, x1, y1 = (round(place * FINE[0] / WIDTH) for place in WINDOWS[name])
        larger = SHOWN / (x1 - x0)
        window = cv2.resize(picture[y0:y1, x0:x1], None, fx=larger, fy=larger, interpolation=cv2.INTER_CUBIC)
        RUIN.show(name, bytes_of(window))

    with ThreadPoolExecutor() as pool:
        list(pool.map(show, ("tail", "bend", "ribs", "neck", "skull")))
    print(f"the ash covers {100 * ((ash.lies > 0.5).mean()):.1f} % of the stage")
