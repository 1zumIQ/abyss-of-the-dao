import type { Point } from '@daoyuan/world-map/atlas';
import { following } from './runs';
import { outlineOf, type Outline } from './ground';

/** The three suns of 炎极仙域, each by its middle and its radius: the one that the pilgrim faces, then those at its left and its right. */
export const THREE_SUNS = [[788, 8164, 88], [-141, 8022, 91], [1683, 8021, 87]] as const;
export type Sun = 0 | 1 | 2;
export const [MIDDLE, LEFT, RIGHT] = [0, 1, 2] as const satisfies readonly Sun[];

/** Where he praises the middle sun, on a low saddle between two hills that the mist of the valley hides until somebody touches a sun, and how tall he is to the crown of his helmet. */
const FOOT: Point = [856, 7586];
const HEIGHT = 40;
/** Steps on the saddle, as shares of his height: how far one carries him, and how far he slides on before he stands. */
const [STRIDE, BRAKES] = [.3, .13];

export const SUNS = {
  foot: FOOT, height: HEIGHT, stride: STRIDE, brakes: BRAKES,
  /** How far to the side he goes for a sun beside the middle one. */
  aside: (2 * STRIDE + BRAKES) * HEIGHT,
  /** The ground that the painting of the saddle covers, and how many pixels its paint and what is known of it are wide. Both are three to two and can be halved three times. */
  bed: [782, 7512, 938, 7616], paint: 1248, light: 960,
  /** The crest of the saddle from west to east, in map units from his spot. What stands behind it is hidden below that line. */
  crest: [[-82, 30], [-40, 25], [-25, 21], [-12, 15.5], [10, 6.4], [20, 2.6], [28, .8], [38, 1.4], [58, 7.8], [82, 17]],
  /** From here on, all three suns fit on a phone. */
  meantFrom: 388,
  // Around all three suns and the saddle. What of that answers says `pointedAt` in `life/suns.ts`.
  ...outlineOf([[-250, 7900], [-250, 8130], [640, 8270], [940, 8270], [1790, 8130], [1790, 7900], [990, 7480], [728, 7480]]),
} as const satisfies Outline & Readonly<Record<string, unknown>>;

/** The drawings of the pilgrim, so many pixels to a map unit. The foot is the spot on the rock in each cell, from its north-west corner. */
export const SUNS_SHEET = {
  scale: 5, cell: [256, 296], foot: [128, 259], grid: [16, 13],
  /** The first drawing by itself, turned to stone. That is all that a quiet map has of him. */
  stone: [1, 1],
  /** `aside` faces the left sun. For the right one the map shows the same drawings in a mirror. `unfurl` are the half steps of `muse`. */
  runs: following({
    praise: 12, praiseAside: 12, drop: 5, dropAside: 5, mark: 7, turn: 4, about: 5, glance: 9, trot: 16, halt: 4, haltAside: 4,
    raise: 15, raiseAside: 15, stretch: 11, stretchAside: 11, sway: 6, stop: 4, palms: 4, look: 3, slump: 3, sit: 12, sulk: 6, muse: 4, gaze: 8, rise: 11, unfurl: 3,
  }),
} as const;

/**
 * The golden figure that rises behind him: how many map units it has to his whole height, the ground of its painting, in map units from the spot on which it stands, where
 * that is from his own, and how many pixels a map unit has in it. `arms` are the drawings in which these go up: how many there are, how many stand beside and below each
 * other, how large a cell is in pixels, and the ground that it shows. In as many as `first` says only the first pair goes up, and in the rest the two others. They have only
 * the arms at our left. The map shows those at our right in a mirror.
 */
export const AVATAR = { height: 176, ground: [-128, -16, 128, 240], behind: [0, 4], scale: 5, arms: { drawings: 48, first: 14, grid: [6, 8], cell: [384, 336], ground: [-128, 100, 0, 212] } } as const;
