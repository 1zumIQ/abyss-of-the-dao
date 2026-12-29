"""Packs the drawings of the beast and of the tamer's sleeve for the map.

    uv run python -m gourd.sheet [FOLDER]

`GOURD_SHEET` in `src/ui/art/gourd.ts` says how the drawings follow each other on the map's two sheets, and
`gourd/sheets.ts` on which of the painter's each of them is. Both go to `.daoyuan/world-map/gourd`.
"""

from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np

from gourd.cels import FOLDER, ROOM, Cel, cels, plan
from kit.cels import in_grid, keep_boxes, tight
from kit.facts import facts
from kit.paths import art_folder
from kit.pictures import LUMA, bytes_of, disc, eased

SHEET = facts()["gourd"]["sheet"]
FINE, CELL, FOOT = SHEET["scale"], SHEET["cell"], SHEET["foot"]
# How wide the sheet of the scene is, and how much of it stays empty around each drawing.
WIDTH, RIM = 2176, 8


def found() -> dict[tuple[str, int], tuple[str, int]]:
    """Each drawing by its run and its number in that: the sheet of the painter on which it is, and its cell there. Of
    one that was painted twice, the first counts."""
    where: dict[tuple[str, int], tuple[str, int]] = {}
    for name, runs in plan()["sheets"].items():
        cell = 0
        for run, first, last in runs:
            for number in range(first, last + 1):
                where.setdefault((run, number), (name, cell))
                cell += 1
    return where


def kept(run: str, count: int) -> list[tuple[str, int]]:
    """Which of the painter's drawings the map shows for a run, as many as it counts."""
    chosen = plan()["kept"].get(run, list(range(count)))
    if len(chosen) != count:
        raise SystemExit(f"The map counts {count} drawings in {run}, and gourd/sheets.ts keeps {len(chosen)}")
    return [(run, one) if isinstance(one, int) else tuple(one) for one in chosen]


def laid(cel: Cel, number: int, lies: dict) -> np.ndarray:
    """A drawing in its cell on the map, as light times cover, and the cover."""
    columns, rows = lies["grid"]
    across, down = plan()["size"][0] / columns, plan()["size"][1] / rows
    share = FINE / lies["unit"]
    # The spot on which it stands, in the cell that `cels.py` has cut out.
    x = number % columns * across - round(number % columns * across) + lies["place"][0] + ROOM
    y = number // columns * down - round(number // columns * down) + lies["place"][1] + ROOM
    height, width = cel.paint.shape[:2]
    # Fine strokes would come and go between the pixels of the map if they were not spread over them first.
    paint = cv2.GaussianBlur(cel.paint, (0, 0), 0.32 / share)
    kept = (1 - cel.scale) / 2
    place = np.float32(
        [
            [share * cel.scale, 0, FOOT[0] + (width * kept + cel.aside - x) * share],
            [0, share * cel.scale, FOOT[1] + (height * kept + cel.down - y) * share],
        ]
    )
    small = cv2.warpAffine(paint, place, CELL, flags=cv2.INTER_LINEAR)
    # The map enlarges them a little again. That softens the lines, which get back here what they lose there.
    crisp = np.clip(small + 0.55 * (small - cv2.GaussianBlur(small, (0, 0), 0.9)), 0, 1)
    return np.dstack([np.minimum(crisp[..., :3], crisp[..., 3:]), crisp[..., 3]])


def drawings_of(name: str) -> list[np.ndarray]:
    return [laid(cel, number, plan()["lies"][name]) for number, cel in enumerate(cels(name))]


# The coat in the middle of its three tones, blue, green and red. The painter comes near this on every sheet, and
# from one sheet to the next it may not change by a trace.
COAT = np.float32([133, 101, 108]) / 255


def coat_of(cells: list[np.ndarray]) -> np.ndarray:
    """The middle tone of the coat on a sheet of the painter."""
    whole = np.concatenate([cell[cell[..., 3] > 0.99] for cell in cells])[:, :3]
    grey = whole @ LUMA
    return np.median(whole[(whole[:, 0] - whole[:, 2] > 0.03) & (grey > 0.3) & (grey < 0.55)], axis=0)


