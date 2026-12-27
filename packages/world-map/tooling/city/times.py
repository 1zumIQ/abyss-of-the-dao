"""Says when each stone of the city returns, and which shadows it casts before that: `city-time.avif`.

    uv run city/times.py [FOLDER]

The sheet is half as large as the others, and its colours are numbers. Red is when a spot returns, from the first stone
to the last finial. Green is how dark the shadow there is of what no longer stands. Blue is how high above the ground
that part of it was, for the shadows grow out of the ruins.
"""

import numpy as np

from kit.facts import facts
from kit.pictures import keep_numbers
from restored import city
from shapes import Drawing, moved
from sheet import HEIGHT, TRACED, WIDTH, X, Y, file_of, mask, smaller, soft, whole

# The seconds after the press between which all of it returns.
FIRST, LAST = facts()["city"]["returns"]


def share(x: np.ndarray) -> np.ndarray:
    return np.clip(x, 0, 1)


def chance(one: np.ndarray, other: np.ndarray | float) -> np.ndarray:
    """A number from -0.5 to 0.5 that is always the same for the same two."""
    x = np.sin(one * 1429.331 + other * 973.27) * 5742.731
    return x - np.floor(x) - 0.5


def foot_of_walls(right: float, down: float) -> np.ndarray:
    """The row in which the southern walls stand on the ground. They come down to this corner from both sides."""
    return down - np.where(right > X, (right - X) * 0.326, (X - right) * 0.36)


