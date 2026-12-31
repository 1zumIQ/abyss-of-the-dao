"""The maps of what moves in the windows of the map, for the programs of wonders that change them.

A map holds three squares one under the other, as in `render/shaders`: the flow (`STILL` stands still, red runs east,
green north, and the lower blue is the farther from the shore), how much mist hangs there, and how far leaves give way.
"""

from pathlib import Path

import numpy as np
from PIL import Image

from kit.facts import facts
from kit.paths import ART

SIDE, STILL = facts()["mapPixels"], 128
# The flow, the air and the leaves.
Layers = list[np.ndarray]


def grid(window: list[float], side: int = SIDE) -> tuple[np.ndarray, np.ndarray]:
    """East and north of the pixels of a window: its middle and half its width are given, in map units."""
    east, north, half = window
    y, x = np.mgrid[0:side, 0:side].astype(np.float32)
    return east - half + (x + 0.5) / side * 2 * half, north + half - (y + 0.5) / side * 2 * half


def published(name: str) -> np.ndarray:
    return np.asarray(Image.open(ART / f"motion/{name}.avif").convert("RGB"))


def before(name: str) -> Layers:
    """What a window has on the untouched land."""
    picture = published(name)
    return [picture[i * SIDE : (i + 1) * SIDE].astype(np.float32).copy() for i in range(3)]


def save(picture: np.ndarray, path: Path, **how) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.uint8(np.clip(picture + 0.5, 0, 255))).save(path, speed=4, **how)
    print(f"{path.parent.name}/{path.name}: {path.stat().st_size // 1024} KB")


def save_maps(maps: dict[str, Layers], folder: Path) -> None:
    for name, layers in maps.items():
        save(np.vstack(layers), folder / f"motion/{name}.avif", quality=74, subsampling="4:4:4")
