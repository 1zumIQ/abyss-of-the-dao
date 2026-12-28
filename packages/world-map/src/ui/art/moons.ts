import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/**
 * 青音湖. The first moon lies in the rings between the three boats. The others follow the long wakes, clear of the piers.
 * Each leaves the water on its own arc. The two handles are east and north from the reflection, then forward and up from the lip.
 */
export const REFLECTIONS = [
  { at: [-462, -690], radius: 8.1, bite: 0, arc: [0, 0, 0, 0] },
  { at: [-438, -680], radius: 5.5, bite: 7, arc: [7, 9, 14, 9] },
  { at: [-486, -700], radius: 5.9, bite: 1, arc: [14, 16, 13, -5] },
  { at: [-445, -712], radius: 5.1, bite: 6, arc: [-7, 14, 15, -14] },
  { at: [-483, -671], radius: 4.8, bite: 3, arc: [13, 3, 13, -4] },
  { at: [-421, -698], radius: 6.1, bite: 8, arc: [7, 13, 18, 8] },
  { at: [-499, -684], radius: 4.7, bite: 2, arc: [-8, 24, 18, 8] },
  { at: [-456, -668], radius: 4.6, bite: 5, arc: [6, 13, 16, 10] },
  { at: [-468, -709], radius: 4.8, bite: 4, arc: [27, 4, 21, -9] },
] as const satisfies readonly Readonly<{ at: Point; radius: number; bite: number; arc: readonly [...Point, ...Point] }>[];

export const MOONS = {
  place: 'qingyinhu',
  /** As far as the ripples spread. Only the reflections themselves answer within the outline. */
  body: [-544, -742, -376, -637],
  ...outlineOf([[-522, -680], [-491, -661], [-451, -657], [-426, -667], [-403, -691], [-406, -711], [-443, -724], [-478, -721], [-506, -708], [-522, -692]]),
} as const;

/** Unrolled skin, then the separate caudal, dorsal and paired fins. Each rectangle starts at its upper left. */
export const CARP_SHEET = {
  width: 960, height: 720,
  flank: [12, 12, 736, 306], tail: [476, 334, 472, 374], dorsal: [12, 338, 448, 136], fin: [12, 488, 426, 220],
} as const;
/** Length from lip to the root of the tail, in 亿里. */
export const CARP_LENGTH = 28;
