"""Cuts out what a painter is shown to paint a window of the sleeping deer once more, closer. After `resting.py`.

    uv run deer/windows.py NAME ...

The windows are WINDOWS in `land.py`, and `paintings.toml` says what is asked for each. Writes `<name>-before` among
the originals. `neck` and `leg` are to be shown in the paint in which the deer stands: `resting.py bare`.
"""

import sys

import cv2

from kit.paths import ORIGINALS
from kit.pictures import keep
from land import WINDOWS
from space import ABOVE, MADE

if __name__ == "__main__":
    resting = cv2.imread(str(MADE / "resting.png"))
    for name in sys.argv[1:]:
        x, y, side = WINDOWS[name]
        window = resting[(y + ABOVE) * 2 : (y + ABOVE + side) * 2, x * 2 : (x + side) * 2]
        out = ORIGINALS / f"deer/{name}-before.webp"
        keep(cv2.resize(window, (2048, 2048), interpolation=cv2.INTER_CUBIC), out)
        print(out)
