"""The figures with which the army is laid out, cut out of their two sheets: eight soldiers and three banners."""

from dataclasses import dataclass
from functools import lru_cache

import cv2
import numpy as np

from kit.paths import original
from kit.pictures import read


@dataclass(frozen=True, eq=False)
class Figure:
    """A picture as colours times cover and cover, from 0 to 1, and the spot by which it is placed, in its pixels. It is
    `tall` pixels from there to its upper end."""

    picture: np.ndarray
    foot: tuple[float, float]
    tall: float

    @lru_cache(400)  # noqa: B019
    def sized(self, tall: int) -> tuple[np.ndarray, float, float]:
        """The same so many pixels tall, and where its foot is then."""
        share = tall / self.tall
        size = max(1, round(self.picture.shape[1] * share)), max(1, round(self.picture.shape[0] * share))
        how = cv2.INTER_AREA if share < 1 else cv2.INTER_CUBIC
        return (
            np.clip(cv2.resize(self.picture, size, interpolation=how), 0, 1),
            self.foot[0] * share,
            self.foot[1] * share,
        )


def pieces_of(name: str, count: int) -> list[np.ndarray]:
    """What stands by itself on a sheet, row by row, each with a little of the empty ground around."""
    sheet = read(original(f"army/{name}.webp")).astype(np.float32) / 255
    # The painter has left a breath of colour on the ground.
    sheet[..., 3] = np.clip((sheet[..., 3] - 0.06) / 0.90, 0, 1)
    _, labels, facts, _ = cv2.connectedComponentsWithStats(np.uint8(sheet[..., 3] > 0.15))
    largest = np.argsort(-facts[1:, cv2.CC_STAT_AREA])[:count] + 1
    rows = sorted(largest, key=lambda i: (facts[i, cv2.CC_STAT_TOP] // 400, facts[i, cv2.CC_STAT_LEFT]))
    out = []
    for i in rows:
        left, top, wide, high, _ = facts[i]
        spot = np.s_[max(top - 4, 0) : top + high + 4, max(left - 4, 0) : left + wide + 4]
        own = cv2.dilate(np.uint8(labels[spot] == i), np.ones((9, 9))) > 0
        cover = sheet[spot][..., 3:] * own[..., None]
        out.append(np.dstack([sheet[spot][..., :3] * cover, cover]))
    return out


@lru_cache(1)
def soldiers() -> list[Figure]:
    """They stand on the middle of the hinder boot."""
    out = []
    for picture in pieces_of("soldiers", 8):
        rows = np.nonzero(picture[..., 3].max(1) > 0.5)[0]
        boot = np.nonzero(picture[rows[-1] - 24, :, 3] > 0.5)[0].mean()
        out.append(Figure(picture, (float(boot), float(rows[-1])), float(rows[-1] - rows[0])))
    return out


@lru_cache(1)
def banners() -> list[Figure]:
    """They hang from the tip of the pole, and are as tall as that is long."""
    out = []
    for picture in pieces_of("banners", 3):
        rows = np.nonzero(picture[..., 3].max(1) > 0.5)[0]
        tip = np.nonzero(picture[rows[0] + 6, :, 3] > 0.5)[0].mean()
        out.append(Figure(picture, (float(tip), float(rows[0])), float(rows[-1] - rows[0])))
    return out
