import type { Extent } from '@daoyuan/world-map/atlas';
import { FALL_SIZE, FALLS_ON } from './army';
import { FILMED, FILMED_SIZE, SCENES } from './deer';
import { SEAS } from './kun';

/** Pictures a second in every film. */
export const FRAMES_A_SECOND = 30;

/** A part of a sheet: its north-west corner and its size, in shares of the sheet. */
export type Part = readonly [x: number, y: number, width: number, height: number];
/**
 * How the pictures of a film are laid out. A codec knows no cover, so every picture is a sheet: the colours of what it shows, how much of the map that covers, and whatever else its shader has to know of each spot.
 * All but the colours is told in green, which a codec keeps best. The programs in `tooling` write the sheets by this, and `render/shaders/films.ts` reads them.
 */
export const SHEETS = {
  /** A body, its colours beside its cover, both as fine. */
  body: { colour: [0, 0, 1 / 2, 1], cover: [1 / 2, 0, 1 / 2, 1] },
  /**
   * Water, part of which lies before the body that it surrounds, and which flows on between two pictures. Below its colours stand its cover and how far each spot lies `within` what is before the body; below those how far it
   * goes until the next picture, to the `east` and to the `south`, and which of the two pictures has it `shown` where one wave passes another.
   */
  water: {
    colour: [0, 0, 1, 8 / 13], cover: [0, 8 / 13, 1 / 2, 4 / 13], within: [1 / 2, 8 / 13, 1 / 2, 4 / 13],
    east: [0, 12 / 13, 2 / 5, 1 / 13], south: [2 / 5, 12 / 13, 2 / 5, 1 / 13], shown: [4 / 5, 12 / 13, 1 / 5, 1 / 13],
  },
} as const satisfies Readonly<Record<string, Readonly<Record<string, Part>>>>;

type Film = Readonly<{
  /** The ground on which it lies. */
  area: Extent;
  frames: number;
  sheet: keyof typeof SHEETS;
  /** The pixels of its sheets. Every film is packed at half that size as well, for whoever would not see the difference. */
  size: readonly [width: number, height: number];
}>;
const sceneOf = (seconds: number) => ({ area: FILMED, frames: seconds * FRAMES_A_SECOND, sheet: 'body', size: [2 * FILMED_SIZE[0], FILMED_SIZE[1]] }) as const satisfies Film;
/** Everything that is filmed on the map, by the name of its files. */
export const FILMS = {
  'kun-breach': { area: SEAS.breach, frames: 192, sheet: 'water', size: [2080, 2444] },
  'kun-dive': { area: SEAS.dive, frames: 225, sheet: 'water', size: [2080, 2444] },
  'army-fall': { area: FALLS_ON, frames: 420, sheet: 'body', size: [2 * FALL_SIZE[0], FALL_SIZE[1]] },
  'deer-rise': sceneOf(SCENES.rise), 'deer-lie': sceneOf(SCENES.lie), 'deer-wake': sceneOf(SCENES.wake),
} as const satisfies Readonly<Record<string, Film>>;
export type FilmId = keyof typeof FILMS;
/** Where a film is that a wonder shows: so many seconds after its first picture, and below 0 while it is only loaded. */
export type Playing = Readonly<{ film: FilmId; at: number }>;
