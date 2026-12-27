import { clamp, mix } from '@daoyuan/world-map/ui/tooling';
import { diceOf } from './dice';
import type { Fan, Strand } from './forms';
import { degrees, plus, smoothstep, times, wayOf, type Place } from './numbers';
import type { Life } from './wave';

/** What lies on the sea has no crest, belongs to nothing, and frays at both ends. */
const LYING = {
  rolls: 0, over: 0, radius: 10, tightens: 0, bulge: 0, ragged: 1, beak: 0, solid: 1, claw: 1, claws: 0,
  ring: [0, 0], stands: 'alone', frays: true, merges: [0, 0], gathered: 1, sinks: 0,
} as const satisfies Partial<Fan>;
const PARTS = [0, 1 / 3, 2 / 3, 1] as const;
/** A spot round a place: at which bearing, how far from there, and how high. */
const spotRound = (middle: Place, bearing: number, far: number, up: number) => (
  [...plus(middle, times(wayOf(bearing), far)), up, 0] as const);

/** A swell that runs outwards over the sea: the strands of each piece go along the ring. */
export type Swell = Readonly<{
  middle: Place;
  /** From which bearing to which. */
  from: number;
  to: number;
  /** How far from the middle it begins and ends, how wide its back is, and how high it is at first. */
  reach: readonly [begins: number, ends: number];
  wide: number;
  high: number;
  life: Life;
  light: number;
  order: number;
  seed: number;
}>;

export function swellAt({ middle, from, to, reach, wide, high, life, light, order, seed }: Swell, time: number): Fan {
  const share = clamp((time - life[0]) / (life[3] - life[0]));
  const [comes, goes] = [smoothstep(life[0], life[1], time), smoothstep(life[2], life[3], time)];
  const far = mix(...reach, 1 - (1 - share) ** 1.8);
  const edge = (across: number, up: number): Strand => PARTS.map((part, index) => {
    const swings = 1 + 0.018 * Math.sin(part * 5 + seed * 2.3 + time * 0.5);
    // Like a stroke of the brush it is broad in the middle and runs out in points.
    const [broad, rises] = index === 1 || index === 2 ? [0.9, 0.87] : [0.05, 0];
    return spotRound(middle, mix(from, to, part), (far + across * broad) * swings, up * rises);
  });
  const isNear = Math.sin(degrees((from + to) / 2)) < 0;
  return {
    ...LYING, outer: edge(0, high * comes * (1 - share)), inner: edge(isNear ? wide : -wide, 0),
    swells: 10, flow: 190 * (time - life[0]) + 400, seed, light, foam: 2, heads: 0,
    lit: 0.27, body: 1 - smoothstep(0.35, 0.85, goes), strokes: 1 - smoothstep(0.15, 1, goes), hue: 0.2, ridge: 1,
    fades: 0.12 + 2.2 * (1 - comes) + 2.2 * goes, order,
  };
}

type Round = Omit<Swell, 'from' | 'to' | 'wide' | 'high'> & Readonly<{ pieces: number }>;
/** A ring of swells that runs outwards: crescents of unlike length and place, with gaps between them. */
export function swellsRound({ middle, reach, pieces, life, light, order, seed }: Round): readonly Swell[] {
  const dice = diceOf(seed);
  return Array.from({ length: pieces }, (_, piece) => {
    const bearing = ((piece + dice.between(-0.3, 0.3)) * 360) / pieces;
    const [half, late, off] = [dice.between(22, 50), dice.between(-0.05, 0.25), 1 + dice.between(-0.035, 0.035)];
    const way = dice.next() < 0.5 ? half : -half;
    return {
      middle, from: bearing - way, to: bearing + way, reach: [reach[0] * off, reach[1] * off],
      wide: dice.between(20, 34) + half * dice.between(0.5, 1.1), high: dice.between(20, 70),
      life: [life[0] + late, life[1] + late, life[2] + late, life[3] + late],
      light: light + dice.between(-0.03, 0.03), order: order + piece, seed: seed + piece * 7,
    };
  });
}

/**
 * What is left on the sea where waves broke: dabs of foam and thin lines that go round and outwards and thin out one
 * after the other.
 */
export type Wake = Readonly<{
  middle: Place;
  /** From how near to how far it lies when it comes, and when it is gone. */
  first: readonly [near: number, far: number];
  last: readonly [near: number, far: number];
  /** When it comes, is strongest and is gone. */
  life: readonly [comes: number, strongest: number, gone: number];
  many: number;
  order: number;
  seed: number;
}>;

/** A wake at a moment, one quarter of the ring after the other. */
export function wakeAt({ middle, first, last, life, many, order, seed }: Wake, time: number): readonly Fan[] {
  const share = smoothstep(life[0], life[2], time);
  const strokes = many * smoothstep(life[0], life[1], time) * (1 - smoothstep(life[1], life[2], time));
  return [0, 1, 2, 3].map((quarter) => {
    // Every other one goes the other way round.
    const [begins, turn] = quarter % 2 === 0 ? [quarter * 90, 1] : [(quarter + 1) * 90, -1];
    const edge = (side: 0 | 1): Strand => PARTS.map((part) => {
      const far = mix(first[side], last[side], 1 - (1 - share) ** 1.6);
      return spotRound(middle, begins + seed * 13 + turn * (part * 116 - 13), far, 0);
    });
    return {
      ...LYING, outer: edge(1), inner: edge(0),
      swells: 0, flow: 70 * (time - life[0]) + 900 + 300 * quarter, seed: seed + quarter, light: 0.02,
      foam: 0.1, heads: 0.6, lit: 0.3, body: 0, strokes, hue: 0.1, ridge: 0, fades: 0.10, order,
    };
  });
}
