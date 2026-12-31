# /// script
# requires-python = ">=3.12"
# dependencies = ["fonttools==4.68.0", "brotli==1.2.1"]
# ///
"""Regroups the Noto SC variable fonts into slices ordered by the text this site shows.

Google Fonts slices Chinese by how often characters occur across the whole web, so one page here touched about 50
slices for a few hundred characters. This tool downloads those slices, keeps every glyph, outline, weight and layout
feature, and changes only which file a character lives in. "Web fonts" in docs/architecture/design-system.md lists the
groups. It reads the corpus apps/wiki/tooling/build/font-corpus.ts prints on stdin.
"""

import copy
import json
import re
import sys
import urllib.request
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from io import BytesIO
from itertools import chain
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable

UI = Path(__file__).resolve().parents[2]
FONTS = UI / "src/fonts"
STYLESHEET = UI / "src/styles/fonts.css"
GALLERY_MODULE = UI / "src/fonts/gallery.ts"
SLICE_SIZE = 240
# A gallery screen touches every slice of its tier, so one file per family saves the requests and, above all, the
# layout of the whole page that each arriving face causes. The page preloads this tier's files.
GALLERY_TIER = "gallery"
# The same request the browser would make; an older agent would receive unsliced TrueType.
AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
FAMILIES = (
    # The metrics fit a local face to the web font, as next/font computed them, so text holds its place until it arrives.
    ("sans", "Noto Sans SC", "100 900", "Arial", "110.73%", "27.49%", "104.76%"),
    ("serif", "Noto Serif SC", "200 900", "Times New Roman", "95.04%", "23.62%", "121.11%"),
)


def is_ideograph(code):
    return 0x3400 <= code <= 0x9FFF or 0xF900 <= code <= 0xFAFF or 0x20000 <= code <= 0x3FFFF


def fetch(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT})) as response:
        return response.read()


def google_slices(family, weights):
    """Google's slices in stylesheet order, each with the characters its unicode-range claims. A file also maps a few
    it does not claim, such as the space it needs for shaping, and claims a few it does not map: the browser then
    substitutes from the same file (U+2010 takes the hyphen), so symbols keep the whole claim."""
    axis = weights.replace(" ", "..")
    css = fetch(f"https://fonts.googleapis.com/css2?family={family.replace(' ', '+')}:wght@{axis}&display=swap").decode()
    slices = []
    for face in re.findall(r"@font-face\s*{([^}]*)}", css):
        url = re.search(r"url\((.+?\.woff2)\)", face)[1]
        claimed = re.search(r"unicode-range:([^;]*)", face)[1]
        codes = [
            code
            for start, end in re.findall(r"U\+([0-9a-f]+)(?:-([0-9a-f]+))?", claimed, re.IGNORECASE)
            for code in range(int(start, 16), int(end or start, 16) + 1)
        ]
        slices.append((TTFont(BytesIO(fetch(url))), codes))
    return slices


def symbols_only(font, codes):
    """Google's slice reduced to the given symbols, its layout features intact."""
    options = Options()
    options.layout_features = ["*"]
    options.notdef_outline = True
    options.hinting = True
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=codes)
    result = copy.deepcopy(font)
    subsetter.subset(result)
    return result


def ideograph_slice(sources, codes):
    """One font holding the given ideographs. All slices of a family come from one design, so outlines, variations and
    advances copy over unchanged; an ideograph takes part in no layout feature a browser applies by default."""
    base = sources[codes[0]][0]
    result = TTFont(sfntVersion=base.sfntVersion)
    names = [".notdef", *(f"uni{code:04X}" if code <= 0xFFFF else f"u{code:X}" for code in codes)]
    origins = [(base, ".notdef"), *(sources[code] for code in codes)]
    result.setGlyphOrder(names)
    for tag in ("head", "hhea", "maxp", "OS/2", "name", "post", "fvar", "avar", "STAT", "gasp", "vhea", "BASE"):
        result[tag] = copy.deepcopy(base[tag])
    for tag in ("hmtx", "vmtx"):
        result[tag] = newTable(tag)
        result[tag].metrics = {name: font[tag].metrics[glyph] for name, (font, glyph) in zip(names, origins)}
    result["glyf"], result["loca"], result["gvar"] = newTable("glyf"), newTable("loca"), newTable("gvar")
    result["glyf"].glyphOrder, result["glyf"].glyphs = names, {}
    result["gvar"].version, result["gvar"].reserved, result["gvar"].variations = 1, 0, {}
    for name, (font, glyph) in zip(names, origins):
        outline = font["glyf"][glyph]
        if outline.isComposite():
            raise ValueError(f"{glyph} is composite; copy its components too")
        result["glyf"].glyphs[name] = copy.deepcopy(outline)
        result["gvar"].variations[name] = copy.deepcopy(font["gvar"].variations.get(glyph, []))
    # Format 12 reaches the ideographs beyond the Basic Multilingual Plane.
    table = CmapSubtable.newSubtable(12)
    table.platformID, table.platEncID, table.language = 3, 10, 0
    table.reserved, table.length, table.nGroups = 0, 0, 0
    table.cmap = dict(zip(codes, names[1:]))
    result["cmap"] = newTable("cmap")
    result["cmap"].tableVersion, result["cmap"].tables = 0, [table]
    return result


