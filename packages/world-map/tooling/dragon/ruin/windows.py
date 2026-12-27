"""Lays the five painted windows of the ruin into the land. After `bury.py`.

    uv run dragon/ruin/windows.py

Nano Banana leaves everything where it is to a fifth of a pixel, so one scale and one shift for each window are enough.
Only the ruin, its dunes and a little ground around them are taken over. Writes, on the pixels of the piece,

  windows.png   the land with the ruin, in the light of the map
  reach.png     how much of what is new shows on each spot
"""

import cv2
import numpy as np

from kit.joining import aligned, blended, seam
from kit.pictures import blur, bytes_of, disc, eased, grey
from stage import FINER, RUIN, WINDOWS, from_stage, on_piece, on_stage

# In this order they are laid, each over those before it.
ORDER = ("tail", "bend", "ribs", "neck", "skull")
SIZE = RUIN.width, RUIN.height
# The tone of the ground is measured on pixels so many times as large.
COARSER = 8


def reach_of(bones: np.ndarray) -> np.ndarray:
    """How much of each pixel of the stage may be new: the ruin, its dunes and the ground close to both."""
    drift = on_stage(np.load(RUIN.made / "drift.npy"))
    near = cv2.dilate(np.uint8((bones > 0.25) | (drift > 0.30)), disc(25))
    inside = cv2.distanceTransform(near, cv2.DIST_L2, 5)
    return eased(blur(eased(inside / 22), 4) * 1.15 - 0.05)


def lay(name: str, picture: np.ndarray, reach: np.ndarray, reach_there: np.ndarray) -> None:
    """Lays a window into the picture of the piece, along the least visible way."""
    x0, y0, x1, y1 = WINDOWS[name]
    shown, painted = RUIN.shown(name), RUIN.painting(name)
    unchanged = cv2.resize(reach[y0:y1, x0:x1], shown.shape[1::-1]) < 0.1
    painted = aligned(shown, painted, unchanged)
    corner, end = on_piece(x0, y0), on_piece(x1, y1)
    finer = painted.shape[1] / (end[0] - corner[0]), painted.shape[0] / (end[1] - corner[1])
    spot, new = RUIN.drawn_on(painted, corner, end, finer)
    old, new = picture[spot].astype(np.float32) / 255, np.clip(new, 0, 1)
    height, width = new.shape[:2]
    y, x = np.mgrid[0:height, 0:width].astype(np.float32)
    rim = np.minimum.reduce([x, y, width - 1 - x, height - 1 - y]) / FINER
    share = np.clip(blur(seam(old, new, rim > 44, rim < 10, 600), 7), 0, 1) * reach_there[spot]
    picture[spot] = bytes_of(blended(old, new, share, levels=6, soft=2.5))


def in_tone(picture: np.ndarray, land: np.ndarray, bones: np.ndarray, reach: np.ndarray) -> np.ndarray:
    """The dunes are ash of this land and no sand, so most of their broad tone goes back to that of the ground that was
    there. Bones keep their own."""

    def smaller(values: np.ndarray) -> np.ndarray:
        size = SIZE[0] // COARSER, SIZE[1] // COARSER
        return cv2.resize(values, size, interpolation=cv2.INTER_AREA)

    was, now = smaller(land), smaller(picture)
    light = grey(now)
    pale = eased((light - grey(blur(now, 14)) - 0.02) / 0.07)
    painted = smaller(from_stage(bones > 0.6)) * eased((light - 0.20) / 0.12)
    bone = np.clip(blur(np.maximum(pale, painted), 1.5) * 1.3, 0, 1)
    ash = 1 - bone
    differs = blur(was * ash[..., None], 11) - blur(now * ash[..., None], 11)
    differs = differs / (blur(ash, 11)[..., None] + 0.08) * (0.62 * (1 - bone * 0.75))[..., None]
    return np.clip(picture + cv2.resize(differs, SIZE) * reach[..., None], 0, 1)


if __name__ == "__main__":
    bones = np.load(RUIN.made / "bones.npz")["bones"]
    reach = reach_of(bones)
    reach_there = from_stage(reach)
    picture = bytes_of(RUIN.was)
    for name in ORDER:
        lay(name, picture, reach, reach_there)
        print(f"{name} is laid", flush=True)
    picture = in_tone(picture.astype(np.float32) / 255, RUIN.was, bones, reach_there)
    picture = np.where((reach_there > 0.002)[..., None], picture, RUIN.was)
    cv2.imwrite(str(RUIN.made / "windows.png"), bytes_of(picture))
    cv2.imwrite(str(RUIN.made / "reach.png"), bytes_of(reach_there))
