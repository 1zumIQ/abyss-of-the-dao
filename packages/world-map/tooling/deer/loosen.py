"""Says when each clod of the ground comes loose, how it lies until then, and what pushes it. After `clods.py`.

    uv run packages/world-map/tooling/deer/deer.py loosen

The land over its back is lifted from below, leans to both sides of the line of that, and comes loose from the head
towards the tail. Then the leg breaks through the coast, which goes down into the sea piece by piece. Writes `loose.pkl`
for `physics.py`, and `starts.npy`: from which second on the film holds a clod, for until then the map shows its own
land.
"""

import json
import pickle

import cv2
import numpy as np
from body import Body
from clods import Clod, kept_clods
from motion import Motion
from physics import RATE
from space import AWAY, COS, FRAMES_A_SECOND, MADE, NORTH, UNIT, WEST, on, standing_at, through, track
from surroundings import FOOT, known

# The leg breaks through the coast here, and the slabs around it go down one after the other.
FOOT_LANDS = (1560, 1345)
GROUND_OF_LEG = through([(1300, 1310), (1480, 1420), (1720, 1470)])
# So many units of space in the square of a second. It falls slowly, for it is as large as a country.
GRAVITY = 3.9
# Seconds in which a clod is lifted and leans before it comes loose: one of the forest, and a slab of the coast.
LEANS_FOREST, LEANS_COAST = 0.95, 0.40
KINDS = 8


# ---- What pushes: the pieces of the deer, as shells that move as it does


def leaning(ground, x, y):
    """The ground line of a spot of something that leans back as steeply as a mountain."""
    return ground(x) - 0.30 * (ground(x) - y)


def shell(name: str, ground) -> tuple[np.ndarray, np.ndarray]:
    """A flat piece as a thick sheet of rock: its spots in space and its triangles."""
    step, behind, thick = 30.0, -0.75, 2.3
    left, top, width, height = json.loads((MADE / "pieces.json").read_text())[name]
    cover = cv2.imread(str(MADE / f"pieces/{name}.png"), cv2.IMREAD_UNCHANGED)[..., 3]
    x, y = np.meshgrid(np.arange(left + step / 2, left + width, step), np.arange(top + step / 2, top + height, step))
    soft = cv2.GaussianBlur(cover, (0, 0), 3)
    there = cv2.remap(soft, np.float32((x - left) * 2), np.float32((y - top) * 2), cv2.INTER_LINEAR) > 110
    number = np.full(there.shape, -1)
    number[there] = np.arange(there.sum())
    x, y = x[there], y[there]
    front = standing_at(x, y, leaning(ground, x, y)) + AWAY * behind
    triangles = []
    for i in range(there.shape[0] - 1):
        for j in range(there.shape[1] - 1):
            a, b, c, d = number[i, j], number[i, j + 1], number[i + 1, j + 1], number[i + 1, j]
            if min(a, b, c, d) >= 0:
                triangles += [(a, b, c), (a, c, d)]
    triangles = np.array(triangles)
    return np.vstack([front, front + AWAY * thick]), np.vstack([triangles[:, ::-1], triangles + len(front)])


def rigid(placed: np.ndarray, middle, ground) -> np.ndarray:
    """Where a flat piece is in space and how it is turned (w, x, y, z) if it is carried like this on the canvas. What
    pushes cannot grow, so a piece that does stands so much farther to the east."""
    turn, size = np.arctan2(placed[1, 0], placed[0, 0]), np.linalg.det(placed[:2, :2])
    x, y = on(placed, middle)
    if abs(size - 1) > 0.01:
        x -= 120 * (1 - size)
    return np.r_[standing_at(x, y, leaning(ground, *middle)), np.cos(turn / 2), 0, np.sin(turn / 2), 0]


def pushing_piece(name: str, ground, ways: list[np.ndarray]) -> dict:
    left, top, width, height = json.loads((MADE / "pieces.json").read_text())[name]
    middle = left + width / 2, top + height / 2
    spots, triangles = shell(name, ground)
    return {
        "spots": spots - standing_at(*middle, leaning(ground, *middle)),
        "triangles": triangles,
        "way": np.array([rigid(way, middle, ground) for way in ways]),
    }


def quaternion(turn: np.ndarray) -> np.ndarray:
    w = np.sqrt(max(0, 1 + turn[0, 0] + turn[1, 1] + turn[2, 2])) / 2
    twice = max(2 * np.sqrt(max(1e-9, 1 + turn[0, 0] + turn[1, 1] + turn[2, 2])), 1e-6)
    out = np.array([w, *((turn[a, b] - turn[b, a]) / twice for a, b in ((2, 1), (0, 2), (1, 0)))])
    return out * np.sign(out[0] or 1)


