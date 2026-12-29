"""What the red dusk has to know of every spot of the canyon, out of the published map and a few outlines.

    uv run python -m duel.dusk

It writes `dusk.png` to `.daoyuan/world-map/duel`: in red what stands before the light and the gears, in green how much
an edge catches of that light, in blue how far the dusk goes. `shafts.png` says in greys how the light spreads in the
dusty air past all that stands before it.
"""

import tomllib

import cv2
import numpy as np

from kit.chart import chart
from kit.facts import facts
from kit.paths import ART, MADE, TOOLING
from kit.pictures import blur, bytes_of, disc, eased, grey, read

TRACED = tomllib.loads((TOOLING / "duel/traced.toml").read_text())
DUEL = facts()["duel"]
WEST, SOUTH, EAST, NORTH = DUEL["dusk"]
WIDE = DUEL["duskSize"][0]
SCALE = WIDE / (EAST - WEST)
# How many times smaller the picture of the light in the air is.
COARSE = 4
# So far from a traced line its true edge is looked for, in map units.
ASTRAY = 2.4


def drawn(line: list[list[float]], shape: tuple[int, int]) -> np.ndarray:
    """What lies within an outline, from 0 to 1."""
    mask = np.zeros(shape, np.uint8)
    corners = np.array([[(x - WEST) * SCALE, (NORTH - y) * SCALE] for x, y in line])
    cv2.fillPoly(mask, [np.int32(corners * 16)], 255, cv2.LINE_AA, 4)
    return np.float32(mask) / 255


def front(shape: tuple[int, int]) -> np.ndarray:
    """What the map already keeps free of drifting mist here: the outline of every blade, as finely as it is painted."""
    outline = np.float32(read(ART / "fronts/jianzhong.avif")[..., 2]) / 255
    east, north, half = facts()["windows"]["jianzhong"]
    fine = len(outline) / (2 * half)
    left, top = (WEST - east + half) * fine, (north + half - NORTH) * fine
    place = np.float32([[fine / SCALE, 0, left], [0, fine / SCALE, top]])
    how = cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
    return cv2.warpAffine(outline, place, shape[::-1], flags=how, borderValue=1)


def broken(solid: np.ndarray) -> np.ndarray:
    """The ends of both cliffs, torn into ledges and columns where the mist of the painting hides their true edge."""
    rows = NORTH - np.arange(len(solid)) / SCALE
    y, x = np.mgrid[0 : solid.shape[0], 0 : solid.shape[1]].astype(np.float32)
    for seed, where in enumerate(TRACED["ragged"], 11):
        chance = np.random.default_rng(seed)
        spots = np.cumsum(chance.uniform(0.7, 5.2, 40)) + where["from"]
        # A ledge juts out at once and falls away slowly below.
        juts = chance.uniform(-0.75, 1, 40)
        knots = np.repeat(spots, 2) + np.tile([0, 0.25], 40)
        coarse = np.interp(rows, knots, np.repeat(np.append(juts[1:], 0), 2) * np.tile([0.45, 1], 40))
        fine = np.interp(rows, np.linspace(where["from"], where["to"], 90), chance.uniform(-0.22, 0.22, 90))
        ends = eased(rows, where["from"], where["from"] + 4) * eased(-rows, -where["to"], -where["to"] + 2)
        near = eased(-np.abs(WEST + x / SCALE - where["east"]), -7, -3.5)
        out = (coarse + fine) * where["out"] * ends * SCALE
        solid = cv2.remap(
            solid, np.float32(x - out[:, None] * near), y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
        )
    return solid


