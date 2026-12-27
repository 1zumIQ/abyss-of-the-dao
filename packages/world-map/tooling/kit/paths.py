"""Where everything lies."""

from pathlib import Path

TOOLING = Path(__file__).resolve().parents[1]
REPOSITORY = TOOLING.parents[2]
# The art that the map shows.
ART = TOOLING.parent / "src/ui/art"
# What the programs make on the way. Git ignores it, and all of it can be made again.
MADE = REPOSITORY / ".daoyuan/world-map"
# What cannot be made again: paintings, and what was drawn by hand. It lies in Git LFS and is fetched only on request.
ORIGINALS = TOOLING / "originals"


def original(name: str) -> Path:
    """The file of an original, if it has been fetched."""
    path = ORIGINALS / name
    if not path.exists():
        raise SystemExit(f"There is no original {path}")
    if path.stat().st_size < 200 and path.read_bytes().startswith(b"version https://git-lfs"):
        whose = path.relative_to(ORIGINALS).parts[0]
        raise SystemExit(f"{path.name} has not been fetched: run `kit/fetch.sh {whose}`")
    return path
