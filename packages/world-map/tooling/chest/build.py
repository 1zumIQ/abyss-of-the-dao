"""Gives the younger sister her build in the drawings where one size for all of her does not do.

She is 1.42 m tall and her sister 1.69 m, both slender. The painter made a gnome of her, with a head larger than her
sister's and a pack as large as herself. So she is taken apart: head and pack are cut out along the outlines in
`build.toml` and laid back smaller. What they covered goes on from what lies beside it, and the lid of the coffer comes
from a drawing in which nobody stands before it.

    uv run --env-file ../../../.env python -m chest.build "lift 3"

puts the drawing with its outlines and the finished cell side by side in `.daoyuan/world-map/chest/build.png`.
"""

import sys
import tomllib
from functools import cache
from typing import NamedTuple

import cv2
import numpy as np

from chest.stand import Standing, coffers, people, sheet
from kit.facts import facts
from kit.paths import MADE, TOOLING
from kit.pictures import bytes_of, carried_on

SHEET = facts()["chest"]["sheet"]
FINE = SHEET["scale"]
# Room around a cell, in pixels, for what reaches out of it on the way.
EDGE = 60
# The line around everything the painter drew: blue, green, red and cover.
INK = np.float32([0.13, 0.16, 0.22, 1])
# How far, in pixels of the cell, what lies beside the old outline of her head goes on behind the new one.
REACH = 10
# How far the rim of the open lid goes down behind her if nothing else is said, and in which steps it is laid.
RIM, STEP = 96, 24
# From how far to the left the paint beside her is repeated behind her, the nearest first.
STEPS = 13, 26, 39, 52, 65
# How far below the rim that still helps, where the lock hangs over the front of the box that is lent.
LOCK = 24


@cache
def told() -> dict:
    return tomllib.loads((TOOLING / "chest/build.toml").read_text())


def outline(text: str) -> np.ndarray:
    """An outline as an SVG has it, "x,y x,y", in pixels of the cell."""
    return np.float32([pair.split(",") for pair in text.split()]) + EDGE


def spot(at: list[float]) -> np.ndarray:
    return np.array(at) + EDGE


def way(numbers: list[float]) -> np.ndarray:
    """How a point of one drawing comes to lie in another, as OpenCV has it."""
    matrix = np.array(numbers).reshape(2, 3)
    matrix[:, 2] += EDGE - matrix[:, :2] @ [EDGE, EDGE]
    return matrix


def standing(name: str, number: int) -> Standing:
    alone = told()["sheet"].get(name, {}).get("kind") == "people"
    return (people if alone else coffers)(name)[number - 1]


@cache
def framed(name: str, number: int) -> np.ndarray:
    """A drawing at its place in the cell with the edge around it, as light times cover, and the cover."""
    cel, whole = standing(name, number).cel, sheet(name)
    light = np.dstack([cel.paint[..., :3] * cel.paint[..., 3:], cel.paint[..., 3]])
    size = round(whole.paint.shape[1] / whole.columns) + 2 * EDGE, round(whole.paint.shape[0] / whole.rows) + 2 * EDGE
    return cv2.warpAffine(light, np.float32([[1, 0, cel.left + EDGE], [0, 1, cel.top + EDGE]]), size)


def area(points: np.ndarray, shape: tuple[int, ...], more: int = 0) -> np.ndarray:
    """What an outline encloses, and so many pixels around it."""
    mask = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(mask, [np.int32(np.round((points + 0.5) * 16))], 1, cv2.LINE_8, 4)
    return cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * more + 1, 2 * more + 1))) > 0


def soft(mask: np.ndarray) -> np.ndarray:
    return cv2.GaussianBlur(np.float32(mask), (0, 0), 0.6)[..., None]


def bare(layer: np.ndarray) -> np.ndarray:
    """How far each spot lies from the paint of a layer."""
    return cv2.distanceTransform(np.uint8(layer[..., 3] < 0.5), cv2.DIST_L2, 5)


