"""Takes the painting of the standing deer apart along its crests. After `lands.py`.

    uv run packages/world-map/tooling/deer/deer.py pieces

Behind every seam the stone goes on, so that nothing opens where two pieces slide over each other: out of furrows from
farther inside, and where even those end out of the deer's own rock, put together anew. Writes

  pieces/<piece>.png             its colours and how much of it there is, two pixels for one of the canvas
  pieces.json                    where each lies on the canvas: left, top, width and height
  trunk, neck, thigh, shin .png  the body as four whole surfaces, which `body.py` lays over its form (BOXES)
  stone.png, stone-dark.png      plain broken rock, for what is torn
"""

import json
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
from cutouts import Cutouts
from numba import njit
from originals import painting
from scipy.ndimage import distance_transform_edt
from space import (
    ABOVE,
    CANVAS_HEIGHT,
    CANVAS_WIDTH,
    MADE,
    SHEET_HEIGHT,
    SHEET_WIDTH,
    Frame,
    blur,
    bytes_of,
    eased,
    under,
)
from surroundings import FOOT, Surroundings, made_mask
from tracing import TRACED, on_sheet, to_painted_edges

# From behind to before, as they lie over each other.
ORDER = ("back", "neck", "withers", "thigh", "shin", "chest", "head", "crown", "left", "right")
# The surfaces of the body: of which pieces each consists, and the part of the canvas that it covers.
SURFACES = {
    "trunk": (("back", "withers", "chest"), (100, 640, 1460, 1480)),
    "neck": (("neck",), (900, 440, 1400, 980)),
    "thigh": (("thigh",), (1240, 1100, 1620, 1370)),
    "shin": (("shin",), (1470, 1120, 1770, 1520)),
}


def disc(size: int) -> np.ndarray:
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))


def halved(picture: np.ndarray) -> np.ndarray:
    return cv2.resize(picture, (CANVAS_WIDTH, CANVAS_HEIGHT), interpolation=cv2.INTER_AREA)


def doubled(picture: np.ndarray) -> np.ndarray:
    return cv2.resize(picture, (SHEET_WIDTH, SHEET_HEIGHT), interpolation=cv2.INTER_LINEAR)


# ---- Where each piece lies on the painting


def sky(picture: np.ndarray) -> np.ndarray:
    blue, green, red = (blur(picture[..., i], 1.1) for i in range(3))
    return eased((blue - np.maximum(green * 0.99, red + 0.010) - 0.002) / 0.022) * eased(
        (0.34 - np.maximum(green, red)) / 0.06
    )


def snug(picture: np.ndarray, outline, band: int = 13) -> np.ndarray:
    """Lets a rough outline go to the edge that is painted within `band` pixels of it: rock against forest, mist and
    sky."""
    small, mask = halved(picture), halved(on_sheet(outline, 0.1))
    x, y, width, height = cv2.boundingRect(np.uint8(mask > 0.02))
    x0, y0 = max(0, x - 40), max(0, y - 40)
    x1, y1 = min(CANVAS_WIDTH, x + width + 40), min(CANVAS_HEIGHT, y + height + 40)
    inside = np.uint8(mask[y0:y1, x0:x1] > 0.5)
    guess = np.full(inside.shape, cv2.GC_BGD, np.uint8)
    guess[cv2.dilate(inside, disc(band * 2 + 1)) > 0] = cv2.GC_PR_BGD
    guess[inside > 0] = cv2.GC_PR_FGD
    guess[cv2.erode(inside, disc(band * 2 + 1)) > 0] = cv2.GC_FGD
    models = np.zeros((1, 65)), np.zeros((1, 65))
    cv2.grabCut(np.uint8(small[y0:y1, x0:x1] * 255), guess, None, *models, 4, cv2.GC_INIT_WITH_MASK)
    found = np.uint8((guess == cv2.GC_FGD) | (guess == cv2.GC_PR_FGD))
    found = cv2.morphologyEx(cv2.morphologyEx(found, cv2.MORPH_OPEN, disc(5)), cv2.MORPH_CLOSE, disc(7))
    count, spots, facts, _ = cv2.connectedComponentsWithStats(found)
    if count > 1:
        found = spots == 1 + np.argmax(facts[1:, cv2.CC_STAT_AREA])
    out = np.zeros((CANVAS_HEIGHT, CANVAS_WIDTH), np.float32)
    out[y0:y1, x0:x1] = blur(found.astype(np.float32), 0.8)
    out = np.clip(doubled(out), 0, 1)

    # Its soft edge goes by the light and dark of the painting itself.
    spot = np.s_[2 * y0 : 2 * y1, 2 * x0 : 2 * x1]
    light, cover = picture[spot].mean(2), out[spot]

    def mean(values: np.ndarray) -> np.ndarray:
        return cv2.blur(values, (11, 11))

    of_light, of_cover = mean(light), mean(cover)
    follows = (mean(light * cover) - of_light * of_cover) / (mean(light * light) - of_light * of_light + 5e-4)
    edge = mean(follows) * light + mean(of_cover - follows * of_light)
    edge = np.clip((edge - 0.5) * 1.7 + 0.5, 0, 1)
    out[spot] = np.where((cover > 0.03) & (cover < 0.97), edge * 0.7 + cover * 0.3, cover)
    return out


