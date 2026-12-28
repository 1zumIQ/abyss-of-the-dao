"""Replay the working views on the map's own stage. Run from tooling with uv run studies/make.py TASK SCENE ..."""

import argparse
import shutil
import subprocess
import tomllib
from pathlib import Path

from PIL import Image

from kit.paths import MADE, TOOLING, original

views = tomllib.loads((TOOLING / "studies/views.toml").read_text())
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("task", choices=["before", "near", "look", "film"])
parser.add_argument("scenes", nargs="+", choices=views)
args = parser.parse_args()


def stage(scene: str, seconds: list[float], size: tuple | list, view: list | None, *, film: bool = False) -> list[Path]:
    """Let the stage own the camera moves, gestures, frame clock and encoder."""
    command = ["pnpm", "exec", "tsx", "../testing/stage/stage.ts", "film" if film else "look", scene]
    command.extend(map(str, seconds))
    command.append(f"{size[0]}x{size[1]}x1")
    if view:
        command.append("at=" + ",".join(map(str, view)))
    # The stage prints the path of each picture or film as it is written.
    result = subprocess.run(command, cwd=TOOLING, check=True, stdout=subprocess.PIPE, text=True)
    return [Path(line) for line in result.stdout.splitlines()]


for name in args.scenes:
    shot = views[name]
    out = MADE / "studies" / name
    out.mkdir(parents=True, exist_ok=True)
    if args.task == "before":
        if "before" not in shot:
            raise SystemExit(f"{name} has no earlier frame. See the source of the drawing in tooling/README.md")
        for key, (east, north, scale, second) in shot["before"].items():
            with Image.open(original(f"{name}/before/{key}.webp")) as old:
                (frame,) = stage("map", [second], old.size, [east, north, scale])
                pair = Image.new("RGB", (old.width * 2, old.height))
                pair.paste(old)
                with Image.open(frame) as current:
                    pair.paste(current, (old.width, 0))
                pair.save(out / f"{key}-compare.png")
    elif args.task == "near":
        east, north, scale, second = shot["near"]
        (frame,) = stage("map", [second], (1134, 756), [east, north, scale])
        shutil.copyfile(frame, out / "near.png")
    else:
        film = args.task == "film"
        times = shot["frames"]
        seconds = [times[0], times[-1]] if film else times
        for frame in stage(shot.get("stage", name), seconds, shot.get("size", (1440, 900)), shot.get("at"), film=film):
            shutil.copyfile(frame, out / frame.name)
    print(out, flush=True)
