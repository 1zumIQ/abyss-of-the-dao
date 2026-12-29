import { CITY_SHEET } from '../../art/city';
import { CITY_TIME } from '../../life/city';
import { constants, LUMA } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

/** The sheet, including its unpainted margins, is the common frame for the stones, travellers and wind. */
const BASIN = `
${constants(CITY_TIME)}
${constants(CITY_SHEET)}
const SHEET = vec2f(WIDTH, HEIGHT);
fn atPixel(p: vec2f) -> vec4f { return clip(its.area.xy + p * its.area.zw / SHEET); }
fn built(at: vec2f) -> f32 { return mix(FIRST, LAST, textureSampleLevel(home, clamped, at, 0.).r); }
fn gust(at: vec2f) -> f32 {
  let rough = textureSampleLevel(grainMap, tiled, at * vec2f(1.4, 2.7), 0.);
  return mix(WIND, BURIED, .06 + .78 * at.x + (rough.r - .5) * .19 + (rough.g - .5) * .08);
}
`;

/** The shadows lengthen along the dunes before any stone moves. When the wind returns, colour goes first, then the stone itself. */
const CITY = `
${BASIN}
${LUMA}
/** Light through one arched opening, reflected on the tiles below. The tower itself is already in the painting. */
fn lastLight(at: vec2f, t: f32) -> vec3f {
  let d = at * SHEET - vec2f(WINDOWX, WINDOWY);
  if (t < LAST || t >= OUT || dot(d, d) > 8100.) { return vec3f(0.); }
  let p = d + vec2f(d.y * .095, -d.x * .057);
  let lit = smoothstep(LAST, SUNSET, t) * smoothstep(OUT, OUT - .54, t);
  let flicker = .93 + .055 * sin(16. * t) + .035 * sin(29. * t);
  let glow = lit * flicker * (.59 + .52 * smoothstep(WIND, BURIED, t));
  let arch = length(vec2f(p.x, min(0., p.y + 1.3)));
  let opening = smoothstep(5.2, 3.7, arch) * smoothstep(5.2, 3.7, p.y);
  let roof = vec2f(p.x / 15., (p.y - 9.) / 3.8);
  let pool = exp(-dot(roof, roof)) * .41;
  let r = dot(d, d);
  let halo = .62 * exp(-r / 172.) + .29 * exp(-r / 1050.);
  return glow * (vec3f(1., .43, .068) * (halo + pool) + vec3f(1., .81, .34) * (opening + .92 * exp(-r / 14.)));
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let at = in.at; let t = its.since;
  let edge = min(at, 1. - at);
  let rim = smoothstep(.0, .105, min(edge.x, edge.y));
  let lit = smoothstep(SUNSET - 1.3, SUNSET - .68, t - .63 * at.x + .18 * (.5 - at.y));
  let evening = smoothstep(3.8, SUNSET, t) * smoothstep(DAYLIGHT, BURIED, t);
  let dim = evening * rim * (.18 + .1 * at.x + .18 * smoothstep(WIND, BURIED, t));
  var c = vec4f(.16, .09, .17, 1.) * dim;
  var dust = 0.;
  // Once the sand clears, the light falls directly on the original ruins. Both sheets can leave the cache.
  if (t < CLEAR) {
    let map = textureSample(home, clamped, at);
    let n = textureSample(grainMap, tiled, at * vec2f(2.3, 3.7));
    let west = vec2f(.064, .12) * frame.time;
    let haze = textureSample(grainMap, tiled, at * vec2f(1.3, 2.6) + west);
    let sand = smoothstep(.84, .56, at.y) * smoothstep(.27, .7, at.y) * its.wind;
    dust = sand * smoothstep(.34, .8, haze.b) * (.13 + .32 * smoothstep(0., .9, t));
    if (t < GATE) {
      let shadow = map.g * smoothstep(0., .19, its.wind * 1.12 - map.b + (n.r - .5) * .05)
        * smoothstep(GATE, 1.1, t) * (.51 + .08 * n.g);
      c += vec4f(.12, .075, .105, 1.) * shadow;
    }
    let age = t - mix(FIRST, LAST, map.r) + (n.g - .5) * .19;
    let wear = t - gust(at);
    let gone = smoothstep(-.065, .15, wear + (n.r - .5) * .16);
    if (its.arrival > 0. && age > -.18 && gone < 1. && at.y < BOTTOM / HEIGHT) {
      // The next rows hold the people. Keep the sample inside the painting even at the edge of the moving sand.
      let level = clamp(log2(WIDTH * frame.grain.x / its.area.z), 0., 4.);
      let paint = textureSampleLevel(picture, clamped, at, level);
      let sun = lit * smoothstep(.06, -.34, wear);
      let luma = dot(paint.rgb, LUMA);
      let stone = mix(vec3f(.64, .57, .52) * luma, paint.rgb * vec3f(.79, .78, .84), .48);
      let gold = paint.rgb * vec3f(1.04, .98, .92) + vec3f(.02, .003, .014) * paint.a;
      let light = textureSampleLevel(picture, clamped, at, 4.5).rgb;
      let gilded = smoothstep(.62, 1., luma) + .65 * smoothstep(.67, .94, light.r);
      let glints = vec3f(.19, .102, .036) * gilded * sun * (.78 + .38 * haze.g);
      let meeting = smoothstep(-.16, .18, age);
      let colour = mix(stone, gold, sun) + glints * paint.a;
      let city = vec4f(colour, paint.a) * meeting * (1. - gone) * its.arrival;
      c = city + c * (1. - city.a);
      dust += (.22 + .48 * haze.g) * paint.a * exp(-abs(age) * 5.) * its.arrival;
    }
    // The moving edge picks up a veil of fine sand. The higher streaks have already left the masonry.
    if (t > WIND - .3 && t < BURIED + .7) {
      let drift = at - vec2f(.47, -.062) * (t - WIND);
      let eddy = textureSample(grainMap, tiled, drift * vec2f(1.28, 1.36));
      let curl = drift + vec2f(.08, .044) * (eddy.gb - .5);
      let streak = textureSample(grainMap, tiled, curl * vec2f(1.17, 4.3) - vec2f(t * .14, .024 * t));
      let front = wear - .09 + .18 * (streak.b - .5) + .24 * (eddy.r - .5);
      let spread = smoothstep(.09, .41, at.y) * smoothstep(.9, .72, at.y);
      dust += spread * exp(-front * front * 11.) * (.27 + .42 * streak.r + .63 * eddy.g) * smoothstep(WIND - .3, WIND + .23, t);
    }
  }
  if (evening > 0.) {
    // Last sunlight falls in long streaks from the western rim.
    let ray = textureSample(grainMap, tiled, vec2f(at.x * .4, (at.y - at.x * .49) * 2.65) - t * .018);
    c += vec4f(.18, .089, .023, 0.) * rim * evening * lit * smoothstep(.86, .18, at.x) * (.33 + ray.g * ray.g);
    c += vec4f(lastLight(at, t), 0.);
  }
  let veil = min(.9, dust * rim);
  return (c * (1. - veil) + vec4f(1., .78, .46, 1.) * veil) * its.opacity;
}`;

