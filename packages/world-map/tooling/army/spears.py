"""Finds the blades on which light can play once the wall lies bare: where the tip of each is, how long it is, and how
clearly it shows through the ice.

    uv run army/spears.py [FOLDER]

The painter kept each of them where `ranks.py` had laid it out, so they are told from there. What stands before a blade,
be it a man, a banner or the ruins at the foot of the wall, hides it, and that follows from the order in which all of it
was laid. How deep in the ice it is only the painting knows. Writes `army-spears.ts` into the package's own art, or into
another folder.
"""

import base64
import textwrap

import numpy as np

from kit.paths import art_folder, original
from kit.pictures import LUMA, blur, eased, read
from ranks import POINTS, army, blade_of, box_of, draw
from space import TRACED, WALL, View

# Each is told in four numbers of 16 bits: its tip from the south-west corner of the painting and its length, with so
# many steps to a map unit, and how clearly it shows, of so many.
STEPS, CLEAR = 64, 65535
# It counts when at least so much of it is free. What stands deeper in the ice takes less of the light.
FREE, BEHIND = 0.55, 0.62
MODULE = """/**
 * The blades of the host that one sees in the wall, as `tooling/army/spears.py` has found them on the painting, and the
 * way in which all of them point. `render/army.ts` unpacks them. That program reads the map's own code, so nothing of
 * what it reads may need this file, or it could never be made for the first time.
 */
export const SPEARS = {{
  west: {west}, south: {south}, steps: {steps}, clear: {clear}, point: [{east:.4f}, {north:.4f}],
  packed: [
{lines}
  ].join(''),
}} as const;
"""


class Books:
    """What was laid down last at every pixel of a view, by its number, and the number of each piece by the pixels that
    it may touch."""

    def __init__(self, view: View) -> None:
        self.last, self.pieces, self.count = np.zeros(view.shape, np.int32), {}, 0
        draw(view, self.lay)

    def lay(self, _: np.ndarray, picture: np.ndarray, left: float, top: float) -> None:
        self.count += 1
        x, y = round(left), round(top)
        height, width = picture.shape[:2]
        self.pieces[x, y, width, height] = self.count
        x0, y0, x1, y1 = max(x, 0), max(y, 0), min(x + width, self.last.shape[1]), min(y + height, self.last.shape[0])
        if x1 > x0 and y1 > y0:
            covers = picture[y0 - y : y1 - y, x0 - x : x1 - x, 3] > 0.5
            self.last[y0:y1, x0:x1][covers] = self.count


if __name__ == "__main__":
    west, south, wide, high = TRACED["windows"]["wall"]
    painted = read(original("army/wall.webp"))[..., :3].astype(np.float32) / 255
    view = View(west, south, west + wide, south + high, painted.shape[1] / wide)
    books = Books(view)
    luma = painted @ LUMA
    # The ruins before the wall are bright, and nothing in it is.
    open_ = (view.filled(WALL["outline"]) > 0.5) & (blur(luma, 1.2 * view.scale) < 0.52)
    # Where the ice is cloudy the contrasts in it are lost. Frost on it has some of its own, but nothing in it has so
    # much red.
    contrast = np.sqrt(np.maximum(blur((luma - blur(luma, 5 * view.scale)) ** 2, 5 * view.scale), 0))
    frosted = eased(blur(painted[..., 2], 2 * view.scale), 0.24, 0.40)

    way, rows, deeper = POINTS * [1, -1], [], 0
    for behind in (False, True):
        for one in army(behind):
            blade, lit = blade_of(view.on(one.tip), way, one.tall * view.scale)
            neck, tip = lit[0], lit[2]
            x, y = np.int32(np.floor(neck + np.outer(np.linspace(0.08, 0.88, 9), tip - neck))).T
            if not one.armed or min(x.min(), y.min()) < 0 or x.max() >= view.width or y.max() >= view.height:
                continue
            # It was laid in two pieces, the side in the light after all of it. What lies over them came later.
            number = books.pieces.get(box_of(lit), 0)
            free = ((books.last[y, x] == number) | (books.last[y, x] == number - 1)) & open_[y, x]
            if number == 0 or free.mean() < FREE:
                continue
            clear = (0.10 + 0.90 * eased(contrast[y, x].mean(), 0.012, 0.075)) * (1 - 0.9 * frosted[y, x].mean())
            long = float(np.linalg.norm(tip - neck)) / view.scale
            rows.append((one.tip[0] - west, one.tip[1] - south, long, clear * (BEHIND if behind else 1)))
            deeper += behind

    numbers = np.round(np.array(rows) * [STEPS, STEPS, STEPS, CLEAR]).astype("<u2")
    lines = "\n".join(f"    '{line}'," for line in textwrap.wrap(base64.b64encode(numbers.tobytes()).decode(), 160))
    told = {"west": west, "south": south, "steps": STEPS, "clear": CLEAR, "east": POINTS[0], "north": POINTS[1]}
    path = art_folder() / "army-spears.ts"
    path.write_text(MODULE.format(lines=lines, **told))
    print(f"{path.name}: {len(rows)} blades, {deeper} of them of the host behind")
