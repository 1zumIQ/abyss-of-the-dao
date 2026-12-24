import type { Motes } from './living';
import { OPEN } from './living-shaders';

/**
 * How a mote flies. Its whole flight follows from its seed and the time. Weather fills
 * the screen; a place's own motes stay around it. Gusts move all of them together, and
 * each sways in its own way as well.
 */
const FLIGHT = `#version 300 es
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 seed;
uniform vec2 pixels, pan, speed;
uniform vec3 around;          // middle and radius in pixels; a radius of 0 is the whole screen
uniform float time, ratio, size, sway, amount, spin;
/** Where a mote is at a time, in pixels, and how much of it shows. */
vec3 flight(float t) {
  float near = .35 + .65 * seed.z, gust = sin(t * .43 + seed.y * 2.) + .6 * sin(t * .97 + seed.x * 3.) + .35 * sin(t * 1.9 + seed.w * 6.);
  if (around.z <= 0.) {
    // Each goes its own way, a little steeper or flatter than the others.
    vec2 own_ = speed + abs(speed.x) * vec2(seed.w - .5, (seed.x - .5) * .5) * .7;
    vec2 p = seed.xy * pixels + (own_ * ratio * t + pan) * near + sway * ratio * vec2(sin(t * (.4 + seed.w) + seed.x * 40.) + gust * .4, gust * .15);
    return vec3(mod(p, pixels + 160.) - 80., near * (.55 + .45 * sin(t * (.6 + seed.y * 1.8) + seed.w * 40.)));
  }
  if (spin != 0.) {
    // They circle the place, some high and some low, dimmer on the far side of the round, and with a speed upward they wind up.
    float a = seed.x * 6.2832 + spin * t * (.6 + .7 * seed.w), r = .30 + .62 * sqrt(seed.y), high = fract(seed.z + t * speed.y * .1);
    vec2 p = vec2(cos(a) * r, sin(a) * r * .42 + (high - .5) * mix(.7, 1.8, step(.001, speed.y))) + sway * vec2(sin(t * .7 + seed.y * 40.), cos(t * .9 + seed.x * 40.)) * .05;
    // Those that wind upward come and go at the ends of their way.
    return vec3(around.xy + p * around.z, (.62 - .38 * sin(a)) * mix(1., sin(3.1416 * high), step(.001, speed.y)));
  }
  float life = fract(seed.w + t * (.05 + .06 * seed.z));
  vec2 p = (seed.xy * 2. - 1.) * vec2(.95, .72) + speed * (life - .5) * near;
  p += sway * .10 * vec2(sin(6.283 * (life * 1.4 + seed.x)) + gust * .55, cos(6.283 * (life + seed.y)));
  return vec3(around.xy + p * around.z, sin(3.1416 * life) * smoothstep(1.2, .55, length(p)));
}
`;

/** The shader that draws each shape, and the number it knows it by: sparks are drawn out along their way, sheets tumble. */
export const SHAPES = {
  glow: ['spark', 0], snow: ['spark', 1], ember: ['spark', 2], star: ['spark', 3], wisp: ['spark', 4], sand: ['spark', 5],
  petal: ['sheet', 0], leaf: ['sheet', 1], paper: ['sheet', 2],
} as const satisfies Record<Motes['shape'], readonly ['spark' | 'sheet', number]>;

/** A spot of light or a grain, drawn out along the way it flies. */
export const SPARKS = `${FLIGHT}
uniform float drawn;          // seconds of its way that it draws out
out vec2 at;
out vec2 trace;               // pixels behind its head, and to the side
out float shine;
flat out vec4 own;            // three of its numbers, and half its width in pixels
flat out float run;           // pixels of its way that it draws out
void main() {
  vec3 p = flight(time);
  vec2 way = p.xy - flight(time - drawn).xy;
  // Weather that leaves the screen on one side comes in on the other, which is no flight across it.
  run = length(way) > 200. * ratio ? 0. : length(way);
  vec2 along = run > .01 ? way / run : vec2(1., 0.);
  float broad = max(1.2, size * ratio * (.35 + .65 * seed.z) * .5) + 1.;
  at = corner * 2. - 1.;
  trace = vec2(run * .5 - at.x * (broad + run * .5), at.y * broad);
  shine = p.z * amount;
  own = vec4(seed.xzw, broad);
  gl_Position = vec4((p.xy + vec2(-along.y, along.x) * trace.y - along * trace.x) / pixels * 2. - 1., 0., 1.);
}`;

