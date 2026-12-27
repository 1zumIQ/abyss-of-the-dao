"""Has the image models paint for a wonder: designs, and light or pieces that other programs then lay into the map.

    uv run --env-file ../../../.env kit/paint.py WONDER PAINTING [TAKES]

EVERY TAKE COSTS MONEY. WONDER is a folder of programs, such as `dragon` or `kun/body`. Its `paintings.toml` says for
each painting who paints it, what it is told, whether the ground is to stay transparent, and what the painter is shown:
originals by their names, outlines (`guides/<name>.svg`), what other programs have made for it, which lies in
.daoyuan/world-map/<wonder> (`made/<name>`), and lines on top of any of these (`{ lines = ..., over = ... }`).

The takes go to .daoyuan/world-map/<wonder>/takes, and one that is there is never painted again. **No painter paints the
same picture twice, so the one that is chosen is an original**: copy it to `originals/<wonder>/<painting>.webp`, where
the other programs and later paintings find it, and commit it with them.

The addresses and keys of the two services come from the environment (see .env.example) and are never shown.
"""

import base64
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

from kit.paths import MADE, TOOLING, original
from kit.pictures import keep, read

SERVICES = ("OPENAI_BASE_URL", "OPENAI_API_KEY", "NANOBANANA_BASE_URL", "NANOBANANA_API_KEY")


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
    return read(original(f"{wonder}/{shown}.webp"))


def by_gpt(painting: dict, prompt: str, shown: list[bytes]) -> bytes:
    """GPT Image. Good at designs. It shifts what it should keep and leaves grain, so nothing of it goes into the
    map."""
    address = os.environ["OPENAI_BASE_URL"].rstrip("/")
    key = {"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"}
    asked = {
        "model": "gpt-image-2.6-sunburst",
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
            head = f'{field}"image[]"; filename="{number}.png"\r\nContent-Type: image/png\r\n\r\n'
            parts += [head.encode(), picture, b"\r\n"]
        body = b"".join([*parts, f"--{border}--\r\n".encode()])
        answer = answered(f"{address}/images/edits", body, f"multipart/form-data; boundary={border}", key)
    else:
        answer = answered(f"{address}/images/generations", json.dumps(asked).encode(), "application/json", key)
    picture = answer["data"][0]
    return base64.b64decode(picture["b64_json"]) if picture.get("b64_json") else fetched(picture["url"])


def by_nano_banana(painting: dict, prompt: str, shown: list[bytes]) -> bytes:
    """Nano Banana 3. It keeps what it is shown in its place, so what it paints can be laid into the map."""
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
        f"{address}/v1beta/models/gemini-nano-banana-3:generateContent",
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
        print(f"{out.name} is there")
        return True
    begun = time.time()
    try:
        picture = {"gpt": by_gpt, "nano-banana": by_nano_banana}[painting["by"]](painting, prompt, shown)
        painted = cv2.imdecode(np.frombuffer(picture, np.uint8), cv2.IMREAD_UNCHANGED)
        keep(painted, out)
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError) as error:
        told = repr(error)
        if isinstance(error, urllib.error.HTTPError):
            told += error.read(400).decode(errors="replace")
        for service in SERVICES:
            told = told.replace(os.environ[service], f"<{service}>")
        print(f"{out.name} was not painted: {told}")
        return False
    print(f"{out.name}: {painted.shape[1]} x {painted.shape[0]} in {time.time() - begun:.0f} seconds", flush=True)
    return True


if __name__ == "__main__":
    wonder, name = sys.argv[1:3]
    takes = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    listed = tomllib.loads((TOOLING / wonder / "paintings.toml").read_text())
    painting = listed[name]
    # What several paintings are told stands under [shared] once.
    prompt = prose(painting["prompt"].format(**listed["shared"]))
    # None of the painters takes anything but PNG.
    shown = [cv2.imencode(".png", picture_of(wonder, one))[1].tobytes() for one in painting["shows"]]
    folder = MADE / wonder / "takes"
    folder.mkdir(parents=True, exist_ok=True)
    outs = [folder / f"{name}-{take + 1}.webp" for take in range(takes)]
    with ThreadPoolExecutor(8) as painters:
        done = list(painters.map(lambda out: paint(painting, prompt, shown, out), outs))
    sys.exit(not all(done))
