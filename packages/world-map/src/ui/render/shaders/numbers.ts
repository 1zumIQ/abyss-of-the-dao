import { ORIGIN, scaleOf, SCROLL, TILE_UNITS } from '../../art/scroll';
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
/** How much of its light a spot of the picture keeps, which gets darker towards its edges. */
export const EDGES = 'fn edged(spot: vec2f) -> f32 { let v = spot - .5; return 1. - .30 * dot(v, v); }';
/** The level at which a picture is as fine as the canvas, where neighbouring pixels lie so much of its width apart. */
export const LEVEL = 'fn levelOf(picture: texture_2d<f32>, apart: f32) -> f32 { return log2(apart * f32(textureDimensions(picture).x)); }';
/** Paint that already covers a share of what it lies on, over other such paint. */
export const OVER = 'fn over(top: vec4f, below: vec4f) -> vec4f { return top + below * (1. - top.a); }';
/** Light and shade that thin out softly to both sides of a line, and all round a spot. */
export const BELL = 'fn bell(x: f32) -> f32 { return exp(-x * x); }';
export const POOL = 'fn pool(q: vec2f) -> f32 { return exp(-dot(q, q)); }';
/** The grain of the paper as it is. */
export const GRAIN = 'fn grain(at: vec2f) -> vec3f { return textureSampleLevel(grainMap, tiled, at, 0.).rgb; }';
/** One colour that covers so much. */
export const WASH = 'fn wash(colour: vec3f, cover: f32) -> vec4f { return vec4f(colour, 1.) * cover; }';
/** Where things lie on the ground, in 亿里. */
export const GEOGRAPHY = `
const SCROLL = ${vector(...SCROLL)};
/** The square of the mortal world: its north-west corner and its width, and its middle, around which the wall of heaven stands. */
const WORLD = ${vector(ORIGIN.west, ORIGIN.north, TILE_UNITS)};
const MIDDLE = ${vector(ORIGIN.west + TILE_UNITS / 2, ORIGIN.north - TILE_UNITS / 2)};
/** Pixels of an 亿里 at level 0. */
const COARSEST = ${float(scaleOf(0))};
`;
