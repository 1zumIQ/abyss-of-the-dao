# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.5", "opencv-python-headless==5.1.0.95"]
# ///
"""Compresses a bake into the films that the map plays.

    uv run packages/world-map/tooling/kun/films.py breach|dive [FOLDER]

Writes kun-<film>.webm (AV1) and kun-<film>.mkv (HEVC, for a Safari without AV1) into the package's own art, or into
another folder to look at them first. It needs ffmpeg with SVT-AV1 and x265.

A frame of a film is a sheet on which both layers lie side by side, what is behind the Kun on the left and what is
before it on the right. From its top, in thirteenths of its height: eight of their colours, four of how far they hide
the map, and one of how far the water moves until the next frame, first to the east and then to the south. How the map
reads it is in `render/shaders/film.ts`.
"""

import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
MADE = HERE.parents[3] / ".daoyuan/world-map/kun"
ART = HERE.parents[1] / "src/ui/art/wonders"
# The size of one layer on the sheet.
WIDTH, HEIGHT = 1792, 1280
# Colours are kept relative to that of foam, or the codec would turn it to cream.
FOAM = np.float32([0.88, 0.955, 1.0])
LUMA = np.float32([0.2126, 0.7152, 0.0722])
# How strongly each film is compressed, from which frame on: while the camera is close and most happens it needs more.
QUALITY = {
    "breach": {"webm": {0: 38, 78: 46}, "mkv": {0: 27, 78: 32}},
    "dive": {"webm": {0: 39, 75: 44}, "mkv": {0: 28, 75: 31}},
}
SVT_AV1, X265 = "tune=0:film-grain=0:enable-overlays=1", "keyint=240:log-level=error:aq-mode=3"
CODECS = {
    "webm": ["-c:v", "libsvtav1", "-preset", "4", "-g", "240", "-svtav1-params", SVT_AV1],
    "mkv": ["-c:v", "libx265", "-preset", "slow", "-tag:v", "hvc1", "-x265-params", X265],
}
# The numbers of a film are not light. It calls its colours sRGB, for a browser would bend those of any other kind. This
# has to stand behind the scaler, which forgets what colours are called.
FILTERS = (
    "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,"
    "setparams=colorspace=bt709:color_primaries=bt709:color_trc=iec61966-2-1:range=tv"
)


def smoothstep(x: np.ndarray | float) -> np.ndarray:
    t = np.clip(x, 0, 1)
    return t * t * (3 - 2 * t)


def smaller(picture: np.ndarray, width: int, height: int) -> np.ndarray:
    return cv2.resize(picture, (width, height), interpolation=cv2.INTER_AREA)


def colours_of(layer: np.ndarray) -> np.ndarray:
    """As square roots, so that the night keeps its shades, and twice as gaudy, for a codec loses colour first."""
    roots = np.sqrt(np.clip(smaller(layer[..., :3], WIDTH, HEIGHT) / FOAM, 0, 1))
    grey = (roots @ LUMA)[..., None]
    return np.clip(grey + (roots - grey) * 2, 0, 1)


