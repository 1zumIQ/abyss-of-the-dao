"""The body of the deer: its painted surfaces, laid over real forms. **Whatever it does it is the same stone.**

- The trunk is one mass in front of its loins, where it bends.
- The neck consists of plates that lie over each other as shingles do. None of them ever stretches: as the neck goes
  down they fan out about the shoulder, the lower ones over the higher ones.
- The foreleg has a hip and a knee.

What shows only while it lies was painted where it comes to rest, and `carried.py` brought that paint back onto the
pieces which move there. So it arrives with them.
"""

from dataclasses import dataclass, field
from functools import cached_property
from typing import NamedTuple

import cv2
import numpy as np

from cutouts import POLL
from kit.pictures import blur, eased
from pieces import SURFACES
from raster import BODY, SHIN, THIGH, Stage
from space import COS, MADE, SIN, at_depth, on, seen, through, turned
from tracing import TRACED, sixteenths

BOXES = {name: box for name, (_, box) in SURFACES.items()}
# The ground line under each part of the trunk, from its rear to its breast.
GROUND = through(
    [
        (60, 1045),
        (300, 1050),
        (480, 1056),
        (700, 1066),
        (900, 1166),
        (1000, 1182),
        (1100, 1208),
        (1280, 1300),
        (1400, 1190),
        (1500, 1190),
    ]
)
# The light on its stone falls from the left, from above and from before: x, y and towards us.
LIGHT = np.array([-0.52, -0.50, 0.69])
LIGHT /= np.linalg.norm(LIGHT)


# ---- How it holds itself


class Trunk(NamedTuple):
    """`pitch` in degrees is how far its front goes down about the loins and `sink` how far that lowers besides, `roll`
    in degrees how far it leans over towards us, `breath` how much wider it is. `drop` is how much lower and `side` how
    much farther east all of it lies. Lengths are canvas pixels."""

    pitch: float = 0.0
    sink: float = 0.0
    roll: float = 0.0
    breath: float = 0.0
    drop: float = 0.0
    side: float = 0.0


HIP, KNEE = np.array([1322.0, 1236.0]), np.array([1548.0, 1160.0])


@dataclass(frozen=True)
class Pose:
    trunk: Trunk = Trunk()
    # What carries its head from where it was painted, standing, to where it is.
    head: np.ndarray = field(default_factory=lambda: np.eye(3))
    # How far its trees turn with the head, and the two angles by which each of them bends (see `Bend`).
    trees: float = 0.5
    sway: tuple[float, float, float, float] = (0.0, 0.0, 0.0, 0.0)
    # Degrees by which it lays its ear back.
    ear: float = 0.0
    # Where hip and knee are, the degrees by which the shin is folded, and how far all of the leg has folded.
    hip: np.ndarray = field(default_factory=lambda: HIP)
    knee: np.ndarray = field(default_factory=lambda: KNEE)
    shin: float = 0.0
    kneels: float = 0.0
    # How far the neck has gone down.
    lies: float = 0.0
    # How high a wave stands in the lake of its eye, and seconds, for all that never rests.
    wave: float = 0.0
    time: float = 0.0

    def turn_of_head(self) -> float:
        return float(np.degrees(np.arctan2(self.head[1, 0], self.head[0, 0])))

    def paint_of_neck(self) -> float:
        """How far the paint of the neck has become that of the lying one."""
        return float(eased((self.lies - 0.22) / 0.62))

    def paint_of_leg(self) -> float:
        return float(eased((self.kneels - 0.50) / 0.45))


def leaning_back(foot, y, stands=0.0):
    """How far away a spot is that leans back over its ground line as steeply as a mountain does."""
    line = 0.7 * foot + 0.3 * y
    return -line / (SIN * COS) + y * SIN / COS - stands


def between(x, begins: float, ends: float):
    return eased((x - begins) / (ends - begins))


def bone(one, other, to_one, to_other) -> np.ndarray:
    """What carries a bone from one place to another. It may grow or shrink a little on the way."""
    way, new = np.subtract(other, one), np.subtract(to_other, to_one)
    size = np.hypot(*new) / np.hypot(*way)
    turn = np.degrees(np.arctan2(new[1], new[0]) - np.arctan2(way[1], way[0]))
    return turned(one, turn, tuple(np.subtract(to_one, one)), float(np.clip(size, 0.86, 1.12)))


