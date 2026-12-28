"""What the map knows of its wonders, straight out of its own code: where they lie, when what happens, how films and
sheets are laid out. A number that stood here as well would differ one day.
"""

import json
import subprocess
from functools import cache

from kit.paths import TOOLING


@cache
def facts() -> dict:
    """See `facts.ts`."""
    told = subprocess.run(["pnpm", "exec", "tsx", "kit/facts.ts"], cwd=TOOLING, stdout=subprocess.PIPE, check=True)
    return json.loads(told.stdout)
