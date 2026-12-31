"""Draws the falling blocks of the outer ice at any moment, painted as the map is: their faces with the glacier on them,
and their broken sides in the colours of that same glacier."""

from functools import cached_property

import cv2
import numpy as np
from numba import njit

from fall import after_turn
from kit.paths import made, original
from kit.physics import RATE
from kit.pictures import LUMA, blur, eased, read
from kit.raster import NOTHING, fill
from slabs import FINE, kept_blocks
from space import COS, FILMED, FOOT, MADE, SHOWS, SIN, TIMES, TO_LIGHT, TO_PAINTER, UP, VALLEY, View, seen
from wall import HILLS

# So many sides a block can have, its face among them.
SIDES = 128
# The colours of the glacier as it is painted, from its deepest clefts to its crests: blue, green and red.
SHARES = [0.0, 0.10, 0.25, 0.45, 0.62, 0.78, 0.90, 1.0]
COLOURS = (
    np.float32(
        [
            [116, 74, 26],
            [142, 101, 42],
            [170, 129, 67],
            [197, 158, 98],
            [214, 181, 134],
            [229, 208, 184],
            [241, 230, 221],
            [247, 246, 244],
        ]
    )
    / 255
)
DEEPEST = np.float32([0.155, 0.085, 0.030])
# What stands for 1 on the sheet of the broken ice.
PLAIN = 150.0


def tones(share: np.ndarray) -> np.ndarray:
    """The colour of the glacier for how light it is, from 0 to 1."""
    return np.stack([np.interp(share, SHARES, COLOURS[:, q]) for q in range(3)], -1).astype(np.float32)


@njit(cache=True)
def _edges(ids, lines, bright):
    """Where two sides of one block meet, and how bright the edge between them is: that of the lighter one."""
    height, width = ids.shape
    for j in range(height - 1):
        for i in range(width - 1):
            own = ids[j, i]
            if own < 0:
                continue
            for y, x in ((j + 1, i), (j, i + 1)):
                other = ids[y, x]
                if (
                    own == other
                    or other < 0
                    or own // SIDES != other // SIDES
                    or own % SIDES == 0
                    or other % SIDES == 0
                ):
                    continue
                much = max(bright[j, i], bright[y, x])
                lines[j, i], lines[y, x] = max(lines[j, i], much), max(lines[y, x], much)


# Of a frame so many moments are drawn, each by a part of a pixel aside, so its edges are smooth and what moves is
# blurred.
SAMPLES = 6
ASIDE = (np.outer(np.arange(1, SAMPLES + 1), [0.7548777, 0.5698403]) % 1) - 0.5


