"""Carries the paint of the lying neck, throat and foreleg back onto the pieces that move there. After `relief.py`.

    uv run packages/world-map/tooling/deer/deer.py carried

What shows only once the deer lies was painted where it comes to rest (`neck` and `leg` among the paintings). With this
it arrives there together with its stone, and nothing has to change once all is still. Writes `lying-<part>.png` for the
parts that change their paint on the way, and `window-neck.npy` and `window-leg.npy`: where these two paintings show the
very parts that they were made for.
"""

import cv2
import numpy as np
from body import BOXES, PLATES
from figure import Figure, waterline
from motion import Motion
from originals import PAINTINGS
from space import FILM_SCALE, MADE, Frame, blur
from tracing import TRACED, sixteenths

# The windows of the canvas on which the two were painted: their corner and their side.
WINDOWS = {"neck": (1000, 640), "leg": (1230, 1010)}
SIDE, FINE = 480, 3
# All of this is worked out on a table that covers the canvas from here on, with two pixels for each of its own.
LEFT, TOP, WIDTH, HEIGHT = 900, 560, 1700, 2000
ROWS, COLUMNS = np.mgrid[0:HEIGHT, 0:WIDTH].astype(np.float32)
X, Y = COLUMNS / 2 + LEFT + 0.25, ROWS / 2 + TOP + 0.25


def traced(name: str) -> np.ndarray:
    mask = np.zeros((HEIGHT, WIDTH), np.uint8)
    outline = (np.array(TRACED["lying"][name], float) - [LEFT, TOP]) * 2
    cv2.fillPoly(mask, [sixteenths(outline)], 255, cv2.LINE_AA, 4)
    return blur(mask, 0.7).astype(np.float32) / 255


def painted(name: str) -> tuple[np.ndarray, np.ndarray]:
    """One of the two paintings on the table, and where it reaches."""
    x0, y0 = WINDOWS[name]
    side = SIDE * FINE
    picture = cv2.imread(str(PAINTINGS / f"{name}.png")).astype(np.float32)
    picture = blur(cv2.resize(picture, (side, side), interpolation=cv2.INTER_AREA), 0.55)
    x, y = (X - x0) * FINE - 0.5, (Y - y0) * FINE - 0.5
    inside = (x > 4) & (y > 4) & (x < side - 5) & (y < side - 5)
    return cv2.remap(picture, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE), np.float32(inside)


def laid(cover: np.ndarray, placed: np.ndarray, box: str) -> np.ndarray:
    """The cover of a part where that comes to rest."""
    x0, y0 = BOXES[box][:2]
    back = np.linalg.inv(placed)
    x, y = (back[i, 0] * X + back[i, 1] * Y + back[i, 2] for i in (0, 1))
    x, y = np.float32((x - x0) * 2 - 0.5), np.float32((y - y0) * 2 - 0.5)
    return cv2.remap(cover, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT).astype(np.float32) / 255


def carry(name: str, box: str, paint: np.ndarray, placed: np.ndarray, own, picture, inside, bare) -> None:
    """Gives a part the paint that it has at rest. Where it is seen there (`own`) that is the painted one, elsewhere its
    own in the same tone. Its outline is the painted one (`inside`) where it is free, and its own under what covers it.
    """
    x0, y0 = BOXES[box][:2]
    rows, columns = np.mgrid[0 : paint.shape[0], 0 : paint.shape[1]].astype(np.float32)
    x, y = columns / 2 + x0 + 0.25, rows / 2 + y0 + 0.25
    x, y = (placed[i, 0] * x + placed[i, 1] * y + placed[i, 2] for i in (0, 1))
    x, y = np.float32((x - LEFT) * 2 - 0.5), np.float32((y - TOP) * 2 - 0.5)

    def from_table(values: np.ndarray) -> np.ndarray:
        return cv2.remap(values.astype(np.float32), x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)

    seen = np.clip(blur(from_table(own), 1.2) * 1.6 - 0.6, 0, 1)
    colours = np.dstack([from_table(picture[..., i]) for i in range(3)])
    stood, cover = paint[..., :3].astype(np.float32), paint[..., 3].astype(np.float32) / 255
    there = np.float32(seen > 0.5)

    def around(values: np.ndarray, weight: np.ndarray) -> np.ndarray:
        return blur(values * weight, 26) / np.maximum(blur(weight, 26), 1e-3)

    near = np.clip(blur(there, 34) * 2.4, 0, 1)[..., None]
    solid = there * np.float32(cover > 0.5) + 1e-5
    tone = np.dstack([around(colours[..., i], there) / np.maximum(around(stood[..., i], solid), 8) for i in range(3)])
    tone = np.clip(tone, 0.45, 1.25) * near + (1 - near)
    hidden = np.clip(stood * tone, 0, 255)
    out = hidden * (1 - seen[..., None]) + colours * seen[..., None]

    free, within, mine = from_table(bare), from_table(inside), from_table(np.float32(own > 0.5))
    edge = np.where(free > 0, within * np.clip(mine * 1.0 + cover * within, 0, 1), 0)
    cover = np.clip(cover * (1 - free) + edge * free, 0, 1)
    cv2.imwrite(str(MADE / f"lying-{name}.png"), np.uint8(np.dstack([np.clip(out, 0, 255), cover * 255]) + 0.5))


