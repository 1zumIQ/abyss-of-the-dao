"""Where everything about the deer lies: on the map, on its canvas, in the pictures of its films and in space.

**The canvas** is 2048 pixels wide for the 2400 亿里 from E 3400 to E 5800. Its x runs to the east and its y to the
south, from N 3060 on, so what lies farther north has a y below 0. All that was traced or measured by hand is told in
its pixels. A **sheet** is a picture of it with two pixels for each of them, from y = -200 on.

**A frame** is what a film shows of the map, with a scale of its own.

**Space** has a unit of a hundred canvas pixels: X to the east, Y to the north, Z up. The painter looks down at 35
degrees and without perspective, so a spot shows at x = 100 X and y = -100 (Y sin + Z cos). Each spot of something that
stands has a **ground line**: the y at which the ground under it shows. Depth is how far away from the painter it is.
"""

from collections.abc import Callable, Sequence
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
REPOSITORY = HERE.parents[3]
UI = HERE.parents[1] / "src/ui"
ART = UI / "art"
KEPT = REPOSITORY / ".daoyuan/world-map/deer"
# The originals, which cannot be painted again, and what these programs make of them on the way.
PAINTINGS, MADE = KEPT / "paintings", KEPT / "made"

FRAMES_A_SECOND = 30

# ---- The canvas and its sheets

# Map units in a pixel of the canvas, the corner of the canvas, and how far a sheet goes on above it.
UNIT = 2400 / 2048
WEST, NORTH, ABOVE = 3400, 3060, 200
CANVAS_WIDTH, CANVAS_HEIGHT = 2048, 2248
SHEET_WIDTH, SHEET_HEIGHT = 2 * CANVAS_WIDTH, 2 * CANVAS_HEIGHT
# Pixels of a sheet in a map unit.
SHEET_SCALE = 2 / UNIT


def sheet_grid() -> tuple[np.ndarray, np.ndarray]:
    """Where on the canvas the pixels of a sheet lie, by their upper left corners."""
    y, x = np.mgrid[0:SHEET_HEIGHT, 0:SHEET_WIDTH].astype(np.float32)
    return x / 2, y / 2 - ABOVE


class Frame:
    """The piece of the map that a film shows, from E 3300 and N 3300 on, with so many pixels in a map unit."""

    WEST, NORTH = 3300, 3300
    # As many of these as it shows, but for a few pixels in the south.
    EASTWARDS, SOUTHWARDS = 8000 / 3, 2280

    def __init__(self, scale: float) -> None:
        self.scale = scale
        self.width = round(self.EASTWARDS * scale)
        self.height = round(self.SOUTHWARDS * scale / 8) * 8
        self.shape = self.height, self.width
        self.size = self.width, self.height
        # Its pixels in one of the canvas, and where the canvas begins on it.
        self.fine = scale * UNIT
        self.left, self.top = 100 * scale, 240 * scale
        # What of the canvas lies at its own corner.
        self.canvas_left, self.canvas_top = (self.WEST - WEST) / UNIT, (NORTH - self.NORTH) / UNIT
        rows, columns = np.mgrid[0 : self.height, 0 : self.width].astype(np.float32)
        self.rows, self.columns = rows, columns
        # Where on the canvas its pixels lie: their middles, and their upper left corners.
        self.x, self.y = (columns + 0.5 - self.left) / self.fine, (rows + 0.5 - self.top) / self.fine
        self.corner_x, self.corner_y = columns / self.fine + self.canvas_left, rows / self.fine + self.canvas_top

    def pixel(self, x, y, finer: int = 1):
        """From the canvas onto it."""
        return (self.left + self.fine * x) * finer, (self.top + self.fine * y) * finer

    def empty(self) -> np.ndarray:
        """A picture with nothing on it: colours times cover, and cover."""
        return np.zeros((*self.shape, 4), np.float32)

    def from_sheet(self, sheet: np.ndarray, border: int = cv2.BORDER_REPLICATE) -> np.ndarray:
        """What a sheet shows, as the frame sees it."""
        share = self.fine * 0.5
        if abs(share - 1) > 1e-3:
            sheet = cv2.resize(sheet, None, fx=share, fy=share, interpolation=cv2.INTER_AREA)
        place = np.float32([[1, 0, -self.canvas_left * self.fine], [0, 1, (-ABOVE - self.canvas_top) * self.fine]])
        return cv2.warpAffine(sheet.astype(np.float32), place, self.size, flags=cv2.INTER_LINEAR, borderMode=border)


# The films, and pictures as fine as the sheets.
FILM_SCALE = 0.72

# ---- Space

TILT = np.radians(35.0)
SIN, COS = float(np.sin(TILT)), float(np.cos(TILT))
# One step away from the painter.
AWAY = np.array([0, COS, -SIN])


