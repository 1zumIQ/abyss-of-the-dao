"""Fit the first painting of the dragon, change its tail and give the ribs back their colour.

    uv run dragon/studies/body.py

The two painters got different guides. Each returned window is fitted to what it was shown, and the first fit and the
join are rounded down to sixteen bits before the next step. All positions are stage pixels.
"""

import cv2
import numpy as np

from dragon import skeleton
from dragon.studies.erosion import missing
from kit.joining import aligned, blended, resized, toned
from kit.paths import MADE, original
from kit.pictures import blur, bytes_of, eased, read

FOLDER = MADE / "dragon/studies"
SIZE = 5224, 3136
SCALE = SIZE[0] / skeleton.WIDTH


def crop(west: int, north: int, east: int, south: int) -> tuple[slice, slice]:
    return np.s_[int(north * SCALE) : int(south * SCALE), int(west * SCALE) : int(east * SCALE)]


TAIL = crop(70, 150, 1080, 756)


def study(name: str) -> np.ndarray:
    return read(original(f"dragon/studies/{name}.webp")).astype(np.float32) / 255


def save(name: str, picture: np.ndarray) -> np.ndarray:
    """Put down exactly what the next painter or step saw, then read it at that precision."""
    pixels = bytes_of(picture)
    cv2.imwrite(str(FOLDER / f"{name}.webp"), pixels, [cv2.IMWRITE_WEBP_QUALITY, 101])
    return pixels.astype(np.float32) / 255


def fitted(name: str, picture: np.ndarray) -> np.ndarray:
    pixels = np.uint16(picture * 65535)
    np.save(FOLDER / f"{name}.npy", pixels)
    return pixels.astype(np.float32) / 65535


def tail_area(first: bool) -> np.ndarray:
    """The western half up to the bend. Leave the leg out of the first take as well."""
    area = np.zeros((skeleton.HEIGHT, skeleton.WIDTH), np.uint8)
    extra = 16 if first else 20
    for x, y, width in skeleton.vertebrae(0.3)[0]:
        if first and x >= 868:
            break
        if first or y <= 420 or x <= 600:
            cv2.circle(area, (int(x), int(y)), int(width * (1.25 if first else 1.15) + extra), 1, -1)
    for leg in skeleton.HINDLEG:
        for x, y, width in skeleton.smooth_line(leg):
            cv2.circle(area, (int(x), int(y)), int(width * 0.7 + extra), 1, -1)
    return cv2.resize(area.astype(np.float32), SIZE)


def guide(bones: np.ndarray, land: np.ndarray) -> np.ndarray:
    """Wipe the first tail and suggest only a softly lit curve where the next should lie."""
    hole = blur(tail_area(True), 14)[..., None]
    picture = bones * (1 - hole) + land * hole
    band = np.zeros((skeleton.HEIGHT * 2, skeleton.WIDTH * 2), np.float32)
    for x, y, width in skeleton.vertebrae(0.08)[0]:
        if x < 900 and (y <= 420 or x <= 600):
            cv2.circle(band, (int(x * 2), int(y * 2)), max(1, int(width * 0.78)), 1.0, -1, cv2.LINE_AA)
    for x, y, width in skeleton.smooth_line(skeleton.HINDLEG[0]):
        cv2.circle(band, (int(x * 2), int(y * 2)), max(1, int(width * 0.62)), 1.0, -1, cv2.LINE_AA)
    soft = cv2.resize(blur(band, 7), SIZE)[..., None]
    up = np.roll(soft, (int(9 * SCALE), int(6 * SCALE)), (0, 1))
    light = np.clip(soft - up * 0.55, 0, 1)
    colour = np.float32([0.36, 0.41, 0.45]) * soft + np.float32([0.24, 0.27, 0.30]) * light
    shown = picture * (1 - soft * 0.86) + colour * soft * 0.86
    save("tail-like", bones[crop(1180, 590, 1680, 890)])
    return save("tail-before", resized(shown[TAIL], (3200, 1920)))


def joined(bones: np.ndarray, land: np.ndarray, shown: np.ndarray) -> np.ndarray:
    """The two takes meet in the bend, where both show the same vertebrae."""
    area = tail_area(False)
    size = area[TAIL].shape[::-1]
    tail = resized(study("tail"), size)
    reference = resized(shown, size, cv2.INTER_CUBIC)
    same = cv2.dilate(np.uint8(area[TAIL] > 0.5), np.ones((41, 41))) == 0
    tail = toned(reference, aligned(reference, tail, same), same)
    y, x = np.mgrid[TAIL].astype(np.float32) / SCALE
    part = blur(area[TAIL] * (1 - eased((x - 930) / 30) * eased((y - 250) / 60)), 10)
    edge = eased(np.minimum.reduce([x - 70, y - 150, 1080 - x, 756 - y]) / 12)
    hole = blur(cv2.dilate(np.uint8(area > 0.5), np.ones((61, 61))).astype(np.float32), 12)[..., None]
    far = eased((np.arange(SIZE[0]) / SCALE - 868) / 40)[None, :, None]
    whole = bones * (1 - hole * (1 - far)) + land * hole * (1 - far)
    whole[TAIL] = blended(whole[TAIL], tail, np.clip(part * edge, 0, 1), levels=6, soft=3)
    return whole


def clean(whole: np.ndarray, bones: np.ndarray) -> np.ndarray:
    """The broad blue cast under the ribs came from matching the ground. Give it back the colour of the take."""
    difference = resized(study("bones") - bones, (SIZE[0] // 4, SIZE[1] // 4))
    difference = blur(difference, 14)
    difference *= eased((np.arange(difference.shape[1]) * 4 / SCALE - 880) / 60)[None, :, None]
    return np.clip(whole + cv2.resize(difference, SIZE), 0, 1)


if __name__ == "__main__":
    FOLDER.mkdir(parents=True, exist_ok=True)
    land = resized(read(original("dragon/land.webp")).astype(np.float32) / 255, SIZE, cv2.INTER_CUBIC)
    same = resized(np.uint8(skeleton.body(26)), SIZE, cv2.INTER_NEAREST) == 0
    painting = toned(land, aligned(land, study("bones"), same), same)
    # The tail guide was cut in the first pass, before the fitted body went to disk.
    shown = guide(painting, land)
    bones = fitted("bones", painting)
    whole = joined(bones, land, shown)
    save("joined", whole)
    whole = fitted("joined", whole)
    dragon = clean(whole, bones)
    fitted("clean", dragon)
    colours = save("clean", dragon)
    # The accepted design used the whole body. The other painters saw the gaps as well.
    save("design-before", resized(dragon, (2048, 1232)))
    mask = missing()
    np.save(FOLDER / "missing.npy", mask)
    hole = blur(cv2.resize(mask.astype(np.float32), SIZE), 9)[..., None]
    gaps = dragon * (1 - hole) + land * hole
    save("gaps", gaps)
    save("gaps-small", resized(gaps, (2048, 1232)))
    save("wake-body", resized(colours, (2048, 1229)))
    # The fire was drawn over the first 2456 rows of the 2459-row reduction.
    cv2.imwrite(
        str(FOLDER / "body.webp"), resized(bytes_of(colours), (4096, 2459))[:2456], [cv2.IMWRITE_WEBP_QUALITY, 101]
    )
