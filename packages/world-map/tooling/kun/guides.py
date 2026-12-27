"""Recover the enlargements and the two coordinate grids on which the waves were traced.

uv run kun/guides.py
"""

import cv2

from kit.paths import MADE, original
from kit.pictures import read

# The historical cameras stay with the designs even when the leap or the framing of the films changes.
# Centre relative to the crossing, pixels per map unit, visible bounds, enlargement, detail crop.
VIEWS = {
    "leap": ((-305, 578), 0.6768, (-900, -560, 800, 760), 1.45, (0.33, 0.45, 0.80, 0.98)),
    "crown": ((193, 621), 0.5753, (-1500, -620, 1250, 1150), 1.2, (0.15, 0.14, 0.72, 0.88)),
}


def grid(picture, centre, scale, bounds, zoom):
    """East and up in the picture, as in water/numbers.ts. Draw the lines after enlarging the brushwork."""
    height, width = picture.shape[:2]

    def across(east):
        return width / 2 + (east - centre[0]) * scale

    def down(up):
        return height / 2 - (up - centre[1]) * scale

    west, south, east, north = bounds
    x = max(0, int(across(west)))
    y = max(0, int(down(north)))
    area = picture[y : int(down(south)), x : int(across(east))]
    sheet = cv2.resize(area, None, fx=zoom, fy=zoom, interpolation=cv2.INTER_CUBIC)
    rows, columns = sheet.shape[:2]

    def mark(start, end, label, value):
        colour = (120, 220, 255) if value % 500 == 0 else (90, 120, 150)
        cv2.line(sheet, start, end, colour, 1)
        cv2.putText(sheet, str(value), label, cv2.FONT_HERSHEY_SIMPLEX, 0.42, (255, 255, 255), 1)

    for east in range(-1500, 1300, 100):
        col = int((across(east) - x) * zoom)
        if 0 <= col < columns:
            mark((col, 0), (col, rows), (col + 2, 12), east)
    for up in range(-700, 1200, 100):
        row = int((down(up) - y) * zoom)
        if 0 <= row < rows:
            mark((0, row), (columns, row), (2, row - 2), up)
    return sheet


if __name__ == "__main__":
    out = MADE / "kun/guides"
    out.mkdir(parents=True, exist_ok=True)
    for name, (centre, scale, bounds, zoom, crop) in VIEWS.items():
        for style in ("painted", "inked"):
            design = read(original(f"kun/designs/{style}-{name}.webp"))
            h, w = design.shape[:2]
            left, top, right, bottom = crop
            detail = design[int(top * h) : int(bottom * h), int(left * w) : int(right * w)]
            cv2.imwrite(str(out / f"{style}-{name}.png"), detail)
            if style == "inked":
                cv2.imwrite(str(out / f"grid-{name}.png"), grid(design, centre, scale, bounds, zoom))
