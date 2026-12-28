"""Packs the sheets of a film into the files that the map plays, and makes sure that they show it.

`FILMS` in the map's code says which films there are, how many pictures each has and how large its sheets are; `SHEETS`
says how a sheet is laid out. The program that makes a film hands its sheets to `pack`. It needs ffmpeg with SVT-AV1 and
x265.
"""

import os
import subprocess
from collections.abc import Callable, Iterable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from pathlib import Path

import cv2
import numpy as np

from kit.facts import facts
from kit.paths import ART

# What a film holds are numbers and not light. It calls its colours sRGB, for a browser would bend those of any other
# kind. This has to stand behind the scaler, which forgets what colours are called.
COLOURS = ["-color_primaries", "bt709", "-color_trc", "iec61966-2-1", "-colorspace", "bt709", "-color_range", "tv"]
FILTERS = (
    "scale={size}:flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv,format=yuv420p,"
    "setparams=color_primaries=bt709:color_trc=iec61966-2-1:colorspace=bt709:range=tv"
)
# How each file of a film is packed, by the ending of its name: the codec, how well, and what else it is told. The small
# ones are half as wide and high. Only the first picture stands by itself, for a film always plays from its beginning.
SVT_AV1 = "tune=0:lp=6"
X265 = "keyint=-1:min-keyint=1:scenecut=0:open-gop=0:bframes=4:pools=6:log-level=error"
CODECS = {
    # Overlay frames would come out a little different every time.
    "": ("libsvtav1", ["-crf", "32", "-g", "-1"], SVT_AV1),
    "-small": ("libsvtav1", ["-crf", "33", "-g", "-1"], SVT_AV1),
    # With its preset medium x265 4.3 gets single blocks wrong, up to 17 in a film, and each flashes up for a moment.
    "-hevc": ("libx265", ["-preset", "slow", "-crf", "26", "-tag:v", "hvc1"], X265),
    "-hevc-small": ("libx265", ["-preset", "slow", "-crf", "26", "-tag:v", "hvc1"], X265),
}
# How long SVT-AV1 may think, less for a higher number. All the fine strokes of painted water get a tenth smaller by it
# and closer to what was packed, and a body gains nothing.
PRESETS = {"body": "4", "water": "2"}
# What a codec loses first is colour, and the light strokes of painted water turn pink. So there both spend more on it.
COLOURFUL = {
    "libsvtav1": ":".join(f"chroma-{plane}-{kind}-qindex-offset=-24" for plane in "uv" for kind in ("dc", "ac")),
    "libx265": "aq-mode=3:cbqpoffs=-4:crqpoffs=-4",
}
# A block of so many pixels is wrong when it is so far from what was packed, on average and out of 255.
BLOCK, WRONG = 8, 40


class Film:
    def __init__(self, name: str) -> None:
        told = facts()["films"][name]
        self.name, self.frames, self.size = name, told["frames"], tuple(told["size"])
        self.sheet = told["sheet"]

    def size_of(self, kind: str) -> tuple[int, int]:
        """How wide and high the sheets are in a file."""
        width, height = self.size
        return (width // 2, height // 2) if kind.endswith("-small") else (width, height)

    def encoder(self, kind: str, path: Path) -> subprocess.Popen:
        (width, height), size = self.size, "{}:{}".format(*self.size_of(kind))
        codec, how, told = CODECS[kind]
        if codec == "libsvtav1":
            how = ["-preset", PRESETS[self.sheet], *how]
        params = f"{told}:{COLOURFUL[codec]}" if self.sheet == "water" else told
        command = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24"]
        command += ["-s", f"{width}x{height}", "-r", str(facts()["framesASecond"]), "-i", "-"]
        command += [
            "-vf",
            FILTERS.format(size=size),
            "-c:v",
            codec,
            *how,
            f"-{codec.removeprefix('lib')}-params",
            params,
        ]
        command += [*COLOURS, "-movflags", "+faststart", "-an", str(path)]
        # SVT-AV1 tells how it is set up, whatever ffmpeg is told, unless it is asked for errors alone.
        return subprocess.Popen(command, stdin=subprocess.PIPE, env=os.environ | {"SVT_LOG": "1"})

    def wrong_blocks(self, kind: str, path: Path, sheets: Iterable[np.ndarray]) -> Iterator[str]:
        """Where a file shows something else than what was packed."""
        width, height = self.size_of(kind)
        command = ["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
        blocks = width // BLOCK, height // BLOCK
        with subprocess.Popen(command, stdout=subprocess.PIPE) as packed:
            for number, sheet in enumerate(sheets):
                shown = np.frombuffer(packed.stdout.read(width * height * 3), np.uint8).reshape(height, width, 3)
                off = cv2.absdiff(shown, cv2.resize(sheet, (width, height), interpolation=cv2.INTER_AREA)).max(2)
                off = cv2.resize(off.astype(np.float32), blocks, interpolation=cv2.INTER_AREA)
                for y, x in zip(*np.nonzero(off > WRONG), strict=True):
                    yield f"{path.name}, picture {number}, at {x * BLOCK}, {y * BLOCK}"


def baked(path: Path, size: tuple[int, int]) -> Iterator[np.ndarray]:
    """The pictures that `clouds/bake.ts` has made: blue, green, red and how much of it there is."""
    width, height = size
    command = ["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "bgra", "-"]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as film:
        while picture := film.stdout.read(width * height * 4):
            yield np.frombuffer(picture, np.uint8).reshape(height, width, 4)


def beside(picture: np.ndarray) -> np.ndarray:
    """A sheet with the colours of such a picture, times how much of it there is, in its left half, and in its right
    half that itself (`SHEETS.body`)."""
    return np.hstack([picture[..., :3], np.dstack([picture[..., 3]] * 3)])


def pack(name: str, sheets: Callable[[], Iterable[np.ndarray]], folder: Path = ART / "wonders") -> None:
    """Packs a film, whose sheets are asked for once to pack them and once for each file to compare it: blue, green and
    red as bytes. The files go into the package's own art, or into another folder to look at them first."""
    film = Film(name)
    folder.mkdir(parents=True, exist_ok=True)
    files = {kind: folder / f"{name}{kind}.mp4" for kind in CODECS}
    encoders = [film.encoder(kind, path) for kind, path in files.items()]
    count = 0
    # An encoder that has given up says so when it ends.
    with suppress(BrokenPipeError):
        for sheet in sheets():
            if sheet.shape != (*film.size[::-1], 3):
                raise SystemExit(f"Sheet {count} of {name} is {sheet.shape}, and has to be {film.size}")
            for one in encoders:
                one.stdin.write(sheet.tobytes())
            count += 1
    for one in encoders:
        one.communicate()
    if any(one.returncode for one in encoders):
        raise SystemExit(f"ffmpeg could not write the films of {name}: does it have SVT-AV1 and x265?")
    if count != film.frames:
        raise SystemExit(f"{name} has {count} pictures, and has to have {film.frames}")
    with ThreadPoolExecutor(len(files)) as pool:
        wrong = [
            spot
            for spots in pool.map(lambda one: [*film.wrong_blocks(*one, sheets())], files.items())
            for spot in spots
        ]
    if wrong:
        raise SystemExit("The encoder got these blocks wrong:\n" + "\n".join(wrong))
    print(
        f"{name}: {count} pictures, "
        + ", ".join(f"{path.stat().st_size / 1e6:.2f} MB{kind}" for kind, path in files.items())
    )
