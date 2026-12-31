"""Says when each spot of the ground changes in the three films. After `films.py` for all of them, and `resting.py`.

    uv run deer/times.py [FOLDER]

What is solid changes while rock or dust hides it, mist and water slowly and in the open, for nobody minds that, and the
coast clod by clod, each while the film holds it but has not moved it yet. Writes `deer-times.webp` into the package's
own art, or into another folder: red for the rise, green for lying down and blue for waking. `TIMES` in the map's
`art/lands.ts` says what its numbers mean.
"""

import cv2
import numpy as np
from PIL import Image

from breakout import NEVER, Clods
from figure import Figure
from kit.facts import facts
from kit.paths import art_folder
from kit.pictures import LUMA, blur, grown, read
from originals import untouched_sheet
from space import (
    ABOVE,
    FILM_SCALE,
    FRAMES_A_SECOND,
    NORTH,
    SHEET_HEIGHT,
    SHEET_WIDTH,
    TOLD,
    UNIT,
    WEST,
    Frame,
    made,
)
from surroundings import made_mask
from tracing import TRACED

# The picture covers the canvas with all that is above it.
WIDTH, HEIGHT = 600, 659
# The end of a film, and what stands where nothing but the deer itself is new, and where nothing changes.
LAST, ONLY_DEER, NOTHING = (facts()["times"][name] for name in ("last", "itself", "never"))
# The map begins to change a spot a third of a second before the time that is written here.
BEGINS_BEFORE = 0.37

_east = WEST + (np.arange(WIDTH) + 0.5) * SHEET_WIDTH / 2 * UNIT / WIDTH
_north = NORTH + ABOVE * UNIT - (np.arange(HEIGHT) + 0.5) * SHEET_HEIGHT / 2 * UNIT / HEIGHT
EAST, NORTHWARDS = (values.astype(np.float32) for values in np.meshgrid(_east, _north))


