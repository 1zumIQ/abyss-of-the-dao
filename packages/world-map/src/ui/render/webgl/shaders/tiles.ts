import { MAPS } from '../../contract';

/** A rectangle of the screen, for a tile, the wanderer or the finished scene. */
export const RECTANGLE = `#version 300 es
layout(location = 0) in vec2 corner;
uniform vec4 area;
out vec2 at;
void main() {
  at = corner;
  gl_Position = vec4(area.xy + corner * area.zw, 0., 1.);
}`;

export const PICTURE = `#version 300 es
precision mediump float;
uniform sampler2D picture;
uniform float opacity;
in vec2 at;
out vec4 color;
void main() { color = texture(picture, at) * opacity; }`;

/**
 * A tile of the painting. Every tile is compressed on its own, so two of them never meet quite evenly:
 * where they overlap one hands over to the other, and towards ground that was not painted this closely
 * the tile fades into the coarser one below. No edge of a tile shows.
 */
export const TILE = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform float opacity;
uniform float overlap;        // on each side, as a share of the tile's own square
uniform int bare;             // a bit for each of the nine squares around it that has no paint of this level
in vec2 at;
out vec4 color;
void main() {
  vec2 spot = at * (1. + 2. * overlap) - overlap;
  float gap = 1.;
  for (int i = 0; i < 9; i++) {
    if ((bare >> i & 1) == 0) continue;
    vec2 square = vec2(i % 3, i / 3) - 1.;
    gap = min(gap, length(max(max(square - spot, spot - square - 1.), 0.)));
  }
  float shown = opacity * smoothstep(0., .12, gap);
  // The shares of the neighbours. Those to the east and the south are drawn later and cover this one, so it gives way by that much less.
  vec2 before = 1. - smoothstep(-overlap, overlap, spot), after = smoothstep(1. - overlap, 1. + overlap, spot), own = 1. - before - after;
  float later = after.y + own.y * after.x;
  color = texture(picture, at) * shown * own.x * own.y / max(1. - shown * later, .001);
}`;

/** Lays one window of the maps over the coarser ones under it, and in alpha how sure they are. */
export const WINDOW = `#version 300 es
precision mediump float;
uniform sampler2D picture;
uniform float opacity;
in vec2 at;
${MAPS.map((map, index) => `layout(location = ${index}) out vec4 ${map};`).join('\n')}
void main() {
  vec2 edge = min(at, 1. - at);
  float sure = smoothstep(0., .06, min(edge.x, edge.y)) * opacity;
  ${MAPS.map((map, index) => `${map} = vec4(texture(picture, vec2(at.x, (at.y + ${index}.) / ${MAPS.length}.)).rgb, sure);`).join('\n  ')}
}`;

/** The star of a place seen from afar, before its painting is large enough to speak for itself. */
export const BEACON = `#version 300 es
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 star;      // where it is in pixels, its size, and its breath from 0 to 1
layout(location = 2) in vec3 tint;
uniform vec2 pixels;
out vec2 at;
flat out vec3 hue;
flat out float size, breath;
void main() {
  at = corner;
  hue = tint;
  size = star.z;
  breath = star.w;
  gl_Position = vec4((star.xy + (corner - .5) * size) / pixels * 2. - 1., 0., 1.);
}`;

export const GLOW = `#version 300 es
precision highp float;
uniform float amount, ratio;
in vec2 at;
flat in vec3 hue;
flat in float size, breath;
out vec4 color;
void main() {
  vec2 q = abs(at - .5) * size / ratio;
  float r = length(q), wide = size / ratio, heart = exp(-r * r / 3.4), full = .5 + .5 * breath;
  // Its rays reach out from under the mark that stands on it, and draw breath with it.
  float rays = exp(-q.x * q.x * 1.3 - q.y / (.19 * wide * full)) + .8 * exp(-q.y * q.y * 1.3 - q.x / (.16 * wide * full)), halo = .60 * full * exp(-r * r / (1.4 * wide)) + .12 * exp(-r / (.13 * wide));
  float light = min(heart + rays * full + halo, 1.) * smoothstep(.5, .25, r / wide) * amount;
  // Its air and its rays have the place's own colour, only deeper, and its heart is almost white. It covers what it outshines, so that it is a star on snow as well.
  color = vec4(mix(pow(hue, vec3(1.8)), vec3(1.), clamp(heart * .85 + rays * .7 * exp(-r / 9.), 0., .9)) * light, light * .85);
}`;
