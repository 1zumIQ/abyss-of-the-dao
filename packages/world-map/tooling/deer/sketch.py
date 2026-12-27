"""The first hand-painted study of the risen deer. Draw each ridge, bough and veil on its original ground.

uv run deer/sketch.py
"""

import cv2
import numpy as np

from kit.paths import original
from kit.pictures import blur, bytes_of, eased, read
from originals import painting
from space import CANVAS_WIDTH as N
from space import MADE
from tracing import TRACED, drawn, smooth_outline

F = np.float32
Y, X = np.mgrid[0:N, 0:N].astype(F)


def soften(picture, width):
    """A zero-width shadow leaves the brush edge sharp."""
    return blur(picture, width) if width > 0.05 else picture


def curve(pts, n=14, closed=False):
    """At each end of an open stroke, ease into a half-length tangent."""
    if closed:
        return smooth_outline(pts, n)
    p = np.float64([q[:2] for q in pts])
    m = len(p)
    if m < 3:
        return np.linspace(p[0], p[-1], n + 1)
    out = []
    for i in range(m - 1):
        a, b, c, d = [p[min(max(i + k, 0), m - 1)] for k in (-1, 0, 1, 2)]
        t = np.linspace(0, 1, n, endpoint=False)[:, None]
        ab, bc, cd = [max(np.linalg.norm(v) ** 0.5, 1e-6) for v in (b - a, c - b, d - c)]
        m1 = (c - b + bc * ((b - a) / ab - (c - a) / (ab + bc))) if np.any(b != a) else (c - b) * 0.5
        m2 = (c - b + bc * ((d - c) / cd - (d - b) / (bc + cd))) if np.any(d != c) else (c - b) * 0.5
        out.append(
            (2 * t**3 - 3 * t**2 + 1) * b + (t**3 - 2 * t**2 + t) * m1 + (-2 * t**3 + 3 * t**2) * c + (t**3 - t**2) * m2
        )
    return np.vstack([*out, p[-1:]])


def fill(poly, soft=0.0):
    m = drawn((N * 2, N * 2), np.float64(poly) * 2 + 0.5)
    mask = cv2.resize(m, (N, N), interpolation=cv2.INTER_AREA).astype(F) / 255
    return soften(mask, soft)


def shape(pts, soft=0.0, n=14):
    return fill(curve(pts, n, True), soft)


