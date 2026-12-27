"""The land as the deer leaves it, without the deer: its coast is broken and its old lake is dry. After `foreground.py`.

    uv run packages/world-map/tooling/deer/deer.py lands

Only what is new differs from the untouched land, to the last pixel. Writes on sheets of the canvas

  open.png                        the land without the deer
  standing-in.png                 the same with the foam around the leg that stands in the sea
  coast.png, lake.png, foam.png   where each of the three is new

and `film-untouched`, `film-open` and `film-coast` in the frame of the films.
"""

import cv2
import numpy as np
from originals import painting, untouched_sheet
from space import MADE, SHEET_HEIGHT, SHEET_WIDTH, UNIT, Frame, blur, bytes_of, eased, sheet_grid
from surroundings import made_mask
from tiles import published
from tracing import TRACED, zone

# The window of the sheet on which the open bay was painted.
BAY_X, BAY_Y, BAY_SIDE = 2160, 2000, 1888
LUMA = np.float32([0.114, 0.587, 0.299])


def in_tone(new: np.ndarray, old: np.ndarray, same: np.ndarray) -> np.ndarray:
    """Takes the slow drift of tone out of a painted window. It is measured where nothing was to change and carried on
    from there into the rest."""

    def smaller(picture: np.ndarray) -> np.ndarray:
        return cv2.resize(picture, None, fx=0.125, fy=0.125, interpolation=cv2.INTER_AREA)

    known = smaller(same.astype(np.float32))
    known = np.where(known > 0.9, known, 0)
    differs = smaller(old - new)
    drift, have = np.zeros_like(differs), np.zeros_like(known)
    for wide in (70 / 8, 70 / 3, 70, 70 * 2.5):
        near = blur(known, wide)
        share = np.clip(near * 5, 0, 1) * (1 - have)
        drift += blur(differs * known[..., None], wide) / (near[..., None] + 1e-5) * share[..., None]
        have += share
    drift /= np.maximum(have, 1e-3)[..., None]
    return np.clip(new + cv2.resize(drift, new.shape[1::-1], interpolation=cv2.INTER_CUBIC), 0, 1)


def mixed(one: np.ndarray, other: np.ndarray, share: np.ndarray) -> np.ndarray:
    return one * (1 - share[..., None]) + other * share[..., None]


def save(name: str, picture: np.ndarray) -> None:
    cv2.imwrite(str(MADE / f"{name}.png"), bytes_of(picture))


if __name__ == "__main__":
    MADE.mkdir(parents=True, exist_ok=True)
    x, y = sheet_grid()
    untouched = untouched_sheet()
    bay = np.s_[BAY_Y : BAY_Y + BAY_SIDE, BAY_X : BAY_X + BAY_SIDE]
    painted = cv2.resize(painting("empty"), (BAY_SIDE, BAY_SIDE), interpolation=cv2.INTER_AREA)
    same = blur(np.abs(painted - untouched[bay]).max(2), 6) < 0.06
    new = untouched.copy()
    new[bay] = in_tone(painted, untouched[bay], same)

    coast = zone(TRACED["land"]["coast"], 7) * (1 - made_mask("foreground") * (1 - eased((x - 1368) / 22)))
    lake = eased((1.42 - np.hypot((x - 1231) / 107.5, (y - 1684) / 50)) / 0.26)
    # The bed of the lake was painted too brown.
    brown = eased((new[..., 2] - new[..., 0] - 0.02) / 0.10) * eased((lake - 0.2) / 0.4)
    new = mixed(new, new.mean(2, keepdims=True) * np.float32([0.96, 0.98, 0.88]) * 0.80, brown)
    opened = mixed(mixed(untouched, new, coast), new, lake)
    standing = painting("standing")
    foam = zone(TRACED["land"]["foam"], 8) * eased(((standing - opened) @ LUMA - 0.02) / 0.1) * eased((y - 1424) / 10)

    save("open", opened)
    save("standing-in", mixed(opened, standing, foam))
    for name, mask in {"coast": coast, "lake": lake, "foam": foam}.items():
        save(name, mask)

    # In the frame of the films, a little finer than these are, with what the map shows around the canvas.
    scale = 0.9
    width, height = round(Frame.EASTWARDS * scale), round(Frame.SOUTHWARDS * scale)
    fine = scale * UNIT

    def in_frame(sheet: np.ndarray, border: int = cv2.BORDER_REPLICATE) -> np.ndarray:
        smaller = cv2.resize(sheet, None, fx=fine / 2, fy=fine / 2, interpolation=cv2.INTER_AREA)
        place = np.float32([[1, 0, 100 / UNIT * fine], [0, 1, (-200 + 240 / UNIT) * fine]])
        return cv2.warpAffine(smaller, place, (width, height), flags=cv2.INTER_LINEAR, borderMode=border)

    east, south = Frame.WEST + Frame.EASTWARDS, Frame.NORTH - Frame.SOUTHWARDS
    around = published(Frame.WEST, south, east, Frame.NORTH, scale) / 255
    columns, rows = 2 * x, 2 * y + 400
    rim = np.minimum(
        np.minimum(eased(columns / 24), eased((SHEET_WIDTH - 1 - columns) / 24)),
        np.minimum(eased(rows / 24), eased((SHEET_HEIGHT - 1 - rows) / 24)),
    )
    inside = in_frame(rim, cv2.BORDER_CONSTANT)[..., None]
    save("film-untouched", around)
    save("film-open", around + (in_frame(opened) - in_frame(untouched)) * inside)
    cv2.imwrite(str(MADE / "film-coast.png"), np.uint8(np.clip(in_frame(coast, cv2.BORDER_CONSTANT), 0, 1) * 255))
    print(f"new are {100 * coast.mean():.1f} % of the canvas for the coast and {100 * lake.mean():.1f} % for the lake")
