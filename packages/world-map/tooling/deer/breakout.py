"""What the film shows in one moment as the deer rises for the first time: the ground that is lifted and torn, and the
deer that comes out of it.

**The film holds a piece of the land only from the moment in which that moves.** The map lives, its mist drifts and its
light breathes, and a film does not, so a piece that lay there still would be seen.
"""

from dataclasses import replace
from functools import cached_property, lru_cache

import cv2
import numpy as np
from body import Body, Pose, carried, leaning_back
from clods import kept_clods
from cutouts import CROWN, ROOTS, Bend, Cutout
from figure import Figure, waterline
from loosen import GROUND_OF_LEG
from motion import Motion, frames_of
from physics import RATE
from raster import BODY, LOOSE, NOTHING, SHIN, THIGH, TO_LIGHT, Stage, shadows
from scenes import OF_LEG, along_leg
from skimage.graph import MCP_Geometric
from space import (
    AWAY,
    COS,
    FRAMES_A_SECOND,
    MADE,
    SIN,
    blur,
    eased,
    ground_line_of,
    on,
    seen,
    standing_at,
    turned,
    under,
)
from surroundings import FOOT, GROUND_BEFORE, MEETS
from tracing import sixteenths
from water import Spill, Surf

# How the clods look beside the map: measured there, a tenth of a second before and after the film takes one over.
LIKE_MAP = {True: (0.955, 0.954, 1.071), False: (1.0, 1.0, 1.067)}
# A slab of the coast leans over so far at most.
STEEPEST = np.radians(38)
# When its trees begin to grow out of its head, and within how many seconds they do.
GROWS, GROWN = {"left": 2.30, "right": 2.48}, 2.75
# Until when the deer is drawn as it breaks out, and from when on as it stands.
STILL_BREAKS, STANDS = 6.45, 6.85
NEVER = 99.0
# So much farther away than the deer is all that breaks loose, for the dust.
LOOSE_BEHIND = 50.0


def turned_places(turn: np.ndarray, places: np.ndarray) -> np.ndarray:
    """Places after a turn (w, x, y, z)."""
    w, v = turn[..., :1], turn[..., 1:]
    return places + 2 * np.cross(v, np.cross(v, places) + w * places)


