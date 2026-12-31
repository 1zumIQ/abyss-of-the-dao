"""How drawings come off the sheets of a painter, and how they get onto the sheets of the map.

A painter puts them on plain ground, magenta or green, which none of them has, and that is taken out again (`lifted`).
On the way they are light: colours as far as they cover, for so they can be moved, mixed and made smaller (`covering`).
A picture file has the colours without their cover (`uncovered`). On a sheet of the map each lies in a cell of a grid
(`in_grid`), or, where that would leave most of the sheet empty, cut close and beside the next (`packed`, `tight`).
"""

from pathlib import Path

import numpy as np

from kit.pictures import eased

# Below this much magenta it is a tongue or a rosy cheek, above it the ground shines through.
ROSY, GROUND = 0.16, 0.93


def ground_of(picture: np.ndarray, rim: int = 20) -> np.ndarray:
    """The colour of the ground on which a sheet was painted, which is never quite the one that was asked for."""
    return np.median(np.concatenate([picture[:rim].reshape(-1, 3), picture[-rim:].reshape(-1, 3)]), axis=0)


def magenta(picture: np.ndarray, ground: np.ndarray) -> np.ndarray:
    """How much of its magenta ground shows at each spot of a sheet, from 0 to 1."""
    much = np.minimum(picture[..., 0], picture[..., 2]) - picture[..., 1]
    return much / (min(ground[0], ground[2]) - ground[1])


def lifted(sheet: np.ndarray) -> np.ndarray:
    """A sheet on magenta as colours from 0 to 1 with their cover, and the ground gone. Nothing on it may have more red
    AND more blue than green, so the ground can be told from it in the edge of a brush mark too."""
    picture = np.float32(sheet) / 255
    ground = ground_of(picture)
    cover = 1 - eased(magenta(picture, ground), ROSY, GROUND)
    paint = (picture - (1 - cover[..., None]) * ground) / np.maximum(cover[..., None], 0.05)
    # What is left of it on an edge or in a puff of breath goes as well. Only what is truly red may keep its rosy tint.
    rosy = 0.12 * eased(paint[..., 2] - paint[..., 0], 0.08, 0.3)
    spill = np.maximum(np.minimum(paint[..., 0], paint[..., 2]) - paint[..., 1] - rosy, 0)
    paint[..., 0] -= spill
    paint[..., 2] -= spill
    return np.dstack([np.clip(paint, 0, 1), cover])


def covering(paint: np.ndarray) -> np.ndarray:
    """Colours as light: only as far as they cover."""
    return np.dstack([paint[..., :3] * paint[..., 3:], paint[..., 3]])


def uncovered(light: np.ndarray) -> np.ndarray:
    """The colours of that again, without their cover."""
    return np.dstack([light[..., :3] / np.maximum(light[..., 3:], 1e-3), light[..., 3]])


def bounds(cover: np.ndarray, least: float = 0.02) -> tuple[int, int, int, int]:
    """The first row and column that a drawing covers at all, and those after the last."""
    rows, columns = (np.flatnonzero(cover.max(axis) > least) for axis in (1, 0))
    return rows[0], columns[0], rows[-1] + 1, columns[-1] + 1


def in_grid(cells: list[np.ndarray], grid: list[int]) -> np.ndarray:
    """Cells of one size in reading order, so many beside and below each other."""
    high, wide = cells[0].shape[:2]
    sheet = np.zeros((grid[1] * high, grid[0] * wide, 4), np.float32)
    for at, cell in enumerate(cells):
        row, column = divmod(at, grid[0])
        sheet[row * high : (row + 1) * high, column * wide : (column + 1) * wide] = cell
    return sheet


def packed(paints: list[np.ndarray], wide: int, apart: int) -> tuple[np.ndarray, list[tuple[int, int]]]:
    """All of them on one sheet, so many pixels apart, the tallest first and row after row, and where each has its
    north-west corner."""
    spots, x, y, tall = [(0, 0)] * len(paints), apart, apart, 0
    for index in sorted(range(len(paints)), key=lambda one: -paints[one].shape[0]):
        high, across = paints[index].shape[:2]
        if x + across + apart > wide:
            x, y, tall = apart, y + tall + apart, 0
        spots[index], x, tall = (x, y), x + across + apart, max(tall, high)
    sheet = np.zeros(((y + tall + apart + 3) // 4 * 4, wide, 4), np.float32)
    for paint, (left, top) in zip(paints, spots, strict=True):
        sheet[top : top + paint.shape[0], left : left + paint.shape[1]] = paint
    return sheet, spots


def tight(cells: list[np.ndarray], wide: int, rim: int, step: int) -> tuple[np.ndarray, list[list[int]]]:
    """Cells of one size on one sheet, each cut down to its drawing with an empty rim of at least so many pixels. For
    each it tells where the piece lies on the sheet, how wide and how high it is, and where in its cell it was, all in
    steps of so many pixels. Pieces begin and end only at such steps. So a coarser level has the very pixels that it had
    for the whole cells, as long as one of them is no larger than a step, and nothing of a neighbour as long as it is no
    larger than the rim. What covers a spot by a single step of its byte is left out, for no packing keeps that."""
    pieces, places = [], []
    for cell in cells:
        up, left, bottom, right = bounds(cell[..., 3], 1.5 / 255)
        up, left = ((at - rim) // step * step for at in (up, left))
        bottom, right = (-(-(at + rim) // step) * step for at in (bottom, right))
        high, across = cell.shape[:2]
        whole = np.zeros((bottom - up, right - left, 4), np.float32)
        seen = np.s_[max(up, 0) : min(bottom, high), max(left, 0) : min(right, across)]
        whole[seen[0].start - up : seen[0].stop - up, seen[1].start - left : seen[1].stop - left] = cell[seen]
        pieces.append(whole)
        places.append((left, up))
    sheet, spots = packed(pieces, wide, 0)
    return sheet, [
        [value // step for value in (*spot, piece.shape[1], piece.shape[0], *place)]
        for spot, piece, place in zip(spots, pieces, places, strict=True)
    ]


def keep_boxes(path: Path, program: str, sheets: dict[str, tuple[str, np.ndarray, int, list[list[int]]]]) -> None:
    """Writes down for the map how `tight` has laid out some sheets, each by its name, with what is on it, the sheet
    itself, the step and the boxes."""
    text = f"""/**
 * How `{program}` has packed drawings that were cut close: how many pixels wide and high a sheet is, and
 * for each of its drawings a box in steps of so many pixels, by its corner on the sheet, its width and its height, and
 * then where that corner was in the cell of the drawing. All corners are the ones in the north-west.
 */
"""
    for name, (what, sheet, step, boxes) in sheets.items():
        rows = "".join(f"    [{', '.join(map(str, box))}],\n" for box in boxes)
        size = f"[{sheet.shape[1]}, {sheet.shape[0]}]"
        text += f"/** {what} */\nexport const {name} = {{\n  size: {size}, step: {step},\n"
        text += f"  boxes: [\n{rows}  ],\n}} as const;\n"
    path.write_text(text)
