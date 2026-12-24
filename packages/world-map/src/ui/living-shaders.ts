import { DISC_SPREAD } from './living';

/** A leaning rectangle of the screen around the middle of a layer. */
export const PANEL = `#version 300 es
layout(location = 0) in vec2 corner;
uniform vec2 pixels;
uniform vec4 area;            // middle, half width and half height in pixels
uniform vec2 lean;            // cosine and sine of its tilt
out vec2 at;                  // -1 to 1 across it
void main() {
  at = corner * 2. - 1.;
  vec2 d = at * area.zw;
  gl_Position = vec4((area.xy + mat2(lean, -lean.y, lean.x) * d) / pixels * 2. - 1., 0., 1.);
}`;

const HEAD = `#version 300 es
precision highp float;
uniform sampler2D grain;
uniform float time, amount, strength, seed, ratio;
uniform vec3 hue, second;
out vec4 color;
const float TAU = 6.2831853;
/** Light over what lies behind it. It takes the place of what it outshines, so it never burns out to white. */
vec4 shine(vec3 light) {
  vec3 c = 1. - exp(-light);
  return vec4(c, max(c.r, max(c.g, c.b)));
}
`;

const panel = (look: string) => `${HEAD}
uniform vec4 area;
in vec2 at;
${look}
void main() { color = look() * amount; }`;

/** Rings of an array that turn each at its own speed. */
export const RINGS = 6;

/** Line art: widths and distances are in pixels, so a line stays crisp at every size. */
const LINES = `
float chance(float a, float b) { return fract(sin(dot(vec2(a, b) + seed, vec2(127.1, 311.7))) * 43758.5453); }
/** Light of a line \`width\` pixels wide at \`d\` pixels from it: a crisp core in a thin glow. */
float stroke(float d, float width) {
  float w = max(width, .9);
  return (smoothstep(w * .5 + .7, w * .5 - .5, d) + .22 * exp(-d * d / (w * w * 9.)) + .10 * exp(-d / (w * 6.))) * min(1., width / .9);
}
`;