def tube(pts, wide, n=16):
    """The outline, centre, half widths and normals of a tapering brush stroke."""
    c = curve(pts, n)
    w = np.interp(np.linspace(0, len(pts) - 1, len(c)), range(len(wide)), wide) / 2
    d = np.gradient(c, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
    s = np.stack([d[:, 1], -d[:, 0]], 1)
    poly = np.vstack([c + s * w[:, None], (c - s * w[:, None])[::-1]])
    return poly, c, w, s


def across(c, w, s, box):
    """For the pixels of a box: across and along, from the nearest spot of the line."""
    x0, y0, x1, y1 = box
    q = np.stack([X[y0:y1, x0:x1], Y[y0:y1, x0:x1]], -1).reshape(-1, 2)
    near = np.zeros(len(q), int)
    best = np.full(len(q), 1e9)
    for i in range(len(c)):
        d = ((q - c[i]) ** 2).sum(1) / max(w[i], 1) ** 0.5
        k = d < best
        best[k] = d[k]
        near[k] = i
    v = ((q - c[near]) * s[near]).sum(1) / np.maximum(w[near], 0.5)
    return v.reshape(y1 - y0, x1 - x0).astype(F), (near / len(c)).reshape(y1 - y0, x1 - x0).astype(F)


def line(pts, wide, n=16):
    return tube(pts, wide, n)[0]


class Board:
    def __init__(self, img):
        self.c = img.astype(F).copy()

    def put(self, m, colour, a=1.0):
        k = (m * a)[..., None]
        self.c = self.c * (1 - k) + np.asarray(colour, F) * k

    def light(self, m, colour, a=1.0):
        k = (m * a)[..., None]
        self.c = 1 - (1 - self.c) * (1 - np.asarray(colour, F) * k)

    def shade(self, m, by, a=1.0):
        k = (m * a)[..., None]
        self.c *= 1 - k * (1 - np.asarray(by, F))

    def stroke(self, pts, wide, colour, a=1.0, soft=0.6):
        self.put(fill(line(pts, wide), soft), colour, a)


def within(img, m, wide=26):
    """The calm colours inside a shape, carried on to its very edge, so that nothing from outside bleeds in."""
    k = np.clip((cv2.erode(m, np.ones((9, 9))) - 0.5) * 2, 0, 1) + 1e-4 * m
    out, have = np.zeros_like(img), np.zeros_like(m)
    for r in (wide * 0.35, wide, wide * 3, wide * 8):
        g = soften(k, r)
        u = np.clip(g * 6, 0, 1) * (1 - have)
        out += soften(img * k[..., None], r) / (g[..., None] + 1e-6) * u[..., None]
        have += u
    return out / np.maximum(have, 1e-4)[..., None]


def rgb(r, g, b):
    return np.float32([b, g, r]) / 255


calm = cv2.resize(read(original("deer/studies/crater.webp")), (N, N), interpolation=cv2.INTER_CUBIC).astype(F) / 255
board = Board(calm)
lines = TRACED["sketch"]


def lit(m, dx, dy, r):
    return (
        np.clip(m - np.roll(np.roll(soften(m, r * 0.55), dy, 0), dx, 1), 0, 1) * m
    )  # the edge of a shape that faces the light


PALE, WARM, NIGHT = (
    rgb(196, 190, 176),
    rgb(172, 146, 120),
    rgb(17, 21, 27),
)


# ---- how things are drawn
def ledge(pts, up=16, down=30, a=0.5, wide=2.4, tone=PALE, only=None):
    """Light on the upper edge of a ledge, a dark line beneath it and a soft shadow."""
    c = curve(pts, 16)
    t = np.linspace(0, 1, len(c))
    w = np.sin(np.pi * np.clip(t * 0.96 + 0.02, 0, 1)) ** 0.6
    d = np.gradient(c, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
    n = np.stack([d[:, 1], -d[:, 0]], 1)
    n *= np.where(n[:, 1:] > 0, -1, 1)  # upwards
    top = fill(np.vstack([c, (c + n * (up * w)[:, None])[::-1]]), 1.2)
    sh = fill(np.vstack([c, (c - n * (down * w)[:, None])[::-1]]), 1.0)
    only = 1 if only is None else only
    near = np.clip(1 - soften(1 - fill(np.vstack([c, (c + n * 3)[::-1]])), up * 0.55), 0, 1)
    near = near / max(near.max(), 1e-3)
    board.put(top * np.clip(near * 1.3, 0, 1) * only, tone, a)
    far = np.clip(1 - soften(1 - fill(np.vstack([c, (c - n * 3)[::-1]])), down * 0.5), 0, 1)
    far = far / max(far.max(), 1e-3)
    board.shade(sh * np.clip(far * 1.3, 0, 1) * only, (0.42, 0.40, 0.38), a * 1.25)
    board.put(
        fill(
            line(
                list(map(tuple, c[::6])),
                list(np.interp(np.linspace(0, 1, len(c[::6])), [0, 0.15, 0.6, 1], [0.3, wide, wide * 0.8, 0.2])),
            ),
            0.4,
        )
        * only,
        NIGHT,
        min(1, a * 1.5),
    )


def crack(pts, wide=2.6, a=0.8):
    n = len(pts)
    board.stroke([(x + 1.6, y + 1.6) for x, y in pts], [0.2] + [wide * 0.6] * (n - 2) + [0.2], PALE, a * 0.22, 0.8)
    board.stroke(pts, [0.4] + [wide * (1 - 0.45 * i / n) for i in range(1, n - 1)] + [0.2], NIGHT, a, 0.45)


def limb(pts, wide, tone=1.0):
    """A bough of old bare wood: pale where the light falls on it from the upper left, dark underneath."""
    poly, c, w, s = tube(pts, wide)
    x0, y0 = np.maximum(np.int32(poly.min(0)) - 4, 0)
    x1, y1 = np.minimum(np.int32(poly.max(0)) + 5, N)
    m = fill(poly)
    u, t = across(c, w, s, (x0, y0, x1, y1))
    near = s[np.clip((t * len(c)).astype(int), 0, len(c) - 1)]
    light = np.float32([-0.52, -0.85])
    round_ = np.sqrt(np.clip(1 - u * u, 0, 1))
    k = (near @ light) * u * 0.95 + round_ * 0.34
    v = eased(k * 0.72 + 0.30)[..., None]
    col = (
        rgb(38, 35, 35) * (1 - eased(v * 2.2))
        + rgb(104, 97, 90) * eased(v * 2.2) * (1 - eased(v * 2 - 1))
        + rgb(206, 199, 184) * eased(v * 2 - 1)
    )
    reg = m[y0:y1, x0:x1, None]
    board.c[y0:y1, x0:x1] = board.c[y0:y1, x0:x1] * (1 - reg) + col * tone * reg
    return m


def crown(x, y, rx, ry, tone=1.0):
    """The flat crown of an old juniper: a few pads, one over the other, lit from above."""
    r = np.random.default_rng(int(x * 7 + y))
    pads = [(0, 0, 1, 0.62), (-0.42, 0.26, 0.66, 0.5), (0.44, 0.20, 0.62, 0.46), (0.06, -0.34, 0.60, 0.46)]
    for dx, dy, a, b in sorted(pads, key=lambda q: -q[1]):
        cx, cy = x + dx * rx, y + dy * ry
        th = np.linspace(0, 2 * np.pi, 15)[:-1]
        wob = 1 + 0.13 * np.sin(th * 3 + r.random() * 6) + 0.08 * np.sin(th * 5 + r.random() * 6)
        p = np.stack(
            [cx + np.cos(th) * rx * a * wob, cy + np.sin(th) * ry * b * wob * np.where(np.sin(th) > 0, 0.55, 1.0)], 1
        )
        m = fill(curve(list(map(tuple, p)), 10, True), 0.7)
        g = np.clip((cy + ry * b * 0.45 - Y) / (ry * b * 1.3), 0, 1)
        board.put(m, rgb(20, 31, 30) * tone)
        board.put(m * eased(g * 1.25 - 0.12), rgb(74, 96, 76) * tone, 0.92)
        board.put(np.clip(m - np.roll(np.roll(m, 5, 0), 3, 1), 0, 1), rgb(132, 150, 118) * tone, 0.55)


def ridge(crest, fade, dark, glow, lit_=0.6, depth=900, a=1.0):
    """A ridge as in an ink landscape: its crest stands dark and clear, and its foot is lost in the dust."""
    c = curve(crest, 12)
    m = fill(np.vstack([c, [(c[-1][0], c[-1][1] + depth), (c[0][0], c[0][1] + depth)]]))
    top = np.interp(X[0], c[:, 0], c[:, 1], left=1e5, right=1e5)
    d = Y - top[None]
    k = m * np.clip(1 - d / fade, 0, 1) ** 0.85 * eased((X - c[0][0]) / 60) * eased((c[-1][0] - X) / 60)
    board.put(k, dark, a)
    board.put(k * eased(d / fade * 1.6) * 0.55, glow, 0.5)
    slope = np.gradient(soften(top[None].astype(F), 3)[0])
    face = eased(-slope * 1.4 + 0.12)[None]
    board.put(np.clip(1 - np.abs(d - 3) / 4, 0, 1) * m * face * k**0.3, WARM * 1.25, lit_)
    board.put(m * np.exp(-np.clip(d, 0, 1e4) / 16) * face * k**0.3, WARM, lit_ * 0.5)


def veil(x, y0, y1, n, wide, a, seed=0):
    r = np.random.default_rng(seed + int(x))
    for _ in range(n):
        dx = (r.random() - 0.5) * wide
        end = y1 - (y1 - y0) * r.random() * 0.45
        w = 1.6 + 5 * r.random() ** 2
        k = (
            fill(
                line(
                    [
                        (x + dx, y0),
                        (x + dx + 1.5 * (r.random() - 0.5), (y0 + end) / 2),
                        (x + dx + 3 * (r.random() - 0.5), end),
                    ],
                    [w * 0.7, w, w * 1.9],
                ),
                1.1,
            )
            * np.clip((end - Y) / (end - y0), 0, 1) ** 0.8
        )
        board.light(k, rgb(196, 200, 196), a * (0.45 + 0.55 * r.random()))


# ---- the land as it is, at night, and the calm masses of the crater laid into it
land = painting("studies/forest")
g = land.mean(2, keepdims=True)
land = np.clip((g * 0.35 + land * 0.65) * F([0.80, 0.70, 0.62]) * 0.86, 0, 1)
calm = np.clip(calm * 1.22 + 0.012, 0, 1)
hole = shape(
    [
        (-40, 1010),
        (120, 920),
        (330, 850),
        (560, 800),
        (760, 640),
        (980, 380),
        (1140, 250),
        (1500, 250),
        (1700, 480),
        (1720, 760),
        (1800, 980),
        (1990, 1140),
        (1990, 1330),
        (1960, 1440),
        (1700, 1500),
        (1420, 1560),
        (1100, 1540),
        (840, 1540),
        (560, 1420),
        (250, 1430),
        (-40, 1330),
    ],
    60,
)
board.c = land * (1 - hole[..., None]) + calm * hole[..., None]
glow = within(
    calm,
    shape(
        [
            (480, 1220),
            (700, 1180),
            (900, 1360),
            (1150, 1420),
            (1420, 1330),
            (1760, 1240),
            (1850, 1420),
            (1200, 1500),
            (620, 1330),
        ]
    ),
    60,
)
G1, G2, G3 = rgb(178, 150, 124), rgb(150, 128, 110), rgb(120, 118, 114)
# ---- the crater, from far to near
ridge(
    [(-30, 830), (60, 800), (170, 828), (290, 812), (360, 842), (440, 882), (520, 922), (600, 940)],
    150,
    rgb(56, 62, 66),
    G3,
    0.25,
)
ridge(
    [(1560, 1150), (1640, 1110), (1712, 1076), (1770, 1118), (1826, 1086), (1900, 1150), (1990, 1230)],
    210,
    rgb(48, 52, 56),
    G2,
    0.45,
)
ridge(
    [(-30, 1010), (60, 968), (190, 962), (262, 950), (440, 958), (470, 1010), (560, 1060)],
    210,
    rgb(44, 45, 47),
    G2,
    0.4,
)
ridge(
    [
        (330, 1240),
        (440, 1170),
        (540, 1086),
        (606, 1028),
        (668, 1022),
        (760, 1042),
        (860, 1080),
        (960, 1096),
        (1060, 1088),
        (1110, 1132),
        (1190, 1186),
        (1290, 1200),
    ],
    330,
    rgb(40, 40, 42),
    G1,
    0.75,
)


def slab(top, side, tone=1.0):
    board.put(shape(top + side[::-1], 0, 3), rgb(46, 43, 42) * tone)
    q = fill(np.float64(top))
    board.put(q, rgb(158, 142, 124) * tone)
    board.put(
        q * eased((X - min(p[0] for p in top)) / (max(p[0] for p in top) - min(p[0] for p in top) + 1)),
        rgb(196, 180, 160) * tone,
        0.5,
    )


def plate(a, b, c, d, thick, tone=1.0):
    """A plate of ground with a sunlit face and a broken side lost in dust."""
    low = [(x + thick * 0.10, y + thick) for x, y in (b, c, d)]
    s = fill(np.float64([b, c, d] + low[::-1]))
    k = np.clip(1 - (Y - min(c[1], d[1])) / (thick * 1.35), 0, 1)
    board.put(s * eased(k * 1.5), rgb(42, 40, 41) * tone)
    f = fill(np.float64([a, b, c, d]))
    u = np.clip((X - a[0]) / (c[0] - a[0] + 1), 0, 1)
    board.put(f, rgb(132, 118, 104) * tone)
    board.put(f * u, rgb(190, 174, 154) * tone, 0.75)
    board.stroke([b, c, d], [1, 1.6, 1], NIGHT, 0.7)


plate((258, 948), (300, 964), (440, 940), (396, 922), 150)
plate((742, 1300), (786, 1302), (902, 1250), (886, 1236), 120)
plate((846, 1390), (884, 1392), (1002, 1334), (984, 1318), 110)
ridge(
    [
        (-30, 1290),
        (110, 1238),
        (200, 1252),
        (284, 1228),
        (350, 1262),
        (462, 1204),
        (500, 1262),
        (560, 1318),
        (640, 1344),
        (760, 1384),
        (860, 1440),
    ],
    250,
    rgb(38, 42, 44),
    G2,
    0.6,
)
ridge(
    [(1190, 1512), (1260, 1478), (1330, 1446), (1410, 1402), (1470, 1396), (1560, 1430)], 170, rgb(44, 42, 42), G1, 0.6
)


# ---- the creature
def part(poly, dark):
    m = shape(poly)
    base = within(calm, m, 30)
    board.put(m, base * 0.55 + dark * 0.45)
    return m


m = part(lines["leg"], rgb(50, 50, 54))
board.shade(m * eased(1 - (X - 1448 - (Y - 1230) * 0.42) / 90), (0.45, 0.42, 0.42), 0.9)
board.put(lit(m, -16, 6, 22), rgb(150, 132, 116), 0.55)
top = shape(
    [(1440, 1226), (1482, 1198), (1532, 1180), (1580, 1182), (1604, 1212), (1560, 1222), (1510, 1232), (1462, 1246)]
)
board.put(top * m, rgb(126, 120, 112), 0.75)
crack([(1548, 1232), (1560, 1300), (1588, 1372), (1604, 1440), (1624, 1490)], 3.2)
crack([(1502, 1246), (1520, 1310), (1552, 1392), (1566, 1450)], 2.4, 0.6)
crack([(1604, 1262), (1622, 1330), (1652, 1402)], 2, 0.5)
foot = np.clip((Y - 1420) / 90, 0, 1)
board.put(m * eased(foot), G1 * 0.8, 0.75)
shoulder = part(lines["shoulder"], rgb(44, 45, 49))
neck = part(lines["neck"], rgb(48, 48, 52))
both = np.maximum(shoulder, neck)
right = np.interp(
    Y[:, 0], [500, 590, 668, 742, 818, 880, 930, 1080, 1160], [1330, 1402, 1386, 1366, 1340, 1326, 1350, 1390, 1330]
)
left = np.interp(
    Y[:, 0], [500, 560, 612, 664, 728, 782, 826, 872, 914, 940], [1112, 1092, 1052, 1006, 948, 884, 806, 716, 628, 560]
)
u = np.clip((X - left[:, None]) / (right - left)[:, None], 0, 1)
board.put(neck * eased(1 - u * 5.5), PALE * 0.86, 0.80)
board.put(neck * eased(1 - np.abs(u - 0.30) * 3.4), rgb(104, 100, 96), 0.42)
board.shade(neck * eased((u - 0.46) * 3.2) * eased((1.02 - u) * 7), (0.46, 0.43, 0.42), 0.85)
board.put(neck * np.clip(1 - np.abs(u - 0.985) * 26, 0, 1), rgb(96, 108, 116), 0.35)
board.put(lit(shoulder, -14, -4, 20) * eased((X - 1330) / 60), rgb(150, 132, 116), 0.5)
board.put(lit(shoulder, 0, 14, 26) * eased((X - 1330) / 40), rgb(140, 132, 122), 0.55)
for q, up, dn, a in (
    ([(1246, 520), (1232, 620), (1196, 720), (1120, 800), (1010, 862), (880, 916), (740, 962)], 20, 46, 0.50),
    ([(1300, 610), (1290, 720), (1250, 812), (1170, 884), (1050, 938), (930, 980), (820, 1004)], 24, 56, 0.60),
    ([(1170, 520), (1150, 600), (1096, 690), (1010, 766), (900, 832), (780, 884)], 14, 34, 0.40),
    ([(1330, 860), (1290, 930), (1220, 990), (1130, 1030), (1040, 1044)], 18, 50, 0.42),
):
    ledge(q, up, dn, a, only=neck)
for q, a in (
    ([(1446, 1000), (1420, 1060), (1360, 1110), (1290, 1140)], 0.42),
    ([(1492, 1092), (1462, 1150), (1396, 1192), (1310, 1216)], 0.40),
):
    ledge(q, 16, 44, a, only=shoulder)
crack([(1214, 640), (1206, 740), (1226, 830), (1212, 930), (1236, 1030)], 3.4, 0.8)
crack([(1100, 640), (1086, 716), (1048, 780), (1040, 840)], 2.4, 0.55)
crack([(1396, 960), (1384, 1040), (1404, 1130), (1392, 1220)], 3, 0.7)
crack([(960, 800), (930, 862), (872, 920)], 2.2, 0.5)
board.put(both * eased((Y - 1130) / 190), G1 * 0.62, 0.82)
e = part(lines["ear"], rgb(52, 50, 50))
board.put(
    shape([(1010, 462), (1080, 452), (1140, 462), (1150, 496), (1120, 514), (1060, 500), (1020, 484)], 3),
    rgb(20, 21, 24),
    0.85,
)
ledge([(966, 446), (1006, 437), (1066, 433), (1126, 437), (1158, 450)], 0, 14, 0.4)
board.put(lit(e, 3, 7, 9), PALE, 0.85)
crack([(1000, 440), (1016, 466), (1012, 494)], 2, 0.6)
h = part(lines["headrock"], rgb(60, 58, 58))
board.shade(h * eased((Y - 520 - (X - 1300) * 0.10) / 80), (0.44, 0.42, 0.42), 0.85)
board.put(h * eased(1 - np.abs(Y - 534 - (X - 1400) * 0.10) / 34) * eased((X - 1300) / 50), rgb(122, 116, 108), 0.5)
face = shape([(1566, 512), (1640, 526), (1646, 550), (1640, 590), (1622, 624), (1590, 640), (1560, 628), (1552, 570)])
board.put(face * h, rgb(70, 74, 78), 0.75)
board.put(shape(lines["bridge"]) * h, PALE, 0.92)
board.shade(
    np.clip(np.roll(shape(lines["bridge"], 3), 14, 0) - shape(lines["bridge"]), 0, 1) * h, (0.35, 0.33, 0.32), 0.8
)
y_ = shape(lines["eye"])
board.put(y_, rgb(13, 17, 21))
lake = shape(
    [(1322, 480), (1370, 474), (1430, 478), (1492, 490), (1462, 506), (1410, 513), (1360, 509), (1326, 496)], 0.8
)
board.put(lake, rgb(16, 48, 50))
board.stroke([(1340, 494), (1390, 499), (1450, 495)], [0.3, 1.8, 0.3], rgb(120, 170, 166), 0.7)
board.put(lit(y_, -3, -9, 12), rgb(128, 122, 114), 0.7)
crack([(1552, 508), (1546, 548), (1562, 584), (1552, 628)], 3.4, 0.9)
crack([(1452, 510), (1440, 548), (1450, 592)], 2.4, 0.55)
ledge([(1300, 548), (1370, 566), (1450, 572), (1540, 592)], 8, 22, 0.45, only=h)
t = part(lines["slab"], rgb(24, 34, 28))
board.shade(t * eased((Y - 344 - (X - 1050) * 0.10) / 50), (0.36, 0.34, 0.34), 0.9)
bushes = [
    (1086, 322, 40, 22),
    (1140, 312, 46, 26),
    (1204, 300, 54, 32),
    (1270, 294, 56, 32),
    (1336, 304, 52, 32),
    (1390, 330, 42, 28),
    (1432, 362, 34, 24),
    (1172, 336, 50, 26),
    (1244, 334, 60, 28),
    (1318, 344, 58, 28),
    (1380, 366, 44, 24),
]
for x, y, rx, ry in bushes:
    th = np.linspace(0, 2 * np.pi, 13)[:-1]
    r = np.random.default_rng(int(x + y))
    p = np.stack(
        [x + np.cos(th) * rx * (1 + 0.12 * np.sin(th * 3 + x)), y + np.sin(th) * ry * (1 + 0.12 * np.sin(th * 4 + y))],
        1,
    )
    b = fill(curve(list(map(tuple, p)), 10, True), 0.8)
    board.put(b, rgb(22, 36, 28))
    board.put(b * eased((y + ry * 0.1 - Y) / ry * 0.9 + 0.1), rgb(64, 90, 58), 0.85)
    board.put(np.clip(b - np.roll(np.roll(b, 6, 0), 4, 1), 0, 1), rgb(118, 142, 92), 0.5)
edge = curve(
    [(1062, 372), (1110, 398), (1180, 404), (1240, 402), (1300, 398), (1364, 404), (1420, 418), (1476, 426)], 12
)
board.stroke(list(map(tuple, edge[::8])), [3, 9, 12, 12, 11, 11, 10, 8, 3], rgb(36, 28, 24), 0.95, 1.2)
r = np.random.default_rng(4)
for i in range(15):
    x, y = edge[int((i + 0.5) / 15 * len(edge))]
    end = 18 + 44 * r.random() ** 1.6
    board.stroke(
        [(x, y), (x + 7 * (r.random() - 0.5), y + end * 0.5), (x + 14 * (r.random() - 0.5), y + end)],
        [3.4, 2.0, 0.3],
        rgb(48, 38, 32),
        0.9,
    )
# ---- the antlers
for q, w in (
    ([(1735, 284), (1746, 322), (1743, 392)], [6, 4, 0.6]),
    ([(672, 344), (660, 366), (640, 390), (636, 430), (640, 462)], [18, 11, 7, 5, 0.8]),
    ([(1450, 352), (1476, 318), (1480, 272)], [26, 11, 2]),
    ([(1420, 350), (1430, 314)], [16, 2]),
    ([(1446, 190), (1412, 194)], [12, 1.5]),
    ([(1712, 286), (1720, 254)], [10, 1.5]),
    ([(1584, 172), (1600, 138)], [11, 1.5]),
    ([(516, 250), (496, 222), (512, 190)], [18, 10, 1.5]),
    ([(496, 226), (454, 214)], [10, 1.5]),
    ([(330, 302), (314, 286)], [8, 1]),
    ([(990, 306), (984, 262), (986, 226)], [26, 9, 1.5]),
    ([(914, 212), (888, 196)], [13, 1.5]),
    ([(950, 148), (944, 122)], [8, 1]),
    ([(1588, 268), (1590, 214), (1584, 172), (1562, 138)], [40, 26, 16, 2]),
    (
        [
            (1498, 338),
            (1548, 286),
            (1564, 238),
            (1536, 204),
            (1490, 184),
            (1450, 170),
            (1430, 146),
            (1414, 118),
            (1382, 96),
        ],
        [60, 56, 46, 38, 31, 27, 19, 13, 2],
    ),
    (
        [(1478, 352), (1540, 334), (1600, 318), (1650, 306), (1692, 290), (1730, 276), (1748, 260)],
        [66, 50, 38, 28, 19, 11, 2],
    ),
    ([(1412, 372), (1452, 346), (1500, 322)], [60, 70, 58]),
    ([(976, 318), (944, 286), (924, 242), (915, 206), (926, 166), (956, 140), (982, 108)], [70, 46, 31, 24, 17, 12, 2]),
    ([(702, 236), (660, 214), (612, 206), (566, 212)], [30, 17, 10, 1.5]),
    ([(704, 138), (662, 130), (620, 124), (582, 124)], [26, 17, 11, 2]),
    ([(704, 140), (712, 102), (736, 82), (756, 58), (780, 26)], [26, 17, 12, 8, 1.5]),
    ([(772, 322), (744, 264), (722, 206), (706, 160), (702, 130)], [96, 76, 60, 44, 28]),
    (
        [
            (1130, 352),
            (1000, 340),
            (900, 334),
            (800, 326),
            (720, 320),
            (660, 306),
            (610, 280),
            (560, 259),
            (510, 252),
            (460, 262),
            (420, 280),
            (372, 296),
            (330, 302),
            (300, 322),
            (270, 344),
        ],
        [92, 98, 90, 80, 66, 52, 44, 36, 30, 22, 16, 12, 10, 8, 1.5],
    ),
):
    limb(q, w)
for q in (
    [(1060, 352), (940, 348), (820, 338), (720, 330), (650, 312)],
    [(1020, 326), (900, 318), (790, 312)],
    [(752, 300), (730, 236), (712, 176)],
    [(1536, 270), (1546, 236), (1520, 206), (1470, 184)],
    [(1512, 336), (1580, 322), (1640, 306)],
):
    crack(q, 2.6, 0.5)
for x, y, rx, ry, q in (
    (740, 78, 52, 15, 0.55),
    (606, 96, 92, 30, 1.0),
    (536, 132, 50, 16, 0.9),
    (500, 180, 50, 14, 0.7),
    (412, 196, 72, 26, 1.0),
    (278, 282, 52, 17, 0.85),
    (872, 178, 56, 20, 0.5),
    (982, 104, 66, 20, 0.85),
    (1384, 78, 78, 22, 0.9),
    (1588, 112, 58, 18, 0.6),
    (1738, 240, 62, 19, 0.6),
):
    crown(x, y, rx, ry, q)
limb([(1262, 300), (1264, 268), (1266, 246)], [14, 9, 5], 0.8)
crown(1268, 236, 60, 22, 0.95)
# ---- veils of sand and water, few and thin
for v in (
    (682, 356, 640, 3, 22, 0.30),
    (850, 378, 760, 5, 34, 0.42),
    (936, 392, 640, 3, 30, 0.26),
    (1470, 600, 900, 5, 26, 0.34),
    (1584, 352, 620, 2, 20, 0.18),
    (1668, 330, 600, 2, 16, 0.16),
    (1138, 856, 1180, 3, 18, 0.26),
    (1390, 1096, 1330, 3, 16, 0.24),
    (870, 1082, 1290, 3, 30, 0.26),
    (964, 1098, 1280, 2, 20, 0.2),
):
    veil(*v)

cv2.imwrite(str(MADE / "hand.png"), bytes_of(board.c))
