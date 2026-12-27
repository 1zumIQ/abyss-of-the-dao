"""What the films of the deer that lies down and of the deer that wakes show in one moment. `breakout.py` does the same
for the first time that it rises."""

from typing import Protocol

import numpy as np

from figure import Figure
from kit.pictures import eased
from motion import Motion, frames_of
from space import FRAMES_A_SECOND
from surroundings import MEETS
from water import Spill, Surf

# Where something of it goes into the sea or comes out: its knee, its chin and its foot (see `Surf`).
SPLASHES = {
    "lie": [(2.36, 1545, 1424, 0.80, 50, 0.24), (4.88, 1794, 1265, 0.80, 46, 0.26)],
    "wake": [
        (1.42, 1792, 1265, 0.32, 46, 0.60),
        (2.78, 1540, 1424, 0.36, 46, 0.60),
        (3.94, 1628, 1436, 0.72, 54, 0.24),
    ],
}
# The ground lines of the leg in the sea, and of the head and neck that lie there.
OF_LEG, OF_HEAD = 1412.0, 1225.0
# For so many frames the shutter is open.
SHUTTER = 0.50


def along_leg(x: np.ndarray) -> np.ndarray:
    """The ground line of its leg for the dust: that goes out from the breast and stands in the sea."""
    out = eased((x - 1390) / 120)
    return (MEETS(x) - 2) * (1 - out) + OF_LEG * out


class Scene(Protocol):
    def moment(self, time: float, samples: int = 1) -> tuple[np.ndarray, np.ndarray]:
        """What the film shows so many seconds after its beginning, as colours times cover and cover, and the ground
        line of what is nearest there, below 0 where that is no part of the deer. What moves is blurred over so many
        samples."""


class LiesOrWakes:
    def __init__(self, figure: Figure, motion: Motion, name: str) -> None:
        self.figure, self.motion, self.name = figure, motion, name
        heads = np.array([motion.pose(name, frame).head for frame in range(frames_of(name) + 1)])
        self.spill = Spill(figure.frame, name, heads)
        self.surf = Surf(figure.frame, SPLASHES[name], 5)

    def moment(self, time: float, samples: int = 1) -> tuple[np.ndarray, np.ndarray]:
        frame, around = self.figure.frame, self.figure.around
        swell = around.swell(self.name, time)
        shows = around.shows_at(swell)
        picture = 0
        for sample in range(samples):
            at = time * FRAMES_A_SECOND + ((sample + 0.5) / samples - 0.5) * SHUTTER
            pose = self.motion.pose(self.name, at)
            whole, covers = self.figure.whole(pose, shows, swell, time)
            picture = picture + whole
        picture = picture / samples
        self.spill.draw(picture, time, self.motion.pose(self.name, time * FRAMES_A_SECOND).head)
        picture = self.surf.over(picture, time)
        # For the dust it stands where one sees it meet the ground, or what rises there would be behind it. Its head
        # comes to lie out in the sea. All else is water or a shadow, and that lies on the ground.
        meets, lies = MEETS(frame.x) - 2, float(eased((pose.lies - 0.35) / 0.3))
        ground = np.where(covers["body"] > 0.5, meets, -frame.y)
        ground = np.where(covers["leg"] > 0.5, along_leg(frame.x), ground)
        ground = np.where(covers["head"] > 0.5, meets * (1 - lies) + OF_HEAD * lies, ground)
        return picture, ground.astype(np.float32)
