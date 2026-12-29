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
export const GRAIN = 'fn grain(at: vec2f) -> vec4f { return textureSampleLevel(grainMap, tiled, at, 0.); }';
/** One colour that covers so much. */
export const WASH = 'fn wash(colour: vec3f, cover: f32) -> vec4f { return vec4f(colour, 1.) * cover; }';
/** Four numbers from 0 to 1 that follow from another, one set of them for each `phase`. */
export const LOTS = 'fn lots(n: f32, phase: f32) -> vec4f { return fract(sin(n * vec4f(12.9898, 78.233, 37.719, 93.989) + phase) * 43758.5453); }';
/** Hides the steps between two neighbouring colours of a wide, calm plane, by the pixel. */
export const DITHER = 'fn dithered(c: vec3f, spot: vec2f) -> vec3f { return c + (fract(sin(dot(spot, vec2f(12.9898, 78.233))) * 43758.5453) - .5) / 255.; }';
/** One flat tone gives way to the next where `x` comes to `at`, over an edge so soft. */
export const STEPPED = 'fn stepped(low: vec3f, high: vec3f, at: f32, x: f32, soft: f32) -> vec3f { return mix(low, high, smoothstep(at - soft, at + soft, x)); }';
/** How much of a pixel a line covers that is so wide to both sides of its middle. */
export const COVERS = 'fn covers(off: f32, wide: f32, pixel: f32) -> f32 { return clamp((wide - abs(off)) / pixel + .5, 0., 1.) * clamp(2. * wide / pixel, 0., 1.); }';
/** Where things lie on the ground, in 亿里. */
export const GEOGRAPHY = `
const SCROLL = ${vector(...SCROLL)};
/** The square of the mortal world: its north-west corner and its width, and its middle, around which the wall of heaven stands. */
const WORLD = ${vector(ORIGIN.west, ORIGIN.north, TILE_UNITS)};
const MIDDLE = ${vector(ORIGIN.west + TILE_UNITS / 2, ORIGIN.north - TILE_UNITS / 2)};
/** Pixels of an 亿里 at level 0. */
const COARSEST = ${float(scaleOf(0))};
`;

/**
 * The picture of the noise without its end. Laid side by side its repeats are seen as a grid on whatever is wider than one of them. So every repeat of the ground
 * is a cell that shows another part of the picture, its rows are shifted against each other, and it fades into its neighbours: most pixels need one sample, some two and few four.
 */
export const ENDLESS = `
/** Three numbers from 0 to 1 that follow from a cell of the ground and a count. */
fn chances(cell: vec2f, count: f32) -> vec3f {
  var v = vec3u(vec3i(vec3f(cell, count))) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3f(v) / 4294967295.;
}
/** How far a spot between two cells belongs to the second. */
fn merges(part: f32) -> f32 { return smoothstep(.4, .6, part); }
fn endless(q: vec2f, level: f32) -> vec4f {
  let row = floor(q.y); let up = merges(q.y - row); var sum = vec4f(0.); var squares = 0.;
  for (var i = 0; i < 2; i++) {
    let high = select(up, 1. - up, i == 0); if (high <= 0.) { continue; }
    let y = row + f32(i); let x = q.x + chances(vec2f(0., y), 1.).x; let column = floor(x); let on = merges(x - column);
    for (var j = 0; j < 2; j++) {
      let share = high * select(on, 1. - on, j == 0); if (share <= 0.) { continue; }
      // Moved by whole cells of even its coarse levels, so that who reads those between their pixels finds these where they were.
      let part = floor(chances(vec2f(column + f32(j), y), 2.).xy * 16.) / 16.;
      sum += share * (textureSampleLevel(grainMap, tiled, q + part, level) - .5); squares += share * share;
    }
  }
  // Parts laid over each other are flatter than one alone, which is made up for.
  return .5 + sum / sqrt(squares);
}`;
