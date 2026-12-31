import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { EXPLOSION } from './explosion';
import { GINSENG } from './ginseng';
import { GOURD } from './gourd';
import { around } from './ground';
import { LINK } from './link';

/**
 * Ground that an encounter lays over the tiles, painted finer than they are or drawn by a shader, and how many pixels an 亿里
 * has in it. A reader comes as close to it as to a level of the painting that is as fine.
 */
export type Bed = Readonly<{ ground: Extent; scale: number }>;
const BEDS: readonly Bed[] = [
  { ground: EXPLOSION.ridge, scale: EXPLOSION.fine.ridge }, { ground: EXPLOSION.ledge, scale: EXPLOSION.fine.ledge },
  { ground: GINSENG.close, scale: GINSENG.fine },
  ...Object.values(GOURD.beds),
  { ground: around([...LINK.rift, 130]), scale: LINK.scale },
];

/** Pixels of the canvas from the middle of a view within which a bed is still in sight, so that a zoom towards it goes on. */
const IN_SIGHT = 400;

/** How fine the beds around a spot are for a view that has it in its middle. Farther off they still count, but only as long as they stay in sight. */
export const bedAt = ([x, y]: Point, beds = BEDS) => beds.reduce((finest, { ground: [west, south, east, north], scale }) => {
  const away = Math.hypot(Math.max(west - x, 0, x - east), Math.max(south - y, 0, y - north));
  return Math.max(finest, Math.min(scale, IN_SIGHT / away));
}, 0);
