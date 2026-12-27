"""What the deer stands in, as far as it changes how one sees it: the ground that hides its foot and swells under it,
the mist of the valley over that, and its shadow on the land.

The map draws the land itself and lifts it by the very same swells, which `known.ts` writes down out of the map's code.
"""

import json
from functools import cached_property, lru_cache

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt
from space import MADE, NORTH, UNIT, WEST, Frame, blur, eased, through, track
from tracing import TRACED, drawn

# The lines along which its body, its thigh and its shin go into the ground, on the canvas.
FOOT = {name: through(points) for name, points in TRACED["foot"].items()}
# The same for what stands before it, and where one sees it meet the ground.
GROUND_BEFORE = through(
    [
        *((0, 1150), (560, 1100), (700, 1160), (800, 1184), (900, 1234), (1000, 1258), (1050, 1335), (1400, 1350)),
        (2048, 1350),
    ]
)
MEETS = through(TRACED["meets"]["line"])
# The ground line of what no dust gets over.
NEVER_BEFORE = 1700


@lru_cache(None)
def known() -> dict:
    """What the map knows of the deer."""
    return json.loads((MADE / "known.json").read_text())


def made_mask(name: str) -> np.ndarray:
    """A mask that another of these programs has made, from 0 to 1."""
    return cv2.imread(str(MADE / f"{name}.png"), cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255


def shifted(picture: np.ndarray, right: float, down: float) -> np.ndarray:
    place = np.float32([[1, 0, right], [0, 1, down]])
    return cv2.warpAffine(picture, place, picture.shape[1::-1], borderMode=cv2.BORDER_CONSTANT)


class Surroundings:
    # Clouds are as wide on every frame, told in pixels of one that is so large.
    CLOUDS_WIDE, CLOUDS_HIGH = 1600, 1368

    def __init__(self, frame: Frame) -> None:
        self.frame = frame
        # Blurs were chosen for a frame of this scale.
        self.soft = frame.scale / 0.6

    def noise(self, seed: int, *layers: tuple[tuple[float, float], float]) -> np.ndarray:
        """Clouds around 0: for each layer how wide and high its spots are, and how much it counts."""
        random = np.random.default_rng(seed)
        clouds = sum(
            strong
            * cv2.resize(
                random.random((max(2, int(self.CLOUDS_HIGH / high)), max(2, int(self.CLOUDS_WIDE / wide)))).astype(
                    np.float32
                ),
                self.frame.size,
                interpolation=cv2.INTER_CUBIC,
            )
            for (wide, high), strong in layers
        )
        return clouds - 0.5 * sum(strong for _, strong in layers)

    @cached_property
    def before(self) -> np.ndarray:
        """What stands before the deer."""
        return self.frame.from_sheet(made_mask("foreground"))

    @cached_property
    def before_asleep(self) -> np.ndarray:
        """What still does where it lies down, for its leg comes to rest before the crest."""
        return self.frame.from_sheet(made_mask("foreground-asleep"))

    def hides(self, scene: str, swell: np.ndarray | None) -> np.ndarray:
        """How much of the deer the map itself hides, for the crowns and crests before it are the map's. There is none
        over the bay, and where it lies its leg comes to rest before the crest."""
        before = self.before if scene == "rise" else self.before_asleep
        return (0.86 * self.lifted(before, swell) * self.over_land).astype(np.float32)

    @cached_property
    def over_land(self) -> np.ndarray:
        """Where the ground before it is no open sea, or becomes that."""
        return 1 - eased((self.frame.corner_x[:1] - 1370) / 40)

    @cached_property
    def before_dust(self) -> tuple[np.ndarray, np.ndarray]:
        """What of the map hides dust: how much of that is at each pixel, and its ground line. These are the hills in
        the west, the range and the coast on the near side, and the pillars of the ruin. All else that hides the deer
        lies flat, and dust goes out over it."""
        ridge = self.frame.from_sheet(made_mask("range"))
        # Some of it creeps over the edge of that and is lost on the slope.
        inside = cv2.distanceTransform(np.uint8(ridge > 0.5), cv2.DIST_L2, 5) / self.frame.fine
        stands = np.maximum(self.before * self.over_land, ridge) * (1 - 0.55 * np.exp(-inside / 26) * (ridge > 0.02))
        lines = np.where(ridge > 0.02, NEVER_BEFORE, MEETS(self.frame.x) + 3)
        for pillar in TRACED["pillars"]:
            outline = np.stack(self.frame.pixel(*np.array(pillar["outline"], float).T), 1)
            shape = drawn(self.frame.shape, outline).astype(np.float32) / 255
            lines, stands = np.where(shape > 0.02, pillar["foot"], lines), np.maximum(stands * (shape < 0.02), shape)
        return stands.astype(np.float32), lines.astype(np.float32)

    @cached_property
    def shows(self) -> dict[str, np.ndarray]:
        """How much of the body, the thigh and the shin shows before the ground; how light the body still is where it
        meets what stands before it (`dusk`), and how much mist lies over its foot (`haze`)."""
        frame, before = self.frame, self.before
        x, y = frame.corner_x[:1], frame.corner_y
        wisps = self.noise(31, ((150, 26), 0.55), ((60, 14), 0.3), ((24, 8), 0.15))
        crumbs = 8 * self.noise(41, ((34, 34), 0.6), ((12, 12), 0.4))
        foot, on_land = FOOT["body"](x), 1 - eased((x - 1350) / 50)
        fades = eased((foot + 16 + wisps * 52 - y) / 30 + 0.5)
        fades = fades * on_land + (1 - on_land) * eased((foot + 30 - y) / 6 + 0.5)
        near = distance_transform_edt(before < 0.5) / frame.fine
        dusk = 1 - 0.55 * np.exp(-near / 13) - 0.22 * np.exp(-near / 52)
        high = np.clip((foot + 22 - y) / 118, 0, 1.4)
        haze = np.clip(0.86 * (1 - eased(high)) ** 1.35 * (0.62 + 1.15 * wisps + 0.15), 0, 0.92) * on_land
        body = (fades * (1 - before)).astype(np.float32)
        beyond = eased((x - 1384) / 14)
        thigh = body * (1 - beyond) + eased((FOOT["thigh"](x) + crumbs - y) / 4 + 0.5) * beyond
        return {
            "body": body,
            "thigh": thigh.astype(np.float32),
            "shin": eased((FOOT["shin"](x) + crumbs - y) / 4 + 0.5).astype(np.float32),
            "dusk": (dusk * (0.66 + 0.34 * eased((foot + 14 - y) / 190))).astype(np.float32),
            "haze": haze.astype(np.float32),
        }

    def swell(self, scene: str, time: float) -> np.ndarray | None:
        """How far the ground is lifted everywhere, in canvas pixels, or nothing where it lies still."""
        lift = None
        x, y = self.frame.corner_x[:1], self.frame.corner_y[:, :1]
        for swell in known()["swells"][scene]:
            high = float(track(np.array([time]), swell["high"])[0]) / UNIT
            if abs(high) < 0.02:
                continue
            high += sum(share * high * np.sin(time * fast + late) for share, fast, late in known()["trembles"])
            east = (np.interp(time, *np.array(swell["east"], float).T) - WEST) / UNIT
            south = (NORTH - swell["north"]) / UNIT
            wide, deep = (reach / UNIT for reach in swell["reach"])
            hill = np.float32(high) * np.exp(-(((x - east) / wide) ** 2)) * np.exp(-(((y - south) / deep) ** 2))
            lift = hill if lift is None else lift + hill
        return None if lift is None else lift.astype(np.float32)

    def lifted(self, picture: np.ndarray, swell: np.ndarray | None) -> np.ndarray:
        """What lies on the ground goes up and down with it."""
        if swell is None:
            return picture
        return cv2.remap(
            picture,
            self.frame.columns,
            self.frame.rows + swell * np.float32(self.frame.fine),
            cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_REPLICATE,
        )

    def shows_at(self, swell: np.ndarray | None) -> dict[str, np.ndarray]:
        """`shows` while the ground is swollen."""
        return self.shows if swell is None else {name: self.lifted(mask, swell) for name, mask in self.shows.items()}

    @cached_property
    def ashore(self) -> np.ndarray:
        """Where its shadow falls on land, and not on water or sky."""
        blue, green, red = (blur(self.of_film("open")[..., i], 1.2 * self.soft) for i in range(3))
        water = eased((blue - np.maximum(green * 0.99, red + 0.010) - 0.002) / 0.022)
        water = water * eased((0.36 - np.maximum(green, red)) / 0.06)
        return blur(1 - water, 5 * self.soft) * eased((self.frame.corner_y - 430) / 160)

    def shade(self, picture: np.ndarray, much: float) -> None:
        """Darkens the land on its lee side, from which its body keeps the light."""
        if much < 0.01:
            return
        frame, fine = self.frame, self.frame.fine / 4
        small = cv2.resize(picture[..., 3], (frame.width // 4, frame.height // 4), interpolation=cv2.INTER_AREA)
        wide = blur(shifted(small, 92 * fine, 34 * fine), 26 * fine)
        dark = np.maximum(wide, 0.8 * blur(shifted(small, 44 * fine, 16 * fine), 12 * fine))
        dark = cv2.resize(dark, frame.size, interpolation=cv2.INTER_LINEAR) * np.float32(0.46 * much)
        picture[..., 3] += dark * self.ashore * (1 - 0.75 * self.before) * (1 - picture[..., 3])

    def of_film(self, name: str) -> np.ndarray:
        """A land, or a mask, as `lands.py` made it for the films."""
        picture = cv2.imread(str(MADE / f"film-{name}.png"), cv2.IMREAD_UNCHANGED).astype(np.float32) / 255
        if picture.shape[:2] == self.frame.shape:
            return picture
        how = cv2.INTER_AREA if picture.shape[1] > self.frame.width else cv2.INTER_CUBIC
        return cv2.resize(picture, self.frame.size, interpolation=how)
