"""Draws what the image models were shown before they painted the city.

    uv run city/plan.py city|ruins

  city    its plan over the dunes: simple blocks that say where everything stands, how large it is, and from where one
          looks at it. The dunes without it go with that, to show how they are painted
  ruins   pieces cut out of the finished `city`, faded and laid where they are still to stand, and traces of its roads

Writes `<name>-before.webp`, and with the plan `dunes.webp`, to .daoyuan/world-map/city, where `kit/paint.py` finds
them.
"""

import math
import sys

import cv2
import numpy as np

from kit.chart import chart
from kit.facts import facts
from kit.paths import MADE
from kit.pictures import keep
from shapes import HERE, Drawing, moved
from sheet import HEIGHT, TRACED, WIDTH, painting, whole

WEST, SOUTH, EAST, NORTH = facts()["city"]["body"]
FRONT, SIDE, TRIM, DARK, EDGE = "#e2b274", "#8b5f47", "#ffda8c", "#4f3d36", ("#624431", 1.5)
GREY, GOLD = "#62584e", "#e7a341"

# ---- The plan, in pixels of its own: so many make a map unit

PLAN = 1.28
# fmt: off
ROADS = [
    ("M250 546Q378 504 478 560L955 447", 12), ("M180 712Q300 680 374 711T590 650L1009 484", 32),
    ("M385 520L878 653", 17), ("M555 462L1040 601Q1174 636 1310 540", 16), ("M758 669L1132 522", 15),
]
# The nearest corner of each house, and how far it goes to both sides from there. From the back to the front.
HOUSES = [
    (805, 360, 36), (576, 453, 28), (1045, 448, 29), (431, 523, 20), (490, 497, 16), (499, 553, 32), (609, 511, 27),
    (648, 481, 19), (675, 523, 24), (704, 500, 17), (728, 522, 18), (753, 539, 32), (850, 575, 21), (824, 604, 26),
    (910, 562, 25), (1003, 539, 21), (1084, 514, 34), (1162, 506, 24), (980, 596, 28), (950, 610, 16), (1029, 568, 28),
    (883, 633, 23), (771, 624, 20), (747, 652, 27), (661, 570, 38), (536, 598, 31), (560, 579, 20), (485, 572, 15),
]
SIDE_HALLS = [(811, 454, 35), (961, 455, 35), (769, 490, 34), (991, 494, 32)]
# The same, and then how high each is and in how many storeys.
PAGODAS = [(890, 355, 37, 116, 4), (622, 523, 38, 188, 6), (1115, 529, 29, 123, 4)]
WALL_TOWERS = [(335, 550, 34), (458, 598, 25), (738, 708, 35), (883, 653, 22), (1052, 587, 32), (1230, 519, 33)]
PILLARS = [(476, 694), (481, 649), (414, 704), (1085, 600)]
# fmt: on


def polygon(*spots: tuple[float, float]) -> str:
    return "M" + "L".join(f"{right} {down}" for right, down in spots) + "Z"


def block(plan: Drawing, x: float, y: float, wide: float, deep: float, high: float) -> None:
    """Two walls that meet in the nearest corner, with windows if they are high enough, and what lies on top of them."""
    plan.shape(polygon((x - wide, y - deep), (x, y), (x, y - high), (x - wide, y - high - deep)), FRONT, EDGE)
    plan.shape(polygon((x, y), (x + wide, y - deep), (x + wide, y - high - deep), (x, y - high)), SIDE, EDGE)
    for window in range(-2, 3) if high > 17 else ():
        left, down = x + window * wide / 3 - 3, y - abs(window * deep / 3) - 2
        plan.shape(f"M{left} {down}v{-0.55 * high}q3-8 6 0v{0.55 * high}Z", DARK, EDGE)
    top = y - high
    plan.shape(polygon((x - wide, top - deep), (x, top - 2 * deep), (x + wide, top - deep), (x, top)), TRIM, EDGE)


def hall(plan: Drawing, x: float, y: float, wide: float, deep: float, high: float, roof: str) -> None:
    """A block under a roof that is curved up to its ridge."""
    block(plan, x, y, wide, deep, high)
    far, eaves = 1.14 * wide, y - high + 2
    left, right = (x - far, eaves - deep - 6), (x + far, eaves - deep - 6)
    plan.shape(polygon(left, (x, eaves - 2 * deep - 7), right, (x, eaves)), DARK, EDGE)
    plan.shape(polygon(left, (x, eaves - 2 * deep - 15), right, (x, eaves - 3)), "#655040", (TRIM, 2))
    rise = 1.1 * deep + 19
    curve = f"q{0.76 * far} 2 {far} {-rise}q{0.42 * far} {deep + 18} {far} {rise}"
    plan.shape(f"M{left[0]} {left[1]}{curve}L{x} {eaves - 3}Z", roof, (TRIM, 2))


def pagoda(plan: Drawing, x: float, y: float, wide: float, high: float, storeys: int) -> None:
    for storey in range(storeys):
        narrower = wide * (1 - 0.065 * storey)
        hall(plan, x, y - storey * high / storeys, narrower, 0.25 * narrower, high / storeys, GOLD)
    plan.shape(f"M{x - 5} {y - high - 17}l5-38 5 38Z", TRIM, EDGE)


