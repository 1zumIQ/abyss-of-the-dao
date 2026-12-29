"""The saddle on which he stands, under the mist of the valley: its layout for the painter, and from the painting what
the map gets.

    uv run python -m suns.saddle

The flanks of the two hills that meet there are drawn out over the gap, and that is `saddle-guide.webp`, which the
painter paints over. What came back is laid over the land again and gets its colours. `saddle.png` is that. `form.png`
tells how much of it is out of the mist, how late the mist leaves it, and where melt runs in the end. `light.png` tells
which slopes face each sun, by the rule by which the map finds that for all hills around (`SUNS.slopes` in
`art/suns.ts`). All of it goes to `.daoyuan/world-map/suns`.
"""

import tomllib

import cv2
import numpy as np

from kit.chart import chart
from kit.facts import facts
from kit.joining import aligned, toned
from kit.paths import MADE, ORIGINALS, TOOLING, original
from kit.pictures import blur, bytes_of, disc, eased, grey, keep, read

SUNS = facts()["suns"]
FOOT, SLOPES = SUNS["foot"], SUNS["slopes"]
SHAPES = tomllib.loads((TOOLING / "suns/saddle.toml").read_text())
# The ground that the painter sees, three to two, and how many pixels a map unit has there.
WEST, SOUTH, EAST, NORTH = FOOT[0] - 104, FOOT[1] - 98, FOOT[0] + 112, FOOT[1] + 46
FINE = 2400 / (EAST - WEST)
WIDE, HIGH = 2400, 1600
# So many map units more on every side, to take pieces from.
ROOM = 90


def spots() -> tuple[np.ndarray, np.ndarray]:
    """How far to the east and to the north of his spot every pixel lies."""
    y, x = np.mgrid[0:HIGH, 0:WIDE].astype(np.float32)
    return x / FINE + WEST - FOOT[0], NORTH - FOOT[1] - y / FINE


def noise(seed: int, size: float, octaves: int = 4, stretch: float = 1.0) -> np.ndarray:
    """Heights without order, from -1 to 1, with features so many map units wide and `stretch` times as high."""
    source, out, share = np.random.default_rng(seed), np.zeros((HIGH, WIDE), np.float32), 1.0
    for octave in range(octaves):
        across, down = size * FINE / 2**octave, size * stretch * FINE / 2**octave
        grid = source.uniform(-1, 1, (int(HIGH / down) + 4, int(WIDE / across) + 4)).astype(np.float32)
        place = np.float32([[1 / across, 0, 1.37], [0, 1 / down, 1.61]])
        out += share * cv2.warpAffine(grid, place, (WIDE, HIGH), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP)
        share /= 2
    return out / 1.6


def below(x: np.ndarray, y: np.ndarray, line: list = SUNS["crest"]) -> np.ndarray:
    """How far below its crest a spot lies."""
    crest = np.float32(line)
    height = np.interp(x[0], crest[:, 0], crest[:, 1]).astype(np.float32)
    return cv2.GaussianBlur(height[None], (0, 0), 3 * FINE) - y


