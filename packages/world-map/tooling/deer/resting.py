"""The deer as it lies there in the end, for the land that keeps it. After `carried.py`.

    uv run deer/resting.py [bare]

**The mountain that sleeps there is the last picture of the film that goes before it**, only finer. Writes on sheets of
the canvas

  resting-whole.npy    it with all its shadows, as colours times cover and cover
  resting-shaded.npy   with that of its head alone, which falls on itself
  resting-plain.npy    without any
  resting-trees.npy    how much of it is wood and leaves, and resting-crown.npy how much is the forest on its head
  resting.png          it on its land, which is what the painter is shown (`windows.py`)

With `bare` it is shown in the paint in which it stands, to have its neck and its leg painted anew.
"""

import sys

import cv2
import numpy as np

from body import Body
from cutouts import ROOTS
from figure import Figure
from kit.pictures import bytes_of, read
from motion import Motion
from space import ABOVE, MADE, SHEET_HEIGHT, SHEET_SCALE, SHEET_WIDTH, Frame, made

# As fine as the sheets, but for the last digits: with all of them single pixels of the deer come out otherwise.
SCALE = round(SHEET_SCALE, 7)

if __name__ == "__main__":
    if sys.argv[1:] == ["bare"]:
        Body.lying = Body.paint
    figure = Figure(Frame(SCALE))
    frame, shows = figure.frame, figure.around.shows
    pose = Motion(figure.body).asleep()

    def on_sheet(picture: np.ndarray) -> np.ndarray:
        fine = 2 / frame.fine
        place = np.float32(
            [
                [fine, 0, -frame.left / frame.fine * 2 + fine / 2 - 0.5],
                [0, fine, (ABOVE - frame.top / frame.fine) * 2 + fine / 2 - 0.5],
            ]
        )
        return bytes_of(cv2.warpAffine(picture, place, (SHEET_WIDTH, SHEET_HEIGHT), flags=cv2.INTER_LINEAR))

    whole = None
    for name, of_head, on_land in (("whole", True, True), ("shaded", True, False), ("plain", False, False)):
        picture, _ = figure.whole(pose, shows, shadow_of_head=of_head, shadow_on_land=on_land)
        picture = on_sheet(picture)
        whole = picture if whole is None else whole
        np.save(MADE / f"resting-{name}.npy", picture)
    trees, crown = frame.empty(), frame.empty()
    for side in ROOTS:
        figure.cutouts.draw(trees, figure.cutouts.trees[side], figure.tree(pose, side)[0])
    figure.cutouts.draw(crown, figure.cutouts.crown, pose.head)
    np.save(MADE / "resting-trees.npy", on_sheet(trees[..., 3]))
    np.save(MADE / "resting-crown.npy", on_sheet(crown[..., 3]))

    whole, land = whole.astype(np.float32) / 255, read(made("body", "open.png")).astype(np.float32) / 255
    cv2.imwrite(str(MADE / "resting.png"), bytes_of(whole[..., :3] + land * (1 - whole[..., 3:])))
    print(f"it covers {100 * whole[..., 3].mean():.1f} % of the canvas")
