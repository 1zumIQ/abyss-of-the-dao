"""Breaks the outer ice into slabs and these into blocks, as they will fall. After `land.py`.

    uv run army/slabs.py

It breaks along the dark clefts between its folds, so each slab is a pillar of the painted ice, round and shaded at its
edges as it always was, and carries its own bit of the glacier exactly as that is painted on the map: nobody sees the
cuts as long as it stands. Behind that it is solid ice with broken sides. A slab breaks off slanting backwards, so that
one sees the fresh top of the lower one as soon as the upper one is gone. Writes `slabs.pkl` with all blocks (`Block`),
the farthest up first.
"""

import pickle
from dataclasses import dataclass
from functools import cached_property

import cv2
import numpy as np
from scipy.spatial import ConvexHull, Delaunay

from kit.paths import made
from kit.pictures import LUMA, blur, disc, read
from land import VIEW as LAND
from land import bared
from space import FOOT, MADE, OUT, SITE, TO_PAINTER, TRACED, UP, WALL, View, noise, on_slope, seen, through

SLABS = TRACED["slabs"]
# The pattern of the cuts has so many pixels for a map unit.
VIEW = View(LAND.west, LAND.south, LAND.east, LAND.north, 2.0)
# Pixels of the painted glacier for a map unit, and of the sheet with the broken ice.
FINE, BREAK = 5.12, 6.4
# So far to either side of where it was traced the way of a cleft is looked for.
CORRIDOR = 13.0
# How far up behind it the break between two slabs goes, as a share of how thick they are.
SLANTS = 0.42
# At the edge of the snowfield it goes straight down instead, behind the snow, and beside the first lumps nearly level.
FALLS_OFF, BESIDE_LUMPS = -0.85, 0.06
# How deep the ice goes back over the edge of the snowfield, and from how far below that on.
SHOULDER, BENDS = 34.0, 46.0


@dataclass
class Block:
    """Places are told from its middle while it still stands. Spots on a paint are in pixels of that."""

    slab: int
    # Its number among those that roll down first, or -1.
    first: int
    # Where its middle shows on the map, and where it is in space.
    at: np.ndarray
    place: np.ndarray
    # How wide it is, about.
    size: float
    # Its outline on the map.
    rim: np.ndarray
    # Its face with the painting, and the way that each spot of it looks.
    face: np.ndarray
    face_spots: np.ndarray
    face_triangles: np.ndarray
    face_facing: np.ndarray
    # Its broken sides, each of them by itself with the way that it looks.
    side: np.ndarray
    side_spots: np.ndarray
    side_triangles: np.ndarray
    side_facing: np.ndarray
    side_number: np.ndarray


def kept_blocks() -> list[Block]:
    """All blocks, as this program has written them down."""
    return [Block(**facts) for facts in pickle.loads(made(MADE / "slabs.pkl", "army/make.sh fall").read_bytes())]


def painted_light(view: View) -> np.ndarray:
    """How bright the glacier is painted."""
    west, _, _, north = SITE
    light = (
        blur(read(made(MADE / "untouched/new.png", "army/untouched/make.sh")), 0.4 * FINE).astype(np.float32)
        / 255
        @ LUMA
    )
    step = FINE / view.scale
    place = np.float32(
        [[step, 0, (view.west - west) * FINE + step / 2 - 0.5], [0, step, (north - view.north) * FINE + step / 2 - 0.5]]
    )
    return cv2.warpAffine(light, place, view.size, flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)


def cleft(view: View, light: np.ndarray, points: list) -> np.ndarray:
    """How far to the east a cleft lies in every row: the darkest way down that never leaves its corridor."""
    rows, reach = view.height, round(CORRIDOR * view.scale)
    guide = through([(north, east) for east, north in points])
    middles = np.array(
        [view.on([guide(north), north])[0] for north in view.north - (np.arange(rows) + 0.5) / view.scale]
    )
    aside = np.arange(-reach, reach + 1)
    columns = np.clip(np.round(middles)[:, None].astype(int) + aside, 0, view.width - 1)
    cost = light[np.arange(rows)[:, None], columns] + 0.30 * (aside / reach) ** 2
    # What a way costs up to each spot, and where it came from: it goes aside by three pixels a row at most.
    best, came = cost[0], np.zeros((rows, len(aside)), int)
    for row in range(1, rows):
        shift = int(columns[row, reach] - columns[row - 1, reach])
        options = np.full((7, len(aside)), np.inf)
        for k in range(-3, 4):
            before = np.arange(len(aside)) + shift + k
            fits = (before >= 0) & (before < len(aside))
            options[k + 3, fits] = best[before[fits]] + 0.03 * abs(k)
        choice = options.argmin(0)
        came[row] = np.arange(len(aside)) + shift + choice - 3
        best = options.min(0) + cost[row]
    at, out = int(best.argmin()), np.zeros(rows)
    for row in range(rows - 1, -1, -1):
        out[row] = columns[row, at]
        at = int(np.clip(came[row, at], 0, len(aside) - 1))
    return view.west + (cv2.GaussianBlur(np.float32(out)[:, None], (0, 0), 4)[:, 0] + 0.5) / view.scale


