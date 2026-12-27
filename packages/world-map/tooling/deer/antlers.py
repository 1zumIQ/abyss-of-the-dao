"""Cut the two trees from the first sleeping painting, retaining colour even under the transparent sky.

uv run deer/antlers.py
"""

import cv2
import numpy as np

from kit.pictures import blur, bytes_of, eased
from originals import painting
from space import ABOVE, MADE, SHEET_HEIGHT, SHEET_WIDTH
from tracing import TRACED, study_mask


def trees():
    old = painting("antlers")
    blue, green, red = (blur(channel, 0.8) for channel in cv2.split(old))
    sky = eased((blue - np.maximum(green * 0.99, red + 0.010) - 0.002) / 0.022)
    sky *= eased((0.34 - np.maximum(green, red)) / 0.06)
    area = np.maximum.reduce([study_mask(tree["outline"], 4) for tree in TRACED["antlers"]])
    cover = (1 - sky) * cv2.resize(area, (SHEET_WIDTH, SHEET_WIDTH), interpolation=cv2.INTER_CUBIC)
    # Discard the isolated patches of mist, retaining the soft fringe on the branches.
    cover = cv2.morphologyEx(cover, cv2.MORPH_OPEN, np.ones((3, 3)))
    _, labels, stats, _ = cv2.connectedComponentsWithStats(np.uint8(cover > 0.5))
    keep = np.isin(labels, 1 + np.flatnonzero(stats[1:, cv2.CC_STAT_AREA] > 500)).astype(np.float32)
    cover *= blur(cv2.dilate(keep, np.ones((5, 5))), 1) > 0.05
    return bytes_of(np.dstack([old, cover]))


def placed(cover, pose):
    """Place the two masks independently about their roots. The standing sheet extends above the original sky."""
    height = SHEET_HEIGHT if pose == "standing" else SHEET_WIDTH
    result = np.zeros((height, SHEET_WIDTH), np.uint8)
    for tree in TRACED["antlers"]:
        x0, y0, x1, y1 = (2 * n for n in tree["box"])
        own = np.zeros_like(cover)
        own[y0:y1, x0:x1] = cover[y0:y1, x0:x1]
        root = np.float64(tree["root"]) * 2
        x, y, scale = tree[pose]
        matrix = cv2.getRotationMatrix2D(tuple(root), tree["tilt"], scale)
        matrix[:, 2] += 2 * np.float64([x, y + (ABOVE if pose == "standing" else 0)]) - root
        layer = cv2.warpAffine(own, matrix, (SHEET_WIDTH, height))
        np.maximum(result, layer, out=result)
    return result


if __name__ == "__main__":
    cut = trees()
    cv2.imwrite(str(MADE / "antlers.png"), cut)
    for pose in ("standing", "resting"):
        cv2.imwrite(str(MADE / f"antlers-{pose}.png"), placed(cut[..., 3], pose))
