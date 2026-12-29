"""Lifts the painted root and all that is drawn apart from it off their sheets, and sets each back onto the rough one
over which it was painted.

    uv run python -m ginseng.cels [FOLDER]

The leaves, the pot and the berry are held where the rough drawing says (`art/ginseng-holds.ts`). A painter keeps a
figure in its place only to a few pixels, so each is moved by one shift and one scale until it covers the rough one
best, and never bent. Until a sheet has been painted, the rough one takes its place.
"""

import json
import subprocess
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np

from kit.cels import covering, keep_boxes, lifted, tight, uncovered
from kit.facts import facts
from kit.paths import MADE, ORIGINALS, TOOLING, art_folder, made, original
from kit.pictures import LUMA, blur, bytes_of, eased, read

FOLDER = MADE / "ginseng"
# How far a drawing may have moved, as a share of its cell, and how much it may have grown or shrunk.
SHIFT, GROWTH = 0.03, 0.05
# Which view of its turn shows the stone with its front edge raised.
LID = 14
# Of an arm that was painted later so much of the skin around it comes along, and so much more of what lies below it to
# the right, where its shadow falls. In map units.
ROOM, SHADE = 0.09, (0.03, -0.13)


def layout() -> dict:
    """How the guides were laid out, which drawings were painted once more, and of which the arms (`painted.ts`)."""
    code = (
        "import { AGAIN, ARMS, PAINTED_ROOT } from './ginseng/painted';"
        "console.log(JSON.stringify({ ...PAINTED_ROOT, again: AGAIN, arms: ARMS }));"
    )
    told = subprocess.run(["pnpm", "exec", "tsx", "-e", code], cwd=TOOLING, stdout=subprocess.PIPE, check=True)
    return json.loads(told.stdout)


def placed(paint: np.ndarray, share: float, x: float, y: float, size: tuple[int, int]) -> np.ndarray:
    """A drawing at another size about the middle of its cell, and moved by so many pixels."""
    middle = paint.shape[1] / 2, paint.shape[0] / 2
    way = np.float32([[share, 0, size[0] / 2 + x - share * middle[0]], [0, share, size[1] / 2 + y - share * middle[1]]])
    # Colours count by how much they cover, or the black under the ground would creep in.
    light = covering(paint)
    if share < 0.8:
        light = cv2.GaussianBlur(light, (0, 0), 0.36 / share)
    out = cv2.warpAffine(light, way, size, flags=cv2.INTER_CUBIC)
    cover = np.clip(out[..., 3:], 0, 1)
    return np.dstack([np.clip(out[..., :3], 0, 1) / np.maximum(cover, 1e-3), cover])


def fit(cover: np.ndarray, rough: np.ndarray) -> tuple[float, float, float]:
    """By which scale and shift one outline covers the other best."""
    best, share, x, y = -1.0, 1.0, 0.0, 0.0
    size = rough.shape[1], rough.shape[0]
    middle = size[0] / 2, size[1] / 2
    step, grow = SHIFT * size[0] / 2, GROWTH / 2
    while step > 0.2:
        found = share, x, y
        for some in (found[0] - grow, found[0], found[0] + grow):
            for off in (found[1] - step, found[1], found[1] + step):
                for down in (found[2] - step, found[2], found[2] + step):
                    corner = middle[0] * (1 - some) + off, middle[1] * (1 - some) + down
                    here = cv2.warpAffine(cover, np.float32([[some, 0, corner[0]], [0, some, corner[1]]]), size)
                    alike = np.minimum(here, rough).sum() / np.maximum(here, rough).sum()
                    if alike > best:
                        best, share, x, y = alike, some, off, down
        if (share, x, y) == found:
            step, grow = step / 2, grow / 2
    return share, x, y


def dusty(sheet: np.ndarray, blue: float, red: float) -> np.ndarray:
    """What thins out into single grains or a haze, as light from 0 to 1 with its cover. It has at most so much blue and
    red to its green, and the ground has no green at all. So whatever blue goes beyond that comes from the ground."""
    picture = np.float32(sheet) / 255
    ground = np.median(picture[:12].reshape(-1, 3), axis=0)
    cover = np.clip(1.02 - np.maximum(picture[..., 0] - blue * picture[..., 1], 0) / ground[0], 0, 1)
    cover *= eased(cover, 0.03, 0.1)
    paint = (picture - (1 - cover[..., None]) * ground) / np.maximum(cover[..., None], 0.06)
    paint[..., 0] = np.minimum(paint[..., 0], 1.15 * blue * paint[..., 1])
    paint[..., 2] = np.minimum(paint[..., 2], red * paint[..., 1])
    return np.dstack([np.clip(paint, 0, 1), cover])


