"""The ground behind a thing that was cut out of the painting, completed by classical means alone: no image model may
touch the map here, and the ground is hidden most of the time anyway.
"""

from collections.abc import Iterable

import cv2
import numpy as np
from numba import njit, prange

from ground import distance, filled
from kit.pictures import blur, eased

# Patches reach so many pixels to each side of their middle, and rows are searched in blocks of so many at the same
# time.
REACH, BLOCK = 4, 32
# The coarsest picture on which one is completed has so many pixels on its shorter side.
COARSEST = 28


@njit(cache=True, fastmath=True)
def _unlike(one, other, y, x, v, u, most):
    """How much the patch around y, x of the one differs from that around v, u of the other, or a number above
    `most`."""
    total = 0.0
    for down in range(-REACH, REACH + 1):
        for right in range(-REACH, REACH + 1):
            for channel in range(3):
                off = one[y + down, x + right, channel] - other[v + down, u + right, channel]
                total += off * off
        if total > most:
            return total
    return total


@njit(cache=True, fastmath=True, parallel=True)
def _measure(now, paint, wanted, source, cost, far):
    height, width = wanted.shape
    for y in prange(REACH, height - REACH):
        for x in range(REACH, width - REACH):
            if wanted[y, x]:
                v = min(max(source[y, x, 0], REACH), height - REACH - 1)
                u = min(max(source[y, x, 1], REACH), width - REACH - 1)
                source[y, x, 0], source[y, x, 1] = v, u
                cost[y, x] = _unlike(now, paint, y, x, v, u, 1e18) + far * ((v - y) ** 2 + (u - x) ** 2)


