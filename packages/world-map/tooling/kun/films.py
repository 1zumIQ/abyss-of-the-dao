# /// script
# requires-python = ">=3.12"
# ///
"""Packs the sheets that `water bake` has drawn into the films that the map plays.

    uv run packages/world-map/tooling/kun/films.py breach|dive [FOLDER]

Writes kun-<film>.webm (AV1) and kun-<film>.mkv (HEVC, for a Safari without AV1) into the package's own art, or into
another folder to look at them first. It needs ffmpeg with SVT-AV1 and x265.
"""

import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
ART = HERE.parents[1] / "src/ui/art/wonders"
MADE = HERE.parents[3] / ".daoyuan/world-map/kun"
LEAP = json.loads((MADE / "leap.json").read_text())
# The size of a sheet: the water on 2080 x 1504 pixels, and below it five eighths as high what else the map has to know.
SHEET = 2080, 2444
# What a codec loses first is colour: light strokes turn pink. So both are told to spend more on that.
CHROMA = ":".join(f"chroma-{plane}-{kind}-qindex-offset=-24" for plane in "uv" for kind in ("dc", "ac"))
SVT_AV1 = f"tune=0:film-grain=0:enable-overlays=1:{CHROMA}"
X265 = "keyint=240:log-level=error:aq-mode=3:cbqpoffs=-4:crqpoffs=-4"
# Weaker than this nobody sees a difference, and stronger the finest strokes go first.
CODECS = {
    "webm": ["-c:v", "libsvtav1", "-preset", "2", "-g", "240", "-crf", "32", "-svtav1-params", SVT_AV1],
    "mkv": ["-c:v", "libx265", "-preset", "slow", "-tag:v", "hvc1", "-crf", "26", "-x265-params", X265],
}
# No browser is to change the numbers of a film. It calls its colours sRGB, for those of any other kind would be bent.
# This has to stand behind the scaler, which forgets what colours are called.
FILTERS = (
    "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,"
    "setparams=colorspace=bt709:color_primaries=bt709:color_trc=iec61966-2-1:range=tv"
)


def encode(film: str, kind: str, folder: Path) -> None:
    out, frames = folder / f"kun-{film}.{kind}", LEAP["films"][film]["frames"]
    command = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24"]
    command += ["-s", "{}x{}".format(*SHEET), "-r", str(LEAP["framesASecond"]), "-i", "-", "-vf", FILTERS]
    command += ["-pix_fmt", "yuv420p", *CODECS[kind], str(out)]
    with subprocess.Popen(command, stdin=subprocess.PIPE, stderr=subprocess.DEVNULL) as ffmpeg:
        for frame in range(frames):
            sheet = (MADE / film / f"sheets/{frame:04d}").read_bytes()
            if len(sheet) != SHEET[0] * SHEET[1] * 3:
                raise SystemExit(f"Sheet {frame} of the {film} is not whole: run `water bake {film}` again")
            ffmpeg.stdin.write(sheet)
    if ffmpeg.returncode != 0:
        raise SystemExit(f"ffmpeg could not write {out.name}: does it have SVT-AV1 and x265?")
    print(f"{os.path.relpath(out)}: {frames} frames, {out.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    name, where = sys.argv[1], Path(sys.argv[2]) if len(sys.argv) > 2 else ART
    where.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor() as both:
        list(both.map(lambda kind: encode(name, kind, where), CODECS))
