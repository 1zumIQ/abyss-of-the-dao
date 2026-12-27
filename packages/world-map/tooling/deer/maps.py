"""Maps of how the changed land moves: for the two wide windows of the map over it, and for a closer one over each tree
of the deer. After `resting.py`.

    uv run packages/world-map/tooling/deer/deer.py maps [FOLDER]

**Needed again whenever `art/motion/wide-e10.avif` or `wide-e20.avif` changes**, for what is not new comes from these.
Writes `motion/*.avif` and `fronts/*.avif` into `art/changed`, or into another folder. A map holds three squares one
under the other, as in `render/shaders`: the flow (128 stands still, red runs east, green north, and the lower blue is
the farther from the shore), how much mist hangs there, and how far leaves give way. A front outlines what stands before
the water, as finely as it is painted.
"""

import sys
from functools import cached_property
from pathlib import Path

import cv2
import numpy as np
from body import Body
from motion import Motion
from PIL import Image
from space import ABOVE, ART, MADE, NORTH, SHEET_SCALE, UNIT, WEST, blur, eased, sheet_grid
from surroundings import known, made_mask
from tracing import distances
from water import lake_when_turned

SIDE, FRONT_SIDE = 1024, 2048
WIDE, CLOSE = ("wide-e10", "wide-e20"), ("deer-west", "deer-east")
STILL, LUMA = 128, np.float32([0.114, 0.587, 0.299])
# Water smaller than this, in square map units, is no sea.
LEAST_SEA = 60_000


def window_grid(name: str, side: int) -> tuple[np.ndarray, np.ndarray]:
    """East and north of the pixels of a window."""
    east, north, half = known()["windows"][name]
    y, x = np.mgrid[0:side, 0:side].astype(np.float32)
    return east - half + (x + 0.5) / side * 2 * half, north + half - (y + 0.5) / side * 2 * half


def published_map(name: str) -> np.ndarray:
    return np.asarray(Image.open(ART / f"motion/{name}.avif").convert("RGB"))


def on_window(sheet: np.ndarray, east: np.ndarray, north: np.ndarray) -> np.ndarray:
    """What a sheet of the canvas shows in a window."""
    soft = blur(sheet, max(0.3, 0.5 * (east[0, 1] - east[0, 0]) * SHEET_SCALE))
    x, y = (east - WEST) * SHEET_SCALE - 0.5, (NORTH + ABOVE * UNIT - north) * SHEET_SCALE - 0.5
    return cv2.remap(soft, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)


def disc(size: int) -> np.ndarray:
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))


def grown(mask: np.ndarray, pixels: int) -> np.ndarray:
    return cv2.dilate(mask, np.ones((pixels, pixels), np.uint8))


def closed(mask: np.ndarray, pixels: int) -> np.ndarray:
    return cv2.morphologyEx(np.uint8(mask), cv2.MORPH_CLOSE, np.ones((pixels, pixels), np.uint8))


