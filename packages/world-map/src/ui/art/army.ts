import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/**
 * What stands in the glacier between 北冥雪原 and 中央神州: a host in black armour that froze in a single moment as it climbed to the snowfield, with three banners before it. Thick ice and drifting snow hide it, and all that
 * shows is a row of dark streaks deep in the wall: the tips of its spears. The first time that somebody presses the ice its outer layer breaks off. From then on the glacier has a gap there with the fallen ice at its foot, and
 * the host stands in it as it always has, for the ice around it never breaks. Everything is laid down here as it was painted, in 亿里.
 */
export const ARMY = outlineOf([
  [-1036, 1470], [-1026, 1560], [-1004, 1616], [-986, 1660], [-962, 1704], [-936, 1720], [-860, 1712], [-760, 1698], [-660, 1676], [-556, 1658], [-520, 1616], [-498, 1560], [-490, 1480], [-512, 1424], [-560, 1392], [-640, 1378],
  [-740, 1378], [-830, 1390], [-900, 1414], [-980, 1448],
]);

/** How many pixels wide and high the pictures of its film are, how many of these an 亿里 has, and the ground that they show. */
export const [FALL_SIZE, FALL_SCALE] = [[2048, 1344], 2.4] as const;
export const FALLS_ON: Extent = [-1228, 1780 - FALL_SIZE[1] / FALL_SCALE, -1228 + FALL_SIZE[0] / FALL_SCALE, 1780];
/** The land that the ice leaves behind, and how many pixels wide and high the picture of that is which lies under the film. */
export const BARED: Extent = [-1105, 1322, -455, 1747];
export const BARED_SIZE = [2496, 1632] as const;
/** The patch of ice through which one sees the first banner under the pointer, and how many pixels wide and high the picture of what is behind it is. */
export const GLIMPSED: Extent = [-995, 1525, -795, 1725];
export const GLIMPSED_SIZE = 1024;
/** The middle of the first banner, before which the snow clears first. */
export const FIRST_BANNER: Point = [-884, 1640];
/** The ground over which the wind drives snow. */
export const SWEPT: Extent = [-1130, 1330, -430, 1780];
