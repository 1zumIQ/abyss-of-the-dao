"""Packs two sheets with which the light and all swift things of the duel are painted: burning clouds and dry strokes.

    uv run python -m duel.sky

Nano Banana painted both in white and greys. The clouds stand behind the heap, their light where that of the dusk is.
The strokes lie one under the other in bands of the same height, and the map bends them into ripples and trails. Both go
to `.daoyuan/world-map/duel`; `SKY` and `STROKES` in `src/ui/art/duel.ts` say how large they are.
"""

import cv2
import numpy as np

from duel.arms import DUEL
from kit.paths import MADE, original
from kit.pictures import LUMA, blur, bytes_of, read

# So much of a band stays black above and below its stroke, so that none bleeds into the next where it is drawn small.
RIM = 0.09


def greys(name: str) -> np.ndarray:
    return np.float32(read(original(f"duel/{name}.avif")))[..., :3] @ LUMA / 255


def clouds() -> np.ndarray:
    paint = cv2.resize(greys("clouds"), DUEL["sky"]["size"], interpolation=cv2.INTER_AREA)
    low, high = np.percentile(paint, (1, 99.5))
    return np.clip((paint - low) / (high - low), 0, 1)


def strokes() -> np.ndarray:
    """Every stroke fills its band to a thin black rim, begins at the left where the brush is full and runs dry."""
    (wide, high), bands = DUEL["strokes"]["size"], DUEL["strokes"]["bands"]
    paint = greys("strokes")
    rough, band = len(paint) / bands, high // bands
    sheet = np.zeros((high, wide), np.float32)
    for row in range(bands):
        piece = paint[int(row * rough) : int((row + 1) * rough)]
        # The painter kept only about to the bands, so each is cut to where its own paint lies.
        across = np.flatnonzero(blur(piece.mean(1)[None], 2)[0] > 0.16 * piece.mean(1).max())
        along = np.flatnonzero(piece.max(0) > 0.35)
        piece = piece[across[0] : across[-1] + 1, along[0] : along[-1] + 1]
        rim = round(band * RIM)
        inner = cv2.resize(piece, (wide, band - 2 * rim), interpolation=cv2.INTER_AREA)
        sheet[row * band + rim : (row + 1) * band - rim] = np.clip(inner / np.percentile(inner, 99.5), 0, 1)
    return sheet


if __name__ == "__main__":
    folder = MADE / "duel"
    folder.mkdir(parents=True, exist_ok=True)
    for name, sheet in {"clouds": clouds(), "strokes": strokes()}.items():
        cv2.imwrite(str(folder / f"{name}.png"), bytes_of(sheet))
        print(name, *sheet.shape[::-1])
