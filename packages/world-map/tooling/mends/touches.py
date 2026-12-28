"""Try the hand repairs on the map as it is now, without writing into it.

    uv run mends/touches.py m-moon-right y-gallery

The painting already includes the repairs. These are working comparisons for a redraw. Supply a window from before
the repair to retouch() to work on an earlier state. All colours are blue, green and red from zero to one.
"""

import sys
import tomllib
from pathlib import Path

import cv2
import numpy as np

from kit.painting import graded, painting
from kit.paths import MADE, original
from kit.pictures import blur, bytes_of, disc, eased, grey, grown
from mends.tracing import FINE, Window
from mends.windows import TRACES

TOUCHES = tomllib.loads(Path(__file__).with_suffix(".toml").read_text())


def mix(old: np.ndarray, new: np.ndarray, share: np.ndarray) -> np.ndarray:
    return old * (1 - share[..., None]) + new * share[..., None]


def sky(picture: np.ndarray, hole: np.ndarray) -> np.ndarray:
    """Fill with the colours around the hole. Near colours have the first say."""
    known = (~hole).astype(np.float32)
    around = np.zeros_like(picture)
    done = np.zeros_like(known)
    for size in (5, 12, 26, 54, 110, 220):
        weight = blur(known, size)
        share = np.clip(weight * 5, 0, 1) * (1 - done)
        around += blur(picture * known[..., None], size) / (weight[..., None] + 1e-6) * share[..., None]
        done += share
    return mix(picture, around, eased(cv2.distanceTransform(np.uint8(hole), cv2.DIST_L2, 5) / 6))


