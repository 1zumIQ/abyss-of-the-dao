"""Lays all weapons of the duel on one sheet, and their reliefs on a second.

    uv run python -m duel.sheet

They go to `.daoyuan/world-map/duel` as `arms.png` and `relief.png`. `ARMS` in `src/ui/art/duel.ts` says where each
lies. Nano Banana painted them over what `duel/guides.py` had shown it, so each lies on its painting where it lay on the
guide.
"""

from functools import cache

import cv2
import numpy as np

from chest.cels import lifted as keyed
from duel.arms import FINE, HIGH, SHEET, Arm, lifted
from duel.forge import forged
from duel.guides import LARGE, PLACES
from kit.paths import MADE, original
from kit.pictures import LUMA, blur, bytes_of, eased, read


@cache
def painting(kind: str) -> np.ndarray:
    """The painted weapons of one side without the magenta."""
    return np.float32(keyed(read(original(f"duel/{kind}.avif"))))


def painted(kind: str, name: str) -> np.ndarray:
    """A weapon as it was painted, as large as its cell: its colours times the cover, and the cover."""
    left, top = PLACES[kind][name]
    wide, high = SHEET["cells"][name][2:]
    piece = painting(kind)[top : top + round(high * LARGE / FINE), left : left + round(wide * LARGE / FINE)]
    piece = np.dstack([piece[..., :3] * piece[..., 3:], piece[..., 3]])
    # The painter leaves a breath of light in the magenta around small things.
    piece *= eased(piece[..., 3:], 0.25, 0.6)
    return cv2.resize(piece, (wide, high), interpolation=cv2.INTER_AREA)


def finished(kind: str, name: str) -> Arm:
    was = lifted(name) if kind == "steel" else forged(name)
    piece = painted(kind, name)
    cover = piece[..., 3]
    near = blur(cover, 1.8)[..., None]
    paint = np.where(cover[..., None] > 0.97, piece[..., :3], blur(piece[..., :3], 1.8) / np.maximum(near, 1e-3))
    if kind == "steel":
        # On the map it has the broad tones that it has there, or one would see it change as it stirs.
        def broad(picture: np.ndarray, on: np.ndarray) -> np.ndarray:
            return blur(picture * on[..., None], 0.8 * FINE) / np.maximum(blur(on, 0.8 * FINE)[..., None], 1e-3)

        paint = paint + 0.8 * (broad(was.paint, was.cover) - broad(paint, cover))
    light = paint @ LUMA
    worked = np.clip((light - blur(light, 2.5)) * 1.8, -0.12, 0.12) * eased(was.relief, 0.1, 0.4)
    relief = blur(was.relief, 0.8) * (1 + worked)
    # Where the brush went a little beyond the old outline it has an edge as thin as a blade.
    return Arm(np.clip(paint, 0, 1), cover, np.maximum(relief, 0.07 * eased(cover, 0.4, 0.9)) * eased(cover, 0.1, 0.5))


def laid(arms: dict[str, Arm]) -> tuple[np.ndarray, np.ndarray]:
    wide, high = SHEET["size"]
    paint, relief = np.zeros((high, wide, 4), np.float32), np.zeros((high, wide), np.float32)
    for name, arm in arms.items():
        left, top, across, down = SHEET["cells"][name]
        box = np.s_[top : top + down, left : left + across]
        paint[box] = np.dstack([arm.paint, arm.cover])
        # The root keeps the thin edge of a blade apart from the ground around it.
        relief[box] = np.sqrt(np.clip(arm.relief / HIGH, 0, 1))
    return paint, relief


if __name__ == "__main__":
    paint, relief = laid({name: finished(kind, name) for kind, places in PLACES.items() for name in places})
    folder = MADE / "duel"
    folder.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(folder / "arms.png"), bytes_of(paint))
    cv2.imwrite(str(folder / "relief.png"), bytes_of(relief))
    print("arms", *relief.shape[::-1])