/** A magic array: rings of line art that turn against each other. */
export const GLYPH = panel(`${LINES}
uniform float spins[${RINGS}];
vec2 turned(vec2 p, float turns) { float a = turns * TAU; return vec2(cos(a) * p.x + sin(a) * p.y, cos(a) * p.y - sin(a) * p.x); }
vec4 look() {
  vec2 p = at * ${DISC_SPREAD};
  float r = length(p), size = area.z / ${DISC_SPREAD}, squash = area.w / area.z, turn = atan(p.y, p.x) / TAU;
  // Pixels in a unit across the rings and along them, which the oblique view makes unequal.
  vec2 o = p / max(r, .001);
  float across = size / length(vec2(o.x, o.y / squash)), along = size / length(vec2(o.y, o.x / squash));
  float fine = smoothstep(45., 130., size), w = size * .0036, line = 0., heart = 0.;

  line += stroke(abs(r - 1.) * across, w * 1.6) + stroke(abs(r - .968) * across, w * .7) * .6;
  line += stroke(abs(r - .80) * across, w) * .8 + stroke(abs(r - .782) * across, w * .6) * .4;
  float ticks = 72. + 24. * floor(chance(1., 1.) * 3.), t = (turn - spins[1]) * ticks, tick = floor(t + .5), long_ = mod(tick, 6.) < .5 ? .022 : .010;
  line += fine * .6 * stroke(max(abs(t - tick) / ticks * TAU * r * along, (abs(r - .772 + long_) - long_) * across), w * .8);

  // A band of cloud-like script, which says nothing.
  float cells = 26. + 2. * floor(chance(2., 2.) * 6.), u = (turn + spins[2]) * cells, cell = floor(u);
  vec2 q = vec2(fract(u) - .5, (r - .884) / .058), unit = vec2(TAU * .884 / cells * along, .058 * across);
  float a = chance(cell, 3.), b = chance(cell, 4.), c = chance(cell, 5.), bar = floor(a * 3.) - 1.;
  float swing = .10 + .10 * a, pace = 2.4 + 3. * b, steep = swing * pace * cos(q.y * pace + c * 6.) * unit.x / unit.y;
  float script = stroke(max(abs(q.x - swing * sin(q.y * pace + c * 6.)) * unit.x / sqrt(1. + steep * steep), (abs(q.y) - .72) * unit.y), w * .9);
  script += stroke(length(vec2(max(abs(q.x) - .16 - .12 * b, 0.) * unit.x, (q.y - bar * .5) * unit.y)), w * .9);
  script += stroke(abs(length(vec2((q.x + .24 - .48 * step(.5, c)) * unit.x, (q.y + bar * .4) * unit.y)) - unit.x * .06), w * .7) * step(.45, b);
  line += fine * script * .7 * smoothstep(.5, .4, abs(q.x));

  // Stars laid over each other, with a bead at each point.
  float points = 7. + floor(chance(6., 6.) * 3.) + 3. * step(.75, chance(7., 7.)), skip = floor(points * .5 - .5) - step(.4, chance(8., 8.));
  float bend = 3.14159 * skip / points, nearest = 1e4, bead = 1e4;
  vec2 s = turned(p, spins[0]);
  for (float i = 0.; i < points; i++) {
    float angle = i / points * TAU;
    vec2 n = vec2(cos(angle), sin(angle)), seen = turned(n, -spins[0]), tip = .745 * vec2(cos(angle + bend), sin(angle + bend));
    float past = max(abs(dot(s, vec2(-n.y, n.x))) - .745 * sin(bend), 0.);
    nearest = min(nearest, length(vec2(dot(s, n) - .745 * cos(bend), past)) * size / length(vec2(seen.x, seen.y / squash)));
    bead = min(bead, length(turned(s - tip, -spins[0]) * vec2(1., squash)) * size);
  }
  float broad = size * .016;
  line += stroke(nearest, w) * .75 * smoothstep(.395, .41, r);
  heart += stroke(abs(bead - broad), w * .8) * .8 + exp(-bead * bead / (broad * broad * .4));

  // Eight trigrams stand round the heart, which is a taiji or a lotus.
  line += stroke(abs(r - .40) * across, w) * .7 + stroke(abs(r - .235) * across, w) * .7;
  float g = (turn - spins[3]) * 8., row = clamp(floor((r - .262) / .038), 0., 2.);
  float wide = .062 * along, gap = .010 * along * mod(floor(floor(g) / exp2(row)), 2.);
  vec2 bars = vec2((fract(g) - .5) * TAU / 8. * r * along, (r - .281 - row * .038) * across);
  heart += fine * .6 * stroke(length(vec2(max(max(abs(bars.x) - wide, gap - abs(bars.x)), 0.), max(abs(bars.y) - .006 * across, 0.))), w * .6);
  vec2 h = turned(p, -spins[4]);
  float inmost = 1e4;
  if (mod(seed, 2.) < 1.) {
    float side = sign(h.y), half_ = length(h - vec2(0., .1 * side));
    inmost = min(h.x * side > 0. ? abs(half_ - .1) : 1e4, abs(half_ - .024));
  } else {
    float petal = floor(8. * atan(h.y, h.x) / TAU + .5);
    for (float i = -1.; i < 2.; i++) inmost = min(inmost, abs(length(h - .1 * vec2(cos((petal + i) * TAU / 8.), sin((petal + i) * TAU / 8.))) - .1));
  }
  heart += stroke(inmost * across, w * .8) * .8 + stroke(abs(r - .2) * across, w * .7) * .7 + exp(-r * r * 60.) * .45;

  // Light runs round the rings, and a thin wall of it rises from the rim.
  float run = pow(.5 + .5 * cos((turn - spins[5]) * TAU), 5.), pulse = .35 + .5 * run + .5 * texture(grain, vec2(turn * 2., time * .03 + seed)).r;
  float mist = texture(grain, p * .31 + vec2(time * .011, -time * .017) + seed).g * texture(grain, p * .53 - vec2(time * .013, 0.) + seed).b;
  float edge = sqrt(max(1. - p.x * p.x, 0.)), wall = 0.;
  for (float side = -1.; side < 2.; side += 2.) {
    float up = (p.y - side * edge) * squash, ray = texture(grain, vec2(atan(side * edge, p.x) / TAU * 11. - spins[1] * 11., up * .8 - time * .05)).a;
    wall += step(0., up) * exp(-up * 16.) * (.35 + ray) * smoothstep(1., .97, abs(p.x)) * (side < 0. ? 1. : .6);
  }
  vec3 air = mix(hue, second, .4) * (mist * .42 * smoothstep(1.02, .3, r) + wall * .3);
  return shine((hue * line * pulse + second * heart * (.75 + .25 * sin(time * 1.3 + seed * 9.)) + air) * 1.7 * strength);
}`);

