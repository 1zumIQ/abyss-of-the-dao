"""Join the original paintings of the standing deer. Write a study alongside the other sheets, never over a master.

uv run deer/standing.py
"""

import cv2
import numpy as np

from kit.pictures import LUMA, blur, bytes_of, eased
from lands import BAY_SIDE, BAY_X, BAY_Y, in_tone, mixed
from originals import painting, untouched_sheet
from space import ABOVE, MADE, SHEET_HEIGHT, SHEET_WIDTH, sheet_grid
from tracing import TRACED, study_mask, zone

LINES = TRACED["standing"]


def shore(rest: np.ndarray) -> np.ndarray:
    """The sea below the foreleg came from the first sleeping study, before the rig was built."""
    cover = cv2.resize(study_mask(LINES["shore"], 14), rest.shape[1::-1], interpolation=cv2.INTER_CUBIC)
    low = painting("shore")
    same = (cover < 0.02) & (blur(np.abs(low - rest).max(2), 6) < 0.10)
    low = mixed(rest, in_tone(low, rest, same), cover)

    # The old lake is now a hollow in the forest.
    x, y, side = 2010, 3000, 900
    window = np.s_[y : y + side, x : x + side]
    bed = cv2.resize(painting("dry"), (side, side), interpolation=cv2.INTER_AREA)
    east, south = TRACED["land"]["lake"]
    row, col = np.mgrid[y : y + side, x : x + side].astype(np.float32)
    lake = eased((1.42 - np.hypot((col - 2 * east) / 215, (row - 2 * south) / 100)) / 0.26)
    low[window] = mixed(rest[window], in_tone(bed, rest[window], lake < 0.01, reach=40), lake)
    return low


def body(still: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Place the back against the untouched forest and continue the sea behind the raised leg."""
    sky = 2 * ABOVE
    rest = still[sky:]
    low = cv2.resize(painting("standing-body"), rest.shape[1::-1], interpolation=cv2.INTER_CUBIC)
    low = np.vstack([still[:sky], low])
    same = blur(np.abs(low - still).max(2), 6) < 0.08
    cover = eased((y - 445) / 30) * np.maximum(zone(LINES["body"], 12), 0)
    sheet = mixed(still, in_tone(low, still, same), cover)

    beach = shore(rest)
    wet = np.vstack([still[:sky], beach])
    deep = np.median(rest[2300:2700, 3930:4080].reshape(-1, 3), 0)
    grain = np.random.default_rng(3).random((SHEET_HEIGHT // 6, SHEET_WIDTH // 60)).astype(np.float32)
    wave = blur(cv2.resize(grain, (SHEET_WIDTH, SHEET_HEIGHT), interpolation=cv2.INTER_CUBIC), 2)
    water = np.where((y > 1236)[..., None], wet, deep * (1.12 + 0.5 * (wave - 0.5))[..., None])
    water[wet @ LUMA > 0.24] = deep * 1.15
    sheet = mixed(sheet, water, zone(LINES["water"], 6) * (1 - zone(LINES["leg"], 4)))
    sheet = mixed(sheet, np.float32([0.80, 0.77, 0.72]), zone(LINES["mist"], 22) * 0.75)
    dry = blur((np.abs(beach - rest).max(2) > 0.004).astype(np.float32), 4)
    # Only the lower shore and the lake enter here. The foreleg has already covered the rest.
    dry[:3081] = 0
    sheet[sky:] = mixed(sheet[sky:], beach, dry)
    return sheet


def standing() -> np.ndarray:
    _, y = sheet_grid()
    sheet = body(untouched_sheet(), y)
    # The last two takes cover only the broken coast and the trees that rise above the canvas.
    bay = np.s_[BAY_Y : BAY_Y + BAY_SIDE, BAY_X : BAY_X + BAY_SIDE]
    paint = cv2.resize(painting("standing-bay"), (BAY_SIDE, BAY_SIDE), interpolation=cv2.INTER_AREA)
    same = blur(np.abs(paint - sheet[bay]).max(2), 6) < 0.07
    sheet[bay] = mixed(sheet[bay], in_tone(paint, sheet[bay], same), zone(LINES["bay"], 12)[bay])

    left, side = 1120, 2800
    crown = np.s_[:side, left : left + side]
    top = cv2.resize(painting("standing-crown"), (side, side), interpolation=cv2.INTER_AREA)
    same = blur(np.abs(top - sheet[crown]).max(2), 6) < 0.10
    row, col = np.mgrid[:side, :side].astype(np.float32)
    edge = eased(np.minimum(np.minimum(col, side - 1 - col) / 160, (side - 1 - row) / 260))
    sheet[crown] = mixed(sheet[crown], in_tone(top, sheet[crown], same), edge)
    return bytes_of(sheet)


if __name__ == "__main__":
    cv2.imwrite(str(MADE / "standing.png"), standing())
