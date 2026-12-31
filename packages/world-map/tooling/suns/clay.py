"""The pilgrim in clay: a jointed body in armour, seen as the map sees him, from behind and a little above.

He is only the layout. `poses.py` says how he moves and `cloak.py` lets his cloak hang from him by its weight, so
every drawing has the right place, size and weight before a painter paints over it (`guides.py`). All lengths are
shares of his height to the crown, x runs to the east, y away from us and z up.
"""

from typing import NamedTuple

import numpy as np
from numba import njit

# How far the map looks down on him, in degrees.
TILT = 24
# Heights of his joints and half the width between them, then the length of his limbs.
HIP, WAIST, CHEST, NECK, HEAD = 0.515, 0.62, 0.80, 0.842, 0.915
HIPS, SHOULDERS = 0.05, 0.108
UPPER, FORE, HAND = 0.176, 0.166, 0.112
THIGH, SHIN, ANKLE = 0.245, 0.235, 0.038
# What each part is made of: his cloak, smooth gold, dark cloth, skin, horsehair, bright rims, leather, and gold in rows
# of plates.
CLOAK, PLATE, CLOTH, SKIN, TUFT, RING, BOOT, LAMES = range(8)

Pose = dict[str, float]
# Standing with his arms at his sides. `lift` is the angle of an arm from hanging down, `swing` how far to the front it
# goes: at 0 out to the side, at 90 straight ahead. The forearm has its own two. `side`, `front` and `up` are where a
# foot stands, `point` how far its toes are down and `splay` which way a knee goes: 0 ahead, 90 out to the side.
STAND: Pose = {
    "x": 0,
    "y": 0,
    "z": 0,
    "yaw": 0,
    "twist": 0,
    "bow": 0,
    "lean": 0,
    "nod": 0,
    "look": 0,
    "tip": 0,
    **{
        f"{part}{hand}": value
        for hand in "lr"
        for part, value in {
            "lift": 9,
            "swing": 5,
            "fore": 14,
            "reach": 45,
            "shrug": 0,
            "palm": 0,
            "fist": 0,
            "side": 0.047,
            "front": 0,
            "up": 0,
            "point": 0,
            "splay": 8,
        }.items()
    },
}


class Mesh(NamedTuple):
    """Triangles, what each of them is made of, which piece of him it belongs to, and for every spot where on that
    piece it lies: around it in turns, or across from -1 to 1, and along it from 0 to 1."""

    spots: np.ndarray
    faces: np.ndarray
    made: np.ndarray
    marks: np.ndarray
    piece: np.ndarray


class Body(NamedTuple):
    """Where his joints are, the way his chest faces, and the capsules that a cloak cannot pass through."""

    joints: dict[str, np.ndarray]
    chest: np.ndarray
    solid: np.ndarray


def turned(axis: np.ndarray, degrees: float) -> np.ndarray:
    """A turn about an axis, to the left as one looks along it from its tip."""
    x, y, z = axis / np.linalg.norm(axis)
    angle = np.radians(degrees)
    cross = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(angle) * cross + (1 - np.cos(angle)) * cross @ cross


def bent(top: np.ndarray, end: np.ndarray, first: float, second: float, way: np.ndarray) -> np.ndarray:
    """The joint between two bones that reach from the one spot to the other, on the side where `way` points."""
    line = end - top
    far = min(np.linalg.norm(line), (first + second) * 0.9995)
    along = line / max(np.linalg.norm(line), 1e-6)
    share = (first**2 - second**2 + far**2) / (2 * far)
    aside = way - along * (way @ along)
    aside /= max(np.linalg.norm(aside), 1e-6)
    return top + along * share + aside * np.sqrt(max(first**2 - share**2, 0))


