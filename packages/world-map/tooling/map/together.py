"""Makes the tiles that more than one wonder has changed, as they look once several of these have. After `changed.py`
for all of them.

    uv run map/together.py [FOLDER]

Every wonder has tiles of its own for the land that it leaves changed, over the land as nobody disturbed it. From afar
one square shows the lands of several, and then it needs a picture for all of them that can be changed at once. Writes
`art/changed/<wonder>-<wonder>/tiles/<level>-<column>-<row>.avif`, the wonders in the order of the alphabet, into the
package or into another folder.
"""

import shutil
import sys
from itertools import combinations
from pathlib import Path

import numpy as np
from PIL import Image

from changed import QUALITY
from kit.paths import ART


def picture(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB")).astype(np.float32)


if __name__ == "__main__":
    changed = ART / "changed"
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else changed
    alone = sorted(folder.name for folder in changed.iterdir() if folder.is_dir() and "-" not in folder.name)
    for old in out.glob("*-*"):
        shutil.rmtree(old)
    count = 0
    squares = {name: {path.name for path in (changed / name / "tiles").glob("*.avif")} for name in alone}
    for many in range(2, len(alone) + 1):
        for some in combinations(alone, many):
            for square in sorted(set.intersection(*(squares[name] for name in some))):
                before = picture(ART / "tiles" / square)
                # Their lands lie apart, so each adds what it has changed.
                after = before + sum(picture(changed / name / "tiles" / square) - before for name in some)
                path = out / "-".join(some) / "tiles" / square
                path.parent.mkdir(parents=True, exist_ok=True)
                whole = Image.fromarray(np.uint8(np.clip(after, 0, 255) + 0.5))
                whole.save(path, quality=QUALITY[int(square.split("-")[0])], speed=4, subsampling="4:2:0")
                count += 1
    print(f"{count} tiles show what several wonders have changed")