class Land:
    """The changed land on sheets of the canvas: its colours, and how much of what there is."""

    def __init__(self) -> None:
        self.x, self.y = sheet_grid()
        self.colours = cv2.imread(str(MADE / "resting.png")).astype(np.float32) / 255
        self.without_deer = cv2.imread(str(MADE / "open.png")).astype(np.float32) / 255
        self.deer = np.load(MADE / "resting-whole.npy")[..., 3].astype(np.float32) / 255
        self.trees, self.crown = (
            np.load(MADE / f"resting-{n}.npy").astype(np.float32) / 255 for n in ("trees", "crown")
        )
        self.coast, lake = made_mask("coast"), made_mask("lake")
        self.new = np.clip(np.maximum(self.deer, np.maximum(self.coast, lake)), 0, 1)
        blue, green, red = np.moveaxis(self.colours, 2, 0)
        self.leaves = eased((green - np.maximum(red, blue * 0.92) - 0.02) / 0.07) * eased((green - 0.16) / 0.12)
        sea = eased((blue * 0.92 - np.maximum(green, red + 0.02) + 0.012) / 0.03)
        self.sea = np.maximum(blur(self.coast * sea * (1 - self.deer), 2), 0)
        sky = eased((blue - np.maximum(green * 0.99, red + 0.010) - 0.002) / 0.022)
        self.dark_water = sky * eased((0.36 - np.maximum(green, red)) / 0.06)
        self.near_trees = grown(np.float32(self.trees > 0.05), 13)

    @cached_property
    def eye(self) -> np.ndarray:
        """The lake in its head."""
        outline = np.int32([[x * 2, (y + ABOVE) * 2] for x, y in eye_asleep()[::6].round(2)])
        mask = np.zeros(self.deer.shape, np.uint8)
        cv2.fillPoly(mask, [outline], 255)
        return blur(mask.astype(np.float32) / 255, 2)

    # Here nothing but open water can be dark: behind the forest in the north and behind the head in the east. Below a
    # certain line it is the bay.
    @cached_property
    def behind(self) -> np.ndarray:
        return (self.y < 760) | ((self.x > 1700) & (self.y < 1200))

    @cached_property
    def open_behind(self) -> np.ndarray:
        """Where the land without the deer shows the sea behind itself."""
        blue, other = self.without_deer[..., 0], np.maximum(self.without_deer[..., 1], self.without_deer[..., 2])
        mask = closed((blue > other + 0.004) & (other < 0.34) & self.behind, 13)
        return cv2.morphologyEx(mask, cv2.MORPH_OPEN, disc(61))

    @cached_property
    def open_water(self) -> np.ndarray:
        blue, other = self.colours[..., 0], np.maximum(self.colours[..., 1], self.colours[..., 2])
        where = (self.behind | ((self.y > 1196) & (self.coast > 0.3))) & (self.x < 2036)
        dark = closed((blue > other + 0.004) & (other < 0.34) & (self.deer < 0.4) & where, 13)
        # A dark hollow in the forest is no sea.
        return np.where(self.y < 1200, dark & grown(self.open_behind, 25), dark).astype(np.uint8)


def eye_asleep() -> np.ndarray:
    """The outline of the lake in the head that lies there, on the canvas."""
    pose = Motion(Body()).asleep()
    outline = lake_when_turned(pose.turn_of_head())
    return np.stack(
        [pose.head[i, 0] * outline[:, 0] + pose.head[i, 1] * outline[:, 1] + pose.head[i, 2] for i in (0, 1)], 1
    )