def keep_window(name: str, mask: np.ndarray) -> None:
    """Where a painting shows what it was made for, on its own window."""
    x, y = ((corner - begins) * 2 for corner, begins in zip(WINDOWS[name], (LEFT, TOP), strict=True))
    wide = blur(cv2.dilate(np.float32(mask > 0.5), np.ones((5, 5))), 3)
    np.save(MADE / f"window-{name}.npy", wide[y : y + 2 * SIDE, x : x + 2 * SIDE])


def nearest_owner(owner: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """For every spot the plate that is seen there, or the nearest that is seen, and how far that is."""
    none = np.uint8(owner < 0)
    far, labels = cv2.distanceTransformWithLabels(none, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    owners = np.full(labels.max() + 1, -1, np.int32)
    owners[labels[none == 0]] = owner[none == 0]
    return owners[labels], far


if __name__ == "__main__":
    figure = Figure(Frame(FILM_SCALE))
    frame, body, around = figure.frame, figure.body, figure.around
    pose = Motion(body).asleep()

    def on_table(picture: np.ndarray) -> np.ndarray:
        x, y = np.float32(X * frame.fine + frame.left - 0.5), np.float32(Y * frame.fine + frame.top - 0.5)
        return cv2.remap(picture.astype(np.float32), x, y, cv2.INTER_LINEAR)

    # What nothing covers at rest: neither the head with all that grows on it, nor the trunk.
    shows = np.stack([around.shows[part] for part in ("body", "thigh", "shin")])
    trunk = figure.trunk(pose, shows, around.shows["haze"], around.shows["dusk"])
    covered = on_table(np.maximum(figure.head(pose)[..., 3], trunk[..., 3]))
    bare = 1 - cv2.dilate(np.uint8(covered > 0.12), np.ones((7, 7))).astype(np.float32)
    crest, throat, leg = traced("crest"), traced("throat"), traced("leg")

    # Every spot of the crest belongs to the plate of the neck that is seen there.
    plates = body.plates(pose)
    owner = np.full(X.shape, -1, np.int32)
    for number in range(PLATES):
        owner[(owner < 0) & (laid(body.paint(f"plate{number}")[..., 3], plates[number], "neck") > 0.5)] = number
    owners, far = nearest_owner(owner)
    of_neck, reaches = painted("neck")
    free = np.float32((bare > 0.5) & (crest > 0.02) & (reaches > 0))
    for number in range(PLATES):
        own = free * (owners == number) * (far < 60)
        carry(f"plate{number}", "neck", body.paint(f"plate{number}"), plates[number], own, of_neck, crest, bare)

    # The throat hangs on the head, behind everything.
    of_leg, _ = painted("leg")
    upper = np.float32(Y < 1016)[..., None]
    picture = of_neck * upper + of_leg * (1 - upper)
    own = np.float32((bare > 0.5) & (throat > 0.02)) * np.float32(owner < 0)
    carry("throat", "neck", body.paint("throat"), pose.head, own, picture, throat, bare)

    # Of the leg what the shin does not cover is the thigh.
    placed = dict(zip(("thigh", "shin"), body.leg(pose), strict=True))
    of_shin, of_thigh = (laid(body.paint(part)[..., 3], placed[part], part) > 0.5 for part in ("shin", "thigh"))
    hill = on_table(figure.hill)
    own = np.float32((bare > 0.5) & (leg > 0.02) & (hill < 0.3))
    to_shin, to_thigh = (cv2.distanceTransform(np.uint8(~part), cv2.DIST_L2, 5) for part in (of_shin, of_thigh))
    shin = np.float32(of_shin | (~of_thigh & (to_shin < to_thigh)))
    bare = bare * np.float32(hill < 0.3)
    under_water = np.clip((Y - waterline(1.0)(X)) / 1.5 + 0.5, 0, 1).astype(np.float32)
    inside = np.maximum(leg, under_water)
    carry("thigh", "thigh", body.paint("thigh"), placed["thigh"], own * (1 - shin), of_leg, inside, bare)
    carry("shin", "shin", body.paint("shin"), placed["shin"], own * shin, of_leg, inside, bare)

    keep_window("neck", crest * (bare > 0.3))
    keep_window("leg", np.maximum(leg, throat * (Y > 1030)))
    seen = [int((free * (owners == number)).sum() / 4) for number in range(PLATES)]
    print(f"of the plates of the neck so many pixels are seen at rest: {seen}")
