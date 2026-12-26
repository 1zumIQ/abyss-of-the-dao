# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.5", "opencv-python-headless==5.1.0.95", "pillow==13.0.0"]
# ///
"""Takes the light of the dragon's fire out of the paintings that show it.

    uv run packages/world-map/tooling/dragon/light.py glow|embers [FOLDER]

An image model painted the finished map once more and added nothing but light (`prompts.json`), so the light is what is
brighter in the second painting than in the first. Writes into the package's own art, or into another folder to look at
it first:

  dragon-glow.avif    the skull lit by the fire in its eyes, and how much of that shows
  dragon-embers.avif  the embers in the old bones and, where these are gone, threads of fire, as light on black. Below
                      lies a small map: in red how late the fire that comes from the skull gets anywhere, and in green
                      how much of the light there belongs to what is gone

The paintings are not in Git. They lie in .daoyuan/world-map/dragon/paintings: `skull` and `ruin` as the map shows them,
each also `-lit`, the `threads`, and the `land` as it was before the dragon.
"""

import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from skeleton import HEIGHT, NORTH, PIXELS, SPINE, WEST, WIDTH, body, smooth_line
from socket_of_skull import RIM as SOCKET_RIM

REPOSITORY = Path(__file__).resolve().parents[4]
PAINTINGS = REPOSITORY / ".daoyuan/world-map/dragon/paintings"
ART = REPOSITORY / "packages/world-map/src/ui/art/wonders"
# What of the ground the embers cover, as `WONDERS.dragon.body` in `art/wonders.ts`, and the pixels of their sheet and
# of the small map under it.
GROUND_WEST, GROUND_SOUTH, GROUND_EAST, GROUND_NORTH = -1130, -3785, 1130, -2655
SHEET, SMALL = (4096, 2048), (512, 256)


def read(name: str) -> np.ndarray:
    return cv2.imread(str(PAINTINGS / f"{name}.png"), cv2.IMREAD_COLOR).astype(np.float32) / 255


def resized(picture: np.ndarray, size: tuple[int, int], how: int = cv2.INTER_AREA) -> np.ndarray:
    return cv2.resize(picture, size, interpolation=how)


def eased(x: np.ndarray) -> np.ndarray:
    t = np.clip(x, 0, 1)
    return t * t * (3 - 2 * t)


def blur(picture: np.ndarray, sigma: float) -> np.ndarray:
    return cv2.GaussianBlur(np.asarray(picture, np.float32), (0, 0), sigma)


def blur_each(picture: np.ndarray, sigma: float) -> np.ndarray:
    return np.dstack([blur(picture[..., channel], sigma) for channel in range(3)])