class Net(NamedTuple):
    """A surface as a net of spots: where they lie on the canvas, its triangles, where they are on the paint, and its
    rows and columns."""

    x: np.ndarray
    y: np.ndarray
    triangles: np.ndarray
    spots: np.ndarray
    shape: tuple[int, int]


# ---- The neck

# What it turns about, how many plates it has, and how far each goes on under the one before it.
SHOULDER, PLATES, UNDER = np.array([1195.0, 715.0]), 7, 92.0
AXIS = np.array(POLL) - SHOULDER
AXIS = AXIS / np.hypot(*AXIS)


def along_neck(x, y):
    """How far a spot is from the shoulder along the standing neck, and how far to its breast."""
    x, y = x - SHOULDER[0], y - SHOULDER[1]
    return x * AXIS[0] + y * AXIS[1], x * -AXIS[1] + y * AXIS[0]


def ragged(number: int, across: np.ndarray) -> np.ndarray:
    """How an edge of broken rock runs, in large and small teeth."""
    random = np.random.default_rng(500 + number)
    out = 0
    for wide, high in ((58, 30), (21, 16), (8, 7)):
        at = np.arange(-320, 320, wide)
        out = out + high * np.interp(across, at, random.random(len(at)) - 0.5)
    return out


def depth_inside(cover: np.ndarray) -> np.ndarray:
    """How far inside of its outline every spot is, in sixteenths of a pixel."""
    inside = np.uint8(cover > 127)
    far = cv2.distanceTransform(inside, cv2.DIST_L2, 5) - cv2.distanceTransform(1 - inside, cv2.DIST_L2, 5)
    return np.int16(np.clip(far, -400, 400) * 16)


