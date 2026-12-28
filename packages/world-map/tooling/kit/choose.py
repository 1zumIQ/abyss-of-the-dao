"""Puts the take that was chosen among the originals, where Git, the other programs and later paintings find it.

    uv run kit/choose.py WONDER PAINTING TAKE [NAME]

TAKE is its file in `originals/takes`, and NAME what a second one of the same painting is to be called. What gets
painted into the land stays what it is, pixel for pixel. But a sheet of drawings is many times finer than the map shows
them. Where the `paintings.toml` says so with `keeps`, for one painting or under [shared] for all, only so many pixels
of its width are kept.
"""

import sys
import tomllib
from pathlib import Path

from kit.paths import ORIGINALS, TOOLING
from kit.pictures import keep, keep_smaller, read

if __name__ == "__main__":
    wonder, painting, take = sys.argv[1:4]
    name = sys.argv[4] if len(sys.argv) > 4 else painting
    listed = tomllib.loads((TOOLING / wonder / "paintings.toml").read_text())
    wide = listed[painting].get("keeps", listed.get("shared", {}).get("keeps"))
    out = ORIGINALS / wonder / f"{name}.{'avif' if wide else 'webp'}"
    if wide:
        keep_smaller(read(Path(take)), out, wide)
    else:
        keep(read(Path(take)), out)
    print(out, f"{out.stat().st_size / 1e6:.1f} MB")
