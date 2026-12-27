"""The painted pieces of the deer that are moved as flat pictures: its head and its ear, and the forest and the two
trees that grow on it."""

import json
from dataclasses import dataclass, replace
from functools import cached_property

import cv2
import numpy as np

from kit.pictures import blur
from raster import DARKENS, MIST
from space import DEGREE, MADE, Frame, on
from tracing import TRACED, drawn

# Spots of the standing deer about which its pieces turn: where its neck carries the head, where the forest and the ear
# hang on that, and the roots of its trees.
POLL, CROWN, EAR = (1290.0, 545.0), (1290.0, 440.0), (1228.0, 505.0)
ROOTS = {"left": (1150.0, 352.0), "right": (1440.0, 384.0)}
# How far the trees reach from their roots.
TALL = 440
# Empty pixels around each picture.
RIM = 2


@dataclass(frozen=True)
class Cutout:
    """Colours times cover and cover, where the picture begins on the canvas, and the size of its pixels there."""

    picture: np.ndarray
    left: float
    top: float
    wide: float
    high: float

    def masked(self, mask: np.ndarray) -> "Cutout":
        return replace(self, picture=self.picture * mask[..., None])


@dataclass(frozen=True)
class Bend:
    """How a tree gives way: about its root, by two angles in degrees that count the more the farther from there, the
    second only near its ends."""

    root: tuple[float, float]
    angles: tuple[float, float]


class Cutouts:
    def __init__(self, frame: Frame) -> None:
        self.frame = frame
        self.boxes = json.loads((MADE / "pieces.json").read_text())
        # From the canvas to the middles of the pixels.
        fine = frame.fine
        self.onto = np.array(
            [[fine, 0, -frame.canvas_left * fine - 0.5], [0, fine, -frame.canvas_top * fine - 0.5], [0, 0, 1]]
        )

    def piece(self, name: str) -> Cutout:
        left, top, width, height = self.boxes[name]
        across, down = (max(1, round(side * self.frame.fine)) for side in (width, height))
        picture = cv2.imread(str(MADE / f"pieces/{name}.png"), cv2.IMREAD_UNCHANGED).astype(np.float32) / 255
        picture[..., :3] *= picture[..., 3:]
        picture = cv2.resize(picture, (across, down), interpolation=cv2.INTER_AREA)
        picture = cv2.copyMakeBorder(picture, RIM, RIM, RIM, RIM, cv2.BORDER_CONSTANT)
        return Cutout(picture, left, top, width / across, height / down)

    def inside(self, cutout: Cutout, outline, soft: float) -> np.ndarray:
        """What of a cutout lies inside of a traced outline."""
        spots = (np.array(outline, float) - [cutout.left, cutout.top]) / [cutout.wide, cutout.high]
        mask = drawn(cutout.picture.shape[:2], spots + RIM - 0.5)
        return blur(mask.astype(np.float32) / 255, soft * self.frame.scale / 0.6)

    @cached_property
    def whole_head(self) -> Cutout:
        return self.piece("head")

    @cached_property
    def head(self) -> Cutout:
        """Without the ear."""
        return self.whole_head.masked(1 - self.inside(self.whole_head, TRACED["ear"]["joint"], 0.9))

    @cached_property
    def ear(self) -> Cutout:
        """The ear, which reaches under the head."""
        return self.whole_head.masked(self.inside(self.whole_head, TRACED["ear"]["outline"], 0.5))

    @cached_property
    def crown(self) -> Cutout:
        """The forest on the top of its head."""
        return self.piece("crown")

    @cached_property
    def trees(self) -> dict[str, Cutout]:
        return {side: self.piece(side) for side in ROOTS}

    def draw(
        self,
        picture: np.ndarray,
        cutout: Cutout,
        placed: np.ndarray,
        shows: dict[str, np.ndarray] | None = None,
        by: str = "body",
        bend: Bend | None = None,
    ) -> None:
        """Lays a cutout over a picture. `shows` hides what the ground hides (see `Surroundings.shows`), by the mask of
        this name; on the body the foot is darker and lies in the mist of the valley."""
        frame, source = self.frame, cutout.picture
        onto = self.onto @ placed
        own = np.array(
            [
                [cutout.wide, 0, cutout.left + cutout.wide / 2 - RIM * cutout.wide],
                [0, cutout.high, cutout.top + cutout.high / 2 - RIM * cutout.high],
                [0, 0, 1],
            ]
        )
        place = onto @ own
        height, width = source.shape[:2]
        corners = np.array([[0, 0, 1], [width, 0, 1], [0, height, 1], [width, height, 1]]) @ place.T
        beyond = 4
        if bend:
            beyond = 6 + (abs(bend.angles[0]) + abs(bend.angles[1])) * DEGREE * TALL * frame.fine * 1.2
        x0, y0 = (int(max(0, corners[:, axis].min() - beyond)) for axis in (0, 1))
        x1, y1 = (int(min(frame.size[axis], corners[:, axis].max() + beyond)) for axis in (0, 1))
        if x1 <= x0 or y1 <= y0:
            return
        spot = np.s_[y0:y1, x0:x1]
        if bend:
            x, y = self.bent(spot, on(onto, bend.root), bend.angles)
            back = np.linalg.inv(place).astype(np.float32)
            laid = cv2.remap(
                source,
                back[0, 0] * x + back[0, 1] * y + back[0, 2],
                back[1, 0] * x + back[1, 1] * y + back[1, 2],
                cv2.INTER_LINEAR,
                borderMode=cv2.BORDER_CONSTANT,
            )
        else:
            here = place[:2] - [[0, 0, x0], [0, 0, y0]]
            laid = cv2.warpAffine(
                source, here, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT
            )
        if shows is not None:
            if by in ("body", "rear"):
                haze, dusk = shows["haze"][spot][..., None], shows["dusk"][spot][..., None]
                laid[..., :3] *= (1 - (1 - dusk) * np.float32(DARKENS)) * (1 - haze)
                laid[..., :3] += np.float32(MIST) * haze * laid[..., 3:]
            laid *= shows[by][spot][..., None]
        picture[spot] = picture[spot] * (1 - laid[..., 3:]) + laid

    def bent(self, spot, root: np.ndarray, angles: tuple[float, float]) -> tuple[np.ndarray, np.ndarray]:
        """Where what shows at these pixels was before the tree gave way."""
        root = np.float32(root)
        x, y = self.frame.columns[spot] - root[0], self.frame.rows[spot] - root[1]
        far = np.minimum(cv2.magnitude(x, y) / np.float32(TALL * self.frame.fine), 1.3)
        turn = -(float(angles[0]) * cv2.pow(far, 1.25) + float(angles[1]) * cv2.pow(far, 2.6)) * np.float32(DEGREE)
        x, y = cv2.polarToCart(cv2.magnitude(x, y), cv2.phase(x, y) + turn)
        return x + root[0], y + root[1]
