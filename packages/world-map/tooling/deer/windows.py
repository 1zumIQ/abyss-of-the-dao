"""Cuts out what a painter is shown to paint a window of the sleeping deer once more, closer. After `resting.py`.

    uv run packages/world-map/tooling/deer/deer.py windows NAME ...

The windows are WINDOWS in `land.py`, and `paintings.toml` says what is asked for each. Writes `<name>-before.png` among
the paintings. `neck` and `leg` are to be shown in the paint in which the deer stands: `resting.py bare`.
"""

import sys

import cv2
from land import WINDOWS
from originals import PAINTINGS
from space import ABOVE, MADE

if __name__ == "__main__":
    resting = cv2.imread(str(MADE / "resting.png"))
    for name in sys.argv[1:]:
        x, y, side = WINDOWS[name]
        window = resting[(y + ABOVE) * 2 : (y + ABOVE + side) * 2, x * 2 : (x + side) * 2]
        out = PAINTINGS / f"{name}-before.png"
        cv2.imwrite(str(out), cv2.resize(window, (2048, 2048), interpolation=cv2.INTER_CUBIC))
        print(out)
