import { WALL } from '../../art/scroll';
import { FELT } from '../../life/deer';
import { AIR, MIST } from './air';
import { LIGHT } from './light';
import { MOVEMENT, WIND } from './movement';
import { SAND } from './sand';
import { EDGES, float, GEOGRAPHY, LUMA, vector } from './numbers';
import { WATER } from './water';

/** One triangle that reaches beyond the canvas on two sides, so that no seam of two makes the same pixels twice. */
export const WHOLE = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between { return Between(clip(corner * frame.pixels), corner); }
`;

/** What every part of the scene knows of its pixel. */
const GROUND = `
${LUMA}
${EDGES}
${GEOGRAPHY}
/** Where the pixel is on the canvas, as a share of it. */
var<private> at: vec2f;
/** The pixel, its spot on the ground in 亿里, and the spot of the painting it shows, which is another where something painted moves. */
var<private> px: vec2f; var<private> ground: vec2f; var<private> here: vec2f;
/** Where water, fire and mist may move, as far as it can be told from afar. */
var<private> there: vec3f;
/** What the maps of the windows hold at that spot, which many parts of the scene ask for, and how far something solid stands there. */
var<private> moving: vec4f; var<private> hung: vec4f; var<private> living: vec4f; var<private> stood: f32;
/** How far the maps of a closer window are loaded here. */
var<private> known: f32;
/** How far this is the immortal realm, the wall of heaven, and lava or fire. */
var<private> heaven: f32; var<private> wall: f32; var<private> hot: f32;
/** Which way the wind blows here, 1 east or -1 west, and how much of it is left where the two meet. */
var<private> wind: f32; var<private> calmed: f32;
/** How many frames may go by until something that the pixel shows could look another, however still it lies now: many where nothing goes with the time. All of these are powers of two. */
var<private> waits: u32 = 64u;
const SLOWLY = 32u; const SUDDENLY = 8u;
fn stir(frames: u32) { waits = min(waits, frames); }

/** The level at which a picture is as fine as the canvas, where two neighbouring pixels lie so much of its width apart. The driver cannot tell where pixels are worked out one by one. */
fn levelOf(picture: texture_2d<f32>, apart: f32) -> f32 { return log2(apart * f32(textureDimensions(picture).x)); }
fn paint(offset: vec2f) -> vec3f { return textureSampleLevel(scene, clamped, here + offset / frame.pixels, 0.).rgb; }
/** 0 where a displaced sample would leave the frame, beyond which nothing is painted. */
fn within(offset: vec2f) -> f32 {
  let q = here + offset / frame.pixels; let edge = min(q, 1. - q);
  return smoothstep(0., .02, min(edge.x, edge.y));
}
/** How far something solid stands at a spot, before water, mist and spray: an eave, a chain, a post, a boat. It is outlined to the pixel, the maps are not. */
fn stands(offset: vec2f) -> f32 { return textureSampleLevel(front, clamped, here + offset / frame.pixels, 0.).r; }
/** Tells where a pixel lies, which spot of the painting it shows and what is known of it. */
fn locate(spot: vec2f) {
  here = spot;
  let whole = SCROLL.zy - SCROLL.xw;
  there = textureSampleLevel(regions, clamped, (ground - SCROLL.xw) / whole, levelOf(regions, frame.camera.z / whole.x)).rgb;
  moving = textureSampleLevel(motion, clamped, here, 0.);
  hung = textureSampleLevel(air, clamped, here, 0.);
  stood = stands(vec2f(0.));
  known = moving.a;
  heaven = smoothstep(6350., 7050., ground.y);
  wind = sign(windOver(ground));
  calmed = smoothstep(0., 1., abs(windOver(ground)));
}

/** Repeats per 亿里 of noise that is so many CSS pixels wide at a level. The next level repeats twice as often. */
fn repeatsAt(level: f32, size: f32) -> f32 { return COARSEST * exp2(floor(level)) / (size * frame.ratio); }
fn patternScale(size: f32) -> f32 { return repeatsAt(frame.patternLevel, size); }
/**
 * Noise on the ground, as fine as it is at a level. What has grain takes 'frame.patternLevel' and shrinks with the ground. What is broad, a front of wind or the
 * light in the wall of heaven, takes 'frame.level' and is as broad on screen at every zoom: shrunk, it would lie side by side like tiles, for all noise repeats.
 */