def standing_at(x, y, ground) -> np.ndarray:
    """The place in space of a spot that shows at x and y and stands upright over its ground line."""
    x, y, ground = np.broadcast_arrays(*(np.asarray(value, float) for value in (x, y, ground)))
    return np.stack([x / 100, -ground / 100 / SIN, (ground - y) / 100 / COS], -1)


def at_depth(x, y, depth) -> np.ndarray:
    """The place in space of a spot that shows at x and y and is so many canvas pixels away."""
    across, along = -(y / 100) * SIN + (depth / 100) * COS, -(y / 100) * COS - (depth / 100) * SIN
    return np.stack([x / 100, across, along], -1)


def seen(place: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Where on the canvas a place in space shows, and how far away it is, in canvas pixels."""
    x, y, z = place[..., 0], place[..., 1], place[..., 2]
    return x * 100, -100 * (y * SIN + z * COS), 100 * (y * COS - z * SIN)


def ground_line_of(place: np.ndarray) -> np.ndarray:
    return -100 * place[..., 1] * SIN


# ---- Small helpers


def eased(x):
    t = np.clip(x, 0, 1)
    return t * t * (3 - 2 * t)


def blur(picture: np.ndarray, sigma: float, across: float | None = None) -> np.ndarray:
    return cv2.GaussianBlur(picture, (0, 0), sigma if across is None else across, sigmaY=sigma)


def through(points: Sequence[tuple[float, float]]) -> Callable:
    """The height of a line through these spots at any x."""
    xs, ys = np.array(sorted(tuple(point) for point in points), float).T
    return lambda x: np.interp(x, xs, ys)


DEGREE = np.pi / 180


def turned(about, degrees: float, moved=(0.0, 0.0), size: float = 1.0) -> np.ndarray:
    """What turns and grows about a spot of the canvas and is then moved."""
    c, s = np.cos(degrees * DEGREE) * size, np.sin(degrees * DEGREE) * size
    x, y = about[0], about[1]
    return np.array([[c, -s, x - c * x + s * y + moved[0]], [s, c, y - s * x - c * y + moved[1]], [0, 0, 1.0]])


def on(placed: np.ndarray, spot) -> np.ndarray:
    """Where a spot comes to lie."""
    return (placed @ [spot[0], spot[1], 1.0])[:2]


def under(below: np.ndarray, above: np.ndarray) -> np.ndarray:
    """One picture over another, both as colours times cover and cover."""
    return below * (1 - above[..., 3:]) + above


def bytes_of(picture: np.ndarray) -> np.ndarray:
    """From 0 to 1 to whole numbers up to 255."""
    return np.uint8(np.clip(picture, 0, 1) * 255 + 0.5)


# ---- Movement over time


def track(times: np.ndarray, keys: Sequence[tuple[float, float]]) -> np.ndarray:
    """A value that goes through its keys (time, value) and comes to rest in each where it turns back."""
    at, values = np.array(keys, float).T
    slopes, steps = np.zeros(len(at)), np.diff(values) / np.diff(at)
    for i in range(1, len(at) - 1):
        before, after = steps[i - 1], steps[i]
        slopes[i] = 0 if before * after <= 0 else 2 * before * after / (before + after)
    times = np.clip(times, at[0], at[-1])
    i = np.clip(np.searchsorted(at, times, "right") - 1, 0, len(at) - 2)
    span = at[i + 1] - at[i]
    u = (times - at[i]) / span
    return (
        (1 + 2 * u) * (1 - u) ** 2 * values[i]
        + u * (1 - u) ** 2 * span * slopes[i]
        + u * u * (3 - 2 * u) * values[i + 1]
        + u * u * (u - 1) * span * slopes[i + 1]
    )


def spring(drive: np.ndarray, hertz: float, damping: float) -> np.ndarray:
    """What hangs on something that moves: it swings behind it, over it, and comes to rest."""
    place, speed, turn, step = 0.0, 0.0, 2 * np.pi * hertz, 1 / FRAMES_A_SECOND
    swings = np.zeros(len(drive))
    for i, push in enumerate(drive):
        for _ in range(8):
            speed += (-turn * turn * place - 2 * damping * turn * speed + push) * step / 8
            place += speed * step / 8
        swings[i] = place
    return swings


def now(values: np.ndarray, frame: float) -> np.ndarray:
    """What a value is at a frame, or between two."""
    i = int(frame)
    share = frame - i
    after = min(i + 1, len(values) - 1)
    return values[i] if share < 1e-6 else values[i] * (1 - share) + values[after] * share


def smoothed(values: np.ndarray, sigma: float, reach: int) -> np.ndarray:
    """Without what is faster than `sigma` frames."""
    weights = np.exp(-0.5 * (np.arange(-reach, reach + 1) / sigma) ** 2)
    return np.convolve(np.pad(values, reach, "edge"), weights / weights.sum(), "valid")
