"""Turns what was traced by hand (`traced.toml`) into masks, and lets a mask go to the edges that are painted beside
it."""

import tomllib

import cv2
import numpy as np

from kit.paths import TOOLING
from kit.pictures import blur, eased
from space import ABOVE, CANVAS_HEIGHT, CANVAS_WIDTH, SHEET_HEIGHT, SHEET_WIDTH

TRACED = tomllib.loads((TOOLING / "deer/traced.toml").read_text())


def smooth_outline(points, steps: int) -> np.ndarray:
    """A smooth line round through all spots, as a hand would draw it, with so many steps from one to the next."""
    p = np.array(points, float)
    count = len(p)
    out = []
    for i in range(count):
        a, b, c, d = (p[(i + k) % count] for k in (-1, 0, 1, 2))
        t = np.linspace(0, 1, steps, endpoint=False)[:, None]
        # A spot counts the less for the way of the line the farther it is.
        ab, bc, cd = (max(np.linalg.norm(v) ** 0.5, 1e-6) for v in (b - a, c - b, d - c))
        begins = c - b + bc * ((b - a) / ab - (c - a) / (ab + bc))
        ends = c - b + bc * ((d - c) / cd - (d - b) / (bc + cd))
        out.append(
            (2 * t**3 - 3 * t**2 + 1) * b
            + (t**3 - 2 * t**2 + t) * begins
            + (-2 * t**3 + 3 * t**2) * c
            + (t**3 - t**2) * ends
        )
    return np.vstack(out)


def sixteenths(points: np.ndarray) -> np.ndarray:
    """Places as OpenCV draws them, finer than a pixel (`shift=4`)."""
    return np.int32(np.round(np.asarray(points) * 16))


def drawn(shape: tuple[int, int], outline: np.ndarray) -> np.ndarray:
    """The inside of an outline that is given in the pixels of the picture, from 0 to 255."""
    mask = np.zeros(shape, np.uint8)
    cv2.fillPoly(mask, [sixteenths(outline)], 255, cv2.LINE_AA, 4)
    return mask


def study_mask(outline, soft: float) -> np.ndarray:
    """The early studies were square, with the border drawn at twice the resolution before softening."""
    border = smooth_outline(outline, 14)
    mask = drawn((SHEET_WIDTH, SHEET_WIDTH), border * 2 + 0.5)
    small = cv2.resize(mask, (CANVAS_WIDTH, CANVAS_WIDTH), interpolation=cv2.INTER_AREA)
    return blur(small.astype(np.float32) / 255, soft)


def on_sheet(outline, soft: float, smooth: bool = True) -> np.ndarray:
    """The inside of a traced outline on a sheet, with an edge that is `soft` canvas pixels wide."""
    points = np.array(outline, float) + [0, ABOVE]
    points = smooth_outline(points, 8) if smooth else points
    mask = drawn((SHEET_HEIGHT, SHEET_WIDTH), points * 2 + 0.5)
    return blur(mask.astype(np.float32) / 255, soft * 2)


def zone(outline, soft: float) -> np.ndarray:
    """The same for a rough outline with a wide edge."""
    points = smooth_outline(np.array(outline, float) + [0, ABOVE], 12)
    mask = np.zeros((CANVAS_HEIGHT, CANVAS_WIDTH), np.uint8)
    cv2.fillPoly(mask, [np.int32(points)], 255, cv2.LINE_AA)
    wide = blur(mask.astype(np.float32) / 255, soft)
    return cv2.resize(wide, (SHEET_WIDTH, SHEET_HEIGHT), interpolation=cv2.INTER_CUBIC)


def guided(picture: np.ndarray, mask: np.ndarray, reach: int, least: float) -> np.ndarray:
    """A mask in which every spot goes by the colours around it (guided filter). Contrasts below `least` do not
    count."""

    def mean(values: np.ndarray) -> np.ndarray:
        return cv2.blur(values, (2 * reach + 1, 2 * reach + 1))

    colours, cover = mean(picture), mean(mask)
    along = np.stack([mean(picture[..., i] * mask) - colours[..., i] * cover for i in range(3)], -1)
    spread = np.empty(picture.shape[:2] + (3, 3), np.float32)
    for i in range(3):
        for j in range(3):
            both = mean(picture[..., i] * picture[..., j]) - colours[..., i] * colours[..., j]
            spread[..., i, j] = both + (least if i == j else 0)
    weights = np.linalg.solve(spread, along[..., None])[..., 0].astype(np.float32)
    rest = cover - (weights * colours).sum(-1)
    return (mean(weights) * picture).sum(-1) + mean(rest)


def distances(mask: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """How far inside of a mask each spot is, and how far outside of it."""
    inside, outside = (np.uint8(part) for part in (mask > 0.5, mask <= 0.5))
    return cv2.distanceTransform(inside, cv2.DIST_L2, 5), cv2.distanceTransform(outside, cv2.DIST_L2, 5)


def to_painted_edges(
    picture: np.ndarray,
    mask: np.ndarray,
    reach: int,
    least: float,
    sharper: float,
    kept: tuple[float, float],
    ends: tuple[float, float],
) -> np.ndarray:
    """Lets a traced mask go to the edges that are painted beside it. What lies deeper in it than `kept` stays whole,
    and beyond `ends` there is nothing. Each is where that begins and how wide the change is."""
    found = np.clip((guided(picture, mask, reach, least) - 0.5) * sharper + 0.5, 0, 1)
    inside, outside = distances(mask)
    keep = eased((inside - kept[0]) / kept[1])
    return np.clip(found * (1 - keep) + keep, 0, 1) * (1 - eased((outside - ends[0]) / ends[1]))
