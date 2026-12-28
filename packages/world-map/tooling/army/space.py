"""Where everything about the army lies: on the map, and on a view of it."""

import tomllib
from functools import cached_property

import cv2
import numpy as np

from kit import paths
from kit.facts import facts

MADE = paths.MADE / "army"
MADE.mkdir(parents=True, exist_ok=True)
TRACED = tomllib.loads((paths.TOOLING / "army/traced.toml").read_text())
SITE = TRACED["site"]
# What the map knows of it.
TOLD = facts()["army"]

# The painter looks down at 35 degrees and without perspective. In space X goes to the east, Y to the north and Z up, in
# map units, and a spot shows so far to the north: Y times SIN and Z times COS.
SIN, COS = float(np.sin(np.radians(35.0))), float(np.cos(np.radians(35.0)))
TO_PAINTER = np.array([0, -COS, SIN])
# The light falls from the upper left and from before.
TO_LIGHT = np.array([-0.56, -0.42, 0.71])
# So steeply the ice goes up from the valley to the snowfield. Of a step up that slope so much shows on the map, and OUT
# is the way straight out of it.
STEEP = np.radians(70)
SHOWS = float(np.cos(STEEP) * SIN + np.sin(STEEP) * COS)
OUT = np.array([0, -np.sin(STEEP), np.cos(STEEP)])


# Places in space are told from here on the face of the ice: 0 to the north and 0 upwards.
VALLEY = 1400.0
# One map unit up along the slope.
UP = np.array([0, np.cos(STEEP), np.sin(STEEP)])


def on_slope(east, north) -> np.ndarray:
    """The place in space of what shows there on the face of the ice."""
    east, up = np.asarray(east, float), (np.asarray(north, float) - VALLEY) / SHOWS
    return np.stack([east, up * UP[1], up * UP[2]], -1)


def seen(place: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Where a place in space shows on the map, to the east and to the north, and how far it is from the painter."""
    x, y, z = place[..., 0], place[..., 1], place[..., 2]
    return x, VALLEY + y * SIN + z * COS, y * COS - z * SIN


# What happens when, in seconds after the press, and from when until when it is filmed.
TIMES = TOLD["falls"]
FILMED = TOLD["filmedFrom"], TOLD["filmedFrom"] + facts()["films"]["army-fall"]["frames"] / facts()["framesASecond"]
# For how many seconds of that it is worked out where everything is: until snow hides all of it.
FALLS = 6.9
# The ground that the film shows: west, south, east and north, and how many of its pixels are a map unit.
FILM, FILM_SCALE = TOLD["film"], TOLD["filmScale"]
# Its snow is planned on a canvas with so many pixels for a map unit.
CANVAS = 2.0


class View:
    """A piece of the map with so many pixels in a map unit. It begins at its north-western corner."""

    def __init__(self, west: float, south: float, east: float, north: float, scale: float) -> None:
        self.west, self.south, self.east, self.north, self.scale = west, south, east, north, scale
        self.width, self.height = round((east - west) * scale), round((north - south) * scale)
        self.size, self.shape = (self.width, self.height), (self.height, self.width)

    def on(self, spots) -> np.ndarray:
        """Where places of the map lie on it, in pixels."""
        return (np.asarray(spots, float) - [self.west, self.north]) * [self.scale, -self.scale]

    @cached_property
    def places(self) -> tuple[np.ndarray, np.ndarray]:
        """How far to the east and to the north the middle of each pixel lies."""
        x, y = np.arange(self.width) + 0.5, np.arange(self.height) + 0.5
        return np.meshgrid(np.float32(self.west + x / self.scale), np.float32(self.north - y / self.scale))

    def filled(self, outline) -> np.ndarray:
        """1 within an outline of the map and 0 outside."""
        mask = np.zeros(self.shape, np.uint8)
        cv2.fillPoly(mask, [np.int32(np.round((self.on(outline) - 0.5) * 16))], 255, cv2.LINE_AA, 4)
        return mask.astype(np.float32) / 255


def through(points):
    """The height of a line through these places at any distance to the east."""
    xs, ys = np.array(sorted(tuple(point) for point in points), float).T
    return lambda x: np.interp(x, xs, ys)


# The line around the gap in which it lies bare is the map's own.
WALL = TRACED["wall"] | {"outline": TOLD["gap"]}
# How far north the foremost rank and the valley floor lie at any distance to the east.
FRONT, FOOT = through(WALL["front"]), through(WALL["foot"])


def noise(view: View, size: float, seed: int, tall: float = 1.0) -> np.ndarray:
    """Soft clouds of so many map units, and so many times as tall, from -1 to 1. They lie on the map and not on the
    view."""
    west, south, east, north = SITE
    high = size * tall
    grid = np.random.default_rng(seed).uniform(-1, 1, (int((north - south) / high) + 5, int((east - west) / size) + 5))
    x, y = view.places
    at = np.float32((x - west) / size + 1.5), np.float32((north - y) / high + 1.5)
    return cv2.remap(np.float32(grid), *at, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT) * 1.35
