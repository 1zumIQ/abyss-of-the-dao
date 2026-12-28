import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The great blade that leans against the cliff west of the sword heap, from where it enters the ground up to its pommel. */
const blade: readonly Point[] = [[-1632, 28], [-1627.5, 27], [-1617, 50], [-1618.5, 54], [-1622, 53.5]];

export const DUEL = { place: 'jianzhong', meantFrom: 40, ...outlineOf(blade) } as const;
