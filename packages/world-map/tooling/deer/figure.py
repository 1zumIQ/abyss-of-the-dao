"""The whole deer in one moment: neck, leg and trunk, and its head with all that grows on it, each in the shadow of the
others and in the sea as far as it stands there. Everything is painted from behind to before."""

from collections.abc import Callable
from functools import cached_property

import cv2
import numpy as np

from body import Body, Pose
from cutouts import EAR, ROOTS, Bend, Cutouts
from kit.pictures import blur, eased
from raster import Stage, shadows
from space import FILM_SCALE, Frame, on, through, turned, under
from surroundings import Surroundings, shifted
from water import Foam, Lake, on_water

# How dark what is in the shadow of its head becomes, and in that of the plates of its neck: blue, green and red.
SHADED, SHADED_NECK = np.float32([0.44, 0.50, 0.56]), np.float32([0.50, 0.55, 0.60])


def waterline(kneels: float) -> Callable:
    """Where the bay hides what stands in it. A leg that stands reaches farther out than one that lies."""
    stands = through([(1345, 0), (1500, 30), (1580, 24), (1650, 8), (1720, -44), (1800, -60)])
    lies = through(
        [
            *((1345, 1380), (1440, 1388), (1455, 1405), (1466, 1420), (1480, 1434), (1500, 1438), (1515, 1439)),
            *((1530, 1435), (1545, 1428), (1562, 1427), (1580, 1423), (1610, 1420), (1800, 1420)),
        ]
    )
    return lambda x: (1 - kneels) * (1352 + 0.32 * (x - 1345) + stands(x)) + kneels * lies(x)


def chin_line(x):
    """Where the sea hides its chin."""
    return 1262 + 0.05 * (x - 1740)


