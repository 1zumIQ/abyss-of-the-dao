import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The ledge of black lava south of the gate on which the pilgrim stands. */
const [east, north]: Point = [765, 7595];

export const SUNS = {
  meantFrom: 20, ledge: [east, north],
  ...outlineOf([[east - 14, north - 4], [east + 14, north - 4], [east + 14, north + 28], [east - 14, north + 28]]),
} as const;