/** Reverse a fall to the foot of each wall. The coloured face meets its original pixels just as the intact course takes over. */
const BLOCKS = `
${BASIN}
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) light: vec2f,
}
@vertex fn vertex(@location(0) corner: vec4f, @location(1) stone: vec4f, @location(2) course: vec3f) -> Between {
  let seed = course.z;
  let age = its.since - built(stone.xy / SHEET);
  let fall = clamp(-age / (.53 + .36 * seed), 0., 1.);
  let opacity = smoothstep(1., .63, fall) * smoothstep(.21, .01, age);
  let travel = fall * fall;
  let turn = (seed - .5) * 3.5 * travel;
  let face = (corner.xy - .5) * stone.zw;
  let slot = vec2f(face.x, face.y + face.x * course.x);
  let q = slot + corner.z * stone.w * vec2f(.40, -.39);
  let spun = mat2x2f(cos(turn), sin(turn), -sin(turn), cos(turn)) * q;
  let p = stone.xy + spun + vec2f((seed - .5) * 109., course.y + 24.) * travel;
  let light = corner.w * (.76 + .2 * cos(turn - .3));
  return Between(atPixel(p), (stone.xy + slot) / SHEET, vec2f(light, opacity));
}`;

const MASONRY = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let colour = textureSample(picture, clamped, in.at);
  let rock = mix(colour.rgb, vec3f(.74, .5, .32) * colour.a, .39) * in.light.x;
  return vec4f(rock, colour.a) * in.light.y * its.opacity * its.arrival;
}`;

/** Loose grains rise westward from the exposed stones. In the gust, each grain takes the colour and release time of its birthplace. */
const GRAINS = `
${BASIN}
struct Between {
  @builtin(position) position: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) dye: vec4f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let t = its.since;
  var p: vec2f; var amount: f32; var size: f32;
  var hue = mix(vec3f(.41, .24, .14), vec3f(1., .85, .49), smoothstep(.08, .54, seed.z));
  var stretch = vec2f(1., 1.);
  if (t >= WIND) {
    let at = vec2f(.13, .14) + seed.xy * vec2f(.78, .63);
    let colour = textureSampleLevel(picture, clamped, at, 2.);
    let age = t - gust(at) + .12 * (seed.w - .5);
    let air = max(0., age);
    amount = smoothstep(-.06, .03, age) * smoothstep(.82, .22, age) * colour.a * its.arrival;
    p = at * SHEET + vec2f(120. + 550. * seed.w, -150. * seed.z) * air + vec2f(150., 105.) * air * air;
    hue = mix(colour.rgb, vec3f(1., .72, .37), .28 + .66 * air);
    size = 1.1 + 2.7 * seed.z;
    stretch = vec2f(1. + air * 7., .74);
  } else {
    if (seed.x < .16) { p = vec2f(395. + 290. * seed.y, 564. - 41. * seed.y); }
    else if (seed.x < .49) { p = vec2f(384. + 304. * seed.y, 744. - 49. * seed.y); }
    else if (seed.x < .87) { p = vec2f(709. + 460. * seed.y, 757. - 154. * seed.y); }
    else { p = vec2f(1099. + 165. * seed.y, 551. - 25. * seed.y); }
    let age = fract(frame.time * (.23 + .31 * seed.z) + seed.w);
    let lift = .54 + .82 * smoothstep(0., 1., t);
    p += vec2f((seed.w - .5) * 32., (seed.z - .5) * 45.);
    p -= age * vec2f(125. + 125. * seed.z, (104. + seed.w * 140.) * lift);
    p += vec2f(18., 9.) * sin(vec2f(7., 12.) * age + seed.x * 17.);
    amount = its.wind * sin(age * 3.14159) * lift;
    size = .76 + 1.5 * seed.z * seed.z;
  }
  let q = corner * 2. - 1.;
  let radius = max(.85, size * its.area.z / WIDTH);
  let pixel = its.area.xy + p * its.area.zw / SHEET + q * stretch * radius;
  return Between(clip(pixel), q, vec4f(hue, min(1., amount * its.opacity) * min(1., size * its.area.z / WIDTH)));
}`;

const SAND = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  return vec4f(in.dye.rgb, 1.) * in.dye.a * smoothstep(1., .04, dot(in.q, in.q));
}`;