def body_of(pose: Pose) -> Body:
    p = {**STAND, **pose}
    up = np.array([0.0, 0, 1])
    # The columns of a frame are his right, his front and up.
    hips = turned(up, p["yaw"])
    chest = (
        hips
        @ turned(up, p["twist"])
        @ turned(np.array([1.0, 0, 0]), -p["bow"])
        @ turned(np.array([0, 1.0, 0]), p["lean"])
    )
    half = hips @ turned(up, p["twist"] / 2) @ turned(np.array([1.0, 0, 0]), -p["bow"] / 2)
    root = np.array([p["x"], p["y"], 0.0])
    pelvis = root + up * (HIP + p["z"])
    waist = pelvis + half @ np.array([0, 0, WAIST - HIP])
    breast = waist + chest @ np.array([0, 0.004, CHEST - WAIST])
    neck = breast + chest @ np.array([0, 0.004, NECK - CHEST])
    head = chest @ turned(up, p["look"]) @ turned(np.array([1.0, 0, 0]), p["tip"] - p["nod"])
    skull = neck + head @ np.array([0, 0.008, HEAD - NECK])
    joints = {
        "pelvis": pelvis,
        "waist": waist,
        "breast": breast,
        "neck": neck,
        "skull": skull,
        "crown": skull + head @ np.array([0, 0, 0.082]),
    }
    solid = [
        (*pelvis, *waist, 0.082, 0.076),
        (*waist, *breast, 0.078, 0.092),
        (*skull, *skull, 0.056, 0.056),
        (*(waist - up * 0.04), *(waist - up * 0.20), 0.078, 0.116),
    ]
    for hand, sign in (("l", -1.0), ("r", 1.0)):
        q = {
            name[:-1]: value
            for name, value in p.items()
            if name.endswith(hand)
            and name[:-1]
            in ("lift", "swing", "fore", "reach", "shrug", "palm", "fist", "side", "front", "up", "point", "splay")
        }
        raised = np.clip(q["lift"] / 150, 0, 1)

        def way(lift: float, swing: float, sign: float = sign) -> np.ndarray:
            a, b = np.radians(lift), np.radians(swing)
            return chest @ np.array([sign * np.sin(a) * np.cos(b), np.sin(a) * np.sin(b), -np.cos(a)])

        shoulder = breast + chest @ np.array(
            [sign * SHOULDERS * (1 - 0.10 * raised), 0.004, 0.012 + 0.034 * raised + q["shrug"]]
        )
        elbow = shoulder + UPPER * way(q["lift"], q["swing"])
        wrist = elbow + FORE * way(q["fore"], q["reach"])
        # An open palm lies flat, whatever the arm does.
        flat = way(q["fore"], q["reach"]) * (1 - q["palm"]) + (chest @ np.array([sign * 0.75, 0.6, 0.12])) * q["palm"]
        joints |= {
            f"shoulder{hand}": shoulder,
            f"elbow{hand}": elbow,
            f"wrist{hand}": wrist,
            f"hand{hand}": wrist + HAND * (1 - 0.5 * q["fist"]) * flat / np.linalg.norm(flat),
        }
        hip = pelvis + hips @ np.array([sign * HIPS, 0, -0.012])
        tilt = np.radians(q["point"])
        heel = root + hips @ np.array([sign * q["side"], q["front"], q["up"]])
        ankle = heel + hips @ np.array([0, 0, ANKLE + 0.075 * np.sin(max(tilt, 0))])
        toes = ankle + hips @ np.array([sign * 0.012, 0.078 * np.cos(tilt), -0.022 - 0.078 * np.sin(tilt)])
        splay = np.radians(q["splay"])
        knee = bent(hip, ankle, THIGH, SHIN, hips @ np.array([sign * np.sin(splay), np.cos(splay), 0.15]))
        joints |= {f"hip{hand}": hip, f"knee{hand}": knee, f"ankle{hand}": ankle, f"toes{hand}": toes}
        solid += [(*shoulder, *elbow, 0.036, 0.030), (*hip, *knee, 0.060, 0.045), (*knee, *ankle, 0.044, 0.032)]
    return Body(joints, chest, np.float64(solid))


# ---- Clay


def shell(rings: list[np.ndarray], made: int, along: np.ndarray, piece: int = 0) -> Mesh:
    """A closed skin over rings of spots."""
    turns = len(rings[0])
    count = len(rings)
    i = (np.arange(count - 1)[:, None] * turns + np.arange(turns)).ravel()
    j = (np.arange(count - 1)[:, None] * turns + (np.arange(turns) + 1) % turns).ravel()
    faces = np.concatenate([np.stack([i, j, i + turns], 1), np.stack([j, j + turns, i + turns], 1)])
    marks = np.stack([np.tile(np.arange(turns) / turns, count), np.repeat(along, turns)], 1)
    return Mesh(np.concatenate(rings), faces, np.full(len(faces), made), marks, np.full(len(faces), piece))


