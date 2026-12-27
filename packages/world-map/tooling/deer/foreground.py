"""What stands before the deer and hides its foot: crowns, crests and pillars, as masks on a sheet of the canvas.

    uv run packages/world-map/tooling/deer/deer.py foreground

They were traced by hand and go to the edges that are painted there. Writes `foreground.png`, `foreground-asleep.png`
for the deer that lies there, whose leg comes to rest before the crest, and `range.png`, which keeps its dust in the
valley.
"""

import cv2
import numpy as np
from originals import untouched_sheet
from space import ABOVE, CANVAS_HEIGHT, CANVAS_WIDTH, MADE, SHEET_HEIGHT, SHEET_WIDTH, bytes_of
from tracing import TRACED, sixteenths, to_painted_edges

# Drawn so many times finer than the canvas. Only this stretch from north to south has anything in it.
FINER = 4
TOP, BOTTOM = 2 * (900 + ABOVE), 2 * (1500 + ABOVE)


def fine(points) -> np.ndarray:
    return sixteenths((np.array(points, float) + [0, ABOVE]) * FINER)


def blank() -> np.ndarray:
    return np.zeros((CANVAS_HEIGHT * FINER, CANVAS_WIDTH * FINER), np.uint8)


def on_sheet(drawing: np.ndarray) -> np.ndarray:
    return cv2.resize(drawing, (SHEET_WIDTH, SHEET_HEIGHT), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


def filled(*outlines) -> np.ndarray:
    drawing = blank()
    for outline in outlines:
        cv2.fillPoly(drawing, [fine(outline)], 255, cv2.LINE_AA, 4)
    return on_sheet(drawing)


def hanging(lines) -> np.ndarray:
    """Roots and twigs, no two of the same length."""
    drawing = blank()
    for number, line in enumerate(lines):
        top = line[0][1]
        long = 0.60 + 0.55 * ((number * 7) % 10) / 10
        cv2.polylines(
            drawing,
            [fine([(x, top + (y - top) * long) for x, y in line])],
            False,
            215,
            3 if number % 3 == 0 else 2,
            cv2.LINE_AA,
            4,
        )
    return on_sheet(drawing)


if __name__ == "__main__":
    traced = TRACED["foreground"]
    picture = untouched_sheet()[TOP:BOTTOM]
    stands = filled(traced["edge"], *traced["trees"])
    edges = to_painted_edges(picture, stands[TOP:BOTTOM], 7, 6e-4, 1.9, (5, 4), (5, 4))
    stands[TOP:BOTTOM] = np.maximum(edges, hanging(traced["hairs"])[TOP:BOTTOM])
    MADE.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(MADE / "foreground.png"), bytes_of(stands))

    still = filled(traced["asleep"])
    still[TOP:BOTTOM] = to_painted_edges(picture, still[TOP:BOTTOM], 5, 4e-4, 2.2, (4, 3), (3, 3))
    cv2.imwrite(str(MADE / "foreground-asleep.png"), bytes_of(stands * still))

    ridge, hills = traced["ridge"], traced["hills"]
    beyond = filled([*ridge, (ridge[0][0], 1700)])
    beyond = np.maximum(beyond, np.minimum(filled([*hills, (0, 1700), (0, 900)]), stands))
    beyond[TOP:BOTTOM] = to_painted_edges(picture, beyond[TOP:BOTTOM], 7, 6e-4, 1.9, (5, 4), (5, 4))
    cv2.imwrite(str(MADE / "range.png"), bytes_of(beyond))
    print(
        f"{100 * stands.mean():.1f} % of the canvas stands before it, and {100 * (stands * still).mean():.1f} % asleep"
    )
