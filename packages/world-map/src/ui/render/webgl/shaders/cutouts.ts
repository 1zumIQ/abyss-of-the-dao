import { LAYER, MANNER, MAPS } from '../../contract';
import { WIND } from './movement';
import { constants, LUMA } from './numbers';

/**
 * A piece cut out of the painting, on a mesh fine enough to bend. It turns about its hinge, the more
 * the nearer to its free end where wings and cloth give way; everything is measured from where it was painted.
 */
export const PIECE = `#version 300 es
precision highp float;
layout(location = 0) in vec2 corner;    // over the piece, from its north-west corner
layout(location = 1) in vec4 sheet;     // its picture: corner and size, in pixels of the sheet
layout(location = 2) in vec4 lies;      // where it was painted: north-west corner and size, in pixels
layout(location = 3) in vec4 held;      // the hinge, and the way from there to the free end
layout(location = 4) in vec4 pose;      // how far it has moved, its tilt, and how flat the plane lies in which it turns
layout(location = 5) in vec4 give;      // turn of the root and of the tip, how far waves blow it about and where they are
layout(location = 6) in vec4 spot;      // the hinge on the ground in 亿里, the layer, and how plain it shows
layout(location = 7) in vec4 more;      // its manner, how wide it looks, how far its middle rises in pixels, and the length of a wave in radians
uniform vec2 pixels;
uniform vec3 window;                    // the window it was painted in: north-west corner and size, in pixels
uniform float time, halo;               // how many pixels of the sheet a boat and the water it left are drawn beyond their pictures
uniform sampler2D picture, grainMap;
out vec2 at, over, painted;
out float light, high;                  // high: how far above the line of a hull, in lengths from the hinge to the free end
flat out vec4 frame;
flat out float layer, shown;
${constants(LAYER)}
/** A chain is held at its hinge and only stretches; a bird has a free end on either side; what hangs swings with the wind. */
${constants(MANNER)}
${WIND}
void main() {
  layer = spot.z;
  shown = spot.w;
  light = 1.;
  frame = sheet;
  over = corner + (corner - .5) * 2. * (layer == WATER || layer == BOAT ? halo : 0.) / sheet.zw;
  at = (sheet.xy + over * sheet.zw) / vec2(textureSize(picture, 0));
  vec2 p = vec2(lies.x + over.x * lies.z, lies.y - over.y * lies.w);
  painted = vec2(p.x - window.x, window.y - p.y) / window.z;
  p -= held.xy;
  float reach = length(held.zw);
  vec2 along = held.zw / reach, across = vec2(-along.y, along.x);
  vec2 q = vec2(dot(p, along), dot(p, across) / pose.w);
  high = (q.y - .17 * q.x) / reach;           // all boats are painted from the same side, their sterns a little higher
  float share = q.x / reach, side = more.x == WINGS ? sign(share) : 1.;
  float turn = pose.z * (more.x == SWINGS ? .3 + .7 * gust(spot.xy) : 1.) + side * smoothstep(0., .22, share * side) * mix(give.x, give.y, clamp(share * side, 0., 1.));
  // The flank of a sleeper rises; its feet, its head and its tail do not.
  q.x = q.x * more.y + more.z * smoothstep(0., .8, share) * exp(-q.y * q.y / (1.4 * reach * reach));
  q = vec2(q.x * cos(turn) - q.y * sin(turn), q.x * sin(turn) + q.y * cos(turn));
  if (give.z > 0. && share > 0.) {
    // Waves run from where the cloth is held to its free end, and the folds that face the sky catch the light.
    float wind = .3 + .7 * gust(spot.xy), wave = give.w - share * more.w;
    q.y += reach * .024 * give.z * wind * share * (sin(wave) + .35 * sin(wave * 1.73 + 1.));
    light += .2 * min(give.z, 1.) * wind * smoothstep(0., .5, share) * cos(wave - .6);
  }
  p = held.xy + pose.xy * (more.x == STRETCHES ? clamp(share, 0., 1.) : 1.) + along * q.x + across * q.y * pose.w;
  gl_Position = vec4(p / pixels * 2. - 1., 0., 1.);
}`;

export const PAINT = `#version 300 es
precision mediump float;
uniform sampler2D picture;
uniform float opacity;
in vec2 at;
in float light;
flat in float shown;
out vec4 color;
void main() {
  color = texture(picture, at) * opacity * shown;
  color.rgb *= light;
}`;

