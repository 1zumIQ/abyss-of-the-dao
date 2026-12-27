# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "numba==0.68.1",
#   "numpy==2.5.5",
#   "opencv-python-headless==5.1.0.95",
#   "pillow==13.0.0",
#   "scikit-image==0.26.0",
#   "scipy==1.18.1",
# ]
# ///
"""Runs one step of all that makes the deer. So every step has the very same packages.

    uv run packages/world-map/tooling/deer/deer.py STEP ...

A step is a program beside this one, such as `pieces` or `look`. Each says at its head what it does and what it takes,
and `make.sh` runs them in their order.
"""

import runpy
import sys
from pathlib import Path


def steps() -> list[str]:
    programs = {path.stem: path.read_text() for path in Path(__file__).parent.glob("*.py")}
    return sorted(name for name, code in programs.items() if "/deer.py " + name in code)


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in steps():
        sys.exit(f"The steps are {', '.join(steps())}")
    sys.argv = sys.argv[1:]
    runpy.run_module(sys.argv[0], run_name="__main__", alter_sys=True)
