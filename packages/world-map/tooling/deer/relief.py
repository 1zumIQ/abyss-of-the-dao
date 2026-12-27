"""Reads the form of the trunk out of its painting: how far each spot of it stands out towards us. After `pieces.py`.

    uv run packages/world-map/tooling/deer/deer.py relief

The great forms come from ridges and furrows that were traced by hand with a height for each, the small ones from the
light of the painting: what is lit stands out. Writes `relief.npy`, in canvas pixels, a number for every fourth of them.
"""

import cv2
import numpy as np
from pieces import SURFACES
from scipy.interpolate import RBFInterpolator
from space import MADE, blur
from tracing import TRACED

STEP = 4


def between_lines(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """A calm surface through all traced lines."""
    places, heights = [], []
    for relief in TRACED["relief"]:
        line = np.array(relief["line"], float)
        for one, other in zip(line, line[1:], strict=False):
            count = max(1, int(np.hypot(*(other - one)) / 34))
            places += [one + (other - one) * share for share in np.linspace(0, 1, count, endpoint=False)]
        places.append(line[-1])
        heights += [relief["stands"]] * (len(places) - len(heights))
    surface = RBFInterpolator(
        np.array(places), np.array(heights, float), kernel="thin_plate_spline", smoothing=6.0, neighbors=60
    )
    return surface(np.stack([x.ravel(), y.ravel()], 1)).reshape(x.shape)


if __name__ == "__main__":
    x0, y0, x1, y1 = SURFACES["trunk"][1]
    great = between_lines(*np.meshgrid(np.arange(x0, x1, STEP) + STEP / 2, np.arange(y0, y1, STEP) + STEP / 2))
    great = np.clip(great, -230, 70)

    paint = cv2.imread(str(MADE / "trunk.png"), cv2.IMREAD_UNCHANGED).astype(np.float32)
    light = cv2.cvtColor(np.uint8(paint[..., :3]), cv2.COLOR_BGR2GRAY).astype(np.float32)
    cover = paint[..., 3] / 255

    def around(sigma: float) -> np.ndarray:
        return blur(light * cover, sigma) / np.maximum(blur(cover, sigma), 0.05)

    small = np.clip(around(7) - around(44), -60, 60) / 60 * 13
    relief = great + cv2.resize(small, great.shape[::-1], interpolation=cv2.INTER_AREA)
    np.save(MADE / "relief.npy", relief.astype(np.float32))
    print(f"it stands out by {relief.max():.0f} pixels and falls back by {-relief.min():.0f}")