def going_on(layer: np.ndarray, where: np.ndarray) -> np.ndarray:
    """A layer whose paint goes on into the bare spots of `where` as it looks beside them."""
    colours = bytes_of(layer[..., :3] / np.maximum(layer[..., 3:], 1e-3))
    more = np.float32(cv2.inpaint(colours, np.uint8(layer[..., 3] < 0.97), 4, cv2.INPAINT_TELEA)) / 255
    cover = soft(where) * (1 - layer[..., 3:])
    return layer + np.dstack([more * cover, cover])


def under(top: np.ndarray, low: np.ndarray, where: np.ndarray | float = 1.0) -> np.ndarray:
    """One layer over another."""
    return top + low * (1 - top[..., 3:]) * where


def carried(layer: np.ndarray, matrix: np.ndarray, shape: tuple[int, ...]) -> np.ndarray:
    return cv2.warpAffine(layer, np.float32(matrix), shape[1::-1], flags=cv2.INTER_LINEAR)


def behind_her(coffer: np.ndarray, own: dict, uncovered: np.ndarray, lower: np.ndarray) -> np.ndarray:
    """The coffer where she covers it no longer, in the light of this drawing. `lower` is where her body was."""
    whole, matrix = told()["lid"][own["lid"]], way(own["laid"])

    def piece(lent: str, points: str, where: np.ndarray, down: float = 0) -> np.ndarray:
        moved, clean = where.copy(), framed(lent.split()[0], int(lent.split()[1]))
        moved[:, 2] += where[:, :2] @ (np.array(whole.get("way", [0, 0])) * down)
        return carried(clean * soft(area(outline(points), clean.shape)), moved, coffer.shape)

    # Where a drawing is mended with itself, its lid is there already.
    behind = np.zeros_like(coffer) if own.get("itself") else piece(own["lid"], whole["outline"], matrix)
    row, column = np.mgrid[: coffer.shape[0], : coffer.shape[1]]
    lining = np.zeros(coffer.shape[:2], bool)
    if "corner" in whole:
        # The rim runs straight down from the corner of the lid to its hinge, and the lining lies on its inner side.
        (x, y), down = matrix @ [*spot(whole["corner"]), 1], matrix[:, :2] @ whole["way"]
        down /= np.hypot(*down)
        aside, along = (column - x) * down[1] - (row - y) * down[0], (column - x) * down[0] + (row - y) * down[1]
        rim = np.zeros_like(coffer)
        for step in range(6):
            rim = under(rim, piece(own["lid"], whole["rim"], matrix, STEP * step - (6 if step else 0)))
        behind = under(behind, rim * (along < own.get("rim", RIM))[..., None])
        lining = (aside < -8) & (along > 3) & (along < own.get("rim", np.inf))
        for step in STEPS:
            moved = carried(coffer, [[1, 0, step], [0, 1, whole["slope"] * step]], coffer.shape)
            behind = under(behind, moved * lining[..., None])
    if "front" in own:
        lent, front = told()["front"], way(own["front"])
        behind = under(behind, piece(lent["from"], lent["outline"], front))
        # From the near corner of the box along its rim to the far one, and from there back to the hinge.
        (west, low), (east, far) = (front @ [*spot(corner), 1] for corner in lent["rim"])
        rise = (far - low) / (east - west)
        within = lower & (row < low + rise * (column - west) + LOCK)
        within &= column < min(east, own.get("until", np.inf) + EDGE)
        if "corner" in whole:
            (x, y) = matrix @ [*(spot(whole["corner"]) + whole["hinge"] * np.array(whole["way"])), 1]
            within &= row > y + (far - y) * (column - x) / (east - x)
        # What is in the box goes on as it looks beside her, along its rim.
        for step in own.get("steps", STEPS):
            moved = carried(coffer, [[1, 0, step], [0, 1, own.get("slope", rise) * step]], coffer.shape)
            behind = under(behind, moved * within[..., None])
    trusted = ~cv2.dilate(np.uint8(uncovered[..., 0] > 0.02), np.ones((3, 3))).astype(bool)
    trusted &= (behind[..., 3] > 0.97) & (coffer[..., 3] > 0.97)
    trusted &= np.abs(coffer[..., :3] - behind[..., :3]).max(-1) < 0.16
    off = np.where(trusted[..., None], coffer[..., :3] - behind[..., :3], 0).astype(np.float32)
    near = np.clip(cv2.GaussianBlur(np.float32(trusted), (0, 0), 20) * 6, 0, 1)[..., None]
    light = behind[..., :3] + carried_on(off, trusted, (2, 4, 8, 16, 32)) * near * behind[..., 3:]
    behind = np.dstack([np.clip(light, 0, behind[..., 3:]), behind[..., 3]])
    return going_on(under(coffer, behind, uncovered), (uncovered[..., 0] > 0.5) & lining)