def rod(
    a: np.ndarray,
    b: np.ndarray,
    first: float,
    second: float,
    made: int,
    flat: float = 1.0,
    way: np.ndarray | None = None,
    bulge: float = 0,
) -> Mesh:
    """A rounded rod from one spot to another. `flat` presses it together along `way`, and a muscle bulges below its
    first end.
    """
    line = b - a
    far = np.linalg.norm(line)
    along = line / far if far > 1e-6 else np.array([0.0, 0, 1])
    side = np.cross(along, np.array([0.31, 0.9, 0.3]) if way is None else np.cross(along, way))
    side /= np.linalg.norm(side)
    front = np.cross(along, side)
    if way is not None:
        front, side = side, front
    angles = np.arange(18) * 2 * np.pi / 18
    flank = side * np.cos(angles)[:, None] + front * np.sin(angles)[:, None] * flat
    rings, places = [], []
    for angle in np.linspace(-np.pi / 2 * 0.94, 0, 5):
        rings.append(a + first * (flank * np.cos(angle) + along * np.sin(angle)))
        places.append(0.0)
    for share in np.linspace(0.12, 0.88, 7):
        wide = first + (second - first) * share + bulge * np.sin(np.pi * share**0.7) ** 2
        rings.append(a + line * share + wide * flank)
        places.append(share)
    for angle in np.linspace(0, np.pi / 2 * 0.94, 5):
        rings.append(b + second * (flank * np.cos(angle) + along * np.sin(angle)))
        places.append(1.0)
    return shell(rings, made, np.array(places))


def sleeve(
    a: np.ndarray,
    b: np.ndarray,
    widths: list[float],
    made: int,
    flat: float = 1.0,
    way: np.ndarray | None = None,
    cap: bool = False,
) -> Mesh:
    """An open pipe from one spot to another, so wide at even steps on the way. With a cap its first end is round."""
    line = b - a
    along = line / np.linalg.norm(line)
    side = np.cross(along, np.array([0.31, 0.9, 0.3]) if way is None else np.cross(along, way))
    side /= np.linalg.norm(side)
    front = np.cross(along, side)
    if way is not None:
        front, side = side, front
    angles = np.arange(22) * 2 * np.pi / 22
    flank = side * np.cos(angles)[:, None] + front * np.sin(angles)[:, None] * flat
    rings, places = [], []
    for angle in np.linspace(-np.pi / 2 * 0.94, -0.2, 5) if cap else []:
        rings.append(a + widths[0] * (flank * np.cos(angle) + along * np.sin(angle)))
        places.append(0.0)
    for share, wide in zip(np.linspace(0, 1, len(widths)), widths, strict=True):
        rings.append(a + line * share + wide * flank)
        places.append(share)
    return shell(rings, made, np.array(places))


def flared(
    at: np.ndarray, frame: np.ndarray, heights: list[float], widths: list[tuple[float, float]], made: int
) -> Mesh:
    """A skirt of plates: rings one over the other, each with its height over a spot and its half widths across and
    deep.
    """
    angles = np.arange(28) * 2 * np.pi / 28
    rings = [
        at + np.stack([wide * np.cos(angles), deep * np.sin(angles), np.full(28, high)], 1) @ frame.T
        for high, (wide, deep) in zip(heights, widths, strict=True)
    ]
    return shell(rings, made, np.linspace(0, 1, len(heights)))


def hoop(at: np.ndarray, frame: np.ndarray, radius: float, thick: float, made: int) -> Mesh:
    """An upright ring that faces the way he looks."""
    turns, around = np.arange(10) * 2 * np.pi / 10, np.linspace(0, 2 * np.pi, 33)
    rings = []
    for a in around:
        out = radius + thick * np.cos(turns)
        rings.append(at + np.stack([out * np.cos(a), thick * 0.7 * np.sin(turns), out * np.sin(a)], 1) @ frame.T)
    return shell(rings, made, around / (2 * np.pi))