@njit(cache=True, fastmath=True, parallel=True)
def _search(now, paint, usable, wanted, source, cost, seed, far):
    """PatchMatch: a patch looks where its neighbours have found what they are like, and then at random ever nearer to
    its own best. Blocks of rows run at the same time. Across their borders they see what the neighbour had before the
    round, so the result does not depend on which of them is faster."""
    height, width = wanted.shape
    for turn in range(6):
        before = source.copy()
        step = -1 if turn % 2 == 0 else 1
        for block in prange((height + BLOCK - 1) // BLOCK):
            chance = seed + block * 7919 + turn * 104729
            first, last = block * BLOCK, min(height, (block + 1) * BLOCK)
            for row in range(first, last):
                y = row if step < 0 else first + last - 1 - row
                if y < REACH or y >= height - REACH:
                    continue
                for column in range(REACH, width - REACH):
                    x = column if step < 0 else width - 1 - column
                    if not wanted[y, x]:
                        continue
                    v, u = source[y, x]
                    best = cost[y, x]
                    for down, right in ((step, 0), (0, step)):
                        other_y, other_x = y + down, x + right
                        if not (REACH <= other_y < height - REACH and REACH <= other_x < width - REACH):
                            continue
                        if not wanted[other_y, other_x]:
                            continue
                        told = source if first <= other_y < last else before
                        a, b = told[other_y, other_x, 0] - down, told[other_y, other_x, 1] - right
                        if REACH <= a < height - REACH and REACH <= b < width - REACH and usable[a, b]:
                            costs = _unlike(now, paint, y, x, a, b, best) + far * ((a - y) ** 2 + (b - x) ** 2)
                            if costs < best:
                                best, v, u = costs, a, b
                    reach = float(max(height, width))
                    while reach >= 1:
                        chance = (chance * 1103515245 + 12345) & 0x7FFFFFFF
                        a = int(v + (chance / 0x7FFFFFFF * 2 - 1) * reach)
                        chance = (chance * 1103515245 + 12345) & 0x7FFFFFFF
                        b = int(u + (chance / 0x7FFFFFFF * 2 - 1) * reach)
                        if REACH <= a < height - REACH and REACH <= b < width - REACH and usable[a, b]:
                            costs = _unlike(now, paint, y, x, a, b, best) + far * ((a - y) ** 2 + (b - x) ** 2)
                            if costs < best:
                                best, v, u = costs, a, b
                        reach *= 0.5
                    source[y, x, 0], source[y, x, 1] = v, u
                    cost[y, x] = best


@njit(cache=True, fastmath=True)
def _vote(now, paint, wanted, hole, source, cost, tolerance):
    """Every patch that covers a pixel of the hole has a say in its colour, the likelier the more."""
    height, width = hole.shape
    total, weight = np.zeros_like(now), np.zeros((height, width), np.float32)
    for y in range(REACH, height - REACH):
        for x in range(REACH, width - REACH):
            if not wanted[y, x]:
                continue
            v, u = source[y, x]
            likely = np.exp(-cost[y, x] / tolerance) + 1e-6
            for down in range(-REACH, REACH + 1):
                for right in range(-REACH, REACH + 1):
                    if hole[y + down, x + right]:
                        share = likely * np.exp(-(right * right + down * down) / (REACH * REACH * 0.9))
                        for channel in range(3):
                            total[y + down, x + right, channel] += share * paint[v + down, u + right, channel]
                        weight[y + down, x + right] += share
    for y in range(height):
        for x in range(width):
            if hole[y, x] and weight[y, x] > 0:
                for channel in range(3):
                    now[y, x, channel] = total[y, x, channel] / weight[y, x]


def _start(usable: np.ndarray, before: np.ndarray | None, seed: int) -> np.ndarray:
    """Where each patch looks first: at random, or where it had found something on the coarser picture."""
    height, width = usable.shape
    rows, columns = np.nonzero(usable)
    pick = np.random.default_rng(seed).integers(0, len(rows), usable.shape)
    source = np.dstack([rows[pick], columns[pick]]).astype(np.int32)
    if before is None:
        return source
    y, x = np.mgrid[0:height, 0:width]
    down, right = height / before.shape[0], width / before.shape[1]
    row = np.minimum((y / down).astype(int), before.shape[0] - 1)
    column = np.minimum((x / right).astype(int), before.shape[1] - 1)
    found = before[row, column]
    found = np.dstack(
        [
            np.clip(found[..., 0] * down + (y % down), 0, height - 1),
            np.clip(found[..., 1] * right + (x % right), 0, width - 1),
        ]
    ).astype(np.int32)
    return np.where(usable[found[..., 0], found[..., 1]][..., None], found, source).astype(np.int32)


def patched(picture: np.ndarray, hole: np.ndarray, source: np.ndarray, reach: float = 0.03) -> np.ndarray:
    """Fills a hole with patches of the paint around it, from coarse to fine (Wexler's completion). `source` is what
    they may be taken from, and `reach` how much more a patch from the far end of the picture costs than one from beside
    the hole."""
    rim = ((REACH, REACH), (REACH, REACH))
    paint = np.pad(picture.astype(np.float32), (*rim, (0, 0)), mode="edge")
    missing = np.pad(hole, rim, mode="edge").astype(bool)
    known, free = (~missing).astype(np.float32), np.pad(source, rim, mode="edge").astype(bool) & ~missing
    levels = max(1, int(np.ceil(np.log2(max(1.0, distance(missing).max() / 3)))) + 1)
    levels = min(levels, int(np.log2(min(hole.shape) / COARSEST)) + 1)
    kernel = np.ones((2 * REACH + 1, 2 * REACH + 1), np.uint8)
    now = found = None
    for level in range(levels - 1, -1, -1):
        size = max(COARSEST, paint.shape[1] >> level), max(COARSEST, paint.shape[0] >> level)

        def shrunk(what: np.ndarray, size: tuple[int, int] = size) -> np.ndarray:
            return cv2.resize(what, size, interpolation=cv2.INTER_AREA)

        weight = shrunk(known)
        coarse = shrunk(paint * known[..., None]) / np.maximum(weight, 1e-3)[..., None]
        gone = weight < (0.6 if level else 0.999)
        usable = ((shrunk(free.astype(np.float32)) > 0.98) & ~gone).astype(np.uint8)
        usable = cv2.erode(usable, kernel, borderType=cv2.BORDER_CONSTANT, borderValue=0) > 0
        if not usable.any():
            continue
        wanted = cv2.dilate(gone.astype(np.uint8), kernel) > 0
        if now is None:
            guess = (np.clip(coarse, 0, 1) * 255).astype(np.uint8)
            guess = cv2.inpaint(guess, gone.astype(np.uint8), 3, cv2.INPAINT_TELEA).astype(np.float32) / 255
        else:
            how = cv2.INTER_CUBIC if now.shape[1] < size[0] else cv2.INTER_AREA
            guess = cv2.resize(now, size, interpolation=how)
        now = np.where(gone[..., None], guess, coarse).astype(np.float32)
        found = _start(usable, found, 3 + level)
        far = reach / max(size) ** 2
        for turn in range(6 if level else 3):
            cost = np.full(gone.shape, 1e9, np.float32)
            _measure(now, coarse, wanted, found, cost, far)
            _search(now, coarse, usable, wanted, found, cost, 3 + turn, far)
            _vote(now, coarse, wanted, gone, found, cost, max(1e-4, float(np.percentile(cost[wanted], 75))))
    whole = np.where(missing[..., None], now, paint)[REACH:-REACH, REACH:-REACH]
    return np.clip(whole, 0, 1)


def folded(picture: np.ndarray, hole: np.ndarray) -> np.ndarray:
    """Ground whose lines run upwards, such as rock: the paint above and below is folded into the hole, and the one
    hands over to the other."""
    out, height = picture.copy(), len(picture)
    for x in range(picture.shape[1]):
        ends = np.flatnonzero(np.diff(np.concatenate([[0], hole[:, x].astype(np.int8), [0]])))
        for top, bottom in zip(ends[::2], ends[1::2], strict=True):
            y = np.arange(top, bottom)
            down = eased((y - top + 0.5) / (bottom - top))[:, None]
            above, below = 2 * top - 1 - y, 2 * bottom - y
            above, below = (
                np.where(above < 0, below if bottom < height else 0, above),
                np.where(below >= height, 2 * top - 1 - y, below),
            )
            above, below = (picture[np.clip(rows, 0, height - 1), x] for rows in (above, below))
            out[y, x] = above * (1 - down) + below * down
    return out


def cloned(
    picture: np.ndarray, hole: np.ndarray, pieces: Iterable[tuple[np.ndarray, tuple[float, float]]]
) -> np.ndarray:
    """Real paint from elsewhere in the picture, laid into a hole piece by piece: the share of each, and how many pixels
    to the right and down it is taken from. Its lines are its own, its light and shade those around the hole."""
    base = filled(picture, hole)
    out, size = base.copy(), hole.shape[::-1]
    for share, (right, down) in pieces:
        onto = np.float32([[1, 0, -right], [0, 1, -down]])
        there = cv2.warpAffine(picture, onto, size, borderMode=cv2.BORDER_REPLICATE)
        free = cv2.erode(cv2.warpAffine((~hole).astype(np.float32), onto, size, borderValue=0), np.ones((3, 3)))
        # Its own broad light is told only from what may be seen there.
        broad = blur(there * free[..., None], 32) / (blur(free, 32)[..., None] + 1e-3)
        share = (blur(share, 4) * np.clip(blur(free, 1.5) * 2 - 1, 0, 1))[..., None]
        out = out * (1 - share) + (base + there - broad) * share
    share = blur(hole.astype(np.float32), 0.8)[..., None]
    return np.clip(out * share + picture * (1 - share), 0, 1).astype(np.float32)
