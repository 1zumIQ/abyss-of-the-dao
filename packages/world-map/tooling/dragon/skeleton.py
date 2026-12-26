"""The skeleton of the dragon of 南离火洲 as geometry: the plain model over which its ruin was painted, and the shape by
which the light programs tell where its body lies.

Points are pixels of the stage, the piece of the map on which all of it lies: 2048 across, its north-west corner at WEST
and NORTH, PIXELS a map unit. A third number is how thick the bone is there."""

import cv2
import numpy as np

WEST, NORTH = -1250.0, -2450.0
PIXELS = 0.8192
WIDTH, HEIGHT = 2048, 1229
# fmt: off
# From the tip of the tail, which curls round the great volcano from behind, over the bend to the skull.
SPINE = [
    (168, 716, 3), (206, 690, 6), (222, 640, 9), (204, 582, 12), (164, 530, 15), (136, 470, 18), (138, 402, 21),
    (174, 340, 24), (238, 296, 27), (320, 270, 30), (412, 258, 32), (510, 254, 34), (606, 258, 36), (696, 268, 39),
    (764, 279, 42), (826, 294, 47), (884, 314, 52), (934, 340, 57), (972, 372, 60), (978, 408, 60), (944, 434, 60),
    (918, 466, 58), (926, 504, 58), (956, 532, 58), (1000, 556, 58), (1048, 580, 57), (1096, 604, 56), (1144, 630, 55),
    (1190, 656, 54), (1236, 676, 54), (1290, 690, 60), (1350, 697, 58), (1410, 707, 60), (1470, 727, 62),
    (1530, 754, 64), (1580, 783, 62), (1628, 814, 56),
]
# On the near side, from the spine down to the ground, and the few that show behind the bend.
RIBS = [
    [(906, 452), (852, 462), (812, 516), (804, 588), (830, 648)],
    [(912, 474), (862, 486), (832, 536), (822, 594), (850, 660)],
    [(926, 510), (882, 524), (852, 566), (848, 618), (884, 676)],
    [(944, 532), (902, 556), (874, 606), (880, 652), (912, 690)],
    [(962, 548), (920, 580), (900, 628), (910, 676), (944, 706)],
    [(988, 560), (952, 594), (938, 642), (954, 692), (984, 722)],
    [(1016, 574), (992, 612), (984, 658), (1000, 704), (1026, 736)],
    [(1046, 588), (1042, 632), (1044, 676), (1054, 712), (1068, 744)],
    [(1076, 602), (1092, 644), (1096, 688), (1092, 724), (1082, 752)],
    [(1106, 618), (1130, 658), (1136, 700), (1130, 734), (1112, 760)],
    [(1138, 634), (1164, 672), (1170, 710), (1162, 744), (1142, 768)],
    [(1168, 650), (1192, 684), (1198, 718), (1188, 752), (1168, 776)],
    [(1198, 664), (1220, 698), (1224, 730), (1214, 760), (1196, 782)],
    [(1226, 676), (1244, 708), (1246, 738), (1238, 764)],
]
RIBS_BEHIND = [
    [(986, 392), (1026, 414), (1044, 452), (1038, 498), (1018, 536)],
    [(970, 424), (1000, 446), (1012, 484), (1006, 522), (990, 548)],
]
FORELEG = [
    [
        (1300, 704, 66), (1312, 738, 52), (1296, 768, 38), (1272, 796, 32), (1296, 806, 34), (1330, 806, 30),
        (1356, 812, 30),
    ],
    [(1356, 812, 20), (1376, 838, 15), (1380, 864, 4)],
    [(1356, 810, 20), (1392, 826, 15), (1416, 856, 4)],
    [(1354, 806, 20), (1398, 808, 14), (1436, 836, 4)],
]
HINDLEG = [
    [(800, 300, 42), (780, 326, 34), (752, 346, 26), (738, 362, 22), (764, 368, 24), (792, 372, 22)],
    [(792, 372, 14), (806, 392, 11), (806, 410, 3)],
    [(792, 371, 14), (822, 384, 10), (838, 404, 3)],
    [(790, 368, 14), (826, 370, 10), (850, 386, 3)],
]
FAR_ANTLER = [
    [
        (1668, 790, 30), (1632, 742, 27), (1590, 700, 23), (1542, 656, 19), (1512, 612, 16), (1491, 566, 12),
        (1486, 540, 9), (1498, 516, 3),
    ],
    [(1524, 632, 13), (1537, 604, 9), (1532, 578, 3)],
    [(1534, 644, 11), (1500, 628, 8), (1474, 602, 3)],
]
NEAR_ANTLER = [
    [
        (1736, 796, 36), (1716, 752, 32), (1690, 710, 28), (1654, 674, 25), (1616, 646, 22), (1596, 612, 17),
        (1576, 578, 13), (1546, 546, 4),
    ],
    [(1620, 652, 15), (1584, 644, 11), (1562, 626, 7), (1558, 612, 3)],
    [(1656, 676, 14), (1658, 646, 9), (1648, 618, 3)],
    [(1692, 708, 15), (1694, 678, 10), (1674, 636, 3)],
    [(1598, 612, 11), (1606, 576, 8), (1598, 538, 3)],
    [(1578, 580, 10), (1576, 546, 7), (1572, 516, 3)],
]
SKULL = [
    (1604, 800), (1618, 772), (1650, 756), (1696, 772), (1736, 788), (1762, 808), (1776, 842), (1794, 864), (1834, 892),
    (1872, 908), (1888, 930), (1888, 952), (1862, 950), (1826, 944), (1788, 928), (1748, 902), (1716, 888), (1690, 880),
    (1662, 860), (1612, 842),
]
JAW = [
    (1616, 838), (1648, 862), (1652, 896), (1636, 906), (1664, 926), (1722, 946), (1782, 978), (1812, 992), (1842, 994),
    (1852, 980), (1834, 974), (1804, 960), (1768, 938), (1730, 916), (1702, 898), (1684, 872), (1656, 850),
]
CHEEK = [(1690, 812), (1740, 836), (1776, 868), (1840, 906)]
TEETH = [
    [(1748, 902), (1752, 922)], [(1772, 914), (1774, 936)], [(1796, 928), (1796, 952)], [(1818, 938), (1814, 966)],
    [(1846, 946), (1846, 966)], [(1870, 950), (1872, 968)], [(1734, 918), (1732, 902)], [(1760, 934), (1762, 916)],
    [(1790, 952), (1794, 934)], [(1820, 966), (1826, 948)], [(1840, 974), (1848, 956)],
]
# fmt: on
# Its middle, half its width and height, and its turn in degrees.
EYE = (1712, 848), (24, 13), 35

