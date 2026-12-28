import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The patch of sunlit grass below the stone bridge of 灵墟宗 on which both catches take place. */
const [east, north]: Point = [1472, -805];

export const GOURD = {
  place: 'lingxu', meantFrom: 26, patch: [east, north],
  /** The little creature and the berry before it. */
  ...outlineOf([[east - 4, north - 2], [east + 4, north - 2], [east + 4, north + 4], [east - 4, north + 4]]),
} as const;