class Sea:
    """Where open water lies on the changed land, on a ground that reaches beyond the canvas: outside of what is new as
    before, and there right up to the stone. How the maps show it at a distance from the shore is read from the old."""

    WEST, NORTH, UNIT, WIDTH, HEIGHT = 2850.0, 3300.0, 1.25, 2520, 2120
    STEPS = np.array([0, 4, 8, 14, 22, 32, 46, 64, 90, 130, 200, 400.0])

    def __init__(self, land: Land) -> None:
        old = np.full((self.HEIGHT, self.WIDTH), 3.0, np.float32)
        for name in WIDE:
            east, north, half = known()["windows"][name]
            corner = east - half, north + half, 2 * half
            blue = self.on_ground(published_map(name)[:SIDE, :, 2].astype(np.float32), *corner, -1)
            inner = np.pad(np.ones((SIDE - 40, SIDE - 40), np.float32), 20)
            blue[self.on_ground(inner, *corner) < 0.99] = -1
            old = np.where(blue >= 0, blue, old)
        was = np.uint8(old < 104)
        seas = self.large(was)
        far = self.from_shore(was)
        between = zip(self.STEPS, self.STEPS[1:], strict=False)
        curve = [float(np.median(old[seas & (far > near) & (far <= to)])) for near, to in between]
        curve = np.minimum.accumulate([float(STILL), *curve])

        def ground(sheet: np.ndarray) -> np.ndarray:
            return self.on_ground(sheet.astype(np.float32), WEST, NORTH + ABOVE * UNIT, 2048 * UNIT)

        inside = np.float32(land.x < 2036)
        own = (ground(land.new) > 0.04) & (ground(inside) > 0.5)
        water = np.where(own, np.uint8(ground(land.open_water) > 0.5), was)
        water = np.where(own, cv2.medianBlur(np.uint8(water), 7), water)
        water[ground(land.deer * (1 - land.near_trees)) > 0.45] = 0
        # A tree stands in the water of the map only where there is water behind it.
        tree = ground(np.maximum(land.trees, land.deer * land.near_trees)) > 0.1
        water[tree] = 0
        water[tree & (ground(land.open_behind) > 0.5)] = 1
        water = cv2.morphologyEx(np.uint8(water), cv2.MORPH_OPEN, disc(5))
        ponds = (was > 0) & ~seas & ~own
        water = np.uint8(self.large(water) | ponds)

        blue = np.interp(self.from_shore(water), np.r_[0, (self.STEPS[1:] + self.STEPS[:-1]) / 2], curve)
        blue = np.where(ponds, old, blue)
        to_tree = self.from_shore(np.uint8(~(tree | (ground(land.deer) > 0.45))))
        at_tree = np.interp(to_tree, [0, 1.2, 3, 5], [STILL, 100, 30, 3]) * (grown(np.uint8(tree), 41) > 0)
        share = eased(blur(grown(np.uint8(own), 161).astype(np.float32), 24) * 1.6 - 0.3)
        # With the trees in it, where something is new, and without the trees.
        self.map = np.dstack(
            [
                old * (1 - share) + np.maximum(blue, at_tree) * share,
                np.float32(share > 0.01),
                old * (1 - share) + blue * share,
            ]
        )

    def on_ground(self, picture: np.ndarray, west: float, north: float, side: float, border: float = 0.0) -> np.ndarray:
        fine = picture.shape[1] / side
        east, up = np.meshgrid(
            self.WEST + (np.arange(self.WIDTH) + 0.5) * self.UNIT,
            self.NORTH - (np.arange(self.HEIGHT) + 0.5) * self.UNIT,
        )
        soft = blur(picture, max(0.3, 0.5 * self.UNIT * fine))
        x, y = np.float32((east - west) * fine - 0.5), np.float32((north - up) * fine - 0.5)
        return cv2.remap(soft, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=border)

    def from_shore(self, water: np.ndarray) -> np.ndarray:
        """In map units."""
        return cv2.distanceTransform(water, cv2.DIST_L2, 5) * self.UNIT

    def large(self, water: np.ndarray) -> np.ndarray:
        count, spots, facts, _ = cv2.connectedComponentsWithStats(water, connectivity=4)
        wide = facts[:, cv2.CC_STAT_AREA] * self.UNIT**2 > LEAST_SEA
        return np.isin(spots, [i for i in range(1, count) if wide[i]])

    def at(self, east: np.ndarray, north: np.ndarray) -> list[np.ndarray]:
        x, y = (east - self.WEST) / self.UNIT - 0.5, (self.NORTH - north) / self.UNIT - 0.5
        picture = cv2.remap(self.map, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
        return list(np.moveaxis(picture, -1, 0))


Layers = list[np.ndarray]


def before(name: str) -> Layers:
    """The published map of a wide window: flow, air and leaves."""
    picture = published_map(name)
    return [picture[i * SIDE : (i + 1) * SIDE].astype(np.float32).copy() for i in range(3)]


def going_on(name: str, land: Land, wide: dict[str, Layers]) -> Layers:
    """Over a tree the wide maps go on, and above them lies the dark water behind the forest."""
    east, north = window_grid(name, SIDE)
    dark = on_window(land.dark_water, east, north) * (1 - on_window(land.deer, east, north))
    flow, air, leaves = np.full((SIDE, SIDE, 3), STILL, np.float32), *np.zeros((2, SIDE, SIDE, 3), np.float32)
    flow[..., 2] = np.where(dark > 0.5, 3, STILL)
    for other, layers in wide.items():
        middle_east, middle_north, half = known()["windows"][other]
        x = (east - (middle_east - half)) / (2 * half) * SIDE - 0.5
        y = ((middle_north + half) - north) / (2 * half) * SIDE - 0.5
        inwards = np.minimum(np.minimum(x, SIDE - 1 - x), np.minimum(y - 14, SIDE - 1 - y))
        share = np.clip(inwards / 20, 0, 1)[..., None]
        for own, old in zip((flow, air, leaves), layers, strict=True):
            there = cv2.remap(old, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            own[...] = own * (1 - share) + there * share
    flow[on_window(land.deer, east, north) > 0.5] = STILL
    return [flow, air, leaves]


def changed(name: str, layers: Layers, land: Land, sea: Sea) -> Layers:
    """What is new laid over a map."""
    flow, air, leaves = layers
    east, north = window_grid(name, SIDE)
    unit = 2 * known()["windows"][name][2] / SIDE
    new, deer, wet, eye = (on_window(sheet, east, north) for sheet in (land.new, land.deer, land.sea, land.eye))
    rests = eased(new * 1.6)[..., None]
    flow = flow * (1 - rests) + STILL * rests
    blue, there, free = sea.at(east, north)
    blue = blue if name in WIDE else free
    there = np.where(flow[..., 2] > 132, rests[..., 0], 1) * eased((there - 0.5) * 2)
    flow[..., 2] = flow[..., 2] * (1 - there) + blue * there
    deep = distances(eye)[0] * unit
    flow[..., 2] = np.where(eye > 0.5, np.interp(deep, [0, 4, 14, 26], [STILL, 88, 56, 40]), flow[..., 2])
    if name in WIDE:
        # Behind its trees the old map has mist over the sea with an edge like a cut, which takes the light off the
        # water in a dark patch. Over open water it comes and goes softly there.
        open_, wide = np.float32(blue < 70), 38 / unit
        soft = blur(air[..., 0] * open_, wide) / np.maximum(blur(open_, wide), 0.05)
        here = eased((north - 2230) / 70) * eased((east - 4030) / 90) * eased((5870 - east) / 90) * open_
        air[..., 0] = air[..., 0] * (1 - here) + soft * here
    air = air * (1 - rests)
    on_trees, on_crown = (on_window(sheet * land.leaves, east, north) for sheet in (land.trees, land.crown))
    # The higher up they hang the more they give way.
    high = 54 + 34 * eased((north - 2280) / 380)
    sway = leaves[..., 0] * (1 - eased(deer * 1.4)) * (1 - eased(wet * 2))
    sway = np.maximum(sway, np.maximum(blur(on_trees, 1.2) * high, blur(on_crown, 1.2) * 62))
    leaves[..., 0] = np.clip(sway, 0, 255)
    return [flow, air, leaves]


def fronts(land: Land) -> np.ndarray:
    """The trees that stand before the water, by the very outline with which they lie over the land. Some of them is
    painted in the colour of the sea behind it, or darker. That counts as sea, or it would stay dark where the sea
    shines, but not the furrows in the bark."""
    plain = eased((blur((land.colours - land.without_deer).max(2), 0.8) - 0.022) / 0.05)
    bark = cv2.erode(land.deer, np.ones((9, 9))) > 0.5
    plain = np.maximum(plain, cv2.morphologyEx(plain, cv2.MORPH_CLOSE, disc(11)) * bark)
    return land.deer * grown(np.float32(land.trees > 0.05), 25) * plain


def save(picture: np.ndarray, path: Path, **how) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.uint8(np.clip(picture + 0.5, 0, 255))).save(path, speed=4, **how)
    print(f"{path.parent.name}/{path.name}: {path.stat().st_size // 1024} KB")


if __name__ == "__main__":
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ART / "changed"
    land = Land()
    sea, wide = Sea(land), {}
    for name in WIDE:
        wide[name] = changed(name, before(name), land, sea)
    maps = wide | {name: changed(name, going_on(name, land, wide), land, sea) for name in CLOSE}
    for name, layers in maps.items():
        save(np.vstack(layers), folder / f"motion/{name}.avif", quality=74, subsampling="4:4:4")
    outlines = fronts(land)
    for name in CLOSE:
        front = on_window(outlines, *window_grid(name, FRONT_SIDE))
        save(front * 255, folder / f"fronts/{name}.avif", quality=70)
