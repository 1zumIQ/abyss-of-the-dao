"""Says when each spot of the land changes as the outer ice falls. After `films.py`.

    uv run army/times.py [FOLDER]

Where a block stood the wall lies bare as soon as that goes, and everything else changes only while snow hides it.
Writes `army-times.webp` into the package's own art, or into another folder. `TIMES` in the map's `art/lands.ts` says
what its numbers mean.
"""

import cv2
import numpy as np
from PIL import Image

from blocks import Blocks
from kit.facts import facts
from kit.paths import art_folder, made
from map.changed import Changed
from space import FILM, FILMED, MADE, TIMES, TOLD, View

# Pixels of a map unit.
SCALE = 4.0
LAST, NEVER = facts()["times"]["last"], facts()["times"]["never"]
# The map begins to change a spot so many seconds before the time that is written here.
BEGINS_BEFORE = 0.032 * TIMES["hidden"]
# Snow hides a spot when no more than this shows of it.
HIDDEN = 0.985


if __name__ == "__main__":
    view = View(*TOLD["bared"], SCALE)
    since = Blocks(view).since + BEGINS_BEFORE
    # When snow hides each spot for the first time, so that it stays hidden until it has changed.
    covers = np.load(made(MADE / "fall/covers.npy", "army/make.sh fall")).astype(np.float32) / 255
    fine = covers.shape[2] / (FILM[2] - FILM[0])
    x, y = view.places
    spot = np.float32((x - FILM[0]) * fine - 0.5), np.float32((FILM[3] - y) * fine - 0.5)
    hidden, frames = (
        np.full(view.shape, np.inf, np.float32),
        int((TIMES["hidden"] - FILMED[0]) * facts()["framesASecond"]),
    )
    long = round(BEGINS_BEFORE * facts()["framesASecond"])
    lasting = np.stack([covers[k : k + long + 1].min(0) for k in range(frames + 1)])
    for frame in range(frames, 0, -1):
        there = cv2.remap(lasting[frame], *spot, cv2.INTER_LINEAR) > HIDDEN
        hidden[there] = FILMED[0] + frame / facts()["framesASecond"] + BEGINS_BEFORE
    land = Changed.of("army")
    new = land.piece(land.west, land.north, max(view.size), SCALE, "changed-mask")[: view.height, : view.width] > 1
    when = np.where(since < 90, since, np.minimum(hidden, TIMES["hidden"]))
    late = new & (since > 90) & ~np.isfinite(hidden)
    share = np.clip(when / TIMES["hidden"], 0, 1) * LAST
    picture = np.where(new | (since < 90), np.uint8(np.round(share)), NEVER).astype(np.uint8)
    path = art_folder("wonders") / "army-times.webp"
    Image.fromarray(picture).save(path, lossless=True, quality=100, method=6)
    print(f"{path.name}: {view.width} x {view.height}, {path.stat().st_size // 1024} KB")
    print(f"{100 * late.mean():.1f} % of it is new and never quite hidden, and changes last of all")