/** The outline of a piece that is solid. What a boat mirrors in the water is thinner than the boat and stays part of the water, and mist laps at the foot of an isle. */
export const OUTLINE = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform float opacity;
in vec2 at, over;
in float high;
flat in float layer;
out vec4 color;
${constants(LAYER)}
void main() {
  // An isle stands in the mist with its foot. The glow round the lamps of a boat belongs to it, and their mirrored light below its hull to the water.
  float a = texture(picture, at).a, firm = layer == BOAT ? smoothstep(.10, .34, a) : smoothstep(.62, .85, a);
  float bare = layer == ISLE ? smoothstep(1., .62, over.y) : layer == BOAT ? smoothstep(-.34, -.22, high) : 1.;
  color = vec4(opacity * firm * bare);
}`;

/**
 * The same piece in the maps. Its paint holds still, so that neither water nor mist bends it, and what is alive on it,
 * lamps and leaves, comes along from where it was painted. Where a boat was painted there is open water without its lamps.
 */
export const STILL = `#version 300 es
precision highp float;
uniform sampler2D picture, home;        // the piece, and the maps of the window it was painted in
uniform float opacity, halo, awake;     // awake: how far those maps have come in
in vec2 over, painted;
flat in vec4 frame;
flat in float layer;
${MAPS.map((map, index) => `layout(location = ${index}) out vec4 ${map};`).join('\n')}
${LUMA}
${constants(LAYER)}
void main() {
  vec2 size = vec2(textureSize(picture, 0)), at = (frame.xy + clamp(over, 0., 1.) * frame.zw) / size;
  // The maps are coarser than the sheet, so the pole of a lamp is looked for in the sheet's own pixels, or water would bend it.
  // The water goes on under a boat: its outline alone holds the ripples off.
  float a = 0., far = max(2.4, .5 * fwidth(over.x) * frame.z);
  for (int i = 0; i < 9; i++) a = max(a, textureLod(picture, at + vec2(i % 3 - 1, i / 3 - 1) * far / size, 0.).a);
  vec2 out_ = max(abs(over - .5) - .5, 0.) * frame.zw;
  float inside = step(length(out_), 0.), sure = opacity * inside * (layer == WATER ? a : layer == RUNS ? 0. : layer == GHOST ? smoothstep(.1, .4, a) : smoothstep(.62, .85, a));
  motion = vec4(128. / 255., 128. / 255., layer == WATER ? 0. : .5, layer == BEHIND || layer == BOAT ? 0. : sure);
  vec4 own = texture(picture, at);
  // Mist hangs right up to the piece: any margin would show as a bare rim around it. It laps at the foot of an isle.
  air = vec4(0., 0., 0., layer == BEHIND || layer == RUNS ? 0. : opacity * inside * own.a * (layer == ISLE ? smoothstep(1., .62, over.y) : 1.));
  // The light of a lamp reaches a little beyond the boat that carries it.
  float lit = opacity * smoothstep(.02, .3, textureLod(picture, at, 4.).a) * (1. - smoothstep(0., halo, length(out_)));
  // The sky between branches was cut out with them: it is pale without the warmth of a blossom, and no leaf that a gust could turn.
  vec3 hue = own.rgb / max(own.a, .01);
  float leaf = max(smoothstep(.06, .14, hue.r - hue.b), smoothstep(.62, .46, dot(hue, LUMA)));
  things = vec4(layer == GROUND || layer == WATER || layer == BEHIND ? vec3(0.) : textureLod(home, vec2(painted.x, (painted.y + ${MAPS.indexOf('things')}.) / ${MAPS.length}.), 0.).rgb * vec3(leaf, 1., 1.) * awake, layer == WATER || layer == BOAT ? lit : sure);
}`;

/** A stretch of a wheel between two of its rings. */
export const RING = `#version 300 es
precision highp float;
layout(location = 0) in vec2 corner;    // round the wheel from the east, and from the inner ring to the outer one
layout(location = 1) in vec4 inner;     // middle and half axes in pixels
layout(location = 2) in vec4 outer;
layout(location = 3) in vec4 turn;      // tilt of either ring, and the rows of the band that lie on them
uniform vec2 pixels;
out vec2 at;                            // how far round from the east, and the row of the band
vec2 on(vec4 ring, float tilt, float angle) {
  vec2 p = ring.zw * vec2(cos(angle - tilt), sin(angle - tilt));
  return ring.xy + vec2(p.x * cos(tilt) - p.y * sin(tilt), p.x * sin(tilt) + p.y * cos(tilt));
}
void main() {
  float angle = corner.x * 6.283185;
  at = vec2(corner.x, mix(turn.z, turn.w, corner.y));
  gl_Position = vec4(mix(on(inner, turn.x, angle), on(outer, turn.y, angle), corner.y) / pixels * 2. - 1., 0., 1.);
}`;

export const BAND = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform float opacity;
uniform vec4 band, veil;                // the paint of the wheel and what lies over it: corner and size in pixels of the sheet
uniform float turned;                   // turns the wheel has made
in vec2 at;
out vec4 color;
void main() {
  // The band closes on itself: its two ends are painted a few pixels past each other, and how fast it runs is measured before it wraps.
  vec2 size = vec2(textureSize(picture, 0)), run = at * vec2(band.z, 1.);
  vec4 c = textureGrad(picture, (band.xy + vec2(fract(at.x - turned) * band.z, at.y)) / size, dFdx(run) / size, dFdy(run) / size);
  vec4 v = textureLod(picture, (veil.xy + vec2(at.x, at.y / band.w) * veil.zw) / size, 0.);
  color = vec4(c.rgb * (1. - v.a) + v.rgb * c.a, c.a) * opacity;
}`;