def returns() -> np.ndarray:
    """The second in which each spot returns. Whatever is built does so from below, course after course."""
    foot = foot_of_walls(792, 768)
    # Each stone has its own moment. They are 26 pixels wide and 13 high, and laid in a bond.
    course = np.floor((foot - Y) / 13)
    stones = np.where(foot > Y, 0.17, 0.09) * chance(np.floor((X + 10 * np.fmod(course, 2)) / 26), course)
    storeys = 0.05 * chance(Y // 25, 1)
    walls = 1.01 + 0.0011 * np.abs(X - 794) + 0.0059 * np.maximum(0, foot - Y) + stones
    gate = 1.6 + 0.82 * share((714 - Y) / 210) + 0.19 * share(1 - np.abs(X - 578) / 100) + stones
    palace = 2.56 + 1.12 * share((558 - Y) / 266) + 0.15 * share(np.abs(X - 892) / 192)
    slope = 1.35 + np.abs(X - 788) * 0.00122 + share((Y - foot) / 85) * 0.72
    parts = {
        "foot": walls,
        "western-wall": walls,
        "eastern-wall": walls,
        "road": 2.75 + share((595 - X) / 387) * 1.29 + chance(X // 23, Y // 13) * 0.08,
        "palace": palace + 0.11 * chance(X // 31, Y // 18),
        "stairs": 2.61 + 0.47 * share((Y - 554) / 35),
        "square": 2.96 + 0.0029 * (877 - X) + chance(X // 18, Y // 9) * 0.13,
        # Their bodies rise with the town around them, and their spires come last.
        "western-pagoda": 3.36 + 0.65 * share((520 - Y) / 156) + 0.87 * share((367 - Y) / 98) + storeys,
        "eastern-pagoda": 3.46 + 0.53 * share((562 - Y) / 157) + 0.72 * share((404 - Y) / 78) + storeys,
        "crown": 3.55 + 1.48 * share((330 - Y) / 189) + storeys,
        "gate": gate,
        "pillar": 1.35 + 0.83 * share((751 - Y) / 132) + stones,
        "slope": slope + chance(X // 16, Y // 16) * 0.05,
        "gateway": 2.15 + 0.38 * share((X - 532) / 70),
    }
    # The houses of the town, from its middle outwards.
    times = 3.33 + 0.72 * share((np.abs(X - 825) + 1.38 * (496 - Y)) / 588) + 0.18 * chance(X // 48, Y // 27)
    for name, when in parts.items():
        times += (when - times) * mask(TRACED["returns"][name]) / 255
    return times


def arrivals() -> np.ndarray:
    """The same in bytes, wherever there is anything of the city, and smooth where one part meets the next."""
    ramp = whole((returns() - FIRST) / (LAST - FIRST) * 255)
    near, wide = soft(ramp, 5.5), soft(ramp, 16)
    # Slivers between two courses go, but each stone keeps something of its own moment.
    seam = 0.44 + 0.46 * share(np.abs(near - ramp) / 40)
    smooth = (1 - seam) * ramp + seam * near
    # The ground comes in one sweep, together with the foot of the walls.
    ground = 0.84 * share((Y - foot_of_walls(795, 766) + 15) / 22)
    cover = city()[..., 3]
    return whole((1 - ground) * smooth + ground * wide) * ((soft(cover, 26) > 0) | (cover > 0))


def tower(drawing: Drawing, place: np.ndarray, storeys: int, wide: float, high: float, spire: bool = True) -> None:
    """The outline of a tower, upwards from its place: storeys with arches, and curved roofs with a bell at each end."""
    eaves, tip = 0.48 * high, 0.66 * high
    for storey in range(storeys):
        wall, doors = f"M{-0.7 * wide} 0h{1.4 * wide}v{0.55 * high}h{-1.4 * wide}Z", 3 if storey < 2 else 1
        for door in range(doors):
            middle, half = wide * (-0.65 + 1.3 * (door + 0.5) / doors), min(0.12 * high, 0.27 * wide / doors)
            wall += f"M{middle - half} 0v{0.29 * high}a1 1 0 0 0 {2 * half} 0L{middle + half} 0Z"
        drawing.shape(wall, place=place, holes=True)
        roof = f"M{-wide} {tip}Q{-0.72 * wide} {eaves} 0 {0.95 * high}Q{0.73 * wide} {eaves} {wide} {tip}"
        drawing.shape(f"{roof}L{0.9 * wide} {eaves}H{-0.9 * wide}Z", place=place)
        drawing.shape(f"M{-0.46 * wide} {eaves}h{0.92 * wide}V{0.96 * high}h{-0.92 * wide}Z", place=place)
        for side in (-0.9, 0.9):
            drawing.line(f"M{side * wide} {eaves}v{-0.2 * high}", "#ffffff", 2, place=place)
        place, wide = moved(place, 0, 0.9 * high), 0.93 * wide
    if spire:
        left = f"M{-0.24 * wide} -4Q{-0.22 * wide} 6 -3 {0.6 * high}L0 {1.15 * high}"
        drawing.shape(f"{left}L4 {0.52 * high}Q{0.22 * wide} 7 {0.24 * wide} -4Z", place=place)


def palace(drawing: Drawing, place: np.ndarray) -> None:
    gates = "M-16 0V40a1 1 0 0 0 32 0V0ZM-54 0V32a1 1 0 0 0 18 0V0ZM54 0V32a1 1 0 0 1-18 0V0Z"
    drawing.shape(f"M-120 0V70H-82V93H82V70H120V0Z{gates}", place=place, holes=True)
    for side in (-101, 101):
        tower(drawing, moved(place, side, 62), 1, 37, 45)
    tower(drawing, moved(place, 0, 80), 2, 87, 57, spire=False)
    tower(drawing, moved(place, 0, 167), 2, 58, 42)


def shadows() -> tuple[np.ndarray, np.ndarray]:
    """How dark each spot is, and how high above the ground what darkens it was, both in bytes."""
    dark, height = np.zeros((HEIGHT, WIDTH)), np.zeros((HEIGHT, WIDTH))
    free = 1 - 0.92 * mask(TRACED["stands"]) / 255
    for cast in TRACED["shadows"]:
        (x, y), (right, down), slope = cast["foot"], cast["leans"], cast["slope"]
        drawing, place = Drawing(WIDTH, HEIGHT), np.array([[1, right, x], [slope, down, y]])
        if "tower" in cast:
            tower(drawing, place, *cast["tower"])
        else:
            palace(drawing, place)
        shade = soft(whole(drawing.cover * 255), 1.6) * free
        above = (Y - y - slope * (X - x)) / (down - right * slope) / cast["high"]
        darker = shade > dark
        dark[darker] = whole(shade)[darker]
        height[darker] = whole(share(above) * 0.92 * 255)[darker]
    return dark, height


def times() -> np.ndarray:
    dark, height = shadows()
    return smaller(np.dstack([height, dark, arrivals()]), 2)


if __name__ == "__main__":
    out, sheet = file_of("city-time"), np.uint8(times())
    keep_numbers(sheet, out, quality=88)
    print(f"{out.name}: {sheet.shape[1]} x {sheet.shape[0]}, {out.stat().st_size // 1024} KB")
