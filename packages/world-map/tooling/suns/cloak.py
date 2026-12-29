"""The cloak of the pilgrim: cloth that hangs from his shoulders by its own weight, in the hot wind of the sun that
he praises. It is worked out only for the clay figure, so that it swings late, bounces and settles as a heavy cloak
does.
"""

from typing import NamedTuple

import numpy as np
from numba import njit

from suns.clay import CLOAK, TUFT, Body, Mesh

COLUMNS, ROWS = 31, 24


class Cut(NamedTuple):
    """How long a cloak is, half its width at the collar and at the hem, and how deep the pleats are into which it is
    gathered at the collar. What falls in folds are these pleats, none like the next."""

    long: float
    collar: float
    hem: float
    deep: float


HIS = Cut(0.735, 0.178, 0.430, 0.016)
# Its weight, how fast its own movement dies, and how firmly the air takes it along.
GRAVITY, KEEPS, AIR = 5.4, 0.986, 2.4
# How strongly the wind blows out to both sides behind his back, as a share of itself.
PARTS = 2.2
# Beats of a drawn film in a second, and steps of the cloth in one of them.
BEATS, STEPS = 24, 8
# The tuft on the helmet: so many joints, and how long all of it is.
HAIRS, HAIR = 6, 0.105


def collar(body: Body, deep: float = HIS.deep) -> np.ndarray:
    """Where the cloak is held: from one shoulder up behind his neck and down to the other."""
    j = body.joints
    along = np.linspace(-1, 1, COLUMNS)[:, None]
    line = j["shoulderl"] * (1 - along) / 2 + j["shoulderr"] * (1 + along) / 2
    pleat = 0.72 * np.cos(np.pi * (3.1 * along + 0.22)) + 0.42 * np.cos(np.pi * (5.2 * along - 0.55)) * (
        1 - 0.6 * along
    )
    behind = -(0.044 + 0.006 * (1 - along**2) + deep * pleat * (1 - 0.95 * np.exp(-((along / 0.42) ** 2))))
    high = 0.018 + 0.046 * (1 - np.abs(along) ** 1.7)
    return line + along * body.chest[:, 0] * 0.042 + behind * body.chest[:, 1] + high * body.chest[:, 2]


def lengths(cut: Cut) -> tuple[np.ndarray, float]:
    """How far apart neighbours of each row are, and how far apart two rows."""
    down = np.linspace(0, 1, ROWS)
    half = cut.collar + (cut.hem - cut.collar) * down
    return 2 * half / (COLUMNS - 1), cut.long / (ROWS - 1)


@njit(cache=True)
def held(spots, a, b, rest, firm, fixed):
    """Brings two spots of the cloth back to their distance."""
    x, y, z = spots[b, 0] - spots[a, 0], spots[b, 1] - spots[a, 1], spots[b, 2] - spots[a, 2]
    far = np.sqrt(x * x + y * y + z * z) + 1e-9
    pull = firm * (far - rest) / far
    one, other = 0.0 if a < fixed else 1.0, 0.0 if b < fixed else 1.0
    both = one + other
    if both == 0:
        return
    one, other = one / both * pull, other / both * pull
    spots[a, 0] += x * one
    spots[a, 1] += y * one
    spots[a, 2] += z * one
    spots[b, 0] -= x * other
    spots[b, 1] -= y * other
    spots[b, 2] -= z * other


