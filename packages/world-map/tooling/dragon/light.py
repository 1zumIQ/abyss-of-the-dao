"""Takes the light of the dragon's fire out of the paintings that show it.

    uv run dragon/light.py glow|embers [FOLDER]

An image model painted the finished map once more and added nothing but light (`paintings.toml`), so the light is what
is brighter in the second painting than in the first. Writes into the package's own art, or into another folder to look
at it first:

  dragon-glow.avif    the skull lit by the fire in its eyes, and how much of that shows. It ends where nothing shows any
                      more. If the map's code has another ground for it, this says what to write there and stops
  dragon-embers.avif  the embers in the old bones and, where these are gone, threads of fire, as light on black. Below
                      lies a small map: in red how late the fire that comes from the skull gets anywhere, and in green
                      how much of the light there belongs to what is gone

It takes these originals: `skull` and `ruin` as the map shows them, each also `-lit`, the `threads`, and the `land` as
it was before the dragon.
"""

import sys

import cv2
import numpy as np
from PIL import Image

from kit.facts import facts
from kit.joining import aligned, resized, toned
from kit.paths import art_folder, original
from kit.pictures import blur, bytes_of, eased, grey, grown, read
from skeleton import HEIGHT, NORTH, PIXELS, SPINE, WEST, WIDTH, body, smooth_line
from socket_of_skull import RIM as SOCKET_RIM
from socket_of_skull import covers

DRAGON = facts()["dragon"]
# What of the ground the embers cover, and the pixels of their light and of the small map under it.
GROUND_WEST, GROUND_SOUTH, GROUND_EAST, GROUND_NORTH = DRAGON["body"]
SHEET, SMALL = (tuple(DRAGON["embers"][part]) for part in ("light", "late"))


def painting(name: str) -> np.ndarray:
    return read(original(f"dragon/{name}.webp")).astype(np.float32) / 255


# ---- The glow on the skull


def settled(lit: np.ndarray, shown: np.ndarray) -> np.ndarray:
    """Lays a take back over what the painter was shown by one scale, one shift and one tone, which many small places
    without fire tell."""
    height, width = shown.shape[:2]
    window = np.outer(np.hanning(256), np.hanning(256)).astype(np.float32)
    places, shifts, tones = [], [], []
    for y in range(0, height - 256, 128):
        for x in range(0, width - 256, 128):
            one, other = (picture[y : y + 256, x : x + 256] for picture in (shown, lit))
            if (other[..., 2] - one[..., 2]).max() > 0.22:
                continue
            (right, down), certain = cv2.phaseCorrelate(grey(one) * window, grey(other) * window)
            if certain > 0.25 and abs(right) + abs(down) < 6:
                places.append((x + 128, y + 128))
                shifts.append((right, down))
                tones.append(other.mean((0, 1)) / one.mean((0, 1)))
    places, shifts = np.array(places, float), np.array(shifts)
    system = np.zeros((2 * len(places), 3))
    system[::2, 0], system[::2, 1] = places[:, 0], 1
    system[1::2, 0], system[1::2, 2] = places[:, 1], 1
    scale, right, down = np.linalg.lstsq(system, shifts.reshape(-1), rcond=None)[0]
    onto = np.float32([[1 + scale, 0, right], [0, 1 + scale, down]])
    how = cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP
    laid = cv2.warpAffine(lit, onto, (width, height), flags=how, borderMode=cv2.BORDER_REPLICATE)
    return np.clip(laid / np.median(tones, 0).astype(np.float32), 0, 1)


def glow() -> Image.Image:
    skull = painting("skull")
    height, width = skull.shape[:2]
    lit = settled(resized(painting("skull-lit"), (width, height)), skull)
    blue, green, red = np.moveaxis(lit - skull, 2, 0)
    warm = np.maximum(red, 0) + 0.5 * np.maximum(green, 0) - 1.2 * np.maximum(blue, 0)
    shows = eased((blur(warm, 1.2) - 0.055) / 0.12)
    # All of the hollow of the eye changes, not only what became brighter.
    hollow = blur(cv2.fillPoly(np.zeros((height, width), np.float32), [np.int32(SOCKET_RIM)], 1.0), 2.5)
    shows = np.maximum(np.maximum(shows, eased((blur(shows, 7) - 0.16) / 0.5)), hollow)

    # Ash that only took on another grain is no light, and far from the eye nothing changes.
    count, spots, boxes, _ = cv2.connectedComponentsWithStats((shows > 0.3).astype(np.uint8))
    lights = [
        spot for spot in range(1, count) if boxes[spot, cv2.CC_STAT_AREA] > 160 and red[spots == spot].max() > 0.22
    ]
    around = grown(np.isin(spots, lights), np.ones((9, 9))).astype(np.float32)
    shows *= np.clip(blur(around, 3) * 1.4, 0, 1)
    y, x = np.mgrid[0:height, 0:width].astype(np.float32)
    shows *= eased((1 - np.hypot((x - 1230) / 820, (y - 800) / 560)) / 0.28)

    rows, columns = np.where(shows > 0.01)
    left, top = max(columns.min() - 8, 0), max(rows.min() - 8, 0)
    right, bottom = min(columns.max() + 8, width), min(rows.max() + 8, height)
    covers("glow", (left, bottom), (right, top))
    across = DRAGON["glowWidth"]
    down = round((bottom - top) * across / (right - left) / 4) * 4
    sheet = bytes_of(resized(np.dstack([lit, shows])[top:bottom, left:right], (across, down)))
    sheet[..., :3][sheet[..., 3] == 0] = 0
    return Image.fromarray(np.dstack([sheet[..., 2::-1], sheet[..., 3]]))


# ---- The embers in the body


