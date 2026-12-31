/**
 * What the shaders are told. Each of their structs has its type here, and `…Numbers` gives that struct, field after
 * field. What a field says stands beside it in the shaders, once.
 */
import type { Place, Seen, Spot } from './numbers';
import { SIZES } from './sizes';

/** How many numbers each of them has. */
export const NUMBERS = {
  scene: 16, sheet: SIZES.STRANDS * SIZES.KNOTS * 4 + 20, drop: SIZES.SPINE * 4 + 4, pool: 36, puff: 8, layer: 8,
} as const;

/** A spot with one number more: how light a sheet is there, or half as wide as a drop is there. */
export type Knot = readonly [...spot: Spot, more: number];
type Sides = readonly [first: number, last: number];
/** A sheet of water at a moment: `Sheet` in sheets.wgsl. */
export type SheetForm = Readonly<{
  /** Strand after strand, each from where it begins to where the net ends. */
  net: readonly (readonly Knot[])[];
  wide: number; long: number; flow: number; seed: number;
  front: number; torn: number; thin: number; foam: number;
  sides: Sides; merges: Sides;
  foot: number; light: number; hue: number; brush: number;
  lace: number; going: number; drowns: number; spent: number;
  /** How many of its surfaces may be seen behind one another. The shaders need not know. */
  deep: number;
}>;
export const sheetNumbers = (sheet: SheetForm) => [
  ...sheet.net.flat(2),
  sheet.wide, sheet.long, sheet.flow, sheet.seed,
  sheet.front, sheet.torn, sheet.thin, sheet.foam,
  ...sheet.sides, ...sheet.merges,
  sheet.foot, sheet.light, sheet.hue, sheet.brush,
  sheet.lace, sheet.going, sheet.drowns, sheet.spent,
];

/** A drop at a moment, from the end of its tail to its head: `Drop` in drops.wgsl. */
export type DropForm = Readonly<{ spine: readonly Knot[]; tone: number; seed: number }>;
export const dropNumbers = ({ spine, tone, seed }: DropForm) => [...spine.flat(), tone, seed, 0, 0];

/** The sea itself where it is stirred, `Pool` in heights.wgsl, and a wash of mist, `Puff` in surface.wgsl. */
export type Pool = Readonly<{
  middle: Place; reach: number; strong: number;
  ran: number; high: number; apart: number; calm: number;
  ahead: number; behind: number; chops: number; goes: number;
  foam: number; spread: number; strewn: number; room: number;
  hole: number; deep: number; sinks: number; lip: number;
  about: Place; deepest: Place;
  drifts: Place; nears: number; opens: number;
  loose: number; mound: number; wide: number; slid: number;
  slides: number; seed: number; moves: Place;
}>;
export const poolNumbers = (pool: Pool) => [
  ...pool.middle, pool.reach, pool.strong,
  pool.ran, pool.high, pool.apart, pool.calm,
  pool.ahead, pool.behind, pool.chops, pool.goes,
  pool.foam, pool.spread, pool.strewn, pool.room,
  pool.hole, pool.deep, pool.sinks, pool.lip,
  ...pool.about, ...pool.deepest,
  ...pool.drifts, pool.nears, pool.opens,
  pool.loose, pool.mound, pool.wide, pool.slid,
  pool.slides, pool.seed, ...pool.moves,
];
export type Puff = Readonly<{ middle: Seen; wide: Seen; strong: number; light: number; age: number; seed: number }>;
export const puffNumbers = ({ middle, wide, strong, light, age, seed }: Puff) => (
  [...middle, ...wide, strong, light, age, seed]);
