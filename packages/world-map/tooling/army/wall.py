"""Draws the wall that lies bare once the outer ice has fallen, for the painters. After `untouched/make.sh`.

    uv run army/wall.py WINDOW
    uv run army/wall.py break

The army of `ranks.py` stands in it. What shines on the ice before that, the broken faces of the glacier and the ruins
at the foot of the wall were laid down by hand (`traced.toml`) and are drawn here as plain forms. Writes
`<window>-before.webp`, what the painter of that window is shown. With `break` it cuts the fresh face to the right of
the wall out of the finished painting instead, and writes `break-like.webp`, after which broken ice is painted.
"""

import sys

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt
from scipy.spatial import ConvexHull

import ranks
from kit.paths import made, original
from kit.pictures import blur, bytes_of, eased, read
from space import COS, FOOT, FRONT, MADE, SIN, SITE, TO_LIGHT, TO_PAINTER, TRACED, WALL, View, noise, through

ICE, RUINS, WINDOWS = TRACED["ice"], TRACED["ruins"], TRACED["windows"]
SHOWN = 3600, 2400
# A clean fracture in the outer ice from its shadow to its light, and snow: blue, green and red.
FRACTURE = np.float32([[0.50, 0.36, 0.15], [0.70, 0.55, 0.31], [0.85, 0.73, 0.54]])
SNOW = np.float32([0.94, 0.91, 0.89])
HILLS = through(RUINS["hills"])
# Where on the painted wall there is nothing but freshly broken ice, and how much larger it is shown.
BROKEN, LARGER = np.s_[900:2500, 4180:4760], 1.5


def untouched(view: View) -> np.ndarray:
    """The land as it is before, from 0 to 1."""
    whole = read(made(MADE / "untouched/new.png", "army/untouched/make.sh")).astype(np.float32) / 255
    west, _, east, north = SITE
    own = whole.shape[1] / (east - west)
    step = own / view.scale
    whole = blur(whole, 0.42 * step) if step > 1.2 else whole
    place = [[step, 0, (view.west - west) * own], [0, step, (north - view.north) * own]]
    place = np.float32(place) + np.float32([[0, 0, step / 2 - 0.5]])
    how = cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP
    return np.clip(cv2.warpAffine(whole, place, view.size, flags=how, borderMode=cv2.BORDER_REPLICATE), 0, 1)


def over(picture: np.ndarray, colour: np.ndarray, cover: np.ndarray) -> np.ndarray:
    return picture * (1 - cover[..., None]) + colour * cover[..., None]


def shape(picture: np.ndarray, view: View, outline: np.ndarray, colour: np.ndarray, soft: float = 0.0) -> None:
    """Fills an outline of the map with a colour, on the picture itself. Its edge is so many map units soft."""
    spots = view.on(outline) - 0.5
    beyond = 3 + int(3 * soft * view.scale)
    (x0, y0), (x1, y1) = np.floor(spots.min(0)).astype(int) - beyond, np.ceil(spots.max(0)).astype(int) + beyond
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, view.width), min(y1, view.height)
    if x1 <= x0 or y1 <= y0:
        return
    mask = np.zeros((y1 - y0, x1 - x0), np.uint8)
    cv2.fillPoly(mask, [np.int32(np.round((spots - [x0, y0]) * 16))], 255, cv2.LINE_AA, 4)
    cover = mask.astype(np.float32) / 255
    cover = blur(cover, soft * view.scale) if soft else cover
    picture[y0:y1, x0:x1] = over(picture[y0:y1, x0:x1], colour, cover)


def between(light: np.ndarray) -> np.ndarray:
    """A fracture so light, from 0 to 2."""
    low, up = np.clip(light, 0, 1)[..., None], np.clip(light - 1, 0, 1)[..., None]
    return (FRACTURE[0] * (1 - low) + FRACTURE[1] * low) * (1 - up) + FRACTURE[2] * up