def moves_of(layer: np.ndarray, pace: float, reach: float) -> np.ndarray:
    """How far each spot moves until the next frame, to the east and to the south. Grey is rest, black and white are as
    many map units as can be told. Where there is no water that of its surroundings counts, or its edges would tear."""
    around = ((1.6, 1), (5, 0.05), (16, 0.003), (48, 0.0002))
    sums = sum(weight * cv2.GaussianBlur(layer, (0, 0), sigma) for sigma, weight in around)
    moves = sums[..., :2] / np.maximum(sums[..., 2:], 1e-6) / pace * [1, -1]
    shares = np.clip(0.5 + moves / (2 * reach), 0, 1).astype(np.float32)
    return np.hstack([smaller(shares[..., axis], WIDTH // 2, HEIGHT // 8) for axis in (0, 1)])


class Bake:
    """The pictures of a film as the simulation has painted them."""

    def __init__(self, name: str) -> None:
        leap = json.loads((MADE / "leap.json").read_text())
        common, own = (json.loads((HERE / f"{file}.json").read_text()) for file in ("common", name))
        film = leap["films"][name]
        west, south, east, north = film["area"]
        scale = common["picture"]["scale"]
        self.name, self.pace, self.reach, self.frames = name, leap["framesASecond"], leap["waterReach"], film["frames"]
        # The simulation begins a little earlier than the film.
        self.first = round((film["begins"] - own["starts"]) * self.pace)
        self.size = round((east - west) * scale), round((north - south) * scale)
        # Nothing may be cut off at the border of the picture.
        rims = [
            smoothstep((np.minimum(np.arange(side), np.arange(side)[::-1]) + 0.5) / rim)
            for side, rim in zip(self.size, (170, 110), strict=True)
        ]
        self.rim = (rims[0][None] * rims[1][:, None]).astype(np.float32)[..., None]

    def layers(self, frame: int, kind: str, shrink: int) -> np.ndarray:
        """What lies behind the Kun, and what lies before it."""
        width, height = (side // shrink for side in self.size)
        numbers = np.fromfile(MADE / self.name / f"pictures/{frame + self.first:04d}.{kind}", np.float16)
        return np.nan_to_num(numbers.reshape(2, height, width, 4).astype(np.float32))[::-1]

    def sheet(self, frame: int) -> bytes:
        shows = smoothstep((frame + 1) / 5) * smoothstep((self.frames - 1 - frame) / 22)
        painted = [layer * self.rim * np.float32(shows) for layer in self.layers(frame, "f16", 1)]
        covers = [smaller(np.clip(layer[..., 3], 0, 1), WIDTH, HEIGHT // 2) for layer in painted]
        moves = [moves_of(layer[..., :3], self.pace, self.reach) for layer in self.layers(frame, "v16", 4)]
        greys = np.vstack([np.hstack(covers), np.hstack(moves)])
        sheet = np.vstack([np.hstack([colours_of(layer) for layer in painted]), np.dstack([greys] * 3)])
        return (sheet * 255 + 0.5).astype(np.uint8).tobytes()


def encode(bake: Bake, kind: str, quality: int, frames: range, out: Path) -> None:
    size = f"{2 * WIDTH}x{HEIGHT * 13 // 8}"
    command = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", size]
    command += ["-r", str(bake.pace), "-i", "-", "-vf", FILTERS, "-pix_fmt", "yuv420p"]
    command += [*CODECS[kind], "-crf", str(quality), str(out)]
    with subprocess.Popen(command, stdin=subprocess.PIPE, stderr=subprocess.DEVNULL) as ffmpeg:
        with ThreadPoolExecutor(6) as pool:
            for sheet in pool.map(bake.sheet, frames):
                ffmpeg.stdin.write(sheet)
    if ffmpeg.returncode != 0:
        raise SystemExit(f"ffmpeg could not write {out.name}: does it have SVT-AV1 and x265?")


def element(name: str, *content: bytes) -> bytes:
    """An element of a Matroska file: its name, its length and what is in it."""
    body = b"".join(content)
    return bytes.fromhex(name) + (len(body) | 1 << 56).to_bytes(8, "big") + body


def attached(drops: bytes) -> bytes:
    """The drops as a file attached to the film. Any player passes over what stands after its end."""
    names = element("466e", b"drops"), element("4660", b"application/octet-stream"), element("46ae", b"\1")
    return element("1941a469", element("61a7", *names, element("465c", drops)))


def make(bake: Bake, kind: str, folder: Path) -> None:
    out = folder / f"kun-{bake.name}.{kind}"
    starts = [*QUALITY[bake.name][kind].items(), (bake.frames, None)]
    parts = [out.with_name(f"part-{number}-{out.name}") for number in range(len(starts) - 1)]
    listed = out.with_name(f"parts-{out.name}.txt")
    try:
        with ThreadPoolExecutor() as pool:
            spans = [range(start, end) for (start, _), (end, _) in zip(starts, starts[1:], strict=False)]
            qualities = [quality for _, quality in starts[:-1]]
            list(pool.map(lambda part: encode(bake, kind, *part), zip(qualities, spans, parts, strict=True)))
        listed.write_text("".join(f"file '{part.resolve()}'\n" for part in parts))
        joined = ["-f", "concat", "-safe", "0", "-i", str(listed), "-c", "copy", str(out)]
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *joined], check=True)
    finally:
        for leftover in (*parts, listed):
            leftover.unlink(missing_ok=True)
    with out.open("ab") as film:
        film.write(attached((MADE / bake.name / "drops.i16").read_bytes()))
    print(f"{os.path.relpath(out)}: {bake.frames} frames, {out.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    baked = Bake(sys.argv[1])
    where = Path(sys.argv[2]) if len(sys.argv) > 2 else ART
    where.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor() as both:
        list(both.map(lambda kind: make(baked, kind, where), CODECS))
