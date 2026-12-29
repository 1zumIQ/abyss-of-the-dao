import { LEG, PINS, WEB_SIZE } from '../../art/web';
import { WEB_TIME } from '../../life/web';
import { BELL, constants, ENDLESS, float, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

/** Coordinates of the study, east and down. The same gust crosses the valley, the threads and the drops. */
const RAIN = `
${constants(WEB_TIME)}
const SIZE = ${vector(...WEB_SIZE)};
${ENDLESS}
fn mist(p: vec2f) -> vec4f {
  let wind = vec2f(43., -6.) * frame.time;
  return endless((p - wind) * vec2f(.0021, .0042), 0.);
}
fn wet(p: vec2f, n: vec4f) -> f32 {
  let windward = p.x + (p.y - 580.) * .32 - its.bank + (n.r - .5) * 147.;
  let passing = 1. - smoothstep(61., 433., abs(windward));
  return max(passing, its.damp) * (.37 + .63 * n.g);
}
${BELL}
`;

/** The rain catches light in long broken strokes. It takes the hue of the mist already painted in the valley. */
const DRIZZLE = `
${RAIN}
fn pose(uv: vec2f, at: f32) -> vec4f {
  let grid = ${vector(LEG.columns, LEG.rows)};
  let cell = vec2f(wrapped(at, grid.x), floor(at / grid.x));
  return textureSampleLevel(picture, clamped, (cell + uv) / grid, max(.0, log2(f32(textureDimensions(picture).x) / grid.x / ${float(LEG.size[0])} * SIZE.x * frame.grain.x / its.area.z)));
}

// The foot lies beyond the silver ridge. The moving edge of the cloud hides the rest of the leg.
fn beyond(p: vec2f, n: vec4f, curl: vec4f, tint: vec3f) -> vec4f {
  let t = its.since;
  let rolls = smoothstep(FOLLOW, PART + .7, t) * (1. - smoothstep(HIDE, CLEAR, t));
  if (rolls <= 0.) { return vec4f(0.); }
  let wide = (p - vec2f(568., 244.)) / vec2f(541., 242.);
  let bank = rolls * (1. - smoothstep(.16, .95, dot(wide, wide)));
  if (bank <= 0.) { return vec4f(0.); }
  let plume = textureSampleLevel(grainMap, tiled, p * vec2f(.00125, .0037) - frame.time * vec2f(.071, -.011) + curl.rg * .087, 0.);
  let high = smoothstep(.19, .78, plume.r * .43 + n.b * .38 + curl.g * .19);
  let vapour = mix(tint, vec3f(.63, .78, .8), .28 + .49 * high);
  let wisp = smoothstep(.37, .71, .53 * plume.g + .31 * n.r + .16 * curl.a);
  let back = vec4f(vapour, 1.) * bank * (.124 + .43 * high);
  let veil = bank * wisp * (.73 - .38 * smoothstep(465., 745., p.x));
  let cloud = vec4f(vapour, 1.) * veil + (1. - veil) * back;
  let uv = (p - ${vector(...LEG.corner)}) / ${vector(...LEG.size)};
  if (t <= PART || any(uv < vec2f(0.)) || any(uv > vec2f(1.))) { return cloud; }

  let flex = smoothstep(LIFT, SETTLE, t) * (1. - smoothstep(SETTLE + .17, TOUCH, t));
  let sheet = flex * ${float(LEG.columns * LEG.rows - 1)};
  let leg = mix(pose(uv, floor(sheet)), pose(uv, ceil(sheet)), fract(sheet));
  let through = smoothstep(PART, LIFT - .25, t) * (1. - smoothstep(HIDE, CLEAR - .27, t));
  let cut = smoothstep(366., 620., p.x + 128. * (n.g - .5) + 68. * (curl.r - .5));
  let peak = p - ${vector(...PINS[0])};
  let ridge = 1. - smoothstep(-2., 3., peak.y - abs(peak.x) * .75);
  let clear = through * cut * ridge * (.81 + .16 * smoothstep(.27, .82, n.a + .28 * (plume.b - .5)));
  let limb = vec4f(leg.rgb * (.67 + .31 * curl.g), leg.a) * clear;
  return cloud + (limb - limb.a * back) * (1. - veil);
}

@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at * SIZE;
  let n = mist(p);
  let q = (p - vec2f(996., 599.)) / vec2f(783., 475.);
  let squall = (1. - smoothstep(.15, 1., dot(q, q))) * wet(p, n);
  if (squall < .001 && (its.since < FOLLOW || its.since > CLEAR)) { return vec4f(0.); }
  let air = textureSampleLevel(haze, clamped, pixelOf(in.position) / frame.pixels, 3.);
  let tint = (air.rgb + vec3f(.51, .72, .76) * .15) / (air.a + .15);
  let drift = p - vec2f(73., -9.) * frame.time;
  let curl = endless(drift * vec2f(.0034, .011) + .1 * n.rb, 0.);
  let wisps = smoothstep(.36, .77, .54 * n.r + .46 * curl.b);
  let streak = vec2f((p.x - .32 * p.y) / 18., (p.y - frame.time * 417.) / 97.);
  let rain = fract(5.7 * textureSampleLevel(grainMap, tiled, floor(streak) * .137, 0.));
  let drop = fract(streak) - (.2 + .6 * rain.xy);
  let distance_ = abs(drop.x + (rain.b - .5) * drop.y * .49) * 18.;
  let glint = rain.a * bell(distance_ / .87) * bell(drop.y / (.09 + rain.b * .074));
  let falls = squall * (.094 + .4 * wisps + .25 * glint);
  let drizzle = vec4f(mix(tint, vec3f(.86, .95, .96), glint), 1.) * falls;
  return (drizzle + beyond(p, n, curl, tint) * (1. - falls)) * its.amount;
}`;

/** Each end of a strand knows the distance the tremor travels to it along the net. All strands meeting there move together. */
const THREAD = `
${RAIN}
fn onSheet(p: vec2f) -> vec2f { return its.area.xy + p / SIZE * its.area.zw; }
fn along(id: u32) -> f32 { return its.lengths[id / 4u][id % 4u]; }
struct Knot { at: vec2f, light: f32, tremor: f32 }
fn knot(ends: vec4f, bow: vec2f, ids: vec2f, t: f32) -> Knot {
  let p = mix(ends.xy, ends.zw, t) + bow * (4. * t * (1. - t));
  let span = distance(ends.xy, ends.zw);
  let run = min(along(u32(ids.x)) + span * t, along(u32(ids.y)) + span * (1. - t));
  let back = its.since >= TOUCH;
  let age = its.since - select(0., TOUCH, back) - run / 359.;
  let rings = smoothstep(0., .105, age) * exp(-1.42 * max(0., age)) * select(1., .52 * (1. - smoothstep(CLEAR, END - .7, its.since)), back);
  let pulse = rings * (.59 + .41 * cos(age * 19. - 2.));
  let loose = mix(step(${float(PINS.length)}, ids.x), step(${float(PINS.length)}, ids.y), t);
  let breeze = sin(dot(p, vec2f(.014, .008)) - frame.time * 1.7);
  let fall = 8.2 * rings * sin(age * 19.) + .89 * breeze;
  let plucked = p + vec2f(.34 * fall, fall) * loose;
  let n = mist(p);
  let open = .59 + .41 * smoothstep(.04, .72, n.b);
  let light = max(wet(p, n) * open, pulse) * its.amount;
  return Knot(plucked, light, pulse);
}
`;

const STRANDS = `
${THREAD}
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f,
  @location(1) thread: vec4f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) ends: vec4f, @location(2) bow: vec4f, @location(3) ids: vec2f) -> Between {
  let t = corner.x;
  let k = knot(ends, bow.xy, ids, t);
  let way = normalize(ends.zw - ends.xy + (4. - 8. * t) * bow.xy);
  let size = its.area.z / SIZE.x;
  let width = mix(.46, .87, min(1., size / frame.ratio)) * bow.z * frame.ratio;
  let fringe = max(width, frame.grain.x) * 2.9;
  let side = (corner.y * 2. - 1.) * fringe;
  let at = onSheet(k.at) + vec2f(way.y, way.x) * side;
  return Between(clip(at), k.at, vec4f(side, width, k.light, k.tremor));
}`;

const SILK = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let d = in.thread.x;
  let width = in.thread.y;
  let aa = max(width, frame.grain.x);
  let line = bell(d / (.62 * aa)) * min(1., width / aa);
  let n = textureSample(grainMap, tiled, in.at * .008);
  let pearl = smoothstep(.48, .82, n.r + .10 * sin(frame.time * 2.1 + 11. * n.g));
  let light = in.thread.z * (.32 + .64 * n.b + .35 * pearl + 1.1 * in.thread.w);
  let glow = bell(d / (aa * 1.69)) * .11 * in.thread.w;
  let ice = mix(vec3f(.62, .87, .94), vec3f(1., .998, .83), .59 * pearl + .29 * in.thread.w);
  let amount = min(.92, line * light + glow);
  return vec4f(ice, 1.) * amount;
}`;

/** Follow the downhill part of this very bow to its low point. The heaviest drops then leave it. */
const BEADS = `
${THREAD}
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f,
  @location(1) bead: vec3f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) ends: vec4f, @location(2) bow: vec4f, @location(3) ids: vec2f) -> Between {
  let seed = bow.w;
  let down = ends.w - ends.y;
  // At a sag the drop stops. On the turned-up scallops it starts at the crest instead.
  let turn = clamp(.5 + down * sign(bow.y) / max(.001, 8. * abs(bow.y)), 0., 1.);
  let low = select(step(0., down), turn, bow.y > 0.);
  let start = select(1. - step(.5, low), turn, bow.y < 0.);
  let life = fract(seed * 13. + frame.time * (.143 + .19 * seed));
  let slip = smoothstep(.17, .77, life);
  let k = knot(ends, bow.xy, ids, mix(start, low, slip));
  let falls = max(0., life - .804) * step(.88, seed);
  let size = its.area.z / SIZE.x;
  let room = smoothstep(7., 42., distance(ends.xy, ends.zw));
  let mass = (.52 + 2.77 * seed * seed * seed * bow.z + .62 * slip) * (.35 + .65 * room);
  let r = mass * min(1.26 * frame.ratio, .22 * frame.ratio + size);
  let at = corner * 2. - 1.;
  let broad = max(1., r) * 2.4;
  let bead = vec2f(0., r * .52 + falls * falls * 2870. * size);
  let pixel = onSheet(k.at) - bead + at * broad;
  let shows = smoothstep(.0, .14, life) * (1. - smoothstep(.84, 1., life));
  let shine = .57 + .43 * sin(seed * 39. + frame.time * 2.7) + k.tremor;
  return Between(clip(pixel), at * broad, vec3f(r, min(1., k.light * 1.32) * shows * (.31 + .69 * room), shine));
}`;

const DEW = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let r = in.bead.x;
  let p = in.at / max(.9, r);
  let d = length(p);
  let glint = bell(length(p - vec2f(-.29, .33)) * 2.8);
  let rim = bell((d - .73) * 4.) * smoothstep(-.3, .84, -p.y + p.x * .42);
  let sky = smoothstep(-.47, .8, p.y);
  // A small inverted image of the forest, with the light of the sky caught in the lower rim.
  let under = textureSampleLevel(scene, clamped, (pixelOf(in.position) - 3.7 * in.at) / frame.pixels, 0.).rgb;
  let glass = mix(under * .84, vec3f(.71, .91, .92), sky) + vec3f(.74, .93, .89) * rim;
  let cover = (1. - smoothstep(.68, 1.15, d)) * .89;
  let caught = (.72 * glint + .16 * bell(d * 1.16)) * (.6 + .78 * in.bead.z);
  return vec4f(glass * cover + vec3f(1., .98, .85) * caught, cover) * in.bead.y * min(1., r * r);
}`;

export const STAGES = {
  drizzle: [RECTANGLE, DRIZZLE], silk: [STRANDS, SILK], dew: [BEADS, DEW],
} satisfies Stages;
