import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The white pin on 7-56-28, pixel (670.5, 944.5). The foot of the drawing is level with it. */
const tip: Point = [4.3, 3386.94];
const [east, north] = tip;

export const HUNDRED = {
  place: 'xingchenta', meantFrom: 16,
  tip, side: 320, scale: 22.5,
  /** The wash behind the room and the uppermost roofs of the old tower. */
  body: [east - 36, north - 24, east + 36, north + 36],
  /** The needle and the four rings below it. Leave the first roof to the tower. */
  ...outlineOf([
    [east - 1.4, north + 1.5], [east + 1.4, north + 1.5], [east + 2.1, north - 10],
    [east + 1.9, north - 13], [east - 1.9, north - 13], [east - 2.1, north - 10],
  ]),
} as const;