/** The strip under the city holds the steps of each walk. */
const TRAVELLERS = `
${BASIN}
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) amount: f32,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) road: vec4f, @location(2) path: vec4f, @location(3) who: vec3f) -> Between {
  let t = its.since;
  let progress = fract(path.z + path.w * (t - LAST));
  let bend = mix(road.xy, path.xy, progress);
  let spot = mix(bend, mix(path.xy, road.zw, progress), progress);
  let camel = who.x == 3.;
  let stride = floor(STEPS * fract(who.z + t * select(1.37 + .25 * who.z, .87, camel)));
  let cell = select(vec4f(ABREAST * who.x, PILGRIMS, ABREAST, 64.), vec4f(0., CAMEL, 144., 96.), camel);
  let at = (vec2f(STRIDE * stride, 0.) + cell.xy + corner * cell.zw) / SHEET;
  let way = vec2f(sign(path.w), 1.);
  let offset = (corner - vec2f(.46, .9)) * cell.zw / cell.w * way;
  let moving = smoothstep(0., .08, progress) * smoothstep(1., .92, progress);
  let arrival = smoothstep(CROWD, SUNSET - .18, t - who.z * .26);
  let leaving = gust(spot / SHEET) - .09;
  let fade = smoothstep(leaving + .12, leaving - .31, t);
  return Between(atPixel(spot + offset * who.y), at, moving * arrival * fade * its.opacity * its.arrival);
}`;

const STREET = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let level = clamp(log2(length(fwidth(in.at) * SHEET) * .7), 0., 3.);
  return textureSampleLevel(picture, clamped, in.at, level) * in.amount;
}`;

export const STAGES = {
  city: [RECTANGLE, CITY], masonry: [BLOCKS, MASONRY], sand: [GRAINS, SAND], street: [TRAVELLERS, STREET],
} satisfies Stages;
