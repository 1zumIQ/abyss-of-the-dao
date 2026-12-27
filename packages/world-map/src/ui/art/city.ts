import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The ruins span rows [top, bottom). Below the painting lie the walk cycles: so many steps, a stride apart, of the pilgrims abreast and of the camel, from these rows on.
 * The same window opens under an eave in both paintings, even after the lower storeys are buried. */
export const CITY_SHEET = {
  width: 1536, height: 1024, top: 320, bottom: 832, windowX: 1189.5, windowY: 472,
  steps: 8, stride: 160, pilgrims: 850, abreast: 48, camel: 920,
} as const;
const BASIN: Extent = [-3360, -959.5, -2235, -209.5];
export function citySpot(x: number, y: number): Point {
  const [west, south, east, north] = BASIN;
  return [west + x * (east - west) / CITY_SHEET.width, north + y * (south - north) / CITY_SHEET.height];
}

/** A city that the southern dunes of 西漠佛国 have buried. Its outline follows the exposed masonry and the roads between it, leaving the neighbouring shrines and the dunes above the buried palace alone. */
export const CITY = {
  /** The ground that its sheets cover. */
  body: BASIN,
  ...outlineOf([
    [307, 767], [352, 715], [375, 644], [442, 596], [369, 571], [371, 491], [443, 484], [479, 536], [582, 550],
    [662, 478], [713, 481], [742, 551], [1018, 471], [1116, 487], [1179, 383], [1220, 390], [1260, 514],
    [1241, 560], [1165, 651], [984, 702], [784, 782], [570, 746], [388, 784],
  ].map(([x, y]) => citySpot(x, y))),
} as const;
