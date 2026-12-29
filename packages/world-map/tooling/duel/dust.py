"""Lays the painted forms of thrown-up dust on one sheet in greys: bursts, jets of sand and pieces of a rolling front.

    uv run python -m duel.dust

Nano Banana painted them white on black, lit from above and a little from behind. The map gives them their colour and
wears them away, so all that counts of the paint is how light it is. `DUST` in `src/ui/art/duel.ts` says how the sheet,
which goes to `.daoyuan/world-map/duel`, is divided.
"""

import cv2
import numpy as np

from duel.arms import DUEL
from kit.paths import MADE, original
from kit.pictures import LUMA, bytes_of, read

DUST = DUEL["dust"]
# Around each of them on the painting: west, east and where its foot stands, in rows that begin with these lines.
FORMS = [
    (100, [(8, 480, 402), (534, 972, 402), (976, 1536, 402), (1544, 2032, 402)]),
    (440, [(36, 470, 1016), (560, 990, 1016), (1150, 1420, 1016), (1540, 2020, 1016)]),
    (1190, [(8, 516, 1399), (516, 1012, 1400), (1012, 1540, 1396), (1540, 2040, 1399)]),
]
# How much smaller they lie on the sheet, and how light the lightest paint is.
SMALLER, WHITE = 0.72, 0.78

if __name__ == "__main__":
    paint = np.float32(read(original("duel/dust.avif")))[..., :3] @ LUMA / 255
    wide, high = DUST["size"]
    across = wide // 4
    sheet = np.zeros((high, wide), np.float32)
    top = 0
    for (first, forms), row in zip(FORMS, DUST["rows"], strict=True):
        for column, (west, east, foot) in enumerate(forms):
            middle = across * (column + 0.5) - (west + east) / 2 * SMALLER
            place = np.float32([[SMALLER, 0, middle], [0, SMALLER, top + row - 4 - foot * SMALLER]])
            alone = np.zeros_like(paint)
            alone[first : foot + 6, west:east] = paint[first : foot + 6, west:east]
            laid = cv2.warpAffine(alone, place, (wide, high), flags=cv2.INTER_AREA)
            box = np.s_[top : top + row, across * column : across * (column + 1)]
            sheet[box] = laid[box]
        top += row
    folder = MADE / "duel"
    folder.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(folder / "dust.png"), bytes_of(np.clip(sheet / WHITE, 0, 1)))
    print("dust", wide, high)