export const SPARK = `#version 300 es
precision highp float;
uniform sampler2D grain, painting;
uniform vec2 pixels;
uniform vec3 hue, second;
uniform float time, solid, soft;
uniform highp int shape;
in vec2 at;
in vec2 trace;
in float shine;
flat in vec4 own;
flat in float run;
out vec4 color;
${OPEN}
void main() {
  float r = length(at), a = 0.;
  vec3 c = hue;
  if (shape == ${SHAPES.glow[1]}) {
    a = (pow(max(0., 1. - r), 2.4) + .8 * smoothstep(.30, .0, r)) * (.7 + .3 * sin(time * (1.1 + own.x * 2.) + own.z * 40.));
    c = mix(hue, vec3(1.), .55 * smoothstep(.35, 0., r));
  } else if (shape == ${SHAPES.snow[1]}) {
    a = smoothstep(1., mix(.45, 0., max(soft, own.y * .5)), r) * mix(1., .45, soft);
  } else if (shape == ${SHAPES.ember[1]}) {
    // It cools from its head to the end of its streak, and gutters.
    float beat = .4 + .6 * texture(grain, vec2(time * .9 + own.z * 7., own.x)).r, back = clamp(trace.x / max(run, 1.), 0., 1.);
    float d = length(vec2(min(trace.x, 0.), trace.y)) / own.w, thin = mix(.5, .16, back);
    a = exp(-d * d / (thin * thin)) * (1. - back) * (1. - back) * 1.4 + exp(-dot(trace, trace) / (own.w * own.w) * 3.) * .5;
    a *= beat * 1.3 * smoothstep(1., .7, abs(at.y));
    c = mix(second, mix(hue, vec3(1., .94, .78), .6 * exp(-d * d * 14.) * (1. - back)), clamp((1.1 - back) * beat * 1.5, 0., 1.));
  } else if (shape == ${SHAPES.star[1]}) {
    float beat = pow(.5 + .5 * sin(time * (.8 + own.x * 1.9) + own.z * 50.), 3.);
    vec2 q = abs(at);
    a = exp(-r * r * 40.) * 1.3 + (exp(-q.y * q.y * own.w * own.w * .9 - q.x * 3.5) + exp(-q.x * q.x * own.w * own.w * .9 - q.y * 3.5)) * .7 * beat * smoothstep(1., .5, r);
    a *= .25 + beat;
    c = mix(hue, vec3(1.), exp(-r * 8.) * .7);
  } else if (shape == ${SHAPES.wisp[1]}) {
    // A will-o'-the-wisp: a small soft flame whose tip bends and wavers as it drifts.
    float h = at.y * .5 + .5, t = time * (.8 + .5 * own.x) + own.z * 40.;
    vec4 n = texture(grain, vec2(own.z + t * .05, h * .28 - t * .17));
    float x = at.x + ((n.r - .5) * 1.5 + .4 * sin(t * .8)) * h * h, broad = .07 + .20 * smoothstep(.75, .15, h);
    float body = exp(-x * x / (broad * broad) * 1.3) * smoothstep(.04, .24, h) * smoothstep(1., .3, h + (n.g - .5) * .5), core = exp(-(x * x * 60. + (h - .28) * (h - .28) * 110.));
    a = (body * .75 + core * 1.1 + exp(-r * r * 4.) * .22 * smoothstep(1., .6, r)) * (.7 + .5 * n.b);
    c = mix(hue, vec3(1.), .65 * core);
    // The small ones are far away, and what stands there hides them.
    a *= open(own.y);
  } else {
    // Sand flies over the dunes, and is lost before dark rock.
    a = exp(-at.y * at.y * 5.) * smoothstep(1., .0, abs(at.x)) * .8 * smoothstep(.22, .52, textureLod(painting, gl_FragCoord.xy / pixels, 5.).r);
  }
  a = min(a * shine, 1.);
  color = vec4(c * a, a * max(solid, max(c.r, max(c.g, c.b)) * .85));
}`;