def drawn_out(around: np.ndarray, x: np.ndarray, y: np.ndarray, aside: tuple[float, float], lean: float) -> np.ndarray:
    """The land that lies so far to the side and up, bent a little, so that no form of it stands there twice."""
    bend = 2.6 * noise(61, 24, 3), 1.8 * noise(63, 24, 3)
    east = x + aside[0] + bend[0]
    north = y + aside[1] + lean * x + bend[1]
    place = (east + FOOT[0] - WEST + ROOM) * FINE, (NORTH - FOOT[1] - north + ROOM) * FINE
    return cv2.remap(around, *map(np.float32, place), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def land_of(room: int = 0) -> np.ndarray:
    return np.float32(chart(WEST - room, SOUTH - room, EAST + room, NORTH + room, FINE)[..., :3]) / 255


def collage() -> np.ndarray:
    around, edge = land_of(ROOM), round(ROOM * FINE)
    land = around[edge : edge + HIGH, edge : edge + WIDE]
    x, y = spots()
    down = below(x, y, SHAPES["collage"]) + 1.0 * noise(3, 11, 4)
    # The spur of the western hill sweeps to the right, and the foot of the eastern one to the left.
    west, east = drawn_out(around, x, y, (-44, 13), 0.10), drawn_out(around, x, y, (49, 6), 0.05)
    meets = eased(x + 9 * noise(5, 22, 3), -16, 26)[..., None]
    body = west + (east - west) * meets
    # Both hills shade it.
    tone = body.mean(2, keepdims=True)
    shaded = np.float32([0.90, 0.86, 0.88]) * (0.80 - 0.10 * eased(down, 0, 10)[..., None])
    body = (tone + (body - tone) * 0.86) * shaded
    deep = SHAPES["deep"]
    seen = eased(down, -0.35, 0.35) * (1 - eased(down + 9 * noise(9, 20, 4), 0.34 * deep, deep))
    # Farther out both hills stay as they are.
    beside = 1 - eased(np.abs(x - 3) + 7 * noise(11, 18, 3), 44, 72)
    seen *= beside
    out = land + (body - land) * seen[..., None]
    # Copper on its crest, in broken strokes, and hardly any where he stands.
    copper = np.float32([0.30, 0.50, 0.78])
    strokes = eased(noise(35, 6, 3, 0.4), 0.05, 0.6) * (0.10 + 0.55 * eased(np.abs(x), 26, 66))
    rim = np.exp(-(((down - 0.7) / 0.75) ** 2)) * strokes * beside
    return np.clip(out + (copper - out) * rim[..., None], 0, 1)


def sparks(picture: np.ndarray) -> np.ndarray:
    """The small glowing dots that are painted all over this land."""
    glow = picture[..., 2] - picture[..., 0]
    return np.uint8((glow > 0.42) & (glow - blur(glow, 2.2 * FINE) > 0.22))


def joined(land: np.ndarray) -> np.ndarray:
    """The painting where it belongs and in the tones of the land, without the sparks that came with the pieces."""
    x, y = spots()
    down = below(x, y)
    new = (down > -8) & (down < 78) & (np.abs(x - 3) < 84)
    painted = np.float32(read(original("suns/saddle.avif"))[..., :3]) / 255
    painted = cv2.resize(painted, (WIDE, HIGH), interpolation=cv2.INTER_CUBIC)
    out = toned(land, aligned(land, painted, ~new), ~new)
    own = cv2.dilate(sparks(land), disc(2 * round(2.5 * FINE) + 1))
    copied = cv2.dilate(sparks(out) * (1 - own), disc(2 * round(1.5 * FINE) + 1))
    return np.float32(cv2.inpaint(bytes_of(out), copied * 255, 9, cv2.INPAINT_TELEA)) / 255


def out_of_mist() -> np.ndarray:
    """How much of each spot can be seen once the mist has parted. It has an edge only where its crest stands before
    the mist. To the front and to both sides it becomes the land, over so long a way that nobody can say where."""
    x, y = spots()
    down = below(x, y)
    crest = eased(down + 0.5 * noise(3, 5, 3), -0.9 - 9 * eased(-x, -8, 26), 0.5)
    front = 1 - eased(down + 13 * noise(9, 26, 4), 24, 66)
    aside = 1 - eased(np.abs(x - 2) + 9 * noise(11, 22, 3), 46, 77)
    aside *= 1 - eased(y, 16, 28)
    return np.float32(crest * front * aside)


def melting() -> np.ndarray:
    """How hot each spot is where melt breaks out: 1 where it is yellow, less where it glows red, and 0 in the rock."""
    out, scale = np.zeros((HIGH, WIDE), np.float32), 8
    x, y = spots()
    # They follow the swells of the ground and lie in no place just as they do in the cliff.
    x, y = x + 1.6 * noise(23, 13, 3), y + 1.0 * noise(25, 13, 3)
    for piece in SHAPES["melt"]:
        (east, north), (wide, high) = piece["from"], piece["half"]
        cliff = np.float32(chart(east - wide, north - high, east + wide, north + high, scale)[..., :3]) / 255
        blue, green, red = np.moveaxis(cliff, 2, 0)
        # Rock in the light of the suns is bright as well, but never as red as this. The hottest spots are nearly white.
        glows = np.maximum(eased(red - blue, 0.32, 0.50), eased(green, 0.72, 0.86))
        # The finest lines would be lost on the way to the map.
        heat = cv2.dilate(glows * np.clip((grey(cliff) - 0.18) / 0.50, 0, 1), disc(3))
        turn = np.radians(piece["turn"])
        right, up = x - piece["to"][0], (y - piece["to"][1]) / SHAPES["flat"]
        own = np.cos(turn) * right + np.sin(turn) * up, np.cos(turn) * up - np.sin(turn) * right
        across = own[0] * (-1 if piece.get("mirror") else 1)
        place = (across + wide) * scale - 0.5, (high - own[1]) * scale - 0.5
        taken = cv2.remap(heat, *map(np.float32, place), cv2.INTER_LINEAR, borderValue=0)
        # Whatever else is in the picture there goes, and no line ends where the piece does.
        inside = 1 - eased(np.maximum(np.abs(across) / wide, np.abs(own[1]) / high), 0.78, 1.0)
        out = np.maximum(out, taken * inside)
    return out


def facing(picture: np.ndarray) -> np.ndarray:
    """Which slopes face the right sun, the middle one and the left one."""
    light = grey(picture)
    near, around, wide = (blur(light, SLOPES[size] * FINE / 2.4) for size in ("near", "around", "wide"))
    above = np.roll(blur(light, SLOPES["above"]["wide"] * FINE / 2.4), round(SLOPES["above"]["up"] * FINE), 0)
    west = eased(near - around, *SLOPES["west"]) + SLOPES["half"] * eased(around - wide, *SLOPES["broad"])
    east = eased(around - near, *SLOPES["east"]) + SLOPES["half"] * eased(wide - around, *SLOPES["broad"])
    north = eased(near - above, *SLOPES["north"]["from"]) * SLOPES["north"]["most"] + SLOPES["north"]["least"]
    return np.float32(np.dstack([east, north, west]) / SLOPES["whole"])


if __name__ == "__main__":
    folder = MADE / "suns"
    keep(bytes_of(collage()), folder / "saddle-guide.webp")
    if (ORIGINALS / "suns/saddle.avif").exists():
        land = land_of()
        bed, seen = joined(land), out_of_mist()
        x, y = spots()
        late = np.hypot(x / 92, y / 76) + 0.10 * noise(45, 15, 4)
        shown = land + (bed - land) * seen[..., None]
        west, south, east, north = SUNS["bed"]
        area = np.float32([[1, 0, (west - WEST) * FINE], [0, 1, (NORTH - north) * FINE]])
        for name, picture, wide in (
            ("saddle", bed, SUNS["paint"]),
            ("light", facing(shown), SUNS["light"]),
            ("form", np.dstack([seen, np.clip(late, 0, 1), melting()]), SUNS["light"]),
        ):
            scale = (east - west) * FINE / wide
            size = wide, round((north - south) * FINE / scale)
            # Each pixel takes in all that it covers.
            soft = blur(np.float32(picture), 0.42 * scale)
            place = np.float32([[scale, 0, area[0, 2] + (scale - 1) / 2], [0, scale, area[1, 2] + (scale - 1) / 2]])
            small = cv2.warpAffine(soft, place, size, flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
            cv2.imwrite(str(folder / f"{name}.png"), bytes_of(small))
            print(name, *size)
