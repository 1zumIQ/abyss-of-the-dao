"""Draws those who walk through the streets of the city, eight steps of each: three pilgrims and a camel with its load.

`CITY_SHEET` in the map's code says where on the sheet each step lies. On the map they are only a few pixels high, so
they are flat shapes with a dark edge, and one warm light on them from the left.
"""

import math

import numpy as np

from shapes import CIRCLE, HERE, Drawing, moved
from sheet import HEIGHT, SHEET, WIDTH

WARM, SHADE, INK = "#ffd38a", "#31191a", "#231823"
# Coat, lining and lit edge of each pilgrim.
CLOTHES = [("#98331c", "#51262b", "#ff9951"), ("#224248", "#1b2434", "#8eb8a9"), ("#de963a", "#91442a", "#ffdb86")]


def swing(t: float) -> float:
    return math.sin(t * 2 * math.pi)


def dot(place: np.ndarray, right: float, down: float, wide: float, high: float) -> np.ndarray:
    """Where the circle goes to become an ellipse."""
    return moved(place, right, down) * [[wide, wide, 1], [high, high, 1]]


def pilgrim(drawing: Drawing, place: np.ndarray, t: float, who: int) -> None:
    coat, lining, lit = CLOTHES[who]
    s = swing(t)
    drawing.shape(CIRCLE, "#54352b", opacity=0.49, place=dot(place, 29, 56, 16, 2))
    drawing.shape("M15 57L24 53 41 48 43 51 25 57Z", "#54352b", opacity=0.4, place=place)
    for leg in (-1, 1):
        drawing.line(f"M19 38L{19 + leg * s * 7} {54 - max(0, swing(t + 0.25) * leg) * 2}h3", INK, 4, place=place)
    body = moved(place, 0, 2 * abs(s))
    drawing.shape(CIRCLE, SHADE, place=dot(body, 19, 13, 5.8, 7))
    robe = f"M13 17Q21 13 25 19L28 30 25 33Q24 37 {29 + 2 * s} 48Q16 54 5 48Q12 39 12 29L8 36 6 29Z"
    drawing.shape(robe, coat, (INK, 1.7), place=body)
    drawing.shape("M16 19L20 25 23 36 26 47 14 50 16 36 13 33Z", lining, place=body)
    drawing.line("M17 18Q10 17 10 27M10 39L6 47", lit, 2.4, place=body)
    drawing.shape("M12 29L24 27 24 32 10 33Z", INK, place=body)
    drawing.shape(f"M23 17Q30 25 {28 - 4 * s} 31L{24 - 5 * s} 36 21 31Z", coat, (lining, 2), place=body)
    drawing.line("M20 18L16 26 11 30", WARM, 1.5, place=body)
    if who == 0:
        drawing.shape(CIRCLE, INK, place=dot(body, 19, 7, 3.5, 4))
        drawing.line("M13 11Q14 6 18 7", WARM, 1, place=body)
    elif who == 1:
        drawing.shape("M7 12Q13 10 19 4Q23 8 30 11Q21 15 7 12Z", "#9c5c2e", (INK, 1), place=body)
        drawing.line("M8 12L19 5", WARM, 2, place=body)
    else:
        drawing.shape("M10 14Q12 4 22 6L26 11 14 13Z", "#cd5b26", (SHADE, 1), place=body)
        drawing.line("M11 11Q13 6 21 7", WARM, 2, place=body)
        drawing.line("M27 27L30 19 30 53", "#482517", 2, place=body)


def leg(drawing: Drawing, place: np.ndarray, t: float, sinks: float, fore: bool, near: bool) -> None:
    t += (0.14 if fore else 0) + (0 if near else 0.5)
    hip, ground = (78 if fore else 33) + (5 if near else 0), 86 if near else 83
    forward, lifted = swing(t), max(0, swing(t + 0.25))
    foot = hip + forward * 11 + (2 if fore else -3)
    knee = hip + forward * 6 + (3 if fore else -5) + lifted * (2 if fore else -6)
    dark, light = ("#48271f", "#9b522d") if near else ("#281a22", "#513029")
    shin = f"M{hip} {51 + sinks}L{knee} {68 - lifted * 4}L{foot} {ground - 9 * lifted}h4"
    drawing.line(shin, dark, 4.2, place=place)
    drawing.line(f"M{hip - 2} {47 + sinks}L{knee - 1} {67 - lifted * 4}", light, 4.7, place=place)
    drawing.line(f"M{foot - 2} {ground - lifted * 9 - 7}l2 6h4", SHADE, 3.7, place=place)


