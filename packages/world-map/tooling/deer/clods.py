"""Breaks the ground from which the deer rises for the first time: the forest over its back into clods, and the coast
over its leg into slabs that will go down into the sea. After `pieces.py`.

    uv run packages/world-map/tooling/deer/deer.py clods

Every clod has a thickness and carries its own bit of the painting away with it. Writes

  clods.pkl   all of them (`Clod`), the forest first
  land.png    the untouched land without the mist over it, on a sheet of the canvas
  mist.npy    that mist, as colours times cover and cover, with a pixel for one of the canvas
  soil.png    earth, for their sides and for what lies under them
"""

import pickle
from dataclasses import dataclass

import cv2
import numpy as np
from raster import triangles_of
from skimage.segmentation import slic
from space import (
    ABOVE,
    CANVAS_HEIGHT,
    CANVAS_WIDTH,
    FILM_SCALE,
    MADE,
    SHEET_HEIGHT,
    SHEET_WIDTH,
    Frame,
    blur,
    standing_at,
    through,
)
from surroundings import FOOT, Surroundings
from tiles import published

# As dark as the map is while the deer is awake: blue, green and red.
DUSK = np.float32([0.955, 0.925, 0.90])
MIST = np.float32([0.70, 0.68, 0.58])
# How far the ground breaks to the north and to the south of the line along which the body comes out of it.
NORTHWARDS = through([(70, 0), (130, 70), (480, 118), (900, 160), (1080, 225), (1320, 215), (1380, 130), (1412, 0)])
SOUTHWARDS = through([(70, 0), (130, 22), (480, 26), (1000, 34), (1340, 30), (1400, 24), (1412, 0)])
# How large the clods of the forest and the slabs of the coast are, in square pixels, and how thick at least and at
# most.
FOREST, COAST = (1050, (20, 46)), (2100, (50, 88))


@dataclass
class Clod:
    """Places in space are told from its middle, before it moves. Spots on a paint are in pixels of that."""

    of_coast: bool
    # Where its middle is in space and on the canvas, its outline on the canvas, and its size there.
    place: np.ndarray
    at: np.ndarray
    rim: np.ndarray
    area: float
    thick: float
    # Its upper face, with the land, and the lower one.
    top: np.ndarray
    top_spots: np.ndarray
    below: np.ndarray
    below_spots: np.ndarray
    triangles: np.ndarray
    # The broken side round it, and where that faces.
    side: np.ndarray
    side_spots: np.ndarray
    side_faces: np.ndarray
    side_triangles: np.ndarray
    # A plainer body inside of it, with which it is moved.
    hull: np.ndarray


def kept_clods() -> list[Clod]:
    """All clods, as this program has written them down."""
    return [Clod(**facts) for facts in pickle.loads((MADE / "clods.pkl").read_bytes())]


# ---- The land, and what of it is mist