def pushing_trunk(body: Body, ways: list[np.ndarray], stands: np.ndarray, west: float, east: float) -> dict:
    """A stretch of the trunk, which is as good as rigid."""
    net = body.net("trunk", 36)
    some = np.intersect1d(np.nonzero((net.x >= west) & (net.x <= east))[0], np.unique(net.triangles))
    number = -np.ones(len(net.x), int)
    number[some] = np.arange(len(some))
    triangles = number[net.triangles]
    triangles = triangles[(triangles >= 0).all(1)]
    spots = stands[some] - stands[some].mean(0)
    way = []
    for places in ways:
        middle = places[some].mean(0)
        # The turn that lays its spots best on where they are now.
        u, _, v = np.linalg.svd(spots.T @ (places[some] - middle))
        side = np.sign(np.linalg.det(v.T @ u.T))
        way.append(np.r_[middle, quaternion(v.T @ np.diag([1, 1, side]) @ u.T)])
    return {
        "spots": np.vstack([spots - AWAY * 0.75, spots + AWAY * 1.6]),
        "triangles": np.vstack([triangles[:, ::-1], triangles + len(some)]),
        "way": np.array(way),
    }


def what_pushes() -> list[dict]:
    body = Body()
    motion = Motion(body)
    count = round(known()["scenes"]["rise"] * RATE) + 1
    poses = [motion.pose("rise", k * FRAMES_A_SECOND / RATE) for k in range(count)]
    heads, legs = [pose.head for pose in poses], [body.leg(pose) for pose in poses]
    # The trunk in three stretches, each a little under the next.
    stands = body.trunk_in_space(36)
    ways = [body.bent(stands, pose.trunk) for pose in poses]
    return [
        pushing_piece("head", FOOT["body"], heads),
        pushing_piece("crown", FOOT["body"], heads),
        pushing_piece("thigh", GROUND_OF_LEG, [thigh for thigh, _ in legs]),
        pushing_piece("shin", GROUND_OF_LEG, [shin for _, shin in legs]),
        *(pushing_trunk(body, ways, stands, west, east) for west, east in ((90, 420), (400, 760), (740, 1470))),
    ]


# ---- The clods


