import type { Point } from '@daoyuan/world-map/atlas';
import type { Picture } from './index';

/** Below the white lilies on the west bank of 黄泉冥河引, nearer than the drifting souls. */
export const GHOSTS: Readonly<{ height: number; way: readonly Point[] }> = {
  height: 7.6,
  way: [[-306, -2135.8], [-311, -2138], [-318, -2139.7], [-325, -2141.4], [-331, -2143.6], [-337, -2145.7],
    [-343, -2148.8], [-349, -2152.3], [-352.5, -2155.7], [-358, -2158.2], [-361, -2159]],
};

export const GHOSTS_PICTURE: Picture = { key: 'ghosts', url: new URL('./ghosts.avif', import.meta.url).href, keeping: 'exact' };

/** The three walkers and their turns, then the one with the red scarf. Rows run from left to right.
 * The cell and the waterline through it are in drawing units, independent of the sheet's resolution. */
export const GHOST_SHEET = {
  cell: 112, foot: 100, steps: 10,
  rows: ['hood', 'veil', 'hat', 'hoodAside', 'veilAside', 'hatAside', 'scarf', 'startle', 'run', 'stop'],
} as const;