def land_and_mist() -> tuple[np.ndarray, np.ndarray]:
    """The untouched land as it is under the mist, and the mist, on a sheet."""
    east, south = Frame.WEST + Frame.EASTWARDS, Frame.NORTH - Frame.SOUTHWARDS
    around = published(Frame.WEST, south, east, Frame.NORTH, 1.41)
    around = np.uint8(np.clip(around, 0, 255) + 0.5).astype(np.float32)
    frame = Frame(FILM_SCALE)
    finer_x, finer_y = around.shape[1] / frame.width, around.shape[0] / frame.height
    x, y = (np.arange(SHEET_WIDTH) + 0.5) / 2, (np.arange(SHEET_HEIGHT) + 0.5) / 2 - ABOVE
    x, y = frame.pixel(x, y)
    x, y = np.meshgrid((x * finer_x - 0.5).astype(np.float32), (y * finer_y - 0.5).astype(np.float32))
    land = cv2.remap(around, x, y, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    land = np.uint8(np.clip(land * DUSK, 0, 255)).astype(np.float32) / 255

    # Where nothing is dark there is mist.
    dark = cv2.erode((land / MIST).min(2), np.ones((25, 25)))
    dark = blur(cv2.dilate(dark, np.ones((13, 13))), 9)
    haze = np.clip((dark - 0.17) / 0.62, 0, 0.86)[..., None]
    clear = np.clip((land - MIST * haze) / (1 - haze), 0, 1)
    clear = np.clip(clear * (1 + 0.25 * haze), 0, 1)
    blue, green, red = np.moveaxis(clear, 2, 0)
    tame = np.dstack([np.minimum(blue, green * 1.02 + 0.012), np.minimum(green, red * 1.9 + 0.10), red])
    share = np.clip((haze - 0.05) / 0.10, 0, 1)
    clear = clear * (1 - share) + tame * share
    # Where it is thick nobody can say what is under it: forest, as beside it.
    small = cv2.resize(clear, None, fx=0.125, fy=0.125, interpolation=cv2.INTER_AREA)
    thick = cv2.resize(haze[..., 0], small.shape[1::-1], interpolation=cv2.INTER_AREA)
    forest = cv2.inpaint(np.uint8(small * 255), np.uint8(thick > 0.34), 5, cv2.INPAINT_TELEA)
    forest = cv2.resize(forest, clear.shape[1::-1], interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255
    light = clear @ np.float32([0.114, 0.587, 0.299])
    fine = np.clip(light / np.maximum(blur(light, 14), 0.02), 0.35, 1.9)[..., None]
    share = np.clip((haze - 0.34) / 0.22, 0, 1)
    clear = clear * (1 - share) + forest * fine * share
    pale = np.clip(land - clear * (1 - haze), 0, haze * MIST * 1.12)
    return np.clip((land - pale) / (1 - haze), 0, 1), np.dstack([pale, haze])


def earth() -> np.ndarray:
    """The rock of the deer, brown and dark, with a paler vein here and there."""
    lab = cv2.cvtColor(cv2.imread(str(MADE / "stone.png")), cv2.COLOR_BGR2LAB).astype(np.float32)
    height, width = lab.shape[:2]
    light = 50 + (lab[..., 0] - 112) * 1.75
    for size, seed, strong in ((64, 61, 34), (21, 62, 26), (7, 63, 14)):
        light = light + clouds(height, width, size, seed) * strong
    lab[..., 0] = np.clip(light, 6, 170)
    lab[..., 1] = 127.5 + (lab[..., 1] - 124) * 0.4
    lab[..., 2] = 132 + (lab[..., 2] - 124) * 0.6
    return cv2.cvtColor(np.uint8(np.clip(lab, 0, 255)), cv2.COLOR_LAB2BGR)


def clouds(height: int, width: int, size: float, seed: int) -> np.ndarray:
    small = np.random.default_rng(seed).random((int(height / size) + 3, int(width / size) + 3)).astype(np.float32)
    return cv2.resize(small, (width, height), interpolation=cv2.INTER_CUBIC) - 0.5


# ---- Where it breaks


def whole_canvas(size: float, seed: int) -> np.ndarray:
    return clouds(CANVAS_HEIGHT, CANVAS_WIDTH, size, seed)


def opened(mask: np.ndarray, kernel: np.ndarray) -> np.ndarray:
    return cv2.morphologyEx(np.uint8(mask), cv2.MORPH_OPEN, kernel) > 0


def broken_ground(land: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """What of the forest and what of the coast breaks, with a pixel for one of the canvas."""
    frame = Frame(FILM_SCALE)
    around = Surroundings(frame)
    rows, x = np.mgrid[0:CANVAS_HEIGHT, 0:CANVAS_WIDTH].astype(np.float32)
    y = rows - ABOVE
    at = [frame.left + frame.fine * (x + 0.5) - 0.5, frame.top + frame.fine * (y + 0.5) - 0.5]
    before, coast = (cv2.remap(mask, *at, cv2.INTER_LINEAR) for mask in (around.before, around.of_film("coast")))
    ground = FOOT["body"](x[0] + 0.5)[None]
    north, south = NORTHWARDS(x[0])[None], SOUTHWARDS(x[0])[None]
    jagged_north = whole_canvas(38, 1) * 52 + whole_canvas(13, 2) * 20
    jagged_south = whole_canvas(30, 3) * 30 + whole_canvas(11, 4) * 12
    forest = (y > ground - north + jagged_north * (north > 5)) & (y < ground + south + jagged_south * (south > 5))
    forest &= before < 0.5
    sea = (coast > 0.42) & (x < 1935)
    # Between its neck and the hill before it the ground stays, and what is only a crumb does so too.
    forest &= ~((x > 1165) & (x < 1352) & (y > ground - 10)) & ~sea
    forest = opened(forest, np.ones((17, 17)))
    _, spots, facts, _ = cv2.connectedComponentsWithStats(np.uint8(forest))
    forest = np.isin(spots, 1 + np.nonzero(facts[1:, cv2.CC_STAT_AREA] > 9000)[0])
    # Open water in the east is no coast.
    calm = blur(land, 4).astype(np.float32) / 255
    water = (calm[..., 0] > calm[..., 1] * 1.18) & (calm.max(2) < 0.30) & (x > 1700)
    return forest, sea & ~opened(water, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (45, 45)))


def cells(mask: np.ndarray, size: float, look: np.ndarray, random: np.random.Generator) -> list[np.ndarray]:
    """Breaks a mask into pieces along what is painted there: small cells first, which are then joined at random, so
    that no two pieces are of one size."""
    mask = opened(mask, np.ones((9, 9)))
    count = int(mask.sum() / (size * 0.36))
    cell = slic(
        look, n_segments=count, compactness=13, mask=mask, start_label=1, channel_axis=2, enforce_connectivity=True
    )
    count = cell.max()
    area = np.bincount(cell.ravel(), minlength=count + 1).astype(float)
    beside = [set() for _ in range(count + 1)]
    for one, other in ((cell[:, :-1], cell[:, 1:]), (cell[:-1], cell[1:])):
        edge = (one != other) & (one > 0) & (other > 0)
        for i, j in np.unique(np.stack([one[edge], other[edge]], 1), axis=0):
            beside[i].add(j)
            beside[j].add(i)
    joined = np.arange(count + 1)
    wanted = size * np.exp(random.normal(-0.1, 0.55, count + 1)).clip(0.35, 2.6)

    def piece_of(i):
        while joined[i] != i:
            i = joined[i]
        return i

    for i in random.permutation(np.arange(1, count + 1)):
        if piece_of(i) != i:
            continue
        for _ in range(10):
            if area[i] >= wanted[i]:
                break
            others = [
                piece_of(j) for k in range(1, count + 1) if piece_of(k) == i for j in beside[k] if piece_of(j) != i
            ]
            if not others:
                break
            j = others[int(random.integers(len(others)))]
            if area[i] + area[j] > wanted[i] * 1.8:
                continue
            joined[j] = i
            area[i] += area[j]
    pieces = {}
    for k in range(1, count + 1):
        pieces.setdefault(piece_of(k), []).append(k)
    return [np.isin(cell, pieces[i]).astype(np.uint8) for i in sorted(pieces)]


def clod(piece: np.ndarray, of_coast: bool, thick: tuple[float, float], random: np.random.Generator) -> Clod | None:
    """Gives a piece of the ground its body."""
    piece = cv2.morphologyEx(piece, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    outlines, _ = cv2.findContours(piece, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    rim = max(outlines, key=cv2.contourArea)
    if cv2.contourArea(rim) < 150:
        return None
    rim = cv2.approxPolyDP(rim, 1.0, True)[:, 0].astype(float)
    if len(rim) < 3:
        return None
    # A little wider than it is, so that nothing shows between two of them while they lie still.
    centre = rim.mean(0)
    out = rim - centre
    rim = centre + out * (1 + 0.9 / np.maximum(np.hypot(*out.T), 1))[:, None] - [0, ABOVE]
    area = float(cv2.contourArea(np.float32(rim)))
    thickness = float(np.clip(0.60 * np.sqrt(area), *thick) * random.uniform(0.8, 1.2))
    x, y = rim.T
    place = standing_at(x, y, y)
    middle = place.mean(0)
    top, count = place - middle, len(x)
    narrower = top * (0.74 + 0.14 * random.random((count, 1)))
    down = np.array([0, 0, 1.0])
    below = narrower - down * (thickness / 100) * (0.75 + 0.5 * random.random((count, 1)))

    # Its side has spots of its own, for it is lit otherwise than the top. Its paint runs round it once.
    ring = np.arange(count)
    after, closed = (ring + 1) % count, np.r_[ring, 0]
    along = np.r_[0, np.cumsum(np.hypot(*(rim[after] - rim).T))]
    one, other = (ring, ring + 1, ring + count + 1), (ring + 1, ring + count + 2, ring + count + 1)
    faces = np.cross(top[after] - top[ring], down)
    faces /= np.maximum(np.linalg.norm(faces, axis=1, keepdims=True), 1e-9)
    faces *= np.sign((top * faces).sum(1).mean() or 1)
    faces = faces + 0.6 * np.roll(faces, 1, 0)
    faces /= np.maximum(np.linalg.norm(faces, axis=1, keepdims=True), 1e-9)
    begins = random.uniform(4, max(2044 - along[-1], 5)), random.uniform(4, max(560 - thickness, 5))
    side_spots = np.vstack([np.stack([along, 0 * along], 1), np.stack([along, 0 * along + thickness], 1)])
    shift = np.array([random.uniform(260, 1780), random.uniform(150, 420)])
    return Clod(
        of_coast=of_coast,
        place=middle,
        at=rim.mean(0),
        rim=rim,
        area=area,
        thick=thickness / 100,
        top=top,
        top_spots=np.stack([x * 2, (y + ABOVE) * 2], 1),
        below=below,
        below_spots=((rim + [0, ABOVE] - centre) * [-1, 1] + shift) * 2,
        triangles=triangles_of(rim),
        side=np.vstack([top[closed], below[closed]]),
        side_spots=(side_spots + np.array(begins)) * 2,
        side_faces=np.vstack([faces[closed], faces[closed]]),
        side_triangles=np.vstack([np.stack(one, 1), np.stack(other, 1)]).astype(np.int32),
        hull=np.vstack([top * 0.80, top * 0.66 - down * min(thickness / 100 * 0.8, 0.42)]),
    )


if __name__ == "__main__":
    clear, mist = land_and_mist()
    clear = np.uint8(clear * 255)
    cv2.imwrite(str(MADE / "land.png"), clear)
    small = CANVAS_WIDTH, CANVAS_HEIGHT
    np.save(MADE / "mist.npy", cv2.resize(mist, small, interpolation=cv2.INTER_AREA).astype(np.float16))
    cv2.imwrite(str(MADE / "soil.png"), earth())

    land = cv2.resize(clear, small, interpolation=cv2.INTER_AREA)
    forest, coast = broken_ground(land)
    # It breaks along what is painted, but not quite.
    look = cv2.cvtColor(blur(land, 3.2), cv2.COLOR_BGR2LAB).astype(float)
    uneven = [
        whole_canvas(17, 91) * 34 + whole_canvas(8, 92) * 16,
        whole_canvas(21, 93) * 14,
        whole_canvas(21, 94) * 14,
    ]
    look += np.dstack(uneven).astype(float)
    random, clods = np.random.default_rng(21), []
    for mask, of_coast, (size, thick) in ((forest, False, FOREST), (coast, True, COAST)):
        made = [clod(piece, of_coast, thick, random) for piece in cells(mask, size, look, random)]
        clods += [one for one in made if one]
    (MADE / "clods.pkl").write_bytes(pickle.dumps([vars(one) for one in clods]))
    slabs = sum(one.of_coast for one in clods)
    print(f"{len(clods) - slabs} clods of forest and {slabs} slabs of coast")
