import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The rift in the wall of heaven, across the sea between 西漠佛国 and 北冥雪原. */
const [east, north]: Point = [-3810, 3650];

export const LINK = {
  meantFrom: 24, rift: [east, north],
  ...outlineOf([[east - 60, north - 60], [east + 20, north - 60], [east + 60, north + 60], [east - 20, north + 60]]),
} as const;
