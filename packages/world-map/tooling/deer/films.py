"""Packs a finished film into the files that the map plays, and makes sure that they show it. After `dust/bake.ts`.

    uv run packages/world-map/tooling/deer/deer.py films rise|lie|wake [FOLDER]

Writes `deer-<film>.mp4` (AV1), `deer-<film>-small.mp4` (the same at half the size) and `deer-<film>-hevc.mp4` (HEVC,
for a Safari without AV1) into the package's own art, or into another folder to look at them first. It needs ffmpeg with
SVT-AV1 and x265.

The left half of every picture is its colours, times how much of it there is, and the right half that itself. Writes
`<film>/covers.npy` as well: how much each frame hides of the land, small, for `times.py`.
"""

import subprocess
import sys
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from itertools import batched
from pathlib import Path

import cv2
import numpy as np
from motion import frames_of
from space import ART, FILM_SCALE, FRAMES_A_SECOND, MADE, Frame

# The numbers of a film are not light. It calls its colours sRGB, for a browser would bend those of any other kind. This
# has to stand behind the scaler, which forgets what colours are called.
COLOURS = ["-color_primaries", "bt709", "-color_trc", "iec61966-2-1", "-colorspace", "bt709", "-color_range", "tv"]
FILTERS = (
    "scale={size}:flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv,format=yuv420p,"
    "setparams=color_primaries=bt709:color_trc=iec61966-2-1:colorspace=bt709:range=tv"
)
SVT_AV1, X265 = "tune=0:enable-overlays=1:lp=6", "keyint=-1:min-keyint=1:scenecut=0:open-gop=0:bframes=4:pools=6"
CODECS = {
    "": ["-c:v", "libsvtav1", "-preset", "4", "-crf", "32", "-g", "-1", "-svtav1-params", SVT_AV1],
    "-small": ["-c:v", "libsvtav1", "-preset", "4", "-crf", "33", "-g", "-1", "-svtav1-params", "tune=0:lp=3"],
    # With its preset medium x265 4.3 gets single blocks wrong, up to 17 in a film, and each flashes up on a branch.
    "-hevc": [
        *("-c:v", "libx265", "-preset", "slow", "-crf", "26", "-tag:v", "hvc1"),
        *("-x265-params", f"{X265}:log-level=error"),
    ],
}
# A block of so many pixels is wrong when it is so far from what was packed, on average and out of 255.
BLOCK, WRONG = 8, 40
# The covers for `times.py`.
SMALL = 600, 512


class Film:
    def __init__(self, name: str) -> None:
        self.name, self.frame = name, Frame(FILM_SCALE)

    def pictures(self) -> Iterator[bytes]:
        path, size = MADE / f"{self.name}/film.mkv", self.frame.width * self.frame.height * 4
        command = ["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "bgra", "-"]
        with subprocess.Popen(command, stdout=subprocess.PIPE) as film:
            for _ in range(frames_of(self.name)):
                yield film.stdout.read(size)

    def sheet(self, picture: bytes) -> tuple[np.ndarray, np.ndarray]:
        """A picture as the map takes it, and how much it covers."""
        picture = np.frombuffer(picture, np.uint8).reshape(*self.frame.shape, 4)
        cover = picture[..., 3]
        small = cv2.resize(cover, SMALL, interpolation=cv2.INTER_AREA)
        return np.hstack([picture[..., :3], np.dstack([cover] * 3)]), small

    def sheets(self) -> Iterator[tuple[np.ndarray, np.ndarray]]:
        with ThreadPoolExecutor(4) as pool:
            for some in batched(self.pictures(), 8):
                yield from pool.map(self.sheet, some)

    def size(self, kind: str) -> tuple[int, int]:
        """How wide and high the sheets are in a file."""
        width, height = 2 * self.frame.width, self.frame.height
        return (width // 2, height // 2) if kind == "-small" else (width, height)

    def encoder(self, kind: str, path: Path) -> subprocess.Popen:
        (width, height), size = self.size(""), "{}:{}".format(*self.size(kind))
        command = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24"]
        command += ["-s", f"{width}x{height}", "-r", str(FRAMES_A_SECOND), "-i", "-", "-vf", FILTERS.format(size=size)]
        command += [*CODECS[kind], *COLOURS, "-movflags", "+faststart", "-an", str(path)]
        return subprocess.Popen(command, stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)

    def wrong_blocks(self, kind: str, path: Path) -> list[str]:
        """Where a file shows something else than what was packed."""
        width, height = self.size(kind)
        command = ["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
        wrong, blocks = [], (width // BLOCK, height // BLOCK)
        with subprocess.Popen(command, stdout=subprocess.PIPE) as packed:
            for number, (sheet, _) in enumerate(self.sheets()):
                shown = np.frombuffer(packed.stdout.read(width * height * 3), np.uint8).reshape(height, width, 3)
                off = cv2.absdiff(shown, cv2.resize(sheet, (width, height), interpolation=cv2.INTER_AREA)).max(2)
                off = cv2.resize(off.astype(np.float32), blocks, interpolation=cv2.INTER_AREA)
                spots = zip(*np.nonzero(off > WRONG), strict=True)
                wrong += [f"{path.name}, picture {number}, at {x * BLOCK}, {y * BLOCK}" for y, x in spots]
        return wrong


if __name__ == "__main__":
    name = sys.argv[1]
    folder = Path(sys.argv[2]) if len(sys.argv) > 2 else ART / "wonders"
    folder.mkdir(parents=True, exist_ok=True)
    film = Film(name)
    files = {kind: folder / f"deer-{name}{kind}.mp4" for kind in CODECS}
    encoders = [film.encoder(kind, path) for kind, path in files.items()]
    covers = []
    # An encoder that has given up says so when it ends.
    with suppress(BrokenPipeError):
        for sheet, cover in film.sheets():
            covers.append(cover)
            for one in encoders:
                one.stdin.write(sheet)
    for one in encoders:
        one.communicate()
    if any(one.returncode for one in encoders):
        raise SystemExit(f"ffmpeg could not write the films of {name}: does it have SVT-AV1 and x265?")
    np.save(MADE / f"{name}/covers.npy", np.array(covers))
    sizes = " and ".join(f"{path.stat().st_size / 1e6:.2f}" for path in files.values())
    print(f"{name}: {len(covers)} frames, {sizes} MB")
    with ThreadPoolExecutor(len(files)) as pool:
        wrong = [spot for spots in pool.map(film.wrong_blocks, files, files.values()) for spot in spots]
    if wrong:
        raise SystemExit("The encoder got these blocks wrong:\n" + "\n".join(wrong))
