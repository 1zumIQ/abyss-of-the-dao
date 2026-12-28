"""How a painted window is laid over the land and joined to it, so that nobody sees where.

A painter is shown a piece of the land and gives it back with something new on it. All else should have stayed, but it
comes back a little shifted and in other tones. So first a take is laid over what the painter was shown (`aligned`) and
gets its colours (`toned`). Then it takes over from the land: along the way on which one sees that least (`seam`), and
over a few pixels where it is fine and over many where it is broad (`blended`). All pictures are blue, green and red
from 0 to 1.
"""

import cv2
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import breadth_first_order, maximum_flow

from kit.pictures import blur, grey


def resized(picture: np.ndarray, size: tuple[int, int], how: int = cv2.INTER_AREA) -> np.ndarray:
    return cv2.resize(picture, size, interpolation=how)


# ---- A take over what the painter was shown


def flow_between(one: np.ndarray, other: np.ndarray) -> np.ndarray:
    """How far each spot of the one lies from the same in the other, told by their structure and not by their light."""
    height, width = one.shape[:2]

    def structure(picture: np.ndarray) -> np.ndarray:
        light = blur(resized(grey(picture), (width // 2, height // 2)), 1.6)
        own = light - blur(light, 40)
        return np.clip(128 + 40 * own / (np.sqrt(blur(own**2, 40)) + 0.02), 0, 255).astype(np.uint8)

    search = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    search.setFinestScale(1)
    search.setVariationalRefinementAlpha(40)
    flow = blur(search.calc(structure(one), structure(other), None), 6)
    return resized(flow, (width, height), cv2.INTER_LINEAR) * 2


def aligned(shown: np.ndarray, painted: np.ndarray, same: np.ndarray) -> np.ndarray:
    """Lays a take over what the painter was shown by one scale and one shift for each axis and never by a bend,
    measured where both show the same. It stays as large as it was painted."""
    height, width = shown.shape[:2]
    shrink = 1200 / max(height, width)
    small = (int(width * shrink), int(height * shrink))
    one, other = (resized(picture, small) for picture in (shown, painted))
    ground = resized(same.astype(np.float32), small, cv2.INTER_LINEAR) > 0.5
    flow = flow_between(one, other)
    light = grey(one)
    edges = blur(np.hypot(cv2.Sobel(light, cv2.CV_32F, 1, 0), cv2.Sobel(light, cv2.CV_32F, 0, 1)), 5)
    tells = ground & (edges > np.percentile(edges[ground], 40)) & (np.hypot(flow[..., 0], flow[..., 1]) < 20)
    y, x = np.mgrid[0 : small[1], 0 : small[0]].astype(np.float32)
    fits = []
    for axis, along in enumerate((x, y)):
        at, by = along[tells].astype(np.float64) - small[axis] / 2, flow[..., axis][tells].astype(np.float64)
        scale, shift = np.polyfit(at, by, 1)
        for _ in range(6):
            off = np.abs(by - (scale * at + shift))
            near = off < max(0.5, np.median(off) * 1.8)
            scale, shift = np.polyfit(at[near], by[near], 1)
        fits.append((float(scale), float(shift)))
    height, width = painted.shape[:2]
    y, x = np.mgrid[0:height, 0:width].astype(np.float32)
    from_x = x + fits[0][0] * (x - width / 2) + fits[0][1] * (width / small[0])
    from_y = y + fits[1][0] * (y - height / 2) + fits[1][1] * (height / small[1])
    return np.clip(cv2.remap(painted, from_x, from_y, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE), 0, 1)


def toned(shown: np.ndarray, painted: np.ndarray, same: np.ndarray, by_place: bool = True) -> np.ndarray:
    """Gives a take the colours of what the painter was shown, measured where both show the same: first by one mixing of
    the channels, then by what differs slowly from place to place. Where the greater part of a window is new, that says
    nothing of its middle and is left out."""
    height, width = shown.shape[:2]
    shrink = max(1, width // 1200)
    small = (width // shrink, height // shrink)
    one, other = resized(shown, small), resized(painted, small)
    ground = resized(same.astype(np.float32), small) > 0.98
    wanted, given = blur(one, 2)[ground][::7], blur(other, 2)[ground][::7]
    given = np.concatenate([given, np.ones((len(given), 1), np.float32)], 1)
    # Held near to no mixing at all where the measured colours do not decide it.
    tie = np.sqrt(len(given) * 2e-4)
    mixing = np.linalg.lstsq(
        np.concatenate([given, tie * np.eye(4)]), np.concatenate([wanted, tie * np.eye(4, 3)]), rcond=None
    )[0].astype(np.float32)
    mixed = np.clip(painted @ mixing[:3] + mixing[3], 0, 1)
    if not by_place:
        return mixed
    weight = ground.astype(np.float32)
    differs = (one - resized(mixed, small)) * weight[..., None]
    near, wide = blur(weight, 15), blur(weight, 60)
    by_near = blur(differs, 15) / (near[..., None] + 1e-5)
    by_wide = blur(differs, 60) / (wide[..., None] + 1e-5)
    share = np.clip(near * 3, 0, 1)[..., None]
    return np.clip(mixed + resized(by_near * share + by_wide * (1 - share), (width, height), cv2.INTER_LINEAR), 0, 1)


# ---- From the land to that


def seam(old: np.ndarray, new: np.ndarray, inside: np.ndarray, outside: np.ndarray, side: int) -> np.ndarray:
    """1 where the new picture is to show and 0 where the old one stays: they meet where they differ least. What is
    `inside` has to be new, and what is `outside` and the border have to stay. It is worked out on pictures whose longer
    side has so many pixels."""
    height, width = inside.shape
    smaller = side / max(height, width)
    size = int(width * smaller), int(height * smaller)

    def small(picture: np.ndarray) -> np.ndarray:
        return cv2.resize(picture.astype(np.float32), size, interpolation=cv2.INTER_AREA)

    one, other = small(old), small(new)
    differs = np.abs(blur(one, 0.8) - blur(other, 0.8)).sum(2)
    lines = np.abs(cv2.Laplacian(grey(one), cv2.CV_32F)) + np.abs(cv2.Laplacian(grey(other), cv2.CV_32F))
    cost = blur(differs + 0.5 * lines, 1.0) + 0.012

    # A net in which neighbours hold on to each other the more, the more one would see of a seam between them. The
    # weakest cut through it parts what has to stay from what has to be new.
    must, may_not = small(inside) > 0.5, small(outside) > 0.5
    border = np.ones_like(may_not)
    border[2:-2, 2:-2] = False
    count = size[0] * size[1]
    spots = np.arange(count).reshape(size[::-1])
    stays, comes = spots[(may_not | border) & ~(must & ~may_not)], spots[must & ~may_not]
    links = [(np.full(stays.size, count), stays, np.full(stays.size, 10**8))]
    links += [(comes, np.full(comes.size, count + 1), np.full(comes.size, 10**8))]
    for here, there in ((np.s_[:, :-1], np.s_[:, 1:]), (np.s_[:-1], np.s_[1:])):
        holds = np.maximum(1, (cost[here] + cost[there]) * 1250).ravel()
        links += [
            (spots[here].ravel(), spots[there].ravel(), holds),
            (spots[there].ravel(), spots[here].ravel(), holds),
        ]
    begins, ends, holds = (np.concatenate(part) for part in zip(*links, strict=True))
    net = csr_matrix((holds.astype(np.int32), (begins, ends)), shape=(count + 2, count + 2))
    left = net - maximum_flow(net, count, count + 1).flow
    left.data = np.maximum(left.data, 0)
    left.eliminate_zeros()
    shows = np.ones(count + 2, np.float32)
    shows[breadth_first_order(left, count, return_predecessors=False)] = 0
    return cv2.resize(shows[:count].reshape(size[::-1]), (width, height), interpolation=cv2.INTER_LINEAR)


def blended(old: np.ndarray, new: np.ndarray, share: np.ndarray, levels: int, soft: float) -> np.ndarray:
    """Lets fine detail change over a few pixels and broad tone over many."""
    height, width = share.shape
    below, right = -height % 2**levels, -width % 2**levels

    def padded(picture: np.ndarray) -> np.ndarray:
        return cv2.copyMakeBorder(picture.astype(np.float32), 0, below, 0, right, cv2.BORDER_REFLECT)

    one, other, part = padded(old), padded(new), padded(blur(share.astype(np.float32), soft))
    details = []
    for _ in range(levels):
        size = one.shape[1::-1]
        smaller = [cv2.pyrDown(picture) for picture in (one, other, part)]
        one, other = one - cv2.pyrUp(smaller[0], dstsize=size), other - cv2.pyrUp(smaller[1], dstsize=size)
        details.append(one * (1 - part[..., None]) + other * part[..., None])
        one, other, part = smaller
    out = one * (1 - part[..., None]) + other * part[..., None]
    for detail in reversed(details):
        out = cv2.pyrUp(out, dstsize=detail.shape[1::-1]) + detail
    return np.clip(out[:height, :width], 0, 1)
