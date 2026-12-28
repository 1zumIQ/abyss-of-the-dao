"""Lets the great icefall in the south-west of 北冥雪原 spill over the bare cliff beside it as well.

    uv run army/untouched/folds.py

The cliff is wiped, and the ice is drawn by hand as plain forms along the ways that it takes: out of the snowfield, over
the edge and down, in folds with bright crests and blue clefts, lit from the upper left and in the tones of the icefall
beside it. This is only the under-drawing, and a painter makes ice of it. Writes

  front-before.webp   what the painter is shown
  icefall.webp        the finished icefall, by which he goes
"""

import cv2
import numpy as np
from scipy.interpolate import CubicSpline, LinearNDInterpolator

from kit.pictures import blur, bytes_of, eased
from kit.piece import Piece

LAND = Piece("army/untouched")
FLOW, WINDOWS = LAND.placed["flow"], LAND.placed["windows"]
SHOWN = 2400, 1600
# The tones of the icefall from its clefts to its snow: how light a spot is, and its blue, green and red.
TONES = [
    (0.00, (0.50, 0.35, 0.14)),
    (0.20, (0.64, 0.48, 0.24)),
    (0.42, (0.77, 0.62, 0.39)),
    (0.62, (0.84, 0.72, 0.54)),
    (0.80, (0.90, 0.84, 0.76)),
    (1.00, (0.98, 0.97, 0.97)),
]
# To the light: from the left, from above, and from before the ice.
LIGHT = np.array([-0.66, 0.42, 0.62])
# The finished icefall, by its borders.
EXAMPLE = -1060, 1410, -800, 1730
# So many map units wide is the brush with which it is drawn.
SOFT = 3.4
# Where on its way the ice bends over the edge, as a share of that.
EDGE = 0.17


def clouds(x: np.ndarray, y: np.ndarray, seed: int) -> np.ndarray:
    """Soft noise from -1 to 1 with a new value at every whole number."""
    grid = np.random.default_rng(seed).uniform(-1, 1, (256, 256)).astype(np.float32)
    at = np.float32(np.mod(x, 250) + 2), np.float32(np.mod(y, 250) + 2)
    return cv2.remap(grid, *at, cv2.INTER_CUBIC) * 1.3


