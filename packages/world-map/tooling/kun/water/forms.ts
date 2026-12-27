/**
 * What the shaders are told. Each of their structs has its type here, and `…Numbers` gives that struct, field after
 * field. What a field says stands beside it in the shaders, once.
 */
import type { Place, Seen, Spot } from './numbers';

/** How many numbers each of them has. Beads are written by the shaders alone. */
export const NUMBERS = {
  scene: 12, fan: 64, brush: 20, bead: 12, drop: 12, dark: 6, ring: 6, puff: 8, layer: 8,
} as const;

/** Four spots of a strand, each with its bearing from the middle of the ring on which that stands, or with a 0. */
export type Strand = readonly (readonly [...spot: Spot, bearing: number])[];
/** A sheet of water at a moment: `Fan` in common.wgsl. Bearings are in radians here. */
export type Fan = Readonly<{
  outer: Strand; inner: Strand;
  rolls: number; over: number; radius: number; tightens: number;
  bulge: number; ragged: number; beak: number; swells: number;
  flow: number; seed: number; solid: number; light: number;
  foam: number; heads: number; claw: number; claws: number;
  ring: Place; stands: 'alone' | 'round' | 'as wall'; frays: boolean;
  merges: readonly [outermost: number, innermost: number]; gathered: number; sinks: number;
  lit: number; body: number; strokes: number; hue: number;
  ridge: number; fades: number;
  /** Its place among the others: a higher one covers a lower one, and all before the Kun is above 1000. */
  order: number;
}>;
export const fanNumbers = (fan: Fan) => [
  ...fan.outer.flat(), ...fan.inner.flat(),
  fan.rolls, fan.over, fan.radius, fan.tightens,
  fan.bulge, fan.ragged, fan.beak, fan.swells,
  fan.flow, fan.seed, fan.solid, fan.light,
  fan.foam, fan.heads, fan.claw, fan.claws,
  ...fan.ring, { alone: 0, round: 1, 'as wall': 2 }[fan.stands], Number(fan.frays),
  ...fan.merges, fan.gathered, fan.sinks,
  fan.lit, fan.body, fan.strokes, fan.hue,
  fan.ridge, fan.fades, 0, 0,
];

/** One kind of stroke, and how many of it go round on a wave: `Brush` in sheets.wgsl. */
export type Brush = Readonly<{
  many: number;
  lengths: Span; widths: Span; tones: Span; strengths: Span; spans: Span; sides: Span;
  split: number; lost: number; stray: number; line: number; wavy: number; seed: number; foam: boolean;
}>;
type Span = readonly [least: number, most: number];
export const brushNumbers = (brush: Brush) => [
  ...brush.lengths, ...brush.widths, ...brush.tones, ...brush.strengths, ...brush.spans, ...brush.sides,
  brush.split, brush.lost, brush.stray, brush.line, brush.wavy, brush.seed, Number(brush.foam), 0,
];

/** A drop on its way: `Drop` in foam.wgsl. `whose` is a number that no other has just then. */
export type Drop = Readonly<{ at: Spot; size: number; way: Spot; bent: number }>;
export const dropNumbers = ({ at, size, way, bent }: Drop, whose: number) => (
  [...at, size, ...way, bent, whose, 0, 0, 0]);

/** Dark water that lies under all the rest, a thin ring that runs outwards, and a wash of mist: see surface.wgsl. */
export type Dark = Readonly<{ middle: Place; reach: number; strong: number; deep: number; seed: number }>;
export const darkNumbers = ({ middle, reach, strong, deep, seed }: Dark) => [...middle, reach, strong, deep, seed];
export type Ring = Readonly<{ middle: Place; age: number; strong: number; fast: number; seed: number }>;
export const ringNumbers = ({ middle, age, strong, fast, seed }: Ring) => [...middle, age, strong, fast, seed];
export type Puff = Readonly<{ middle: Seen; wide: Seen; strong: number; light: number; age: number; seed: number }>;
export const puffNumbers = ({ middle, wide, strong, light, age, seed }: Puff) => (
  [...middle, ...wide, strong, light, age, seed]);