def along_bark(picture: np.ndarray, outline) -> np.ndarray:
    """A closely traced outline of wood or leaves goes to the edge that is painted beside it."""
    mask = on_sheet(outline, 0.25, smooth=False)
    x, y, width, height = cv2.boundingRect(np.uint8(mask > 0.02))
    spot = np.s_[max(0, y - 20) : y + height + 20, max(0, x - 20) : x + width + 20]
    out = np.zeros_like(mask)
    out[spot] = to_painted_edges(picture[spot], mask[spot], 6, 5e-4, 1.9, (5, 4), (4, 4))
    return out


def without_holes(mask: np.ndarray, most: int = 700) -> np.ndarray:
    """No pinholes in wood and stone."""
    count, spots, facts, _ = cv2.connectedComponentsWithStats(np.uint8(mask < 0.5))
    if count <= 1:
        return mask
    small = np.isin(spots, 1 + np.flatnonzero(facts[1:, cv2.CC_STAT_AREA] < most))
    return np.maximum(mask, blur(small.astype(np.float32), 0.7))


# ---- What lies behind the seams


def moved(picture: np.ndarray, right: float, down: float) -> np.ndarray:
    return cv2.warpAffine(picture, np.float32([[1, 0, right], [0, 1, down]]), (CANVAS_WIDTH, CANVAS_HEIGHT))


