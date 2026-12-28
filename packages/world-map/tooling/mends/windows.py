"""The working pictures of the first repairs, before later work painted over them.

    uv run mends/windows.py a-lcor y-bell
    uv run mends/windows.py --all

Writes the original guides and takes as PNG, and each fitted pair at its native precision as NumPy arrays. Never
writes into the painting or calls a painter. All the names, including those of the hand work, follow repairs.toml.
"""

import argparse
import tomllib
from pathlib import Path

import cv2
import numpy as np

from kit.paths import MADE, ORIGINALS, original
from kit.pictures import read

HERE = Path(__file__).parent
FOLDER = MADE / "mends/windows"
TRACES = {
    name: spot
    for path in sorted((HERE / "traces").glob("*.toml"))
    for name, spot in tomllib.loads(path.read_text()).items()
}
REPAIRS = tomllib.loads((HERE / "repairs.toml").read_text())


def prompt(name: str, take: str) -> str | None:
    """What the old masked painter was told. The first windows have individual texts."""
    spot = TRACES[name]
    if "say" not in spot:
        first = REPAIRS["first"]
        return first.get(f"{name}-{take}") or first[f"{name}-{take[0]}"]
    painter = REPAIRS["painter"]
    return (
        painter["soft" if spot.get("soft") else "hole"]
        + (spot.get("linesSay", painter["lines"]) if take.startswith("s") else "")
        + spot.get("rules", painter["rules"])
        + (spot.get("likeSay", painter["like"]) if "like" in spot else "")
        + spot["say"]
    )


def guides(window: np.lib.npyio.NpzFile, reference: np.ndarray) -> dict[str, np.ndarray]:
    """The cut, the mask, and the drawing over the cut. Differences wrap at 256, so even faint paint is exact."""
    hole = reference + window["hole"]
    mask = np.zeros((*reference.shape[:2], 4), np.uint8)
    mask[..., 3] = window["mask"]
    pictures = {
        "old": np.uint8(window["before"] / 257 + 0.5) + window["old"],
        "ref": reference,
        "in": hole,
        "mask": mask,
    }
    if "sketch" in window:
        pictures["sk"] = hole + window["sketch"]
    return pictures


def restore(name: str) -> None:
    folder = f"mends/{name}"
    if name in TRACES:
        with np.load(original(f"{folder}/window.npz")) as window:
            if "mask" in window:
                reference = read(original(f"{folder}/reference.webp"))
                for suffix, picture in guides(window, reference).items():
                    cv2.imwrite(str(FOLDER / f"{name}-{suffix}.png"), picture)
            # The painter sometimes got a different cut on the next take. Its own before wins.
            for field in window.files:
                if field.startswith("change_"):
                    tag = field.removeprefix("change_")
                    own = f"before_{tag}"
                    before = window[own if own in window else "before"]
                    np.save(FOLDER / f"{name}-{tag}-old.npy", before)
                    np.save(FOLDER / f"{name}-{tag}-new.npy", before + window[field])
        for path in sorted((ORIGINALS / folder).glob("*.webp")):
            if path.stem == "reference":
                continue
            picture = read(original(f"{folder}/{path.name}"))
            cv2.imwrite(str(FOLDER / f"{name}-{path.stem}.png"), picture)
            if path.stem != "like" and (text := prompt(name, path.stem)):
                (FOLDER / f"{name}-{path.stem}.txt").write_text(text)

    if (ORIGINALS / folder / "studies.npz").exists():
        with np.load(original(f"{folder}/studies.npz")) as studies:
            for title, picture in studies.items():
                np.save(FOLDER / f"{title}.npy", picture)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("names", nargs="*")
    parser.add_argument("--all", action="store_true", help="write all windows, about 11 GB")
    args = parser.parse_args()
    choices = [*TRACES, "castle", "touches"]
    if args.all == bool(args.names) or any(name not in choices for name in args.names):
        parser.error("give names from traces/, castle, touches, or --all")
    FOLDER.mkdir(parents=True, exist_ok=True)
    for key in choices if args.all else args.names:
        restore(key)
        print(key, flush=True)