BONE, SHADED, RIM = (196, 184, 166), (116, 106, 98), (58, 50, 48)


def smooth_line(points: list, steps: int = 16) -> np.ndarray:
    """A curve through all points (Catmull and Rom)."""
    p = np.float64(points)
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    curve = []
    for a, b, c, d in zip(q, q[1:], q[2:], q[3:], strict=False):
        for t in np.linspace(0, 1, steps, endpoint=False):
            curve.append(
                0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3)
            )
    return np.vstack([*curve, p[-1:]])


def vertebrae(share: float) -> tuple[np.ndarray, np.ndarray]:
    """Places along the spine that are this share of its thickness apart, and the direction at each."""
    line = smooth_line(SPINE)
    along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line[:, :2], axis=0).T))])
    at = [0.0]
    while at[-1] < along[-1]:
        at.append(at[-1] + share * np.interp(at[-1], along, line[:, 2]))
    at = np.array(at[:-1])
    places = np.stack([np.interp(at, along, line[:, axis]) for axis in range(3)], 1)
    ways = np.stack(
        [np.interp(at + 2, along, line[:, axis]) - np.interp(at - 2, along, line[:, axis]) for axis in (0, 1)], 1
    )
    return places, ways / np.maximum(np.hypot(*ways.T), 1e-6)[:, None]


