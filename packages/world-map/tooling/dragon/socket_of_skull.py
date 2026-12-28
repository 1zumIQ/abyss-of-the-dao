"""Where the skull lies, and where its fire shows. The outlines were traced by hand on the painting of the ruin."""

import cv2
import numpy as np

from kit.facts import facts
from kit.pictures import blur, eased

# The piece of the map on which they were traced, which is the original `skull`: its north-western corner, its pixels a
# map unit and its size. And the middle of the socket on it.
WEST, NORTH = 615.625, -3333.75
PIXELS = 5.12
WIDTH, HEIGHT = 2400, 1600
SOCKET = (1114, 775)
# fmt: off
# The rim of the near eye.
RIM = [
    (963, 668), (975, 656), (1020, 653), (1060, 653), (1095, 651), (1110, 664), (1135, 678), (1165, 690), (1190, 705),
    (1212, 720), (1235, 732), (1262, 748), (1290, 765), (1320, 778), (1345, 785), (1372, 800), (1384, 825), (1388, 848),
    (1370, 862), (1345, 860), (1320, 848), (1300, 853), (1280, 850), (1262, 840), (1250, 836), (1240, 850), (1228, 862),
    (1215, 870), (1190, 878), (1160, 885), (1130, 880), (1110, 874), (1095, 861), (1080, 848), (1060, 838), (1045, 822),
    (1030, 803), (1010, 780), (990, 757), (973, 738), (966, 710),
]
# The ridge of the brow, from right to left. Fire shows above it.
CREST = [
    (1400, 752), (1384, 738), (1340, 700), (1300, 664), (1250, 630), (1200, 600), (1150, 576), (1090, 560), (1000, 548),
    (900, 520), (700, 470), (0, 300),
]
# The outline of the skull towards the far eye, from the bottom to the top. Fire behind it shows to its right.
FAR_SIDE = [
    (1590, 800), (1560, 760), (1549, 700), (1536, 652), (1512, 612), (1480, 585), (1440, 560), (1390, 520), (1340, 470),
    (1300, 440), (1290, 430),
]
# fmt: on


def covers(name: str, lower_left: tuple[float, float], upper_right: tuple[float, float]) -> None:
    """Makes sure that the map lays a sheet on the ground that it shows. Its corners are told as spots of that piece."""
    corners = [(WEST + x / PIXELS, NORTH - y / PIXELS) for x, y in (lower_left, upper_right)]
    ground = [round(float(border), 2) for corner in corners for border in corner]
    known = facts()["dragon"][name]
    if ground != known:
        raise SystemExit(
            f"This sheet shows the ground {ground}, and the map lays it on {known}: write the first as `{name}` into "
            "`DRAGON` in src/ui/art/dragon.ts, and run this once more"
        )


def where_fire_shows() -> tuple[np.ndarray, np.ndarray]:
    """For the fire in front, in the bowl of the eye and above the brow, and for the one behind the skull: from 0 to 1.
    The plate of bone between the bowl and the ridge stays clear, and that alone gives the skull its depth."""
    y, x = np.mgrid[0:HEIGHT, 0:WIDTH].astype(np.float32)
    bowl = blur(cv2.fillPoly(np.zeros((HEIGHT, WIDTH), np.float32), [np.int32(RIM)], 1.0), 2.2)

    crest = np.float32(CREST[::-1])
    above = eased((np.interp(x[0], crest[:, 0], crest[:, 1])[None] - y) / 34 + 0.15) * np.clip((1408 - x) / 20, 0, 1)

    side = np.float32(FAR_SIDE[::-1])
    edge = np.interp(y[:, 0], side[:, 1], side[:, 0], left=1290, right=1700)[:, None]
    beyond = np.clip((x - edge) / 9 + 0.5, 0, 1) * np.clip((790 - y) / 30, 0, 1)
    return np.maximum(bowl, above), beyond
