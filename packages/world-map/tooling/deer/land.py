"""The changed land with the sleeping deer on it, as fine as the closest tiles. After `resting.py`.

    uv run deer/land.py

Its stone and its trees come from the windows that were painted once more at that size, and the land from the tiles of
the map, both under the shadows that lie on them. Writes `changed.npy`, colours for all of the piece of the map that
FINEST is, and `changed-mask.npy`: where of it something is new.
"""

import cv2
import numpy as np

from body import Body
from kit.chart import chart
from kit.pictures import blur, bytes_of, disc, eased, grown, read
from motion import Motion
from originals import painting
from space import ABOVE, MADE, NORTH, UNIT, WEST, made
from surroundings import made_mask
from tracing import sixteenths
from water import FAR_SHORE, HOLLOW, MIDDLE

# The piece of the map in map units, and pixels in one of these.
FINEST = {"west": 3400, "south": 990, "east": 5800, "north": 2900}
SCALE = 5.12
WIDTH = round((FINEST["east"] - FINEST["west"]) * SCALE)
HEIGHT = round((FINEST["north"] - FINEST["south"]) * SCALE)
# The windows of the canvas that were painted anew, from the first to the last that is laid: their corner and their
# side.
WIDE, CLOSE = 700, 480
WINDOWS = {
    "back": (60, 700, WIDE),
    "loins": (560, 760, WIDE),
    "left": (620, 290, WIDE),
    "right": (1250, 310, WIDE),
    "bay": (1348, 1000, WIDE),
    "east": (1348, 330, WIDE),
    "foot": (900, 900, WIDE),
    "head": (1240, 760, WIDE),
    # What these two are for is better in them than in any later one.
    "neck": (1000, 640, CLOSE),
    "leg": (1230, 1010, CLOSE),
}


def finest(sheet: np.ndarray) -> np.ndarray:
    """A sheet of the canvas as fine as the closest tiles."""
    k = SCALE * UNIT / 2
    down = (NORTH + ABOVE * UNIT - FINEST["north"]) * SCALE
    place = np.float32([[k, 0, k / 2 - 0.5], [0, k, k / 2 - 0.5 - down]])
    return cv2.warpAffine(
        sheet.astype(np.float32), place, (WIDTH, HEIGHT), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )


def on_finest(points: np.ndarray) -> np.ndarray:
    """Spots of the canvas."""
    x = (WEST + points[:, 0] * UNIT - FINEST["west"]) * SCALE
    return np.stack([x, (FINEST["north"] - (NORTH - points[:, 1] * UNIT)) * SCALE], 1)