/** How far a plume starts from the middle of its panel, as a share of half its width, which leaves room for it to lean with the wind. */
export const PLUME_FOOT = 0.34;

export const PATCHES = {
  /** One small living flame, or a ghost's. */
  flame: panel(`
uniform float speed;
vec4 look() {
  float h = at.y * .5 + .5, t = time * speed + seed * 7.;
  float x = at.x * .5 + (texture(grain, vec2(seed, h * .13 - t * .17)).r - .5) * .9 * h * h + sin(h * 8. - t * 5.) * .03 * h;
  // Tongues tear off as they rise.
  float lick = texture(grain, vec2(x * .55 + seed, h * .24 - t * .36)).g, fine = texture(grain, vec2(x * 1.3 - seed, h * .55 - t * .66)).b;
  float broad = .27 * pow(max(sin(3.14159 * sqrt(clamp(h, 0., 1.))), 0.), .7);
  float body = 1. - abs(x) / max(broad, .001) - smoothstep(.12, .95, h) * (lick * 1.7 + fine * .7 - .55);
  float outer = smoothstep(0., .8, body) * smoothstep(1., .7, h) * smoothstep(0., .09, h), core = smoothstep(.3, 1.05, body) * smoothstep(.75, .1, h);
  // It is thin and dim right over what it burns on.
  float root = smoothstep(0., .26, h), flicker = .75 + .5 * texture(grain, vec2(t * .19, seed)).a;
  vec2 away = vec2(at.x, (h - .30) * 1.7);
  float halo = exp(-dot(away, away) * 4.5) * smoothstep(1., .4, length(at)) * .28;
  return shine((hue * (outer * (.35 + smoothstep(1.1, .3, body) * (.35 + .65 * root)) + halo) + second * core * root * 1.5) * strength * flicker);
}`),
  /** Steam or smoke that billows up and bends with the wind. */
  plume: panel(`
uniform float speed;
float puffs(vec2 q) {
  vec4 n = texture(grain, q * .10 + seed), m = texture(grain, q * .27 + vec2(.3, seed));
  return (1. - abs(n.r * 2. - 1.)) * .40 + n.g * .30 + (1. - abs(m.b * 2. - 1.)) * .30;
}
vec4 look() {
  float h = at.y * .5 + .5, t = time * speed, tall = area.w / area.z;
  float middle = -${PLUME_FOOT} + .60 * pow(h, 1.3) + (sin(h * 3.1 - t * .23 + seed * 5.) * .10 + sin(h * 7.3 - t * .41) * .04) * h;
  float broad = .08 + .52 * pow(h, .9), x = (at.x - middle) / broad;
  // Height is read in widths of the plume, so its billows grow as it spreads and never stretch.
  vec2 q = vec2(x, tall * 3.8 * log(1. + 6.5 * h) - t * .8);
  q += (texture(grain, q * .028 - vec2(0., t * .01)).rg - .5) * 1.7;
  float d = puffs(q), upper = puffs(q + vec2(-.38, .5));
  float body = smoothstep(.12, .85, 1.05 - x * x + (d - .56) * 2.1 - h * .30), shade = clamp(.55 + (d - upper) * 2.4 - x * .26, 0., 1.);
  return vec4(mix(second, hue, shade), 1.) * body * smoothstep(0., .10, h) * smoothstep(1., .30, h) * strength;
}`),
  /** A tall column of killing aura, dark smoke with veins of its own light. */
  column: panel(`
uniform float speed;
vec4 look() {
  float h = at.y * .5 + .5, t = time * speed;
  float middle = (sin(h * 4. - t * .5 + seed) * .06 + sin(h * 9. - t * .83) * .025) * h;
  float torn = (texture(grain, vec2(at.x * .3 + seed, h * .42 - t * .24)).b - .5) * .55 * (.3 + h);
  float broad = .30 + .34 * exp(-h * 9.) + .30 * h * h, u = clamp((at.x - middle) / broad + torn, -1., 1.);
  // Read round a cylinder, so the streaks wind about it and slip behind its edge.
  float turn = asin(u) / 3.14159;
  vec4 n = texture(grain, vec2(turn * .8 + h * .22 - t * .05, h * .17 - t * .19 + seed)), m = texture(grain, vec2(turn * 1.9 + h * .4 - t * .10, h * .21 - t * .33 - seed));
  float body = (1. - u * u) * smoothstep(1., .2, h + (n.b - .5) * .6) * smoothstep(0., .04, h) * smoothstep(1., .75, h);
  float cover = smoothstep(.26, .70, n.r * .6 + m.g * .4) * smoothstep(0., .95, body) * .75 * min(strength, 1.);
  vec4 light = shine(hue * (pow(1. - abs(m.r * 2. - 1.), 6.) * (.3 + n.g) * 1.5 + .10 + exp(-h * 13.) * .8) * body * strength);
  return light + vec4(second, 1.) * cover * (1. - light.a);
}`),
  /** Rings that spread over water, in groups, as the strokes of a bell send them out. */
  ripples: panel(`
uniform float speed;
vec4 look() {
  float r = length(at), t = time * speed, turn = atan(at.y, at.x);
  vec2 o = at / max(r, .001);
  float across = area.z / length(vec2(o.x, o.y * area.z / area.w)), w = clamp(area.z * .0022, .9, 3.2 * ratio);
  float s = r * 13. - t * 1.2 + r * (.24 * sin(turn * 3. + t * .3 + r * 9.) + .15 * sin(turn * 7. - t * .43 - r * 14.)), ring = floor(s);
  float group = .5 + .5 * sin(ring * .9 + 2.6 * sin(ring * .23 + seed)), broken = smoothstep(.15, .7, texture(grain, at * vec2(1.7, .95) + vec2(t * .02, -t * .013) + seed).g);
  float fade = pow(max(1. - r, 0.), 1.2) * smoothstep(.02, .10, r) * smoothstep(.15, .8, group), d = (fract(s) - .5) / 13. * across;
  vec4 light = shine(hue * (smoothstep(w + .7, w * .2, abs(d)) * (.35 + .65 * broken) + .20 * exp(-d * d / (w * w * 14.))) * fade * 1.3 * strength * (.8 + .4 * o.y));
  // Each crest throws a soft shadow into the trough behind it.
  float shade = exp(-(d + w * 3.6) * (d + w * 3.6) / (w * w * 10.)) * .42 * fade * min(strength, 1.);
  return light + vec4(second, 1.) * shade * (1. - light.a);
}`),
  /** A soft shaft of light and the pool it makes. */
  beam: panel(`
uniform float speed;
vec4 look() {
  float h = at.y * .5 + .5, t = time * speed, x = at.x / (.72 + .28 * h);
  float rays = texture(grain, vec2(x * .33 + seed + t * .006, h * .02 + t * .017)).b * .6 + texture(grain, vec2(x * .92 - t * .009, seed - h * .03)).r * .4;
  float dust = texture(grain, vec2(x * .30 + seed, h * .42 - t * .035)).g * texture(grain, vec2(x * .7 - t * .012, h * .8 - t * .06)).a;
  float shaft = exp(-x * x * 5.) * smoothstep(.25, .85, rays) * (.55 + 1.3 * dust) * smoothstep(1., .1, h) * smoothstep(0., .06, h) * smoothstep(1., .7, abs(at.x));
  vec2 pool = vec2(at.x, (h - .035) * 4. * area.w / area.z);
  float foot = exp(-dot(pool, pool) * 5.) * smoothstep(0., .03, h) * .45;
  return shine((mix(hue, second, shaft * .8) * shaft * 1.5 + hue * foot) * strength);
}`),
};