def wall(plan: Drawing, x: float, y: float, to: float, down: float, high: float = 34) -> None:
    plan.shape(polygon((x, y), (to, down), (to, down - high), (x, y - high)), FRONT, EDGE)
    back = (to + 12, down - high - 5), (x + 12, y - high - 5)
    plan.shape(polygon((x, y - high), (to, down - high), *back), TRIM, EDGE)
    slope = (down - y) / (to - x)
    count = abs(to - x) // 15
    for merlon in range(count):
        right = (to - x) * merlon / count
        plan.shape(f"M{x + right} {y + slope * right - high}v-6l8 {8 * slope}v6Z", FRONT, EDGE)


def plan_of_city() -> Drawing:
    plan = Drawing(round((EAST - WEST) * PLAN), round((NORTH - SOUTH) * PLAN))
    plan.shape("M331 551L803 352 1235 517 738 708Z", "#dfb27a", EDGE)
    wall(plan, 335, 550, 805, 357)
    wall(plan, 805, 357, 1230, 519)
    for path, width in ROADS:
        plan.line(path, "#916746", width + 4)
        plan.line(path, "#f9d594", width)
    for x, y, wide in HOUSES:
        hall(plan, x, y, wide, 0.34 * wide, 0.9 * wide, GREY)
    # The palace on its two terraces.
    block(plan, 881, 541, 163, 0.365 * 163, 34)
    block(plan, 881, 498, 124, 0.365 * 124, 29)
    for x, y, wide in SIDE_HALLS:
        hall(plan, x, y, wide, 9, 30, GOLD)
    hall(plan, 884, 462, 84, 30, 55, GOLD)
    hall(plan, 884, 406, 58, 23, 35, GOLD)
    for one in PAGODAS:
        pagoda(plan, *one)
    wall(plan, 738, 708, 1230, 519)
    wall(plan, 335, 550, 738, 708)
    for x, y, wide in WALL_TOWERS:
        block(plan, x, y, wide, 0.365 * wide, 43)
        hall(plan, x, y - 36, 0.86 * wide, 9, 23, GREY)
    # The gate.
    block(plan, 596, 669, 91, 0.365 * 91, 59)
    plan.shape("M546 650v-24a1 1 0 0 1 32 4v34Z", DARK, EDGE)
    hall(plan, 596, 613, 69, 22, 43, GOLD)
    hall(plan, 596, 570, 46, 16, 24, GOLD)
    for x, y in PILLARS:
        block(plan, x, y, 10, 3.65, 4)
        block(plan, x, y - 4, 6, 3, 50)
        block(plan, x, y - 53, 11, 0.365 * 11, 6)
    return plan


# ---- What is left of it, in pixels of the sheet


def dunes(fine: float) -> np.ndarray:
    """The land as it is, with so many pixels for each map unit."""
    return whole(chart(WEST, SOUTH, EAST, NORTH, fine))


def faded(picture: np.ndarray) -> np.ndarray:
    """What the sun and the sand leave of its colours."""
    grey = (picture.max(2) + picture.min(2))[..., None] / 2
    return 0.8 * (grey + 0.28 * (picture - grey)) + 0.2 * np.array([112, 159, 202])


def stones() -> np.ndarray:
    told = TRACED["before"]
    signs = Drawing(WIDTH, HEIGHT)
    for road in told["roads"]:
        signs.line(road["path"], "#81593e", road["width"] + 4, 0.36)
        signs.line(road["path"], "#f4c78a", road["width"], 0.36)
        signs.line(road["path"], "#985438", road["width"] * 0.3, 0.12)
    signs.shape(told["shade"], "#734f38", opacity=0.5)
    signs.shape(told["arch"], "#916d49", ("#563c32", 1))
    picture = signs.over(dunes(WIDTH / (EAST - WEST)))

    city = faded(painting("city"))
    for piece in told["pieces"]:
        place = moved(HERE, *piece.get("moved", (0, 0)))
        if "leans" in piece:
            angle, (x, y) = math.radians(piece["leans"]["by"]), piece["leans"]["around"]
            turn = np.array([[math.cos(angle), -math.sin(angle)], [math.sin(angle), math.cos(angle)]])
            place = moved(np.column_stack([turn, moved(place, x, y)[:, 2]]), -x, -y)
        stands = Drawing(WIDTH, HEIGHT)
        stands.shape(piece["outline"], place=place)
        # OpenCV counts from the middle of a pixel.
        there = cv2.warpAffine(city, moved(place, 0.5, 0.5) - [[0, 0, 0.5], [0, 0, 0.5]], (WIDTH, HEIGHT))
        picture += (there - picture) * stands.cover[..., None]

    rubble = Drawing(WIDTH, HEIGHT)
    for x, y in told["rubble"]:
        for stone in range(7):
            right, down, high = x + 45 * math.sin(2 * stone**2), y + 5 * math.sin(33 * stone), 5 + 3 * math.sin(stone)
            rubble.shape(f"M{right} {down}l5 {-high} 9 1 3 {high}-7 2Z", "#775239", ("#b38254", 1))
    return rubble.over(picture)


if __name__ == "__main__":
    folder = MADE / "city"
    if sys.argv[1] == "city":
        land = dunes(PLAN)
        keep(np.uint8(land), folder / "dunes.webp")
        keep(np.uint8(whole(plan_of_city().over(land))), folder / "city-before.webp")
    else:
        keep(np.uint8(whole(stones())), folder / "ruins-before.webp")
