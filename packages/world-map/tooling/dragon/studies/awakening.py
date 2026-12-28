"""The first study of the fire, before the simulation. After body.py and dragon/ruin/make.sh.

    uv run dragon/studies/awakening.py

Writes the two guides and the old heat and soul sheets to the studies folder. The published fire has its own programs.
"""

import cv2
import numpy as np
from PIL import Image

from dragon import skeleton
from dragon.ruin.stage import FINER, RUIN
from dragon.studies.body import FOLDER, SCALE, SIZE, save, study
from dragon.studies.model import model
from kit.joining import aligned, resized, toned
from kit.paths import made, original
from kit.pictures import blur, bytes_of, eased, grey, read

SMALL = SIZE[0] // 2, SIZE[1] // 2
FINE = SCALE / 2
CHEST = [
    (800, 450),
    (900, 420),
    (1010, 380),
    (1080, 400),
    (1100, 560),
    (1260, 660),
    (1250, 790),
    (1090, 800),
    (900, 740),
    (790, 640),
]


def sleeping() -> np.ndarray:
    """The study predates the last repaint of the tail. Put the ruin with the buried foreleg back on the stage."""
    land = resized(read(original("dragon/land.webp")).astype(np.float32) / 255, SIZE, cv2.INTER_CUBIC)
    picture = read(made(RUIN.made / "foreleg.png", "dragon/ruin/make.sh")).astype(np.float32) / 255
    x = round((RUIN.west - skeleton.WEST) * skeleton.PIXELS * SCALE)
    y = round((skeleton.NORTH - RUIN.north) * skeleton.PIXELS * SCALE)
    width, height = round(RUIN.width / FINER * SCALE), round(RUIN.height / FINER * SCALE)
    land[y : y + height, x : x + width] = resized(picture, (width, height))
    save("wake-before", resized(land, (3072, 1844)))
    return save("sleeping", land)