/** Petals, leaves and paper slips: a small bent sheet that tumbles in space. */
export const SHEETS = `${FLIGHT}
uniform highp int shape;
out vec2 at;
out float shine;
out vec2 light;               // how squarely it meets the light, and which side it shows
void main() {
  vec3 p = flight(time);
  bool paper = shape == ${SHAPES.paper[1]};
  float own = seed.x * 6.283, beat = time * (.7 + seed.y * .9), cup = paper ? .10 : .38;
  at = corner * 2. - 1.;
  // It rolls about its length, swings like a falling leaf, and slowly turns about.
  float roll = beat * (paper ? .9 : 1.7) + own * 3., pitch = sin(beat * 1.1 + own) * .9 + .4, yaw = time * (seed.w - .5) * 1.2 + own + spin * time;
  float wave = at.y * 2.4 + beat * 2.;
  vec3 s = vec3(at.x * (paper ? .42 : .80), at.y, cup * at.x * at.x - (paper ? .16 * sin(wave) : .30 * at.y * at.y));
  vec3 n = normalize(vec3(-2. * cup * at.x, paper ? .38 * cos(wave) : .60 * at.y, 1.));
  mat3 turn = mat3(cos(yaw), sin(yaw), 0., -sin(yaw), cos(yaw), 0., 0., 0., 1.)
    * mat3(1., 0., 0., 0., cos(pitch), sin(pitch), 0., -sin(pitch), cos(pitch))
    * mat3(cos(roll), 0., -sin(roll), 0., 1., 0., sin(roll), 0., cos(roll));
  n = turn * n;
  light = vec2(dot(n * sign(n.z), normalize(vec3(-.45, .65, .6))), n.z);
  shine = p.z * amount;
  gl_Position = vec4((p.xy + (turn * s).xy * size * ratio * (.45 + .55 * seed.z) * .5) / pixels * 2. - 1., 0., 1.);
}`;

export const SHEET = `#version 300 es
precision highp float;
uniform vec3 hue, second;
uniform float solid, soft;
uniform highp int shape;
in vec2 at;
in float shine;
in vec2 light;
out vec4 color;
void main() {
  float v = at.y * .5 + .5, u = abs(at.x), inside;
  vec3 c, under = second;
  if (shape == ${SHAPES.petal[1]}) {
    // Narrow where it grew, broad and notched at its tip, and deeper in colour towards its root.
    inside = min(.95 * pow(max(sin(3.1416 * pow(v, .72)), 0.), .5) - u, .92 + .07 * smoothstep(0., .4, u) - v);
    c = mix(second, hue, smoothstep(.05, .75, v + u * .15)) * (1. - .07 * smoothstep(.4, 1., sin(at.x / (.25 + v) * 11.)) * smoothstep(.9, .3, v));
  } else if (shape == ${SHAPES.leaf[1]}) {
    inside = .62 * pow(max(sin(3.1416 * v), 0.), .85) - u;
    c = mix(hue, second, .5 * smoothstep(.06, .0, u) + .22 * smoothstep(.55, 1., sin((v * 1.4 - u * .8) * 26.)));
  } else {
    // Strokes of cinnabar that say nothing.
    float ink = smoothstep(.10, .03, abs(at.x - .32 * sin(at.y * 7.) * (1. - at.y * at.y))) * step(abs(at.y), .74) + smoothstep(.05, .015, abs(abs(at.y) - .82)) * step(u, .62);
    inside = min(1. - u, 1. - abs(at.y)) * .5;
    c = mix(hue, second, .75 * min(ink, 1.));
    under = c * .6;
  }
  float blur = max(fwidth(inside), .001) * 1.1 + soft * .55;
  // Thin things let light through, so their shaded side only deepens.
  c = light.y > 0. ? mix(c, vec3(1.), .16) : mix(c, under, .30);
  c *= .74 + .42 * clamp(light.x, 0., 1.) + .10 * pow(clamp(light.x, 0., 1.), 8.);
  // Where it bends out of sight its edge would be ragged, so it thins there.
  float a = smoothstep(-blur * .3, blur, inside) * mix(1., .55, soft) * min(shine * 1.5, 1.) * solid * smoothstep(0., .16, abs(light.y));
  color = vec4(min(c, 1.) * a, a);
}`;

