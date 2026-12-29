"""Lifts the eight swords of the duel off the published map, each lying on its side with the point to the right.

A sword that flies has to have a back and edges, so with its paint goes a relief: how far its surface stands out from
the middle at every spot, which the map turns in space. What the ground hides of a blade goes on along its ridge to a
point.
"""

import tomllib
from dataclasses import dataclass

import cv2
import numpy as np

from kit.chart import chart
from kit.facts import facts
from kit.paths import TOOLING
from kit.pictures import LUMA, blur, disc, eased

TRACED = tomllib.loads((TOOLING / "duel/traced.toml").read_text())
DUEL = facts()["duel"]
SHEET, LENGTHS = DUEL["arms"], DUEL["steel"]
# Pixels to a map unit on the sheet, and how far the relief can stand out, in map units.
FINE, HIGH = SHEET["fine"], SHEET["high"]
# Each cell is worked out so many times finer.
TIMES = 4


@dataclass
class Arm:
    """A weapon in its cell: colours not multiplied with the cover, from 0 to 1, and its relief in map units."""

    paint: np.ndarray
    cover: np.ndarray
    relief: np.ndarray


def across(mask: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The upper and the lower edge of a part in every column of its cell, or nothing where that has none of it."""
    some = mask.any(0)
    top = np.where(some, mask.argmax(0), np.nan)
    bottom = np.where(some, len(mask) - mask[::-1].argmax(0), np.nan)
    return top, bottom


def rounded(mask: np.ndarray, thick: float) -> np.ndarray:
    """A relief that rises from the edge of a part like a quarter of a circle, up to so many map units."""
    deep = cv2.distanceTransform(np.uint8(mask), cv2.DIST_L2, 5) / (FINE * TIMES)
    share = np.clip(deep / thick, 0, 1)
    return thick * np.sqrt(1 - (1 - share) ** 2)


def lifted(name: str) -> Arm:
    parts, length = TRACED["swords"][name], LENGTHS[name][3]
    wide, high = SHEET["cells"][name][2:]
    ridge = np.array(parts["ridge"])
    way = (ridge[1] - ridge[0]) / np.hypot(*(ridge[1] - ridge[0]))
    aside = np.array([-way[1], way[0]])
    everything = np.concatenate([np.array(points) for points in parts.values()])
    begins = ((everything - ridge[0]) @ way).min()
    first = ridge[0] + way * begins

    def in_cell(points: list[list[float]], times: int = 1) -> np.ndarray:
        """Where spots of the map lie in the cell, in pixels."""
        off = np.array(points) - first
        return np.stack([(off @ way + SHEET["rim"]) * FINE * times, high * times / 2 - off @ aside * FINE * times], 1)

    def drawn(part: str) -> np.ndarray:
        mask = np.zeros((high * TIMES, wide * TIMES), np.uint8)
        cv2.fillPoly(mask, [np.int32(in_cell(parts[part], TIMES) * 16)], 1, cv2.LINE_8, 4)
        return mask > 0

    # The paint, turned until the blade lies level.
    west, south = everything.min(0) - 4
    east, north = everything.max(0) + 4
    scale = 2 * FINE
    land = np.float32(chart(west, south, east, north, scale) / 255)
    corners = [first, first + way * 10, first + aside * 10]
    there = np.float32([[(x - west) * scale, (north - y) * scale] for x, y in corners])
    turned = cv2.getAffineTransform(np.float32(in_cell(corners)), there)
    paint = cv2.warpAffine(land, turned, (wide, high), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP)
    paint = np.clip(paint + 0.7 * (paint - blur(paint, 1.4)), 0, 1)

    # The blade, on to its point.
    blade = drawn("blade")
    top, bottom = across(blade)
    known = np.flatnonzero(~np.isnan(top))
    shoulder, last = known[0], int(in_cell([parts["ridge"][1]], TIMES)[0, 0] - 0.9 * FINE * TIMES)
    middle = in_cell(parts["ridge"], TIMES)
    columns = np.arange(wide * TIMES)
    line = np.interp(columns, middle[:, 0], middle[:, 1])
    point = (SHEET["rim"] + length) * FINE * TIMES
    fits = [np.polyfit(columns[known[0] + 60 : last], edge[known[0] + 60 : last], 1) for edge in (top, bottom)]
    share = np.clip((columns - last) / (point - last), 0, 1)
    # A third of what is hidden is as wide as what is seen, and the rest runs out in a point.
    narrows = (1 - np.clip((share - 0.3) / 0.7, 0, 1) ** 1.45) * (1 - 0.1 * share)
    for edge, fit in zip((top, bottom), fits, strict=True):
        goes_on = columns >= last
        edge[goes_on] = (line + (np.polyval(fit, columns) - line) * narrows)[goes_on]
    rows = np.arange(high * TIMES)[:, None]
    blade = (rows >= top) & (rows < bottom) & (columns >= shoulder) & (columns < point)
    half = np.where(rows < line, line - top, bottom - line)
    with np.errstate(invalid="ignore", divide="ignore"):
        facet = np.clip(1 - np.abs(rows - line) / np.maximum(half, 1), 0, 1)
    thick = 0.13 * float(np.nanmedian((bottom - top)[shoulder:last])) / (FINE * TIMES)
    relief = np.where(blade, 0.06 + thick * facet, 0)

    solid = blade.copy()
    for part, how in (("grip", 0.55), ("collar", 0.5), ("guard", 0.6), ("boss", 0.85), ("pommel", 1.0)):
        if part in parts:
            mask = drawn(part)
            solid |= mask
            wider = float(np.percentile(cv2.distanceTransform(np.uint8(mask), cv2.DIST_L2, 5), 99.5)) / (FINE * TIMES)
            relief = np.maximum(relief, np.where(mask, rounded(mask, wider) * how / 0.55 * 0.8, 0))
    # The parts were traced one by one. What is left open between two of them is not air.
    closed = cv2.morphologyEx(np.uint8(solid), cv2.MORPH_CLOSE, disc(int(0.7 * FINE * TIMES) | 1)) > 0
    relief = np.where(closed & ~solid, 0.2, relief)
    solid = closed

    # Its hidden end has the paint of what is seen, the other way round. Mist before the foot of a blade is taken off.
    seen = last // TIMES
    y, x = np.mgrid[0:high, 0:wide].astype(np.float32)
    centre = np.interp(np.arange(wide), columns / TIMES, line / TIMES)[None]
    spread = 1 / np.interp(np.arange(wide), columns / TIMES, np.maximum(narrows, 0.12))[None]
    from_x = np.where(x > seen, np.maximum(2 * seen - x, shoulder / TIMES + 6), x)
    from_y = np.where(x > seen, centre + (y - centre) * np.minimum(spread, 8), y)
    paint = cv2.remap(paint, np.float32(from_x), np.float32(from_y), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    cover = cv2.resize(np.float32(solid), (wide, high), interpolation=cv2.INTER_AREA)
    on = cv2.resize(np.float32(blade), (wide, high), interpolation=cv2.INTER_AREA)[..., None]
    weight = blur(on, 0.1)[..., None].sum(0) + 1e-3
    level = blur(((paint * on).sum(0) / weight)[None], 14)
    usual = np.median(level[0, shoulder // TIMES + 10 : shoulder // TIMES + (seen - shoulder // TIMES) // 2], axis=0)
    paint = np.clip(paint - on * (level - usual) * 0.85, 0, 1)
    fine = (paint @ LUMA) - blur(paint @ LUMA, 2.2)
    relief = cv2.resize(np.float32(relief), (wide, high), interpolation=cv2.INTER_AREA)
    relief *= 1 + np.clip(fine * 1.6, -0.35, 0.35) * eased(relief, 0.1, 0.35)
    # The colours go on under the edge, so that no ground shines through where the map draws it smaller.
    near = blur(cover, 1.6)[..., None]
    grown = blur(paint * cover[..., None], 1.6) / np.maximum(near, 1e-3)
    sure = eased(cover, 0.6, 0.98)[..., None]
    return Arm(np.clip(paint * sure + grown * (1 - sure), 0, 1), cover, relief)