def painted(name: str, guide: str) -> tuple[np.ndarray, np.ndarray]:
    """A sheet as it was painted, without its ground, and what the rough one covers of it."""
    rough = read(made(FOLDER / f"{guide}.webp", "pnpm exec tsx ginseng/draw.ts guides"))[..., :3]
    path = f"ginseng/{name}.avif"
    sheet = read(original(path)) if (ORIGINALS / path).exists() else rough
    return lifted(sheet), cv2.resize(lifted(rough)[..., 3], sheet.shape[1::-1], interpolation=cv2.INTER_AREA)


def clean(cel: np.ndarray, *, berry: bool = False) -> np.ndarray:
    """Nothing on the root has nearly as much blue as green, so where a reddish spot has, the ground has crept in: into
    its thinnest rootlets above all. A berry has hardly any blue beside its red, and the ground as much of both."""
    blue, green, red = (np.maximum(cel[..., c], 1e-3) for c in range(3))
    crept = eased(blue / green, 0.8, 0.94) * eased(red / green, 1.06, 1.2)
    if berry:
        crept *= eased(blue / red, 0.3, 0.45)
    cel[..., 0] += (0.62 * green - blue) * crept
    cel[..., 2] += (np.minimum(red, 1.36 * green) - red) * crept
    return cel


def swelling(cel: np.ndarray) -> np.ndarray:
    """A bump is no berry: it has the skin of the root and is only flushed towards its tip, and nothing on it shines."""
    solid = cel[..., 3] > 0.5
    light = cel[..., :3] @ LUMA
    shade = np.clip(light / np.quantile(light[solid], 0.6), 0.7, 1.05)
    rows = np.flatnonzero(solid.any(axis=1))
    high = 1 - (np.arange(cel.shape[0]) - rows[0]) / (rows[-1] - rows[0])
    flushed = 0.72 * eased(high, 0.3, 0.86)[:, None, None]
    skin, flush = np.float32([0.60, 0.79, 0.90]), np.float32([0.40, 0.49, 0.85])
    cel[..., :3] = (skin * (1 - flushed) + flush * flushed) * shade[..., None]
    return cel


def drawings(name: str, plan: dict, gone: set[int]) -> dict[int, np.ndarray]:
    """The drawings of a sheet by their place on it, each in its cell and on the spot of the rough one, but for those
    that were painted once more."""
    columns, rows = plan["columns"], plan["rows"]
    paint, rough = painted(name, f"guide-{name.removeprefix('root-')}")
    cell = paint.shape[1] / columns
    side = round(cell)
    out, off = {}, []
    for index in set(range(columns * rows)) - gone:
        left, top = round(index % columns * cell), round(index // columns * cell)
        box = np.s_[top : top + side, left : left + side]
        mine, own = paint[box], rough[box]
        if own.max() < 0.5:
            continue
        mine = alone(mine)
        small = 200 / side
        share, x, y = fit(cv2.resize(mine[..., 3], None, fx=small, fy=small), cv2.resize(own, None, fx=small, fy=small))
        off.append((share, x / small, y / small))
        out[index] = clean(placed(mine, share, x / small, y / small, (side, side)))
    scales, shifts = np.split(np.array(off), [1], axis=1)
    print(f"{name}: {scales.min():.3f} to {scales.max():.3f} times as large", end=", ")
    print(f"moved by up to {np.abs(shifts).max():.1f} of {side} pixels")
    return out


def alone(cel: np.ndarray) -> np.ndarray:
    """A drawing without the hairs of its neighbours that reach over the edge of its cell."""
    solid = np.uint8(cel[..., 3] > 0.2)
    _, names, stats, _ = cv2.connectedComponentsWithStats(cv2.dilate(solid, np.ones((5, 5), np.uint8)))
    return np.dstack([cel[..., :3], cel[..., 3] * (names == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA])))])


