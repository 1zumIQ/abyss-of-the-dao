import { RISE, TILT } from '@daoyuan/world-map/ui/tooling';

/** What both the shaders and the programs around them have to know. */
export const SIZES = {
  TILT, RISE,
  /** The net by which a sheet of water is told: so many strands, and so many knots along each. */
  STRANDS: 8, KNOTS: 24,
  /** Its strands go on beyond the end for which they were traced, up to so many times their length: there the water runs out in rags. */
  BEYOND: 1.22,
  /** While it falls it is torn on and on: in the end so many times as far as it was torn while it stood, at its foot and at its end. */
  SPENT_LOW: 1, SPENT_HIGH: 1.7,
  /** The strands and the points of each with which it is drawn. */
  ACROSS: 81, ALONG: 193,
  /** The knots of a drop, and how often it bends when it is drawn. */
  SPINE: 14, BENDS: 28,
  /** The net by which the sea itself is told: so many map units from one spot to the next, and so many spots to the east and to the north. Nothing of it stands higher than this. */
  CELL: 3, CELLS_EAST: 960, CELLS_NORTH: 1120, HIGHEST: 260,
  /** So many times finer than that the hairs of the brush are told which run over it. */
  HAIRS: 2,
  /** So many times fewer pixels each way tell the shadow of a layer. */
  COARSER: 4,
  /** The most sheets and drops that there may be at once. */
  MOST_SHEETS: 240, MOST_DROPS: 3072,
} as const;
/** The same for the shaders. It stands before their code. */
export const constants = Object.entries(SIZES).map(([name, value]) => `const ${name} = ${value};\n`).join('');
