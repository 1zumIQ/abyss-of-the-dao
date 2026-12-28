"""Make the three guides named in paintings.toml, including the close crop of the accepted ice."""

import subprocess

import numpy as np

from kit.chart import chart
from kit.facts import facts
from kit.paths import MADE, original
from kit.pictures import keep

bay = facts()["sunset"]
out = MADE / "sunset"
west, _, east, _ = bay["body"]
keep(np.uint8(chart(*bay["body"], bay["wide"] / (east - west)) + 0.5), out / "bay.webp")
keep(np.uint8(chart(-2010, 2650, -810, 3450, 1.28) + 0.5), out / "ridges.webp")

# Use the same enlargement as the original study. Changing the filter changes the fine cracks.
crop = "{width}x{height}+{left}+{top}".format(**bay["glass"])
size = "{wide}x{high}".format(**bay)
subprocess.run(
    [
        "magick",
        original("sunset/ice.webp"),
        "-crop",
        crop,
        "+repage",
        "-resize",
        size,
        "-define",
        "webp:lossless=true",
        out / "glass.webp",
    ],
    check=True,
)