/** Cranes on their round: where the joints of a bird's wings are on screen, from the way it heads and the beat of its wings. */
export const BIRDS = `#version 300 es
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 seed;
uniform vec2 pixels;
uniform vec3 around;          // middle and radius of their round in pixels
uniform float time, squash, turn, way, size;
out vec2 p;
flat out vec4 left, right;    // the inner and the outer half of each wing
flat out vec3 ahead;          // the way it heads, and half its span in pixels
flat out float near;          // 0 on the far side of the round, where peaks and roofs hide it, 1 on the near side
void main() {
  float a = (turn + (seed.x - .5) * .09) * 6.2832;
  near = .5 - .5 * sin(a);
  float span = size * (.8 + .4 * seed.z) * (.74 + .26 * near) * .5;
  vec2 q = around.xy + vec2(cos(a), sin(a) * squash) * around.z * (1. + (seed.y - .5) * .28);
  q += vec2(sin(time * .31 + seed.w * 9.), cos(time * .43 + seed.x * 9.)) * span * .8 + vec2(0., (seed.w - .5) * span * 5.);
  vec2 g = vec2(-sin(a), cos(a)) * way, flat_ = vec2(1., .5), up = vec2(0., .87), aside = vec2(g.y, -g.x) * flat_;
  // They beat for a while and glide for a while, banking into the turn.
  float beat = time * (5.2 + seed.y) + seed.x * 30., glide = smoothstep(-.2, .5, sin(time * .37 + seed.z * 20.)), bank = .22 * way;
  float inner = mix(.62 * sin(beat), .10, glide), outer = mix(.75 * sin(beat - .8), -.06, glide);
  right = vec4(aside * cos(inner - bank) + up * sin(inner - bank), aside * cos(outer - bank) + up * sin(outer - bank));
  left = vec4(-aside * cos(inner + bank) + up * sin(inner + bank), -aside * cos(outer + bank) + up * sin(outer + bank));
  ahead = vec3(g * flat_, span);
  p = (corner * 2. - 1.) * 1.15;
  gl_Position = vec4((q + p * span) / pixels * 2. - 1., 0., 1.);
}`;

export const BIRD = `#version 300 es
precision highp float;
uniform vec2 pixels;
uniform vec3 hue;
uniform float amount;
in vec2 p;
flat in vec4 left, right;
flat in vec3 ahead;
flat in float near;
out vec4 color;
${OPEN}
/** How far inside a tapering limb the point is. */
float limb(vec2 from, vec2 to, float r0, float r1) {
  vec2 q = p - from, d = to - from;
  float t = clamp(dot(q, d) / dot(d, d), 0., 1.);
  return mix(r0, r1, t) - length(q - d * t);
}
/** How far inside half a wing the point is, and where along it, from the joint it starts at and its edges at both ends. */
vec2 wing(vec2 from, vec2 run, vec2 lead, vec2 trail) {
  vec2 f = ahead.xy, q = p - from;
  float whole = f.x * run.y - f.y * run.x;
  whole = abs(whole) < .03 ? .03 : whole;
  float along = (f.x * q.y - f.y * q.x) / whole, fore = (q.x * run.y - q.y * run.x) / whole;
  float inside = min(mix(lead.x, lead.y, along) - fore, fore + mix(trail.x, trail.y, along * along));
  return vec2(min(inside, min(along + .03, 1.03 - along) * .5) * min(1., abs(whole) * 2.), along);
}
void main() {
  vec2 f = ahead.xy, shoulder = f * .06;
  float white = max(limb(-f * .26, f * .22, .035, .062), limb(f * .2, f * .66, .034, .016)), dark = max(limb(-f * .22, -f * .66, .014, .008), limb(f * .66, f * .80, .016, .004)), ink = 0.;
  for (int side = 0; side < 2; side++) {
    vec4 w = side == 0 ? left : right;
    vec2 a = wing(shoulder, w.xy * .46, vec2(.10, .15), vec2(.17, .17)), b = wing(shoulder + w.xy * .46, w.zw * .54, vec2(.15, -.02), vec2(.17, .05));
    white = max(white, max(a.x, b.x));
    ink = max(ink, clamp(.5 + b.x * ahead.z, 0., 1.) * smoothstep(.35, .75, b.y));
  }
  ink = max(ink, clamp(.5 + dark * ahead.z, 0., 1.));
  float a = clamp(.5 + max(white, dark) * ahead.z, 0., 1.) * amount * open(near);
  color = vec4(hue * mix(1., .16, ink) * a, a);
}`;