def without_hairs(layer: np.ndarray, gone: np.ndarray) -> np.ndarray:
    """A layer without the ends of hair that no outline has caught. They hang together with nothing else."""
    layer = layer * (layer[..., 3:] > 0.06)
    count, names, sizes, _ = cv2.connectedComponentsWithStats(np.uint8(layer[..., 3] > 0))
    around = cv2.dilate(np.uint8(gone), np.ones((25, 25))) > 0
    for one in range(1, count):
        if sizes[one, cv2.CC_STAT_AREA] < 260 and around[names == one].all():
            layer[names == one] = 0
    return layer


class Parts(NamedTuple):
    """What a drawing is taken apart into. Where she is not before the coffer, `rest` is all but head and pack."""

    rest: np.ndarray
    body: np.ndarray | None
    head: np.ndarray
    pack: np.ndarray


def parts(name: str, number: int) -> Parts:
    own, paint = told()["drawing"][f"{name} {number}"], framed(name, number)
    nothing = np.zeros(paint.shape[:2], bool)
    head = area(outline(own["head"]), paint.shape)
    pack = area(outline(own["pack"]), paint.shape) & ~head if "pack" in own else nothing
    head_gone = area(outline(own["head"]), paint.shape, 2)
    if "curl" in own:
        head_gone |= area(outline(own["curl"]), paint.shape)
    pack_gone = cv2.dilate(np.uint8(pack), np.ones((3, 3))) > 0
    body_gone = area(outline(own["her"]), paint.shape, 2) if "her" in own else nothing
    gone = head_gone | pack_gone | body_gone
    painted = cv2.dilate(np.uint8(paint[..., 3] > 0.5), np.ones((3, 3))) > 0
    rest = without_hairs(paint * (1 - soft(gone)), gone)
    uncovered = soft(gone & painted)
    her = paint * soft(area(outline(own["her"]), paint.shape) & ~head & ~pack_gone) if "her" in own else rest
    if "spine" in own:
        # Under the pack she has a back, with a line along it like all of her.
        spine = outline(own["spine"])
        across = np.array([-1, 1]) * (spine[-1] - spine[0])[::-1]
        inwards = spine + 90 * across / np.hypot(*across)
        back = area(np.concatenate([spine, inwards[::-1]]), paint.shape) & pack_gone & ~head_gone
        line, last = np.zeros(paint.shape[:2], np.float32), spine[-1] - spine[-2]
        spine[-1] -= 6 * last / np.hypot(*last)
        cv2.polylines(line, [np.int32((spine + 0.5) * 16)], False, 1, 2, cv2.LINE_AA, 4)
        inside = soft(cv2.erode(np.uint8(pack_gone & ~head_gone), np.ones((5, 5))))
        line = 0.9 * cv2.GaussianBlur(line, (0, 0), 0.6)[..., None] * inside
        her = going_on(her, back) * (1 - line) + INK * line
        if "her" not in own:
            uncovered = uncovered * (1 - soft(back))
    rest = rest if "her" in own else her
    if "like" in own:
        # Nothing but the fangs has changed since the drawing before, so that one has what lies behind her.
        rest = under(rest, carried(parts(name, number - 1).rest, way(own["like"]), paint.shape), uncovered)
    elif "lid" in own:
        rest = behind_her(rest, own, uncovered, body_gone & ~head_gone if "her" in own else nothing)
    if "behind" in own:
        near = area(outline(own["behind"]), paint.shape) & head_gone & painted
        rest = going_on(rest, near & (bare(rest) < REACH))
        her = going_on(her, near & (bare(her) < REACH)) if "her" in own else her
    return Parts(rest, her if "her" in own else None, head, pack)