def write(font, name):
    font.flavor = "woff2"
    font.recalcTimestamp = False
    font.save(FONTS / name)


def unicode_range(codes):
    ranges = []
    for code in sorted(codes):
        if ranges and code == ranges[-1][1] + 1:
            ranges[-1][1] = code
        else:
            ranges.append([code, code])
    return ",".join(f"U+{start:x}" if start == end else f"U+{start:x}-{end:x}" for start, end in ranges)


def chunks(items, size):
    return [items[index:index + size] for index in range(0, len(items), size)]


def order_faces(faces):
    """Browsers match the last face first. Keep overlapping symbols in source order and Latin last.
    The ideograph slices are disjoint, so put the most frequent ones closest to the end."""
    symbols = [rule for name, rule in faces if name in ("symbols", "marks")]
    ideographs = [rule for name, rule in faces if name not in ("symbols", "marks", "latin")]
    latin = [rule for name, rule in faces if name == "latin"]
    return [*symbols, *reversed(ideographs), *latin]


def build_family(job):
    (key, family, weights, local, ascent, descent, adjust), tiers = job
    fonts = google_slices(family, weights)
    ideographs = {
        code: (font, cmap[code])
        for font, claimed in fonts
        for cmap in [font.getBestCmap()]
        for code in claimed
        if is_ideograph(code) and code in cmap
    }
    shown = {ord(character) for tier in tiers for character in tier[key]}
    slices, placed = [], set()
    # Google's own order: where its symbol ranges overlap, the last face declared wins, and Latin comes last.
    for font, claimed in fonts:
        symbols = [code for code in claimed if not is_ideograph(code)]
        if font is fonts[-1][0]:
            parts = {"latin": symbols}
        else:
            # The slice with Chinese punctuation also carries kana, bopomofo and a second Latin alphabet.
            parts = {
                "symbols": [code for code in symbols if code not in shown],
                "marks": [code for code in symbols if code in shown],
            }
        # A slice may claim only symbols it has no glyph for; browsers reject a font that maps nothing.
        mapped = set(font.getBestCmap())
        slices.extend((name, symbols_only(font, codes), codes) for name, codes in parts.items() if mapped & set(codes))
    for tier in tiers:
        codes = [code for code in map(ord, tier[key]) if code in ideographs and code not in placed]
        placed.update(codes)
        size = len(codes) if tier["name"] == GALLERY_TIER else SLICE_SIZE
        slices.extend((tier["name"], ideograph_slice(ideographs, chunk), chunk) for chunk in chunks(codes, size))
    rest = sorted(code for code in ideographs if code not in placed)
    slices.extend(("rest", ideograph_slice(ideographs, chunk), chunk) for chunk in chunks(rest, SLICE_SIZE))

    gallery_text = {ord(character) for tier in tiers if tier["name"] == GALLERY_TIER for character in tier[key]}
    faces, gallery, body_sample, counts = [], [], [], Counter()
    for name, font, codes in slices:
        counts[name] += 1
        file = f"noto-{key}-sc-{name}-{counts[name]}.woff2"
        write(font, file)
        # One glyph selects each near-universal character body slice via FontFaceSet.load.
        if key == "sans" and ((name == "common" and counts[name] <= 3) or (name == "lore" and counts[name] == 1)):
            body_sample.append(chr(min(codes)))
        if name == "latin" or gallery_text & set(codes):
            gallery.append(file)
        faces.append((
            name,
            f'@font-face{{font-family:"{family}";font-style:normal;font-weight:{weights};font-display:swap;'
            f'src:url("../fonts/{file}?no-inline") format("woff2");unicode-range:{unicode_range(codes)}}}'
        ))
    css = order_faces(faces)
    css.append(
        f'@font-face{{font-family:"{family} Fallback";src:local("{local}");ascent-override:{ascent};'
        f"descent-override:{descent};line-gap-override:0%;size-adjust:{adjust}}}"
    )
    return css, gallery, body_sample


def main():
    tiers = json.load(sys.stdin)
    with ProcessPoolExecutor() as workers:
        for stale in FONTS.glob("*.woff2"):
            stale.unlink()
        css, gallery, body_sample = map(list, map(chain.from_iterable, zip(*workers.map(build_family, [(family, tiers) for family in FAMILIES]))))
    generated = "Generated by packages/ui/tooling/fonts/slice_fonts.py; regenerate instead of editing."
    STYLESHEET.write_text("\n".join([f"/* {generated} */", *css, ""]))
    GALLERY_MODULE.write_text("\n".join([
        f"// {generated}",
        *(f"import font{index} from './{file}?url&no-inline';" for index, file in enumerate(gallery)),
        "",
        "/** One glyph per frequent body slice for the first character intent. */",
        f"export const CHARACTER_BODY_FONT_SAMPLE = '{''.join(body_sample)}';",
        "",
        "/** The files a character gallery's first screen needs. */",
        f"export const GALLERY_FONTS: readonly string[] = [{', '.join(f'font{index}' for index in range(len(gallery)))}];",
        "",
    ]))


if __name__ == "__main__":
    main()