class Pattern:
    """To which slab and to which block each spot of the outer ice belongs."""

    def __init__(self) -> None:
        view, self.random = VIEW, np.random.default_rng(41)
        self.east, self.north = view.places
        light = painted_light(view)
        light = light - blur(light, 9 * view.scale)
        ways = [
            np.full(view.height, -1052.0),
            *(cleft(view, light, one) for one in SLABS["clefts"]),
            np.full(view.height, -486.0),
        ]
        self.ways = np.maximum.accumulate(np.stack(ways, 1), axis=1)
        self.column = np.stack([np.searchsorted(row, east) for row, east in zip(self.ways, self.east, strict=True)]) - 1
        self.column = np.clip(self.column, 0, len(SLABS["breaks"]) - 1)
        rows = np.arange(view.height)[:, None]
        left, right = self.ways[rows, self.column], self.ways[rows, self.column + 1]
        self.share = np.clip((self.east - left) / np.maximum(right - left, 1), 0, 1)
        self.half = (right - left) / 2
        self.slab = np.zeros(view.shape, np.int32)
        for number, breaks in enumerate(SLABS["breaks"]):
            below = np.ones(view.shape, np.int32)
            for k, line in enumerate(breaks):
                shares, heights = np.array(line, float).T
                rough = self.teeth(500 + 10 * number + k) + 1.2 * noise(view, 5, 73)
                below += self.north < np.interp(self.share, shares, heights) + rough
            own = self.column == number
            self.slab[own] = (4 * number + below)[own]
        self.first = np.full(view.shape, -1, np.int32)
        for number, (_, *outline) in enumerate(SLABS["first"]):
            self.first[view.filled(outline) > 0.5] = number
        # At its foot there is mist before it, which does not fall with it.
        self.there = (bared(view) > 0.5) & (self.north > FOOT(self.east) + 13)
        self.slab[~self.there] = 0

    def teeth(self, seed: int) -> np.ndarray:
        """Ice breaks in teeth, no two of them alike: how far up or down a break goes at any distance to the east."""
        random, many = np.random.default_rng(seed), 160
        at = VIEW.west + np.cumsum(random.uniform(4, 15, many))
        return np.interp(self.east, at, random.uniform(1.0, 7.0, many) * (-1) ** np.arange(many))

    def slants(self) -> np.ndarray:
        """How far up the break goes on behind each spot."""
        out = np.full(VIEW.shape, SLANTS, np.float32)
        out[cv2.dilate(np.uint8(self.first >= 0), disc(13)) > 0] = BESIDE_LUMPS
        out[self.north > self.edge - 6] = FALLS_OFF
        return out

    @cached_property
    def edge(self) -> np.ndarray:
        """How far to the north the wall is bared at any distance to the east."""
        return through([tuple(spot) for spot in WALL["outline"][:20]])(self.east)

    def relief(self) -> np.ndarray:
        """How far each spot stands out towards the painter. A pillar is round, its bright crests stand out, and at the
        edge of the snowfield all of it bends back."""
        round_ = 0.50 * self.half * np.sqrt(np.clip(1 - (2 * self.share - 1) ** 2, 0, 1))
        light = painted_light(VIEW)
        crests = np.clip((blur(light, 1.6 * VIEW.scale) - blur(light, 9 * VIEW.scale)) * 18, -4, 4)
        back = SHOULDER * np.clip((self.north - (self.edge - BENDS)) / BENDS, 0, 1.4) ** 2
        return blur(np.float32(round_ + crests - back), 1.6 * VIEW.scale)

    def blocks(self) -> list[tuple[int, int, np.ndarray]]:
        """The slab, the number among the first ones and the mask of every block."""
        out = []
        for number in range(1, self.slab.max() + 1):
            whole = (self.slab == number) & (self.first < 0)
            if whole.sum() < 200 * VIEW.scale**2:
                continue
            rows, columns = np.nonzero(whole)
            count = int(np.clip(round(len(rows) / VIEW.scale**2 / SLABS["blocks"]), 1, 4))
            # It cracks across, and each crack leans to one side.
            high = self.north[rows, columns] + self.random.uniform(-0.65, 0.65) * (
                self.east[rows, columns] - self.east[rows, columns].mean()
            )
            high += 2.4 * noise(VIEW, 11, 80 + number)[rows, columns]
            shares = np.quantile(high, (np.arange(1, count) + self.random.uniform(-0.18, 0.18, count - 1)) / count)
            which = np.searchsorted(shares, high)
            for k in range(count):
                mask = np.zeros(VIEW.shape, np.uint8)
                mask[rows[which == k], columns[which == k]] = 1
                out.append((number, -1, mask))
        for number in range(len(SLABS["first"])):
            out.append(
                (
                    int(np.median(self.slab[(self.first == number) & self.there])),
                    number,
                    np.uint8((self.first == number) & self.there),
                )
            )
        return out