/** A shooting star, its head to the right. */
export const METEOR = panel(`
vec4 look() {
  float head = at.x * .5 + .5, y = at.y / (.16 + .84 * head);
  vec2 q = vec2((1. - head) * 2. * area.z / area.w - 1., at.y);
  return shine(mix(hue, vec3(1.), .5 * head) * (exp(-y * y * 14.) * head * head * head * smoothstep(1., .96, head) * 1.8 + exp(-dot(q, q) * 9.) * 1.6) * strength);
}`);

/** A ribbon along a path, as wide on screen as its light reaches. */
export const RIBBON = `#version 300 es
layout(location = 0) in vec4 spine;     // where it lies, and which way it runs
layout(location = 1) in vec4 lane;      // side, share of the path behind it, whether it passes in front, how it bends
uniform vec2 pixels, origin;
uniform float scale, reach;             // pixels in a unit; half the ribbon's width
out vec3 v;                             // pixels to the side, share of the path, front
void main() {
  // On the inside of a tight bend the ribbon stops where it would fold over itself.
  float side = lane.x * min(reach, scale * .92 / max(lane.x * lane.w, .0001));
  v = vec3(side, lane.yz);
  gl_Position = vec4((origin + spine.xy * scale + vec2(-spine.w, spine.z) * side) / pixels * 2. - 1., 0., 1.);
}`;

