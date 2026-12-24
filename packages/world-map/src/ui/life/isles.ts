import type { Point } from '@daoyuan/world-map/atlas';
import { SHEETS } from '../art/index';
import { poseOf } from './movement';

/** Land in the air, which carries what lives on it. */
const ISLES = SHEETS.flatMap(({ pieces }) => pieces).filter(({ kind, runs }) => kind === 'isle' && !runs);

/** Tells how far the land at a spot has carried it at a moment, or nothing where the ground stands still. */
export function carrierOf(spot: Point): ((clock: number) => Point) | undefined {
  const isle = ISLES.find(({ body: [east, north, span] = [0, 0, 0] }) => Math.hypot(spot[0] - east, spot[1] - north) < span / 2);
  return isle && ((clock) => poseOf({ ...isle, hinge: spot }, clock, 0).move);
}
