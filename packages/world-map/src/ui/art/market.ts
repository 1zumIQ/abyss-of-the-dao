import type { Extent, Point } from '@daoyuan/world-map/atlas';
import type { Window } from './ground';

/** The hollow west of the falls. Its 1536 by 1024 painting lies across the middle of this square. */
export const MARKET_WINDOW: Window = [2985, 332, 96];
const [east, north, half] = MARKET_WINDOW;
const unit = half / 768;
const spot = (x: number, y: number): Point => [east + (x - 768) * unit, north + (512 - y) * unit];

/** One cell for each lamp with the light it throws, from the back of the hollow out to the two stalls. */
export const LAMPS = [spot(657, 510), spot(721, 547), spot(570, 586), spot(793, 587)];
export const LIGHT_SPAN = 192 * unit;
export const HOLLOW = spot(680, 578);
export const MARKET: Extent = [...spot(474, 770), ...spot(1280, 414)];

/** The first three rows of the walk sheet show the fox, rabbit and raccoon dog, in order. */
export const POSES = { back: 3, mouse: 6, offer: 7, bend: 8, listen: 9 } as const;

/** From behind the root along the ledge, then up the steps between the stalls. */
export const MARKET_WAY = [
  [1170, 595], [1223, 620], [1243, 636], [1217, 657], [1150, 689], [1076, 717], [994, 730], [903, 722],
  [821, 701], [741, 682], [699, 666], [686, 650], [684, 620], [679, 592], [664, 559], [650, 540],
].map(([x, y]) => spot(x, y));

/** The shorter path down the steps to the fruit stall. */
export const STEPS = [spot(665, 548), spot(678, 583), spot(671, 613), spot(645, 643)];