def going_on(picture: np.ndarray, shown: np.ndarray, hidden: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The colours of a piece beyond its seams, and how far they go: its own furrows, taken from farther inside, in the
    shadow of what lies over them."""
    small, mask, wanted = halved(picture), halved(shown), halved(hidden)
    solid = cv2.morphologyEx(np.uint8(mask > 0.6), cv2.MORPH_CLOSE, disc(9)) > 0
    far, (row, column) = distance_transform_edt(~solid, return_indices=True)
    inner = cv2.erode(np.uint8(solid), disc(7))
    y = np.mgrid[0:CANVAS_HEIGHT, 0:CANVAS_WIDTH][0].astype(np.float32)
    middle = np.average(np.arange(CANVAS_HEIGHT), weights=mask.sum(1) + 1e-6)
    below = eased((y - middle) / 60 + 0.5)
    colours, have = np.zeros_like(small), np.zeros((CANVAS_HEIGHT, CANVAS_WIDTH), np.float32)

    def take(right: float, down: float, of: np.ndarray, share) -> None:
        nonlocal colours, have
        here = blur(moved(of.astype(np.float32), right, down), 2) * share * (1 - have)
        colours += moved(small, right, down) * here[..., None]
        have = np.clip(have + here, 0, 1)

    for way in (90, 150, 215, 290):
        take(0, way, inner, below)
        take(0, -way, inner, 1 - below)
    # Where nothing lies above or below, from the side, and only bare rock.
    bare = solid & (blur(small[..., 1], 2) < blur(small[..., 0], 2) * 1.12 + 0.03)
    bare = cv2.erode(np.uint8(bare), disc(3))
    sideways = [(90, -30), (-90, -30), (150, -50), (-150, -50), (220, -60), (-220, -60), (310, -80), (-310, -80)]
    for right, down in [*sideways, (60, 120), (-60, 120)]:
        take(right, down, bare, 1)

    near = blur(small * solid[..., None], 9) / np.maximum(blur(solid.astype(np.float32), 9), 0.02)[..., None]
    near = near[row, column]
    near = near.mean(2, keepdims=True) * np.float32([0.98, 0.92, 0.72]) * 0.8 + near * 0.2
    rock = colours / np.maximum(have, 1e-3)[..., None] * have[..., None] + near * 0.42 * (1 - have[..., None])
    tone = blur(rock.mean(2), 16)[..., None]
    wanted_tone = np.maximum(near.mean(2, keepdims=True), 0.27)
    rock = rock * np.clip(wanted_tone / np.maximum(tone, 0.05), 0.5, 4.5)
    light = rock.mean(2, keepdims=True)
    rock = rock * 0.25 + light * np.float32([1.12, 1.02, 0.78]) * 0.75
    dark = np.float32([52, 42, 16]) / 255 * (0.7 + 2.2 * light)
    deep = eased((far - 2) / 90)[..., None] * 0.62
    rock = rock * (1 - 0.18 * eased(far / 12)[..., None])
    rock = rock * (1 - deep) + dark * deep
    own = np.clip(shown * 1.2, 0, 1)[..., None]
    return picture * own + doubled(rock.astype(np.float32)) * (1 - own), doubled(
        (wanted * (far < 170)).astype(np.float32)
    )


def cut() -> tuple[dict[str, np.ndarray], dict[str, list[float]]]:
    """All pieces, each as bytes of its colours and its cover, and their boxes on the canvas."""
    picture, traced = painting("standing"), TRACED["pieces"]
    free = 1 - sky(picture)
    head = np.maximum(on_sheet(traced["head"]["outline"], 1), on_sheet(traced["head"]["ear"], 1))
    crown = along_bark(picture, traced["crown"]["outline"])
    rim = np.maximum(cv2.erode(np.maximum(head, crown), disc(37)), free)
    right = on_sheet(traced["right"]["around"], 2) * free
    right = without_holes(right * (1 - on_sheet(traced["right"]["gap"], 0.6, smooth=False)))
    shown = {
        "head": head * without_holes(rim, 1500),
        "crown": np.clip(crown * on_sheet(traced["crown"]["torn"], 2.5), 0, 1),
        "left": without_holes(on_sheet(traced["left"]["around"], 2) * free),
        "right": np.maximum(right, along_bark(picture, traced["right"]["trunk"])),
    }
    for name in ("neck", "withers", "chest", "thigh", "shin", "back"):
        shown[name] = snug(picture, traced[name]["outline"], 9 if name in ("thigh", "shin") else 13)
    shown = {name: np.clip(mask, 0, 1) for name, mask in shown.items()}

    def beyond(name: str) -> tuple[np.ndarray, np.ndarray]:
        if "reaches" not in traced[name]:
            return picture, np.zeros_like(free)
        colours, reaches = going_on(picture, shown[name], on_sheet(traced[name]["reaches"], 3 if name == "head" else 2))
        return colours, np.clip(reaches, 0, 1)

    with ThreadPoolExecutor(4) as pool:
        whole = dict(zip(ORDER, pool.map(beyond, ORDER), strict=True))

    # Whatever lies in the ground or under another piece may go on.
    x, y = np.arange(SHEET_WIDTH, dtype=np.float32) / 2, np.arange(SHEET_HEIGHT, dtype=np.float32)[:, None] / 2 - ABOVE
    trunk = np.max([shown[name] for name in SURFACES["trunk"][0]], 0) > 0.5
    lowest = np.where(trunk.any(0), (SHEET_HEIGHT - 1 - np.argmax(trunk[::-1], 0)) / 2 - ABOVE, np.nan)
    there = np.isfinite(lowest)
    foot = blur(np.float32(np.interp(x, x[there], lowest[there]))[None], 14)[0] - 5
    before = np.argmax(made_mask("foreground")[2 * (1180 + ABOVE) :] > 0.5, 0) / 2 + 1180
    east = eased((x - 1366) / 16)
    foot = foot * (1 - east) + (before + 6) * east
    feet = dict.fromkeys(SURFACES["trunk"][0], foot) | {
        "thigh": np.where(x > 1380, FOOT["thigh"](x) + 8, foot),
        "shin": FOOT["shin"](x),
    }
    pieces, boxes = {}, {}
    for number, name in enumerate(ORDER):
        colours, reaches = whole[name]
        buried = eased((y - feet.get(name, FOOT["body"](x))[None] + 6) / 10)
        if name == "back":
            buried = buried * eased((x - 128) / 60)[None]
        hidden = np.max([buried, *(shown[other] for other in ORDER[number + 1 :])], 0)
        mask = np.maximum(shown[name], reaches * eased((hidden - 0.35) / 0.3))
        left, top, width, height = cv2.boundingRect(np.uint8(mask > 0.01))
        boxes[name] = [left / 2, top / 2 - ABOVE, width / 2, height / 2]
        pieces[name] = bytes_of(np.dstack([colours, mask])[top : top + height, left : left + width])
    return pieces, boxes


# ---- Its rock, for what is torn and for what nobody ever saw

LAB = np.float32([112, 124, 124])
PATCH, OVERLAP = 160, 56
STONE_WIDTH, STONE_HEIGHT = 4096, 1152


def to_lab(picture: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(np.uint8(picture), cv2.COLOR_BGR2LAB).astype(np.float32)


def from_lab(picture: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(np.uint8(np.clip(picture, 0, 255)), cv2.COLOR_LAB2BGR)


@njit(cache=True)
def seam(differs):
    """The way from the top to the bottom along which two patches differ least."""
    height, width = differs.shape
    cost, way = differs.copy(), np.zeros(height, np.int64)
    for j in range(1, height):
        for i in range(width):
            cost[j, i] += min(cost[j - 1, max(i - 1, 0)], cost[j - 1, i], cost[j - 1, min(i + 1, width - 1)])
    way[height - 1] = np.argmin(cost[height - 1])
    for j in range(height - 2, -1, -1):
        first = max(way[j + 1] - 1, 0)
        way[j] = first + np.argmin(cost[j, first : min(way[j + 1] + 2, width)])
    return way


def quilted(pieces: dict[str, np.ndarray]) -> np.ndarray:
    """Plain rock: patches of its own laid side by side, each cut along the seam on which it differs least from what
    lies there already."""
    random = np.random.default_rng(4)
    patches = []
    for name in ("chest", "withers", "back"):
        piece = pieces[name]
        solid = cv2.erode(np.uint8(piece[..., 3] > 250), np.ones((9, 9)), borderValue=0)
        sums = cv2.integral(solid)
        full = sums[PATCH:, PATCH:] - sums[:-PATCH, PATCH:] - sums[PATCH:, :-PATCH] + sums[:-PATCH, :-PATCH]
        full = full == PATCH * PATCH
        lab = to_lab(piece[..., :3])
        green, light = (cv2.boxFilter(lab[..., i], -1, (PATCH, PATCH), anchor=(0, 0)) for i in (1, 0))
        inside = np.s_[: full.shape[0], : full.shape[1]]
        y, x = np.nonzero(full & (green[inside] > 118) & (light[inside] > 60))
        for i in random.choice(len(y), min(500, len(y)), replace=False):
            patch = lab[y[i] : y[i] + PATCH, x[i] : x[i] + PATCH]
            patch = np.clip((patch - patch.mean((0, 1))) * np.float32([0.9, 0.7, 0.7]) + LAB, 0, 255)
            patches += [patch, patch[:, ::-1]]
    patches = np.array(patches, np.float32)
    step = PATCH - OVERLAP
    rows, columns = (int(np.ceil((side - OVERLAP) / step)) for side in (STONE_HEIGHT, STONE_WIDTH))
    out = np.zeros((rows * step + OVERLAP, columns * step + OVERLAP, 3), np.float32)
    along = np.arange(OVERLAP)
    for row in range(rows):
        for column in range(columns):
            spot = np.s_[row * step : row * step + PATCH, column * step : column * step + PATCH]
            old = out[spot].copy()
            differs = np.zeros(len(patches), np.float32)
            if column:
                differs += ((patches[:, :, :OVERLAP] - old[None, :, :OVERLAP]) ** 2).mean((1, 2, 3))
            if row:
                differs += ((patches[:, :OVERLAP] - old[None, :OVERLAP]) ** 2).mean((1, 2, 3))
            patch = patches[int(random.choice(np.argsort(differs)[:14])) if row or column else 0]
            mask = np.ones((PATCH, PATCH), np.float32)
            if column:
                way = seam(((patch[:, :OVERLAP] - old[:, :OVERLAP]) ** 2).sum(2).astype(float))
                mask[:, :OVERLAP] = np.minimum(mask[:, :OVERLAP], np.clip((along[None] - way[:, None]) / 3 + 0.5, 0, 1))
            if row:
                way = seam(((patch[:OVERLAP] - old[:OVERLAP]) ** 2).sum(2).T.astype(float))
                mask[:OVERLAP] = np.minimum(mask[:OVERLAP], np.clip((along[:, None] - way[None]) / 3 + 0.5, 0, 1))
            out[spot] = old * (1 - mask[..., None]) + patch * mask[..., None]
    return from_lab(out[:STONE_HEIGHT, :STONE_WIDTH])


def darker(stone: np.ndarray) -> np.ndarray:
    lab = to_lab(stone)
    lab[..., 0] = np.clip(66 + (lab[..., 0] - 112) * 1.05, 14, 190)
    lab[..., 1:] = 121 + (lab[..., 1:] - 124) * 0.5
    return from_lab(lab)


# ---- The body as whole surfaces


def as_painted() -> np.ndarray:
    """The standing deer put together again out of its pieces, on a sheet."""
    frame = Frame(1.7066667)
    around, cutouts = Surroundings(frame), Cutouts(frame)
    rear = eased((frame.corner_x[:1] - 104) / 44)
    shows = around.shows | {"rear": (around.shows["body"] * rear).astype(np.float32)}
    picture, still = frame.empty(), np.eye(3)
    for name in ORDER:
        cutouts.draw(picture, cutouts.piece(name), still, shows, {"back": "rear", "shin": "shin"}.get(name, "body"))
    around.shade(picture, 1.0)
    fine = 2 / frame.fine
    place = np.float32(
        [
            [fine, 0, frame.canvas_left * 2 + fine / 2 - 0.5],
            [0, fine, (frame.canvas_top + ABOVE) * 2 + fine / 2 - 0.5],
        ]
    )
    return bytes_of(cv2.warpAffine(picture, place, (SHEET_WIDTH, SHEET_HEIGHT), flags=cv2.INTER_CUBIC))


def clouds(height: int, width: int, size: float, seed: int) -> np.ndarray:
    small = np.random.default_rng(seed).random((int(height / size) + 3, int(width / size) + 3)).astype(np.float32)
    return cv2.resize(small, (width, height), interpolation=cv2.INTER_CUBIC) - 0.5


def seen_of(piece: np.ndarray, box: list[float], whole: np.ndarray) -> np.ndarray:
    """What of a piece shows on the painting. It is lit otherwise near the ground, so one goes by its lines and not by
    its tone."""
    height, width = piece.shape[:2]
    left, top = round(box[0] * 2), round((box[1] + ABOVE) * 2)
    there = whole[top : top + height, left : left + width].astype(np.float32)

    def lines(colours: np.ndarray) -> np.ndarray:
        light = to_lab(colours)[..., 0]
        return light - blur(light, 6)

    one, other = lines(piece[..., :3]), lines(there[..., :3])
    alike = blur(one * other, 6) / np.sqrt(np.maximum(blur(one * one, 6) * blur(other * other, 6), 1e-3))
    same = np.uint8((alike > 0.62) | (there[..., 3] < 200))
    same = cv2.morphologyEx(same, cv2.MORPH_CLOSE, np.ones((13, 13)))
    same = cv2.morphologyEx(same, cv2.MORPH_OPEN, np.ones((9, 9)))
    _, spots, facts, _ = cv2.connectedComponentsWithStats(same)
    same = np.isin(spots, 1 + np.nonzero(facts[1:, cv2.CC_STAT_AREA] > 6000)[0])
    _, spots, facts, _ = cv2.connectedComponentsWithStats(np.uint8(~same))
    return same | np.isin(spots, 1 + np.nonzero(facts[1:, cv2.CC_STAT_AREA] < 5000)[0])


def with_own_rock(pieces: dict[str, np.ndarray], boxes: dict[str, list[float]], dark: np.ndarray) -> None:
    """What of the body never shows on the painting becomes dark rock of its own."""
    whole = as_painted()
    rock = np.vstack([dark, dark[::-1]])
    # From where on the rock each piece takes its own, so that no two look alike.
    begins = {"neck": (0, 0), "withers": (60, 1200), "back": (300, 2500), "chest": (0, 2900), "thigh": (200, 900)}
    for number, name in enumerate(("neck", "withers", "back", "chest", "thigh", "shin")):
        piece, box = pieces[name].astype(np.float32), boxes[name]
        height, width = piece.shape[:2]
        y, x = np.mgrid[0:height, 0:width].astype(np.float32)
        own = seen_of(piece, box, whole)
        if name == "back":
            own = own | (np.arange(width)[None] / 2 + box[0] < 700)
        keep = np.where(own, 1.0, np.clip(blur(own.astype(np.float32), 2.5) * 2.2, 0, 1))[..., None]
        down, right = begins.get(name, (100, 1900))
        lab = to_lab(rock[down : down + height, right : right + width])
        uneven = clouds(height, width, 170, number) * 26 + clouds(height, width, 60, number + 9) * 12
        lab[..., 0] = np.clip(lab[..., 0] * 0.98 + uneven, 12, 170)
        colours = piece[..., :3] * keep + from_lab(lab).astype(np.float32) * (1 - keep)
        cover = piece[..., 3].copy()
        if name == "withers":
            # Nothing of it stands out to the west while the deer lies low.
            left, top = round(box[0] * 2), round((box[1] + ABOVE) * 2)
            there = whole[top : top + height, left : left + width, 3].astype(np.float32)
            west = (x / 2 + box[0] - 628 - clouds(height, width, 30, 6) * 24) * 1.2
            cover = np.where(blur(there, 3) < 25, cover * np.clip(west, 0, 1), cover)
        if name == "neck":
            # Its round end lies under the shoulders and must not look out beside them.
            at_x, at_y = x / 2 + box[0], y / 2 + box[1]
            border = 1004 + clouds(height, width, 34, 5) * 22 + np.maximum(at_y - 860, 0) * 0.35
            beyond = cv2.distanceTransform(np.uint8(~own), cv2.DIST_L2, 5)
            short = np.clip((104 + clouds(height, width, 40, 15) * 50 - beyond) * 0.6, 0, 1)
            cover = np.where(own, cover, cover * short)
            cover = np.where(own, cover, cover * np.clip((at_x - border) * 1.2, 0, 1))
        pieces[name] = np.uint8(np.clip(np.dstack([colours, cover]), 0, 255))


def surface(names: tuple[str, ...], box: tuple[int, int, int, int], pieces: dict, boxes: dict) -> np.ndarray:
    x0, y0, x1, y1 = box
    size = 2 * (x1 - x0), 2 * (y1 - y0)
    picture = np.zeros((size[1], size[0], 4), np.float32)
    for name in names:
        piece = pieces[name].astype(np.float32) / 255
        piece[..., :3] *= piece[..., 3:]
        place = np.float32([[1, 0, (boxes[name][0] - x0) * 2], [0, 1, (boxes[name][1] - y0) * 2]])
        picture = under(picture, cv2.warpAffine(piece, place, size, flags=cv2.INTER_LINEAR))
    cover = picture[..., 3:]
    colours = np.where(cover > 0.02, picture[..., :3] / np.maximum(cover, 1e-3), 0)
    # What lies beyond the edge takes the colour of the edge, so that nothing dark is drawn in between two pixels.
    hole = np.uint8(cover[..., 0] < 0.5)
    near = cv2.dilate(1 - hole, np.ones((9, 9))) * hole
    colours = cv2.inpaint(np.uint8(np.clip(colours, 0, 1) * 255), near, 3, cv2.INPAINT_TELEA)
    return np.dstack([colours, np.uint8(np.clip(cover, 0, 1) * 255)])


if __name__ == "__main__":
    folder = MADE / "pieces"
    folder.mkdir(parents=True, exist_ok=True)

    def keep(pieces: dict[str, np.ndarray]) -> None:
        for name, piece in pieces.items():
            cv2.imwrite(str(folder / f"{name}.png"), piece)

    pieces, boxes = cut()
    (MADE / "pieces.json").write_text(json.dumps(boxes))
    keep(pieces)
    stone = quilted(pieces)
    dark = darker(stone)
    cv2.imwrite(str(MADE / "stone.png"), stone)
    cv2.imwrite(str(MADE / "stone-dark.png"), dark)
    with_own_rock(pieces, boxes, dark)
    keep(pieces)
    for name, (parts, box) in SURFACES.items():
        cv2.imwrite(str(MADE / f"{name}.png"), surface(parts, box, pieces, boxes))
    print(f"{len(pieces)} pieces, {len(SURFACES)} surfaces")
