"""Lays the finished tail and the finished stump into the ruin, and finds out where all of it is new. After `tail.py`.

    uv run dragon/ruin/finish.py

Of each painting only that is taken which lies near the under-drawing and was changed by the painter. Writes, for
`map/levels.py`,

  new.png      the piece as it is to be, in the light of the map
  share.png    255 where anything of it is new

and for the maps of what moves there (`map/maps`)

  cover.webp   how far bones, dunes and the new ground around them cover each pixel
  glow.webp    where lava glows in the new paint, which runs on, on every fourth pixel
"""

import cv2
import numpy as np

from kit.joining import aligned, blended, toned
from kit.pictures import blur, bytes_of, disc, eased, keep
from stage import FINER, PLACED, RUIN, WINDOWS, depth, on_piece, spot_of

FINISH, TAIL = PLACED["finish"], PLACED["tail"]
# What is soft is worked out on spots of so many pixels.
COARSE = 4

Size = tuple[int, int]


def smaller(picture: np.ndarray, size: Size | None = None) -> np.ndarray:
    size = size or (picture.shape[1] // COARSE, picture.shape[0] // COARSE)
    return cv2.resize(picture.astype(np.float32), size, interpolation=cv2.INTER_AREA)


def places(name: str, size: Size) -> tuple[np.ndarray, np.ndarray]:
    """Where on the stage the pixels of a window lie that is shown so large."""
    x0, y0, x1, y1 = WINDOWS[FINISH[name]["window"]]
    y, x = np.mgrid[0 : size[1], 0 : size[0]].astype(np.float32)
    return x / size[0] * (x1 - x0) + x0, y / size[1] * (y1 - y0) + y0


def far_from_stump(size: Size, reach: list[float]) -> np.ndarray:
    x, y = places("stump", size)
    east, south = FINISH["stump"]["middle"]
    return np.hypot((x - east) / reach[0], (y - south) / reach[1])


def laid_there(name: str, size: Size) -> np.ndarray:
    """Where in a window the under-drawing lies, from 0 to 1."""
    if name == "stump":
        return np.float32(far_from_stump(size, FINISH[name]["reach"]) < 1)
    x0, y0, x1, y1 = WINDOWS[FINISH[name]["window"]]
    west, north = TAIL["window"][:2]
    finer = FINER / COARSE
    onto_spots = np.float32([[finer, 0, (x0 - west) * finer], [0, finer, (y0 - north) * finer]])
    onto_stage = np.diag(np.float32([(x1 - x0) / size[0], (y1 - y0) / size[1], 1]))
    laid, how = np.load(RUIN.made / "laid.npy"), cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
    return cv2.warpAffine(laid, onto_spots @ onto_stage, size, flags=how)


def may_be_taken(name: str, size: Size) -> np.ndarray:
    """How much of each spot of a window may be taken from a painting."""
    told = FINISH[name]
    if name == "stump":
        return 1 - eased((far_from_stump(size, told["taken"]) - 0.7) / 0.3)
    x0, _, x1, _ = WINDOWS[told["window"]]
    far = cv2.distanceTransform(np.uint8(laid_there(name, size) < 0.3), cv2.DIST_L2, 5) * (x1 - x0) / size[0]
    x = np.linspace(x0, x1, size[0], dtype=np.float32)[None]
    near = 1 - eased((far - told["reach"] * 0.45) / (told["reach"] * 0.55))
    return near * eased((x - told.get("west", -np.inf)) / 12) * eased((told.get("east", np.inf) - x) / 12)


def as_shown(name: str, size: Size) -> np.ndarray:
    """A painting on the pixels of the piece, in the light and the colours of what the painter was shown."""
    shown, painted = RUIN.shown(FINISH[name]["window"]), RUIN.painting(name)
    height, width = shown.shape[:2]
    around = cv2.dilate(np.float32(laid_there(name, (width, height)) > 0.2), disc(141)) < 0.5
    painted = cv2.resize(aligned(shown, painted, around), (width, height), interpolation=cv2.INTER_AREA)
    same = around & (np.abs(blur(shown, 6) - blur(painted, 6)).max(2) < 0.07)
    return cv2.resize(blur(toned(shown, painted, same), 0.45), size, interpolation=cv2.INTER_AREA)


def lay(name: str, picture: np.ndarray) -> None:
    spot = spot_of(WINDOWS[FINISH[name]["window"]])
    old = picture[spot].astype(np.float32) / 255
    height, width = old.shape[:2]
    new = as_shown(name, (width, height))
    changed = eased((blur(np.abs(smaller(old) - smaller(new)).max(2), 5) - 0.016) / 0.03)
    size = changed.shape[::-1]
    y, x = np.mgrid[0 : size[1], 0 : size[0]]
    rim = np.minimum.reduce([x, y, size[0] - 1 - x, size[1] - 1 - y]) * COARSE / FINER
    taken = np.float32(changed * may_be_taken(name, size))
    taken = blur(cv2.morphologyEx(taken, cv2.MORPH_CLOSE, np.ones((13, 13), np.uint8)), 3.5)
    taken = np.float32(np.clip(taken * 1.3, 0, 1) * eased((rim - 2) / 9))
    picture[spot] = bytes_of(blended(old, new, cv2.resize(taken, (width, height)), levels=6, soft=2.5))


def covered(picture: np.ndarray, land: np.ndarray) -> np.ndarray:
    """How far the ruin and the new ground around it cover each pixel, as bytes. Around the tail that is found out anew,
    and elsewhere it is as the windows were laid."""
    differs = smaller(cv2.absdiff(picture, land).max(2) > 5)
    found = eased(blur(cv2.morphologyEx(differs, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8)), 4) * 2.4)
    outline = np.stack(on_piece(*np.array(TAIL["around"], float).T), 1) / COARSE
    elsewhere = 1 - eased(depth(outline, found.shape) * COARSE / FINER / 36 + 0.5)
    laid = smaller(cv2.imread(str(RUIN.made / "reach.png"), cv2.IMREAD_GRAYSCALE)) / 255
    found = np.maximum(np.where(found > 0.01, found, 0), laid * elsewhere)
    return bytes_of(cv2.resize(found, picture.shape[1::-1]))


def glowing(picture: np.ndarray) -> np.ndarray:
    """How much lava glows on each spot, as bytes: what is bright red, and far redder than blue."""
    spots = picture[::COARSE, ::COARSE].astype(np.float32) / 255
    blue, _, red = cv2.split(spots)
    return np.uint8(eased(blur(red, 0.8) - blur(blue, 0.8), 0.30, 0.48) * eased((red - 0.5) / 0.2) * 255 + 0.5)


if __name__ == "__main__":
    picture, land = cv2.imread(str(RUIN.made / "tail.png")), bytes_of(RUIN.was)
    for name in FINISH:
        lay(name, picture)
        print(f"{name} is laid", flush=True)
    cover = covered(picture, land)
    # What differs by a trace alone was not painted.
    differs = cv2.absdiff(picture, land).max(2)
    trace = (cover < 2) & (differs < 3)
    picture[trace] = land[trace]
    cover = np.where((differs > 0) & ~trace, np.maximum(cover, 5), cover)
    for name, made in {"new": picture, "share": np.uint8(cover > 1) * 255}.items():
        cv2.imwrite(str(RUIN.made / f"{name}.png"), made)
    for name, made in {"cover": cover, "glow": glowing(picture)}.items():
        keep(made, RUIN.made / f"{name}.webp")
    print(f"{100 * (cover > 1).mean():.1f} % of the piece is new")
