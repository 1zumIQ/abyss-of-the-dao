import { ORIGIN, scaleOf, SCROLL, TILE_UNITS } from '../../art/scroll';
import { FELT } from '../../life/deer';
import { TARGETS } from '../pipelines';

/** The maps of a window, in the order in which its picture holds them one under the other and in which shaders write them. */
export const MAPS = Object.keys(TARGETS.maps.planes);
/** Where the picture of a window holds a spot of one of its maps. */
export const inMaps = (at: string, map: number) => `vec2f(${at}.x, (${at}.y + ${map}.) / ${MAPS.length}.)`;

/** Numbers of the map, written as the shaders want them. */
export const float = (value: number) => (Number.isInteger(value) ? `${value}.` : String(value));
export const vector = (...values: readonly number[]) => `vec${values.length}f(${values.map(float).join(', ')})`;
/** Declares a table of numbers as constants with the names it has, in capitals. */
export const constants = (table: Readonly<Record<string, number>>) => Object.entries(table).map(([name, value]) => `const ${name.toUpperCase()} = ${float(value)};`).join(' ');

/** How much each colour counts for how bright paint looks. */
export const LUMA = 'const LUMA = vec3f(.299, .587, .114);';
/** How dark the deer that has risen makes a pixel of the canvas, from 0 to 1. Nothing is named there. */
export const DUSK = `
fn dusk(pixel: vec2f) -> f32 {
  let spot = frame.camera.xy + (pixel - .5 * frame.pixels) * frame.camera.z;
  return frame.dusk * smoothstep(${float(FELT.none)}, ${float(FELT.full)}, distance(spot, ${vector(...FELT.at)}));
}`;
/** How much of its light a spot of the picture keeps, which gets darker towards its edges. */
export const EDGES = 'fn edged(spot: vec2f) -> f32 { let v = spot - .5; return 1. - .30 * dot(v, v); }';
/** Where things lie on the ground, in 亿里. */
export const GEOGRAPHY = `
const SCROLL = ${vector(...SCROLL)};
/** The square of the mortal world: its north-west corner and its width, and its middle, around which the wall of heaven stands. */
const WORLD = ${vector(ORIGIN.west, ORIGIN.north, TILE_UNITS)};
const MIDDLE = ${vector(ORIGIN.west + TILE_UNITS / 2, ORIGIN.north - TILE_UNITS / 2)};
/** Pixels of an 亿里 at level 0. */
const COARSEST = ${float(scaleOf(0))};
`;
