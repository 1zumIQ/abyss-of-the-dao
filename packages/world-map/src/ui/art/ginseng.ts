import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The flat stone in its ring of pebbles, on the left bank below the falls. */
const [east, north]: Point = [3030, -280];

export const GINSENG = {
  meantFrom: 20, stone: [east, north],
  ...outlineOf([[east - 6, north - 4], [east + 6, north - 4], [east + 6, north + 6], [east - 6, north + 6]]),
} as const;
