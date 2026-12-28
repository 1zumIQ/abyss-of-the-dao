"""Draw the old outlines, models and construction lines independently of the painters.

    uv run mends/tracing.py y-bell a-lco2 b-lot1

Reads the hand measurements in traces/. Writes the mask and a transparent drawing, or a preview of straightened
piers, into .daoyuan/world-map/mends/tracing. For the exact guides originally sent to the painters use windows.py.
"""

import sys

import cv2
import numpy as np

from kit.chart import NORTH, WEST
from kit.painting import FINEST, WHOLE, scale_of
from kit.paths import MADE, original
from kit.pictures import disc, eased, grown
from mends.windows import TRACES

FINE = scale_of(FINEST)
STEP = 2 ** (FINEST - WHOLE)
SHOWN = 2048
OUT = MADE / "mends/tracing"


class Window:
    """The old masks were drawn on single-precision coordinates, rounded to sixteenths of a pixel."""

    def __init__(self, at: list | tuple, side: int) -> None:
        self.side = side
        east, north = at
        self.west = WEST + round(((east - WEST) * FINE - side / 2) / STEP) * STEP / FINE
        self.north = NORTH - round(((NORTH - north) * FINE - side / 2) / STEP) * STEP / FINE

    def grid(self) -> tuple[np.ndarray, np.ndarray]:
        y, x = np.mgrid[: self.side, : self.side].astype(np.float32)
        return self.west + (x + 0.5) / FINE, self.north - (y + 0.5) / FINE

    def points(self, line: list, side: int) -> np.ndarray:
        scale = FINE * side / self.side
        at = np.float32([[(x - self.west) * scale, (self.north - y) * scale] for x, y in line])
        return np.int32(np.round((at - 0.5) * 16))

    def inside(self, polygons: list, side: int) -> np.ndarray:
        area = np.zeros((side, side), np.uint8)
        for polygon in polygons:
            cv2.fillPoly(area, [self.points(polygon, side)], 1, shift=4)
        return area > 0

    def ink(self, lines: list, side: int, width: float, filled: bool = False) -> np.ndarray:
        """A soft line, or the face of a clay model, at twice the resolution of the window."""
        sheet = np.zeros((side * 2, side * 2), np.uint8)
        thick = max(1, round(width * 2 * FINE * side / self.side))
        for line in lines:
            points = self.points(line, side * 2)
            if filled:
                cv2.fillPoly(sheet, [points], 255, cv2.LINE_AA, 4)
            else:
                cv2.polylines(sheet, [points], False, 255, thick, cv2.LINE_AA, 4)
        return cv2.resize(sheet, (side, side), interpolation=cv2.INTER_AREA).astype(np.float32) / 255

    def drawing(self, spot: dict) -> np.ndarray:
        """The model is drawn from back to front. Keep each face and stroke in the order it was placed."""
        if "sketch" in spot:
            part = self.ink(spot["sketch"], SHOWN, 0.10) * 0.75
            picture = np.empty((SHOWN, SHOWN, 4), np.uint8)
            picture[..., :3] = (235, 219, 204)
            picture[..., 3] = np.uint8(255 * part + 0.5)
            return picture
        layer = np.zeros((SHOWN, SHOWN, 4), np.float32)
        for mark in spot["clay"]:
            if "p" in mark:
                cover = self.ink([mark["p"]], SHOWN, 0, filled=True)
            else:
                cover = self.ink([mark["l"]], SHOWN, mark["w"])
            # Most strokes occupy only a few pixels of the drawing.
            area = cover > 0
            share = cover[area, None]
            layer[area] = layer[area] * (1 - share) + np.float32([*mark["c"][::-1], 255]) * share
        layer[~self.inside(spot["mask"], SHOWN)] = 0
        layer[..., :3] *= 255 / np.maximum(layer[..., 3:], 1e-6)
        return np.uint8(np.clip(layer + 0.5, 0, 255))

    def straighten(self, picture: np.ndarray, rows: list) -> np.ndarray:
        """Keep the top of each pier, or its foot, fixed and correct the lean row by row."""
        east, north = self.grid()
        shift = np.zeros_like(east)
        for row in rows:
            above = "base" in row
            line = np.float32(row["base" if above else "top"])
            away = np.interp(east[0], line[:, 0], line[:, 1])[None].astype(np.float32) - north
            away = np.clip(-away if above else away, 0, row.get("deep", 1e9))
            angle = row["deg"]
            if isinstance(angle, list):
                angle = np.interp(east[0], *zip(*angle, strict=True))[None]
            area = self.inside([row["poly"]], self.side)
            depth = cv2.distanceTransform(np.uint8(area), cv2.DIST_L2, 5)
            shift += np.tan(np.radians(angle)).astype(np.float32) * away * eased(depth / (row.get("fade", 5) * FINE))
        y, x = np.mgrid[: self.side, : self.side].astype(np.float32)
        new = cv2.remap(picture, x - shift * FINE, y, cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)
        return np.where((np.abs(shift) > 1e-4)[..., None], np.clip(new, 0, 1), picture)


def draw(name: str) -> None:
    spot = TRACES[name]
    window = Window(spot["at"], spot["px"])
    if "mask" in spot and "shear" not in spot:
        inside = window.inside(spot["mask"], SHOWN)
        mask = np.zeros((SHOWN, SHOWN, 4), np.uint8)
        mask[..., 3] = np.where(grown(inside, disc(15)), 0, 255)
        cv2.imwrite(str(OUT / f"{name}-mask.png"), mask)
    if "sketch" in spot or "clay" in spot:
        cv2.imwrite(str(OUT / f"{name}-drawing.png"), window.drawing(spot))
    rows = spot.get("shear") or spot.get("upright") or spot.get("laid", {}).get("shear")
    if rows:
        with np.load(original(f"mends/{name}/window.npz")) as saved:
            before = saved["before_g1" if "before_g1" in saved else "before"].astype(np.float32) / 65535
        fitted = window.straighten(before, rows)
        cv2.imwrite(str(OUT / f"{name}-upright.png"), np.uint16(fitted * 65535 + 0.5))


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for key in sys.argv[1:]:
        draw(key)