def small(picture: np.ndarray) -> np.ndarray:
    return cv2.resize(picture, (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)


def sheet(name: str) -> np.ndarray:
    return read(made("body", f"{name}.png")).astype(np.float32) / 255


def differ(one: np.ndarray, other: np.ndarray) -> np.ndarray:
    return small(cv2.dilate(np.abs(one - other).max(2), np.ones((9, 9))))


def clouds(seed: int, size: float) -> np.ndarray:
    noise = blur(np.random.default_rng(seed).random((HEIGHT, WIDTH)).astype(np.float32), size)
    return (noise - noise.min()) / (noise.max() - noise.min())


def sometime(calm: tuple[float, float], noise: np.ndarray) -> np.ndarray:
    """Some moment of a calm while, not everywhere the same."""
    return calm[0] + (calm[1] - calm[0]) * np.clip(noise * 1.3 - 0.15, 0, 1)


def covers_of(film: str) -> np.ndarray:
    covers = np.load(made(film, f"{film}/covers.npy"))
    frame = Frame(FILM_SCALE)
    finer = covers.shape[2] / frame.width
    x, y = (EAST - frame.WEST) * FILM_SCALE * finer - 0.5, (frame.NORTH - NORTHWARDS) * FILM_SCALE * finer - 0.5
    return np.stack([cv2.remap(one.astype(np.float32) / 255, x, y, cv2.INTER_LINEAR, borderValue=0) for one in covers])


def when_hidden(covers: np.ndarray, first: float, last: float, calm: tuple[float, float]) -> np.ndarray:
    """The last moment between two seconds in which a spot is well hidden, or that in which it is hidden best. In the
    open, some moment of a calm while."""
    count = len(covers)
    times = np.arange(count) / FRAMES_A_SECOND
    hidden = np.where(((times >= first) & (times <= last))[:, None, None], covers, -1)
    best, well = hidden.max(0), hidden > 0.90
    latest = np.maximum(count - 1 - np.argmax(well[::-1], 0) - 3, np.argmax(well, 0))
    when = np.where(well.any(0), latest, hidden.argmax(0)).astype(np.float32) / FRAMES_A_SECOND
    # What stays hidden for good may change in good time.
    when = np.where((covers[-1] > 0.93) & well.any(0), np.minimum(when, last - 0.4), when)
    open_ = sometime(calm, 0.55 * clouds(4, 16) + 0.45 * clouds(5, 5))
    return cv2.medianBlur(np.where(best < 0.55, open_, when).astype(np.float32), 3)


def together(when: np.ndarray, misty: np.ndarray, calm: tuple[float, float]) -> np.ndarray:
    """Mist comes and goes softly. Of what is solid neighbours change nearly together, so that no outline of what hid
    them is left standing."""
    solid = (~misty).astype(np.float32)
    even = blur(np.where(misty, 0, when).astype(np.float32) * solid, 1.4) / np.maximum(blur(solid, 1.4), 1e-3)
    return np.where(misty, sometime(calm, 0.6 * clouds(14, 26) + 0.4 * clouds(15, 11)), even).astype(np.float32)


def of_clods(clods: Clods) -> np.ndarray:
    """The second from which on the film holds the clod that lies at a spot of the coast."""
    since = np.where(clods.since < NEVER - 1, clods.since, 0).astype(np.float32)
    x = np.float32((EAST - Frame.WEST) * FILM_SCALE - 0.5)
    y = np.float32((Frame.NORTH - NORTHWARDS) * FILM_SCALE - 0.5)
    held = cv2.remap(cv2.dilate(since, np.ones((5, 5))), x, y, cv2.INTER_NEAREST)
    return cv2.dilate(held, np.ones((3, 3)))


def rises() -> np.ndarray:
    when = when_hidden(covers_of("rise"), 4.6, 9.9, (5.6, 6.7))
    coast, lake = (small(made_mask(name)) for name in ("coast", "lake"))
    held = of_clods(Clods(Figure(Frame(FILM_SCALE))))
    when = np.where(coast > 0.02, 4.76, when)
    when = np.where((coast > 0.45) & (held > 0), held + BEGINS_BEFORE, when)
    # The lake runs dry from its shore to its middle.
    x, y = (EAST - WEST) / UNIT, (NORTH - NORTHWARDS) / UNIT
    across, down = TRACED["land"]["lake"]
    inwards = np.clip(1.15 - np.hypot((x - across) / 138, (y - down) / 62), 0, 1.15) / 1.15
    return np.where(lake > 0.01, 0.55 + 1.9 * inwards + 0.25 * (clouds(7, 4) - 0.5), when)


if __name__ == "__main__":
    folder = art_folder("wonders")
    standing, asleep = sheet("standing-in"), sheet("open")
    lands = {"rise": differ(untouched_sheet(), standing)} | dict.fromkeys(("lie", "wake"), differ(standing, asleep))
    with_deer, without = small(asleep), small(standing)
    saturation = (with_deer.max(2) - with_deer.min(2)) / np.maximum(with_deer.max(2), 0.02)
    misty = (with_deer @ LUMA - without @ LUMA > 0.018) & (saturation < 0.60) & (with_deer @ LUMA > 0.17)
    misty = blur(np.float32(misty), 3) > 0.22
    foam = cv2.dilate(small(made_mask("foam")), np.ones((5, 5))) > 0.05

    covers = covers_of("lie")
    lies = when_hidden(covers, 4.4, 7.4, (5.2, 6.4))
    lies = np.where(foam, when_hidden(covers, 1.6, 4.4, (2.0, 2.6)), lies)
    whens = {
        "rise": rises(),
        "lie": together(lies, misty & ~foam, (2.7, 4.5)),
        "wake": together(when_hidden(covers_of("wake"), 3.9, 6.4, (4.1, 5.0)), misty, (4.1, 5.0)),
    }
    channels = []
    for film, when in whens.items():
        changes = grown(lands[film] > 0.012, np.ones((5, 5)))
        channels.append(np.where(changes, np.clip(when / TOLD["scenes"][film] * LAST, 0, LAST), NOTHING))
    picture = np.uint8(np.round(np.stack(channels, -1)))
    # From afar the land under it is a trace darker than the tiles. So it comes where the deer itself lies or its shadow
    # is dark, and not under a faint shadow on the open sea.
    whole, plain = (
        small(np.load(made("land", f"resting-{name}.npy"))[..., 3].astype(np.float32) / 255)
        for name in ("whole", "plain")
    )
    deer = (cv2.dilate(plain, np.ones((3, 3))) > 0.01) | (whole > 0.3)
    picture[..., 2] = np.where(deer & (picture[..., 2] > LAST), ONLY_DEER, picture[..., 2])
    out = folder / "deer-times.webp"
    Image.fromarray(picture).save(out, lossless=True, quality=100, method=6)
    print(f"{out.name}: {out.stat().st_size // 1024} KB")