fn noiseAt(level: f32, ground: vec2f, stretch: vec2f, size: f32, drift: vec2f) -> vec4f {
  let k = repeatsAt(level, size); let q = ground * stretch * k; let fine = levelOf(grainMap, frame.camera.z * k * max(stretch.x, stretch.y));
  return mix(textureSampleLevel(grainMap, tiled, q + drift, fine), textureSampleLevel(grainMap, tiled, q * 2. + drift, fine + 1.), fract(level));
}
/** The grain of the ground. A pattern may be stretched, by which it gets finer. */
fn grainOver(ground: vec2f, stretch: vec2f, size: f32, drift: vec2f) -> vec4f { return noiseAt(frame.patternLevel, ground, stretch, size, drift); }
fn grain(ground: vec2f, size: f32, drift: vec2f) -> vec4f { return grainOver(ground, vec2f(1.), size, drift); }
/** The light a moving surface throws back has its own colour, be it a lake, golden sand, the blood sea or the yellow river. */
fn gleam(c: vec3f) -> vec3f { return mix(c / max(max(c.r, c.g), max(c.b, .05)), vec3f(1.), .28); }`;

/**
 * The mist alone, weighed by how much of it hangs at a spot and freed of all that stands in it: so it may drift, and lend
 * its colour, without anything solid coming along; and how it heaves. A pixel stands for sixteen of the scene.
 */
export const HAZE = `
${GROUND}
${WIND}
${MIST}
struct Mist { @location(0) haze: vec4f, @location(1) heaves: vec4f }
fn mistAt(spot: vec2f) -> Mist {
  at = spot;
  px = at * frame.pixels;
  ground = frame.camera.xy + (px - .5 * frame.pixels) * frame.camera.z;
  locate(at);
  let around = textureSampleLevel(scene, clamped, here, 4.).rgb;
  var free = vec4f(0.);
  for (var i = 0; i < 4; i++) {
    let spot = vec2f(f32(i & 1), f32(i >> 1)) * 2. - 1.;
    let c = paint(spot);
    // Mist is soft: what stands out from its surroundings is a blade or a branch in it.
    free += vec4f(c, 1.) * (1. - stands(spot)) * (1. - smoothstep(.06, .14, distance(c, around))) * .25;
  }
  // How cloudy it is tells which way it heaves, so that comes first.
  let haze = free * misty(4.);
  return Mist(haze, heaving() * .5 + .5);
}`;
export const MISTS = `
${HAZE}
@fragment fn fragment(in: Between) -> Mist { return mistAt(in.at); }
`;

/**
 * Brings the painted scene to life without painting over it. Close up, the maps of a window say
 * spot by spot how the paint runs, where water lies open and what else is alive; from afar, where
 * they are not loaded, `regions` says which ground may move and the paint's own colour picks the pixels.
 */
export const SCENERY = `
${[GROUND, MOVEMENT, WATER, MIST, AIR, SAND, LIGHT].join('\n')}
fn scenery(spot: vec2f) -> vec3f {
  at = spot;
  px = at * frame.pixels;
  ground = frame.camera.xy + (px - .5 * frame.pixels) * frame.camera.z;
  locate(at - (bent() + risen()) / frame.pixels);
  living = textureSampleLevel(things, clamped, here, 0.);
  let far = distance(ground, MIDDLE);
  wall = smoothstep(${float(WALL)}, 5500., far) * (1. - smoothstep(6250., 6650., far)) * (1. - heaven);
  var c = rolling();
  hot = smoothstep(.20, .52, c.r - c.b) * smoothstep(.40, .82, c.r);
  c = rustle(c);

  let m = course(moving);
  c = streams(c, m);
  c = wallOfHeaven(c);
  c = openWater(c, m);
  c = breakers(c, m);
  c = spray(c);
  c = drySand(c);
  c = embers(c);
  c = placeLights(c);
  c = flashes(c);
  c = spread(c);
  c = veils(c);
  c = aurora(c);
  c = clouds(c);

  // The scroll fades into the dark at its edges.
  let rim = min(min(ground.x - SCROLL.x, SCROLL.z - ground.x), min(ground.y - SCROLL.y, (SCROLL.w - ground.y) * 9.));
  c = mix(vec3f(.026, .045, .078), c, smoothstep(0., 620., rim));
  // Around a beast that rises it grows dark, and the land loses some of its colour.
  let dusk = frame.dusk * smoothstep(${float(FELT.none)}, ${float(FELT.full)}, distance(ground, ${vector(...FELT.at)}));
  c = mix(c, mix(vec3f((c.r + c.g + c.b) / 3.), c, .84) * vec3f(.77, .82, .865), dusk);
  c *= edged(at);
  return c + (fract(sin(dot(px, vec2f(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
}`;
export const SCENE = `
${SCENERY}
@fragment fn fragment(in: Between) -> @location(0) vec4f { return vec4f(scenery(in.at), 1.); }
`;