def thin(shape: tuple[int, int]) -> np.ndarray:
    """The far blades in the mist at the foot of the cliff."""
    mask = np.zeros(shape, np.uint8)
    for x, y, to_x, to_y, wide, guard in TRACED["thin"]:
        a, b = (
            np.array([(x - WEST) * SCALE, (NORTH - y) * SCALE]),
            np.array([(to_x - WEST) * SCALE, (NORTH - to_y) * SCALE]),
        )
        aside = np.array([a[1] - b[1], b[0] - a[0]]) / np.hypot(*(b - a))
        middle, reach = a + (b - a) * guard, 1.5 * wide * SCALE
        for ends, width in (
            ((a, middle), 0.55),
            ((middle, b), 1),
            ((middle - aside * reach, middle + aside * reach), 0.5),
        ):
            cv2.line(
                mask,
                *(np.int32(end * 16).tolist() for end in ends),
                255,
                max(round(width * wide * SCALE), 1),
                cv2.LINE_AA,
                4,
            )
        cv2.circle(mask, np.int32(a * 16).tolist(), round(0.45 * wide * SCALE * 16), 255, -1, cv2.LINE_AA, 4)
    # They sink into the mist.
    rows = NORTH - np.arange(shape[0], dtype=np.float32) / SCALE
    return np.float32(mask) / 255 * eased(rows, 55, 64)[:, None]


