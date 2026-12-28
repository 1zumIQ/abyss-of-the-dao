import type { Point } from '@daoyuan/world-map/atlas';
import { SHEETS } from '../art/index';
import { poseOf } from './movement';

/** Land in the air, which carries what lives on it. */
const ISLES = SHEETS.flatMap((sheet) => sheet.pieces.filter(({ kind, runs }) => kind === 'isle' && !runs).map((piece) => ({ sheet, piece })));

/** The sheet that carries a spot, and how far it has carried it at a moment. Nothing where the ground stands still. */
export function carrierOf(spot: Point) {
  const isle = ISLES.find(({ piece: { body: [east, north, span] = [0, 0, 0] } }) => Math.hypot(spot[0] - east, spot[1] - north) < span / 2);
  if (!isle) return undefined;
  const held = { ...isle.piece, hinge: spot };
  return { sheet: isle.sheet, move: (clock: number) => poseOf(held, clock, 0).move };
}
