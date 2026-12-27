import type { Picture } from './index';

export const GHOSTS_PICTURE: Picture = { key: 'ghosts', url: new URL('./ghosts.avif', import.meta.url).href, keeping: 'exact' };

/** The three walkers and their turns, then the one with the red scarf. Rows run from left to right.
 * The cell and the waterline through it are in drawing units, independent of the sheet's resolution. */
export const GHOST_SHEET = {
  cell: 112, foot: 100, steps: 10,
  rows: ['hood', 'veil', 'hat', 'hoodAside', 'veilAside', 'hatAside', 'scarf', 'startle', 'run', 'stop'],
} as const;