def before(land: np.ndarray) -> np.ndarray:
    """What stands before the gears: the outline snapped to the paint, and every blade that rises into the open."""
    shape = land.shape[:2]
    inside = drawn(TRACED["open"], shape) > 0.5
    astray = disc(int(2 * ASTRAY * SCALE) | 1)
    marks = np.where(inside, cv2.GC_PR_BGD, cv2.GC_PR_FGD).astype(np.uint8)
    marks[cv2.erode(np.uint8(inside), astray, borderValue=1) > 0] = cv2.GC_BGD
    marks[cv2.erode(np.uint8(~inside), astray, borderValue=1) > 0] = cv2.GC_FGD
    rows, columns = np.flatnonzero(inside.any(1)), np.flatnonzero(inside.any(0))
    rim = int(6 * SCALE)
    piece = np.s_[max(0, rows[0] - rim) : rows[-1] + rim, max(0, columns[0] - rim) : columns[-1] + rim]
    part = marks[piece].copy()
    cv2.setRNGSeed(1)
    cv2.grabCut(bytes_of(land[piece]), part, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
    solid = np.float32(~inside)
    solid[piece] = (part == cv2.GC_FGD) | (part == cv2.GC_PR_FGD)
    # What hangs in the open without the land is a stain.
    count, pieces, sizes, _ = cv2.connectedComponentsWithStats(np.uint8(solid))
    for one in range(1, count):
        if sizes[one, cv2.CC_STAT_AREA] < 400:
            solid[pieces == one] = 0
    return broken(solid)


def solids(land: np.ndarray) -> np.ndarray:
    """All that stands before the red light, with every blade that rises into it."""
    shape = land.shape[:2]
    near = np.maximum.reduce([drawn(line, shape) for line in TRACED["blades"]])
    shoulder = blur(np.maximum.reduce([drawn(line, shape) for line in TRACED["shoulder"]]), 0.7)
    blades = np.maximum(front(shape) * eased(blur(near, 4), 0.35, 0.65), shoulder)
    # The mist at the foot of the cliff is lit where it is thick in the paint, and never as much as the open.
    thick = eased(blur(grey(land), 0.8 * SCALE), 0.40, 0.62)
    lets_through = 0.78 * thick * eased(blur(drawn(TRACED["spills"], shape), 2.6 * SCALE), 0.12, 0.85)
    solid = np.maximum(blur(before(land), 0.8) * (1 - lets_through), np.maximum(blades, 0.8 * blur(thin(shape), 0.6)))
    gaps = np.maximum.reduce([drawn(line, shape) for line in TRACED["gaps"]])
    solid = solid * (1 - 0.9 * blur(gaps, 1.5) * eased(blur(grey(land), 1.5), 0.42, 0.56))
    solid = solid * (1 - 0.94 * blur(drawn(TRACED["misty"], shape), 4) * eased(blur(grey(land), 0.8), 0.55, 0.66))
    y, x = np.mgrid[0 : shape[0], 0 : shape[1]].astype(np.float32)
    begins, ends = (np.array(TRACED["thins_out"][name]) for name in ("from", "to"))
    way = ends - begins
    share = ((WEST + x / SCALE - begins[0]) * way[0] + (NORTH - y / SCALE - begins[1]) * way[1]) / (way @ way)
    return np.maximum(solid, eased(share))


def towards(shape: tuple[int, int]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The way from each spot to the light, to the right and down, and how far that is in map units."""
    y, x = np.mgrid[0 : shape[0], 0 : shape[1]].astype(np.float32)
    east, north = TRACED["light"]
    across, down = (east - WEST) * SCALE - x, (NORTH - north) * SCALE - y
    far = np.hypot(across, down)
    return across / np.maximum(far, 1), down / np.maximum(far, 1), far / SCALE


def looked(picture: np.ndarray, across: np.ndarray, down: np.ndarray, far: float) -> np.ndarray:
    """What lies so many map units from each spot towards the light."""
    y, x = np.mgrid[0 : picture.shape[0], 0 : picture.shape[1]].astype(np.float32)
    step = far * SCALE
    return cv2.remap(picture, x + across * step, y + down * step, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def rims(land: np.ndarray, solid: np.ndarray) -> np.ndarray:
    """How much of the red light an edge catches, from 0 to 1."""
    across, down, far = towards(solid.shape)
    light = grey(land)
    # The rim of whatever stands before the open: thin, and only on the side of the light.
    edge = solid * np.clip(1 - looked(blur(solid, 0.6), across, down, 0.30), 0, 1)
    # Farther in only what is drawn as a fine bright line can catch it, best where it runs across the way of the light.
    fine = np.maximum(light - blur(light, 0.30 * SCALE), 0)
    lines = fine / (blur(fine, 3 * SCALE) * 3 + 0.05)
    gx, gy = cv2.Sobel(blur(light, 0.9), cv2.CV_32F, 1, 0), cv2.Sobel(blur(light, 0.9), cv2.CV_32F, 0, 1)
    faces = np.abs(gx * across + gy * down) / (np.hypot(gx, gy) + 1e-4)
    # It gets less the more stands between a spot and the open.
    hidden = sum(looked(blur(solid, SCALE * step * 0.3), across, down, step) for step in (2, 5, 10, 18, 30)) / 5
    lies = np.exp(-far / 95) * (0.22 + 0.78 * eased(1 - hidden, 0.02, 0.62))
    drawn_lines = np.clip(lines, 0, 1.4) * (0.35 + 0.65 * faces) * lies * solid
    return np.clip(edge * np.exp(-far / 140) * 1.1 + drawn_lines, 0, 1)


def shafts(solid: np.ndarray) -> np.ndarray:
    """How much of the way from each spot to the light lies in the open: blades throw long shadows into the air."""
    small = cv2.resize(1 - solid, None, fx=1 / COARSE, fy=1 / COARSE, interpolation=cv2.INTER_AREA)
    y, x = np.mgrid[0 : small.shape[0], 0 : small.shape[1]].astype(np.float32)
    east, north = TRACED["light"]
    left, top = (east - WEST) * SCALE / COARSE, (NORTH - north) * SCALE / COARSE
    lit = np.zeros_like(small)
    shares = (np.arange(400) + 0.5) / 400
    # What is close to the light counts for more, since the air is brighter there.
    weights = 0.25 + 0.75 * shares
    for share, weight in zip(shares, weights / weights.sum(), strict=True):
        there = np.float32([x + (left - x) * share, y + (top - y) * share])
        seen = cv2.remap(small, *there, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        lit += np.float32(weight) * seen
    return blur(lit, 0.8)


def reach(shape: tuple[int, int]) -> np.ndarray:
    """How far the dusk goes: all of the canyon, and thinner and thinner beyond its rims."""
    inside = np.uint8(drawn(TRACED["canyon"], shape) > 0.5)
    return eased(cv2.distanceTransform(inside, cv2.DIST_L2, 5) / SCALE, 0, TRACED["thins"])


if __name__ == "__main__":
    folder = MADE / "duel"
    folder.mkdir(parents=True, exist_ok=True)
    land = np.float32(chart(WEST, SOUTH, EAST, NORTH, SCALE) / 255)
    solid = solids(land)
    maps = np.dstack([reach(solid.shape), rims(land, solid), solid])
    cv2.imwrite(str(folder / "dusk.png"), bytes_of(maps))
    cv2.imwrite(str(folder / "shafts.png"), bytes_of(shafts(solid)))
    print("dusk", *maps.shape[1::-1])