def grey(picture: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(picture, cv2.COLOR_BGR2GRAY)


def grown(mask: np.ndarray, pixels: int) -> np.ndarray:
    return cv2.dilate(mask.astype(np.float32), np.ones((pixels, pixels)))


# ---- The glow on the skull


def settled(lit: np.ndarray, painting: np.ndarray) -> np.ndarray:
    """Lays a take back over the painting by one scale, one shift and one tone, from many small places without fire."""
    height, width = painting.shape[:2]
    window = np.outer(np.hanning(256), np.hanning(256)).astype(np.float32)
    places, shifts, tones = [], [], []
    for y in range(0, height - 256, 128):
        for x in range(0, width - 256, 128):
            one, other = (picture[y : y + 256, x : x + 256] for picture in (painting, lit))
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
    painting = read("skull")
    height, width = painting.shape[:2]
    lit = settled(resized(read("skull-lit"), (width, height)), painting)
    blue, green, red = np.moveaxis(lit - painting, 2, 0)
    warm = np.maximum(red, 0) + 0.5 * np.maximum(green, 0) - 1.2 * np.maximum(blue, 0)
    shows = eased((blur(warm, 1.2) - 0.055) / 0.12)
    # All of the hollow of the eye changes, not only what became brighter.
    hollow = blur(cv2.fillPoly(np.zeros((height, width), np.float32), [np.int32(SOCKET_RIM)], 1.0), 2.5)
    shows = np.maximum(np.maximum(shows, eased((blur(shows, 7) - 0.16) / 0.5)), hollow)

    # Ash that only took on another grain is no light, and far from the eye nothing changes.
    count, spots, facts, _ = cv2.connectedComponentsWithStats((shows > 0.3).astype(np.uint8))
    lights = [
        spot for spot in range(1, count) if facts[spot, cv2.CC_STAT_AREA] > 160 and red[spots == spot].max() > 0.22
    ]
    shows *= np.clip(blur(grown(np.isin(spots, lights), 9), 3) * 1.4, 0, 1)
    y, x = np.mgrid[0:height, 0:width].astype(np.float32)
    shows *= eased((1 - np.hypot((x - 1230) / 820, (y - 800) / 560)) / 0.28)

    rows, columns = np.where(shows > 0.01)
    left, top = max(columns.min() - 8, 0), max(rows.min() - 8, 0)
    right, bottom = min(columns.max() + 8, width), min(rows.max() + 8, height)
    across = 1536
    down = round((bottom - top) * across / (right - left) / 4) * 4
    part = resized(np.dstack([lit, shows])[top:bottom, left:right], (across, down))
    sheet = (np.clip(part, 0, 1) * 255 + 0.5).astype(np.uint8)
    sheet[..., :3][sheet[..., 3] == 0] = 0

    def on_map(x: float, y: float) -> list[float]:
        return [round(float(v), 2) for v in (850 + (x - width / 2) / 5.12, -3490 - (y - height / 2) / 5.12)]

    print("it covers the ground", on_map(left, bottom) + on_map(right, top))
    return Image.fromarray(np.dstack([sheet[..., 2::-1], sheet[..., 3]]))


# ---- The embers in the body


def flow_between(one: np.ndarray, other: np.ndarray) -> np.ndarray:
    """How far each spot of the one lies from the same in the other, told by their structure and not by their light."""
    height, width = one.shape[:2]
    small = (width // 2, height // 2)

    def structure(picture: np.ndarray) -> np.ndarray:
        light = blur(resized(grey(picture), small), 1.6)
        own = light - blur(light, 40)
        return np.clip(128 + 40 * own / (np.sqrt(blur(own**2, 40)) + 0.02), 0, 255).astype(np.uint8)

    search = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    search.setFinestScale(1)
    search.setVariationalRefinementAlpha(40)
    flow = cv2.GaussianBlur(search.calc(structure(one), structure(other), None), (0, 0), 6)
    return resized(flow, (width, height), cv2.INTER_LINEAR) / 0.5


def aligned(painting: np.ndarray, lit: np.ndarray, same: np.ndarray) -> np.ndarray:
    """Lays a take over the painting by one scale and one shift for each axis and never by a bend, measured where both
    show the same."""
    height, width = painting.shape[:2]
    shrink = 1200 / max(height, width)
    small = (int(width * shrink), int(height * shrink))
    one, other = (resized(picture, small) for picture in (painting, lit))
    ground = resized(same.astype(np.float32), small, cv2.INTER_LINEAR) > 0.5
    flow = flow_between(one, other)
    light = grey(one)
    edges = blur(np.hypot(cv2.Sobel(light, cv2.CV_32F, 1, 0), cv2.Sobel(light, cv2.CV_32F, 0, 1)), 5)
    tells = ground & (edges > np.percentile(edges[ground], 40)) & (np.hypot(flow[..., 0], flow[..., 1]) < 20)
    y, x = np.mgrid[0 : small[1], 0 : small[0]].astype(np.float32)
    fits = []
    for axis, along in enumerate((x, y)):
        at, by = along[tells].astype(np.float64) - small[axis] / 2, flow[..., axis][tells].astype(np.float64)
        scale, shift = np.polyfit(at, by, 1)
        for _ in range(6):
            off = np.abs(by - (scale * at + shift))
            near = off < max(0.5, np.median(off) * 1.8)
            scale, shift = np.polyfit(at[near], by[near], 1)
        fits.append((float(scale), float(shift)))
    height, width = lit.shape[:2]
    y, x = np.mgrid[0:height, 0:width].astype(np.float32)
    from_x = x + fits[0][0] * (x - width / 2) + fits[0][1] * (width / small[0])
    from_y = y + fits[1][0] * (y - height / 2) + fits[1][1] * (height / small[1])
    return np.clip(cv2.remap(lit, from_x, from_y, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE), 0, 1)


def toned(painting: np.ndarray, lit: np.ndarray, same: np.ndarray) -> np.ndarray:
    """Gives a take the colours of the painting, measured where both show the same: first by one mixing of the channels,
    then by what differs slowly from place to place."""
    height, width = painting.shape[:2]
    shrink = max(1, width // 1200)
    small = (width // shrink, height // shrink)
    one, other = resized(painting, small), resized(lit, small)
    ground = resized(same.astype(np.float32), small) > 0.98
    wanted, given = blur_each(one, 2)[ground][::7], blur_each(other, 2)[ground][::7]
    given = np.concatenate([given, np.ones((len(given), 1), np.float32)], 1)
    # Held near to no mixing at all where the measured colours do not decide it.
    tie = np.sqrt(len(given) * 2e-4)
    mixing = np.linalg.lstsq(
        np.concatenate([given, tie * np.eye(4)]), np.concatenate([wanted, tie * np.eye(4, 3)]), rcond=None
    )[0].astype(np.float32)
    mixed = np.clip(lit @ mixing[:3] + mixing[3], 0, 1)
    weight = ground.astype(np.float32)
    differs = (one - resized(mixed, small)) * weight[..., None]
    near, wide = blur(weight, 15), blur(weight, 60)
    by_near = blur_each(differs, 15) / (near[..., None] + 1e-5)
    by_wide = blur_each(differs, 60) / (wide[..., None] + 1e-5)
    share = np.clip(near * 3, 0, 1)[..., None]
    return np.clip(mixed + resized(by_near * share + by_wide * (1 - share), (width, height), cv2.INTER_LINEAR), 0, 1)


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
    return np.clip((blur(late, 1.6) + 0.45 * nearest - 20) / along[-1], 0, 1), coarser


def embers() -> Image.Image:
    ruin = read("ruin")
    height, width = ruin.shape[:2]
    size = (width, height)
    unchanged = resized((~body(90)).astype(np.uint8), size, cv2.INTER_NEAREST) > 0
    lit = toned(ruin, aligned(ruin, resized(read("ruin-lit"), size), unchanged), unchanged)
    drawn, land = resized(read("threads"), size), resized(read("land"), size, cv2.INTER_CUBIC)
    around = cv2.distanceTransform((~body(26)).astype(np.uint8), cv2.DIST_L2, 5)
    near = resized(eased(1 - around / 70).astype(np.float32), size, cv2.INTER_LINEAR)

    # What is bone in the ruin: pale, and not there before the dragon was.
    bone = eased((grey(ruin) - 0.27) / 0.12) * eased((np.abs(ruin - land).max(2) - 0.05) / 0.06)
    solid = np.clip(blur(grown(bone, 9), 7) * 1.5, 0, 1)
    # The light that was added, in the colours of fire: what was added in grey are bones that are not there.
    blue, green, red = np.moveaxis(np.clip(lit - blur_each(ruin, 0.8), 0, 1), 2, 0)
    warm = np.clip((red - 0.9 * blue) * 1.25, 0, 1)
    strong = 1 - (1 - warm * eased((warm - 0.03) / 0.07)) ** 1.6
    amber = np.minimum(np.maximum(green * 1.3, strong * 0.12), strong * (0.16 + 0.56 * eased(strong / 0.75)))
    glowing = np.dstack([np.minimum(blue, strong * strong * 0.34), amber, strong])
    glowing *= (near * np.clip(grown(solid, 25) * 1.1, 0, 1))[..., None]
    # Threads only where no bone is left.
    gone = np.clip(1 - 1.15 * solid, 0, 1)
    threads = blur_each(drawn, 0.7) * (eased((drawn.max(2) - 0.05) / 0.12) * gone * near)[..., None]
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
    return Image.fromarray((np.clip(sheet, 0, 1) * 255 + 0.5).astype(np.uint8))


if __name__ == "__main__":
    name = sys.argv[1]
    made, quality = {"glow": (glow, 64), "embers": (embers, 60)}[name]
    out = (Path(sys.argv[2]) if len(sys.argv) > 2 else ART) / f"dragon-{name}.avif"
    picture = made()
    picture.save(out, quality=quality, speed=4, subsampling="4:4:4")
    print(f"{out.name}: {picture.width} x {picture.height}, {out.stat().st_size // 1024} KB")