def joined(meshes: list[Mesh]) -> Mesh:
    offsets = np.cumsum([0, *[len(mesh.spots) for mesh in meshes]])
    return Mesh(
        np.concatenate([mesh.spots for mesh in meshes]),
        np.concatenate([mesh.faces + offset for mesh, offset in zip(meshes, offsets, strict=False)]),
        np.concatenate([mesh.made for mesh in meshes]),
        np.concatenate([mesh.marks for mesh in meshes]),
        np.concatenate([np.full(len(mesh.faces), number) for number, mesh in enumerate(meshes)]),
    )


def hand_of(wrist: np.ndarray, tip: np.ndarray, fist: float, chest: np.ndarray, sign: int) -> list[Mesh]:
    """An open hand with its fingers a little apart, or a fist."""
    flat, way = chest @ np.array([0, 1.0, 0.35]), tip - wrist
    if fist > 0.5:
        return [rod(wrist, wrist + way * 0.8, 0.0255, 0.0245, SKIN, 0.95, flat)]
    aside = np.cross(way / np.linalg.norm(way), flat)
    aside *= sign * np.sign(aside @ chest[:, 0]) / np.linalg.norm(aside)
    palm = wrist + way * 0.42
    fingers = [
        rod(
            palm - way * 0.12 + aside * 0.0125 * at,
            tip - way * 0.06 * at * at + aside * 0.0230 * at,
            0.0064,
            0.0044,
            SKIN,
        )
        for at in (-1.0, -0.33, 0.33, 1.0)
    ]
    thumb = rod(wrist + way * 0.10 - aside * 0.010, wrist + way * 0.52 - aside * 0.037, 0.0072, 0.0048, SKIN)
    return [rod(wrist, palm, 0.0150, 0.0185, SKIN, 0.50, flat), *fingers, thumb]


def head_of(neck: np.ndarray, skull: np.ndarray, head: np.ndarray) -> list[Mesh]:
    """A pointed bowl with a rim and the ring on its tip, and rows of plates that fall over his neck."""
    crown = skull + head @ np.array([0, 0, 0.080])
    bowl = [0.086, 0.003, 0.003], [0.078, 0.011, 0.011], [0.064, 0.027, 0.028], [0.044, 0.042, 0.044]
    brim = [0.022, 0.0505, 0.0535], [0.000, 0.0530, 0.0560], [-0.012, 0.0530, 0.0560]
    edge = [-0.006, 0.0535, 0.0565], [-0.010, 0.0580, 0.0610], [-0.017, 0.0580, 0.0610], [-0.021, 0.0535, 0.0565]
    falls = (
        [-0.018, 0.0545, 0.0580],
        [-0.040, 0.0630, 0.0700],
        [-0.066, 0.0730, 0.0850],
        [-0.092, 0.0840, 0.1000],
        [-0.112, 0.0930, 0.1110],
    )

    def skirt(rows: tuple[list[float], ...], made: int) -> Mesh:
        return flared(skull, head, [row[0] for row in rows], [(row[1], row[2]) for row in rows], made)

    return [
        rod(neck, skull, 0.032, 0.036, CLOTH),
        skirt((*bowl, *brim), PLATE),
        skirt(edge, RING),
        skirt(falls, LAMES),
        rod(crown, crown + head @ np.array([0, 0, 0.012]), 0.0080, 0.0060, RING),
        hoop(crown + head @ np.array([0, 0, 0.046]), head, 0.0315, 0.0052, RING),
    ]


def arm_of(body: Body, pose: Pose, hand: str) -> list[Mesh]:
    """An arm with its guards, from the plates over the shoulder to the fingertips."""
    shoulder, elbow, wrist, tip = (body.joints[f"{name}{hand}"] for name in ("shoulder", "elbow", "wrist", "hand"))
    out, fore = (elbow - shoulder) / UPPER, wrist - elbow
    over = np.cross(out, body.chest[:, 2] + 0.01)
    return [
        rod(shoulder, elbow, 0.037, 0.032, CLOTH, bulge=0.004),
        # Three plates over each shoulder, each hanging over the next, which go up with the arm.
        sleeve(shoulder + out * 0.060, shoulder + out * 0.112, [0.0455, 0.0480, 0.0500], LAMES, 0.86, over),
        sleeve(shoulder + out * 0.026, shoulder + out * 0.076, [0.0500, 0.0525, 0.0550], LAMES, 0.86, over),
        sleeve(shoulder - out * 0.006, shoulder + out * 0.042, [0.0500, 0.0550, 0.0590], LAMES, 0.86, over, cap=True),
        # A guard that is wide at the elbow and fits closely at the wrist.
        sleeve(
            elbow - fore * 0.04,
            wrist - fore * 0.05,
            [0.0400, 0.0385, 0.0355, 0.0340, 0.0320, 0.0290, 0.0262, 0.0250],
            PLATE,
        ),
        sleeve(elbow - fore * 0.06, elbow + fore * 0.03, [0.0395, 0.0425, 0.0395], RING),
        sleeve(elbow + fore * 0.88, elbow + fore * 0.97, [0.0262, 0.0288, 0.0262], RING),
        *hand_of(wrist, tip, {**STAND, **pose}[f"fist{hand}"], body.chest, 1 if hand == "r" else -1),
    ]


