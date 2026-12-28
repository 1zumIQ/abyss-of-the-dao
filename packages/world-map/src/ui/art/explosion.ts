import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** Where 苏灿灿 stands on the ridge west of the pavilion, and where her spell comes down on the far bank. */
const [east, north]: Point = [555, 550];
const impact: Point = [775, 680];

export const EXPLOSION = {
  meantFrom: 20, feet: [east, north], impact,
  /** The girl and the glint at her feet. */
  ...outlineOf([[east - 5, north - 2], [east + 5, north - 2], [east + 5, north + 6], [east - 5, north + 6]]),
} as const;