def lateness() -> tuple[np.ndarray, int]:
    """When the fire that comes from the skull gets to each place of the stage, from 0 at the neck to 1 at the end of
    the tail and a little later to each side of the spine, and how many pixels of the stage make one of this map."""
    coarser = 8
    line = smooth_line(SPINE)[:, :2]
    along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
    y, x = np.mgrid[0 : HEIGHT // coarser + 1, 0 : WIDTH // coarser].astype(np.float32) * coarser
    nearest, late = np.full(y.shape, 1e9, np.float32), np.zeros_like(y)
    for (east, south), at in list(zip(line, along, strict=True))[::2]:
        far = np.hypot(x - east, y - south)
        nearer = far < nearest
        late[nearer] = along[-1] - at
        nearest = np.minimum(nearest, far)
    # What lies beside the spine is late by the rule of the map's code (`lateAlong`), to whole pixels of the stage.
    aside = DRAGON["aside"] * nearest - round(DRAGON["aside"] * DRAGON["upon"] * PIXELS)
    return np.clip((blur(late, 1.6) + aside) / along[-1], 0, 1), coarser


def embers() -> Image.Image:
    ruin = painting("ruin")
    height, width = ruin.shape[:2]
    size = (width, height)
    unchanged = resized((~body(90)).astype(np.uint8), size, cv2.INTER_NEAREST) > 0
    lit = toned(ruin, aligned(ruin, resized(painting("ruin-lit"), size), unchanged), unchanged)
    drawn, land = resized(painting("threads"), size), resized(painting("land"), size, cv2.INTER_CUBIC)
    around = cv2.distanceTransform((~body(26)).astype(np.uint8), cv2.DIST_L2, 5)
    near = resized(eased(1 - around / 70).astype(np.float32), size, cv2.INTER_LINEAR)

    # What is bone in the ruin: pale, and not there before the dragon was.
    bone = eased((grey(ruin) - 0.27) / 0.12) * eased((np.abs(ruin - land).max(2) - 0.05) / 0.06)
    solid = np.clip(blur(cv2.dilate(bone, np.ones((9, 9))), 7) * 1.5, 0, 1)
    # The light that was added, in the colours of fire: what was added in grey are bones that are not there.
    blue, green, red = np.moveaxis(np.clip(lit - blur(ruin, 0.8), 0, 1), 2, 0)
    warm = np.clip((red - 0.9 * blue) * 1.25, 0, 1)
    strong = 1 - (1 - warm * eased((warm - 0.03) / 0.07)) ** 1.6
    amber = np.minimum(np.maximum(green * 1.3, strong * 0.12), strong * (0.16 + 0.56 * eased(strong / 0.75)))
    glowing = np.dstack([np.minimum(blue, strong * strong * 0.34), amber, strong])
    glowing *= (near * np.clip(cv2.dilate(solid, np.ones((25, 25))) * 1.1, 0, 1))[..., None]
    # Threads only where no bone is left.
    gone = np.clip(1 - 1.15 * solid, 0, 1)
    threads = blur(drawn, 0.7) * (eased((drawn.max(2) - 0.05) / 0.12) * gone * near)[..., None]
    threads = np.clip(threads * np.float32([0.30, 0.72, 0.92]), 0, 1)
    light = 1 - (1 - glowing) * (1 - threads)

    scale = PIXELS * width / WIDTH
    left, top = (GROUND_WEST - WEST) * scale, (NORTH - GROUND_NORTH) * scale
    right, bottom = (GROUND_EAST - WEST) * scale, (NORTH - GROUND_SOUTH) * scale

    def ground(picture: np.ndarray, onto: tuple[int, int]) -> np.ndarray:
        place = np.float32([[(right - left) / onto[0], 0, left], [0, (bottom - top) / onto[1], top]])
        return cv2.warpAffine(picture.astype(np.float32), place, onto, flags=cv2.INTER_AREA | cv2.WARP_INVERSE_MAP)

    (across, down), (small_across, small_down) = SHEET, SMALL
    shown = ground(light, SHEET)
    x, y = (np.minimum(np.arange(side), side - 1 - np.arange(side)) for side in SHEET)
    shown *= eased(np.minimum(*np.meshgrid(x, y)).astype(np.float32) / 40)[..., None]
    late, coarser = lateness()
    finer = PIXELS / coarser
    place = np.float32(
        [
            [(GROUND_EAST - GROUND_WEST) * PIXELS / small_across / coarser, 0, (GROUND_WEST - WEST) * finer],
            [0, (GROUND_NORTH - GROUND_SOUTH) * PIXELS / small_down / coarser, (NORTH - GROUND_NORTH) * finer],
        ]
    )
    how = cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
    late = cv2.warpAffine(late.astype(np.float32), place, SMALL, flags=how, borderMode=cv2.BORDER_REPLICATE)
    of_threads, of_bones = blur(threads.max(2), 9) * 9, blur(glowing.max(2), 9) * 4
    of_gone = ground(blur(np.clip(of_threads / (of_bones + of_threads + 0.02), 0, 1), 5), SMALL)

    sheet = np.zeros((down + small_down, across, 3), np.float32)
    sheet[:down] = shown[..., ::-1]
    sheet[down:, :small_across, 0] = late
    sheet[down:, :small_across, 1] = of_gone
    return Image.fromarray(bytes_of(sheet))


if __name__ == "__main__":
    name = sys.argv[1]
    made, quality = {"glow": (glow, 64), "embers": (embers, 60)}[name]
    out = art_folder("wonders", 2) / f"dragon-{name}.avif"
    picture = made()
    picture.save(out, quality=quality, speed=4, subsampling="4:4:4")
    print(f"{out.name}: {picture.width} x {picture.height}, {out.stat().st_size // 1024} KB")