def trunk_of(body: Body, yaw: float) -> list[Mesh]:
    """His chest and what he wears below it, down to his boots."""
    j, chest, hips = body.joints, body.chest, turned(np.array([0.0, 0, 1]), yaw)
    front = chest[:, 1]
    sash = [0.020, 0.012, -0.010, -0.018], [(0.066, 0.050), (0.072, 0.056), (0.074, 0.058), (0.070, 0.055)]
    # Rows of plates that open over his thighs.
    skirt = (
        [-0.012, -0.05, -0.10, -0.155, -0.21],
        [(0.073, 0.058), (0.088, 0.071), (0.103, 0.086), (0.117, 0.100), (0.127, 0.112)],
    )
    parts = [
        rod(j["waist"], j["breast"], 0.062, 0.092, PLATE, 0.66, front),
        rod(j["pelvis"], j["waist"], 0.070, 0.060, CLOTH, 0.72, front),
        flared(j["waist"], hips, *sash, TUFT),
        flared(j["waist"], hips, *skirt, LAMES),
        rod(
            j["breast"] - chest @ np.array([0.05, 0, -0.028]),
            j["breast"] + chest @ np.array([0.05, 0, 0.028]),
            0.05,
            0.05,
            PLATE,
            0.8,
            front,
        ),
    ]
    for hand in "lr":
        ankle, knee, toes = j[f"ankle{hand}"], j[f"knee{hand}"], j[f"toes{hand}"]
        shin = ankle - knee
        parts += [
            # Wide trousers that are tied into the greaves.
            rod(j[f"hip{hand}"], knee, 0.051, 0.043, CLOTH, bulge=0.006),
            sleeve(
                knee - shin * 0.06,
                ankle - shin * 0.02,
                [0.043, 0.0445, 0.0430, 0.0415, 0.0375, 0.0330, 0.0295, 0.0290],
                PLATE,
            ),
            sleeve(knee - shin * 0.07, knee + shin * 0.02, [0.0440, 0.0465, 0.0440], RING),
            rod(ankle - hips @ np.array([0, 0.012, 0.006]), toes, 0.0265, 0.0140, BOOT),
        ]
    return parts


def facing_of(body: Body, pose: Pose) -> np.ndarray:
    """The way his head faces."""
    p = {**STAND, **pose}
    up, right = np.array([0.0, 0, 1]), np.array([1.0, 0, 0])
    return body.chest @ turned(up, p["look"]) @ turned(right, p["tip"] - p["nod"])


def clay_of(body: Body, pose: Pose, tuft: np.ndarray, collar: np.ndarray) -> Mesh:
    """All of him but the cloak, of which only the hem around his neck is his."""
    j = body.joints
    return joined(
        [
            *trunk_of(body, {**STAND, **pose}["yaw"]),
            *head_of(j["neck"], j["skull"], facing_of(body, pose)),
            *[
                rod(a, b, 0.0115 * (1 - at / 7) ** 0.7, 0.0115 * (1 - (at + 1) / 7) ** 0.7, TUFT)
                for at, (a, b) in enumerate(zip(tuft, tuft[1:], strict=False))
            ],
            # The hem of his cloak goes up under the plates that fall over his neck.
            *[
                rod(a, b, 0.0075, 0.0075, CLOAK)
                for a, b in [
                    *zip(collar[:9], collar[1:10], strict=True),
                    *zip(collar[-10:-1], collar[-9:], strict=True),
                ]
            ],
            *arm_of(body, pose, "l"),
            *arm_of(body, pose, "r"),
        ]
    )