const ribbon = (look: string) => `${HEAD}${LINES}
uniform float scale, reach, width, phase;
in vec3 v;
${look}
void main() { color = look() * amount; }`;

/** Lights with tails that run along a path. */
export const TRAIL = ribbon(`
uniform float span, line, lights, tail, ends;
vec4 look() {
  float d = abs(v.x), front = mix(.22, 1., smoothstep(-.5, .35, v.z));
  vec4 n = texture(grain, vec2(v.y * span * .021 - time * .03, v.x / reach * .22 + seed));
  // A veil of finer threads drifts about the line.
  float rest = line * ((.55 + .9 * n.r) * stroke(d, width) + .5 * exp(-d * d / (reach * reach * .10)) * smoothstep(.45, .8, n.g));
  // A light without a line is a thing that flies, a sword say, and longer than it is broad.
  float u = v.y * lights - phase, room = span / max(lights, 1.), slim = line > 0. ? 1. : 3., run = 0., head = 0.;
  for (float i = -1.; i < 2.; i++) {
    // Each light keeps its own brightness and its own place in the row all the way round.
    float k = floor(u) + i, id = mod(k, max(lights, 1.)), behind = (k + .5 + .7 * (chance(id, 1.) - .5) - u) * room, bright = .55 + .45 * chance(id, 2.);
    float fade = exp(-max(behind, 0.) / tail * 2.6), away = length(vec2(behind * scale / slim, v.x)) / (width * 1.8 + 1.8 * ratio);
    run += bright * fade * stroke(length(vec2(min(behind, 0.) * scale, v.x)), width * (.6 + 1.5 * fade * fade));
    head += bright * (exp(-away * away) * 1.7 + .30 * exp(-away * .8));
  }
  float moving = step(.5, lights) * smoothstep(1., .5, d / reach), open = ends > 0. ? smoothstep(0., ends, v.y) * smoothstep(1., 1. - ends, v.y) : 1.;
  return shine((hue * (rest + run * 1.4 * moving) + mix(hue, vec3(1.), .6) * head * moving) * 1.6 * strength * front * open);
}`);

/** A thin ring of light with highlights that run around it. */
export const HALO = ribbon(`
/** A highlight with a long tail, and a short slope ahead of it. */
float chase(float turn, float tail) { float a = fract(turn); return max(exp(-a * tail), smoothstep(.94, 1., a)); }
vec4 look() {
  float d = v.x, turn = v.y, run = chase(phase - turn, 7.) + .7 * chase(phase * .62 - turn + .4, 10.);
  float n = texture(grain, vec2(turn * 4. - phase, seed + .3)).r;
  float light = stroke(abs(d), width * (1. + run)) * (.5 + .4 * n + 1.5 * run) + stroke(abs(d - width * 4.5), width * .5) * (.22 + run);
  light += exp(-d * d / (reach * reach * .10)) * (.05 + .16 * n + .6 * run);
  return shine(mix(hue, second, clamp(run, 0., 1.) * .8) * light * smoothstep(1., .6, abs(d) / reach) * 1.5 * strength * mix(.4, 1., smoothstep(-1., .7, v.z)));
}`);

