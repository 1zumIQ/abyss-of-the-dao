# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow==13.0.0"]
# ///
"""Has the image models paint for a wonder: designs, and light or pieces that other programs then lay into the map.

    uv run --env-file .env packages/world-map/tooling/paint.py WONDER PAINTING [TAKES]

EVERY TAKE COSTS MONEY. `<wonder>/paintings.toml` says for each painting who paints it, which pictures the painter is
shown and what it is told. The takes go to .daoyuan/world-map/<wonder>/takes, and one that is there is never painted
again. Copy the best one to .daoyuan/world-map/<wonder>/paintings/<painting>.png, where later paintings and the other
programs find it.

The addresses and keys of the two services come from the environment (see .env.example) and are never shown.
"""

import base64
import io
import json
import os
import sys
import time
import tomllib
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

MADE = Path(__file__).resolve().parents[3] / ".daoyuan/world-map"
SERVICES = ("OPENAI_BASE_URL", "OPENAI_API_KEY", "NANOBANANA_BASE_URL", "NANOBANANA_API_KEY")


def prose(text: str) -> str:
    """A blank line ends a paragraph, and all other breaks are only there for whoever reads the file."""
    return "\n".join(" ".join(paragraph.split()) for paragraph in text.strip().split("\n\n"))


def answered(address: str, body: bytes, kind: str, key: dict[str, str]) -> dict:
    request = urllib.request.Request(address, body, {"Content-Type": kind, "User-Agent": "image-client/1", **key})
    with urllib.request.urlopen(request, timeout=900) as response:
        return json.load(response)


def fetched(address: str) -> bytes:
    """A finished picture, which may need a moment until it is there."""
    for wait in (4, 8, 16, 32, 0):
        try:
            request = urllib.request.Request(address, headers={"User-Agent": "image-client/1"})
            with urllib.request.urlopen(request, timeout=180) as response:
                return response.read()
        except urllib.error.URLError:
            if not wait:
                raise
            time.sleep(wait)


def by_gpt(painting: dict, prompt: str, shown: list[Path]) -> bytes:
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
    }
    if shown:
        border = uuid.uuid4().hex
        field = f"--{border}\r\nContent-Disposition: form-data; name="
        parts = [f'{field}"{name}"\r\n\r\n{value}\r\n'.encode() for name, value in asked.items()]
        for path in shown:
            head = f'{field}"image[]"; filename="{path.name}"\r\nContent-Type: image/png\r\n\r\n'
            parts += [head.encode(), path.read_bytes(), b"\r\n"]
        body = b"".join([*parts, f"--{border}--\r\n".encode()])
        answer = answered(f"{address}/images/edits", body, f"multipart/form-data; boundary={border}", key)
    else:
        answer = answered(f"{address}/images/generations", json.dumps(asked).encode(), "application/json", key)
    picture = answer["data"][0]
    return base64.b64decode(picture["b64_json"]) if picture.get("b64_json") else fetched(picture["url"])


def by_nano_banana(painting: dict, prompt: str, shown: list[Path]) -> bytes:
    """Nano Banana 3. It keeps what it is shown in its place, so what it paints can be laid into the map."""
    address = os.environ["NANOBANANA_BASE_URL"].rstrip("/").removesuffix("/v1beta")
    key = os.environ["NANOBANANA_API_KEY"]
    pictures = [
        {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(path.read_bytes()).decode()}}
        for path in shown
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


def paint(name: str, painting: dict, prompt: str, shown: list[Path], out: Path) -> bool:
    if out.exists():
        print(f"{out.name} is there")
        return True
    begun = time.time()
    try:
        picture = {"gpt": by_gpt, "nano-banana": by_nano_banana}[painting["by"]](painting, prompt, shown)
        Image.open(io.BytesIO(picture)).save(out)
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError) as error:
        told = repr(error)
        if isinstance(error, urllib.error.HTTPError):
            told += error.read(400).decode(errors="replace")
        for service in SERVICES:
            told = told.replace(os.environ[service], f"<{service}>")
        print(f"{out.name} was not painted: {told}")
        return False
    print(f"{out.name}: {' x '.join(map(str, Image.open(out).size))} in {time.time() - begun:.0f} seconds", flush=True)
    return True


if __name__ == "__main__":
    wonder, name = sys.argv[1:3]
    takes = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    listed = tomllib.loads((Path(__file__).parent / wonder / "paintings.toml").read_text())
    painting = listed[name]
    # What several paintings are told stands under [shared] once.
    prompt = prose(painting["prompt"].format(**listed["shared"]))
    folder = MADE / wonder
    shown = [folder / "paintings" / f"{picture}.png" for picture in painting["shows"]]
    if missing := [str(path) for path in shown if not path.exists()]:
        sys.exit(f"The painter is to be shown what is not there: {', '.join(missing)}")
    (folder / "takes").mkdir(parents=True, exist_ok=True)
    outs = [folder / "takes" / f"{name}-{take + 1}.png" for take in range(takes)]
    with ThreadPoolExecutor(8) as painters:
        done = list(painters.map(lambda out: paint(name, painting, prompt, shown, out), outs))
    sys.exit(not all(done))
