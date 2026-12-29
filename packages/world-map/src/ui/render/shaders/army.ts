import { SWEPT } from '../../art/army';
import { SPEARS } from '../../art/army-spears';
import { LIGHT } from '../../life/army';
import { EDGES, float, LUMA, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

const COMMON = `
${LUMA}
${EDGES}
fn noise(p: vec2f, level: f32) -> vec4f { return textureSampleLevel(grainMap, tiled, p, level); }`;

/**
 * A patch of the ice that gets clear, until one sees dimly what stands behind it. It begins in the middle, and goes last where snow lies on the ice or where that is cloudy. What is behind it is first a dark shape and then
 * gets sharper, but it stays behind ice: that bends it a little and lays its own light over it.
 */
const CLEARING = `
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

/** Where the wind drives snow over the wall, and what it does there. */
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
  let torn = 80. * (noise(at * vec2f(.31, .20) - vec2f(.03, .01) * frame.time, 2.).r - .5);
  var much = smoothstep(0., .16, at.x) * smoothstep(1., .82, at.x) * smoothstep(0., .13, at.y) * smoothstep(1., .72, at.y);
  for (var i = 0; i < 2; i++) { let gone = its.parted[i]; much *= smoothstep(gone.z - 30., gone.z + 34., max(length((at - gone.xy) * SWEPT) + torn, 35.)); }
  return much;
}`;

/** The finest of the snow, which hangs before the wall like a thin veil. In a gust it is thicker. */
const DRIFT = `
${COMMON}
${WIND}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at * SWEPT; let g = its.gust; let much = mix(bank(p, 1., 1.), bank(p + 311., 2.2, 1.), g);
  let a = smoothstep(mix(.44, .22, g), mix(1.06, .78, g), much) * lies(in.at) * its.amount * .62;
  let light = smoothstep(.36, .76, much);
  return vec4f(mix(vec3f(.62, .74, .86), vec3f(.95, .975, 1.), light) * edged(pixelOf(in.position) / frame.pixels), 1.) * a;
}`;

/** Flakes that fly with it, each for a second or two and then from another spot. Only where the banks are thick do they show, and the quick ones among them only in a gust. */
const FLAKES = `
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
const FLAKE = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  return vec4f(.97, .985, 1., 1.) * in.shows * smoothstep(1., .15, dot(in.q, in.q)) * .75;
}`;

/**
 * The light that wakes in the ice once the host lies bare. It gathers under the pointer, and a touch sends it out from there: `comes` says how many seconds that takes to a spot. The wall goes back as it goes up, so that way is
 * a little longer. `held` is how much of what has gathered falls on a spot.
 */
const COLD = `
const SPEED = ${float(LIGHT.speed)}; const REACH = 44.;
fn onCanvas(p: vec2f) -> vec2f { return (p - frame.camera.xy) * frame.scale + frame.pixels * .5; }
fn comes(p: vec2f) -> f32 { return length((p - its.touched) * vec2f(1., 1.12)) / SPEED; }
fn held(p: vec2f) -> f32 { let d = (p - its.held.xy) / REACH; return its.held.z * exp(-dot(d, d)); }`;

/** The wall in the gap of the outer ice. */
const WALL = `
${COLD}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) within: f32 }
@vertex fn vertex(@location(0) spot: vec3f) -> Between { return Between(clip(onCanvas(spot.xy)), spot.xy, spot.z); }`;
/**
 * It shines through the ice behind the men, who stay dark before it, so one sees every rank by its outline. It lifts only what is painted there: the blue of the ice, the fine edges of armour, and the red of the banners.
 * It never goes as an even ring, for the ice is clearer here and there and lets it through sooner.
 */
const GLEAM = `
${COMMON}
/** The painting where so many 亿里 of it are one. */
fn blurred(spot: vec2f, wide: f32) -> f32 { return dot(textureSampleLevel(scene, clamped, spot, clamp(log2(max(wide * frame.scale, 1.)), 1., 7.)).rgb, LUMA); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at; let spot = pixelOf(in.position) / frame.pixels; let own = textureSampleLevel(scene, clamped, spot, 0.).rgb; let bright = dot(own, LUMA); let clouds = noise(p * vec2f(.0045, .0062), 1.);
  let under = step(0., its.since); let away = p - its.touched; let clear = smoothstep(.15, .34, blurred(spot, 26.));
  let x = its.since - comes(p) - .07 * (1. - clear) - .40 * (clouds.r - .5) * smoothstep(20., 90., length(away));
  let runs = under * smoothstep(-.12, .10, x) * exp(-2.3 * max(x, 0.));
  let struck = under * smoothstep(0., .05, its.since) * exp(-4. * its.since - dot(away, away) / 1300.);
  // However much of it comes together, it never burns out what is painted there.
  let light = 1.2 * (1. - exp(-1.2 * (runs + 1.2 * struck + .62 * held(p)))) * smoothstep(0., 1., in.within) * (.7 + .6 * clouds.g);
  // What is bright already takes the least of it, and the ruins before the wall none at all.
  let takes = max(1. - 1.15 * bright, 0.) * (1. - smoothstep(.36, .50, blurred(spot, 8.)));
  let ice = smoothstep(.28, .62, (own.b - own.r) / max(own.b, .01)) * smoothstep(.20, .42, own.b); let edge = max(bright - blurred(spot, 3.), 0.); let red = max(own.r - max(own.g, own.b), 0.);
  let c = mix(own, bright * vec3f(.76, .98, 1.10), .55) * ice * 1.45 + vec3f(.74, .91, 1.) * edge * 2.4 + vec3f(1., .30, .20) * red * 2.4;
  return vec4f(c * light * takes * edged(spot), 0.);
}`;

/** The same light on the blades of the host. It runs up each of them as it passes and stands at its tip for a moment, and where it is held it lies on them as on iron that one turns before a lamp. */
const GLINTS = `
${COLD}
const POINT = ${vector(...SPEARS.point)};
struct Between { @builtin(position) position: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) bright: f32 }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) spear: vec4f) -> Between {
  let tip = spear.xy; let luck = fract(vec2f(7.549, 3.217) * tip.x + vec2f(5.698, 9.131) * tip.y); let x = its.since - comes(tip) - .12 * luck.x;
  let flash = step(0., its.since) * smoothstep(0., .06, x) * exp(-7. * max(x - .16, 0.)); let lies = held(tip);
  let up = select(clamp(.5 + dot(its.held.xy - tip, POINT) / 60. + .3 * (luck.x - .5), 0., 1.), smoothstep(0., .22, x), flash >= lies);
  // Few of them catch it well.
  let bright = (flash + .85 * lies) * (.25 + .75 * spear.w) * mix(.28, 1., smoothstep(.55, .95, luck.y)) * min(1., spear.z * frame.scale / (3. * frame.ratio));
  let size = max(spear.z * frame.scale * vec2f(.75, .34), vec2f(2.2, 1.8) * frame.ratio); let q = corner * 2. - 1.;
  let pixel = onCanvas(tip - POINT * spear.z * .9 * (1. - up)) + POINT * q.x * size.x + vec2f(-POINT.y, POINT.x) * q.y * size.y;
  return Between(clip(pixel), q, bright);
}`;
const GLINT = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = in.q * in.q; let along = exp(-4.5 * q.x - 34. * q.y); let across = .5 * exp(-60. * q.x - 6. * q.y);
  return vec4f(vec3f(.84, .94, 1.) * (along + across) * smoothstep(1., .5, q.x) * smoothstep(1., .5, q.y) * in.bright, 0.);
}`;

/** How far snow has fallen so many seconds after it came loose, for it soon falls no faster than so much a second, and how far it has spread by then, as a share of how wide it lay. */
const FALLS = `
const GRIP = 3.6; const FAST = 58.;
fn fallen(age: f32) -> f32 { return FAST * (age - (1. - exp(-GRIP * age)) / GRIP); }
fn spread(age: f32) -> f32 { return 1.1 + .85 * age; }`;
/** Loose snow at the edge over the wall, and the ground down which it trickles once the light has come there. */
const LEDGES = `
${COLD}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) ledge: vec4f, @location(2) @interpolate(flat) since: f32 }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) ledge: vec4f) -> Between {
  let at = vec2f((corner.x - .38) * (ledge.z * 5. + 40.), corner.y * (ledge.w + 8.) - 8.); let since = its.since - comes(ledge.xy) - .14 * fract(ledge.x * .617);
  return Between(clip(onCanvas(ledge.xy + vec2f(at.x, -at.y))), at, ledge, since);
}`;
/**
 * The dust of it. Whatever hangs somewhere came loose at one moment and keeps its place among the rest as it falls, so its pattern goes by that moment and by where it was at the edge. There it comes in strands. Farther down
 * these turn into billows, which the wind takes along.
 */
const TRICKLE = `
fn noise(p: vec2f, level: f32) -> vec4f { return textureSampleLevel(grainMap, tiled, p, level); }
${FALLS}
/** How thick it is at a spot, so far across from the ledge and down from it. */
fn thick(at: vec2f, ledge: vec4f, since: f32) -> f32 {
  let down = max(at.y, 0.); var age = down / FAST + 1. / GRIP;
  for (var i = 0; i < 4; i++) { age = max(age - (fallen(age) - down) / max(FAST * (1. - exp(-GRIP * age)), 9.), .001); }
  let luck = fract(ledge.x * .137); let floats = smoothstep(.25, 1.6, age); let loose = since - age; let bends = noise(vec2f(loose * .22 + luck, age * .10 + luck * 2.), 2.).r - .5;
  let q = (at.x - 3.4 * age * age - 9. * bends * floats) / (ledge.z * spread(age));
  // Each strand begins and ends at a time of its own.
  let own = loose - .34 * noise(vec2f(q * .55 + luck, .31 + luck * 5.), 0.).r; let pours = smoothstep(0., .24, own) * exp(-1.2 * max(own - .24, 0.));
  let strands = .52 * noise(vec2f(q * .95 + luck * 2., own * .20), 0.).b + .48 * noise(vec2f(q * 2.7 + luck * 3., own * .85), 0.).g;
  let billows = .56 * noise(vec2f(q * .42 + luck, own * .90 + luck * 3.), 0.).g + .44 * noise(vec2f(q * 1.3 + luck * 4., own * 2.7), 0.).r;
  // The thinner it is the more of it has come apart, so it has no even edge anywhere.
  return smoothstep(0., 1.05, 1.34 * pours * exp(-1.3 * q * q) / (1. + .40 * age) - .74 * (1. - mix(strands, billows, floats))) * smoothstep(1., .30, at.y / ledge.w) * smoothstep(-2., 4., at.y);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  if (in.since <= 0.) { return vec4f(0.); }
  // The light on it comes from the upper left.
  let here = thick(in.at, in.ledge, in.since); let light = clamp(.62 + 1.9 * (here - thick(in.at - vec2f(2., 1.8), in.ledge, in.since)) + .30 * here, 0., 1.);
  return vec4f(mix(vec3f(.62, .75, .88), vec3f(.97, .985, 1.), light), 1.) * min(.86 * here, .6);
}`;
/** Its grains, which fall and spread with it, each a little faster or slower. One is told by where the middle of its ledge is, how far beside that it lies, and a chance number. */
const CRUMBS = `
${COLD}
${FALLS}
struct Between { @builtin(position) position: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) shows: f32 }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) crumb: vec4f) -> Between {
  let luck = fract(crumb.w * vec4f(1., 7.31, 13.7, 29.3)); let age = max(its.since - comes(crumb.xy) - .10 - .40 * luck.y - 1.3 * luck.x * luck.x, 0.); let lasts = .7 + 1.4 * luck.y;
  let far = fallen(age) * mix(.88, 1.12, luck.z); let aside = crumb.z * spread(age) + (2.4 + 2. * luck.z) * age * age;
  // Most of them are dust, and only a few can be told apart.
  let large = (.07 + .24 * pow(luck.w, 5.)) * frame.scale / frame.ratio; let size = clamp(large, .42, 1.5) * frame.ratio;
  let q = corner * 2. - 1.; let pixel = onCanvas(crumb.xy + vec2f(aside, -far)) + q * size * vec2f(1., 1. + 1.4 * smoothstep(0., .5, age));
  return Between(clip(pixel), q, smoothstep(0., .12, age) * smoothstep(lasts, .4 * lasts, age) * min(1., large / .42) * (.35 + .55 * luck.y));
}`;

export const STAGES = {
  clearing: [RECTANGLE, CLEARING], drift: [RECTANGLE, DRIFT], flakes: [FLAKES, FLAKE], gleam: [WALL, GLEAM], glints: [GLINTS, GLINT],
  trickle: [LEDGES, TRICKLE], crumbs: [CRUMBS, FLAKE],
} satisfies Stages;
