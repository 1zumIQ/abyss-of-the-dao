import type { Land } from '../../src/ui/art/deer';
import { WONDER_IDS } from '../../src/ui/art/wonders';
import type { WATERS } from '../../src/ui/life/kun';
import type { View } from '../../src/ui/render/look';

/** The command and the browser use the same names for the scenes that can be played. */
export const SCENES = [
  ...WONDER_IDS, 'market', 'footprints', 'dunes', 'wedding', 'cranes', 'fishing', 'skiff', 'caravan', 'tails', 'ferry', 'peak', 'map',
] as const;

/** The pictures of the sea of the Kun as they were drawn, by their numbers. */
export type Drawn = Readonly<Record<keyof typeof WATERS, Readonly<Record<number, string>>>>;

/** An unprompted view of the map always needs an explicit camera. With `drawn` the sea of the Kun is shown from these pictures, and not from the packed films. */
export type Setting = Readonly<{ land: Land; width: number; height: number; ratio: number; webgl: boolean; drawn?: Drawn }> & (
  Readonly<{ wonder: Exclude<typeof SCENES[number], 'map'>; view?: View }> | Readonly<{ wonder: 'map'; view: View }>
);

/** Scene time, frame interval and drawing time. The last two are in milliseconds. */
export type Played = Readonly<{ since: number; after: number; took: number; waits: boolean }>;
