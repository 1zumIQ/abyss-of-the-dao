"""Has the image models paint for a wonder: designs, and light or pieces that other programs then lay into the map.

    uv run --env-file ../../../.env kit/paint.py WONDER PAINTING [TAKES]

EVERY TAKE COSTS MONEY. WONDER is a folder of programs, such as `dragon` or `kun/body`. Its `paintings.toml` says for
each painting who paints it, what it is told, whether the ground is to stay transparent, and what the painter is shown:
originals by their names, outlines (`guides/<name>.svg`), what other programs have made for it, which lies in
.daoyuan/world-map/<wonder> (`made/<name>`), and lines on top of any of these (`{ lines = ..., over = ... }`). GPT Image
also takes a `mask`, a picture that is transparent where it may paint.

The takes go to `originals/takes/<wonder>` as `<painting>-<mark>-<number>.webp`. TAKES says how many there are to be,
one if nothing is said, and **those that are there already count**, fetched or not: none is ever painted again. The
mark follows from who paints and from all that this painter is told and shown. So what another model has painted does
not count, nor what was painted after other words or pictures.

**No painter paints the same picture twice**, and `kit/sheet.py` shows the takes side by side. Git ignores them. The one
that is chosen gets among the originals with `kit/choose.py`, and is committed there.

The addresses and keys of the two services come from the environment (see .env.example) and are never shown.
"""

import base64
import hashlib
import json
import os
import subprocess
import sys
import time
import tomllib
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

from kit.paths import MADE, ORIGINALS, TAKES, TOOLING, original
from kit.pictures import keep, read

SERVICES = ("OPENAI_BASE_URL", "OPENAI_API_KEY", "NANOBANANA_BASE_URL", "NANOBANANA_API_KEY")
# The painters by the names that a `paintings.toml` has for them.
MODELS = {"gpt": "gpt-image-2.6-sunburst", "nano-banana": "gemini-nano-banana-3"}


def prose(text: str) -> str:
    """A blank line ends a paragraph, and all other breaks are only there for whoever reads the file."""
    return "\n".join(" ".join(paragraph.split()) for paragraph in text.strip().split("\n\n"))


def answered(address: str, body: bytes, kind: str, key: dict[str, str]) -> dict:
    request = urllib.request.Request(address, body, {"Content-Type": kind, "User-Agent": "image-client/1", **key})
    with urllib.request.urlopen(request, timeout=900) as response:
        return json.load(response)


def fetched(address: str, waits: tuple[int, ...] = (4, 8, 16, 32)) -> bytes:
    """A finished picture, which may need a moment until it is there."""
    try:
        request = urllib.request.Request(address, headers={"User-Agent": "image-client/1"})
        with urllib.request.urlopen(request, timeout=180) as response:
            return response.read()
    except urllib.error.URLError:
        if not waits:
            raise
        time.sleep(waits[0])
        return fetched(address, waits[1:])


def picture_of(wonder: str, shown: str | dict[str, str]) -> np.ndarray:
    """What a painter is shown."""
    if isinstance(shown, dict):
        lines, under = picture_of(wonder, shown["lines"]), picture_of(wonder, shown["over"])[..., :3]
        lines = cv2.resize(lines, under.shape[1::-1], interpolation=cv2.INTER_AREA).astype(float)
        cover = lines[..., 3:] / 255
        return np.uint8(under * (1 - cover) + lines[..., :3] * cover)
    if shown.endswith(".svg"):
        command = ["pnpm", "exec", "tsx", "kit/draw.ts", f"{wonder}/{shown}"]
        drawn = subprocess.run(command, cwd=TOOLING, stdout=subprocess.PIPE, check=True).stdout
        return cv2.imdecode(np.frombuffer(drawn, np.uint8), cv2.IMREAD_UNCHANGED)
    if shown.startswith("made/"):
        return read(MADE / wonder / f"{shown.removeprefix('made/')}.webp")
    # A painting of which only a part of the pixels was kept is an AVIF (see choose.py).
    smaller = f"{wonder}/{shown}.avif"
    return read(original(smaller if (ORIGINALS / smaller).exists() else f"{wonder}/{shown}.webp"))


def mark_of(painting: dict, prompt: str, shown: list[bytes]) -> str:
    """A short mark of who paints and of all that this painter is told and shown, by which the takes of it are known."""
    settings = {key: painting[key] for key in sorted(painting) if key not in ("prompt", "shows", "keeps")}
    told = json.dumps([MODELS[painting["by"]], settings, prompt]).encode()
    return hashlib.sha256(b"".join([told, *shown])).hexdigest()[:8]


