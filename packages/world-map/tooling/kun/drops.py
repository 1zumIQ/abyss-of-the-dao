# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.5"]
# ///
"""Chooses the drops that the map draws by itself, sharp at every zoom, out of those that a bake has recorded.

    uv run packages/world-map/tooling/kun/drops.py breach|dive

A film would blur them. In the map each flies on a curve of its own (`SPRAY` in `render/shaders/film.ts`): thrown up,
and slowed by the air until it goes along with that. This finds the curve that ends where the simulated drop ended.
Writes drops.i16 with rows of whole numbers, as `dropsOf` in `render/reel.ts` reads them.
"""

import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
MADE = HERE.parents[3] / ".daoyuan/world-map/kun"
TILT = 0.51
RISE = (1 - TILT**2) ** 0.5
MOST = 16_000
# Places and speeds beyond this do not fit the 16 bits of a number.
FARTHEST = 5400
# How many steps make the unit of each number: place, speed at first, speed in the end, how much the air slows it, half
# its width, birth and end, and how bright it is.
STEPS = np.array([6, 6, 6, 6, 6, 6, 4096, 4096, 1800, 1800, 32767])


def smoothstep(x: np.ndarray) -> np.ndarray:
    t = np.clip(x, 0, 1)
    return t * t * (3 - 2 * t)


def on_picture(v: np.ndarray) -> np.ndarray:
    """From east, up and towards the viewer to east and up on the picture."""
    return np.stack([v[:, 0], v[:, 1] * RISE - v[:, 2] * TILT], 1)


def fly(place: np.ndarray, speed: np.ndarray, fine: np.ndarray, born: np.ndarray, gone: np.ndarray, settings: dict):
    """Lets the drops fly as the simulation does (`fly` in simulation/shaders/spray.metal), but for the wind that waves
    make. Gives where each ends, and the last moment that was looked at."""
    place, speed, time = place.copy(), speed.copy(), born.copy()
    gravity, falls, cell = settings["water"]["gravity"], settings["falls"], settings["tank"]["cell"]
    held = 0.25 + (7 - 0.25) * fine**3
    falling = 1 - 0.84 * smoothstep((fine - 0.45) / 0.55)
    wind = np.array(settings["spray"]["wind"][:3])
    step = 1 / 120
    flying = np.ones(len(place), bool)
    while (flying := flying & (time < gone - 1e-6)).any():
        later = smoothstep((time - falls["from"]) / (falls["to"] - falls["from"]))
        speed[flying, 1] -= ((gravity + (falls["gravity"] - gravity) * later) * falling * step)[flying]
        air = wind * smoothstep(np.maximum(place[:, 1], 0) / cell / 30)[:, None]
        slowed = air + (speed - air) * np.exp(-held * step)[:, None]
        speed[flying] = slowed[flying]
        place[flying] += (slowed * step)[flying]
        time += step
    return place, time.max()


def choose(drops: np.ndarray, crossing: list[float], settings: dict) -> np.ndarray:
    born, gone, place, speed, fine = drops[:, 0], drops[:, 1], drops[:, 2:5], drops[:, 5:8], drops[:, 8]
    end, last = fly(place, speed, fine, born, gone, settings)
    held = 0.25 + (7 - 0.25) * fine**3
    lives = np.minimum(gone, last) - born
    start, finish, first = on_picture(place), on_picture(end), on_picture(speed)
    run = (1 - np.exp(-held * lives)) / held
    drift = (finish - start - first * run[:, None]) / np.maximum(lives - run, 1e-4)[:, None]

    high = place[:, 1] + np.maximum(speed[:, 1], 0) ** 2 / 1100
    fits = np.abs(np.hstack([start + crossing, first, drift])).max(1) < FARTHEST
    seen = np.flatnonzero(fits & (lives > 0.22) & (high > 30))
    # Those that fly high and those that are large tell the most.
    chance = (0.25 + np.clip(high[seen] / 500, 0, 1)) * (1.15 - fine[seen])
    random = np.random.default_rng(3)
    chosen = random.choice(seen, min(MOST, len(seen)), replace=False, p=chance / chance.sum())
    chosen = chosen[np.argsort(born[chosen])]
    luck, fine = random.random((len(chosen), 3)), fine[chosen]
    width = (0.42 + 2.1 * luck[:, 0] ** 7) * (1.25 - 0.6 * fine)
    bright = np.clip((0.30 + 0.75 * luck[:, 1] ** 2.5) * (1.1 - 0.5 * fine), 0, 1)
    # Less than nothing where it flies behind the Kun.
    side = np.where((place[chosen, 2] + end[chosen, 2]) / 2 > 40, 1, -1)
    flight = [start[chosen] + crossing, first[chosen], drift[chosen], held[chosen]]
    return np.column_stack([*flight, width * side, born[chosen], gone[chosen], bright])


if __name__ == "__main__":
    name = sys.argv[1]
    common, own = (json.loads((HERE / f"{file}.json").read_text()) for file in ("common", name))
    crossing = json.loads((MADE / "leap.json").read_text())["films"][name]["crossing"]
    recorded = np.fromfile(MADE / name / "drops.f32", np.float32).reshape(-1, 9).astype(np.float64)
    rows = np.round(choose(recorded, crossing, {**common, "falls": own["falls"]}) * STEPS)
    assert np.abs(rows).max() < 32768, "A drop does not fit its numbers"
    rows.astype("<i2").tofile(MADE / name / "drops.i16")
    print(f"{len(rows)} of {len(recorded)} drops")