def lay_window(name: str, shown: np.ndarray, onto: np.ndarray) -> None:
    """Lays a painted window down in the tone of the picture that the painter was shown."""
    x, y, side = WINDOWS[name]
    pixels = round(side * UNIT * SCALE)
    left, top = (round(float(v)) for v in on_finest(np.array([[x, y]], float))[0])
    window = painting(name)
    how = cv2.INTER_AREA if pixels < window.shape[0] else cv2.INTER_CUBIC
    window = cv2.resize(window, (pixels, pixels), interpolation=how)
    before = shown[(y + ABOVE) * 2 : (y + ABOVE + side) * 2, x * 2 : (x + side) * 2]
    before = cv2.resize(before, (pixels, pixels), interpolation=cv2.INTER_CUBIC)

    def tone(picture: np.ndarray) -> np.ndarray:
        small = cv2.resize(picture, (pixels // 12, pixels // 12), interpolation=cv2.INTER_AREA)
        return cv2.resize(blur(small, 9), (pixels, pixels), interpolation=cv2.INTER_CUBIC)

    window = np.clip(window + np.clip(tone(before) - tone(window), -0.06, 0.06), 0, 1)
    inwards = np.minimum(np.arange(pixels), pixels - 1 - np.arange(pixels))
    edge = eased(inwards / (pixels * (0.10 if side == WIDE else 0.07)))
    mask = np.minimum(edge[None], edge[:, None]).astype(np.float32)
    if side == CLOSE:
        own = np.float32(np.load(made("body", f"window-{name}.npy")))
        mask = mask * cv2.resize(own, (pixels, pixels), interpolation=cv2.INTER_LINEAR)
    y0, x0, y1, x1 = max(top, 0), max(left, 0), min(top + pixels, HEIGHT), min(left + pixels, WIDTH)
    there, here = np.s_[y0:y1, x0:x1], np.s_[y0 - top : y1 - top, x0 - left : x1 - left]
    onto[there] = onto[there] * (1 - mask[here][..., None]) + window[here] * mask[here][..., None]


def brush_waterline(picture: np.ndarray) -> None:
    """The line at which the water stood in the head while that was held upright shows faintly in the hollow above it.
    It is brushed over downwards, as the rock there is painted."""
    head = Motion(Body()).asleep().head
    turned_by = float(np.degrees(np.arctan2(head[1, 0], head[0, 0])))

    def placed(points: np.ndarray) -> np.ndarray:
        return on_finest(
            np.stack([head[i, 0] * points[:, 0] + head[i, 1] * points[:, 1] + head[i, 2] for i in (0, 1)], 1)
        )

    line, above = (np.zeros((HEIGHT, WIDTH), np.uint8) for _ in range(2))
    cv2.polylines(line, [sixteenths(placed(FAR_SHORE + [0, 1.0]))], False, 255, 46, cv2.LINE_AA, 4)
    # Only as far down as the hollow is dry now.
    x, y = FAR_SHORE.T
    surface = np.stack([x, y + (x - MIDDLE) * np.tan(np.radians(-turned_by)) - 1.5], 1)
    cv2.fillPoly(above, [sixteenths(placed(np.vstack([HOLLOW, surface[::-1]])))], 255, cv2.LINE_AA, 4)
    rows, columns = np.nonzero(line)
    spot = np.s_[rows.min() - 60 : rows.max() + 60, columns.min() - 60 : columns.max() + 60]
    dry = cv2.erode(above[spot], np.ones((5, 5))).astype(np.float32) / 255
    mask = blur(line[spot].astype(np.float32) / 255, 6) * blur(dry, 2)
    mask = np.clip(mask[..., None] * 1.25, 0, 1)
    picture[spot] = picture[spot] * (1 - mask) + blur(picture[spot], 30, 1.2) * mask


if __name__ == "__main__":
    whole, shaded, plain = (
        np.load(made("land", f"resting-{name}.npy")).astype(np.float32) / 255 for name in ("whole", "shaded", "plain")
    )
    opened = read(made("body", "open.png")).astype(np.float32) / 255
    shown = read(made("land", "resting.png")).astype(np.float32) / 255
    resting = whole[..., :3] + opened * (1 - whole[..., 3:])
    deer = finest(shown)
    for name in WINDOWS:
        lay_window(name, shown, deer)
    brush_waterline(deer)

    land = chart(*FINEST.values(), SCALE).astype(np.float32) / 255
    coast, lake = (np.clip(finest(made_mask(name)), None if name == "coast" else 0, 1) for name in ("coast", "lake"))
    land = land * (1 - coast[..., None]) + finest(opened) * coast[..., None]

    # The shadow of its body falls on the land, and that of its head on both.
    def shadow(over: np.ndarray, under: np.ndarray) -> np.ndarray:
        return finest(np.clip((over[..., 3] - under[..., 3]) / np.maximum(1 - under[..., 3], 0.02), 0, 1))[..., None]

    wide = grown(plain[..., 3] > 0.10, disc(9)).astype(np.float32)
    mine = np.clip(finest(np.clip(blur(wide, 2.0) * 1.15 - 0.08, 0, 1)), 0, 1)[..., None]
    beside = 1 - np.clip(finest(plain[..., 3])[..., None], 0, 1)
    out = land * (1 - shadow(whole, plain)) * (1 - mine) + deer * (1 - shadow(whole, shaded) * beside) * mine
    dried = lake[..., None] * (1 - mine)
    out = out * (1 - dried) + finest(resting) * dried
    mask = np.maximum.reduce([mine[..., 0], np.clip(finest(whole[..., 3]), 0, 1), coast, lake])
    mask = np.where(mask < 0.004, 0, mask)
    np.save(MADE / "changed.npy", bytes_of(out))
    np.save(MADE / "changed-mask.npy", bytes_of(mask))
    print(f"{100 * (mask > 0).mean():.1f} % of this piece of the map is new")