class Clay:
    """Draws plain bones, lit from the upper left, over a picture of the stage that is `scale` times as large."""

    def __init__(self, picture: np.ndarray, scale: float) -> None:
        self.picture = (np.clip(picture, 0, 1) * 255).astype(np.uint8).copy()
        self.scale = scale

    def pixels(self, points: np.ndarray | list) -> np.ndarray:
        """In sixteenths of a pixel."""
        return np.int32(np.round((np.float64(points)[:, :2] * self.scale - 0.5) * 16))

    def fill(self, points: np.ndarray | list, colour: tuple) -> None:
        cv2.fillPoly(self.picture, [self.pixels(points)], colour[::-1], cv2.LINE_AA, 4)

    def line(self, points: list, colour: tuple, width: float) -> None:
        thick = max(1, round(width * self.scale))
        cv2.polylines(self.picture, [self.pixels(points)], False, colour[::-1], thick, cv2.LINE_AA, 4)

    def bone(self, points: list, light: tuple = BONE, dark: tuple = SHADED) -> None:
        line = smooth_line(points)
        way = np.gradient(line[:, :2], axis=0)
        way /= np.maximum(np.hypot(*way.T), 1e-6)[:, None]
        across = np.stack([-way[:, 1], way[:, 0]], 1)
        half = line[:, 2:3] / 2
        # The side that looks up to the left.
        lit = np.where((across @ np.float64([-0.5, -0.85]))[:, None] > 0, 1, -1)
        for colour, upper, lower, more in ((RIM, 1, 1, 1.4), (dark, 1, 1, 0), (light, 0.75, 0.30, 0)):
            above = line[:, :2] + across * lit * (half * upper + more)
            below = line[:, :2] - across * lit * (half * lower + more)
            self.fill(np.vstack([above, below[::-1]]), colour)

    def oval(self, middle: tuple, half: tuple, turn: float, colour: tuple) -> None:
        at = tuple(round((v * self.scale - 0.5) * 16) for v in middle)
        size = tuple(int(max(1, v * self.scale * 16)) for v in half)
        cv2.ellipse(self.picture, at, size, turn, 0, 360, colour[::-1], -1, cv2.LINE_AA, 4)


def clay(picture: np.ndarray, scale: float) -> np.ndarray:
    """The plain model over a picture of the stage."""
    model = Clay(picture, scale)

    def tapering(points: list, thick: float) -> list:
        return [(x, y, thick * (1 - 0.55 * index / (len(points) - 1))) for index, (x, y) in enumerate(points)]

    for rib in RIBS_BEHIND:
        model.bone(tapering(rib, 13), (150, 138, 124), (92, 84, 78))
    for bone in FAR_ANTLER:
        model.bone(bone)
    places, ways = vertebrae(0.52)
    for (x, y, thick), (dx, dy) in zip(places, ways, strict=True):
        # The spikes of the back, which is the upper side.
        up = np.float64([dy, -dx]) * (1 if -dx < 0.35 else -1)
        foot, along = np.float64([x, y]) + up * thick * 0.34, np.float64([dx, dy]) * thick * 0.15
        tip = np.float64([x, y]) + up * thick * 1.02 + np.float64([-dx, -dy]) * thick * 0.42
        model.fill([foot - along * 1.3, tip, foot + along * 1.3], RIM)
        model.fill([foot - along, tip, foot + along], (186, 174, 156))
    for bone in HINDLEG:
        model.bone(bone)
    for (x, y, thick), (dx, dy) in zip(places, ways, strict=True):
        turn = np.degrees(np.arctan2(dy, dx))
        model.oval((x, y), (thick * 0.285, thick * 0.50), turn, (58, 50, 48))
        model.oval((x, y), (thick * 0.235, thick * 0.45), turn, (134, 122, 112))
        model.oval((x - thick * 0.05, y - thick * 0.10), (thick * 0.17, thick * 0.31), turn, (200, 188, 170))
    for rib in RIBS:
        model.bone(tapering(rib, 15))
    for bone in [*FORELEG, *NEAR_ANTLER]:
        model.bone(bone)
    model.fill(JAW, (150, 138, 122))
    model.line([*JAW, JAW[0]], RIM, 1.6)
    model.fill(SKULL, BONE)
    model.line([*SKULL, SKULL[0]], RIM, 1.8)
    middle, half, turn = EYE
    at, size = (tuple(int(v * scale) for v in pair) for pair in (middle, half))
    cv2.ellipse(model.picture, at, size, turn, 0, 360, (26, 22, 24), -1, cv2.LINE_AA)
    model.line(CHEEK, (120, 110, 100), 2.4)
    for tooth in TEETH:
        model.line(tooth, (214, 204, 186), 3.4)
    return model.picture.astype(np.float32) / 255


def body(grown: int) -> np.ndarray:
    """Where the bones once were, and so many pixels around them."""
    there = (clay(np.zeros((HEIGHT, WIDTH, 3), np.float32), 1).max(2) > 0.02).astype(np.uint8)
    return cv2.dilate(there, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (grown * 2 + 1,) * 2)) > 0