def flowing(east: np.ndarray, north: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """For each place which ice has come there, by where it crosses the edge in map units from the west, and how far it
    is on its way, from 0 to 1. Below 0 where there is none."""
    ways = np.array(FLOW["ways"], float)
    # Even steps along each way, and smooth from way to way.
    down = np.linspace(0, 1, 60)
    even = []
    for way in ways:
        far = np.r_[0, np.cumsum(np.hypot(*np.diff(way, axis=0).T))]
        even.append(CubicSpline(far / far[-1], way)(down))
    even = np.array(even)
    crossing = even[:, round(EDGE * 59), 0]
    places = np.linspace(crossing[0], crossing[-1], 160)
    laid = CubicSpline(crossing, even, axis=0)(places)
    values = np.stack(np.broadcast_arrays((places - places[0])[:, None], down[None]), -1).reshape(-1, 2)
    # Every fourth place is enough, for all of it is smooth.
    some = LinearNDInterpolator(laid.reshape(-1, 2), values, fill_value=-1)(east[::4, ::4], north[::4, ::4])
    size = east.shape[::-1]
    there = cv2.resize(np.float32(some[..., 1] >= 0), size, interpolation=cv2.INTER_LINEAR) > 0.999
    source, along = (cv2.resize(np.float32(some[..., q]), size, interpolation=cv2.INTER_LINEAR) for q in (0, 1))
    return np.where(there, source, -1), np.where(there, along, -1)


def drawn(east: np.ndarray, north: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The ice at these places, blue, green and red, and how much of it is seen."""
    source, along = flowing(east, north)
    there, step = along >= 0, LAND.scale
    falls = eased(along, EDGE - 0.06, EDGE + 0.10)
    relief = np.full_like(east, -3.0)
    for i, (middle, wide, strong) in enumerate(FLOW["folds"]):
        own = np.full_like(east, i * 7.0)
        half = 0.62 * wide * (1 + 0.24 * clouds(own, along * 4.2, 5))
        aside = (source - middle - 0.20 * wide * clouds(own + 3, along * 5.0, 6)) / half
        relief = np.maximum(relief, strong * half * 0.62 * (1 - np.abs(aside) ** 1.7))
    # Ribs run down with it, two or three to a fold, and end where others begin.
    ribs = clouds(source / 6.5, along * 4.5, 1)
    relief = relief + 1.7 * (1 - 2 * np.abs(ribs)) + 0.6 * clouds(source / 2.8, along * 9, 2)
    relief = np.float32(relief + 1.6 * np.maximum(clouds(source / 22, along * 11, 3), 0) ** 2)
    right, up = (
        cv2.Sobel(relief, cv2.CV_32F, 1, 0, scale=step / 8),
        -cv2.Sobel(relief, cv2.CV_32F, 0, 1, scale=step / 8),
    )
    facing = np.stack([-right, -up * 0.8, np.ones_like(right)], -1)
    facing /= np.linalg.norm(facing, axis=-1, keepdims=True)
    # A face that looks straight at the painter has the middle tone. Above the edge all lies under snow.
    light = 0.45 + 0.30 * (1 - falls) + 0.50 * (facing @ np.float32(LIGHT) - LIGHT[2])
    hollow = np.clip((blur(relief, 8) - relief) / 5, 0, 1)
    light = np.clip(light - 0.40 * hollow, 0, 1)
    # Every crest carries a broken line of snow, and above the edge a broad one.
    crest = np.clip((relief - blur(relief, 11)) / (1.5 - 0.7 * (1 - falls)) - 0.30, 0, 1) * eased(light, 0.32, 0.48)
    crest = crest * np.clip(0.80 + 0.45 * clouds(source / 9, along * 13, 7), 0, 1)
    light = np.clip(light + 0.62 * crest, 0, 1)
    shades = np.array([shade for _, shade in TONES])
    colours = np.stack([np.interp(light, [at for at, _ in TONES], shades[:, q]) for q in range(3)], -1)
    # The painter is told where the masses lie and no more, or he makes hair of every line.
    colours = blur(np.float32(colours), SOFT * step)
    colours = colours * (1 - 0.08 * eased(east, -720, -420))[..., None]
    # It comes out of what is painted there, and in the valley it is lost in the mist.
    far = np.array(FLOW["folds"])[-1, 0]
    shows = (
        eased(along, 0.01, 0.10)
        * (1 - 0.85 * eased(along, 0.90, 1.0))
        * eased(source, 0, 16)
        * (1 - eased(source, far - 6, far + 8))
    )
    return np.float32(colours), np.float32(np.where(there, shows, 0))


def within(outlines: list) -> np.ndarray:
    """How much of each pixel of the piece lies within some outlines, with a soft edge."""
    mask = np.zeros((LAND.height, LAND.width), np.uint8)
    for outline in outlines:
        spots = (np.array(outline, float) - [LAND.west, LAND.north]) * [LAND.scale, -LAND.scale]
        cv2.fillPoly(mask, [np.int32(np.round(spots))], 255, cv2.LINE_AA)
    return blur(np.float32(mask) / 255, 1.6 * LAND.scale)


def places() -> tuple[np.ndarray, np.ndarray]:
    """How far to the east and to the north each pixel of the piece lies."""
    x, y = np.arange(LAND.width) + 0.5, np.arange(LAND.height) + 0.5
    return np.meshgrid(np.float32(LAND.west + x / LAND.scale), np.float32(LAND.north - y / LAND.scale))


def show(name: str, picture: np.ndarray) -> None:
    """Shows the painter of a window what is there, from 0 to 1."""
    west, south, wide, high = WINDOWS[name]
    left, top = round((west - LAND.west) * LAND.scale), round((LAND.north - south - high) * LAND.scale)
    window = picture[top : top + round(high * LAND.scale), left : left + round(wide * LAND.scale)]
    LAND.show(name, cv2.resize(bytes_of(window), SHOWN, interpolation=cv2.INTER_AREA))


if __name__ == "__main__":
    colours, shows = drawn(*places())
    show("front", LAND.was * (1 - shows[..., None]) + colours * shows[..., None])
    # What the painter goes by: the finished icefall, as close as the window.
    example = LAND.seen(*EXAMPLE, SHOWN[0] / WINDOWS["front"][2])
    cv2.imwrite(str(LAND.made / "icefall.webp"), bytes_of(example), [cv2.IMWRITE_WEBP_QUALITY, 101])
    print(f"{len(FLOW['folds'])} folds are drawn over the cliff")