class Wall:
    def __init__(self, view: View) -> None:
        self.view = view
        self.east, self.north = view.places
        ragged = 1.7 * noise(view, 7, 21) + 0.8 * noise(view, 2.8, 22)
        # No edge of it is quite straight.
        self.inside = eased(blur(view.filled(WALL["outline"]), 1.4 * view.scale) + ragged * 0.09, 0.44, 0.56)

    def seen_through(self) -> np.ndarray:
        """The army behind the face of the ice. That did not break, so there are no cracks in it: only what the sky
        throws back on it, and where it is cloudy."""
        view, scale = self.view, self.view.scale
        army = np.ascontiguousarray(ranks.draw(view), np.float32)
        sky, cloudy = np.float32([0.82, 0.70, 0.52]), np.float32([0.80, 0.67, 0.47])
        for sheen in ICE["sheens"]:
            cover = (
                blur(view.filled(sheen["outline"]), 2.2 * scale) * (0.75 + 0.35 * noise(view, 40, 65)) * sheen["strong"]
            )
            army = over(army, sky, np.float32(np.clip(cover, 0, 1)))
        # Below the snowfield and beside the ice that still stands it is cloudy, in folds that run down.
        bare = self.inside > 0.5
        near = np.float32(distance_transform_edt(bare) / scale)
        folds = 0.62 + 0.55 * noise(view, 5.5, 66, tall=6) + 0.30 * noise(view, 2.4, 67, tall=7)
        top = np.clip(np.float32(FRONT(self.east)) + 9 - self.north, 0, None)
        veil = 0.62 * np.exp(-((top / 13) ** 1.4)) * np.clip(folds, 0, 1.2) + 0.55 * np.exp(-near / 7.0) * np.clip(
            folds, 0.2, 1
        )
        army = over(army, cloudy, np.float32(np.clip(veil, 0, 0.8)))
        frost = eased(noise(view, 60, 31) * 0.7 + noise(view, 19, 32) * 0.4, 0.50, 1.15) * 0.20
        # Nothing veils the first banner.
        frost = frost * (1 - np.exp(-(((self.east + 875) / 85) ** 2) - ((self.north - 1640) / 62) ** 2))
        return over(army, np.float32([0.84, 0.72, 0.54]), np.float32(frost))

    def edges(self, picture: np.ndarray) -> np.ndarray:
        """Where the ice that still stands broke off one sees how thick it is, in clean upright planes."""
        view, random = self.view, np.random.default_rng(23)
        picture = np.ascontiguousarray(picture, np.float32)
        # The shadow of the ice around falls on the wall.
        bare = self.inside > 0.5
        near = np.float32(distance_transform_edt(bare) / view.scale)
        top = np.float32(FRONT(self.east)) - self.north
        shade = 0.40 * np.exp(-near / 4.0) + 0.22 * np.exp(-np.clip(top, 0, None) / 7.0)
        picture *= (1 - np.clip(shade, 0, 0.72) * bare)[..., None]
        for face in WALL["faces"]:
            spots = np.array(face["outline"], float)
            shape(picture, view, spots, between(np.float32(face["light"])))
            # A plane is a little lighter towards its upper left.
            half = spots * 0.55 + spots[np.argmin(spots @ [1.0, -0.6])] * 0.45
            shape(picture, view, half, between(np.float32(min(face["light"] + 0.22, 2))), 1.2)
        # Over the wall the snowfield ends in upright pieces of unlike width, some of them hanging over.
        lip = np.array([spot for spot in WALL["outline"] if spot[1] > FRONT(spot[0]) - 6], float)
        lip = lip[np.argsort(lip[:, 0])]
        east = lip[0, 0]
        while east < lip[-1, 0]:
            wide, high = random.uniform(5, 15), random.uniform(5, 15)
            ends = np.array([east, min(east + wide, lip[-1, 0])])
            below = np.interp(ends, *lip.T) - random.uniform(-1.5, 2.5)
            above = below + high + random.normal(0, 1.2, 2)
            outline = np.array(
                [[ends[0], below[0]], [ends[1], below[1]], [ends[1] + 0.8, above[1]], [ends[0] + 0.8, above[0]]]
            )
            shape(picture, view, outline, between(np.float32(random.uniform(0.55, 1.65))))
            cap = np.array(
                [
                    [ends[0], above[0] - 1.2],
                    [ends[1] + 1, above[1] - 1.2],
                    [ends[1] + 1, above[1] + 3],
                    [ends[0], above[0] + 3],
                ]
            )
            shape(picture, view, cap, SNOW, 0.8)
            east += wide
        return picture

    def ruins(self, picture: np.ndarray) -> np.ndarray:
        """Blocks of ice in heaps of snow, and the hills before them."""
        view, land = self.view, picture.copy()
        foot = FOOT(self.east).astype(np.float32)
        there = eased(self.east, -1046, -1000) * (1 - eased(self.east, -530, -480))
        # The heap is higher at both ends, where more ice fell.
        heap = foot + 10 + 12 * np.exp(-(((self.east + 990) / 50) ** 2)) + 12 * np.exp(-(((self.east + 545) / 46) ** 2))
        heap = heap + 7 * noise(view, 34, 51) + 3 * noise(view, 11, 52) - self.north
        snow = (
            SNOW * 0.88
            - np.float32([0.10, 0.17, 0.24])
            * (0.55 * np.clip(heap / 60, 0, 1) + 0.34 * eased(noise(view, 16, 53), -0.5, 0.8))[..., None]
        )
        picture = over(picture, snow, np.float32(eased(heap, -1.5, 2.5) * (1 - eased(heap, 46, 78)) * there * 0.97))
        picture, random = np.ascontiguousarray(picture, np.float32), np.random.default_rng(9)
        small = []
        for east, north, long, _, _, _ in RUINS["blocks"]:
            for _ in range(11):
                size, x = (
                    3.0 + 11 * random.random() ** 2.4,
                    float(np.clip(east + random.normal(0, 0.62 * long), -1022, -508)),
                )
                # They lie on the heap, and none hangs before the wall.
                y = min(north - 5 + random.normal(0, 7.5), float(FOOT(x)) + 7)
                small.append([x, y, size * 1.3, size, size, random.uniform(0, 180)])
        for block in sorted([*RUINS["blocks"], *small], key=lambda one: -one[1]):
            self.block(picture, block, random)
        # Mist lies over their feet, and the hills stand before all of it.
        low = eased(foot - 14 + 14 * noise(view, 50, 54) - self.north, 0, 44) * there
        picture = over(picture, np.float32([0.70, 0.60, 0.48]), np.float32(low * (0.46 + 0.25 * noise(view, 28, 55))))
        hills = eased(HILLS(self.east).astype(np.float32) - self.north, -2, 3)
        return over(picture, land, np.float32(hills))

    def block(self, picture: np.ndarray, block: list, random: np.random.Generator) -> None:
        """A block of ice as it has come to rest: a broken solid with many flat sides, tilted, half sunk into the
        snow."""
        east, north, *size, turned = block
        # Some spots in a box, pressed outwards: it stays blocky, and yet no corner is right.
        spots = random.uniform(-1, 1, (15, 3))
        spots = np.sign(spots) * np.abs(spots) ** 0.55 * np.array(size) * 0.56
        for axis, angle in ((0, random.normal(0, 0.26)), (1, random.normal(0, 0.26)), (2, np.radians(turned))):
            c, s = np.cos(angle), np.sin(angle)
            turn = np.eye(3)
            others = [q for q in range(3) if q != axis]
            turn[np.ix_(others, others)] = [[c, -s], [s, c]]
            spots = spots @ turn.T
        hull = ConvexHull(spots)
        seen = np.stack([spots[:, 0] + east, spots[:, 1] * SIN + spots[:, 2] * COS + north], 1)
        tone = random.uniform(-0.12, 0.10)
        for corner, facing in zip(hull.simplices, hull.equations[:, :3], strict=True):
            if np.dot(facing, TO_PAINTER) <= 0:
                continue
            snowy = float(eased(facing[2], 0.70, 0.92))
            colour = (
                between(np.float32(np.clip(0.82 + 1.15 * np.dot(facing, TO_LIGHT) + tone, 0, 2))) * (1 - snowy)
                + SNOW * 0.95 * snowy
            )
            shape(picture, self.view, seen[corner], colour)
        low, wide = seen[:, 1].min(), 0.60 * np.ptp(seen[:, 0])
        angle = np.linspace(0, 6.28, 24)
        drift = np.stack([east + wide * np.cos(angle), low + 0.05 * wide + 0.17 * wide * np.sin(angle)], 1)
        shape(picture, self.view, drift, SNOW * 0.88 - np.float32([0.03, 0.07, 0.11]), 0.05 * wide)

    def drawn(self) -> np.ndarray:
        """All of it, over the land as it was."""
        picture = self.edges(over(untouched(self.view), self.seen_through(), np.float32(self.inside)))
        return np.clip(self.ruins(np.ascontiguousarray(picture, np.float32)), 0, 1)


def window(name: str) -> View:
    west, south, wide, high = WINDOWS[name]
    return View(west, south, west + wide, south + high, SHOWN[0] / wide)


def broken_ice() -> np.ndarray:
    face = read(original("army/wall.webp"))[BROKEN]
    return cv2.resize(face, None, fx=LARGER, fy=LARGER, interpolation=cv2.INTER_CUBIC)


if __name__ == "__main__":
    name = sys.argv[1]
    if name == "break":
        shown, picture = "break-like", broken_ice()
    else:
        shown, picture = f"{name}-before", bytes_of(Wall(window(name)).drawn())
    cv2.imwrite(str(MADE / f"{shown}.webp"), picture, [cv2.IMWRITE_WEBP_QUALITY, 101])
    print(f"{name}: {picture.shape[1]} x {picture.shape[0]}")