/** Stars that twinkle each in its own time. */
export const STARS = `#version 300 es
layout(location = 0) in vec4 star;      // where it is, its width, and its own number
uniform vec2 pixels, origin;
uniform float scale, time, ratio;
out float bright;
out float broad;
void main() {
  float beat = sin(time * (.5 + star.w * 1.7) + star.w * 91.) * .5 + .5, flash = pow(sin(time * (.11 + .13 * star.w) + star.w * 47.) * .5 + .5, 24.);
  bright = .35 + .4 * beat + .9 * flash;
  broad = clamp(star.z * scale, 5. * ratio, 60. * ratio) * (.85 + .5 * flash);
  gl_Position = vec4((origin + star.xy * scale) / pixels * 2. - 1., 0., 1.);
  gl_PointSize = broad;
}`;

export const STAR = `${HEAD}
in float bright;
in float broad;
void main() {
  vec2 q = abs(gl_PointCoord * 2. - 1.);
  float r = length(q), px = broad * .5;
  // Two thin spikes, as a bright star draws in the eye.
  float spikes = exp(-q.y * q.y * px * px / .9 - q.x * 3.2) + exp(-q.x * q.x * px * px / .9 - q.y * 3.2);
  float light = exp(-r * r * 60.) * 2.4 + exp(-r * 6.) * .55 + spikes * .8 * smoothstep(3., 9., px) * bright;
  color = shine(mix(hue, vec3(1.), exp(-r * 8.) * .8) * light * bright * strength * 2. * smoothstep(1., .5, r)) * amount;
}`;

/** Joints of the coarse line from which a bolt's light spreads. */
export const JOINTS = 9;

/** The channels of a bolt, each tapering to its tip. */
export const BOLT = `#version 300 es
layout(location = 0) in vec4 spine;     // where it lies from the storm's middle, and the way across it
layout(location = 1) in vec3 lane;      // side, how much of the bolt has struck before here, width beside the main channel
uniform vec2 pixels, origin;
uniform float scale, width, ratio;
out vec3 v;
void main() {
  float w = width * lane.z * mix(1., .35, lane.y), side = lane.x * (w * 1.6 + 1.5 * ratio);
  v = vec3(side, lane.y, w);
  gl_Position = vec4((origin + spine.xy * scale + spine.zw * side) / pixels * 2. - 1., 0., 1.);
}`;

export const CORE = `${HEAD}
uniform float struck;
in vec3 v;
void main() {
  float d = abs(v.x), light = smoothstep(v.z * .5 + .8, v.z * .5 - .5, d) * min(1., v.z) + .5 * exp(-d * d / (v.z * v.z + ratio));
  // It comes out of the cloud, and feels its way down before it burns whole.
  light *= smoothstep(-.02, .05, v.y) * smoothstep(struck, struck - .06, v.y) * (1. - .45 * v.y);
  color = shine(mix(hue, vec3(1.), .72) * light * 2.6 * strength) * amount;
}`;

/** The light a bolt throws into the air. What a glowing line sends out falls off with the distance from all of it, so no joint shows. */
export const GLARE = panel(`
uniform vec2 joints[${JOINTS}];
uniform float cloudy;         // whether it comes out of a cloud
vec4 look() {
  vec2 p = at * area.zw;
  float light = 0.;
  for (int i = 0; i < ${JOINTS - 1}; i++) {
    vec2 q = p - joints[i], run = joints[i + 1] - joints[i];
    float whole = max(length(run), .01), s = dot(q, run) / whole, d = sqrt(max(dot(q, q) - s * s, 0.) + 70. * ratio * ratio);
    light += (atan(whole - s, d) + atan(s, d)) / d;
  }
  float mist = texture(grain, p / (520. * ratio) + seed).r * .6 + texture(grain, p / (190. * ratio) - seed).g * .4;
  // The cloud it leaves is lit from within.
  vec2 cloud = (p - joints[0]) / (area.z * .45);
  light = (light * 3.4 * ratio + 2.2 * cloudy * smoothstep(.36, .74, mist) * exp(-dot(cloud, cloud) * 1.6)) * (.35 + 1.1 * mist) * smoothstep(1., .35, length(at));
  return shine((hue * light + light * light * .12) * strength);
}`);