class Body:
    STEP, STANDS_OUT = 12, 1.35
    # It bends at its loins, between these two, and is one mass in front of them.
    LOINS, BENDS_FROM, BENDS_TO = (130.0, 1045.0), 150.0, 720.0

    def __init__(self) -> None:
        self._nets: dict[tuple[str, int], Net] = {}
        self._pictures: dict[str, np.ndarray] = {}

    # ---- Its paint

    def paint(self, name: str) -> np.ndarray:
        """The paint of a part while the deer stands: colours and cover, two pixels for one of the canvas."""
        if name not in self._pictures:
            if name.startswith("plate"):
                self._pictures[name] = self._plate(int(name.removeprefix("plate")))
            else:
                make = {"neck": self._neck, "thigh": self._thigh, "throat": self._throat}.get(name)
                self._pictures[name] = make() if make else self._read(name)
        return self._pictures[name]

    def lying(self, name: str) -> np.ndarray:
        """The paint of a part once it lies there."""
        return self._read(f"lying-{name}")

    def _read(self, name: str) -> np.ndarray:
        if name not in self._pictures:
            self._pictures[name] = cv2.imread(str(MADE / f"{name}.png"), cv2.IMREAD_UNCHANGED)
        return self._pictures[name]

    def _places(self, name: str) -> tuple[np.ndarray, np.ndarray]:
        """Where on the canvas the pixels of a surface lie."""
        x0, y0, x1, y1 = BOXES[name]
        y, x = np.mgrid[0 : 2 * (y1 - y0), 0 : 2 * (x1 - x0)].astype(np.float32)
        return x / 2 + x0, y / 2 + y0

    def _neck(self) -> np.ndarray:
        """Below the ear a thin slit runs between what is painted of it and what the head hides. That is closed."""
        paint = cv2.imread(str(MADE / "neck.png"), cv2.IMREAD_UNCHANGED)
        cover = paint[..., 3]
        full = cv2.morphologyEx(cover, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (45, 45)))
        new = (full > 100) & (cover < 200)
        solid = np.float32(cover > 200)
        around = np.maximum(blur(solid, 9), 1e-3)
        near = np.dstack([blur(paint[..., i].astype(np.float32) * solid, 9) / around for i in range(3)])
        paint[..., :3] = np.where(new[..., None], np.uint8(np.clip(near * 0.86, 0, 255)), paint[..., :3])
        paint[..., 3] = np.maximum(cover, full)
        return paint

    def _thigh(self) -> np.ndarray:
        """What the breast hides of it ends in a slope, so that no corner of it shows once it lies."""
        paint = cv2.imread(str(MADE / "thigh.png"), cv2.IMREAD_UNCHANGED)
        x = np.arange(paint.shape[1]) / 2 + BOXES["thigh"][0]
        y = (np.arange(paint.shape[0]) / 2 + BOXES["thigh"][1])[:, None]
        top = np.interp(x, [1240, 1290, 1330, 1370, 1402, 1412], [1246, 1206, 1180, 1163, 1154, 1100])
        top = top + 2.2 * np.sin(x / 5.3) + 1.4 * np.sin(x / 2.1 + 1)
        paint[..., 3] = np.uint8(paint[..., 3] * np.clip((y - top[None]) * 1.4 + 0.5, 0, 1))
        return paint

    def _plate(self, number: int) -> np.ndarray:
        """One plate of the neck, broken off above along a ragged edge and going on below under its neighbour."""
        paint = self.paint("neck").copy()
        along, across = along_neck(*self._places("neck"))

        def edge(of: int) -> np.ndarray:
            return -26 + of * 25 + ragged(of, across) - 0.10 * np.maximum(-across - 60, 0)

        above = np.clip((edge(number) - along) * 2 + 0.5, 0, 1) if number < PLATES - 1 else 1.0
        below = 1.0
        if number:
            below = edge(number - 1) - UNDER + 0.5 * ragged(number + 40, across)
            below = np.clip((along - below) * 2 + 0.5, 0, 1)
        paint[..., 3] = np.uint8(paint[..., 3] * above * below)
        return paint

    def _throat(self) -> np.ndarray:
        """Rock below the back of its jaw, in the shaded paint of the neck. It hangs on the head. The neck hides all of
        it while the deer stands, and once it lies this closes what is open between jaw and breast."""
        neck = self.paint("neck")
        paint = neck.copy()
        x0, y0 = BOXES["neck"][:2]
        mask = np.zeros(paint.shape[:2], np.uint8)
        outline = (np.array(TRACED["throat"]["outline"], float) - [x0, y0]) * 2
        cv2.fillPoly(mask, [sixteenths(outline)], 255, cv2.LINE_AA, 4)
        rows, columns = np.mgrid[0 : paint.shape[0], 0 : paint.shape[1]].astype(np.float32)
        x = columns / 2 + x0
        # Its lit side is folded over onto the shaded one.
        folded = np.where(x < 1274, 2 * 1274 - x, x)
        shaded = cv2.remap(neck, np.float32((folded - x0) * 2), rows, cv2.INTER_LINEAR)
        dark = np.clip(0.62 + 0.38 * (x - 1230) / 110, 0.55, 1)[..., None]
        paint[..., :3] = np.uint8(shaded[..., :3] * dark)
        paint[..., 3] = np.uint8(paint[..., 3] * (blur(mask, 0.9) / 255.0))
        return paint

    # The parts whose paint changes on the way.
    CHANGING = (*(f"plate{number}" for number in range(PLATES)), "throat", "thigh", "shin")

    @cached_property
    def outlines(self) -> dict[str, tuple[np.ndarray, np.ndarray]]:
        """How far inside of its outline every spot of a part is: as it stands, and as it lies."""
        return {
            name: (depth_inside(self.paint(name)[..., 3]), depth_inside(self.lying(name)[..., 3]))
            for name in self.CHANGING
        }

    @cached_property
    def shaded_late(self) -> dict[str, tuple[tuple[slice, slice], np.ndarray]]:
        """Where the paint of the lying neck is much darker than that of the standing one, and how much."""

        def light(paint: np.ndarray) -> np.ndarray:
            return blur(paint[..., :3].astype(np.float32).mean(2), 3)

        out = {}
        for name in (f"plate{number}" for number in range(PLATES)):
            stands, lies = self.paint(name), self.lying(name)
            much = np.clip((light(stands) - light(lies) - 14) / 26, 0, 1) * (lies[..., 3] > 60)
            if much.max() < 0.05:
                continue
            rows, columns = np.nonzero(much > 0.02)
            spot = np.s_[rows.min() : rows.max() + 1, columns.min() : columns.max() + 1]
            out[name] = spot, blur(much, 1.5)[spot][..., None].astype(np.float32)
        return out

    def changing(self, name: str, share: float) -> np.ndarray:
        """The paint of a part on its way from the one in which it stands to the one in which it lies."""
        stands = self.paint(name)
        if share < 0.004:
            return stands
        lies = self.lying(name)
        if share > 0.996:
            return lies
        out = cv2.addWeighted(stands, 1 - share, lies, share, 0)
        # What is painted in deep shade there comes last, when it has gone under what shades it.
        waits = share - share**6
        if name in self.shaded_late and waits > 0.01:
            spot, much = self.shaded_late[name]
            differs = stands[spot][..., :3].astype(np.float32) - lies[spot][..., :3]
            out[spot][..., :3] = np.uint8(np.clip(out[spot][..., :3] + differs * (much * np.float32(waits)), 0, 255))
        # Its outline goes from the one to the other step by step, so that nothing of it goes out at once.
        one, other = self.outlines[name]
        edge = cv2.addWeighted(one, (1 - share) * 0.0625, other, share * 0.0625, 0.5, dtype=cv2.CV_32F)
        out[..., 3] = np.uint8(np.clip(edge, 0, 1) * 255)
        return out

    # ---- Its form

    def net(self, name: str, step: int = STEP) -> Net:
        if (name, step) not in self._nets:
            x0, y0, x1, y1 = BOXES[name]
            columns, rows = int((x1 - x0) / step) + 1, int((y1 - y0) / step) + 1
            x, y = np.meshgrid(np.linspace(x0, x1, columns), np.linspace(y0, y1, rows))
            k = np.arange(columns * rows).reshape(rows, columns)
            one = np.stack([k[:-1, :-1], k[:-1, 1:], k[1:, 1:]], -1).reshape(-1, 3)
            other = np.stack([k[:-1, :-1], k[1:, 1:], k[1:, :-1]], -1).reshape(-1, 3)
            triangles = np.vstack([one, other]).astype(np.int32)
            # Only where there is paint, or nearly.
            cover = self.paint(name)[..., 3]
            near = cv2.dilate(np.uint8(cover > 60), np.ones((2 * step + 3, 2 * step + 3)))
            spots = np.stack([(x.ravel() - x0) * 2, (y.ravel() - y0) * 2], 1)
            row, column = (
                np.clip(spots[:, i].astype(int), 0, side - 1) for i, side in ((1, near.shape[0]), (0, near.shape[1]))
            )
            keep = near[row, column] > 0
            self._nets[name, step] = Net(
                x.ravel(), y.ravel(), triangles[keep[triangles].any(1)], spots, (rows, columns)
            )
        return self._nets[name, step]

    @cached_property
    def relief(self) -> np.ndarray:
        return np.load(MADE / "relief.npy")

    def stands_out(self, x: np.ndarray, y: np.ndarray) -> np.ndarray:
        x0, y0 = BOXES["trunk"][:2]
        x, y = np.float32((x - x0) / 4 - 0.5), np.float32((y - y0) / 4 - 0.5)
        return self.STANDS_OUT * cv2.remap(self.relief, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

    def trunk_in_space(self, step: int = STEP) -> np.ndarray:
        """The spots of the trunk as it stands."""
        net = self.net("trunk", step)
        stands = self.stands_out(net.x.reshape(net.shape), net.y.reshape(net.shape)).ravel()
        return at_depth(net.x, net.y, leaning_back(GROUND(net.x), net.y, stands))

    @cached_property
    def trunk_standing(self) -> np.ndarray:
        return self.trunk_in_space()

    @cached_property
    def loins(self) -> np.ndarray:
        x, y = (np.array([value]) for value in self.LOINS)
        return at_depth(x, y, np.array([leaning_back(GROUND(self.LOINS[0]), self.LOINS[1])]))[0]

    def bent(self, places: np.ndarray, trunk: Trunk) -> np.ndarray:
        """Where spots of the trunk are as it holds itself so."""
        x = places[:, 0] * 100
        begins, ends = self.BENDS_FROM, self.BENDS_TO
        # Its spine: how steep it is and how far one has come along it.
        along = np.linspace(0, 1500, 301)
        steep = np.radians(trunk.pitch) * between(along, begins, ends)
        step = along[1] - along[0]
        east, down = (
            np.concatenate([[0], np.cumsum(way[1:] + way[:-1]) / 2 * step / 100])
            for way in (np.cos(steep), -np.sin(steep))
        )
        steep = np.interp(x, along, steep)
        east = np.interp(x, along, east)
        down = np.interp(x, along, down) - trunk.sink / 100 / COS * between(x, begins, ends + 120)
        high, across = places[:, 2] - self.loins[2], places[:, 1] - self.loins[1]
        high = high * (1 + trunk.breath * between(x, 500, 900) * (1 - between(x, 1250, 1400)))
        roll = np.radians(trunk.roll) * between(x, begins + 80, ends + 200)
        north = self.loins[1] + across * np.cos(roll) - high * np.sin(roll)
        high = high * np.cos(roll) + across * np.sin(roll) * 0.6
        return np.stack(
            [
                east + high * np.sin(steep) + trunk.side / 100,
                north,
                self.loins[2] + down + high * np.cos(steep) - trunk.drop / 100 / COS,
            ],
            1,
        )

    def on_trunk(self, spot, trunk: Trunk) -> np.ndarray:
        """Where a spot of the trunk shows on the canvas."""
        x, y = np.array([float(spot[0])]), np.array([float(spot[1])])
        stands = self.stands_out(x[None], y[None])[0]
        place = self.bent(at_depth(x, y, leaning_back(GROUND(x), y, stands)), trunk)
        across, down, _ = seen(place)
        return np.array([across[0], down[0]])

    @cached_property
    def neck_depth(self) -> np.ndarray:
        """How far away the spots of the standing neck are. It is round."""
        net = self.net("neck")
        _, across = along_neck(net.x, net.y)
        stands = -40 - 95 * np.clip(np.abs(across - 40) / 150, 0, 1.4) ** 1.5
        return leaning_back(GROUND(np.clip(net.x, 0, 1240)), net.y, stands) + 70

    def neck_turns(self, pose: Pose) -> tuple[np.ndarray, np.ndarray, float]:
        """Where the shoulder is, the way from there to the head, and by how many degrees that turns the neck."""
        shoulder, stood = self.on_trunk(SHOULDER, pose.trunk), np.array(POLL) - SHOULDER
        way = on(pose.head, POLL) - shoulder
        turn = np.degrees(np.arctan2(way[1], way[0]) - np.arctan2(stood[1], stood[0]))
        return shoulder, way, (turn + 180) % 360 - 180

    def plates(self, pose: Pose) -> list[np.ndarray]:
        """How each plate lies: the first with the shoulders, the last as the neck points to the head, and those between
        them on the way."""
        shoulder, way, turn = self.neck_turns(pose)
        longer = np.hypot(*way) - np.hypot(*(np.array(POLL) - SHOULDER))
        towards = way / max(np.hypot(*way), 1e-6)
        out = []
        for number in range(PLATES):
            share = number / (PLATES - 1)
            angle = pose.trunk.pitch + (turn - pose.trunk.pitch) * eased(share * 1.08) ** 0.92
            out.append(turned(SHOULDER, angle, tuple(shoulder - SHOULDER + towards * longer * share**1.4)))
        return out

    def neck_bends(self, pose: Pose) -> float:
        """By how many degrees the neck turns against the shoulders."""
        return abs(self.neck_turns(pose)[2] - pose.trunk.pitch)

    # ---- Its light

    @staticmethod
    def lit(x: np.ndarray, y: np.ndarray, depth: np.ndarray, shape: tuple[int, int]) -> np.ndarray:
        """How much every spot faces the light."""
        x, y, z = x.reshape(shape), y.reshape(shape), -depth.reshape(shape)
        ax, ay, az = (np.gradient(v, axis=1) for v in (x, y, z))
        bx, by, bz = (np.gradient(v, axis=0) for v in (x, y, z))
        faces = np.dstack([ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx])
        faces /= np.maximum(np.linalg.norm(faces, axis=2, keepdims=True), 1e-6)
        return (faces * np.where(faces[..., 2:] < 0, -1, 1)).reshape(-1, 3) @ LIGHT

    @cached_property
    def lit_standing(self) -> dict[str, np.ndarray]:
        depths = {"trunk": seen(self.trunk_standing)[2], "neck": self.neck_depth}
        return {name: self.lit(*self.net(name)[:2], depth, self.net(name).shape) for name, depth in depths.items()}

    def light(self, name: str, x: np.ndarray, y: np.ndarray, depth: np.ndarray, much: float) -> np.ndarray:
        """How much lighter or darker its paint is than where it was painted."""
        return np.clip(1 + much * (self.lit(x, y, depth, self.net(name).shape) - self.lit_standing[name]), 0.55, 1.30)

    # ---- Onto a stage

    def draw_trunk(self, stage: Stage, trunk: Trunk, tint=(1.0, 1.0, 1.0)) -> None:
        net = self.net("trunk")
        x, y, depth = seen(self.bent(self.trunk_standing, trunk))
        light = self.light("trunk", x, y, depth, 0.55)
        stage.surface(x, y, depth, GROUND(net.x), net.triangles, net.spots, self.paint("trunk"), light, BODY, tint)

    def draw_neck(self, stage: Stage, pose: Pose, back: float = 0.0) -> None:
        """`back` is how much farther away it is than where it was painted."""
        net, ground = self.net("neck"), 1290.0
        share, bends = pose.paint_of_neck(), self.neck_bends(pose)
        if bends > 3 and self.neck_turns(pose)[2] > pose.trunk.pitch + 3:
            x, y = carried(pose.head, net.x, net.y)
            paint = self.changing("throat", share)
            depth = self.neck_depth + back + 60.0
            stage.surface(x, y, depth, ground, net.triangles, net.spots, paint, 0.74 + 0.26 * share, BODY)
        for number, placed in reversed(list(enumerate(self.plates(pose)))):
            x, y = carried(placed, *self.drawn_in(net.x, net.y, number, bends))
            light = self.light("neck", x, y, self.neck_depth, 0.75) * (1 - 0.05 * number * min(bends / 60, 1))
            depth = self.neck_depth + back - (PLATES - number) * 9.0
            paint = self.changing(f"plate{number}", share)
            light = light * (1 - share) + share
            stage.surface(x, y, depth, ground, net.triangles, net.spots, paint, light, BODY)

    @staticmethod
    def drawn_in(x: np.ndarray, y: np.ndarray, number: int, bends: float) -> tuple[np.ndarray, np.ndarray]:
        """The upper plates draw their crest in as the neck bends, so that they stay behind what grows on the head."""
        share = 0.62 * float(eased((bends - 22) / 60)) * float(np.clip((number - 2.5) / 2.5, 0, 1))
        if share <= 0:
            return x, y
        _, across = along_neck(x, y)
        inwards = share * np.maximum(-across - 40, 0)
        return x - AXIS[1] * inwards, y + AXIS[0] * inwards

    @staticmethod
    def leg(pose: Pose) -> tuple[np.ndarray, np.ndarray]:
        """What carries the thigh, and what carries the shin."""
        thigh = bone(HIP, KNEE, pose.hip, pose.knee)
        return thigh, turned(KNEE, pose.shin, tuple(np.subtract(on(thigh, KNEE), KNEE)))

    def draw_leg(self, stage: Stage, pose: Pose) -> None:
        thigh, shin = self.leg(pose)
        parts = (("thigh", thigh, 60.0, 1400, THIGH), ("shin", shin, 0.0, 1430, SHIN))
        for name, placed, depth, ground, kind in parts:
            net = self.net(name)
            x, y = carried(placed, net.x, net.y)
            depth = np.full_like(x, depth) - 0.05 * (net.y - net.y.min())
            paint = self.changing(name, pose.paint_of_leg())
            stage.surface(x, y, depth, ground, net.triangles, net.spots, paint, 1.0, kind)


def carried(placed: np.ndarray, x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    return (
        placed[0, 0] * x + placed[0, 1] * y + placed[0, 2],
        placed[1, 0] * x + placed[1, 1] * y + placed[1, 2],
    )