class Maker:
    def __init__(self, pattern: Pattern) -> None:
        self.relief, self.slants, self.random = pattern.relief(), pattern.slants(), np.random.default_rng(43)
        gx, gy = (
            cv2.Sobel(blur(self.relief, 2 * VIEW.scale), cv2.CV_32F, *way, ksize=3, scale=VIEW.scale / 8)
            for way in ((1, 0), (0, 1))
        )
        # The way that each spot looks: out of the slope, and aside where the relief falls away.
        across = np.array([1.0, 0, 0])
        facing = OUT[None, None] - gx[..., None] * across + gy[..., None] * UP
        self.facing = facing / np.linalg.norm(facing, axis=2, keepdims=True)

    @staticmethod
    def pixel(spots: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        x, y = VIEW.on(spots).T
        return np.clip(np.floor(y).astype(int), 0, VIEW.height - 1), np.clip(np.floor(x).astype(int), 0, VIEW.width - 1)

    def on_face(self, spots: np.ndarray) -> np.ndarray:
        """Where spots of the painted ice are in space. They stand out towards the painter, so each stays in its
        place."""
        return on_slope(spots[:, 0], spots[:, 1]) + TO_PAINTER * self.relief[self.pixel(spots)][:, None]

    @staticmethod
    def painted(spots: np.ndarray) -> np.ndarray:
        west, _, _, north = SITE
        return (spots - [west, north]) * [FINE, -FINE]

    def splinter(self, size: float) -> Block:
        """A piece of nothing but broken ice, so many map units long."""
        random, sides = self.random, []
        spots = random.normal(0, 1, (9, 3))
        spots = spots / np.linalg.norm(spots, axis=1, keepdims=True) * random.uniform(0.75, 1.0, (9, 1))
        spots *= np.array([0.5, 0.5 * random.uniform(0.55, 0.8), 0.5 * random.uniform(0.4, 0.65)]) * size
        for corners in ConvexHull(spots).simplices:
            sides.append(self.side(spots[corners], np.zeros(3)))
        nothing = np.zeros((0, 3))
        return self.whole(
            sides,
            slab=0,
            first=-1,
            at=np.zeros(2),
            place=np.zeros(3),
            size=size * 0.7,
            rim=np.zeros((0, 2)),
            face=nothing,
            face_spots=np.zeros((0, 2)),
            face_triangles=np.zeros((0, 3), np.int32),
            face_facing=nothing,
        )

    def side(self, outline: np.ndarray, inside: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """A side by its outline, with a bit of the broken ice of its own, and the one way that it looks: away from a
        place inside. Its middle comes first."""
        centre = outline.mean(0)
        around = outline - centre
        facing = np.cross(around, np.roll(around, -1, 0)).sum(0)
        facing = facing / max(np.linalg.norm(facing), 1e-9)
        facing = facing * (np.sign(facing @ (centre - inside)) or 1)
        across = np.cross(facing, [0.02, 0.1, 1.0])
        across = across / np.linalg.norm(across)
        flat = np.stack([around @ across, around @ np.cross(facing, across)], 1) * BREAK
        room = 2048 - np.ptp(flat, axis=0) - 8
        shift = self.random.uniform(4, np.maximum(room, 5)) - flat.min(0)
        return np.vstack([centre, outline]), np.vstack([[0, 0], flat]) + shift, facing

    @staticmethod
    def whole(sides: list[tuple[np.ndarray, np.ndarray, np.ndarray]], **facts) -> Block:
        """A block out of its sides, whose places are still those in space."""
        starts = np.cumsum([0, *(len(places) for places, _, _ in sides)])
        triangles = [
            [start, start + 1 + k, start + 1 + (k + 1) % (len(places) - 1)]
            for start, (places, _, _) in zip(starts, sides, strict=False)
            for k in range(len(places) - 1)
        ]
        many = [len(places) - 1 for places, _, _ in sides]
        return Block(
            **facts,
            side=np.vstack([places for places, _, _ in sides]) - facts["place"],
            side_spots=np.vstack([spots for _, spots, _ in sides]),
            side_triangles=np.int32(triangles),
            side_facing=np.repeat([facing for _, _, facing in sides], many, 0),
            side_number=np.repeat(np.arange(1, len(sides) + 1, dtype=np.int32), many),
        )

    def block(self, slab: int, first: int, mask: np.ndarray) -> Block | None:
        random = self.random
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        outlines, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        if not outlines or cv2.contourArea(max(outlines, key=cv2.contourArea)) < 60 * VIEW.scale**2:
            return None
        rim = max(outlines, key=cv2.contourArea)
        plain = cv2.approxPolyDP(rim, 4.6 * VIEW.scale, True)[:, 0]
        if len(plain) < 4:
            plain = cv2.approxPolyDP(rim, 1.2 * VIEW.scale, True)[:, 0]
        # Every corner of the plain outline is one of the fine outline as well.
        corners = sorted({int(np.argmin(np.abs(rim[:, 0] - corner).sum(1))) for corner in plain})
        fine = np.concatenate(
            [
                rim[
                    np.unique(
                        np.round(np.linspace(one, other, max(2, round((other - one) / (4 * VIEW.scale)) + 1))).astype(
                            int
                        )
                    )
                    % len(rim),
                    0,
                ][:-1]
                for one, other in zip(corners, [*corners[1:], corners[0] + len(rim)], strict=True)
            ]
        )
        runs = [int(np.argmin(np.abs(fine - rim[one, 0]).sum(1))) for one in corners]
        fine = np.stack([VIEW.west + (fine[:, 0] + 0.5) / VIEW.scale, VIEW.north - (fine[:, 1] + 0.5) / VIEW.scale], 1)
        at = fine.mean(0)
        # A little wider than it is, so that nothing shows between two of them while they stand.
        out = fine - at
        fine = fine + out / np.maximum(np.hypot(*out.T), 1e-6)[:, None] * 0.5
        place, shape = on_slope(*at), np.float32(fine)
        area = float(cv2.contourArea(shape))

        # The face: its outline and a net over the inside.
        west, south, east, north = *fine.min(0), *fine.max(0)
        x, y = np.meshgrid(np.arange(west, east, 4.6), np.arange(south, north, 4.6))
        net = np.stack([x.ravel(), y.ravel()], 1) + random.uniform(-0.8, 0.8, (x.size, 2))
        net = net[[cv2.pointPolygonTest(shape, tuple(map(float, spot)), True) > 1.6 for spot in net]]
        spots = np.vstack([fine, net])
        triangles = Delaunay(spots).simplices
        inside = [cv2.pointPolygonTest(shape, tuple(map(float, spots[one].mean(0))), False) > 0 for one in triangles]

        # Its back is a little smaller, and higher up by the slant of the breaks.
        thick = float(np.clip(random.uniform(*SLABS["thick"]), 0.5 * np.sqrt(area), 1.05 * np.sqrt(area)))
        front, count = self.on_face(fine), len(fine)
        lifted = (
            UP * self.slants[self.pixel(fine - out / np.maximum(np.hypot(*out.T), 1e-6)[:, None] * 1.5)][:, None] - OUT
        ) * thick
        behind = (
            on_slope(at[0], at[1])
            + (on_slope(fine[:, 0], fine[:, 1]) - on_slope(at[0], at[1]))
            * random.uniform(*((0.55, 0.92) if first >= 0 else (0.80, 0.98)), (count, 1))
            + lifted
        )
        edges = list(zip(runs, [*runs[1:], runs[0] + count], strict=True))
        # Between two corners the back is straight, and so is the fold half way there.
        back, fold = np.zeros_like(front), np.zeros_like(front)
        deep = {one: random.uniform(0.30, 0.62) for one in runs}
        bulge = {one: random.uniform(-0.05, 0.09) for one in runs}
        for one, other in edges:
            steps = np.arange(one, other)
            share = ((steps - one) / (other - one))[:, None]
            ends = [(front[k % count], behind[k % count], deep[k % count], bulge[k % count]) for k in (one, other)]
            middles = [f * (1 - d) + b * d + (f - place) * u for f, b, d, u in ends]
            back[steps % count] = ends[0][1] * (1 - share) + ends[1][1] * share
            fold[steps % count] = middles[0] * (1 - share) + middles[1] * share
        middle = back.mean(0) - OUT * thick * (random.uniform(0.25, 0.50) if first >= 0 else random.uniform(0.05, 0.25))
        sides, inside_ = [], place - OUT * thick / 2
        for one, other in edges:
            steps = np.arange(one, other + 1) % count
            # Every other one has a fold, or it is a net of windows.
            folded = (
                [[front[steps], fold[steps[::-1]]], [fold[steps], back[steps[::-1]]]]
                if random.random() < 0.5
                else [[front[steps], back[steps[::-1]]]]
            )
            sides += [self.side(np.vstack(outline), inside_) for outline in folded]
        # Its back has broken off in two or three great pieces.
        parts = min(3 if len(edges) > 6 else 2, len(edges))
        begins = np.unique(np.round(np.linspace(0, len(edges), parts + 1)).astype(int))
        for one, other in zip(begins[:-1], begins[1:], strict=True):
            steps = [edges[k][0] for k in range(one, other)] + [edges[other - 1][1]]
            sides.append(self.side(np.vstack([back[np.array(steps) % count], middle]), inside_))
        return self.whole(
            sides,
            slab=slab,
            first=first,
            at=at,
            place=place,
            size=float(np.sqrt(area)),
            rim=fine,
            face=self.on_face(spots) - place,
            face_spots=self.painted(spots),
            face_triangles=np.int32(triangles[inside]),
            face_facing=self.facing[self.pixel(spots)],
        )


if __name__ == "__main__":
    pattern = Pattern()
    maker = Maker(pattern)
    blocks = [one for facts in pattern.blocks() if (one := maker.block(*facts))]
    blocks.sort(key=lambda one: -one.at[1])
    sizes = np.random.default_rng(44).gamma(2.2, 3.4, SLABS["splinters"]) + 4.5
    blocks += [maker.splinter(float(min(size, 26))) for size in sizes]
    (MADE / "slabs.pkl").write_bytes(pickle.dumps([vars(one) for one in blocks]))
    corner = [SITE[0], SITE[3]]
    off = max(
        float(np.abs(np.stack(seen(one.face + one.place)[:2], 1) - (one.face_spots / [FINE, -FINE] + corner)).max())
        for one in blocks
        if len(one.face)
    )
    painted = [one for one in blocks if one.slab]
    sizes = [one.size for one in painted]
    print(f"{len(painted)} blocks of {len({one.slab for one in painted})} slabs")
    print(f"they are {min(sizes):.0f} to {max(sizes):.0f} map units wide")
    print(f"while they stand none of them is off by more than {off:.4f} map units")
    # To look at the cuts.
    light = painted_light(VIEW)
    picture = np.uint8(np.clip(np.dstack([light * 235 + 20, light * 215, light * 190]), 0, 255))
    tint = picture.copy()
    for one in painted:
        colour = np.random.default_rng(one.slab).integers(60, 255, 3).tolist()
        cv2.fillPoly(tint, [np.int32(VIEW.on(one.rim))], colour, cv2.LINE_AA)
    picture = cv2.addWeighted(picture, 0.72, tint, 0.28, 0)
    for one in painted:
        cv2.polylines(
            picture, [np.int32(VIEW.on(one.rim))], True, (0, 0, 220) if one.first >= 0 else (30, 30, 30), 1, cv2.LINE_AA
        )
    # And the lines by hand along which it looks for the clefts, by their number.
    for number, line in enumerate(SLABS["clefts"]):
        spots = np.int32(VIEW.on(np.array(line, float)))
        cv2.polylines(picture, [spots], False, (0, 230, 255), 1, cv2.LINE_AA)
        cv2.putText(picture, str(number), tuple(spots[0] - [6, 6]), 0, 0.6, (0, 230, 255), 2, cv2.LINE_AA)
    cv2.imwrite(str(MADE / "slabs.png"), picture)