def around(limb: dict, side: int, unit: float, foot: tuple[float, float]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """What of a drawing its arms take up, before and now, with a little of the skin and their shadow. The skin round
    that, which both paintings show alike. And its arms as they are now, with nothing around them."""
    masks = [np.zeros((side, side), np.uint8) for _ in range(3)]
    now = len(limb["arms"]) // 2
    for i, joints in enumerate(limb["arms"]):
        for (ax, ay, one), (bx, by, other) in zip(joints, joints[1:], strict=False):
            if not max(one, other):
                continue
            for mask, room in zip(masks, (ROOM, ROOM + 0.22, 0.03), strict=True):
                if mask is masks[2] and i < now:
                    continue
                for right, up in ((0, 0),) if mask is masks[2] else ((0, 0), SHADE):
                    ends = [(foot[0] + (x + right) * unit, foot[1] - (y + up) * unit) for x, y in ((ax, ay), (bx, by))]
                    wide = round(2 * (max(one, other) + room) * unit)
                    cv2.line(mask, *(tuple(round(v) for v in end) for end in ends), 255, wide, cv2.LINE_AA)
    # Its face stays what it was, down to the lower lip.
    down, across = np.mgrid[:side, :side]
    x, y = limb["face"]
    far = np.hypot((across - foot[0] - x * unit) / (0.7 * unit), (down - foot[1] + (y - 0.02) * unit) / (0.38 * unit))
    free = eased(far, 0.92, 1.12)
    own, wider, arms = (
        blur(np.float32(mask) / 255, soft * unit) for mask, soft in zip(masks, (0.05, 0.05, 0.012), strict=True)
    )
    return own * free, wider * free * (1 - own * free), arms


def blueless(cel: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """A drawing without the flat blue shapes that stood in for pot and paper, and how far there was blue at a spot."""
    blue = eased((cel[..., 0] - np.maximum(cel[..., 1], cel[..., 2])) * cel[..., 3], 0.06, 0.36)
    cover = cel[..., 3] * (1 - blue)
    # On an edge a little of the blue shines through, so what is there takes on the colour of the paint beside it.
    solid = cover**4
    beside = blur(cel[..., :3] * solid[..., None], 1.8) / np.maximum(blur(solid, 1.8)[..., None], 1e-3)
    near = eased(blur(blue, 1.6), 0.02, 0.3)[..., None] * (1 - solid[..., None])
    return np.dstack([cel[..., :3] + (beside - cel[..., :3]) * near, cover]), blue


def lit_alike(new: np.ndarray, old: np.ndarray, skin: np.ndarray, far: float) -> tuple[np.ndarray, float]:
    """A drawing in the light of an older one. Where both show the same skin, one tells how much lighter the other is,
    and that holds for what lies so many pixels around such a spot. How much lighter it got is told for the whole."""
    known = skin * eased(old[..., 3], 0.9, 1) * eased(new[..., 3], 0.9, 1)
    whole = [(one[..., :3] * known[..., None]).sum((0, 1)) for one in (old, new)]
    near = [
        blur(one[..., :3] * known[..., None], far) + 0.02 * all_ / known.sum()
        for one, all_ in zip((old, new), whole, strict=True)
    ]
    tone = np.clip(near[0] / np.maximum(near[1], 1e-4), 0.75, 1.3)
    return np.dstack([np.clip(new[..., :3] * tone, 0, 1), new[..., 3]]), (whole[0] / whole[1]).mean()


def armed(name: str, plan: dict, before: list[np.ndarray]) -> list[tuple[np.ndarray, np.ndarray]]:
    """Drawings with the arms that were painted later. Nothing else of those is taken: face, legs and outline stay as
    they were. And their arms alone, with the shadow that they cast on what they hold."""
    sheet = plan["arms"][name]
    paint, rough = painted(name, f"guide-{name}")
    limbs = json.loads(made(FOLDER / f"limbs-{name}.json", "pnpm exec tsx ginseng/draw.ts guides").read_text())
    times = paint.shape[1] / (sheet["columns"] * sheet["wide"])
    wide, high = round(sheet["wide"] * times), round(sheet["high"] * times)
    side = before[0].shape[1]
    unit = plan["scale"] * side / plan["cell"]
    ratio = unit / (sheet["scale"] * times)
    foot = plan["foot"][0] * side, plan["foot"][1] * side
    # From the soles in its own cell to those in the older one.
    off = [foot[i] - side / 2 - ratio * (sheet["foot"][i] - 0.5) * (wide, high)[i] for i in range(2)]
    out, scales, tones = [], [], []
    for index, (old, limb) in enumerate(zip(before, limbs, strict=True)):
        left, top = index % sheet["columns"] * wide, index // sheet["columns"] * high
        box = np.s_[top : top + high, left : left + wide]
        mine = alone(paint[box])
        small = 200 / wide
        share, x, y = fit(*(cv2.resize(cover, None, fx=small, fy=small) for cover in (mine[..., 3], rough[box])))
        x, y = x / small, y / small
        new = placed(mine, share * ratio, ratio * x + off[0], ratio * y + off[1], (side, side))
        new, blue = blueless(new)
        new = clean(new, berry=True)
        own, skin, arms = around(limb, side, unit, foot)
        new, tone = lit_alike(new, old, skin, 0.3 * unit)
        # Behind what it holds nothing may be left of the arms that it had before. Right at the edge that does no harm.
        gone = own * eased(blur(blue, 0.05 * unit), 0.75, 0.98)
        own *= 1 - blue
        light = [covering(one) for one in (old, new)]
        both = (light[0] * (1 - own[..., None]) + light[1] * own[..., None]) * (1 - gone[..., None])
        hands = new[..., 3] * arms
        shade = np.roll(blur(hands, 0.04 * unit), (round(0.05 * unit), round(0.03 * unit)), (0, 1)) * blue * 0.5
        cover = hands + shade * (1 - hands)
        dark = np.float32([0.05, 0.06, 0.05])
        lone = (new[..., :3] * hands[..., None] + dark * (shade * (1 - hands))[..., None]) / np.maximum(cover, 1e-3)[
            ..., None
        ]
        # Those get a cell of their own, over the soles and as high as the middle between both hands.
        cell, own = facts()["ginseng"]["props"]["hands"], facts()["ginseng"]["props"]["scale"] / unit
        (_, _, across, down), (_, middle) = cell["at"], cell["held"]
        lift = middle - down / 2 - (foot[1] - side / 2 - limb["palm"][1] * unit) * own
        lone = placed(np.dstack([lone, cover]), own, 0, lift, (across, down))
        out.append((uncovered(both), lone))
        scales.append(share)
        tones.append(tone)
    print(f"{name}: {min(scales):.3f} to {max(scales):.3f} times as large", end=", ")
    print(f"{min(tones):.2f} to {max(tones):.2f} times as light")
    return out


def pack_root() -> dict[tuple[str, int], np.ndarray]:
    """Both sheets of the root. What comes back are the arms alone of all drawings for which they were painted later."""
    plan = layout()
    sheet = facts()["ginseng"]["root"]
    (wide, high), (columns, rows), (x, y) = sheet["cell"], sheet["grid"], sheet["foot"]
    share = sheet["scale"] / plan["scale"]
    runs = {name: run for name, run in sheet["runs"].items() if name != "spare"}
    names = [(name, i) for name, run in runs.items() for i in range(run["count"])]
    again = [(name, i) for name, (first, last) in plan["again"].items() for i in range(first, last + 1)]
    pages: list[dict[int, np.ndarray]] = [{}, {}]
    many = plan["columns"] * plan["rows"]
    sheets = [f"root-{1 + first // many}" for first in range(0, len(names), many)] + ["again"]
    drawn = [names[first : first + many] for first in range(0, len(names), many)] + [again]
    gone = [{i for i, one in enumerate(some) if one in again} for some in drawn[:-1]] + [set()]
    with ProcessPoolExecutor(4) as workers:
        found = workers.map(drawings, sheets, [plan] * len(sheets), gone)
        cels = {some[index]: cel for some, all_ in zip(drawn, found, strict=True) for index, cel in all_.items()}
    hands = {}
    for name, one in plan["arms"].items():
        some = [(run, i) for run, (first, last) in one["runs"].items() for i in range(first, last + 1)]
        for which, (whole, lone) in zip(some, armed(name, plan, [cels[which] for which in some]), strict=True):
            cels[which], hands[which] = whole, lone
    for (name, i), paint in cels.items():
        place = runs[name]["from"] + i
        side = paint.shape[1]
        own = share * plan["cell"] / side
        # From the soles in the painter's cell to those in the map's.
        off = x - wide / 2 - (plan["foot"][0] - 0.5) * side * own
        down = y - high / 2 - (plan["foot"][1] - 0.5) * side * own
        page, spot = divmod(place, columns * rows)
        pages[page][spot] = placed(paint, own, off, down, (wide, high))
    told = {}
    for page, name, width, what in (
        (0, "FIRST_CELS", 2816, "first visit"),
        (1, "LATER_CELS", 1536, "three after that"),
    ):
        sheet, boxes = tight([pages[page][spot] for spot in sorted(pages[page])], width, 4, 8)
        keep_cels(sheet, f"root-{page}")
        told[name] = (f"The root in the {what}.", sheet, 8, boxes)
    keep_boxes(art_folder() / "ginseng-cels.ts", "tooling/ginseng/cels.py", told)
    return hands


def pack_things(hands: dict[tuple[str, int], np.ndarray]) -> None:
    """The stone, the pot, the leaves, the charm and what is small, each in its cell of the map's sheets."""
    known = facts()["ginseng"]
    pages = {name: np.zeros((*known[name]["size"][::-1], 4), np.float32) for name in ("rest", "props")}
    for name in ("things", "stones", "leaves", "small"):
        paint, rough = painted(name, f"guide-{name}")
        plan = json.loads((FOLDER / f"guide-{name}.json").read_text())
        times = paint.shape[1] / plan["wide"]
        for one in plan["places"]:
            if "on" not in one:
                continue
            left, top, across, down = (round(value * times) for value in one["from"])
            x, y, wide, high = one["cell"]
            # What stands in the middle of a wide cell may have grown beyond its own part of that.
            room = round(0.04 * across)
            box = np.s_[max(0, top - room) : top + down + room, max(0, left - room) : left + across + room]
            mine, own = paint[box], rough[box]
            if one.get("soil"):
                mine = dusty(read(original(f"ginseng/{name}.avif")), 0.76, 1.34)[box]
            small = 260 / mine.shape[1]
            share, right, below = fit(*(cv2.resize(cover, None, fx=small, fy=small) for cover in (mine[..., 3], own)))
            print(f"{name} {x},{y}: {share:.3f} times as large, moved by {right / small:.1f}, {below / small:.1f}")
            fitted = placed(mine, share, right / small, below / small, mine.shape[1::-1])
            middle = (
                left + across / 2 - box[1].start - mine.shape[1] / 2,
                top + down / 2 - box[0].start - mine.shape[0] / 2,
            )
            scale = wide / across
            cel = placed(fitted, scale, -middle[0] * scale, -middle[1] * scale, (wide, high))
            if one.get("rooted"):
                # Its lower edge goes over into what it grows on.
                cel = swelling(cel)
                cel[..., 3] *= eased(np.arange(high)[::-1, None] / high, 0.06, 0.3)
            if one.get("soil") and wide > 2 * high:
                # Its ends had come out as a pale haze.
                across = np.arange(wide)[None, :] / wide
                cel[..., 3] *= eased(across, 0.05, 0.17) * eased(1 - across, 0.05, 0.17)
            pages[one["on"]][y : y + high, x : x + wide] = cel
    # One view of its turn shows the stone tipped over to the back.
    lid, slab = known["rest"]["lid"]["at"], known["props"]["slab"]
    row, column = divmod(LID, slab["columns"])
    left, top = column * slab["at"][2], row * slab["at"][3] + (slab["at"][3] - lid[3]) // 2
    view = pages["props"][top : top + lid[3], left : left + lid[2]]
    pages["rest"][lid[1] : lid[1] + lid[3], lid[0] : lid[0] + lid[2]] = view
    left, top, wide, high = known["props"]["hands"]["at"]
    order = [(run, i) for run, (first, last) in known["props"]["hands"]["of"].items() for i in range(first, last + 1)]
    for place, which in enumerate(order):
        down, along = divmod(place, known["props"]["hands"]["columns"])
        y, x = top + down * high, left + along * wide
        pages["props"][y : y + high, x : x + wide] = hands[which]
    for name, picture in pages.items():
        keep_cels(picture, name)


def pack_dust() -> None:
    """The puffs of dust, on one sheet as they were painted."""
    dust = facts()["ginseng"]["dust"]
    size = dust["cell"][0] * dust["grid"][0], dust["cell"][1] * dust["grid"][1]
    paint, cover = np.split(dusty(read(original("ginseng/dust.avif")), 0.8, 1.09), [3], axis=2)
    cover = cover[..., 0]
    # A thin veil has no colour of its own to speak of, so it takes on that of the dust around it.
    thick = cover * eased(cover, 0.45, 0.9)
    broad = blur(paint * thick[..., None], 24) / (blur(thick, 24)[..., None] + 1e-4)
    known = eased(blur(thick, 24), 0.002, 0.02)[..., None]
    plain = np.float32([0.60, 0.71, 0.78])
    paint += (broad * known + plain * (1 - known) - paint) * (1 - eased(cover, 0.3, 0.75))[..., None]
    light = covering(np.dstack([np.clip(paint, 0, 1), cover]))
    light = cv2.resize(light, size, interpolation=cv2.INTER_AREA)
    keep_cels(uncovered(light), "dust")


def keep_cels(picture: np.ndarray, name: str) -> None:
    # Nothing may be left in what covers nothing, or it would creep into the edges of the smaller levels.
    picture[..., :3] *= eased(picture[..., 3:], 0, 0.02)
    cv2.imwrite(str(FOLDER / f"{name}.png"), bytes_of(picture))


if __name__ == "__main__":
    pack_things(pack_root())
    pack_dust()