class Blocks:
    def __init__(self, view: View) -> None:
        self.view, self.all = view, kept_blocks()
        moves = np.load(made(MADE / "moved.npz", "army/make.sh fall"))
        self.place, self.turn = moves["place"] * 10.0, moves["turn"]
        self.starts = np.load(made(MADE / "starts.npy", "army/make.sh fall"))
        finer = FINE / view.scale
        self.ice = blur(
            read(made(MADE / "untouched/new.png", "army/untouched/make.sh")), 0.36 * finer if finer > 1 else 0.01
        )
        # Of the painted broken ice only the strokes count, the broad ones more than the fine. The darker they are the
        # bluer they get.
        light = read(original("army/break.webp")).astype(np.float32) / 255 @ LUMA
        light = 0.45 * light + 0.55 * blur(light, 4)
        strokes = np.clip(light / blur(light, 90), 0.5, 1.5)[..., None] ** np.float32([0.34, 0.66, 1.25])
        self.broken = np.uint8(np.clip(strokes * PLAIN, 0, 255))
        self.depth, self.colour, self.ids = (
            np.empty(view.shape, np.float32),
            np.zeros((*view.shape, 3), np.float32),
            np.empty(view.shape, np.int32),
        )
        self.told, self.aside = np.ones(view.shape, np.float32), np.zeros(2)

    @cached_property
    def free(self) -> np.ndarray:
        """1 where nothing of the map stands before the ice: not where the hills do."""
        east, north = self.view.places
        return eased(north - np.float32(HILLS(east)), -1.5, 2.5).astype(np.float32)

    @cached_property
    def slope(self) -> np.ndarray:
        """How near something has to be to be seen before the slope on which the ice stands."""
        return (self.view.places[1] - VALLEY) / SHOWS * np.float32(UP[1] * COS - UP[2] * SIN) - 1.0

    @cached_property
    def at_rest(self) -> tuple[np.ndarray, np.ndarray]:
        """While all of the ice stands, how near something has to be to be seen before its face, and how much of it is
        shaded by other ice. That is in the painting already."""
        self.over = self.behind = self.floor
        self.aside = np.zeros(2)
        self.draw(FILMED[0], np.array([len(one.rim) > 0 for one in self.all]))
        there = self.ids >= 0
        return np.where(there, self.depth - 1.0, self.slope), self.shadow(there)

    @cached_property
    def floor(self) -> np.ndarray:
        """How near something has to be to be seen before the foot of the wall: the valley floor hides what is below
        it."""
        east, north = self.view.places
        foot = (np.float32(FOOT(east)) - VALLEY) / SHOWS
        # The ray to a spot below the foot comes down on the floor, which falls away to the south.
        own, depth = north - VALLEY, np.zeros_like(foot)
        for _ in range(12):
            before = foot * UP[1] - (own * SIN + depth * COS)
            depth = (own * COS - (foot * UP[2] - np.interp(before, [0, 70, 170, 420], [0, 5, 30, 130]))) / SIN
        return np.float32(np.where(north < FOOT(east) + 2, depth + 1.5, NOTHING))

    @cached_property
    def held(self) -> np.ndarray:
        """From which second on the film holds what stood at each spot. Beside the wall that never falls."""
        held = np.full(self.view.shape, 99, np.float32)
        for number in np.argsort(-self.starts):
            if len(self.all[number].rim):
                cv2.fillPoly(
                    held,
                    [np.int32(np.round(self.view.on(self.all[number].rim) * 16))],
                    float(self.starts[number]),
                    cv2.LINE_8,
                    4,
                )
        return held

    @cached_property
    def since(self) -> np.ndarray:
        """From which second on each spot of the wall behind them lies bare: a frame later than the film holds what lies
        before it."""
        since = np.full(self.view.shape, 99, np.float32)
        for number in np.argsort(-self.starts):
            one = self.all[number]
            if not len(one.rim):
                continue
            # At its very edge only once it has gone far enough that nobody sees the map change beside it.
            gone = np.linalg.norm(self.place[number] - one.place, axis=1) > 1.6
            later = FILMED[0] + np.argmax(gone) / RATE if gone.any() else 99.0
            inwards = one.rim - (one.rim - one.at) / np.linalg.norm(one.rim - one.at, axis=1)[:, None] * 1.5
            for rim, second in ((one.rim, later), (inwards, float(self.starts[number]) + 1 / 30)):
                cv2.fillPoly(since, [np.int32(np.round(self.view.on(rim) * 16))], second, cv2.LINE_8, 4)
        return since

    def at(self, number: int, second: float) -> tuple[np.ndarray, np.ndarray]:
        """Where a block is so many seconds after the press, and how it is turned."""
        frame = (second - FILMED[0]) * RATE
        i = int(np.clip(np.floor(frame), 0, self.place.shape[1] - 2))
        share = float(np.clip(frame - i, 0, 1))
        one, other = self.turn[number, i], self.turn[number, i + 1]
        turn = one * (1 - share) + (-other if one @ other < 0 else other) * share
        return self.place[number, i] * (1 - share) + self.place[number, i + 1] * share, turn / np.linalg.norm(turn)

    def surface(
        self,
        places: np.ndarray,
        spots: np.ndarray,
        light: np.ndarray,
        turns: np.ndarray | float,
        triangles: np.ndarray,
        tints: np.ndarray,
        numbers: np.ndarray,
        paint: np.ndarray,
    ) -> None:
        """`turns` is how much darker or lighter it is than it was painted."""
        x, y, depth = seen(places)
        scale, (right, down) = self.view.scale, self.aside
        xs, ys, ds = (
            np.float32(values)
            for values in ((x - self.view.west) * scale + right, (self.view.north - y) * scale + down, depth)
        )
        light, turns = (np.float32(np.broadcast_to(values, x.shape)) for values in (light, turns))
        fill(
            self.depth,
            self.colour,
            self.told,
            self.ids,
            self.limit,
            1,
            xs,
            ys,
            ds,
            np.float32(spots[:, 0]),
            np.float32(spots[:, 1]),
            light,
            turns,
            triangles,
            np.float32(tints),
            np.int32(numbers),
            paint,
            False,
        )

    def draw_one(self, number: int, second: float) -> None:
        one = self.all[number]
        place, turn = self.at(number, second)
        # Lumps and splinters roll over the ice that still stands, and a slab goes down behind its face.
        self.limit = self.behind if one.slab and one.first < 0 else self.over
        # Splinters dwindle away once snow is all around them, for nobody is to see them vanish.
        small = 1.0 if one.slab else 1 - float(eased(second, TIMES["hidden"] - 1.0, TIMES["hidden"]))
        # Its face has the light with which it was painted, and turns out of that or into it.
        facing = after_turn(turn[None], one.face_facing)
        light = np.clip((0.62 + 0.52 * (facing @ TO_LIGHT)) / (0.62 + 0.52 * (one.face_facing @ TO_LIGHT)), 0.55, 1.06)
        count = len(one.face_triangles)
        self.surface(
            place + after_turn(turn[None], one.face),
            one.face_spots,
            light,
            light,
            one.face_triangles,
            np.ones((count, 3)),
            np.full(count, number * SIDES),
            self.ice,
        )
        # Its broken sides are in few tones: in the light, in the shade, and what is between.
        facing = after_turn(turn[None], one.side_facing)
        lit = facing @ TO_LIGHT
        share = 0.14 + 0.24 * eased(lit, -0.60, 0.10) + 0.26 * eased(lit, 0.05, 0.55) + 0.15 * eased(lit, 0.55, 0.92)
        tints = tones(share) * 255 / PLAIN
        deep = np.clip(-(one.side @ TO_PAINTER) / 60, -0.3, 1)
        self.surface(
            place + after_turn(turn[None], one.side) * small,
            one.side_spots,
            1.04 - 0.16 * deep,
            1.0,
            one.side_triangles,
            tints,
            number * SIDES + np.minimum(one.side_number, SIDES - 1),
            self.broken,
        )

    def draw(self, second: float, which: np.ndarray) -> None:
        self.depth.fill(NOTHING)
        self.ids.fill(-1)
        for number in np.nonzero(which)[0]:
            self.draw_one(number, second)

    def moment(self, second: float, which: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Some blocks at a moment, as colours times cover and cover on the pixels of the view, and how far
        to the north in space stands what is seen of them, if there is any."""
        self.draw(second, which)
        there = self.ids >= 0
        # What turns out of the light turns blue as well.
        colour = np.where(there[..., None], self.colour * self.told[..., None] ** np.float32([-0.42, -0.10, 0.32]), 0)
        lines = np.zeros_like(self.depth)
        _edges(self.ids, lines, np.clip(colour @ LUMA, 0, 1))
        lines = (lines * 0.42)[..., None]
        colour = colour * (1 - lines) + np.float32([0.97, 0.955, 0.94]) * lines * there[..., None]
        # Ice in the shadow of other ice is darker and bluer, but near its own place only by what is new of that.
        far = np.array(
            [
                float(np.linalg.norm(self.at(number, second)[0] - one.place)) if len(one.rim) else 99.0
                for number, one in enumerate(self.all)
            ]
        )
        near = 1 - eased(far, 4, 26)[np.maximum(self.ids, 0) // SIDES]
        dark = np.maximum(self.shadow(there) - self.at_rest[1] * near, 0)[..., None]
        colour = colour * (1 - dark * np.float32([0.30, 0.42, 0.58]))
        picture = np.dstack([np.clip(colour, 0, 1), there.astype(np.float32)])
        north = self.view.places[1] - VALLEY
        return picture, np.where(there, north * SIN + self.depth * COS, np.nan)

    def shadow(self, there: np.ndarray) -> np.ndarray:
        """How much each spot of the ice is shaded by what stands before it to the upper left."""
        small = cv2.resize(np.where(there, self.depth, 60.0), None, fx=0.5, fy=0.5, interpolation=cv2.INTER_NEAREST)
        step, dark = self.view.scale / 2, np.zeros_like(small)
        for i, far in enumerate((3.0, 6.0, 10.0, 15.0, 21.0, 28.0)):
            place = np.float32([[1, 0, 0.72 * far * step], [0, 1, 0.70 * far * step]])
            before = cv2.warpAffine(small, place, small.shape[::-1], flags=cv2.INTER_NEAREST, borderValue=60.0)
            hides = np.clip((small - before - 0.55 * far) / 5, 0, 1) * (small - before < 70)
            dark = np.maximum(dark, hides * (1 - 0.12 * i))
        return cv2.resize(blur(dark, 1.3 * step), there.shape[::-1], interpolation=cv2.INTER_LINEAR)

    def picture(self, second: float, samples: int = SAMPLES) -> tuple[np.ndarray, np.ndarray]:
        """A frame of the film: what moves is blurred a little, and throws its shadow on the wall behind it."""
        which, frames = self.starts <= second, []
        still, (face, _) = (self.held > second) & (self.floor == NOTHING), self.at_rest
        self.over, self.behind = (np.float32(np.where(still, limit, self.floor)) for limit in (self.slope, face))
        for k, aside in enumerate(ASIDE[:samples]):
            self.aside = aside
            frames.append(self.moment(max(second + ((k + 0.5) / samples - 0.5) * 0.4 / 30, FILMED[0]), which))
        picture = np.mean([one for one, _ in frames], 0)
        cover, scale = picture[..., 3], self.view.scale
        place = np.float32([[1, 0, 9 * scale], [0, 1, 11 * scale]])
        fallen = cv2.warpAffine(cover, place, self.view.size, flags=cv2.INTER_LINEAR)
        # Right beside a slab it is as dark as in a cleft of the glacier.
        dark = 0.55 * blur(fallen, 6 * scale) + 0.80 * np.clip(2 * blur(cover, 3.5 * scale), 0, 1)
        dark = (
            np.clip(dark, 0, 0.86)
            * blur((self.since <= second).astype(np.float32), 0.4 * scale)
            * (1 - eased(cover, 0, 0.4))
        )
        # That dark is the blue of the deepest ice.
        picture[..., :3] += DEEPEST * dark[..., None]
        picture[..., 3] = cover + dark
        # At its rim a pixel shows a block and what is far behind that. Snow between the two lies over both, or the dark
        # behind it would show as a line around the block.
        return np.float32(picture), np.max([line for _, line in frames], 0)