def camel(drawing: Drawing, place: np.ndarray, t: float) -> None:
    drawing.shape(CIRCLE, "#573330", opacity=0.46, place=dot(place, 70, 85, 50, 3.5))
    drawing.shape("M26 86L56 81 111 73 137 76 67 85Z", "#533329", opacity=0.43, place=place)
    sinks = swing(t * 2) * 1.9
    body = moved(place, 0, sinks)
    for fore in (False, True):
        leg(drawing, place, t, sinks, fore, near=False)
    drawing.line(f"M25 39Q11 41 {15 + 5 * swing(t)} 65", "#553021", 2.6, place=body)
    trunk = (
        "M22 45Q19 33 30 29Q34 13 39 16Q44 19 50 29Q57 29 61 19Q68 10 75 27L85 33Q89 46 99 36Q102 30 101 18"
        "L105 10 111 17Q109 38 105 48Q97 61 85 50L79 60Q66 52 49 57L33 60Q23 57 22 45Z"
    )
    drawing.shape(trunk, "#97502c", (SHADE, 2.5), place=body)
    belly = "M22 45Q31 55 49 44L84 42Q88 49 98 47Q105 43 109 27Q107 58 90 54L82 50 79 59 66 53 47 56 37 60 30 58Z"
    drawing.shape(belly, "#502921", place=body)
    drawing.line("M23 40Q21 31 30 29L37 17 40 19M57 26Q66 10 72 24M87 37Q95 48 100 34L102 19", WARM, 2.8, place=body)
    # The cloth over its back, and the bales on that.
    drawing.shape("M30 31L77 26 81 50 38 55Z", "#7b1b1d", ("#401c20", 2), place=body)
    drawing.line("M38 51L78 47", "#efb043", 3, place=body)
    drawing.shape("M39 26L53 19 69 20 76 33 66 44 39 46Z", "#633821", (SHADE, 2), place=body)
    drawing.shape("M32 29L52 25 58 41 38 44Z", "#c16b2d", (SHADE, 2), place=body)
    drawing.line("M33 29L50 26M40 27L45 42M62 22L68 40", "#fed582", 2, place=body)
    drawing.shape("M67 29L84 27 86 43 72 46Z", "#334248", (SHADE, 2), place=body)
    drawing.line("M69 29L83 28M77 28L79 43", "#dc9f51", 2, place=body)
    for fore in (False, True):
        leg(drawing, place, t, sinks, fore, near=True)
    head = moved(place, 0, swing(t + 0.14) * 1.8)
    skull = "M102 20L100 8 105 10 108 8 113 12 123 14Q126 16 123 20L110 19 107 24Z"
    drawing.shape(skull, "#85512d", (SHADE, 1.8), place=head)
    drawing.line("M101 9L104 11 109 9 115 13 123 15", WARM, 2, place=head)
    drawing.shape(CIRCLE, INK, place=dot(head, 110, 14, 1.7, 1.7))
    drawing.line("M119 13L117 20L104 18", "#d33920", 2, place=head)
    drawing.line("M118 19Q101 54 84 31", "#502821", 1.6, place=head)


def travellers() -> np.ndarray:
    """All of them on an empty sheet: their colours and how much they cover."""
    drawing = Drawing(WIDTH, HEIGHT)
    for step in range(SHEET["steps"]):
        place, t = moved(HERE, SHEET["stride"] * step, 0), step / SHEET["steps"]
        for who in range(len(CLOTHES)):
            pilgrim(drawing, moved(place, SHEET["abreast"] * who, SHEET["pilgrims"]), t, who)
        camel(drawing, moved(place, 0, SHEET["camel"]), t)
    return drawing.picture()
