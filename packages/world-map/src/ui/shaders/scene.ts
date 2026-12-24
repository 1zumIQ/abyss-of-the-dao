import { AIR, MIST } from './air';
import { LIGHT } from './light';
import { MOVEMENT, WIND } from './movement';
import { SAND } from './sand';
import { MAPS } from './tiles';
import { WATER } from './water';

/** What every part of the scene reads: the painting as it lies on the screen, the maps that say what may move in it, and the clock. */
const GROUND = `
uniform sampler2D scene, where, grainMap, front, haze, heaves, ${MAPS.join(', ')};
uniform vec2 pixels;
uniform vec3 camera;          // east, north, 亿里 per pixel
uniform float level, time, ratio, rush;
uniform float alive;          // 0 for a reader who wants nothing to move
in vec2 at;

const vec4 SCROLL = vec4(-5660., -6522., 7140., 12678.);
const vec3 LUMA = vec3(.299, .587, .114);

/** The pixel, its spot on the ground in 亿里, and the spot of the painting it shows, which is another where something painted moves. */
vec2 px, ground, here;
/** Where water, fire and mist may move, as far as it can be told from afar. */
vec3 there;
/** How far the maps of a closer window are loaded here. */
float known;
/** How far this is the immortal realm, the wall of heaven, and lava or fire. */
float heaven, wall, hot;
/** Which way the wind blows here, 1 east or -1 west, and how much of it is left where the two meet. */
float wind, calmed;

vec3 paint(vec2 offset) { return textureLod(scene, here + offset / pixels, 0.).rgb; }
/** 0 where a displaced sample would leave the frame, beyond which nothing is painted. */
float within(vec2 offset) {
  vec2 q = here + offset / pixels, edge = min(q, 1. - q);
  return smoothstep(0., .02, min(edge.x, edge.y));
}
/** How far something solid stands at a spot, before water, mist and spray: an eave, a chain, a post, a boat. It is outlined to the pixel, the maps are not. */
float stands(vec2 offset) { return texture(front, here + offset / pixels).r; }

float windOver(vec2 ground);
/** Tells where a pixel lies, which spot of the painting it shows and what is known of it. */
void locate(vec2 spot) {
  here = spot;
  there = texture(where, (ground - SCROLL.xw) / (SCROLL.zy - SCROLL.xw)).rgb;
  known = texture(motion, here).a;
  heaven = smoothstep(6350., 7050., ground.y);
  wind = sign(windOver(ground));
  calmed = smoothstep(0., 1., abs(windOver(ground)));
}

/** Noise fixed to the ground whose grain stays the same size on screen at every zoom. */
vec4 grain(vec2 ground, float size, vec2 drift) {
  float k = .08 * exp2(floor(level)) / (size * ratio);
  return mix(texture(grainMap, ground * k + drift), texture(grainMap, ground * k * 2. + drift), fract(level));
}
/** The light a moving surface throws back has its own colour, be it a lake, golden sand, the blood sea or the yellow river. */
vec3 gleam(vec3 c) { return mix(c / max(max(c.r, c.g), max(c.b, .05)), vec3(1.), .28); }
`;

/**
 * The mist alone, weighed by how much of it hangs at a spot and freed of all that stands in it: so it may drift, and lend
 * its colour, without anything solid coming along; and how it heaves. A pixel stands for sixteen of the scene.
 */
export const HAZE = `#version 300 es
precision highp float;
${GROUND}${WIND}${MIST}
layout(location = 0) out vec4 mist;
layout(location = 1) out vec4 heave;
void main() {
  px = at * pixels;
  ground = camera.xy + (px - .5 * pixels) * camera.z;
  locate(at);
  vec3 around = textureLod(scene, here, 4.).rgb;
  vec4 free = vec4(0.);
  for (int i = 0; i < 4; i++) {
    vec2 spot = vec2(i & 1, i >> 1) * 2. - 1.;
    vec3 c = paint(spot);
    // Mist is soft: what stands out from its surroundings is a blade or a branch in it.
    free += vec4(c, 1.) * (1. - stands(spot)) * (1. - smoothstep(.06, .14, distance(c, around))) * .25;
  }
  mist = free * misty(4.);
  heave = heaving() * .5 + .5;
}`;

/**
 * Brings the painted scene to life without painting over it. Close up, the maps of a window say
 * spot by spot how the paint runs, where water lies open and what else is alive; from afar, where
 * they are not loaded, `where` says which ground may move and the paint's own colour picks the pixels.
 */
export const SCENE = `#version 300 es
precision highp float;
${GROUND}${MOVEMENT}${WATER}${MIST}${AIR}${SAND}${LIGHT}
out vec4 color;
void main() {
  px = at * pixels;
  ground = camera.xy + (px - .5 * pixels) * camera.z;
  locate(at - bent() / pixels);
  float far = distance(ground, vec2(740., -122.));
  wall = smoothstep(5150., 5500., far) * (1. - smoothstep(6250., 6650., far)) * (1. - heaven);
  vec3 c = rolling();
  hot = smoothstep(.20, .52, c.r - c.b) * smoothstep(.40, .82, c.r);
  c = rustle(c);

  vec4 m = flowing(vec2(0.));
  c = streams(c, m);
  c = wallOfHeaven(c);
  c = openWater(c, m);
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
  float rim = min(min(ground.x - SCROLL.x, SCROLL.z - ground.x), min(ground.y - SCROLL.y, (SCROLL.w - ground.y) * 9.));
  c = mix(vec3(.026, .045, .078), c, smoothstep(0., 620., rim));
  vec2 v = at - .5;
  c *= 1. - .30 * dot(v, v);
  c += (fract(sin(dot(px, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  color = vec4(c, 1.);
}`;
