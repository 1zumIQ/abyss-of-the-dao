"""Where everything lies."""

import sys
from pathlib import Path

TOOLING = Path(__file__).resolve().parents[1]
REPOSITORY = TOOLING.parents[2]
# The art that the map shows.
ART = TOOLING.parent / "src/ui/art"
# What the programs make on the way. Git ignores it, and all of it can be made again.
MADE = REPOSITORY / ".daoyuan/world-map"
# What cannot be made again: paintings, and what was drawn by hand. It lies in Git LFS and is fetched only on request.
ORIGINALS = TOOLING / "originals"
# All that image models have painted, also what was not chosen: it was paid for, and none of it comes back. It stays on
# the machine that asked for it. Only the army's lies in Git LFS as well.
TAKES = ORIGINALS / "takes"


def art_folder(folder: str = "", word: int = 1) -> Path:
    """Where a program puts the art that it makes: this folder of the package's own, or the one that it is given as its
    how manieth word, to look at it there first."""
    place = Path(sys.argv[word]) if len(sys.argv) > word else ART / folder
    place.mkdir(parents=True, exist_ok=True)
    return place


def original(name: str) -> Path:
    """The file of an original, if it has been fetched."""
    path = ORIGINALS / name
    if not path.exists():
        raise SystemExit(f"There is no original {path}")
    if path.stat().st_size < 200 and path.read_bytes().startswith(b"version https://git-lfs"):
        whose = path.relative_to(ORIGINALS).parts[0]
        raise SystemExit(f"{path.name} has not been fetched: run `kit/fetch.sh {whose}`")
    return path


def made(path: Path, by: str) -> Path:
    """What another program has to have made on the way before, or word of which one that is."""
    if not path.exists():
        raise SystemExit(f"There is no {path}: run `{by}` first")
    return path
