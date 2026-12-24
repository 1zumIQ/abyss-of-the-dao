import { ORIGIN, scaleOf, SCROLL, TILE_UNITS } from '../../../art/index';

/** Numbers of the map, written as the shaders want them. */
export const float = (value: number) => (Number.isInteger(value) ? `${value}.` : String(value));
const vector = (...values: readonly number[]) => `vec${values.length}(${values.map(float).join(', ')})`;
/** Declares a table of numbers as constants with the names it has, in capitals. */
export const constants = (table: Readonly<Record<string, number>>) => `const float ${Object.entries(table).map(([name, value]) => `${name.toUpperCase()} = ${float(value)}`).join(', ')};`;

/** How much each colour counts for how bright paint looks. */
export const LUMA = 'const vec3 LUMA = vec3(.299, .587, .114);';
/** Where things lie on the ground, in 亿里. */
export const GEOGRAPHY = `
const vec4 SCROLL = ${vector(...SCROLL)};
/** The square of the mortal world: its north-west corner and its width, and its middle, around which the wall of heaven stands. */
const vec3 WORLD = ${vector(ORIGIN.west, ORIGIN.north, TILE_UNITS)};
const vec2 MIDDLE = ${vector(ORIGIN.west + TILE_UNITS / 2, ORIGIN.north - TILE_UNITS / 2)};
/** Pixels of an 亿里 at level 0. */
const float COARSEST = ${float(scaleOf(0))};
`;
