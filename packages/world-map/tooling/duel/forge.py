"""The golden weapons of the duel, each lying on its side with the point to the right.

No smith made them for use. They are drawn as outlines in `forged.toml`, in map units from the end of the shaft and to
both sides of it, get a relief part by part, and are chased and gilded by that: nested lines follow every edge, the
ground between them is dark, and what stands out is worn bright.
"""

import tomllib

import cv2
import numpy as np

from duel.arms import FINE, SHEET, TIMES, Arm, rounded
from kit.facts import facts
from kit.paths import TOOLING
from kit.pictures import blur, eased

FORGED = tomllib.loads((TOOLING / "duel/forged.toml").read_text())
LENGTHS = facts()["duel"]["gold"]
# From the ground between the lines over bronze and gold to what is worn bright: blue, green and red.
GILT = np.float32([[0.03, 0.07, 0.16], [0.06, 0.20, 0.42], [0.13, 0.44, 0.74], [0.30, 0.71, 0.94], [0.66, 0.92, 1.0]])
STOPS = np.float32([0.0, 0.26, 0.52, 0.76, 1.0])
RED, BLUE, JADE = np.float32([[0.10, 0.10, 0.52], [0.46, 0.27, 0.09], [0.36, 0.50, 0.24]])
INLAY = {"red": RED, "blue": BLUE, "jade": JADE}


def curved(points: np.ndarray, rounds: int = 3) -> np.ndarray:
    """A closed line through its corners made round, but for those that were given twice, which stay sharp."""
    twice = [np.allclose(point, points[i - 1]) for i, point in enumerate(points)]
    line = [(point, twice[i] or twice[(i + 1) % len(points)]) for i, point in enumerate(points)]
    for _ in range(rounds):
        cut = []
        for i, (point, keep) in enumerate(line):
            after, keeps = line[(i + 1) % len(line)]
            cut.append((point, True) if keep else (point * 0.75 + after * 0.25, False))
            if not keeps:
                cut.append((point * 0.25 + after * 0.75, False))
        line = cut
    return np.array([point for point, _ in line])


def forged(name: str) -> Arm:
    wide, high = SHEET["cells"][name][2:]
    shape = high * TIMES, wide * TIMES
    relief, solid = np.zeros(shape, np.float32), np.zeros(shape, bool)
    # What is chased into the gold only shows as light and shade. The body stays smooth, or its outline would be ragged.
    body = np.zeros(shape, np.float32)
    inlay, lines = np.zeros((*shape, 3), np.float32), np.zeros(shape, np.float32)
    inlaid = np.zeros(shape, np.float32)
    for part in FORGED[name]:
        points = np.array(part["line"], float)
        if part.get("both", True):
            points = np.concatenate([points, points[::-1] * [1, -1]])
        points = curved(points) if part.get("round", True) else points
        at = np.stack([(points[:, 0] + SHEET["rim"]) * FINE * TIMES, high * TIMES / 2 - points[:, 1] * FINE * TIMES], 1)
        mask = np.zeros(shape, np.uint8)
        cv2.fillPoly(mask, [np.int32(at * 16)], 1, cv2.LINE_8, 4)
        if hole := part.get("hole"):
            u, v, radius = hole
            middle = int((u + SHEET["rim"]) * FINE * TIMES), int(high * TIMES / 2 - v * FINE * TIMES)
            cv2.circle(mask, middle, int(radius * FINE * TIMES), 0, -1)
        deep = cv2.distanceTransform(mask, cv2.DIST_L2, 5) / (FINE * TIMES)
        thick, kind = part["thick"], part["kind"]
        if kind == "blade":
            # Ground to an edge, with a flat middle.
            own = thick * (0.16 + 0.84 * np.clip(deep / part.get("bevel", float(deep.max())), 0, 1))
        else:
            own = rounded(mask, min(thick, float(deep.max())))
        body = np.maximum(body, np.where(mask > 0, own + part.get("lies", 0), 0))
        if step := part.get("bands"):
            y, x = np.mgrid[0 : shape[0], 0 : shape[1]]
            turns = (x / (FINE * TIMES) + part.get("twist", 0) * (shape[0] / 2 - y) / (FINE * TIMES)) / step
            own *= 0.80 + 0.20 * np.abs(np.sin(np.pi * turns)) ** 0.6
        own = np.where(mask > 0, own + part.get("lies", 0), 0)
        over = own > relief
        relief = np.where(over, own, relief)
        solid |= mask > 0
        if chased := part.get("chased"):
            # Lines at even steps from the edge, broken where the hand was lifted.
            ring = np.abs((deep / chased) % 1 - 0.5) * 2
            cut = eased(ring, 0.62, 0.92) * (deep > chased * 0.45) * (deep < chased * part.get("lines", 2.5))
            lines = np.where(over, cut, lines)
        else:
            lines = np.where(over, 0, lines)
        colour = part.get("inlay")
        inlaid = np.where(over, eased(deep, 0.12, 0.2) if colour else 0, inlaid)
        if colour:
            inlay[over] = INLAY[colour]
    small = (wide, high)
    noise = np.random.default_rng(sum(map(ord, name))).normal(size=shape).astype(np.float32)
    brushed = blur(noise, 1.2, 26) * 6 + blur(noise, 3, 9) * 5
    relief -= lines * 0.035
    gy, gx = np.gradient(blur(relief, 2.0), 1 / (FINE * TIMES))
    # What faces up catches a little of the sky, and hollows stay dark. The rest of the light is the map's.
    hollow = blur(relief, 14) - relief
    light = 0.55 + 0.20 * np.tanh(1.3 * (gy * 0.8 - gx * 0.35))
    light += 0.8 * np.clip(-hollow, 0, 0.14) - 1.5 * np.clip(hollow, 0, 0.2)
    light = np.clip(light - 0.34 * lines + 0.10 * brushed, 0, 1)
    paint = np.stack([np.interp(light, STOPS, GILT[:, channel]) for channel in range(3)], -1).astype(np.float32)
    share = inlaid[..., None] * 0.9
    paint = paint * (1 - share) + inlay * (0.45 + 1.1 * light[..., None]) * share
    cover = cv2.resize(np.float32(solid), small, interpolation=cv2.INTER_AREA)
    around = blur(paint * solid[..., None], 2.5) / np.maximum(blur(np.float32(solid), 2.5)[..., None], 1e-3)
    paint = cv2.resize(np.float32(np.where(solid[..., None], paint, around)), small, interpolation=cv2.INTER_AREA)
    near = blur(cover, 1.6)[..., None]
    grown = blur(paint * cover[..., None], 1.6) / np.maximum(near, 1e-3)
    sure = eased(cover, 0.6, 0.98)[..., None]
    body = cv2.resize(np.float32(body), small, interpolation=cv2.INTER_AREA)
    return Arm(np.clip(paint * sure + grown * (1 - sure), 0, 1), cover, body)