class Clods:
    """The clods and slabs of the ground, each on its way."""

    def __init__(self, figure: Figure) -> None:
        self.figure, self.frame, self.around = figure, figure.frame, figure.around
        self.all = kept_clods()
        moves = np.load(MADE / "weighed.npz")
        self.coast = np.array([clod.of_coast for clod in self.all])
        self.starts = np.load(MADE / "starts.npy")
        self.place, self.turn = self.calmer(moves["place"].copy(), moves["turn"].astype(float))
        at = np.array([clod.at for clod in self.all])
        # What lies south of the deer is drawn before it.
        self.before = ~self.coast & (at[:, 1] > FOOT["body"](at[:, 0]) - 34)
        self.outlines = [sixteenths(np.stack(self.frame.pixel(clod.rim[:, 0], clod.rim[:, 1]), 1)) for clod in self.all]
        self.soil, self.land, self.dark = (
            cv2.imread(str(MADE / f"{name}.png")) for name in ("soil", "land", "stone-dark")
        )

    def calmer(self, place: np.ndarray, turn: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """No slab of the coast stands on its edge: it leans over so far and then goes down as it is. And what is still
        there when the foot has been set down follows it soon."""
        w = np.abs(turn[..., 0]).clip(0, 1)
        angle = 2 * np.arccos(w)
        less = np.sin(STEEPEST * (1 - np.exp(-angle / STEEPEST)) / 2) / np.maximum(np.sqrt(1 - w * w), 1e-6)
        axis = turn[..., 1:] * np.sign(turn[..., :1] + 1e-12) * np.where(angle > 1e-4, less, 1.0)[..., None]
        real = np.sqrt(np.maximum(1 - (axis**2).sum(-1, keepdims=True), 0))
        turn = np.where(self.coast[:, None, None], np.concatenate([real, axis], -1), turn).astype(np.float32)
        late = np.maximum(np.arange(place.shape[1]) / RATE - 4.85, 0)
        place[self.coast, :, 2] -= (3.4 * late**2).astype(np.float32)
        return place, turn

    def at(self, number: int, time: float) -> tuple[np.ndarray, np.ndarray]:
        """Where a clod is, and how it is turned."""
        frame = time * RATE
        i = int(np.clip(np.floor(frame), 0, self.place.shape[1] - 2))
        share = float(np.clip(frame - i, 0, 1))
        one, other = self.turn[number, i], self.turn[number, i + 1]
        turn = one * (1 - share) + (-other if one @ other < 0 else other) * share
        place = self.place[number, i] * (1 - share) + self.place[number, i + 1] * share
        return place, turn / np.linalg.norm(turn)

    def moving(self, time: float) -> np.ndarray:
        """Which of them the film holds."""
        return self.starts <= time

    def draw(self, stage: Stage, time: float, which: np.ndarray) -> None:
        for number in np.nonzero(which & self.moving(time))[0]:
            clod, coast = self.all[number], self.coast[number]
            place, turn = self.at(number, time)
            if place[2] < -7 or not np.isfinite(place).all():
                continue
            up = turned_places(turn, np.array([0, 0, 1.0]))
            far = float(np.linalg.norm(place - clod.place))
            shade = 1 - 0.16 * (1 - np.exp(-max(far - 0.3, 0) / 0.8))
            # Under the breast of the deer earth is dark.
            dusk = 1.0 if coast else float(np.interp(place[0], [11.6, 12.7], [1.0, 0.42]))
            rough = self.dark if coast else self.soil
            if up @ AWAY < 0.02:
                light = float(np.clip(1 + 0.9 * (up @ TO_LIGHT - TO_LIGHT[2]), 0.40, 1.16)) * shade
                top = place + turned_places(turn[None], clod.top)
                stage.piece(top, clod.triangles, clod.top_spots, self.land, light, LIKE_MAP[bool(coast)])
            else:
                light = (1.05 if coast else 0.50 * dusk) * float(np.clip(1 - 0.55 * (up @ TO_LIGHT), 0.6, 1.3))
                below = place + turned_places(turn[None], clod.below)
                stage.piece(below, clod.triangles[:, ::-1], clod.below_spots, rough, light)
            faces = turned_places(turn[None], clod.side_faces) @ TO_LIGHT
            light = np.clip(0.74 + 0.62 * faces, 0.28, 1.22) * (1.12 if coast else 0.66 * dusk)
            side = place + turned_places(turn[None], clod.side)
            stage.piece(side, clod.side_triangles, clod.side_spots, rough, light)

    # ---- What they leave behind

    def filled(self, which: np.ndarray, smooth: bool = False) -> np.ndarray:
        """Where some of them lay, as bytes."""
        mask = np.zeros(self.frame.shape, np.uint8)
        for number in np.nonzero(which)[0]:
            cv2.fillPoly(mask, [self.outlines[number]], 255, cv2.LINE_AA if smooth else cv2.LINE_8, 4)
        return mask

    def seconds(self, which: np.ndarray) -> np.ndarray:
        """From when on the film holds what lies at each spot."""
        out = np.full(self.frame.shape, NEVER, np.float32)
        for number in np.nonzero(which)[0]:
            cv2.fillPoly(out, [self.outlines[number]], float(self.starts[number]), cv2.LINE_8, 4)
        return out

    @cached_property
    def since(self) -> np.ndarray:
        return self.seconds(np.ones(len(self.all), bool))

    @cached_property
    def since_coast(self) -> np.ndarray:
        return self.seconds(self.coast)

    @cached_property
    def since_wide(self) -> np.ndarray:
        """The same, but softly from clod to clod, and never before its own is held."""
        there = np.uint8(self.since < 90)
        weight = np.maximum(blur(there.astype(np.float32), 9), 1e-3)
        around = blur(np.where(there > 0, self.since, 0).astype(np.float32), 9) / weight
        return np.where(there > 0, np.maximum(self.since, around), NEVER).astype(np.float32)

    def hole(self, time: float, closed: float) -> np.ndarray | None:
        """Where land has left its place one looks into the earth: its broken edge on the far side, and dark below.
        `closed` is how far the ground has slid back in from its rims, in pixels of the frame."""
        frame, swell = self.frame, self.around.swell("rise", time)
        mask = np.zeros(frame.shape, np.uint8)
        for number in np.nonzero(~self.coast & self.moving(time))[0]:
            clod, lift = self.all[number], 0.0
            if swell is not None:
                x, y = frame.pixel(*clod.at)
                lift = float(swell[int(np.clip(y, 0, frame.height - 1)), int(np.clip(x, 0, frame.width - 1))])
            gone = self.at(number, time)[0] - clod.place - np.array([0, 0, lift / 100 / COS])
            much = float(eased((float(np.linalg.norm(gone)) - 0.10) / 0.18))
            if much > 0.01:
                one = np.zeros_like(mask)
                cv2.fillPoly(one, [self.outlines[number]], int(255 * much), cv2.LINE_AA, 4)
                mask = np.maximum(mask, one)
        if not mask.any():
            return None
        # It goes up and down with the land around it.
        mask = mask if swell is None else np.uint8(self.around.lifted(mask.astype(np.float32), swell))
        if closed > 0:
            inside = cv2.distanceTransform(np.uint8(mask > 127), cv2.DIST_L2, 5)
            inside = inside + self.around.noise(83, ((40, 40), 16), ((14, 14), 8)) * min(closed / 8, 1)
            mask = np.uint8(mask * np.clip((inside - closed) / 2.5, 0, 1))
        if not mask.any():
            return None
        cover = cv2.GaussianBlur(mask, (0, 0), 0.7).astype(np.float32) / 255
        lower = np.zeros_like(cover)
        lower[19:] = cover[:-19]
        edge = np.clip(np.clip(cover - blur(lower, 3), 0, 1) * 1.25, 0, 1)[..., None]
        soil = cv2.remap(self.soil, (frame.x * 2) % 4000, 1100 - np.abs((frame.y * 2) % 2200 - 1100), cv2.INTER_LINEAR)
        lit = soil.astype(np.float32) / 255 * (0.66 * edge + 0.05) * np.float32([1.0, 0.98, 0.92])
        colours = lit + np.float32([0.034, 0.033, 0.034]) * (1 - edge)
        return np.dstack([colours * cover[..., None], cover])


class Breakout:
    def __init__(self, figure: Figure, motion: Motion) -> None:
        self.figure, self.motion, self.frame, self.around = figure, motion, figure.frame, figure.around
        self.clods = Clods(figure)
        self.tree_grows = lru_cache(None)(self._tree_grows)
        heads = np.array([motion.pose("rise", frame).head for frame in range(frames_of("rise") + 1)])
        self.spill = Spill(self.frame, "rise", heads)
        self.surf = Surf(self.frame, self.splashes(), 3)

    def splashes(self) -> list[tuple[float, ...]]:
        """Its foot and every third slab of the coast throw up water as they strike the sea (see `Surf`)."""
        out = [(4.72, 1640, 1438, 1.1, 78, 0.10), (4.80, 1560, 1424, 0.6, 44, 0.12)]
        for number in range(0, len(self.clods.all), 3):
            clod, place = self.clods.all[number], self.clods.place[number]
            high = place[:, 2]
            strikes = np.nonzero((high[:-1] > -0.05) != (high[1:] > -0.05))[0]
            if not len(strikes) or strikes[0] >= 5.5 * RATE:
                continue
            i = int(strikes[0])
            x, y = float(place[i, 0] * 100), float(ground_line_of(place[i]))
            if not (x > 1345 and 1238 < y < 1452):
                continue
            speed = abs(float(high[min(i + 3, len(high) - 1)] - high[max(i - 3, 0)])) * 10
            hard = float(np.clip(0.012 * np.sqrt(clod.area) * (speed / 3) ** 0.6, 0.14, 0.9))
            out.append((i / RATE, x, y, hard, float(np.clip(np.sqrt(clod.area) * 0.45, 12, 60)), 0.06))
        return out

    # ---- What the ground hides

    @cached_property
    def uneven(self) -> np.ndarray:
        """Beside the clods the tops of the forest stand up a little. Under them and on the water it is even."""
        frame, random = self.frame, np.random.default_rng(2)
        tops = 0
        for size, strong in ((34, 0.34), (13, 0.26), (90, 0.2)):
            small = random.random((max(2, int(frame.height / size)), max(2, int(frame.width / size))))
            small = cv2.resize(small.astype(np.float32), frame.size, interpolation=cv2.INTER_CUBIC)
            tops = tops + strong * np.abs(small - 0.5)
        mask = self.clods.filled(np.ones(len(self.clods.all), bool))
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((9, 9)))
        wide = cv2.GaussianBlur(cv2.dilate(mask, np.ones((5, 5))), (0, 0), 1.5).astype(np.float32) / 255
        water = eased((frame.x - 1360) / 50) * eased((frame.y - 1215) / 40) * (1 - eased((frame.y - 1445) / 20))
        return (tops * (1 - np.clip(wide * 1.6, 0, 1)) * (1 - water)).astype(np.float32)

    @cached_property
    def deep(self) -> np.ndarray:
        """How deep the earth is where it is torn."""
        mask = cv2.morphologyEx(self.clods.filled(~self.clods.coast), cv2.MORPH_CLOSE, np.ones((9, 9)))
        mask = cv2.GaussianBlur(cv2.erode(mask, np.ones((9, 9))), (0, 0), 3).astype(np.float32) / 255
        rough = self.around.noise(57, ((44, 44), 0.5), ((17, 17), 0.35), ((8, 8), 0.15))
        return mask * np.clip(0.55 + 1.5 * rough, 0.12, 1.5)

    def held(self, time: float) -> np.ndarray:
        """Where the film holds the land: every clod from when it begins to move."""
        return self.clods.filled(self.clods.moving(time), smooth=True)

    def ground(self, time: float, swell: np.ndarray | None) -> np.ndarray:
        """How far away the ground is that hides things, lifted as the map lifts it. Where the earth is torn it is
        uneven and deep, so that a clod goes down into it bit by bit."""
        frame = self.frame
        torn = cv2.erode(cv2.morphologyEx(self.held(time), cv2.MORPH_CLOSE, np.ones((9, 9))), np.ones((7, 7)))
        torn = cv2.GaussianBlur(torn, (0, 0), 1.2).astype(np.float32) / 255
        age = np.clip((time - np.minimum(self.clods.since, 90) - 0.45) / 0.6, 0, 1)
        high = self.uneven - 0.16 * np.clip(torn * 1.4 - 0.2, 0, 1) - 0.95 * self.deep * age * torn
        if swell is not None:
            high = self.around.lifted(high.astype(np.float32), swell) + swell / 100 / COS
        north = (-frame.y / 100 - high * COS) / SIN
        depth = north * COS - high * SIN
        # What stands before the deer hides as if it were a card on its own ground line.
        before = (self.around.before > 0.5) & (frame.x < 1330)
        card = seen(standing_at(frame.x, frame.y, GROUND_BEFORE(frame.x)))[2] / 100
        return np.where(before, np.minimum(depth, card), depth).astype(np.float32)

    @cached_property
    def torn_edge(self) -> np.ndarray:
        return 16 + self.around.noise(77, ((26, 26), 30), ((9, 9), 13), ((60, 60), 22))

    def shows(self, time: float, swell: np.ndarray | None) -> dict[str, np.ndarray]:
        """How the ground hides what comes up: along a torn edge as long as it breaks, and as it was painted, with the
        mist of the valley over it, when that is over."""
        stands = self.around.shows_at(swell)
        share = float(eased((time - 4.6) / 1.6))
        if share >= 1:
            return stands
        frame, line = self.frame, FOOT["body"](self.frame.x)
        y = frame.y if swell is None else frame.y + swell
        breaks = eased((line + self.torn_edge - y) / 5 + 0.5) * (1 - self.around.lifted(self.around.before, swell))
        dark = 0.50 + 0.50 * eased((line - y - 6) / 95)
        return stands | {
            "body": (stands["body"] * share + breaks * (1 - share)).astype(np.float32),
            "haze": (stands["haze"] * share).astype(np.float32),
            "dusk": (stands["dusk"] * share + dark * (1 - share)).astype(np.float32),
        }

    def coast_opened(self, time: float) -> np.ndarray:
        """The leg comes up through the coast and is seen only where that has come loose."""
        since = self.clods.since_coast
        elsewhere = 1.0 if time > 5.4 else float(eased((time - 4.3) / 0.8))
        opened = np.where(since < 90, np.clip((time - since - 0.42) / 0.10, 0, 1), elsewhere)
        return blur(opened.astype(np.float32), 1.2)

    # ---- What comes out of it

    def draw_leg(self, stage: Stage, pose: Pose, tint: tuple[float, float, float]) -> None:
        """Its leg goes straight up through the ground, and is not beside it as when it lies."""
        body = self.figure.body
        for name, placed, back, kind in zip(("thigh", "shin"), Body.leg(pose), (18, 0), (THIGH, SHIN), strict=True):
            net = body.net(name)
            x, y = carried(placed, net.x, net.y)
            depth = leaning_back(GROUND_OF_LEG(net.x), net.y) + 165.0 + back
            stage.surface(x, y, depth, OF_LEG, net.triangles, net.spots, body.paint(name), 1.0, kind, tint)

    @staticmethod
    def from_dark(time: float, begins: float, within: float) -> tuple[float, float, float]:
        """What comes out of the ground is dark at first."""
        light = float(eased((time - begins) / within))
        return 0.66 + 0.34 * light, 0.70 + 0.30 * light, 0.74 + 0.26 * light

    def _tree_grows(self, side: str) -> np.ndarray:
        """How far every spot of a tree is from its root along its wood, from 0 to 1."""
        tree = self.figure.cutouts.trees[side]
        cover = tree.picture[..., 3]
        height, width = cover.shape
        small = cv2.resize(cover, (width // 2, height // 2), interpolation=cv2.INTER_AREA)
        cost = np.where(small > 0.22, 1.0, 60.0)
        x = (ROOTS[side][0] - tree.left) / tree.wide / 2 + 1
        y = (ROOTS[side][1] - tree.top) / tree.high / 2 + 1
        root = int(np.clip(y, 0, small.shape[0] - 1)), int(np.clip(x, 0, small.shape[1] - 1))
        far, _ = MCP_Geometric(cost).find_costs([root])
        far = np.minimum(far, np.percentile(far[small > 0.5], 99.6))
        return cv2.resize((far / far.max()).astype(np.float32), (width, height), interpolation=cv2.INTER_LINEAR)

    def grown(self, side: str, share: float) -> Cutout:
        """A tree of which only so much is there: it grows from its root along the wood, and its leaves come last."""
        tree = self.figure.cutouts.trees[side]
        if share >= 1:
            return tree
        return tree.masked(np.clip((share * 1.10 - self.tree_grows(side)) / 0.07, 0, 1))

    def head(self, pose: Pose, shows: dict[str, np.ndarray]) -> np.ndarray:
        """Its head, on which the forest is already there and the trees grow."""
        figure, cutouts, picture = self.figure, self.figure.cutouts, self.frame.empty()
        turn = pose.turn_of_head()
        cutouts.draw(picture, figure.lake.in_head(turn, pose.wave, pose.time), pose.head, shows)
        placed = turned(CROWN, turn, tuple(on(pose.head, CROWN) - np.array(CROWN)))
        cutouts.draw(picture, cutouts.crown, placed, shows)
        for side, angles, leans in (("left", pose.sway[:2], -9), ("right", pose.sway[2:], 9)):
            time = float(np.clip((pose.time - GROWS[side]) / GROWN, 0, 1))
            share = time * time * (3 - 2 * time)
            if share <= 0.02:
                continue
            root = ROOTS[side]
            size = 0.58 + 0.42 * share + 0.035 * np.sin(np.pi * np.clip((time - 0.72) / 0.28, 0, 1))
            placed = turned(root, turn + (1 - share) * leans, tuple(on(pose.head, root) - np.array(root)), size)
            cutouts.draw(picture, self.grown(side, share), placed, shows, bend=Bend(root, angles))
        self.spill.draw(picture, pose.time, pose.head)
        picture[..., :3] *= np.float32(self.from_dark(pose.time, 2.7, 2.3))
        return picture

    @cached_property
    def mist(self) -> np.ndarray:
        """The mist that lay over the clods."""
        frame, fine = self.frame, self.frame.fine
        picture = blur(np.load(MADE / "mist.npy").astype(np.float32), 0.5)
        place = np.float32([[fine, 0, frame.left - 0.5 + fine / 2], [0, fine, frame.top - 200 * fine - 0.5 + fine / 2]])
        return cv2.warpAffine(picture, place, frame.size, flags=cv2.INTER_LINEAR)

    def blown(self, picture: np.ndarray, time: float, swell: np.ndarray | None) -> np.ndarray:
        """That mist stays in the air, drifts off and thins out."""
        frame, held = self.frame, self.held(time)
        gone = np.clip((time - self.clods.since_wide - 0.12) / 1.6, 0, 1).astype(np.float32)
        if not held.any() or gone.min() >= 1:
            return picture
        mist = self.around.lifted((self.mist * (held.astype(np.float32) / 255)[..., None]).astype(np.float32), swell)
        gone = self.around.lifted(gone, swell)
        if gone.max() > 0:
            x = frame.columns - (90 * gone**1.3 + 14 * np.sin(frame.y / 41) * gone)
            y = frame.rows + (38 * gone**1.5 + 12 * np.sin(frame.x / 47) * gone)
            mist = cv2.remap(mist, x, y, cv2.INTER_LINEAR)
        return under(picture, mist * (1 - eased(gone))[..., None])

    # ---- All of it

    def standing(self, time: float) -> np.ndarray:
        """The deer once it has come out. By then the water in its eye lies still."""
        pose = self.motion.pose("rise", time * FRAMES_A_SECOND)
        picture, _ = self.figure.whole(replace(pose, wave=0.0), self.around.shows)
        self.spill.draw(picture, time, pose.head)
        return picture

    def breaking(self, time: float, samples: int) -> tuple[np.ndarray, np.ndarray]:
        frame, clods, swell = self.frame, self.clods, self.around.swell("rise", time)
        shows, pose = self.shows(time, swell), self.motion.pose("rise", time * FRAMES_A_SECOND)
        picture = clods.hole(time, 60 * float(eased((time - 4.75) / 1.75)))
        picture = frame.empty() if picture is None else picture

        # Its body with the clods behind it, and the clods before it.
        opened, settled = self.coast_opened(time), float(eased((time - 5.0) / 0.9))
        of_leg = [shows[part] * opened for part in ("thigh", "shin")]
        if settled > 0:
            free = self.figure.shows_of_leg(pose.kneels, shows, swell)
            of_leg = [one * (1 - settled) + other * settled for one, other in zip(of_leg, free, strict=True)]
        parts, ground = np.stack([shows["body"], *of_leg]), self.ground(time, swell)
        behind, before = Stage(frame), Stage(frame)
        for sample in range(samples):
            at = max(time * FRAMES_A_SECOND + (sample + 0.5) / samples * 0.46 - 0.23, 0)
            at = at if samples > 1 else time * FRAMES_A_SECOND
            second, then = at / FRAMES_A_SECOND, self.motion.pose("rise", at)
            tint = self.from_dark(second, 2.6, 2.6)
            for stage in (behind, before):
                stage.begin(parts, ground)
            self.figure.body.draw_trunk(behind, then.trunk, tint)
            self.figure.body.draw_neck(behind, then, 260.0)
            self.draw_leg(behind, then, tint)
            if sample == samples // 2:
                alone = np.where(behind.depth < NOTHING, behind.kinds, LOOSE)
            clods.draw(behind, second, ~clods.before)
            clods.draw(before, second, clods.before)
            for stage in (behind, before):
                stage.end(shows["haze"], shows["dusk"])
        body, front = behind.done(), before.done()

        much = float(eased((time - 0.9) / 0.7) * (1 - eased((time - 5.6) / 0.9)))
        if much > 0.01:
            dark = shadows(frame, np.minimum(behind.nearest, before.nearest), ground) * much
            shaded = 1 - np.float32([0.42, 0.48, 0.54]) * dark[..., None]
            body[..., :3] *= 1 - (1 - shaded) * 0.45
            front[..., :3] *= shaded
            in_sea = eased((frame.x - 1330) / 60) * eased((frame.y - 1200) / 50) * float(eased((time - 4.0) / 0.5))
            on_land = (1 - picture[..., 3]) * dark * 0.40 * np.clip((frame.y - 880) / 120, 0, 1) * (1 - in_sea)
            picture[..., :3] *= (1 - 0.4 * dark)[..., None]
            picture[..., 3] += on_land
        if settled > 0:
            line = waterline(pose.kneels)
            body = self.figure.foam.over(body, body, line, (1384, 1800), settled, time)
        ear = frame.empty()
        self.figure.draw_ear(ear, pose)
        picture = under(under(picture, ear * shows["body"][..., None]), body)
        # What falls into the sea while the head comes up does so behind it.
        if time < 4.1:
            picture = self.surf.over(picture, time)
        head = self.head(pose, shows)
        picture = under(under(picture, head), front)
        self.around.shade(picture, float(eased((time - 2.4) / 2.2)))
        picture = self.blown(picture, time, swell)
        if time >= 4.1:
            picture = self.surf.over(picture, time)
        return picture, self.lines_for_dust(alone, front, head[..., 3] + ear[..., 3], shows)

    def lines_for_dust(
        self, alone: np.ndarray, front: np.ndarray, head: np.ndarray, shows: dict[str, np.ndarray]
    ) -> np.ndarray:
        """Holes and clods are no part of the deer (below 0) and lie farther away, so that the dust which fills them is
        behind it and not before it. No clod counts by itself, or it would cut the dust along its edge, and one before
        the deer counts as that. `alone` says what one would see of that if there were none."""

        def whole(*kinds: int) -> np.ndarray:
            shape = np.uint8(np.isin(alone, kinds)) * 255
            return cv2.resize(shape, self.frame.size, interpolation=cv2.INTER_AREA) / 255.0

        meets, x = MEETS(self.frame.x), self.frame.x
        deer = (whole(BODY) * shows["body"] > 0.5) | (head > 0.5) | (front[..., 3] >= 0.5)
        lines = np.where(deer, meets - 2, LOOSE_BEHIND - meets)
        return np.where(whole(THIGH, SHIN) > 0.5, along_leg(x), lines).astype(np.float32)

    def moment(self, time: float, samples: int = 1) -> tuple[np.ndarray, np.ndarray]:
        """See `Scene`."""
        nothing = np.broadcast_to(MEETS(self.frame.x) - 2, self.frame.shape).astype(np.float32)
        if time < 0.30:
            return self.frame.empty(), nothing
        if time >= STANDS + 0.05:
            return self.standing(time), nothing
        picture, lines = self.breaking(time, samples)
        share = float(eased((time - STILL_BREAKS) / (STANDS - STILL_BREAKS)))
        if share > 0:
            picture = picture * (1 - share) + self.standing(time) * share
        return picture, lines
