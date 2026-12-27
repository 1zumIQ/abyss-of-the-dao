import type { Land } from '../../src/ui/art/deer';
import { WONDER_IDS } from '../../src/ui/art/wonders';
import type { View } from '../../src/ui/render/look';

/** The command and the browser use the same names for the scenes that can be played. */
export const SCENES = [
  ...WONDER_IDS, 'market', 'footprints', 'dunes', 'wedding', 'cranes', 'fishing', 'skiff', 'caravan', 'tails', 'ferry', 'peak', 'map',
] as const;

/** An unprompted view of the map always needs an explicit camera. */
export type Setting = Readonly<{ land: Land; width: number; height: number; ratio: number; webgl: boolean }> & (
  Readonly<{ wonder: Exclude<typeof SCENES[number], 'map'>; view?: View }> | Readonly<{ wonder: 'map'; view: View }>
);

/** Scene time, frame interval and drawing time. The last two are in milliseconds. */
export type Played = Readonly<{ since: number; after: number; took: number; waits: boolean }>;