# ---- How it is seen


@njit(cache=True)
def shaded(xs, ys, ds, told, faces, made, piece, width, height):
    """For each pixel how near the nearest triangle is, what is told of its spots there, what it is made of and of which
    piece.
    """
    depth = np.full((height, width), 1e9)
    seen_ = np.zeros((height, width, told.shape[1]))
    what, whose = np.full((height, width), -1, np.int32), np.full((height, width), -1, np.int32)
    for t in range(faces.shape[0]):
        a, b, c = faces[t]
        area = (xs[b] - xs[a]) * (ys[c] - ys[a]) - (xs[c] - xs[a]) * (ys[b] - ys[a])
        if abs(area) < 1e-9:
            continue
        # Around a rod the last turn meets the first.
        ua, ub, uc = told[a, 3], told[b, 3], told[c, 3]
        most = max(ua, ub, uc)
        if made[t] != 0 and most - min(ua, ub, uc) > 0.5:
            ua, ub, uc = ua + (ua < 0.5), ub + (ub < 0.5), uc + (uc < 0.5)
        left, right = max(0, int(min(xs[a], xs[b], xs[c]))), min(width - 1, int(max(xs[a], xs[b], xs[c])) + 1)
        top, bottom = max(0, int(min(ys[a], ys[b], ys[c]))), min(height - 1, int(max(ys[a], ys[b], ys[c])) + 1)
        for y in range(top, bottom + 1):
            for x in range(left, right + 1):
                u, v = x + 0.5, y + 0.5
                k1 = ((u - xs[a]) * (ys[c] - ys[a]) - (xs[c] - xs[a]) * (v - ys[a])) / area
                k2 = ((xs[b] - xs[a]) * (v - ys[a]) - (u - xs[a]) * (ys[b] - ys[a])) / area
                k0 = 1 - k1 - k2
                if k0 < -1e-6 or k1 < -1e-6 or k2 < -1e-6:
                    continue
                d = k0 * ds[a] + k1 * ds[b] + k2 * ds[c]
                if d < depth[y, x]:
                    depth[y, x] = d
                    what[y, x], whose[y, x] = made[t], piece[t]
                    for q in range(told.shape[1]):
                        seen_[y, x, q] = k0 * told[a, q] + k1 * told[b, q] + k2 * told[c, q]
                    seen_[y, x, 3] = k0 * ua + k1 * ub + k2 * uc
    return depth, seen_, what, whose


def normals_of(mesh: Mesh) -> np.ndarray:
    a, b, c = (mesh.spots[mesh.faces[:, at]] for at in range(3))
    across = np.cross(b - a, c - a)
    normals = np.zeros_like(mesh.spots)
    for at in range(3):
        np.add.at(normals, mesh.faces[:, at], across)
    return normals / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)


class Seen(NamedTuple):
    """What one sees of him, pixel by pixel: how far away it is, which way it faces, where on its piece it lies, what
    it is made of (-1 where there is nothing) and which piece it is."""

    depth: np.ndarray
    facing: np.ndarray
    marks: np.ndarray
    what: np.ndarray
    piece: np.ndarray


def seen(mesh: Mesh, cell: tuple[int, int], foot: tuple[float, float], scale: float) -> Seen:
    """The mesh in a cell whose `foot` is the spot on the ground at 0, 0, with so many pixels to his height."""
    tilt = np.radians(TILT)
    x, y, z = mesh.spots.T
    xs = foot[0] + scale * x
    ys = foot[1] - scale * (z * np.cos(tilt) + y * np.sin(tilt))
    told = np.concatenate([normals_of(mesh), mesh.marks], 1)
    depth, seen_, what, whose = shaded(
        xs, ys, y * np.cos(tilt) - z * np.sin(tilt), told, mesh.faces, mesh.made, mesh.piece, *cell
    )
    facing = seen_[..., :3]
    facing = facing / np.maximum(np.linalg.norm(facing, axis=2, keepdims=True), 1e-9)
    # Cloth is seen from both sides, and what is seen looks towards us.
    towards = facing @ np.array([0, -np.cos(tilt), np.sin(tilt)])
    return Seen(depth, facing * np.where(towards < 0, -1, 1)[..., None], seen_[..., 3:5], what, whose)
