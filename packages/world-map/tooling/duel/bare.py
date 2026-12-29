"""The ground under the eight swords of the duel, which shows as long as they are in the air.

    uv run python -m duel.bare

Nano Banana painted the field once more without them. Only where one stood its paint is taken, in the tones of the map.
`BARE` in `src/ui/art/duel.ts` says how the eight pieces lie on the sheet, which goes to `.daoyuan/world-map/duel`.
"""

import cv2
import numpy as np

from duel.arms import DUEL
from duel.guides import FIELD, FIELD_FINE, stood
from kit.chart import chart
from kit.joining import aligned, toned
from kit.paths import MADE, original
from kit.pictures import blur, bytes_of, read

BARE = DUEL["bare"]
FINE = BARE["fine"]


def field() -> tuple[np.ndarray, np.ndarray]:
    """The land as it is, and as the painter gave it back, one over the other."""
    land = np.float32(chart(*FIELD, FIELD_FINE) / 255)
    gone = np.maximum.reduce([stood(name, 0.6, FIELD_FINE, FIELD) for name in BARE["grounds"]]) > 0
    painted = np.float32(read(original("duel/field.avif"))) / 255
    painted = cv2.resize(painted, land.shape[1::-1], interpolation=cv2.INTER_AREA)
    return land, toned(land, np.float32(aligned(land, painted, ~gone)), ~gone)


if __name__ == "__main__":
    _, bare = field()
    wide, high = BARE["size"]
    sheet = np.zeros((high, wide, 4), np.float32)
    west, _, _, north = FIELD
    for name, ground in BARE["grounds"].items():
        left, top = BARE["corners"][name]
        size = round((ground[2] - ground[0]) * FINE), round((ground[3] - ground[1]) * FINE)
        x, y = (ground[0] - west) * FIELD_FINE, (north - ground[3]) * FIELD_FINE
        times = FIELD_FINE / FINE
        box = np.s_[round(y) : round(y + size[1] * times), round(x) : round(x + size[0] * times)]
        cover = blur(np.float32(stood(name, 0.32, FIELD_FINE, FIELD)), 0.16 * FIELD_FINE)
        # Nothing of a neighbour that stays may go with it, and its own rim keeps clear of the border of the piece.
        piece = np.dstack([bare[box], cover[box]])
        sheet[top : top + size[1], left : left + size[0]] = cv2.resize(piece, size, interpolation=cv2.INTER_AREA)
    folder = MADE / "duel"
    folder.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(folder / "bare.png"), bytes_of(sheet))
    print("bare", wide, high)
