import type { Extent } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The nine dragon veins meet beneath 神都洛阳 (lore 77). Only the city and the first crests outside its gates answer. */
export const VEINS = {
  place: 'luoyang',
  /** The ground that its light map covers, up to the headwaters. */
  body: [-512, -634, 512, 134],
  ...outlineOf([
    [-198, -281], [-158, -258], [-125, -239], [-154, -206], [-174, -176], [-100, -179], [-77, -165],
    [-71, -116], [-31, -142], [6, -140], [91, -106], [107, -126], [74, -163], [139, -164], [183, -189],
    [179, -220], [121, -239], [181, -298], [179, -319], [142, -311], [117, -362], [76, -324], [50, -386], [16, -372],
    [-6, -332], [-80, -358], [-131, -367], [-113, -324], [-87, -298], [-167, -305],
  ]),
} as const;

/** Where on its way, from 0 at the farthest spring to 1 under the palace, the light gets to the walls of the city. */
export const VEIN_WALLS = .874;

/** The two crops in the glimmer sheet, from the top down. Each covers one mountain pass. */
export const VEIN_PASSES = [
  [-293, -326, -37, -230],
  [16, -249, 272, -153],
] as const satisfies readonly Extent[];
