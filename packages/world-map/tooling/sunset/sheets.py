"""Join the two studies to the bay and find the ice and snow that catch the sun."""

import tomllib

import cv2
import numpy as np
from PIL import Image

from kit.chart import chart
from kit.facts import facts
from kit.joining import toned
from kit.paths import MADE, TOOLING, art_folder, original
from kit.pictures import blur, bytes_of, eased, grey, keep_numbers, read

BAY = facts()["sunset"]
TRACED = tomllib.loads((TOOLING / "sunset/traced.toml").read_text())
WIDTH, HEIGHT = BAY["wide"], BAY["high"]
Y, X = np.indices((HEIGHT, WIDTH), dtype=np.float32)
OUT = art_folder("wonders")
STUDIES = MADE / "sunset"


def mask(lines: list, spread: float) -> np.ndarray:
    ink = cv2.fillPoly(np.zeros_like(X), [np.int32(points) for points in lines], 1)
    return blur(ink, spread)


def painting() -> tuple[np.ndarray, np.ndarray]:
    """The two paintings agree at the lip. Let the inner one take over just inside its four edges."""
    x, y, w, h = (BAY["glass"][key] for key in ("left", "top", "width", "height"))
    ice = read(original("sunset/ice.webp")).astype(np.float32) / 255
    glass = read(original("sunset/glass.webp")).astype(np.float32) / 255
    inset = ice[y : y + h, x : x + w]
    edge = np.minimum(np.minimum(X[:h, :w], w - X[:h, :w]), np.minimum(Y[:h, :w], h - Y[:h, :w]))
    inset += (cv2.resize(glass, (w, h), interpolation=cv2.INTER_AREA) - inset) * eased(edge, 4, 64)[..., None]

    west, _, east, _ = BAY["body"]
    old = chart(*BAY["body"], WIDTH / (east - west)) / 255
    # Match the slopes to the old snow. Keep the full blue depth of the new ice.
    changed = mask([TRACED["face"]], 24)
    matched = toned(old, ice, changed < 0.05)
    ice += (matched - ice) * (1 - eased(changed, 0, 0.6))[..., None]
    edge = ((X - WIDTH / 2) / (WIDTH / 2)) ** 4 + ((Y - HEIGHT / 2) / (HEIGHT / 2)) ** 4
    return ice, eased(edge, 0.97, 0.12)


def light(ice: np.ndarray, cover: np.ndarray) -> np.ndarray:
    """The sun goes behind the blue teeth inside the cliff. The nearer ones cut into its rim."""
    value = grey(ice)
    face = mask([TRACED["face"]], 2)
    fine = value - blur(value, 2)
    strokes = value - blur(value, 8)

    def ridge(name: str, width: float) -> np.ndarray:
        x, y = np.array(TRACED[name]).T
        height = np.interp(X[0], x, y).astype(np.float32)
        return eased(Y - height + 9 * fine + 5 * strokes, -width, width)

    # Keep the icicles and oblique silvery planes in front of the disc, even at full light.
    clear = face * (1 - eased(value, 0.33, 0.73)) * (1 - 0.35 * ridge("far", 5.2)) * (1 - ridge("near", 2.1))
    wall = mask([TRACED["face"]], 22)
    slivers = np.maximum(0, 3.7 * fine + 1.85 * strokes)
    seams = np.minimum(slivers, 1) * wall
    seams += 0.45 * blur(seams, 2.8) + 0.3 * blur(seams, 9)

    # The snow has broad washes, but only its brush tips and the thin spines of bare rock take the strongest gold.
    slopes = mask(TRACED["snow"], 15)
    snow = slopes * (1 - face) * (0.09 + 0.64 * eased(value, 0.34, 0.94) + 0.65 * slivers)
    water = mask([TRACED["water"]], 3.5)
    return bytes_of(np.dstack([0.5 + 0.5 * cover * (np.minimum(1, snow) - water), seams, clear]))


def pack(name: str, image: np.ndarray) -> None:
    path = OUT / f"sunset-{name}.avif"
    image[image[..., 3] == 0] = 0
    picture = Image.fromarray(image[..., [2, 1, 0, 3]])
    picture.save(STUDIES / f"{path.stem}.png")
    picture.save(path, quality=72, speed=5, subsampling="4:4:4", max_threads=4)


if __name__ == "__main__":
    STUDIES.mkdir(parents=True, exist_ok=True)
    ice, cover = painting()
    study = bytes_of(np.dstack([ice, cover]))
    study[study[..., 3] == 0] = 0
    small = BAY["resting"], round(HEIGHT * BAY["resting"] / WIDTH)
    pack("ice", cv2.resize(study, small, interpolation=cv2.INTER_AREA))
    channels = light(ice, cover)
    Image.fromarray(channels[..., ::-1]).save(STUDIES / "sunset-light.png")
    keep_numbers(channels, OUT / "sunset-light.avif", 81)
