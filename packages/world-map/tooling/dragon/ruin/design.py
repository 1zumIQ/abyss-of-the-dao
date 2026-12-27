"""Takes the bones out of the design of the ruin and lays them on the land, without the grain of the design.

    uv run dragon/ruin/design.py

GPT Image was shown the dragon while it was whole and drew what ages have left of it (`design`). It shifts what it
should keep, and leaves a grain of three to four pixels, which the next painter would take for a weave and paint as one.
So only bones and rubble are taken over, and smooth. Writes

  bones.npz           how much of each pixel of the stage is bone or rubble
  whole-before.webp   what the painter of `whole` is shown
"""

import cv2
import numpy as np

from dragon.skeleton import body
from kit.joining import aligned
from kit.paths import original
from kit.pictures import blur, bytes_of, eased, grey, read
from stage import PLACED, RUIN, on_stage


def without_grain(picture: np.ndarray) -> np.ndarray:
    calm = cv2.fastNlMeansDenoisingColored(bytes_of(picture), None, 9, 9, 5, 17)
    calm = blur(calm.astype(np.float32) / 255, 1.0)
    # What is left of the forms is found again by their edges.
    return cv2.bilateralFilter(bytes_of(calm), 9, 26, 4).astype(np.float32) / 255


def bones_of(design: np.ndarray, land: np.ndarray) -> np.ndarray:
    """What is paler than the land or quite another colour, close to where the whole dragon had its bones."""
    near = body(30)
    for x0, y0, x1, y1 in PLACED["design"]["beside"]:
        near[y0:y1, x0:x1] = True
    differs = np.abs(blur(land, 2.5) - blur(design, 2.5)).max(2)
    paler = grey(blur(design, 1.5)) - grey(blur(land, 1.5))
    found = np.maximum(eased((paler - 0.035) / 0.05), eased((differs - 0.09) / 0.06) * 0.9) * near
    of_model = blur((body(5) & (differs > 0.03)).astype(np.float32), 4)
    return eased(np.maximum(np.clip(blur(found, 3.5) * 1.5, 0, 1), of_model)).astype(np.float32)


if __name__ == "__main__":
    land = on_stage(read(original("dragon/land.webp")).astype(np.float32) / 255)
    design = without_grain(aligned(land, on_stage(RUIN.painting("design")), ~body(60)))
    bones = bones_of(design, land)
    np.savez_compressed(RUIN.made / "bones.npz", bones=bones)
    before = bytes_of(land * (1 - bones[..., None]) + design * bones[..., None]).astype(np.float32) / 255
    RUIN.show("whole", bytes_of(cv2.resize(before, (3072, 1843), interpolation=cv2.INTER_CUBIC)))
    print(f"{100 * bones.mean():.1f} % of the stage is bone or rubble")
