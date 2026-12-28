import { SWEPT } from '../../art/army';
import { EDGES, LUMA, vector } from './numbers';

const COMMON = `
${LUMA}
${EDGES}
fn noise(p: vec2f, level: f32) -> vec4f { return textureSampleLevel(grainMap, tiled, p, level); }`;

/**
 * A patch of the ice that gets clear, until one sees dimly what stands behind it. It begins in the middle, and goes last where snow lies on the ice or where that is cloudy. What is behind it is first a dark shape and then
 * gets sharper, but it stays behind ice: that bends it a little and lays its own light over it.
 */
export const CLEARING = `
${COMMON}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let spot = pixelOf(in.position) / frame.pixels; let own = textureSampleLevel(scene, clamped, spot, 0.).rgb; let around = textureSampleLevel(scene, clamped, spot, 4.).rgb;
  let snowy = max(dot(own - around, LUMA), 0.); let cloudy = noise(in.at * vec2f(.42, .30) + .37, 1.); let fine = noise(in.at * vec2f(2.1, 1.3), 0.);
  let q = in.at - vec2f(.545, .475); let far = length(vec2f(q.x + .30 * q.y, q.y) * vec2f(3.7, 2.85));
  let clear = mix(-.60, 1.46, its.opens) - far - 1.25 * (cloudy.r - .5) - .60 * (fine.g - .5) - 1.8 * snowy; let edge = min(in.at, 1. - in.at);
  let a = smoothstep(0., .40, clear) * smoothstep(0., .12, min(edge.x, edge.y)); let frost = smoothstep(0., .08, clear) * smoothstep(.42, .10, clear);
  let bent = (noise(in.at * vec2f(.9, .5) + .11, 1.).rg - .5) * .020 + (fine.rg - .5) * .005; let sees = smoothstep(.12, .92, its.opens) * smoothstep(.02, .60, clear);
  let dim = textureSampleLevel(picture, clamped, in.at + bent, mix(4., 1.1, sees)).rgb;
  // At first only a shadow falls into the ice from behind, and then one sees what throws it.
  let shadow = own * mix(vec3f(.24, .45, .62), vec3f(1.), smoothstep(.10, .42, dot(dim, LUMA))); let shape = mix(dim * vec3f(1.55, 1.30, 1.25), vec3f(.30, .53, .68), .17) + vec3f(.50, .72, .88) * snowy * 1.1;
  var c = mix(shadow, shape, sees); c = mix(c, vec3f(.78, .89, .96), .45 * frost);
  return vec4f(c * edged(spot), 1.) * a * .94;
}`;

/** Where the wind drives snow over the wall, and what it does there: `its.parted` is how far around a spot it has let go of the wall. */
const WIND = `
const SWEPT = ${vector(SWEPT[2] - SWEPT[0], SWEPT[3] - SWEPT[1])};
/** The way of the wind, east and down, along the wall. */
const WAY = vec2f(.90, .436);
/** How thick the snow is at a spot of that ground, from 0 to 1: it comes in banks. The wind is so many times as fast as usual. */
fn bank(p: vec2f, fast: f32, level: f32) -> f32 {
  let t = frame.time * fast; let s = vec2f(dot(p, WAY), dot(p, vec2f(-WAY.y, WAY.x)));
  let sway = noise(s * vec2f(.0013, .0018) + vec2f(-.024, .008) * t, 3.).rg - .5; let q = s + sway * vec2f(90., 40.);
  let broad = noise(vec2f(q.x * .0014 - .050 * t, q.y * .0030), level + 1.).b; let torn = noise(vec2f(q.x * .0031 - .13 * t, q.y * .0062 + .3), level + 1.).r;
  return broad * .66 + torn * .34;
}
/** How much of it is there: nothing at the edges of that ground, and nothing where the wind has let go. */
fn lies(at: vec2f) -> f32 {
  let away = length((at - its.from_) * SWEPT) + 80. * (noise(at * vec2f(.31, .20) - vec2f(.03, .01) * frame.time, 2.).r - .5);
  return smoothstep(0., .16, at.x) * smoothstep(1., .82, at.x) * smoothstep(0., .13, at.y) * smoothstep(1., .72, at.y) * smoothstep(its.parted - 30., its.parted + 34., max(away, 35.));
}`;

/** The finest of the snow, which hangs before the wall like a thin veil. In a gust it is thicker. */
export const DRIFT = `
${COMMON}
${WIND}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at * SWEPT; let g = its.gust; let much = mix(bank(p, 1., 1.), bank(p + 311., 2.2, 1.), g);
  let a = smoothstep(mix(.44, .22, g), mix(1.06, .78, g), much) * lies(in.at) * its.amount * .62;
  let light = smoothstep(.36, .76, much);
  return vec4f(mix(vec3f(.62, .74, .86), vec3f(.95, .975, 1.), light) * edged(pixelOf(in.position) / frame.pixels), 1.) * a;
}`;

/** Flakes that fly with it, each for a second or two and then from another spot. Only where the banks are thick do they show, and the quick ones among them only in a gust. */
export const FLAKES = `
${COMMON}
${WIND}
struct Between { @builtin(position) position: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) shows: f32 }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let quick = step(.62, seed.w); let lives = (.9 + 1.3 * seed.z) / mix(1., 1.9, quick); let turn = frame.time / lives + seed.w * 7.; let round = floor(turn); let age = turn - round;
  let first = fract(seed.xy + round * vec2f(.7549, .5698)); let far = (95. + 120. * seed.z) * (1. + .5 * its.gust);
  let bob = 5. * sin(age * 9. + seed.x * 40.) + 3. * sin(age * 17. + seed.y * 40.);
  let p = first * SWEPT + WAY * (age - .5) * far + vec2f(-WAY.y, WAY.x) * bob; let at = p / SWEPT;
  let thick = mix(smoothstep(.50, .74, bank(first * SWEPT, 1., 2.)), smoothstep(.26, .52, bank(first * SWEPT + 311., 2.2, 2.)), its.gust) * mix(1., its.gust, quick);
  let size = clamp((.42 + .95 * seed.z * seed.z) * frame.scale, .70 * frame.ratio, (1.1 + 1.5 * seed.z) * frame.ratio); let long = size * (2.2 + 3.2 * seed.w) * (1. + .8 * its.gust);
  let shows = sin(3.1416 * age) * thick * lies(clamp(at, vec2f(0.), vec2f(1.))) * min(1., 1.7 * its.amount) * min(1., (.42 + .95 * seed.z * seed.z) * frame.scale / (.70 * frame.ratio));
  let q = corner * 2. - 1.; let along = vec2f(WAY.x, -WAY.y); let across = vec2f(WAY.y, WAY.x);
  let pixel = its.area.xy + at * its.area.zw + along * q.x * long + across * q.y * size;
  return Between(clip(pixel), q, shows);
}`;
export const FLAKE = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  return vec4f(.97, .985, 1., 1.) * in.shows * smoothstep(1., .15, dot(in.q, in.q)) * .75;
}`;
