import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/**
 * The rift in the wall of heaven, across the sea between 西漠佛国 and 北冥雪原. The wall is woven of light that runs south-west there. In this one spot a thread has slipped: the rift leans off the
 * strands around it, and what shows in it runs the other way.
 */
const [east, north]: Point = [-3810, 3650];
/** Which way the strands of the wall lie here, and which way the rift does, in radians against the clock from the east. */
const [STRANDS, LEANS] = [.878, 1.187];
const [COS, SIN] = [Math.cos(LEANS), Math.sin(LEANS)];
/** How far a spot lies along the rift from its middle, and how far beside it. */
export const besideRift = ([x, y]: Point): Point => [(x - east) * COS + (y - north) * SIN, (y - north) * COS - (x - east) * SIN];
/** Half the length of the rift, and how far around it the wall is drawn anew, in 亿里. */
const [REACH, AROUND] = [92, 620];
/** The wall that takes a tap of a reader who is held here: so far beyond either end, and so far to each side. */
const [BEYOND, BESIDE] = [60, 84];

export const LINK = {
  rift: [east, north], strands: STRANDS, leans: LEANS, reach: REACH,
  /** How far to each side of the hairline it takes a tap otherwise. */
  within: 11,
  body: [east - AROUND, north - AROUND, east + AROUND, north + AROUND] as Extent,
  /** How many pixels an 亿里 has in the wall as it is drawn anew. */
  scale: 4,
  /** CSS pixels across from which it can be told from the strands around it. */
  meantFrom: 26,
  ...outlineOf([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([along, across]): Point => {
    const [a, b] = [along * (REACH + BEYOND), across * BESIDE];
    return [east + a * COS - b * SIN, north + a * SIN + b * COS];
  })),
} as const;

/** The dyes of the silk, each in four tones from its deepest to its palest, as old brocades step from one to the next: malachite, azurite, cinnabar, undyed silk and gold, then silver and pale gold for what is narrow. */
export const DYES = [
  [[.015, .20, .21], [.09, .50, .43], [.42, .77, .66], [.86, .96, .91]],
  [[.055, .09, .32], [.19, .33, .72], [.50, .64, .92], [.88, .93, .99]],
  [[.33, .045, .06], [.79, .20, .13], [.95, .50, .37], [1., .89, .82]],
  [[.27, .35, .47], [.60, .70, .80], [.84, .90, .95], [.98, .99, 1.]],
  [[.60, .33, .08], [.90, .62, .18], [.98, .82, .45], [1., .95, .79]],
  [[.33, .43, .56], [.60, .71, .83], [.82, .89, .95], [.97, .99, 1.]],
  [[.50, .33, .13], [.87, .68, .34], [.97, .86, .58], [1., .96, .83]],
] as const;

/**
 * The five threads, one for each sense, in the dyes that tradition ties to them: wood is seen, water heard, fire tasted, metal smelt, and earth, which is touched, holds the middle.
 * Each is tied into a ring of the roundel and stays there, from the outermost inwards: were they to take turns in one spot, that would flash. A ring is one curve that goes round `strands`
 * times with `lobes` bends, each `swing` of its radius deep. Lengths are shares of the shorter side.
 */
export const SENSES = [
  { id: 'sight', dye: 0, radius: .405, thick: .0175, strands: 2, lobes: 5, swing: .135 },
  { id: 'hearing', dye: 1, radius: .303, thick: .0150, strands: 3, lobes: 8, swing: .098 },
  { id: 'taste', dye: 2, radius: .2265, thick: .0140, strands: 2, lobes: 7, swing: .105 },
  { id: 'smell', dye: 3, radius: .1655, thick: .0105, strands: 2, lobes: 11, swing: .1 },
  { id: 'touch', dye: 4, radius: .1175, thick: .0092, strands: 2, lobes: 9, swing: .11 },
] as const;
export type Sense = typeof SENSES[number]['id'];
/** The knots that are left of them on the hem of the pass, from the west, with touch in the middle. */
export const KNOTS = [
  { sense: 0, strands: 2, lobes: 5, swing: .34 }, { sense: 2, strands: 2, lobes: 3, swing: .38 }, { sense: 4, strands: 3, lobes: 4, swing: .34 },
  { sense: 3, strands: 2, lobes: 7, swing: .3 }, { sense: 1, strands: 3, lobes: 8, swing: .28 },
] as const;