def delay() -> np.ndarray:
    """The fire leaves the heart, runs along the spine and travels a little farther out to either side."""
    path = skeleton.smooth_line(skeleton.SPINE)[:, :2]
    along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(path, axis=0).T))])
    heart = along[np.argmin(np.hypot(path[:, 0] - 1040, path[:, 1] - 577))]
    y, x = np.mgrid[0 : SMALL[1] // 8, 0 : SMALL[0] // 8].astype(np.float32) * 8 / FINE
    distance = np.full(x.shape, np.inf, np.float32)
    late = np.zeros_like(distance)
    for (east, south), at in zip(path[::3], along[::3], strict=True):
        away = np.hypot(x - east, y - south)
        late[away < distance] = abs(at - heart)
        distance = np.minimum(distance, away)
    spread = (late + 0.55 * distance) / (heart + 30)
    return resized(blur(spread.astype(np.float32), 1.6), SMALL, cv2.INTER_CUBIC)


def heat(sleep: np.ndarray) -> np.ndarray:
    """Red tells how hot the flames burn, green when, and blue how freely they lick."""
    wake = resized(study("wake"), SIZE)
    far = resized(np.uint8(skeleton.body(90)), SIZE, cv2.INTER_NEAREST) == 0
    wake = toned(sleep, aligned(sleep, wake, far), far)
    sleep, wake = resized(sleep, SMALL), resized(wake, SMALL)
    light = grey(wake)
    warm = np.clip((wake[..., 2] - wake[..., 0]) * 1.9, 0, 1)
    outline = model(np.zeros((2 * skeleton.HEIGHT, 2 * skeleton.WIDTH, 3), np.uint8))
    body = resized((outline.max(2) > 5).astype(np.float32), SMALL)
    chest = cv2.fillPoly(np.zeros(SMALL[::-1], np.uint8), [np.int32(np.float32(CHEST) * FINE)], 1)

    def near_to(shape: np.ndarray, reach: int) -> np.ndarray:
        away = cv2.distanceTransform(np.uint8(shape <= 0.2), cv2.DIST_L2, 5)
        return eased(1 - away / (reach * FINE))

    near = np.maximum(near_to(body, 62), near_to(chest, 70))
    gain = np.clip((wake - blur(sleep, 1.2)).max(2), 0, 1)
    bone = np.clip(blur(body, 2.2) * 1.25, 0, 1) * eased((light - 0.17) / 0.16)
    ghost = bone * np.clip((light - 0.10) * 1.32, 0, 1) ** 1.15 * (0.74 + 0.26 * warm)
    flame = np.clip(gain * 1.25, 0, 1) ** 1.2 * warm * near
    y, x = np.mgrid[0 : SMALL[1], 0 : SMALL[0]] / FINE
    eye = np.exp(-((x - 1709) ** 2 / 16**2 + (y - 846) ** 2 / 11**2))
    hot = np.clip(np.maximum(np.maximum(ghost * 1.12, flame), eye), 0, 1) * eased(near * 1.4)
    free = np.clip(1 - bone * 1.5, 0, 1) * eased(flame / 0.22)
    free = np.clip(np.maximum(blur(free, 3), 0.16 * np.clip(bone * 2, 0, 1)), 0, 1)
    free = np.clip(blur(free, 2), 0, 1)

    width, height = 4096, 2048
    scale = skeleton.PIXELS * FINE
    place = np.float32(
        [
            [2260 * scale / width, 0, (-1130 - skeleton.WEST) * scale],
            [0, 1130 * scale / height, (skeleton.NORTH + 2655) * scale],
        ]
    )
    channels = [
        cv2.warpAffine(
            v.astype(np.float32),
            place,
            (width, height),
            flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
            borderMode=cv2.BORDER_REPLICATE,
        )
        for v in (hot, np.clip(delay(), 0, 1), free)
    ]
    y, x = np.ogrid[:height, :width]
    rim = np.minimum(np.minimum(x, width - 1 - x), np.minimum(y, height - 1 - y))
    channels[0] *= eased(rim.astype(np.float32) / 40)
    return bytes_of(np.dstack(channels))


def soul() -> np.ndarray:
    """Find the axis of the trunk between the mane and the legs. The head is at the right end of the strip."""
    picture = study("soul")
    light = grey(picture)
    places = np.arange(1400, 6400, 40)
    middle = []
    for x in places:
        column = blur(light[:, x - 20 : x + 20].mean(1, keepdims=True), 6)[:, 0]
        on = np.where(column > 0.22)[0]
        run = max(np.split(on, np.where(np.diff(on) > 4)[0] + 1), key=len)
        middle.append((run[0] + min(run[-1], run[0] + 420)) / 2)
    slope = np.polyfit(places, middle, 1)[0] * 0.6
    left, right, half = 90, 7960, 790
    top = np.median(middle) - half - slope * (picture.shape[1] / 2 - left)
    place = np.float32([[1, 0, left], [slope, 1, top]])
    strip = cv2.warpAffine(
        picture,
        place,
        (right - left, 2 * half),
        flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP,
        borderMode=cv2.BORDER_REPLICATE,
    )
    strip = np.clip((strip - 0.012) / 0.988, 0, 1)
    height, width = strip.shape[:2]
    y, x = np.mgrid[:height, :width].astype(np.float32)
    strip *= (eased(np.minimum(y, height - 1 - y) / 60) * eased(np.minimum(x, width - 1 - x) / 60))[..., None]
    return bytes_of(resized(strip, (4096, round(4096 * height / width / 16) * 16)))[..., ::-1]


if __name__ == "__main__":
    FOLDER.mkdir(parents=True, exist_ok=True)
    Image.fromarray(heat(sleeping())).save(FOLDER / "fire.avif", quality=66, speed=3, subsampling="4:4:4")
    Image.fromarray(soul()).save(FOLDER / "soul.avif", quality=62, speed=3, subsampling="4:2:0")
