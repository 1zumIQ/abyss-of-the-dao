"""How much of each pixel along the rim of a thing belongs to it, and which colour it has there by itself."""

import cv2
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import cg

from kit.pictures import blur, disc


def share_of(paint: np.ndarray, mask: np.ndarray, reach: int) -> np.ndarray:
    """Levin's closed-form matting. Only a band of so many pixels to either side of a rough outline is asked."""
    solid = (mask > 0.5).astype(np.uint8)
    sure, maybe = cv2.erode(solid, disc(2 * reach + 1)), cv2.dilate(solid, disc(2 * reach + 1))
    # What is thinner than the band keeps its middle.
    sure[(mask > 0.9) & (cv2.dilate(sure, disc(2 * reach + 3)) == 0)] = 1
    band = (maybe > 0) & (sure == 0)
    if not band.any():
        return sure.astype(np.float32)
    height, width = mask.shape
    y, x = np.nonzero(cv2.dilate(band.astype(np.uint8), np.ones((3, 3), np.uint8)))
    inner = (y > 0) & (x > 0) & (y < height - 1) & (x < width - 1)
    down, right = (step.ravel() for step in np.mgrid[-1:2, -1:2])
    around_y, around_x = y[inner][:, None] + down, x[inner][:, None] + right
    # In every square of nine pixels share and colour hang together by a straight line.
    colours = paint[around_y, around_x].astype(np.float64)
    colours -= colours.mean(1, keepdims=True)
    spread = np.einsum("nki,nkj->nij", colours, colours) / 9 + np.eye(3) * 1e-5 / 9
    ties = -(1 + np.einsum("nki,nij,nlj->nkl", colours, np.linalg.inv(spread), colours)) / 9
    ties[:, np.arange(9), np.arange(9)] += 1
    used, number = np.unique(around_y * width + around_x, return_inverse=True)
    number = number.reshape(around_y.shape)
    pairs = np.repeat(number, 9, 1).ravel(), np.tile(number, (1, 9)).ravel()
    system = coo_matrix((ties.ravel(), pairs), (len(used), len(used))).tocsr()
    known, guess = ~band.ravel()[used], mask.ravel()[used]
    value = np.where(known, sure.ravel()[used], 0.0)
    weight = known * 100.0 + ~known * 1e-3
    found, _ = cg(
        system + diags(weight),
        known * 100.0 * value + ~known * 1e-3 * guess,
        x0=np.where(known, value, guess),
        maxiter=800,
        rtol=1e-6,
    )
    share = sure.astype(np.float32).ravel()
    share[used] = np.clip(found, 0, 1)
    share = np.where(band, share.reshape(height, width), sure)
    return np.clip((share - 0.04) / 0.92, 0, 1).astype(np.float32)


def own_colour(paint: np.ndarray, share: np.ndarray, ground: np.ndarray, exactly: np.ndarray) -> np.ndarray:
    """The colour with which a thing over its ground gives the painting again. Where hardly anything is left of it, it
    takes the colour beside that, but for what has to be exact, as in a mirror image."""
    colour = np.clip(ground + (paint - ground) / np.maximum(share[..., None], 0.08), 0, 1)
    core = (share > 0.6).astype(np.float32)
    beside, done = np.zeros_like(paint), np.zeros(share.shape, np.float32)
    for size in (1.0, 2.0, 4.0, 9.0):
        weight = blur(core, size)
        part = np.clip(weight * 8, 0, 1) * (1 - done)
        beside += blur(colour * core[..., None], size) / (weight[..., None] + 1e-5) * part[..., None]
        done += part
    beside = np.where(done[..., None] > 0.01, beside / np.maximum(done, 0.01)[..., None], paint)
    trusted = np.maximum(np.clip((share - 0.15) / 0.45, 0, 1), exactly)[..., None]
    return (colour * trusted + beside * (1 - trusted)).astype(np.float32)


def needed(paint: np.ndarray, ground: np.ndarray) -> np.ndarray:
    """How dense something has to be at least to turn the ground into the painting."""
    darker, lighter = (ground - paint) / np.maximum(ground, 0.02), (paint - ground) / np.maximum(1 - ground, 0.02)
    return np.minimum(1, np.where(paint < ground, darker, lighter).max(2) * 1.02)