@njit(cache=True)
def moved(spots, before, pinned, solid, wide, high, blows, dt, columns, rows, gravity, keeps, air):
    """One step of the cloth. `blows` is the wind at each spot."""
    count = columns * rows
    fresh = np.empty_like(spots)
    for i in range(count):
        row, column = i // columns, i % columns
        # The air pushes where the cloth stands across it.
        left, right = i - (1 if column else 0), i + (1 if column < columns - 1 else 0)
        above, below = i - (columns if row else 0), i + (columns if row < rows - 1 else 0)
        ux, uy, uz = (
            spots[right, 0] - spots[left, 0],
            spots[right, 1] - spots[left, 1],
            spots[right, 2] - spots[left, 2],
        )
        vx, vy, vz = (
            spots[below, 0] - spots[above, 0],
            spots[below, 1] - spots[above, 1],
            spots[below, 2] - spots[above, 2],
        )
        nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
        size = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-9
        nx, ny, nz = nx / size, ny / size, nz / size
        sx, sy, sz = (
            (spots[i, 0] - before[i, 0]) / dt,
            (spots[i, 1] - before[i, 1]) / dt,
            (spots[i, 2] - before[i, 2]) / dt,
        )
        push = air * ((blows[i, 0] - sx) * nx + (blows[i, 1] - sy) * ny + (blows[i, 2] - sz) * nz)
        fresh[i, 0] = spots[i, 0] + (spots[i, 0] - before[i, 0]) * keeps + push * nx * dt * dt
        fresh[i, 1] = spots[i, 1] + (spots[i, 1] - before[i, 1]) * keeps + push * ny * dt * dt
        fresh[i, 2] = spots[i, 2] + (spots[i, 2] - before[i, 2]) * keeps + (push * nz - gravity) * dt * dt
    before[:] = spots
    spots[:] = fresh
    spots[:columns] = pinned
    for _ in range(14):
        for row in range(rows):
            for part in range(2):
                for column in range(part, columns - 1, 2):
                    i = row * columns + column
                    held(spots, i, i + 1, wide[row], 0.9, columns)
        for part in range(2):
            for row in range(part, rows - 1, 2):
                for column in range(columns):
                    i = row * columns + column
                    held(spots, i, i + columns, high, 0.95, columns)
        for row in range(rows - 1):
            slant = np.sqrt(high * high + wide[row] * wide[row])
            for column in range(columns - 1):
                i = row * columns + column
                held(spots, i, i + columns + 1, slant, 0.35, columns)
                held(spots, i + 1, i + columns, slant, 0.35, columns)
        # It is heavy cloth: along its folds it hangs straight, and across them it bends in rounds.
        for row in range(rows - 2):
            for column in range(columns):
                i = row * columns + column
                held(spots, i, i + 2 * columns, 2 * high, 0.22, columns)
        for row in range(1, rows):
            for column in range(columns - 2):
                i = row * columns + column
                held(spots, i, i + 2, 2 * wide[row] * 0.92, 0.20, columns)
        for i in range(columns, count):
            for s in range(solid.shape[0]):
                ax, ay, az, bx, by, bz, first, second = solid[s]
                lx, ly, lz = bx - ax, by - ay, bz - az
                size = lx * lx + ly * ly + lz * lz
                share = (
                    0.0
                    if size < 1e-9
                    else ((spots[i, 0] - ax) * lx + (spots[i, 1] - ay) * ly + (spots[i, 2] - az) * lz) / size
                )
                share = min(1.0, max(0.0, share))
                x, y, z = spots[i, 0] - ax - lx * share, spots[i, 1] - ay - ly * share, spots[i, 2] - az - lz * share
                far, thick = np.sqrt(x * x + y * y + z * z) + 1e-9, first + (second - first) * share + 0.007
                if far < thick:
                    out = thick / far - 1
                    spots[i, 0] += x * out
                    spots[i, 1] += y * out
                    spots[i, 2] += z * out
            if spots[i, 2] < 0.008:
                spots[i, 2] = 0.008
                # What lies on the rock stays there.
                before[i, 0] += (spots[i, 0] - before[i, 0]) * 0.6
                before[i, 1] += (spots[i, 1] - before[i, 1]) * 0.6


