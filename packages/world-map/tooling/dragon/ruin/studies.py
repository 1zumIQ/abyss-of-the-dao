"""Recover the early windows, material sample and unrounded drawings of the ruin.

    uv run dragon/ruin/studies.py

Run after dragon/studies/body.py and the ruin. The trials follow the order in which the painters saw them: first
a clear skeleton, then its worn remains, then those remains with the grain removed. The five final windows and the
placements of the dunes belong to the ruin itself.
"""

import cv2
import numpy as np

from bury import underpainting
from design import without_grain
from dragon.skeleton import body
from dragon.studies.body import FOLDER, SCALE, save, study
from foreleg import heaps
from kit.joining import aligned, resized
from kit.paths import made, original
from kit.pictures import blur, bytes_of, eased, read
from stage import PLACED, RUIN, WINDOWS, on_stage, spot_of
from tail import underdrawing
from windows import ORDER

# The first close paintings showed slightly different pieces of the body.
FIRST = {
    "skull": WINDOWS["skull"],
    "ribs": (780, 360, 1290, 870),
    "neck": (1150, 580, 1680, 898),
    "bend": (600, 190, 1080, 478),
}


def window(name: str, picture: np.ndarray, corners: list | tuple) -> None:
    x0, y0, x1, y1 = corners
    part = picture[y0:y1, x0:x1]
    factor = 2400 / part.shape[1]
    save(name, cv2.resize(part, None, fx=factor, fy=factor, interpolation=cv2.INTER_CUBIC))


def first_mask(land: np.ndarray, design: np.ndarray) -> np.ndarray:
    """The first cut left much of the grain. Its ribs became the material guide for the final windows."""
    near = body(46)
    for x0, y0, x1, y1 in PLACED["design"]["beside"]:
        near[y0:y1, x0:x1] = True
    change = np.abs(blur(land, 1.5) - blur(design, 1.5)).max(2)
    lifted = blur(((change > 0.045) & near).astype(np.float32), 7)
    shape = eased((blur(body(8).astype(np.float32), 6) - 0.2) / 0.5)
    return np.maximum(eased((lifted - 0.10) / 0.30), shape) * eased(blur(near.astype(np.float32), 8) * 1.6 - 0.3)


def trials() -> None:
    joined = read(made(FOLDER / "joined.webp", "uv run dragon/studies/body.py")).astype(np.float32) / 255
    for name, corners in FIRST.items():
        window(f"fine-{name}", joined, [round(n * SCALE) for n in corners])

    land = on_stage(read(original("dragon/land.webp")).astype(np.float32) / 255)
    take = aligned(land, on_stage(RUIN.painting("design")), ~body(60))
    mask = first_mask(land, take)
    np.save(FOLDER / "first-mask.npy", mask)
    smooth = np.load(made(RUIN.made / "bones.npz", "uv run dragon/ruin/design.py"))["bones"]
    for name, picture, amount in (("rough", take, mask), ("smooth", without_grain(take), smooth)):
        # The rough windows were cut in the same pass. The smooth ones were cut from a saved painting.
        whole = land * (1 - amount[..., None]) + picture * amount[..., None]
        rounded = save(name, whole)
        guide = whole if name == "rough" else rounded
        for part in ORDER:
            window(f"{name}-{part}", guide, WINDOWS[part])

    ribs = resized(study("ribs")[200:2500, 200:2500], (1150, 1150))
    material = cv2.fastNlMeansDenoisingColored(bytes_of(ribs), None, 14, 14, 7, 21)
    save("material", material.astype(np.float32) / 255)


def drawings() -> None:
    whole, _ = underpainting()
    save("buried", whole.astype(np.float32) / 255)
    foreleg = read(made(RUIN.made / "foreleg.png", "uv run dragon/ruin/foreleg.py"))
    shape = foreleg[spot_of(WINDOWS["foreleg"])].shape[:2]
    np.save(FOLDER / "hand-mask.npy", blur(heaps(shape), 2.5))
    tail, _ = underdrawing(foreleg, bytes_of(RUIN.was))
    np.save(FOLDER / "tail.npy", tail)


if __name__ == "__main__":
    trials()
    drawings()
