"""Shows the collapse at some moments, over the land that it uncovers.

    uv run army/look.py FROM TO COUNT [SCALE]
    uv run army/look.py snow SECOND [SECOND ...]

in seconds after the press: the bare ice, or with `snow` the finished film, for which `frames.py` and `snow.py` have to
have run. Writes `look.png` and, of more than 24 pictures of bare ice, `look.mp4` to .daoyuan/world-map/army.
"""

import multiprocessing
import subprocess
import sys

import cv2
import numpy as np

from blocks import Blocks
from kit.paths import TOOLING
from kit.pictures import bytes_of, read
from land import LAND
from space import FILM, FILM_SCALE, FILMED, MADE, TIMES, View
from wall import untouched

blocks: Blocks
before: np.ndarray
after: np.ndarray


def lands(view: View) -> tuple[np.ndarray, np.ndarray]:
    """The land before and after, on a view."""
    old = untouched(view)
    whole = read(MADE / "land.png").astype(np.float32) / 255
    own = LAND.scale / 2
    step = own / view.scale
    place = np.float32(
        [
            [step, 0, (view.west - LAND.west) * own + step / 2 - 0.5],
            [0, step, (LAND.north - view.north) * own + step / 2 - 0.5],
        ]
    )
    how = cv2.INTER_AREA | cv2.WARP_INVERSE_MAP
    new = cv2.warpAffine(whole, place, view.size, flags=how, borderMode=cv2.BORDER_CONSTANT, borderValue=(-1, -1, -1))
    return old, np.where(new.min(2, keepdims=True) < 0, old, new)


def over_land(second: float, body: np.ndarray) -> np.ndarray:
    land = np.where((blocks.since <= second)[..., None] | (second > TIMES["hidden"]), after, before)
    picture = bytes_of(land * (1 - body[..., 3:]) + body[..., :3])
    cv2.putText(picture, f"{second:.2f}", (8, 24), 0, 0.7, (0, 255, 255), 2, cv2.LINE_AA)
    return picture


def shown(second: float) -> np.ndarray:
    cv2.setNumThreads(1)
    return over_land(second, blocks.picture(second, 1)[0] * blocks.free[..., None])


def snow(seconds: list[str]) -> list[np.ndarray]:
    begins = [f"{float(second) - FILMED[0]:.3f}" for second in seconds]
    subprocess.run(["pnpm", "exec", "tsx", "kit/clouds/bake.ts", "army", "fall", *begins], cwd=TOOLING, check=True)
    pictures = np.fromfile(MADE / "fall/look.rgba8", np.uint8).reshape(len(seconds), *blocks.view.shape, 4)
    return [
        over_land(float(second), picture[..., [2, 1, 0, 3]].astype(np.float32) / 255)
        for second, picture in zip(seconds, pictures, strict=True)
    ]


if __name__ == "__main__":
    if sys.argv[1] == "snow":
        view, count = View(*FILM, FILM_SCALE), 0
        blocks, (before, after) = Blocks(view), lands(view)
        pictures = snow(sys.argv[2:])
    else:
        begins, ends, count = float(sys.argv[1]), float(sys.argv[2]), int(sys.argv[3])
        view = View(*FILM, float(sys.argv[4]) if len(sys.argv) > 4 else 0.9)
        blocks, (before, after) = Blocks(view), lands(view)
        # All that stays the same is worked out once, before the work is divided.
        shown(4.0)
        with multiprocessing.get_context("fork").Pool(max(2, multiprocessing.cpu_count() * 2 // 3)) as pool:
            pictures = pool.map(shown, np.linspace(begins, ends, count), chunksize=1)
    rows = [np.hstack(pictures[i : i + 4]) for i in range(0, len(pictures) - 3, 4)]
    cv2.imwrite(str(MADE / "look.png"), np.vstack(rows))
    if count > 24:
        height, width = (side // 2 * 2 for side in pictures[0].shape[:2])
        command = [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "bgr24",
            "-s",
            f"{width}x{height}",
        ]
        command += [
            "-r",
            f"{(count - 1) / (ends - begins):.3f}",
            "-i",
            "-",
            "-pix_fmt",
            "yuv420p",
            "-crf",
            "20",
            str(MADE / "look.mp4"),
        ]
        with subprocess.Popen(command, stdin=subprocess.PIPE) as film:
            for picture in pictures:
                film.stdin.write(np.ascontiguousarray(picture[:height, :width]).tobytes())