def grainy(picture: np.ndarray, hole: np.ndarray, sample: np.ndarray) -> np.ndarray:
    """Put the grain of a neighbouring patch back over a repair."""
    y, x = np.where(sample)
    grain = (picture - blur(picture, 2.5))[y.min() : y.max() + 1, x.min() : x.max() + 1]
    both = np.hstack([grain, grain[:, ::-1]])
    tile = np.vstack([both, both[::-1]])
    height, width = hole.shape
    more = np.tile(tile, (height // tile.shape[0] + 1, width // tile.shape[1] + 1, 1))[:height, :width]
    depth = cv2.distanceTransform(np.uint8(hole), cv2.DIST_L2, 5)
    return sky(picture, hole) + more * eased(depth / 4)[..., None]


def curve(points: list) -> np.ndarray:
    """The two end knots of a line of light are held still."""
    line = np.float32(points)
    knots = np.vstack([line[:1], line, line[-1:]])
    parts = []
    for a, b, c, d in zip(knots, knots[1:], knots[2:], knots[3:], strict=False):
        for t in np.linspace(0, 1, 24, endpoint=False):
            parts.append(
                0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3)
            )
    return np.vstack([*parts, line[-1:]])


def moon(window: Window, picture: np.ndarray, spot: dict) -> np.ndarray:
    """Fit the two arcs on opposite sides of a joint, then carry the edge across the gap."""
    joint, span, smear = spot["joint"], spot["span"], spot["smear"]
    rows = window.grid()[1][:, 0]
    side = window.side
    columns = np.arange(side)
    calm = blur(picture, 1.2)
    warm = calm[..., 2] - calm[..., 0]
    edge = np.full(side, np.nan)
    for y, north in enumerate(rows):
        guess = (np.interp(north, *zip(*spot["arc"], strict=True)) - window.west) * FINE
        start, end = int(max(2, guess - 7 * FINE)), int(min(side - 3, guess + 7 * FINE))
        part = warm[y, start:end]
        low, high = np.percentile(part, (12, 88))
        if high - low < 0.05:
            continue
        on = part > (low + high) / 2
        ends = np.where(on[:-1] & ~on[1:])[0]
        if len(ends):
            edge[y] = ends[np.abs(ends + start - guess).argmin()] + start + 0.5

    def circle(where: np.ndarray) -> np.ndarray:
        x, y = edge[where], np.where(where)[0].astype(float)
        close = np.isfinite(x)
        for _ in range(4):
            points = np.c_[x[close], y[close], np.ones(close.sum())]
            fit = np.linalg.lstsq(points, -(x[close] ** 2 + y[close] ** 2), rcond=None)[0]
            cx, cy = -fit[0] / 2, -fit[1] / 2
            radius = np.sqrt(cx * cx + cy * cy - fit[2])
            error = np.abs(np.hypot(x - cx, y - cy) - radius)
            close = np.isfinite(x) & (error < max(1.5, 2.5 * np.nanmedian(error)))
        return cx + np.sqrt(np.maximum(radius**2 - (columns - cy) ** 2, 0))

    top, bottom = circle(rows > joint + smear), circle(rows < joint - smear)
    share = eased((rows - (joint - span)) / (2 * span))
    goal = bottom * (1 - share) + top * share
    shift = goal - np.where(rows > joint, top, bottom)
    far = np.abs(columns[None] - goal[:, None]) / FINE
    mx = (columns[None] - shift[:, None] * (1 - eased(far / 26))).astype(np.float32)
    my = np.broadcast_to(np.arange(side, dtype=np.float32)[:, None], mx.shape)
    turned = np.clip(cv2.remap(picture, mx, my, cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE), 0, 1)
    first, last = [np.abs(rows - v).argmin() for v in (joint + smear, joint - smear)]
    joined = turned.copy()
    for row in range(first, last + 1):
        parts = []
        for at in (first, last):
            along = (columns[None] - goal[row] + goal[at]).astype(np.float32)
            parts.append(
                cv2.remap(
                    turned[at : at + 1], along, np.zeros_like(along), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
                )
            )
        amount = eased((row - first) / (last - first))
        joined[row] = parts[0] * (1 - amount) + parts[1] * amount
    return mix(turned, joined, 1 - eased((far - 5) / 5))


def gallery(window: Window, picture: np.ndarray, spot: dict) -> np.ndarray:
    """Lift the falling end of the roof. Its posts stay on the floor and the corner of the tower stays in front."""
    east, north = window.grid()
    roof = window.inside(spot["roof"], window.side)
    lift = np.clip((east + 351.6) / 13.3, 0, 1.05) * 1.25
    foot, beam = -659.2 - 0.11 * (east + 350), -650.4 - 0.21 * (east + 350)
    amount = lift * np.clip((north - foot) / np.maximum(beam - foot, 0.5), 0, 1) * eased((-642.9 - north) / 1.3)
    source = north - amount
    x = (east - window.west) * FINE
    for _ in range(12):
        y = (window.north - source) * FINE
        source = north - cv2.remap(amount, x - 0.5, y - 0.5, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    behind = cv2.remap(
        picture, (east - 2.3 - window.west) * FINE - 0.5, (window.north - (north + 0.45)) * FINE - 0.5, cv2.INTER_CUBIC
    )
    under = blur(window.inside(spot["under"], window.side).astype(np.float32), 0.8)
    large = cv2.resize(mix(picture, behind, under), None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
    new = cv2.remap(
        large,
        x * 2 - 0.5,
        (window.north - source) * FINE * 2 - 0.5,
        cv2.INTER_LANCZOS4,
        borderMode=cv2.BORDER_REPLICATE,
    )
    keep = blur(window.inside(spot["tip"], window.side).astype(np.float32), 0.5)
    depth = cv2.distanceTransform(np.uint8(roof), cv2.DIST_L2, 5)
    return mix(picture, np.clip(new, 0, 1), np.where(east > -338.4, roof, eased(depth / 4)) * (1 - keep))


def retouch(name: str, window: Window, picture: np.ndarray) -> np.ndarray:
    spot = TOUCHES[name]

    def inside(key: str) -> np.ndarray:
        return window.inside(spot[key], window.side)

    if name == "m-moon-right":
        return moon(window, picture, spot)
    if name == "y-gallery":
        return gallery(window, picture, spot)
    if name == "c-castle":
        approved = np.load(original("mends/castle/studies.npz"))["cas-r"].astype(np.float32) / 65535
        cuts = [TRACES[key] for key in spot["over"]]
        where = window.inside([line for cut in cuts for line in cut.get("lay", cut["mask"])], window.side)
        return mix(picture, approved, blur(grown(where, disc(19)).astype(np.float32), 4))
    if name == "m-beam":
        east, north = window.grid()
        light = eased((north - 9731) / 16) * (1 - eased((north - 9762) / 6)) * eased((37 - np.abs(east - 744)) / 4)
        return mix(picture, blur(picture, 7), light)
    if name == "m-ghost":
        light = grey(picture)
        thin = (light - cv2.morphologyEx(blur(light, 1), cv2.MORPH_OPEN, disc(19)) > 0.035) & inside("rock")
        hole = grown(thin, disc(7))
        filled = cv2.inpaint(bytes_of(picture), np.uint8(hole), 9, cv2.INPAINT_TELEA).astype(np.float32) / 255
        return mix(picture, blur(filled, 2), blur(hole.astype(np.float32), 2))
    if name == "m-petal":
        hole = inside("hole")
        return mix(
            picture, sky(picture, hole | inside("flower")), np.clip(blur(hole.astype(np.float32), 1.1) * 1.05, 0, 1)
        )

    if "restore" in spot:
        old = np.load(original("mends/touches/studies.npz"))["m-was"].astype(np.float32) / 65535
        picture = mix(picture, old, blur(inside("restore").astype(np.float32), spot["reach"]))
        if name == "m-restore":
            return picture
    hole = inside("hole")
    plain = grainy(picture, hole, inside("like"))
    if name == "m-touch2":
        return plain
    if name == "m-touch6":
        return mix(picture, plain, blur(inside("blend").astype(np.float32), 4))
    ink = window.ink([curve(line) for line in spot["lines"]], window.side, spot["width"])
    if name == "m-touch5":
        ink = np.clip(blur(ink, 1.6) * 1.15, 0, 1)
        glow = mix(plain, np.float32([0.62, 0.42, 0.12]), blur(ink, 7) * 0.30)
        lit = mix(glow, np.float32([0.88, 0.72, 0.30]), ink * 0.9)
        return mix(picture, lit, blur(inside("blend").astype(np.float32), 5))
    halo = np.clip(blur(ink, 4) * 1.6, 0, 1) * 0.34
    glow = 1 - (1 - plain) * (1 - halo[..., None] * np.float32([1, 0.62, 0.45]) * 0.55)
    lit = mix(glow, np.float32([1, 0.95, 0.92]), ink * 0.92)
    return mix(plain, lit, np.clip(blur(hole.astype(np.float32), 2) * 1.2, 0, 1))


if __name__ == "__main__":
    out = MADE / "mends/touches"
    out.mkdir(parents=True, exist_ok=True)
    for key in sys.argv[1:] or TOUCHES:
        where = TOUCHES[key]
        frame = Window(where["at"], where["px"])
        wide = frame.side / FINE
        before = painting(frame.west, frame.north - wide, frame.west + wide, frame.north, FINE)
        after = retouch(key, frame, before).astype(np.float32)
        cv2.imwrite(str(out / f"{key}.png"), bytes_of(graded(np.hstack([before, after]))))
        print(key, flush=True)
