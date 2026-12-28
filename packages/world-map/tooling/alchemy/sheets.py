"""Pack the house, the two layers of its roof and the sixteen drawings of the disciple."""

import tomllib

import cv2
import numpy as np
from PIL import Image

from kit.facts import facts
from kit.paths import MADE, TOOLING, art_folder, original
from kit.pictures import blur, bytes_of, carried_on, disc, eased, keep, read

ALCHEMY = facts()["alchemy"]
SHEET = ALCHEMY["sheet"]
TRACED = tomllib.loads((TOOLING / "alchemy/traced.toml").read_text())
HOUSE = read(original("alchemy/house.webp"))
OUT = art_folder("wonders")


def pack(name: str, rgba: np.ndarray, quality: int) -> None:
    """Keep the edges of the drawings in the alpha channel, even at the tips of the eaves."""
    out = OUT / f"{name}.avif"
    rgba[rgba[..., 3] == 0] = 0
    picture = Image.fromarray(rgba[..., [2, 1, 0, 3]])
    picture.save(MADE / "alchemy" / f"{name}.png")
    picture.save(out, quality=quality, speed=5, subsampling="4:4:4", max_threads=4, advanced={"alpha:cq-level": "6"})
    print(f"{out.name}: {picture.width} x {picture.height}, {out.stat().st_size // 1024} KB")


def house() -> np.ndarray:
    """Keep the stonework and the herb rack. Let the pines, distant mist and foreground crags join the map gradually."""
    y, x = np.indices(HOUSE.shape[:2])
    edge = ((x - 765) / 745) ** 4 + ((y - 507) / 495) ** 4
    return np.dstack([HOUSE, bytes_of(eased(edge, 0.93, 0.13))])


def roof() -> np.ndarray:
    x, y, w, h = (SHEET[key] for key in ("left", "top", "width", "height"))
    line = np.int32(TRACED["roof"])
    traced = cv2.fillPoly(np.zeros((3 * h, 3 * w), np.uint8), [line], 255)
    tiles = cv2.resize(traced, (w, h), interpolation=cv2.INTER_AREA)
    # Cover the original silhouette completely. Only a few pixels outside it belong to the second painting.
    beneath = blur(cv2.dilate(tiles, disc(21)), 2.4)
    painted = HOUSE[y : y + h, x : x + w]
    exposed = read(original("alchemy/rafters.webp"))[y : y + h, x : x + w]
    keep(exposed, MADE / "alchemy/rafters.webp")
    exposed = exposed.astype(np.float32)
    # The second painting gave the mist a slightly different blue. Take the colour difference from outside the tiles.
    delta = carried_on(painted - exposed, cv2.dilate(tiles, disc(11)) == 0, [6, 18, 42])
    rafters = np.dstack([np.clip(exposed + delta + 0.5, 0, 255).astype(np.uint8), beneath])
    return np.hstack([rafters, np.dstack([painted, tiles])])


def disciple() -> np.ndarray:
    drawings = read(original("alchemy/disciple.webp"))
    cell, foot = SHEET["cell"], SHEET["foot"]
    poses = np.zeros((4 * cell, 4 * cell, 4), np.uint8)
    edges = [0, 315, 624, 942, len(drawings)]
    for i, (centre, sole) in enumerate(TRACED["feet"]):
        row, col = divmod(i, 4)
        left, top = edges[col], edges[row]
        pose = drawings[top : edges[row + 1], left : edges[col + 1]].astype(np.float32)
        # Resample with the alpha already applied so no light fringe follows a sleeve.
        alpha = pose[..., 3:]
        alpha[:] = eased(alpha, 0.035 * 255, 0.94 * 255)
        # Keep the soot black and the flecks of white in his eyes legible on a phone.
        pose[..., :3] = np.clip(1.18 * pose[..., :3] - 26, 0, 255) * alpha
        scale = 0.68
        place = np.float32([[scale, 0, cell / 2 - (centre - left) * scale], [0, scale, foot - (sole - top) * scale]])
        sprite = cv2.warpAffine(pose, place, (cell, cell))
        sprite[..., :3] /= np.maximum(1 / 255, sprite[..., 3:])
        sprite[..., 3] *= 255
        x, y = col * cell, row * cell
        poses[y : y + cell, x : x + cell] = np.clip(sprite + 0.5, 0, 255).astype(np.uint8)
    return poses


if __name__ == "__main__":
    (MADE / "alchemy").mkdir(parents=True, exist_ok=True)
    terrace = house()
    ratio = ALCHEMY["resting"] / ALCHEMY["wide"]
    pack("alchemy-house", cv2.resize(terrace, None, fx=ratio, fy=ratio, interpolation=cv2.INTER_AREA), 66)
    pack("alchemy-close", terrace, 69)
    pack("alchemy", np.vstack([roof(), disciple()]), 74)
