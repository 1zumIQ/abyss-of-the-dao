"""Helps to trace the water of a design, strand by strand.

    uv run kun/tracing.py grid leap|crown OUT.png WEST SOUTH EAST NORTH [inked]
    uv run kun/tracing.py light leap|crown

`grid` cuts a piece out of `painted-leap` or `painted-crown`, or of the `inked` one, and lays a grid over it, to read
off where a strand goes: in map units from where the Kun crosses the sea, to the east and up the picture. What was read
off stands in `water/leap.json` and `water/crown.json`. `light` reads how light the design is at each of these spots,
and writes that down there as its third number.
"""

import json
import math
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from kit.facts import facts
from kit.paths import original

# How bright each channel looks.
LUMA = np.float32([0.2126, 0.7152, 0.0722])
# The light is told for a spot about so wide, in map units: what is finer is painted by the brush of the program.
SPOT = 13
# A line of the grid every so many units, and so many pixels to a unit.
STEP, FINELY = 50, 1.8


class Design:
    """A design, and where on it a spot is seen."""

    def __init__(self, name: str, style: str = "painted") -> None:
        self.picture = Image.open(original(f"kun/designs/{style}-{name}.webp")).convert("RGB")
        told = facts()["kun"]["designs"][name]
        west, south, east, north = told["view"]
        self.scale = self.picture.height / (north - south)
        self.middle = (west + east) / 2 - told["crossing"][0], (south + north) / 2 - told["crossing"][1]

    def pixel(self, east: float, up: float) -> tuple[float, float]:
        x, y = (east - self.middle[0]) * self.scale, (up - self.middle[1]) * self.scale
        return self.picture.width / 2 + x, self.picture.height / 2 - y

    def grid(self, west: float, south: float, east: float, north: float) -> Image.Image:
        size = round((east - west) * FINELY), round((north - south) * FINELY)
        box = *self.pixel(west, north), *self.pixel(east, south)
        piece = self.picture.resize(size, Image.Resampling.LANCZOS, box)
        draw, font = ImageDraw.Draw(piece, "RGBA"), ImageFont.load_default(size=20)
        for x in range(math.ceil(west / STEP) * STEP, int(east) + 1, STEP):
            at = (x - west) * FINELY
            draw.line([(at, 0), (at, size[1])], fill=(255, 230, 120, 230 if x % 500 == 0 else 110))
            draw.text((at + 3, 2), str(x), fill=(255, 240, 150), font=font)
        for y in range(math.ceil(south / STEP) * STEP, int(north) + 1, STEP):
            at = (north - y) * FINELY
            draw.line([(0, at), (size[0], at)], fill=(255, 230, 120, 230 if y % 500 == 0 else 110))
            draw.text((3, at + 2), str(y), fill=(255, 240, 150), font=font)
        return piece

    def lit(self, strand: list[list[float]]) -> list[list[float]]:
        """The same strand with how light the design is at each of its spots."""
        if not hasattr(self, "light"):
            light = np.asarray(self.picture, np.float32) @ LUMA / 255
            self.light = cv2.GaussianBlur(light, (0, 0), SPOT * self.scale)
        spots = np.float32([[self.pixel(*spot[:2]) for spot in strand]])
        light = cv2.remap(self.light, spots[..., 0], spots[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        return [[*spot[:2], round(float(own), 2), *spot[3:]] for spot, own in zip(strand, light[0], strict=True)]


def write(path: Path, traced: dict) -> None:
    """A strand to a line, so that one sees in Git which of them has changed."""
    sheets = ",\n".join(
        f"    {json.dumps(name)}: [\n" + ",\n".join(f"      {json.dumps(strand)}" for strand in strands) + "\n    ]"
        for name, strands in traced["sheets"].items()
    )
    tongues = ",\n".join(f"    {json.dumps(name)}: {json.dumps(middle)}" for name, middle in traced["tongues"].items())
    path.write_text(f'{{\n  "sheets": {{\n{sheets}\n  }},\n  "tongues": {{\n{tongues}\n  }}\n}}\n')


if __name__ == "__main__":
    task, name, *words = sys.argv[1:]
    if task == "grid":
        out, west, south, east, north, *style = words
        Design(name, *style).grid(*map(float, (west, south, east, north))).save(out)
    elif task == "light":
        design = Design(name)
        path = Path(__file__).parent / f"water/{name}.json"
        traced = json.loads(path.read_text())
        traced["sheets"] = {own: [*map(design.lit, strands)] for own, strands in traced["sheets"].items()}
        traced["tongues"] = {own: design.lit(middle) for own, middle in traced["tongues"].items()}
        write(path, traced)
    else:
        raise SystemExit(f"It can do grid and light, and no {task}")