def by_gpt(painting: dict, prompt: str, shown: list[bytes]) -> bytes:
    """GPT Image. Good at designs, and at what gets a sheet of its own. It shifts what it should keep and leaves grain,
    so what it paints into the land has to be laid back over that (`kit/joining.py`). A `mask` is the last that it is
    shown: it paints where that is transparent."""
    address = os.environ["OPENAI_BASE_URL"].rstrip("/")
    key = {"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"}
    asked = {
        "model": MODELS["gpt"],
        "prompt": prompt,
        "size": painting["size"],
        "quality": "high",
        "output_format": "png",
        "background": "transparent" if painting.get("transparent") else "auto",
    }
    if shown:
        border = uuid.uuid4().hex
        field = f"--{border}\r\nContent-Disposition: form-data; name="
        parts = [f'{field}"{name}"\r\n\r\n{value}\r\n'.encode() for name, value in asked.items()]
        for number, picture in enumerate(shown):
            name = "mask" if "mask" in painting and number == len(shown) - 1 else "image[]"
            head = f'{field}"{name}"; filename="{number}.png"\r\nContent-Type: image/png\r\n\r\n'
            parts += [head.encode(), picture, b"\r\n"]
        body = b"".join([*parts, f"--{border}--\r\n".encode()])
        answer = answered(f"{address}/images/edits", body, f"multipart/form-data; boundary={border}", key)
    else:
        answer = answered(f"{address}/images/generations", json.dumps(asked).encode(), "application/json", key)
    picture = answer["data"][0]
    return base64.b64decode(picture["b64_json"]) if picture.get("b64_json") else fetched(picture["url"])


def by_nano_banana(painting: dict, prompt: str, shown: list[bytes]) -> bytes:
    """Nano Banana 3. It keeps what it is shown in its place, so what it paints can be laid into the land."""
    address = os.environ["NANOBANANA_BASE_URL"].rstrip("/").removesuffix("/v1beta")
    key = os.environ["NANOBANANA_API_KEY"]
    pictures = [
        {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(picture).decode()}} for picture in shown
    ]
    asked = {
        "contents": [{"role": "user", "parts": [{"text": prompt}, *pictures]}],
        "generationConfig": {
            "responseModalities": ["TEXT", "IMAGE"],
            "imageConfig": {"aspectRatio": painting["aspect"], "imageSize": painting["resolution"]},
        },
    }
    answer = answered(
        f"{address}/v1beta/models/{MODELS['nano-banana']}:generateContent",
        json.dumps(asked).encode(),
        "application/json",
        {"x-goog-api-key": key, "Authorization": f"Bearer {key}"},
    )
    # Its first thoughts may hold a picture as well.
    parts = [part for one in answer["candidates"] for part in one["content"]["parts"] if not part.get("thought")]
    for part in reversed(parts):
        if "inlineData" in part:
            return base64.b64decode(part["inlineData"]["data"])
        if "fileData" in part:
            return fetched(part["fileData"]["fileUri"])
    raise ValueError(f"It gave no picture: {' '.join(part.get('text', '') for part in parts)[:300]}")


def paint(painting: dict, prompt: str, shown: list[bytes], out: Path) -> bool:
    if out.exists():
        print(f"{out} is there")
        return True
    begun = time.time()
    try:
        picture = {"gpt": by_gpt, "nano-banana": by_nano_banana}[painting["by"]](painting, prompt, shown)
        painted = cv2.imdecode(np.frombuffer(picture, np.uint8), cv2.IMREAD_UNCHANGED)
        keep(painted, out)
    except (OSError, KeyError, ValueError) as error:
        told = repr(error)
        if isinstance(error, urllib.error.HTTPError):
            told += error.read(400).decode(errors="replace")
        for service in SERVICES:
            # Whoever has only one of the two painters leaves the other's empty or out.
            if own := os.environ.get(service):
                told = told.replace(own, f"<{service}>")
        print(f"{out.name} was not painted: {told}")
        return False
    print(f"{out}: {painted.shape[1]} x {painted.shape[0]} in {time.time() - begun:.0f} seconds", flush=True)
    return True


if __name__ == "__main__":
    wonder, name = sys.argv[1:3]
    takes = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    listed = tomllib.loads((TOOLING / wonder / "paintings.toml").read_text())
    painting = listed[name]
    # What several paintings are told stands under [shared] once.
    prompt = prose(painting["prompt"].format(**listed["shared"]))
    # None of the painters takes anything but PNG.
    shows = [*painting["shows"], *([painting["mask"]] if "mask" in painting else [])]
    shown = [cv2.imencode(".png", picture_of(wonder, one))[1].tobytes() for one in shows]
    mark = mark_of(painting, prompt, shown)
    outs = [TAKES / wonder / f"{name}-{mark}-{take + 1}.webp" for take in range(takes)]
    with ThreadPoolExecutor(8) as painters:
        done = list(painters.map(lambda out: paint(painting, prompt, shown, out), outs))
    sys.exit(not all(done))