class Figure:
    def __init__(self, frame: Frame) -> None:
        self.frame, self.around, self.cutouts = frame, Surroundings(frame), Cutouts(frame)
        self.body, self.lake, self.foam = Body(), Lake(self.cutouts), Foam(frame)

    # ---- What one sees of it

    @cached_property
    def hill(self) -> np.ndarray:
        """The hill before its leg. Beyond that is open water."""
        return self.around.before * (1 - eased((self.frame.x - 1372) / 14)).astype(np.float32)

    def shows_of_leg(self, kneels: float, shows: dict[str, np.ndarray], swell: np.ndarray | None) -> list[np.ndarray]:
        """Nothing behind the hill before it, and nothing under water. While it stands, as it was painted."""
        frame, hill = self.frame, self.around.lifted(self.hill, swell)
        over_water = eased((on_water(waterline(kneels), frame.x) - frame.y) / 3 + 0.5)
        free = ((1 - hill) * over_water).astype(np.float32)
        share = float(eased(kneels / 0.10))
        return [free * share + shows[part] * (1 - share) for part in ("thigh", "shin")]

    # ---- Its shadows

    def cast(self, by: np.ndarray, much: float, right: float, down: float, wide: float) -> np.ndarray:
        """How dark the shadow is that something throws on what lies close behind it. Lengths are pixels of a film."""
        frame, fine = self.frame, self.frame.scale / FILM_SCALE
        half = frame.width // 2, frame.height // 2
        small = shifted(cv2.resize(by, half, interpolation=cv2.INTER_AREA), right * fine / 2, down * fine / 2)
        return cv2.resize(blur(small, wide * fine / 2), frame.size, interpolation=cv2.INTER_LINEAR) * much

    # ---- Its parts

    def neck(self, pose: Pose, shows: np.ndarray) -> np.ndarray:
        stage = Stage(self.frame)
        stage.begin(shows)
        self.body.draw_neck(stage, pose)
        nothing = np.zeros(self.frame.shape, np.float32)
        stage.end(nothing, nothing + 1)
        # Its plates keep the light from each other as they fan out.
        much = float(eased((self.body.neck_bends(pose) - 4) / 40)) * (1 - pose.paint_of_neck())
        if much > 0.02:
            dark = shadows(self.frame, stage.nearest, np.full(self.frame.shape, 1e8, np.float32), 0.8) * much
            stage.picture[..., :3] *= 1 - SHADED_NECK * dark[..., None]
        return stage.done()

    def leg(self, pose: Pose, shows: np.ndarray) -> np.ndarray:
        stage = Stage(self.frame)
        stage.begin(shows)
        self.body.draw_leg(stage, pose)
        nothing = np.zeros(self.frame.shape, np.float32)
        stage.end(nothing, nothing + 1)
        return stage.done()

    def trunk(self, pose: Pose, shows: np.ndarray, haze: np.ndarray, dusk: np.ndarray) -> np.ndarray:
        stage = Stage(self.frame)
        stage.begin(shows)
        self.body.draw_trunk(stage, pose.trunk)
        stage.end(haze, dusk)
        return stage.done()

    def draw_ear(self, picture: np.ndarray, pose: Pose) -> None:
        self.cutouts.draw(picture, self.cutouts.ear, pose.head @ turned(EAR, pose.ear))

    @staticmethod
    def tree(pose: Pose, side: str) -> tuple[np.ndarray, Bend]:
        """What carries a tree, and how it bends: it goes with the head and turns with that as far as it can."""
        root, turns, size = ROOTS[side], pose.turn_of_head() * pose.trees, np.hypot(pose.head[0, 0], pose.head[1, 0])
        placed = turned(root, turns, tuple(on(pose.head, root) - np.array(root)), size)
        return placed, Bend(root, pose.sway[:2] if side == "left" else pose.sway[2:])

    def head(self, pose: Pose) -> np.ndarray:
        """Its head, the lake in it, and the forest on it."""
        picture = self.frame.empty()
        head = self.lake.in_head(pose.turn_of_head(), pose.wave, pose.time)
        self.cutouts.draw(picture, head, pose.head)
        self.cutouts.draw(picture, self.cutouts.crown, pose.head)
        for side in ROOTS:
            placed, bend = self.tree(pose, side)
            self.cutouts.draw(picture, self.cutouts.trees[side], placed, bend=bend)
        return picture

    # ---- All of it

    def whole(
        self,
        pose: Pose,
        shows: dict[str, np.ndarray],
        swell: np.ndarray | None = None,
        time: float | None = None,
        shadow_of_head: bool = True,
        shadow_on_land: bool = True,
    ) -> tuple[np.ndarray, dict[str, np.ndarray]]:
        """The deer as colours times cover and cover, and the cover of its body with the leg, of its leg and of its head
        alone. `shows` is what the ground lets one see of it, which is swollen by `swell`. `time` is that of the foam,
        if it differs from that of the pose."""
        frame, time = self.frame, pose.time if time is None else time
        body = shows["body"]
        picture = frame.empty()
        self.draw_ear(picture, pose)
        # It hangs down behind the breast while it sleeps, and its tip would show below that.
        picture *= body[..., None]
        head = self.head(pose)
        lies, kneels = float(eased((pose.lies - 0.35) / 0.6)), pose.kneels
        chin = float(eased((pose.lies - 0.80) / 0.18))
        if chin > 0:
            in_sea = eased((frame.y - chin_line(frame.x)) / 3 + 0.5) * eased((frame.x - 1640) / 30) * chin
            head *= (1 - in_sea)[..., None]
        dark = []
        if lies > 0.02 and shadow_of_head:
            low = head[..., 3] * eased((frame.y - 1090) / 50)
            dark = [self.cast(head[..., 3], lies, 20, 30, 17), self.cast(low, lies * 0.8, 6, 62, 30)]

        def shaded(part: np.ndarray, much: float) -> np.ndarray:
            for shadow in dark:
                part = part.copy()
                part[..., :3] *= 1 - (shadow * much)[..., None] * SHADED
            return part

        # In what lies there the shadow of the head is in the paint already.
        neck = shaded(self.neck(pose, np.stack([body, shows["thigh"], shows["shin"]])), 1 - pose.paint_of_neck())
        leg_alone = self.leg(pose, np.stack([body, *self.shows_of_leg(kneels, shows, swell)]))
        leg = shaded(leg_alone, 1 - pose.paint_of_leg())
        reach, much = (1384 + 92 * kneels, 1800), eased(kneels / 0.2)
        leg = self.foam.over(leg, leg, waterline(kneels), reach, much, time)
        trunk = shaded(
            self.trunk(pose, np.stack([body, shows["thigh"], shows["shin"]]), shows["haze"], shows["dusk"]), 1.0
        )
        for part in (neck, leg, trunk):
            picture = under(picture, part)
        covers = {"body": picture[..., 3].copy(), "leg": leg_alone[..., 3], "head": head[..., 3]}
        on_land = np.clip((frame.y - 820) / 140, 0, 1)
        for shadow in dark:
            picture[..., 3] += (1 - picture[..., 3]) * shadow * 0.46 * on_land
        picture = under(picture, head)
        picture = self.foam.over(picture, head, chin_line, (1650, 1850), chin, time)
        if shadow_on_land:
            self.around.shade(picture, 1 - 0.45 * lies)
        return picture, covers