class Cloak:
    """The cloak and the tuft as they hang on him, from one step of a movement to the next."""

    def __init__(self, body: Body, cut: Cut = HIS) -> None:
        self.cut = cut
        self.wide, self.high = lengths(cut)
        top = collar(body, cut.deep)
        down = np.arange(ROWS)[:, None, None] * self.high
        spread = np.linspace(-1, 1, COLUMNS)[None, :, None] * (np.arange(ROWS) / (ROWS - 1))[:, None, None] * 0.05
        flat = body.chest * np.array([1.0, 1.0, 0])
        self.spots = (
            top[None] - down * np.array([0, 0, 1.0]) + spread * flat[:, 0] - np.minimum(down, 0.2) * 0.4 * flat[:, 1]
        ).reshape(-1, 3)
        self.before = self.spots.copy()
        self.tuft = body.joints["crown"] - np.arange(HAIRS)[:, None] * np.array([0, 0.004, HAIR / HAIRS])
        self.tuft_before = self.tuft.copy()

    def step(self, body: Body, head_back: np.ndarray, wind: np.ndarray, beat: float, round_: float) -> None:
        """On to the next beat. The wind comes in waves that run down the cloak, `round_` beats long."""
        dt = 1 / BEATS / STEPS
        top = collar(body, self.cut.deep)
        first = self.spots[:COLUMNS].copy()
        row, column = (
            (np.arange(COLUMNS * ROWS) // COLUMNS) / (ROWS - 1),
            (np.arange(COLUMNS * ROWS) % COLUMNS) / (COLUMNS - 1) - 0.5,
        )
        across = np.cross(wind, [0, 0, 1.0])
        for step in range(STEPS):
            turn = 2 * np.pi * (beat + step / STEPS) / round_
            gust = (
                0.80
                + 0.62 * np.sin(turn - 2.9 * row + 1.3 * column)
                + 0.42 * np.sin(2 * turn - 5.0 * row - 2.6 * column + 1.3)
            )
            sway = 0.72 * np.sin(turn - 3.6 * row + 0.8) + 0.46 * np.sin(2 * turn - 5.6 * row + 2.6 * column)
            lift = 0.26 * np.sin(2 * turn - 3.2 * row + 3.4 * column)
            # Behind him it parts to both sides and holds the cloak open.
            blows = (
                gust[:, None] * wind + (sway - PARTS * column)[:, None] * across + lift[:, None] * np.array([0, 0, 1.0])
            )
            pinned = first + (top - first) * (step + 1) / STEPS
            moved(
                self.spots,
                self.before,
                pinned,
                body.solid,
                self.wide,
                self.high,
                blows,
                dt,
                COLUMNS,
                ROWS,
                GRAVITY,
                KEEPS,
                AIR,
            )
            self._hair(body, head_back, wind * (0.8 + 0.4 * np.sin(turn)), dt)

    def even(self) -> None:
        """Lets both halves hang alike."""
        for spots in (self.spots, self.before):
            rows = spots.reshape(ROWS, COLUMNS, 3)
            rows[:] = (rows + rows[:, ::-1] * [-1, 1, 1]) / 2

    def _hair(self, body: Body, back: np.ndarray, wind: np.ndarray, dt: float) -> None:
        """The tuft stands up a little from the crown and falls over backwards."""
        spots, part = self.tuft, HAIR / (HAIRS - 1)
        speed = (spots - self.tuft_before) * 0.97
        self.tuft_before = spots.copy()
        spots = spots + speed + (np.array([0, 0, -2.6]) + 1.6 * wind) * dt * dt
        for _ in range(10):
            spots[0] = body.joints["crown"] + body.chest[:, 2] * 0.004
            spots[1] = spots[0] + part * back
            for i in range(1, HAIRS - 1):
                line = spots[i + 1] - spots[i]
                far = np.linalg.norm(line) + 1e-9
                spots[i + 1] = spots[i] + line * (part / far)
                # It springs back towards the way in which it is tied.
                straight = spots[i] + (spots[i] - spots[i - 1])
                spots[i + 1] += (straight - spots[i + 1]) * 0.05
        for i in range(1, HAIRS):
            away = spots[i] - body.joints["skull"]
            far = np.linalg.norm(away)
            if far < 0.07:
                spots[i] = body.joints["skull"] + away * 0.07 / far
        self.tuft = spots

    def mesh(self, spots: np.ndarray | None = None) -> Mesh:
        spots = self.spots if spots is None else spots
        faces = []
        for row in range(ROWS - 1):
            for column in range(COLUMNS - 1):
                i = row * COLUMNS + column
                faces += [(i, i + 1, i + COLUMNS), (i + 1, i + COLUMNS + 1, i + COLUMNS)]
        across, down = np.meshgrid(np.linspace(-1, 1, COLUMNS), np.linspace(0, 1, ROWS))
        return Mesh(
            spots.copy(),
            np.array(faces),
            np.full(len(faces), CLOAK),
            np.stack([across.ravel(), down.ravel()], 1),
            np.zeros(len(faces), int),
        )


__all__ = ["BEATS", "TUFT", "Cloak"]
