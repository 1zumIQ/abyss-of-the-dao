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
const [REACH, AROUND] = [92, 1080];
/** The wall that takes a tap of a reader who is held here: so far beyond either end, and so far to each side. */
const [BEYOND, BESIDE] = [60, 84];

/** A spot so far along the rift from its middle, and so far beside it. */
const spotAt = (along: number, across: number): Point => [east + along * COS - across * SIN, north + along * SIN + across * COS];

export const LINK = {
  rift: [east, north], strands: STRANDS, leans: LEANS, reach: REACH,
  /** How far to each side of the hairline it takes a tap otherwise. */
  within: 11,
  body: [east - AROUND, north - AROUND, east + AROUND, north + AROUND] as Extent,
  /** How many pixels an 亿里 has in the wall as it is drawn anew. */
  scale: 3,
  /** How many it has where the camera goes through the rift. */
  drawn: 80,
  /** CSS pixels across from which it can be told from the strands around it. */
  meantFrom: 26,
  ...outlineOf([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([along, across]) => spotAt(along * (REACH + BEYOND), across * BESIDE))),
} as const;

/** The lakes inside the land, east, north and how far they reach from there. As the world is woven again they lie bare with the land around them. */
export const LAKES = [
  [524, -972, 480], [-491, -710, 172], [1743, -1678, 200], [-1626, 2984, 122], [-3485, 1572, 80], [4846, 1090, 82], [-4013, -322, 84], [-1579, -178, 30],
] as const;