class Ground:
    def __init__(self, clods: list[Clod]) -> None:
        self.clods = clods
        self.times = np.arange(round(known()["scenes"]["rise"] * RATE) + 1) / RATE
        self.at = np.array([clod.at for clod in clods])
        self.size = np.sqrt([clod.area for clod in clods])
        self.of_coast = np.array([clod.of_coast for clod in clods])
        # How far south of the line lies each, along which the body comes out of the ground.
        self.off = self.at[:, 1] - FOOT["body"](self.at[:, 0])
        self.far = np.hypot(self.at[:, 0] - FOOT_LANDS[0], (self.at[:, 1] - FOOT_LANDS[1]) * 1.35)
        self.random = np.random.default_rng(3)
        self.loose = self.comes_loose()
        self.leans = np.where(self.of_coast, LEANS_COAST, LEANS_FOREST)

    def comes_loose(self) -> np.ndarray:
        """The second in which each does."""
        x, count, normal = self.at[:, 0], len(self.clods), self.random.normal
        by_back = through(
            [
                *((130, 4.0), (400, 3.45), (600, 3.10), (800, 2.75), (1000, 2.10), (1100, 1.86), (1230, 1.72)),
                *((1400, 1.88), (1560, 2.3)),
            ]
        )
        forest = by_back(x) + 0.17 * np.abs(self.off + 20) / 100 + normal(0, 0.06, count)
        # The muzzle comes up through the coast first.
        by_muzzle = through([(1240, 1.9), (1330, 2.15), (1450, 2.5), (1560, 2.75), (1690, 3.05)])
        early = by_muzzle(x) + 0.30 * np.abs(self.off + 6) / 60 + normal(0, 0.05, count)
        by_foot = 3.92 + self.far / 560 + normal(0, 0.07, count)
        coast = np.where((np.abs(self.off + 6) < 66) & (x < 1700), early, by_foot)
        return np.where(self.of_coast, coast, forest)

    def swollen(self, x: float, y: float) -> np.ndarray:
        """How high the map itself lifts the land there, in space."""
        lift = np.zeros(len(self.times))
        for swell in known()["swells"]["rise"]:
            high = track(self.times, [(time, value / UNIT) for time, value in swell["high"]])
            east = (np.interp(self.times, *np.array(swell["east"], float).T) - WEST) / UNIT
            wide, deep = (reach / UNIT for reach in swell["reach"])
            south = (NORTH - swell["north"]) / UNIT
            lift = lift + high * np.exp(-(((x - east) / wide) ** 2) - ((y - south) / deep) ** 2)
        return lift / 100 / COS

    def heaved(self, i: int) -> np.ndarray:
        """How it lies before it comes loose, in every frame: lifted with the land, more the nearer it is to the line of
        the back, and leaning away from that."""
        times, coast = self.times, self.of_coast[i]
        near = 0.55 if coast else np.exp(-(((self.off[i] + 35) / 85) ** 2))
        share = np.clip((times - (self.loose[i] - self.leans[i])) / self.leans[i], 0, 1)
        share = share * share * (1.6 - 0.6 * share)
        own = np.random.default_rng(50 + i)
        lifted = share * (0.10 + 0.42 * near) * own.uniform(0.75, 1.25) * (0.10 if coast else 1)
        high = self.swollen(*self.at[i]) + lifted + 0.012 * share * np.sin(times * 70 + i)
        side, less = (-1.0 if self.off[i] > -35 else 1.0), (0.35 if coast else 1.0)
        about_east = share * near * np.radians(side * own.uniform(7, 17)) * (0 if coast else 1)
        about_east = about_east + share * np.radians(own.normal(0, 3.4)) * less
        about_north = share * np.radians(own.normal(0, 5.5)) * less
        turn = [
            np.cos(about_east / 2) * np.cos(about_north / 2),
            np.sin(about_east / 2),
            np.sin(about_north / 2),
            0 * times,
        ]
        turn = np.stack(turn, 1)
        turn /= np.linalg.norm(turn, axis=1, keepdims=True)
        return np.concatenate([self.clods[i].place + np.stack([0 * times, 0 * times, high], 1), turn], 1)

    def slips(self, i: int) -> np.ndarray:
        """The coast far from the leg is not touched by anything. It leans over and slides under, as ice does."""
        own, since, way = np.random.default_rng(300 + i), np.maximum(self.times - self.loose[i], 0), self.heaved(i)
        deep = np.minimum(0.5 * own.uniform(1.7, 2.7) * since**2 * (1 - np.exp(-since / 0.35)), 14.0)
        lean = np.radians(own.uniform(15, 34)) * (1 - np.exp(-deep / 0.8))
        to_leg = np.arctan2(FOOT_LANDS[1] - self.at[i, 1], self.at[i, 0] - FOOT_LANDS[0]) + own.normal(0, 0.5)
        turn = [np.cos(lean / 2), np.sin(lean / 2) * -np.sin(to_leg), np.sin(lean / 2) * np.cos(to_leg), 0 * lean]
        falls = since > 0
        way[falls, 2] = way[~falls, 2][-1] - deep[falls]
        for axis, part in enumerate((np.cos(to_leg), np.sin(to_leg))):
            way[falls, axis] += (part * 0.35 * np.minimum(deep, 1.5))[falls]
        way[falls, 3:] = np.stack(turn, 1)[falls]
        return way

    def kinds(self) -> np.ndarray:
        """Neighbours are of different kinds, and only those of one kind push each other, or they would burst apart."""
        count = len(self.clods)
        kinds = np.full(count, -1)
        for i in np.argsort(-self.size):
            near = np.hypot(*(self.at[i] - self.at).T) < (self.size[i] + self.size) * 0.95
            used = {kinds[j] for j in range(count) if j != i and kinds[j] >= 0 and near[j]}
            any_kind = int(self.random.integers(KINDS))
            kinds[i] = next((kind for kind in range(KINDS) if kind not in used), any_kind)
        return kinds


if __name__ == "__main__":
    ground = Ground(kept_clods())
    np.save(MADE / "starts.npy", ground.loose - ground.leans)
    kinds = ground.kinds()
    alone = ground.of_coast & (ground.far > 215) & (ground.loose > 3.8)
    bodies = {
        i: {
            "hull": clod.hull,
            "way": ground.heaved(i),
            "free": int(np.clip(ground.loose[i], 0.6, 9) * RATE),
            "mass": float(max(clod.area / 1e4 * clod.thick * 60, 0.3)),
            "kind": int(kinds[i]),
            "turns_slower": 0.62 if clod.of_coast else 0.40,
        }
        for i, clod in enumerate(ground.clods)
        if not alone[i]
    }
    job = {"frames": len(ground.times), "gravity": GRAVITY, "bodies": bodies, "pushes": what_pushes()}
    job["given"] = {int(i): ground.slips(i) for i in np.nonzero(alone)[0]}
    (MADE / "loose.pkl").write_bytes(pickle.dumps(job))
    first, last = ground.loose.min(), ground.loose.max()
    print(f"{len(bodies)} are pushed and {alone.sum()} slip by themselves, from {first:.2f} to {last:.2f} s")
