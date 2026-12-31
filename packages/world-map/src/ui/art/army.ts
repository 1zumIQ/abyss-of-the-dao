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
/** The line around the gap in the outer ice, in which the wall lies bare, from the north-west on. The ice has broken along its own folds, so the line goes in steps. */
export const GAP = outlineOf([
  [-957, 1699], [-939, 1713], [-916, 1706], [-901, 1712], [-880, 1702], [-858, 1706], [-842, 1696], [-812, 1701], [-790, 1691], [-770, 1692],
  [-752, 1683], [-724, 1688], [-708, 1675], [-682, 1679], [-668, 1665], [-634, 1668], [-616, 1656], [-590, 1661], [-574, 1650], [-551, 1653],
  [-541, 1630], [-547, 1603], [-530, 1590], [-534, 1548], [-519, 1532], [-524, 1492], [-537, 1476], [-534, 1436], [-548, 1406],
  [-580, 1392], [-640, 1386], [-740, 1388], [-820, 1398], [-880, 1416], [-940, 1440], [-1010, 1470],
  [-1009, 1500], [-997, 1516], [-1001, 1560], [-985, 1576], [-988, 1618], [-969, 1636], [-973, 1672],
]);
/** Where loose snow lies at the edge over the wall, how wide it is there, and how far down it trickles once it comes loose. */
export const LEDGES: readonly (readonly [east: number, north: number, wide: number, deep: number])[] = [
  [-940, 1702, 12, 105], [-843, 1696, 6, 52], [-790, 1688, 11, 120], [-706, 1675, 7, 70], [-674, 1665, 14, 150], [-578, 1650, 10, 105],
];