def aired(cell: np.ndarray, coat: np.ndarray | None) -> np.ndarray:
    """The colours as they look in the soft light of the slope, the lines less black. With the `coat` of its sheet, all
    that is violet is moved to the one tone of the coat, and the fur becomes as white as the feathers of the dragon."""
    colour = cell[..., :3] / np.maximum(cell[..., 3:], 1e-3)
    grey = (colour @ LUMA)[..., None]
    if coat is not None:
        violet = eased(colour[..., :1] - colour[..., 2:], 0.0, 0.05) * (1 - eased(grey, 0.55, 0.75))
        cream = eased(colour[..., 2:] - colour[..., :1], 0.02, 0.08) * eased(grey, 0.6, 0.8)
        colour = colour * (1 + violet * (COAT / coat - 1))
        colour = colour - 0.45 * cream * (colour - grey)
        # Before anybody has touched it, nothing on the slope may be as bright as the stones of the path.
        colour = colour * (1 - 0.06 * eased(grey, 0.7, 0.95))
    else:
        # The cloth was drawn with a line of ink. In paint a fold is only a deeper tone of it.
        filled = cv2.morphologyEx(cell[..., :3], cv2.MORPH_CLOSE, disc(4)) / np.maximum(cell[..., 3:], 1e-3)
        line = eased(filled @ LUMA - grey[..., 0], 0.03, 0.12)[..., None]
        colour = colour + 0.78 * line * (filled - colour)
        # Its border is linen that has been washed often, and no white.
        colour = colour * (1 - 0.24 * eased(grey, 0.6, 0.85))
    veil = 0.04 * (1 - eased(grey, 0.05, 0.5))
    return np.dstack([colour * (1 - veil) + np.float32([0.55, 0.46, 0.44]) * veil, cell[..., 3]])


if __name__ == "__main__":
    where = found()
    wanted = {
        name: [drawing for run, one in SHEET[name]["runs"].items() for drawing in kept(run, one["count"])]
        for name in ("quiet", "play")
    }
    missing = {run for one in wanted.values() for run, number in one if (run, number) not in where}
    if missing:
        raise SystemExit(f"No sheet of the painter has {sorted(missing)}")
    names = sorted({where[drawing][0] for one in wanted.values() for drawing in one})
    with ProcessPoolExecutor() as pool:
        painted = dict(zip(names, pool.map(drawings_of, names), strict=True))
    # The sleeve has no coat.
    cloth = [name for name, runs in plan()["sheets"].items() if runs[0][0] in ("fling", "drag")]
    coats = {name: None if name in cloth else coat_of(cells) for name, cells in painted.items()}
    for name, coat in coats.items():
        if coat is not None:
            print(f"{name:9} has a coat of", *(coat[::-1] * 255).round().astype(int))
    for name, one in wanted.items():
        cells = [painted[sheet][cell] for sheet, cell in (where[drawing] for drawing in one)]
        # Whatever reaches the border of its cell would be cut off there.
        for (run, number), cell in zip(one, cells, strict=True):
            rim = max(cell[0, :, 3].max(), cell[-1, :, 3].max(), cell[:, 0, 3].max(), cell[:, -1, 3].max())
            if rim > 0.2:
                print(f"{run} {number} is cut off at the border of its cell")
        lit = [aired(cell, coats[where[drawing][0]]) for drawing, cell in zip(one, cells, strict=True)]
        if name == "play":
            sheet, boxes = tight(lit, WIDTH, RIM, RIM)
            told = {"PLAY_CELS": ("The scene, from its first drawing to its last.", sheet, RIM, boxes)}
            keep_boxes(art_folder() / "gourd-cels.ts", "tooling/gourd/sheet.py", told)
        else:
            sheet = in_grid(lit, SHEET[name]["grid"])
        cv2.imwrite(str(FOLDER / f"{name}.png"), bytes_of(sheet))
        print(name, len(cells), "drawings,", f"{sheet.shape[1]} x {sheet.shape[0]}")