@cache
def whole_pack(told_in: str) -> np.ndarray:
    """A pack also where she hides it, for the drawings in which she hides more of it."""
    name, number = told_in.split()
    pack = parts(name, int(number)).pack
    paint = framed(name, int(number)) * soft(pack)
    return going_on(paint, area(outline(told()["drawing"][told_in]["under"]), pack.shape) & ~pack)


def smaller(scale: float | np.ndarray, about: np.ndarray, to: np.ndarray) -> np.ndarray:
    """Scales a layer about a spot, which comes to lie at another. Two numbers are across and down."""
    across, down = np.broadcast_to(scale, 2)
    return np.array([[across, 0, to[0] - across * about[0]], [0, down, to[1] - down * about[1]]])


def laid(cell: np.ndarray, layer: np.ndarray, matrix: np.ndarray) -> np.ndarray:
    """A layer over what is in a cell of the map already."""
    scale = np.sqrt(np.linalg.det(matrix[:, :2]))
    # Fine strokes would come and go between the pixels of the map if they were not spread over them first.
    spread = cv2.GaussianBlur(layer, (0, 0), 0.42 / scale)
    return under(cv2.warpAffine(spread, np.float32(matrix), cell.shape[1::-1], flags=cv2.INTER_LINEAR), cell)


def built(name: str, number: int) -> np.ndarray:
    """A drawing with her new build in its cell on the map."""
    own, stands = told()["drawing"][f"{name} {number}"], told()["sheet"][name]
    here, kind = standing(name, number), SHEET[stands["kind"]]
    fine = FINE / here.unit
    rest, body, head, pack = parts(name, number)
    size = np.array(own.get("size", stands.get("size", 1)))
    # Before the coffer only she gets another size, and stays on the toe on which she stands.
    whole = smaller(fine if body is not None else fine * size, spot([here.x, here.y]), np.array(kind["foot"]))
    layers = [(rest, whole)]
    her = whole
    if body is not None:
        her = smaller(fine * size, spot(own["toe"]), whole @ [*spot(own["toe"]), 1])
        layers.append((body, her))
    if pack.any():
        back, load = spot(own["back"]), np.sqrt(np.linalg.det(her[:, :2])) * stands["pack"]
        hung = smaller(load, back, her @ [*back, 1])
        if "hangs" in own:
            turned = way(own["hangs"])
            hung = np.column_stack([hung[:, :2] @ turned[:, :2], hung[:, :2] @ turned[:, 2] + hung[:, 2]])
            hers = whole_pack(own["whole"])
        else:
            hers = whole_pack(f"{name} {number}") if "under" in own else framed(name, number) * soft(pack)
        # From behind one sees the pack before her, from the front behind her.
        layers.insert(len(layers) - 1 if "under" in own or "hangs" in own else len(layers), (hers, hung))
    chin = spot(own["chin"])
    layers.append(
        (framed(name, number) * soft(head), smaller(FINE * stands["head"] / own["tall"], chin, her @ [*chin, 1]))
    )
    cell = np.zeros((*kind["cell"][::-1], 4), np.float32)
    for layer, matrix in layers:
        cell = laid(cell, layer, matrix)
    return cell


if __name__ == "__main__":
    name, number = sys.argv[1].split()
    own, before = told()["drawing"][sys.argv[1]], framed(name, int(number))
    ground = np.float32([0.6, 0.72, 0.62])
    seen = bytes_of(before[..., :3] + ground * (1 - before[..., 3:]))
    colours = {"head": (0, 255, 0), "her": (0, 160, 255), "pack": (255, 255, 0), "spine": (255, 0, 255)}
    for key, colour in colours.items():
        if key in own:
            cv2.polylines(seen, [np.int32((outline(own[key]) + 0.5) * 16)], key != "spine", colour, 1, cv2.LINE_AA, 4)
    cell = built(name, int(number))
    share, after = seen.shape[0] / cell.shape[0], cell[..., :3] + ground * (1 - cell[..., 3:])
    after = cv2.resize(after, None, fx=share, fy=share, interpolation=cv2.INTER_CUBIC)
    out = MADE / "chest/build.png"
    cv2.imwrite(str(out), np.concatenate([seen, bytes_of(after)], 1))
    print(out)
