import type { Point } from '@daoyuan/world-map/atlas';
import { CUTOUTS } from './cutouts';
import { outlineOf, studied } from './ground';
import { following } from './runs';

/** The sunlit bank under the sleeping dragon of 灵墟宗, on the view on which the clearing was drawn, 48 pixels to a map unit. */
const bank = studied([1477, -805.3], [768, 512], 48);
/** Where the gourd comes to stand, both times. Everything that happens is measured from here in map units, to the right and up. */
const SPOT = bank(653, 617);

export const GOURD = {
  place: 'lingxu', meantFrom: 26, spot: SPOT,
  /** The slope restored finer than the tiles, and in the middle of it the clearing, finer still, with the pixels that each has to a map unit. */
  beds: {
    wide: { ground: [1453.4, -822, 1501.4, -790], scale: 20 }, near: { ground: [SPOT[0] - 7.4, SPOT[1] - 5, SPOT[0] + 13.8, SPOT[1] + 5.4], scale: 40 },
  },
  /** The dragon that sleeps behind the clearing, finer than the cutout in which it breathes. */
  dragon: { ground: [1464, -803.2, 1492, -792.8], scale: 40 },
  /** The beast with the berry before it. */
  ...outlineOf([[-3.9, -.35], [-3.9, 1.6], [-3.2, 2.5], [-2.1, 2.5], [-1.5, 1.4], [-1.05, .4], [-1.1, -.4]].map(([x, y]): Point => [SPOT[0] + x, SPOT[1] + y])),
  /** Where the beast sits, where its berry lies, and where the tamer crouches. */
  home: [-2.75, .05], berry: [-1.5, -.12], hides: [5.1, .3],
} as const;

/** The cutout in which that dragon breathes. */
export const SLEEPER = CUTOUTS.lingxu.pieces.find(({ kind, hinge: [x, y] }) => {
  const [west, south, east, north] = GOURD.dragon.ground;
  return kind === 'sleeper' && x > west && x < east && y > south && y < north;
})!;

/** From how high above the ground the map looks at it. */
export const TILT = 23 * Math.PI / 180;
/**
 * The gourd as it was turned, in map units along its axis from the middle of the lower bulb: how thick that is, then where the upper bulb, the waist, the neck and the rim lie and how
 * thick each of them is. The hat is as high as it is wide from its middle, and its brim lies so far below the rim when it is stuck on that.
 */
export const CALABASH = { bulb: .39, upper: [.52, .24], waist: [.355, .187], neck: [.73, .885, .066], rim: [.908, .086], hat: [.34, .6], worn: .22 } as const;

/** Drawings of the beast and of the tamer's sleeve, 60 pixels to a map unit. The foot is the spot on the ground in each cell, from its north-west corner. */
export const GOURD_SHEET = {
  scale: 60, cell: [236, 200], foot: [111, 168],
  /** How high above that spot the middle of the ball lies, in map units. */
  middle: .92,
  /** What a quiet map shows, and what answers a pointer. */
  quiet: { grid: [5, 3], runs: following({ idle: 12, heed: 3 }) },
  play: {
    runs: following({
      reach: 5, freeze: 3, curious: 1, caught: 5, tumble: 8, thud: 2, dizzy: 3, regard: 5, idea: 3, leap: 6, pin: 3, swing: 5, aim: 4, fire: 4, plop: 2, back: 5,
      watch: 10, joy: 5, doff: 4, sling: 4, don: 4, stroll: 6, held: 3, compose: 3, fling: 8, drag: 10,
    }),
  },
} as const;

/** The strands into which the light draws a drawing out: how many there are, how long each is and how wide all of them together, in 亿里, and how far a strip reaches beyond its strand, for they have wavy edges. */
export const STRANDS = { count: 30, long: 3.7, across: 3.4, room: .22 } as const;
