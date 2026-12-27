"""Wheels that were painted from the front, built anew so that they can turn.

A painted wheel is never quite round, its teeth are uneven, and something always stands before it. But nobody sees it at
rest while the clock runs. So its paint is straightened into a strip along its rings, one good stretch of whole periods
is taken from that and repeated all round, and the light that lies on the painted wheel is put back as a veil that does
not turn. A strip has its rows from the hub outwards and its columns anticlockwise from the east.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass

import cv2
import numpy as np

from ground import CLOSEST, Point, carried_on, inside
from kit.painting import graded, painting
from kit.pictures import blur, disc, eased
from seen import seen

# A wheel is worked out twice as fine as it is shown. Columns of a strip to a degree, and pixels of the finished band to
# a map unit of the rim.
FINER, DEGREE, BAND = 2, 12, 12.8
SCALE = FINER * CLOSEST
# How many spots a veil has round the wheel, and from the hub outwards.
VEIL = 72, 10
LUMA = np.float32([0.114, 0.587, 0.299])

type Ring = tuple[float, float, float, float, float]
type Curve = Callable[[np.ndarray], np.ndarray]


@dataclass
class Wheel:
    """The band goes round before the ground, and the front stands before it. The veil lies on it and rests. Colours are
    blue, green and red up to 1, with how much of each pixel counts behind them."""

    west: float
    north: float
    paint: np.ndarray
    ground: np.ndarray
    area: np.ndarray
    front: np.ndarray
    band: np.ndarray
    veil: np.ndarray
    # Each ring from the hub outwards, with the row of the band at which it lies.
    rings: list[tuple[float, ...]]


# ---- Rings


def ellipse_through(points: Sequence[Sequence[float]]) -> Ring:
    """Its middle, its half axes and how far it is tilted."""
    points = np.float32(points)
    middle = points.mean(0)
    (x, y), (across, along), tilt = cv2.fitEllipseDirect((points - middle) * 50)
    tilt, wide, high = np.deg2rad(tilt), across / 100, along / 100
    if abs(np.cos(tilt)) < 0.7071:
        tilt, wide, high = tilt - np.pi / 2, high, wide
    tilt = (tilt + np.pi / 2) % np.pi - np.pi / 2
    return float(x / 50 + middle[0]), float(y / 50 + middle[1]), float(wide), float(high), float(tilt)


def on_ring(ring: Ring, angle: np.ndarray, farther: np.ndarray | float = 0) -> tuple[np.ndarray, np.ndarray]:
    """The points of a ring at some angles, or a share of its size farther out."""
    east, north, wide, high, tilt = ring
    across, along = (1 + farther) * wide * np.cos(angle - tilt), (1 + farther) * high * np.sin(angle - tilt)
    return (
        east + across * np.cos(tilt) - along * np.sin(tilt),
        north + across * np.sin(tilt) + along * np.cos(tilt),
    )


class Strip:
    """Reads pictures of a wheel along its rings."""

    def __init__(self, west: float, north: float, rings: list[Ring], beside: list[Curve]) -> None:
        self.west, self.north, self.rings, self.beside = west, north, rings, beside
        self.sizes = [(ring[2] + ring[3]) / 2 for ring in rings]
        self.hub, self.rim = self.sizes[0], self.sizes[-1]
        self.first = self.hub / self.rim
        self.height = round((1 - self.first) * self.rim * SCALE * 1.5)
        self.width = 360 * DEGREE

    def row_of(self, size: float, height: float) -> int:
        """At which row a ring of this size lies, when all of them are so high."""
        return round((size - self.hub) / (self.rim - self.hub) * height)

    def at(self, picture: np.ndarray, east: np.ndarray, north: np.ndarray) -> np.ndarray:
        x, y = (east - self.west) * SCALE - 0.5, (self.north - north) * SCALE - 0.5
        how = cv2.INTER_CUBIC
        return cv2.remap(picture, x.astype(np.float32), y.astype(np.float32), how, borderMode=cv2.BORDER_REPLICATE)

    def of(self, picture: np.ndarray) -> np.ndarray:
        angle = ((np.arange(self.width) + 0.5) / self.width * 2 * np.pi)[None]
        heights = [self.row_of(size, self.height) for size in self.sizes]
        pieces = []
        rings = list(zip(self.rings, self.beside, heights, strict=True))
        for (ring, beside, top), (next_ring, next_beside, bottom) in zip(rings, rings[1:], strict=False):
            down = ((np.arange(top, bottom) + 0.5 - top) / (bottom - top))[:, None]
            inner = on_ring(ring, angle, beside(angle[0])[None])
            outer = on_ring(next_ring, angle, next_beside(angle[0])[None])
            pieces.append(self.at(picture, *(a * (1 - down) + b * down for a, b in zip(inner, outer, strict=True))))
        return np.vstack(pieces)


def followed(strip: Strip, line: np.ndarray, seen: np.ndarray, ring: Ring, told: dict) -> Curve:
    """How the painted ring runs beside its ellipse, as a share of its size: a smooth curve through the strongest line
    near it, wherever that can be seen."""
    reach, order, stiffness = told.get("reach", 0.5), told.get("order", 3), told.get("stiff", 6.0)
    count, size = 720, (ring[2] + ring[3]) / 2
    angle = np.arange(count) / count * 2 * np.pi
    farther = np.linspace(-reach, reach, 41) / size
    where = on_ring(ring, angle[None], farther[:, None])
    strong = blur(strip.at(line, *where), 1)
    best = farther[strong.argmax(0)]
    trusted = (strip.at(seen, *where).min(0) > 0.95) & (strong.max(0) > 0.35)

    def waves(angle: np.ndarray) -> np.ndarray:
        turns = [wave(turn * angle) for turn in range(1, order + 1) for wave in (np.cos, np.sin)]
        return np.stack([np.ones_like(angle), *turns], -1)

    curve = np.zeros(2 * order + 1)
    if trusted.sum() < count * 0.2:
        return lambda angle: 0 * angle
    for _ in range(10):
        known = waves(angle[trusted])
        curve = np.linalg.solve(known.T @ known + np.eye(len(curve)) * stiffness, known.T @ best[trusted])
        off = np.abs(waves(angle) @ curve - best)
        trusted &= off < max(0.2 * reach / size, np.quantile(off[trusted], 0.85))
    return lambda angle: waves(angle) @ curve


# ---- What a wheel is made of
#
# `rows` are shares of the outermost ring, angles are degrees, and `count` says how often something comes round. Each
# layer is drawn three times as large as the band. It gives its colours times its share, and its share.


@dataclass
class Sources:
    """The strips from which layers are taken: the metal of the wheel (colours times share, and share), and the paint as
    it is with all that lies on it."""

    metal: np.ndarray
    paint: np.ndarray
    first: float

    def row_of(self, share: float) -> float:
        return (share - self.first) / (1 - self.first) * len(self.metal)

    def rows_of(self, layer: dict, down: np.ndarray) -> np.ndarray:
        """The rows from which a layer is taken, so far down in it as a share of its height."""
        start, end = (self.row_of(share) for share in layer.get("take", layer["rows"]))
        return start + down * (end - start)


def read(strip: np.ndarray, degrees: np.ndarray, rows: np.ndarray) -> np.ndarray:
    round_again = np.concatenate([strip[:, -DEGREE * 4 :], strip, strip[:, : DEGREE * 4]], 1)
    columns = ((np.mod(degrees, 360) + 4) * DEGREE - 0.5).astype(np.float32)
    how = cv2.INTER_LINEAR
    return cv2.remap(round_again, columns, rows.astype(np.float32), how, borderMode=cv2.BORDER_REPLICATE)


def blurred_round(picture: np.ndarray, wide: float, high: float) -> np.ndarray:
    """A blur along the wheel, that has no beginning and no end."""
    width = picture.shape[1]
    return blur(np.concatenate([picture] * 3, 1), high, across=wide)[:, width : 2 * width]


def hoop(layer: dict, sources: Sources, down: np.ndarray, degrees: np.ndarray) -> np.ndarray:
    """A ring in the colours that it has on the average in a stretch of it. A little of the brushwork there goes round
    with it, there and back again, so that no seam comes in."""
    start, end = layer["of"]
    full, rows = (len(down), len(degrees)), sources.rows_of(layer, down)
    along, source = np.linspace(start, end, 400)[None].repeat(len(down), 0), rows.repeat(400, 1)
    colour = np.median(read(sources.paint, along, source), 1)
    share = np.median(read(sources.metal[..., 3], along, source), 1)
    solid = np.flatnonzero(share > 0.5)
    if layer.get("solid"):
        share = eased(np.minimum(down, 1 - down)[:, 0], 0, 0.06)
    elif len(solid):
        share[solid[0] : solid[-1] + 1] = 1
    times = max(1, round(180 / (end - start)))
    swing = start + np.abs((degrees * times / 360 * 2 + 1) % 2 - 1) * (end - start)
    swing, source = np.broadcast_to(swing[None], full), np.broadcast_to(rows, full)
    degree = len(degrees) / 360
    painted = read(sources.paint, swing, source)
    if layer.get("rough"):
        # Large enough to keep the brushwork as it was painted.
        metal = read(sources.metal[..., 3], swing, source)[..., None]
        painted = painted * metal + colour[:, None] * (1 - metal)
        even = np.maximum(blurred_round(painted @ LUMA, 9 * degree, 0.1), 0.02)
        painted = painted * np.clip(np.median(painted @ LUMA, 1, keepdims=True) / even, 0.6, 1.7)[..., None]
        inner = eased(np.minimum(down, 1 - down), 0.02, 0.16)[..., None]
        painted = np.clip(painted * inner + colour[:, None] * (1 - inner), 0, 1)
        return np.dstack([painted * share[:, None, None], np.broadcast_to(share[:, None], full)])
    # What is finer than three pixels are only the steps of a painted curve.
    brushwork = blurred_round(painted @ LUMA, 3 * FINE / np.mean(layer["rows"]), 0.1)
    brushwork = np.clip(brushwork / np.maximum(blurred_round(brushwork, 14 * degree, 0.1), 0.02), 0.84, 1.16)
    plain = np.broadcast_to((colour * share[:, None])[:, None], (*full, 3))
    return np.dstack([plain * brushwork[..., None], np.broadcast_to(share[:, None], full)])


def spokes(layer: dict, sources: Sources, down: np.ndarray, degrees: np.ndarray) -> np.ndarray:
    """One spoke or stub, cut from between two lines and set upright. `inner` and `outer` say where these run at its two
    ends."""
    period = 360 / layer["count"]
    off = degrees % period - period / 2
    left, right = (inner + down * (outer - inner) for inner, outer in zip(layer["inner"], layer["outer"], strict=True))
    half = np.minimum((right - left) / 2, period / 2)
    rows = np.broadcast_to(sources.rows_of(layer, down), (len(down), len(degrees)))
    out = read(sources.metal, (left + right) / 2 + off[None], rows)
    out = out * eased(half - np.abs(off)[None], 0, 0.35)[..., None]
    return np.roll(out, round(-period / 2 / 360 * len(degrees)), 1)


def teeth(layer: dict, sources: Sources, down: np.ndarray, degrees: np.ndarray) -> np.ndarray:
    """The teeth in a stretch that are most alike, one after the other all round, for no two are painted the same."""
    period = 360 / layer["count"]
    first, last = (int(sources.row_of(share)) for share in layer["rows"])
    middle, cells = alike(sources.metal, period, layer["of"], np.arange(first, last), layer["best"])
    # The two sides of a cell meet in the gap between two teeth, so they have to be the same there.
    off = np.abs(np.linspace(-1, 1, middle.shape[1]))[None, :, None]
    gap, seam = (middle[:, :1] + middle[:, -1:]) / 2, eased(off, 0.86, 1)

    def light(cell: np.ndarray) -> float:
        return float(cell[..., :3].sum() / max(cell[..., 3].sum() * 3, 1e-3))

    row = []
    for cell in cells:
        lit = cell[..., :3] * np.clip(light(middle) / max(light(cell), 0.02), 0.8, 1.25)
        row.append(np.dstack([lit, cell[..., 3]]) * (1 - seam) + gap * seam)
    row, wide = np.concatenate(row, 1).astype(np.float32), middle.shape[1]
    turned = degrees + period / 2
    which = np.floor(turned % 360 / period).astype(int) * 5 % len(cells)
    x = which * wide + ((turned % period - period / 2) / period + 0.5) * (wide - 1)
    full = len(down), len(degrees)
    x, y = np.broadcast_to(x[None], full), np.broadcast_to(down * (len(middle) - 1), full)
    return cv2.remap(row, x.astype(np.float32), y.astype(np.float32), cv2.INTER_LINEAR)


def alike(metal: np.ndarray, period: float, of: tuple[float, float], rows: np.ndarray, best: int) -> tuple:
    """The mean of those teeth in a stretch that are most alike, and these teeth."""
    start, end = of
    along = np.arange(start, end, 1 / DEGREE)
    grid = np.tile(along, (len(rows), 1)), np.tile(rows[:, None], (1, len(along)))
    line = read(metal[..., 3:], *grid).mean(0)
    line = line - np.convolve(np.pad(line, 60, mode="edge"), np.ones(121) / 121, "valid")
    phase = max(
        np.arange(0, period, 0.1), key=lambda at: np.interp(np.arange(start + at, end, period), along, line).mean()
    )
    middles = np.arange(start + phase, end - period * 0.6, period)
    middles = middles[middles > start + period * 0.6]
    across = np.linspace(-0.5, 0.5, int(period * DEGREE) * 2 + 1) * period

    def cell(middle: float) -> np.ndarray:
        return read(metal, (middle + across)[None].repeat(len(rows), 0), rows[:, None].repeat(len(across), 1))

    model = np.mean([cell(middle) for middle in middles], 0)
    shifts = np.arange(-0.3, 0.31, 0.05) * period
    for _ in range(4):
        # Each tooth is found again where it is most like the others.
        off = [[((cell(middle + shift) - model) ** 2).mean() for shift in shifts] for middle in middles]
        middles = middles + shifts[np.argmin(off, 1)]
        cells = np.array([cell(middle) for middle in middles])
        unlike = ((cells[:, None] - cells[None]) ** 2).mean((2, 3, 4))
        core = np.argmin(np.sort(unlike, 1)[:, :best].mean(1))
        nearest = np.argsort(unlike[core])[:best]
        model = cells[nearest].mean(0)
    return model, cells[nearest]


def signs(layer: dict, sources: Sources, down: np.ndarray, degrees: np.ndarray) -> np.ndarray:
    """A ring that keeps all of its own paint. Only the light is taken out of it."""
    painted = read(sources.paint, *np.broadcast_arrays(degrees[None], sources.rows_of(layer, down)))
    light = blurred_round(painted @ LUMA, len(degrees) / 9, 0.18 * len(down))
    painted *= (light.mean(1, keepdims=True) / np.maximum(light, 0.02))[..., None]
    return np.dstack([painted, np.ones_like(painted[..., 0])])


LAYERS = {"hoop": hoop, "spokes": spokes, "teeth": teeth, "signs": signs}
# The band is drawn so many times as large as it is kept.
FINE = 3


def band_of(layers: list[dict], sources: Sources, width: int, height: int) -> np.ndarray:
    """All layers over each other, for once round the wheel."""
    out = np.zeros((height * FINE, width * FINE, 4), np.float32)
    degrees = (np.arange(width * FINE) + 0.5) / (width * FINE) * 360
    for layer in layers:
        top, bottom = (round((share - sources.first) / (1 - sources.first) * height * FINE) for share in layer["rows"])
        shown = np.arange(max(0, top), min(height * FINE, bottom))
        down = ((shown + 0.5 - top) / (bottom - top))[:, None]
        drawn = LAYERS[layer["kind"]](layer, sources, down, degrees)
        drawn = np.clip(drawn, 0, 1)
        out[shown] = drawn + out[shown] * (1 - drawn[..., 3:])
    out = cv2.resize(out, (width, height), interpolation=cv2.INTER_AREA)
    # The tips of the teeth end softly.
    out[-2:] *= np.float32([0.62, 0.1])[:, None, None]
    return out


def veil_of(metal: np.ndarray, sight: np.ndarray, band: np.ndarray, first: float) -> np.ndarray:
    """The light that lies on the painted wheel, told from the one that was built anew, as a thin veil: its colour and
    how dense it is, over the angle and from the hub outwards."""
    height, width = metal.shape[:2]
    wide, high = 15 * DEGREE, 0.055 / (1 - first) * height

    def even(picture: np.ndarray) -> np.ndarray:
        tall = blur(picture, high, across=0.1)
        tall = np.concatenate([tall[:, -4 * wide :], tall, tall[:, : 4 * wide]], 1)
        return blur(tall, 0.1, across=wide)[:, 4 * wide : -4 * wide]

    def far(picture: np.ndarray) -> np.ndarray:
        size = int(120 * DEGREE) | 1, int(high * 4) | 1
        return cv2.blur(np.concatenate([picture] * 3, 1), size)[:, width : 2 * width]

    colour, share = even(metal[..., :3] * sight[..., None]), even(metal[..., 3] * sight)
    known = eased(share, 0.02, 0.10)[..., None]
    painted = colour / (share[..., None] + 1e-4) * known + far(colour) / (far(share)[..., None] + 1e-4) * (1 - known)
    mean = blur(cv2.resize(band, (360, height), interpolation=cv2.INTER_LINEAR).mean(1), high, across=0.1)
    made = (mean[:, :3] / (mean[:, 3:] + 1e-4))[:, None]
    darker, lighter = 1 - painted / np.maximum(made, 0.02), (painted - made) / np.maximum(1 - made, 0.02)
    dense = np.clip(np.where(painted < made, darker, lighter).max(2) * 1.02, 0.004, 0.94)[..., None]
    light = np.clip((painted - (1 - dense) * made) / dense, 0, 1)
    veil = cv2.resize(np.dstack([light * dense, dense]).astype(np.float32), VEIL, interpolation=cv2.INTER_AREA)
    veil[..., :3] /= veil[..., 3:]
    return np.clip(veil, 0, 1)


# ---- The whole wheel


def warmth(paint: np.ndarray, gold: tuple[float, float]) -> np.ndarray:
    return eased(paint[..., 2] - paint[..., 0], *gold)


class Painted:
    """A wheel as it was painted, on a piece of the painting, with all that `things.toml` tells of it."""

    def __init__(self, told: dict) -> None:
        self.told = told
        self.west, south, east, self.north = told["look"]
        width, height = round((east - self.west) * SCALE), round((self.north - south) * SCALE)
        self.shape = height, width
        # Its own metal comes from the painting itself. What stays of the painting around it is taken as the reader sees
        # it.
        piece = self.west, self.north - height / SCALE, self.west + width / SCALE, self.north
        self.paint = graded(painting(*piece, SCALE)).astype(np.float32)
        self.around = seen(self.west, self.north, width, height, SCALE)
        self.light, gold = self.paint @ LUMA, warmth(self.paint, told.get("gold", (-0.1, 0.04)))
        # A ring is told as an ellipse, or by points that lie on it.
        rings = [
            ellipse_through(ring) if isinstance(ring[0], tuple) else tuple(map(float, ring)) for ring in told["rings"]
        ]
        self.front = np.max([np.zeros(self.shape, np.float32), *map(self.area_of, told.get("hides", []))], 0)
        line = blur(self.light if told.get("line") == "light" else gold * self.paint.max(2), 0.7)
        self.strip = Strip(self.west, self.north, rings, [])
        self.strip.beside = [
            followed(self.strip, line, 1 - self.front, ring, told)
            if number in told["follow"]
            else lambda angle: 0 * angle
            for number, ring in enumerate(rings)
        ]
        self.area = self._area()
        self.metal = self._metal(gold)

    def area_of(self, outline: Sequence[Point], soft: float = 0.8) -> np.ndarray:
        return blur(inside(outline, self.west, self.north, SCALE, self.shape), soft)

    def ring(self, number: int, farther: float, painted: bool = False) -> list[Point]:
        """The outline of a ring, or of what is painted along it."""
        angle = np.linspace(0, 2 * np.pi, 360, endpoint=False)
        farther = self.strip.beside[number](angle) + farther if painted else farther
        return list(zip(*on_ring(self.strip.rings[number], angle, farther), strict=True))

    def _area(self) -> np.ndarray:
        """All that turns. The paint at the hub stays where it is, and what is within a ring without a hub is no part of
        it."""
        area = self.area_of(self.ring(-1, 0.012))
        if "hub" in self.told:
            self.front = np.maximum(self.front, self.area_of(self.ring(0, self.told["hub"], painted=True)))
        elif self.strip.first > 0.08:
            area = np.clip(area - self.area_of(self.ring(0, 0, painted=True), 0.6), 0, 1)
        return np.max([area, *map(self.area_of, self.told.get("patch", []))], 0)

    def _metal(self, gold: np.ndarray) -> np.ndarray:
        """How much of each pixel is metal: what is warm, and lines that stand out from a plate by their light alone."""
        if "engraved" not in self.told:
            return gold
        plate = cv2.medianBlur((np.clip(self.light, 0, 1) * 255).astype(np.uint8), 31)
        plate = cv2.erode(plate, np.ones((3, 3))).astype(np.float32) / 255
        return np.maximum(gold, eased(self.light - blur(plate, 8), *self.told["engraved"]))


def ground_between(wheel: Painted) -> np.ndarray:
    """What shows between the spokes: the open paint there, without the shadows of the wheel, carried on evenly under
    all of it. Nothing shows through a plate with signs on it, so there its own paint goes on."""
    plate, light = wheel.told.get("plate", False), wheel.light
    never = (wheel.front > 0.05) | (wheel.area < 0.02)
    free = (cv2.dilate(wheel.metal, disc(2 * int(0.26 * SCALE) + 1)) < 0.1) & ~never
    brightest = cv2.dilate(np.where(free, light, 0).astype(np.float32), disc(2 * int(1.4 * SCALE) + 1))
    known = free & ((light > 0.62 * brightest) | plate)
    reaches = (0.3, 0.7, 1.6, 4, 9) if plate else (1.5, 3, 6, 12)
    ground = carried_on(wheel.paint, known, [reach * SCALE for reach in reaches], gain=12).astype(np.float32)
    if "between" in wheel.told:
        # One colour for all of it, from between two rings.
        inner, outer = (wheel.area_of(wheel.ring(-1, share - 1)) > 0.5 for share in wheel.told["between"])
        ground[:] = np.median(wheel.paint[outer & ~inner & (wheel.metal < 0.2)], 0)
    return ground


def ground_behind(wheel: Painted, between: np.ndarray, darker: np.ndarray, near: np.ndarray) -> np.ndarray:
    """Beyond the rim the painting itself goes on, without the teeth that were painted there."""
    rim = wheel.area_of(wheel.ring(-1, wheel.told.get("rim", 0.9) - 1), 0.1 * SCALE)[..., None]
    painted = np.maximum(wheel.metal, eased(darker, 0.02, 0.08) * eased(near, 0.05, 0.4))
    painted = (cv2.dilate(painted, disc(2 * int(0.1 * SCALE) + 1)) > 0.15) & (wheel.area > 0.01)
    painted &= wheel.told.get("beyond", True)
    reaches = [reach * SCALE for reach in (0.15, 0.4, 1, 3)]
    without = carried_on(wheel.around, ~painted & (wheel.front < 0.05), reaches, gain=12)
    hole = blur(painted.astype(np.float32), 0.06 * SCALE)[..., None]
    beyond = wheel.around * (1 - hole) + without * hole
    return np.clip(between * rim + beyond * (1 - rim), 0, 1)


def hazed(veil: np.ndarray, ground: np.ndarray, mist: list[list[float]]) -> np.ndarray:
    """Where a wheel sinks into haze, the veil takes the colour of the ground there: from and to which angle, and how
    dense it is at the hub and at the rim."""
    across, high = VEIL
    haze = cv2.resize(cv2.blur(ground, (15 * DEGREE, 9)), VEIL, interpolation=cv2.INTER_AREA)
    degrees = (np.arange(across) + 0.5) * 360 / across
    for start, end, *dense in mist:
        away = np.abs((degrees - (start + end) / 2 + 180) % 360 - 180)
        much = np.linspace(dense[0], dense[-1], high)[:, None, None]
        much = much * eased((end - start) / 2 - away, -14, 14)[None, :, None]
        share = veil[..., 3:]
        whole = much + share * (1 - much)
        colour = (haze * much + veil[..., :3] * share * (1 - much)) / np.maximum(whole, 1e-3)
        veil = np.dstack([colour, whole])
    return veil.astype(np.float32)


def build(told: dict) -> Wheel:
    wheel = Painted(told)
    strip, paint = wheel.strip, wheel.paint
    between = ground_between(wheel)
    # Metal, and its shade on what lies behind it, with the colour that it has without that.
    near, darker = cv2.dilate(wheel.metal, disc(2 * int(0.16 * SCALE) + 1)), between @ LUMA - wheel.light
    share = np.maximum(wheel.metal, eased(darker, 0.03, 0.13) * eased(near, 0.05, 0.5) * 0.9).astype(np.float32)
    colour = np.clip(between + (paint - between) / np.maximum(share, 0.25)[..., None], 0, 1)
    colour, share, plain, sight = (np.clip(strip.of(m), 0, 1) for m in (colour, share, paint, 1 - wheel.front))
    own = np.dstack([colour * share[..., None], share]).astype(np.float32)

    turn = 2 * np.pi * np.sqrt((strip.rings[-1][2] ** 2 + strip.rings[-1][3] ** 2) / 2)
    size = round(turn * BAND / 8) * 8, round((1 - strip.first) * strip.rim * BAND)
    band = band_of(told["layers"], Sources(own, plain, strip.first), *size)
    band[..., :3] /= np.maximum(band[..., 3:], 1e-3)
    ground = ground_behind(wheel, between, darker, near)
    seen_band = np.dstack([band[..., :3] * band[..., 3:], band[..., 3]])
    veil = veil_of(own, eased(sight, 0.6, 0.95), seen_band, strip.first)
    veil = hazed(veil, np.clip(strip.of(ground), 0, 1), told.get("mist", []))
    front = wheel.front * np.clip(wheel.area * 4, 0, 1)
    rings = [(*ring, strip.row_of(size, len(band))) for ring, size in zip(strip.rings, strip.sizes, strict=True)]
    return Wheel(*(wheel.west, wheel.north, wheel.around, ground, wheel.area, front), np.clip(band, 0, 1), veil, rings)
