"""Find the figures on a transparent pose sheet before choosing the cuts and placing each ankle in traced.ts."""

import sys
from pathlib import Path

import cv2
import numpy as np

from kit.paths import MADE, original
from kit.pictures import keep, read

out = MADE / "fox"
for name in sys.argv[1:] or ["turns", "bows"]:
    source = Path(name) if Path(name).suffix else original(f"fox/{name}.webp")
    paint = read(source)
    alpha = paint[..., 3]
    # Keep the wisps off the measurements and ignore the loose specks between drawings.
    _, _, boxes, _ = cv2.connectedComponentsWithStats(np.uint8(alpha >= 98), connectivity=4)
    opacity = alpha[..., None].astype(np.float32) / 255
    guide = np.uint8(paint[..., :3] * opacity + (1 - opacity) * 48)
    print(f"{source.name}  left top right bottom")
    for x, y, width, height, area in boxes[1:]:
        if area > 320:
            print(x, y, x + width, y + height)
            cv2.rectangle(guide, (x, y), (x + width - 1, y + height - 1), (126, 214, 255))
    keep(guide, out / f"{source.stem}-cuts.webp")
