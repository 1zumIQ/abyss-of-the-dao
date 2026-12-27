"""The water around the deer: the lake that is its eye, what slops out of that, the surf where something of it goes into
the sea or comes out, and the foam along what stands there."""

from collections.abc import Callable
from functools import cached_property, lru_cache

import cv2
import numpy as np

from cutouts import RIM, Cutout, Cutouts
from kit.pictures import blur, eased
from space import FILM_SCALE, FRAMES_A_SECOND, Frame, on, through, track
from tracing import TRACED, drawn

FAR_SHORE, NEAR_SHORE, HOLLOW = (np.array(TRACED["eye"][name], float) for name in ("far", "near", "hollow"))
far_shore, near_shore = through(FAR_SHORE), through(NEAR_SHORE)
# The x at which its surface keeps its height, whichever way it leans.
MIDDLE = 1432.0


class Lake:
    """**It is water**, so it stays level however the head turns, runs to the lower side, and sloshes when that
    stops."""

    def __init__(self, cutouts: Cutouts) -> None:
        self.head = cutouts.head
        rows, columns = self.head.picture.shape[:2]
        x = self.head.left + (np.arange(columns) - RIM + 0.5) * self.head.wide
        y = self.head.top + (np.arange(rows) - RIM + 0.5) * self.head.high
        self.corner = np.array([x[0], y[0]])
        self.size = np.array([self.head.wide, self.head.high])
        self.x, self.y = np.meshgrid(x, y)
        water = self.inside(np.vstack([FAR_SHORE[1:-1], NEAR_SHORE[::-1]]))
        self.hollow = np.maximum(self.inside(np.vstack([HOLLOW, NEAR_SHORE[::-1]])), water)
        self.colours = self.head.picture[..., :3] / np.maximum(self.head.picture[..., 3:], 1e-3)
        self.dry = self.without_water(water)
        self.x, self.y = np.float32(self.x), np.float32(self.y)

    def inside(self, outline: np.ndarray) -> np.ndarray:
        mask = drawn(self.head.picture.shape[:2], (outline - self.corner) / self.size)
        return blur(mask.astype(np.float32) / 255, 0.55)

    def at(self, picture: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
        """What a picture shows at these spots of the canvas."""
        x, y = (np.float32((v - self.corner[i]) / self.size[i]) for i, v in enumerate((x, y)))
        return cv2.remap(picture, x, y, cv2.INTER_LINEAR)

    def without_water(self, water: np.ndarray) -> np.ndarray:
        """The rock of the hollow goes on down behind the water as it is painted above it."""
        above = self.at(
            self.colours,
            np.minimum(self.x, 1488 + 0.12 * (self.x - 1488)),
            np.minimum(self.y, 482 - 0.55 * (self.y - 482)),
        )
        behind = blur(cv2.dilate(water, np.ones((5, 5))), 0.8) * (self.y < near_shore(self.x) - 1.5)
        behind = np.maximum(np.clip(behind, 0, 1), water)[..., None]
        dry = self.colours * (1 - behind) + above * np.float32([0.80, 0.84, 0.86]) * behind
        # Nothing is left of the line at which it stood.
        line = np.exp(-(((self.y - far_shore(self.x) - 1) / 6.5) ** 2))
        line = (line * eased((self.x - 1322) / 8) * (1 - eased((self.x - 1478) / 14)))[..., None]
        return dry * (1 - line) + blur(dry, 5.5 / self.head.high, 0.6) * line

    def in_head(self, turned_by: float, wave: float, time: float) -> Cutout:
        """The head with its water while it is turned by so many degrees. `wave` is how high that stands at its ends."""
        across = self.x - MIDDLE
        lean = across * np.tan(np.radians(-turned_by)) + wave * np.sin(across / 92 * np.pi / 2)
        lean = lean + 0.9 * np.sin(across / 11 + time * 5) * min(abs(wave) / 5, 1)
        surface = far_shore(self.x) + lean
        wet = (eased((self.y - surface) / 1.3 + 0.5) * self.hollow)[..., None]
        # It takes its paint from the still lake, at the same share of the way from the far shore to the near one.
        x = np.clip(self.x, 1350, 1500)
        share = np.clip((self.y - surface) / np.maximum(near_shore(self.x) - surface, 14.0), 0.07, 0.90)
        water = self.at(self.colours, x, far_shore(x) + share * (near_shore(x) - far_shore(x)))
        rim = (np.exp(-(((self.y - surface - 1.2) / 1.2) ** 2)) * self.hollow * 0.35)[..., None]
        water = water * (1 - rim) + np.float32([0.62, 0.80, 0.52]) * rim
        colours = self.dry * (1 - wet) + water * wet
        picture, hollow = self.head.picture.copy(), self.hollow[..., None]
        picture[..., :3] = picture[..., :3] * (1 - hollow) + colours * picture[..., 3:] * hollow
        return Cutout(picture, self.head.left, self.head.top, self.head.wide, self.head.high)


def lake_when_turned(degrees: float) -> np.ndarray:
    """The outline of its lake in a head that is turned by so many degrees, on the canvas of the standing one."""
    x = np.linspace(1325, 1526, 300)
    far, near = far_shore(x) + (x - MIDDLE) * np.tan(np.radians(-degrees)), near_shore(x)
    far = np.maximum(far, np.where(x > 1494, through(HOLLOW[-4:])(x), 0))
    there = near > far + 0.6
    return np.vstack([np.stack([x[there], far[there]], 1), np.stack([x[there], near[there]], 1)[::-1]])


# ---- What slops over the rim of the lake, runs down its cheek and falls

# How much of it goes over at which second.
SPILLS = {
    "rise": [
        *((0, 0), (5.45, 0), (5.95, 0.55), (6.4, 1), (7.1, 0.62), (7.6, 0.5), (8.0, 0.85), (8.5, 0.55), (9.2, 0.2)),
        *((9.8, 0), (10.4, 0)),
    ],
    "lie": [(0, 0), (3.2, 0), (3.6, 0.45), (4.0, 0.35), (4.75, 1.0), (5.2, 0.55), (6.2, 0.12), (7.0, 0), (8, 0)],
    "wake": [
        *((0, 0), (1.15, 0), (1.6, 0.5), (2.2, 0.75), (3.0, 0.5), (3.7, 0.8), (4.6, 0.55), (5.4, 0.2), (6.4, 0.05)),
        *((7.0, 0), (8, 0)),
    ],
}
# The threads in which it runs down: where each begins, how wide it is, how much of the water takes it, how far it
# leans.
THREADS = np.array(
    [
        (1386, 2.0, 0.09, 0.20),
        (1398, 3.4, 0.30, 0.25),
        (1410, 2.6, 0.20, 0.30),
        (1424, 1.6, 0.05, 0.33),
        (1441, 2.2, 0.10, 0.30),
        (1453, 3.0, 0.19, 0.36),
        (1464, 1.8, 0.07, 0.42),
    ]
)
RIM_OF_LAKE = through([(1378, 517.5), (1395, 517.5), (1415, 519), (1435, 519.5), (1450, 516), (1465, 513.5)])
# Its jaw, from which the water falls.
JAW = through([(1345, 655), (1372, 676), (1396, 648), (1440, 632), (1500, 633), (1560, 643), (1620, 657), (1672, 665)])


class Spill:
    # On the rock it goes faster by so many canvas pixels in the square of a second, and twice that is its pull.
    RUNS = 190.0
    LAYERS = 6

    def __init__(self, frame: Frame, scene: str, heads: np.ndarray) -> None:
        """`heads`: how the head lies in every frame of the scene."""
        self.frame = frame
        random, count = np.random.default_rng(77), len(heads)
        much = track(np.arange(count) / FRAMES_A_SECOND, SPILLS[scene])
        born = np.concatenate(
            [i / FRAMES_A_SECOND + random.random(random.poisson(230 * much[i])) / FRAMES_A_SECOND for i in range(count)]
        )
        drops = len(born)
        which = random.choice(len(THREADS), drops, p=THREADS[:, 2] / THREADS[:, 2].sum())
        # Each thread comes and goes at its own pace.
        beats = np.sin(born * (5.1 + which * 1.7) + which * 2.3) * np.sin(born * (2.3 + which) + which)
        there = random.random(drops) < 0.35 + 0.65 * (0.5 + 0.5 * beats)
        self.born, which = born[there], which[there]
        drops = len(self.born)
        self.x = THREADS[which, 0] + random.normal(0, 1, drops) * THREADS[which, 1]
        self.y = RIM_OF_LAKE(self.x) + 1.5
        lean = THREADS[which, 3] + random.normal(0, 0.028, drops) + 0.05 * np.sin(which * 4 + self.born * 3.1)
        self.way = np.stack([lean, np.sqrt(1 - lean**2)], 1)
        self.speed = random.uniform(120, 230, drops)
        long = np.full(drops, 60.0)
        for _ in range(6):
            long = (JAW(self.x + self.way[:, 0] * long) - self.y) / self.way[:, 1]
        self.runs = (-self.speed + np.sqrt(self.speed**2 + 4 * self.RUNS * long)) / (2 * self.RUNS)

        # Where each leaves the jaw, and how fast: by its own speed and by that of the head.
        at = np.clip((self.born + self.runs) * FRAMES_A_SECOND, 0, count - 1.001)
        first = at.astype(int)
        spots = np.stack([self.x + self.way[:, 0] * long, self.y + self.way[:, 1] * long, np.ones(drops)], 1)
        one, other = (np.einsum("nij,nj->ni", heads[first + later], spots)[:, :2] for later in (0, 1))
        share = (at - first)[:, None]
        self.leaves = one * (1 - share) + other * share
        own = (self.speed + 2 * self.RUNS * self.runs)[:, None]
        own = own * np.einsum("nij,nj->ni", heads[first][:, :2, :2], self.way)
        scatter = np.stack([random.normal(0, 25, drops), random.normal(0, 26, drops)], 1)
        self.falls = own * 0.42 + (other - one) * FRAMES_A_SECOND * 0.7 + scatter
        self.luck, self.layer = random.random(drops), random.integers(0, self.LAYERS, drops)

    def places(self, some: np.ndarray, age: np.ndarray, head: np.ndarray) -> np.ndarray:
        """Where drops of this age are."""
        runs = self.runs[some]
        time = np.minimum(age, runs)
        long = self.speed[some] * time + self.RUNS * time**2
        x = self.x[some] + self.way[some, 0] * long + 1.7 * np.sin(long / 9 + 6 * self.luck[some])
        y = self.y[some] + self.way[some, 1] * long
        on_rock = np.stack([head[i, 0] * x + head[i, 1] * y + head[i, 2] for i in (0, 1)], 1)
        time = np.maximum(age - runs, 0)[:, None]
        falling = self.leaves[some] + self.falls[some] * time * np.exp(-time * 0.35)
        falling = falling + np.array([[-9.0, 395.0]]) * time**2
        return np.where((age < runs)[:, None], on_rock, falling)

    def draw(self, picture: np.ndarray, time: float, head: np.ndarray) -> None:
        frame, age = self.frame, time - self.born
        some = (age > 0) & (age < self.runs + 1.05)
        if not some.any():
            return
        age, luck, runs = age[some], self.luck[some], self.runs[some]
        long = 0.012 + 0.012 * luck
        ends = [self.places(some, at, head) for at in (np.maximum(age - long, 0), age + long)]
        fell = np.maximum(ends[1][:, 1] - self.leaves[some][:, 1], 0) * (age > runs)
        bright = np.where(age < runs, 0.50, 0.40 * np.exp(-((fell / 190) ** 1.25)))
        bright = bright * (0.35 + 0.65 * luck) * eased(age / 0.05)
        begins, ends = (np.int32(np.round((v - [frame.canvas_left, frame.canvas_top]) * frame.fine * 16)) for v in ends)
        layers = [np.zeros(frame.shape, np.uint8) for _ in range(self.LAYERS)]
        for i in np.argsort(bright):
            if bright[i] > 0.02:
                wide = 1 if luck[i] < 0.8 or frame.fine < 0.8 else 2
                layer = layers[self.layer[some][i]]
                one, other = tuple(map(int, begins[i])), tuple(map(int, ends[i]))
                cv2.line(layer, one, other, int(255 * bright[i]), wide, cv2.LINE_AA, 4)
        through_it = np.ones(frame.shape, np.float32)
        for layer in layers:
            through_it *= 1 - layer.astype(np.float32) / 255 * 0.52
        dense = 1 - through_it
        # The lower it falls the more of it is mist.
        mist = blur(dense, 9 * frame.scale / 0.6)
        lower = eased((frame.corner_y - float(on(head, (1420, 640))[1])) / 120)
        cover = np.clip(dense + mist * (0.30 + 0.75 * lower), 0, 0.90)[..., None]
        white = np.clip(dense * 1.7 - 0.12, 0, 1)[..., None]
        colour = np.float32([0.70, 0.69, 0.52]) * (1 - white) + np.float32([0.90, 0.89, 0.81]) * white
        picture[...] = picture * (1 - cover) + np.dstack([colour * cover, cover])


# ---- Surf: a ragged mass of fine spray that stands up slowly and sinks back, and foam that runs out in torn rings

# At this size everything falls slowly: canvas pixels in the square of a second.
GRAVITY = 520.0
# The sea is seen at a slant.
FLAT = 0.30
FOAM_LASTS = 3.2


@lru_cache(None)
def cloth() -> np.ndarray:
    """Noise that goes on without a seam, from large to small."""
    random, side = np.random.default_rng(4), 512
    pace = np.fft.fftfreq(side)
    out = np.zeros((side, side), np.float32)
    for wide, strong in ((26, 0.8), (11, 0.7), (5, 0.55), (2.4, 0.45)):
        soft = np.exp(-2 * (np.pi * wide) ** 2 * (pace[:, None] ** 2 + pace[None] ** 2))
        layer = np.fft.ifft2(np.fft.fft2(random.standard_normal((side, side))) * soft).real
        out += (strong * layer / layer.std()).astype(np.float32)
    return (out / out.std()).astype(np.float32)


def torn(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    x, y = np.float32(np.mod(x, 510)), np.float32(np.mod(y, 510))
    return cv2.remap(cloth(), x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)


class Burst:
    """Water that something throws up as it strikes: thousands of fine drops that share gusts. Drops that one can count
    look like cotton, and fingers of water like glass."""

    def __init__(self, begins: float, x: float, y: float, hard: float, wide: float, long: float, seed: int) -> None:
        self.begins, self.x, self.y, self.hard, self.wide = begins, x, y, hard, wide
        random = np.random.default_rng(int(begins * 1000) + seed)
        count = int(15000 * hard * min(wide / 50, 1.3) ** 1.6)
        self.round = random.random(count) * 2 * np.pi
        self.luck = random.uniform(0, 9)
        # It is thrown up higher in some places than in others.
        q, s = self.round, self.luck
        lobes = 0.42 + 0.30 * np.sin(q * 2 + s) + 0.26 * np.sin(q * 5 - s * 2)
        lobes = lobes + 0.22 * np.sin(q * 11 + s * 3) + 0.14 * np.sin(q * 23 - s)
        lobes = np.clip(lobes * 0.8 + 0.14, 0.16, 1.1)
        high = (26 + 128 * hard) * lobes * random.random(count) ** 1.15
        self.born = long * random.random(count) ** 1.6 + 0.05 * np.sin(q * 3 + s) + 0.05
        self.up = np.sqrt(2 * GRAVITY * high)
        self.out = (16 + 54 * hard) * random.uniform(0.2, 1.1, count) * (0.5 + lobes)
        self.off = random.normal(0, 0.085, count)
        self.much = 0.62 * random.uniform(0.4, 1.0, count)
        self.scatter = random.standard_normal((count, 2))

    def spray(self, frame: Frame, age: float, near: np.ndarray, far: np.ndarray) -> None:
        """Adds its drops to those before the middle of the burst, and to those behind it."""
        time, flies = age - self.born, 2 * self.up / GRAVITY
        some = (time > 0) & (time < flies)
        if not some.any():
            return
        t, q, up = time[some], self.round[some], self.up[some]
        scatter = self.scatter[some]
        out = self.wide * (1 + self.off[some]) + self.out[some] * t * (1 - 0.25 * t)
        high = up * t - 0.5 * GRAVITY * t * t
        gust_x = 9 * t * np.sin(high * 0.045 + q * 7 + self.luck)
        gust_y = 9 * t * np.cos(high * 0.06 + q * 5 - self.luck)
        x0, y0 = frame.pixel(self.x, self.y)
        x = x0 + frame.fine * (out * np.cos(q) + gust_x + scatter[:, 0] * (1.5 + 8 * t))
        y = y0 + frame.fine * (out * FLAT * np.sin(q) - high + gust_y * 0.5 + scatter[:, 1] * (1.5 + 6 * t))
        much = self.much[some] * (1 - eased((t / flies[some] - 0.45) / 0.55)) * min(1.0, 0.45 + self.hard * 0.75)
        nearer = np.sin(q) > -0.12
        for onto, side in ((near, nearer), (far, ~nearer)):
            splat(onto, x[side], y[side], much[side])

    def foam(self, frame: Frame, age: float, foam: np.ndarray) -> None:
        """Torn rings that run out and thin away, and what is left inside of them."""
        x0, y0 = frame.pixel(self.x, self.y)
        reach = (self.wide + 260 * self.hard + 60) * frame.fine * 1.25
        left, right = int(max(x0 - reach, 0)), int(min(x0 + reach, frame.width))
        top, bottom = int(max(y0 - reach * 0.34, 0)), int(min(y0 + reach * 0.34, frame.height))
        if right <= left or bottom <= top:
            return
        rows, columns = np.mgrid[top:bottom, left:right].astype(np.float32)
        x, y = (columns - x0) / frame.fine, (rows - y0) / frame.fine / FLAT
        fine = torn(x * 1.1 + self.luck * 40, y * 1.1 + age * 9)
        wide = torn(x * 0.34 - age * 5 + self.luck * 17, y * 0.34)
        far = np.hypot(x, y) * (1 + 0.045 * wide)
        out = np.zeros_like(far)
        for late, reach, strong in ((0, 1.0, 1.0), (0.30, 0.66, 0.75), (0.66, 0.40, 0.55)):
            since = age - late
            if since > 0:
                ring = self.wide * 0.9 + (60 + 200 * self.hard) * reach * (1 - np.exp(-since / 1.05))
                lace = eased((fine * 0.55 + wide * 0.45 + 0.55 - 0.75 * since) / 0.9)
                shape = np.exp(-(((far - ring) / (3.5 + 9 * since + 7 * self.hard)) ** 2))
                out += strong * shape * lace * np.clip(1 - since / 2.5, 0, 1) ** 1.2 * min(since * 8, 1)
        inside = eased((self.wide * 0.95 + 80 * self.hard * (1 - np.exp(-age / 0.5)) - far) / 34)
        lace = eased((fine * 0.75 + wide * 0.3 + 0.25 - 0.85 * age) / 0.8)
        fades = eased(age / 0.12) * (1 - eased((age - 0.5) / 1.5))
        out += 0.55 * self.hard**0.5 * inside * lace * fades
        spot = np.s_[top:bottom, left:right]
        foam[spot] = np.maximum(foam[spot], out)

    def veil(self, frame: Frame, age: float) -> np.ndarray:
        """Thin mist that hangs over it for a while."""
        rows, columns = np.mgrid[0 : frame.height : 4, 0 : frame.width : 4].astype(np.float32)
        x0, y0 = frame.pixel(self.x, self.y)
        high = (30 + 95 * self.hard * (1 - np.exp(-age / 0.8))) * frame.fine
        wide = self.wide * (1.1 + 0.6 * age) * frame.fine
        far = ((columns - x0) / wide) ** 2 + ((rows - y0 + high * 0.45) / high) ** 2
        much = np.exp(-far * 1.6) * 0.20 * self.hard * eased(age / 0.35) * (1 - eased((age - 0.6) / 2.4))
        return cv2.resize(much.astype(np.float32), frame.size, interpolation=cv2.INTER_LINEAR)


def splat(onto: np.ndarray, x: np.ndarray, y: np.ndarray, much: np.ndarray) -> None:
    """Lays drops down, each on the four pixels around it."""
    height, width = onto.shape
    x, y = x - 0.5, y - 0.5
    left, top = np.floor(x).astype(int), np.floor(y).astype(int)
    inside = (left >= 0) & (top >= 0) & (left < width - 1) & (top < height - 1)
    fx, fy, much = (x - np.floor(x))[inside], (y - np.floor(y))[inside], much[inside]
    left, top = left[inside], top[inside]
    for right, down, share in (
        (0, 0, (1 - fx) * (1 - fy)),
        (1, 0, fx * (1 - fy)),
        (0, 1, (1 - fx) * fy),
        (1, 1, fx * fy),
    ):
        at = (top + down) * width + left + right
        onto += np.bincount(at, much * share, height * width).reshape(onto.shape).astype(np.float32)


class Surf:
    def __init__(self, frame: Frame, bursts: list[tuple[float, ...]], seed: int) -> None:
        """`bursts`: the second, x and y, how hard and how wide something strikes, and for how long it throws up
        water."""
        self.frame = frame
        self.bursts = [Burst(*burst, seed) for burst in bursts]

    def over(self, picture: np.ndarray, time: float) -> np.ndarray:
        """The picture with the surf of this moment on it. What stands there hides the far side of it, or stone would
        look like glass."""
        now = [(burst, time - burst.begins) for burst in self.bursts if 0 < time - burst.begins < FOAM_LASTS]
        if not now:
            return picture
        frame, free = self.frame, 1 - picture[..., 3]
        near, far, foam, veil = (np.zeros(frame.shape, np.float32) for _ in range(4))
        for burst, age in now:
            burst.spray(frame, age, near, far)
            burst.foam(frame, age, foam)
            veil += burst.veil(frame, age)

        def dense(drops: np.ndarray) -> np.ndarray:
            much = blur(drops, 0.62) * 0.62 + blur(drops, 2.1) * 0.85 + blur(drops, 6) * 0.35
            return 1 - np.exp(-much)

        water = 1 - (1 - dense(far) * free * 0.85) * (1 - dense(near) * 0.88)
        foam, veil = np.clip(foam, 0, 1) * 0.62 * free, np.clip(veil, 0, 0.30) * (0.45 + 0.55 * free)
        cover = 1 - (1 - water) * (1 - foam) * (1 - veil)
        white = np.clip((water * 1.0 + foam * 0.85) / np.maximum(cover, 1e-3), 0, 1)
        body = np.maximum(np.clip(water * 1.15, 0, 1), foam)
        lit, dark = np.float32([0.865, 0.830, 0.735]), np.float32([0.545, 0.480, 0.360])
        colour = dark + (lit - dark) * np.clip(white * (0.35 + 0.65 * body), 0, 1)[..., None]
        cover = np.clip(cover, 0, 0.95)[..., None].astype(np.float32)
        out = [picture[..., :3] * (1 - cover) + colour * cover, picture[..., 3:] * (1 - cover) + cover]
        return np.concatenate(out, 2).astype(np.float32)


# ---- The white line along what stands in the sea


def on_water(line: Callable, x: np.ndarray) -> np.ndarray:
    """A line on the water, which is never quite straight."""
    return line(x) + 2.5 * np.sin(x / 19) + 1.6 * np.sin(x / 7 + 1)


class Foam:
    """Its ripples are as wide on every frame as they are in the films."""

    def __init__(self, frame: Frame) -> None:
        self.frame = frame
        self.wide = frame.scale / FILM_SCALE

    @cached_property
    def ripples(self) -> list[np.ndarray]:
        random = np.random.default_rng(61)
        return [
            np.convolve(random.random(3840), np.hanning(wide) / np.hanning(wide).sum(), "same").astype(np.float32)
            for wide in (13, 31, 74, 150)
        ]

    def broken(self, number: int, time: float, speed: float) -> np.ndarray:
        ripples = self.ripples[number]
        at = (np.arange(self.frame.width) * FILM_SCALE / self.frame.scale + time * speed) % (len(ripples) - 1)
        values = np.interp(at, np.arange(len(ripples)), ripples)
        return np.clip((values - ripples.mean()) / (2.2 * ripples.std()) + 0.5, 0, 1).astype(np.float32)

    def over(
        self, picture: np.ndarray, of: np.ndarray, line: Callable, reach: tuple[float, float], much: float, time: float
    ) -> np.ndarray:
        """White water on a picture along the line in which something (`of`) stands: torn, never one line, with ripples
        that run out before it."""
        if much < 0.02:
            return picture
        frame, x = self.frame, self.frame.x[0]
        y = on_water(line, x)
        row = np.clip((frame.top + frame.fine * y).astype(int) - 4, 0, frame.height - 1)

        def odd(size: int) -> int:
            return round(size * self.wide / 2) * 2 + 1

        there = (of[row, np.arange(frame.width), 3] > 0.4) * ((x > reach[0]) & (x < reach[1]))
        there = np.convolve(there, np.ones(odd(24)) / odd(24), "same")
        near = np.convolve(there, np.hanning(odd(60)) / np.hanning(odd(60)).sum(), "same")
        far = frame.y - y[None]
        n0, n1, n2, n3 = (self.broken(i, time, speed) for i, speed in enumerate((5, -9, 6, -4)))
        edge = np.exp(-(((far - 1.6 * (n1 - 0.5)) / (0.9 + 1.9 * n1)) ** 2))
        edge = edge * (0.10 + 0.74 * eased((n1 * 0.6 + n0 * 0.4 - 0.40) / 0.32))

        def ring(at: float, wide: float, noise: np.ndarray, high: float) -> np.ndarray:
            return np.exp(-(((far - at - 3.4 * (n3 - 0.5)) / wide) ** 2)) * eased((noise - 0.52) / 0.24) * high

        rings = ring(8, 1.3, n1, 0.30) + ring(16, 1.4, n2, 0.22) + ring(27, 1.5, n1 * 0.5 + n2 * 0.5, 0.13)
        calm = 0.10 * np.exp(-np.maximum(far, 0) / 9) * (far > -1)
        cover = np.clip(edge * there + near * (rings + calm), 0, 0.85) * much
        cover = blur(cover.astype(np.float32), 0.55 * self.wide)[..., None]
        colour = np.float32([0.86, 0.83, 0.73]) * (1 - cover) + np.float32([0.92, 0.90, 0.83]) * cover
        return picture * (1 - cover) + np.concatenate([colour * cover, cover], 2)
