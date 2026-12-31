"""Draws triangles that are painted, each spot with a depth of its own. Whatever lies before something else hides it, in
whatever order they are drawn."""

import numpy as np
from numba import njit

# So far away is where nothing has been drawn.
NOTHING = 1e9


@njit(cache=True, fastmath=True)
def fill(
    depth, colour, told, numbers, limit, finer, xs, ys, ds, us, vs, light, tells, triangles, tints, number, paint, cut
):
    """Draws into `depth`, `colour`, `told` and `numbers`, which are so many times `finer` than `limit`: how near
    something has to be in a pixel to be drawn there at all.

    Of every spot xs and ys are in pixels, ds how far away it is, us and vs in pixels of the paint, `light` how bright
    and `tells` whatever else is to be known of it. Every triangle has a tint and a number. With `cut` the fourth number
    of the paint says where there is anything."""
    height, width = depth.shape
    down, across = paint.shape[0], paint.shape[1]
    for t in range(triangles.shape[0]):
        a, b, c = triangles[t]
        x0, x1, x2, y0, y1, y2 = xs[a], xs[b], xs[c], ys[a], ys[b], ys[c]
        area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(area) < 1e-9:
            continue
        share = 1.0 / area
        left = max(0, int(np.ceil(min(x0, x1, x2) - 0.5)))
        right = min(width - 1, int(np.floor(max(x0, x1, x2) - 0.5)))
        top = max(0, int(np.ceil(min(y0, y1, y2) - 0.5)))
        bottom = min(height - 1, int(np.floor(max(y0, y1, y2) - 0.5)))
        for j in range(top, bottom + 1):
            y = j + 0.5
            for i in range(left, right + 1):
                x = i + 0.5
                k1 = ((x - x0) * (y2 - y0) - (x2 - x0) * (y - y0)) * share
                k2 = ((x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)) * share
                k0 = 1.0 - k1 - k2
                if k0 < -1e-5 or k1 < -1e-5 or k2 < -1e-5:
                    continue
                d = k0 * ds[a] + k1 * ds[b] + k2 * ds[c]
                # What cannot be seen hides nothing itself.
                if d >= depth[j, i] or d >= limit[j // finer, i // finer]:
                    continue
                u = k0 * us[a] + k1 * us[b] + k2 * us[c] - 0.5
                v = k0 * vs[a] + k1 * vs[b] + k2 * vs[c] - 0.5
                iu, iv = int(np.floor(u)), int(np.floor(v))
                fu, fv = u - iu, v - iv
                u0, u1 = min(max(iu, 0), across - 1), min(max(iu + 1, 0), across - 1)
                v0, v1 = min(max(iv, 0), down - 1), min(max(iv + 1, 0), down - 1)
                k00, k01, k10, k11 = (1 - fu) * (1 - fv), fu * (1 - fv), (1 - fu) * fv, fu * fv
                if cut:
                    near = k00 * paint[v0, u0, 3] + k01 * paint[v0, u1, 3]
                    if near + k10 * paint[v1, u0, 3] + k11 * paint[v1, u1, 3] < 127.0:
                        continue
                bright = (k0 * light[a] + k1 * light[b] + k2 * light[c]) / 255.0
                depth[j, i] = d
                numbers[j, i] = number[t]
                told[j, i] = k0 * tells[a] + k1 * tells[b] + k2 * tells[c]
                for q in range(3):
                    near = k00 * paint[v0, u0, q] + k01 * paint[v0, u1, q]
                    colour[j, i, q] = (near + k10 * paint[v1, u0, q] + k11 * paint[v1, u1, q]) * bright * tints[t, q]
