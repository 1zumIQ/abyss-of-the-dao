import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The nine dragon veins meet beneath 神都洛阳 (lore 77). Only the ridges outside its gates answer. */
export const VEINS = {
  /** The ground that its light map covers, up to the headwaters. */
  body: [-512, -634, 512, 134],
  meantFrom: 240,
  ...outlineOf([
    [-245, -325], [-245, -120], [-110, -80], [180, -80], [280, -275], [262, -329], [170, -359], [140, -430], [-200, -430],
  ]),
} as const;

/** Where on its way, from 0 at the farthest spring to 1 under the palace, the light gets to the walls of the city. */
export const VEIN_WALLS = .874;

/** The two crops in the glimmer sheet, from the top down. Each covers one mountain pass. */
export const VEIN_PASSES = [
  [-293, -326, -37, -230],
  [16, -249, 272, -153],
] as const satisfies readonly Extent[];

/** The exposed stretch of each current, towards the wall. The two passes have their own rows in the small sheet. */
function ridge([x, y]: Point, [u, v]: Point, row?: number) {
  const bounds: Extent = [Math.min(x, u) - VEIN_EDGE, Math.min(y, v) - VEIN_EDGE, Math.max(x, u) + VEIN_EDGE, Math.max(y, v) + VEIN_EDGE];
  return { x, y, dx: u - x, dy: v - y, bounds, row };
}
/** How far the light spreads on either side of a ridge, in 亿里. */
export const VEIN_EDGE = 24;
export const VEIN_RIDGES = [
  ridge([-192, -156], [-86, -199]),
  ridge([-77, -109], [-39, -176]),
  ridge([136, -119], [30, -175]),
  ridge([183, -203], [72, -199], 1),
  ridge([234, -316], [150, -287]),
  ridge([130, -339], [95, -271]),
  ridge([7, -392], [53, -315]),
  ridge([-156, -391], [-52, -329]),
  ridge([-198, -293], [-109, -257], 0),
] as const;
