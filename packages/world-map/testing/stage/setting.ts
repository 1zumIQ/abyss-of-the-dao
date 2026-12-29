import type { Locale } from '@daoyuan/i18n/core';
import type { Point } from '@daoyuan/world-map/atlas';
import { TARGET_IDS } from '../../src/ui/art/encounters';
import type { WATERS } from '../../src/ui/life/kun';
import type { View } from '../../src/ui/render/look';

/** The command and the browser use the same names for the scenes that can be played. */
export const SCENES = [
  ...TARGET_IDS, 'market', 'footprints', 'dunes', 'wedding', 'cranes', 'fishing', 'skiff', 'caravan', 'tails', 'ferry', 'peak', 'map',
] as const;

/** The pictures of the sea of the Kun as they were drawn, by their numbers. */
export type Drawn = Readonly<Record<keyof typeof WATERS, Readonly<Record<number, string>>>>;

/** What a hand does with a wonder that is pressed: `hand` is the spot on which it rests and presses, if not in the middle of that. With a `way` it goes along that instead, stays, and is seen in the pictures: by seconds after the press, where it is by then. `again` are the seconds at which it presses once more. What can be held is held through each of `holds`, from one second to the next, instead of being pressed. */
export type Hand = Readonly<{
  hand?: Point; way?: readonly (readonly [since: number, ...Point])[]; again?: readonly number[]; holds?: readonly (readonly [from: number, to: number])[];
}>;
/** An unprompted view of the map always needs an explicit camera. `changed` starts on the land left behind. With `drawn` the sea of the Kun is shown from these pictures, and not from the packed films. */
export type Setting = Readonly<{ changed: boolean; width: number; height: number; ratio: number; webgl: boolean; drawn?: Drawn; /** In which language a scene speaks that has something to say. */ lang?: Locale }> & (
  (Readonly<{ wonder: Exclude<typeof SCENES[number], 'map'>; view?: View }> & Hand) | Readonly<{ wonder: 'map'; view: View }>
);

/** Scene time, frame interval and drawing time. The last two are in milliseconds. */
export type Played = Readonly<{ since: number; after: number; took: number; waits: boolean }>;
