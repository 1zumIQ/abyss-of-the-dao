import { ALCHEMY as HOUSE } from '../../art/alchemy';
import { ALCHEMY_TIME } from '../../life/alchemy';
import { constants, vector } from './numbers';

/** Only the part that moves. Coordinates stay in pixels of the original painting throughout. */
export const COURTYARD = `
const PAINTING = ${vector(HOUSE.wide, HOUSE.high)};
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = select(vec2f(580., 68.) + corner * vec2f(644., 660.), vec2f(364., 28.) + corner * vec2f(944., 752.), its.since >= 0.);
  return Between(clip(its.area.xy + p / PAINTING * its.area.zw), p);
}`;

export const ALCHEMY = `
${constants(HOUSE.sheet)}
${constants(ALCHEMY_TIME)}
const SHEET = vec2f(2. * WIDTH, HEIGHT + 4. * CELL);
fn over(front: vec4f, back: vec4f) -> vec4f { return front + (1. - front.a) * back; }
fn pool(q: vec2f) -> f32 { return exp(-dot(q, q)); }
fn grain(at: vec2f) -> vec3f { return textureSampleLevel(grainMap, tiled, at, 0.).rgb; }

/** The blue wisp breaks off at the pipe, leaving its upper end to drift away. It starts up again once the roof is true. */
fn wisp(p: vec2f, t: f32) -> vec4f {
  let h = 379. - p.y;
  if (h < -1. || h > 300. || p.x < 820.) { return vec4f(0.); }
  let age = h / 114.;
  let off = smoothstep(-.08, .16, t - BURST - age);
  let on = smoothstep(.13, .85, t - SEATED - age);
  let flow = frame.time - age;
  let bend = h * (.27 + .14 * sin(flow * 1.85) + .1 * sin(3. * age - flow));
  let q = vec2f(p.x - 943. - bend, -114. * flow);
  let eddy = grain(q / vec2f(166., 283.)) - .5;
  let n = grain(q / vec2f(81., 158.) + eddy.xy * .18);
  let width = 8. + .19 * h + its.gaze * 8.;
  let dx = (q.x + eddy.x * (.35 * h + 5.)) / width;
  let folds = .64 + .35 * eddy.y + .52 * n.g;
  let body = exp(-dx * dx * folds) * (.23 + .6 * n.x + .32 * eddy.z);
  let along = smoothstep(-1., 4., h) * smoothstep(280., 18., h);
  return vec4f(.69, .87, .89, 1.) * min(1., body * along * (1. - off + on) * (.9 + .46 * its.gaze));
}

/** One tumbling cloud. Turn the broad folds against the small ones as the soot thins and catches the light. */
fn soot(q: vec2f, age: f32, seed: f32) -> vec4f {
  if (dot(q, q) > 2.25) { return vec4f(0.); }
  let roll = age * vec2f(.12, .16);
  let fold = grain(q * .48 + seed + roll) - .5;
  let n = grain(q * .83 + .23 * fold.yz - roll);
  let r = length(q + fold.xy * .47) + .26 * (n.r - .5);
  let cover = smoothstep(1.04, .44, r + .13 * age);
  let light = .046 + .13 * n.g + .10 * fold.y + .13 * max(0., -q.y - q.x) + .06 * age;
  let ember = max(0., .46 - age) * smoothstep(.05, 1., q.y);
  return vec4f(vec3f(light) * vec3f(1., .97, .95) + vec3f(.65, .22, .024) * ember, 1.) * cover;
}

/** The first blast escapes at both ends of the eaves. A taller jet follows it through the chimney. */
fn billows(p: vec2f, age: f32) -> vec4f {
  let spread = 1. - exp(-age * 6.);
  let rise = 103. * age;
  let wide = 16. + 78. * spread + 47. * age;
  let west = vec2f(694. - 125. * spread + 25. * age, 507. - 28. * spread - rise);
  let east = vec2f(949. + 112. * spread + 50. * age, 493. - 57. * spread - rise);
  let top = vec2f(941. + 54. * age, 376. - 108. * spread - 87. * age);
  var smoke = soot((p - west) / vec2f(wide, wide * .77), age, .3);
  smoke = over(soot((p - east) / vec2f(wide, wide * .91), age, .62), smoke);
  smoke = over(soot((p - top) / vec2f(wide * .92, wide * 1.16), age, .13), smoke);
  let tail = vec2f(921. + age * 15., 346. - 33. * spread - 108. * max(0., age - .46));
  smoke = over(soot((p - tail) / vec2f(.42 * wide, .7 * wide), age, .81), smoke);
  // The last soot still pours from the gap as the first rolls clear of the roof.
  let seam = vec2f(945. + 41. * spread, 498. - 18. * spread - 92. * max(0., age - .41));
  let jet = soot((p - seam) / vec2f(wide, 15. + .28 * wide), age, .48);
  smoke = over(jet * smoothstep(1.28, .23, age), smoke);
  let edge = smoothstep(28., 127., p.y) * smoothstep(365., 470., p.x) * smoothstep(1308., 1180., p.x);
  return smoke * smoothstep(0., .056, age) * smoothstep(1.96, .56, age) * edge;
}

fn piece(p: vec2f, offset: f32, level: f32) -> vec4f {
  if (any(p < vec2f(0.)) || any(p > vec2f(WIDTH, HEIGHT))) { return vec4f(0.); }
  return textureSampleLevel(picture, clamped, (p + vec2f(offset, 0.)) / SHEET, level);
}

/** The loose roof covers the exposed beams, so the light in the gap follows the tilt of the tiles. */
fn rafters(p: vec2f, age: f32, level: f32) -> vec4f {
  let at = p - vec2f(LEFT, TOP);
  let pivot = vec2f(256., 195.);
  let back = mat2x2f(its.roof.z, -its.roof.w, its.roof.w, its.roof.z);
  let q = back * (at - pivot - its.roof.xy) + pivot;
  let roof = piece(q, WIDTH, level);
  var beams = piece(at, 0., level);
  let lip = 526. - max(.11 * (916. - p.x), .54 * (p.x - 916.));
  let hot = pool(vec2f((p.x - 852.) / 157., (p.y - lip + 13.) / 16.));
  let heat = vec3f(1., .43, .068) * hot * (.18 + 1.12 * exp(-age * 4.));
  let shade = .37 * pool(vec2f((p.x - 830.) / 169., (p.y - lip + 10.) / 30.));
  beams = vec4f(beams.rgb * (1. - shade) + heat * beams.a, beams.a);
  return over(roof, beams) * smoothstep(0., .024, age) * smoothstep(SEATED + .22, SEATED + .11, its.since);
}

/** Ground the shoes on the flagstones. The shadow stays there when both hands go up. */
fn apprentice(p: vec2f, t: f32, level: f32) -> vec4f {
  let pose = its.disciple.w;
  let q = p - its.disciple.xy;
  if (pose < 0. || abs(q.x) > 90. || q.y > 32. || q.y < -214.) { return vec4f(0.); }
  let jump = its.disciple.z;
  let stretch = select(1., 1.14, pose >= 10. && pose <= 12.);
  let intoLight = smoothstep(RUN, RUN + .16, t) * smoothstep(INSIDE, INSIDE - .16, t);
  let scale = (.46 + .09 * intoLight) * stretch;
  let uv = (q + vec2f(0., jump)) / scale + vec2f(CELL * .5, FOOT);
  let cell = vec2f(wrapped(pose, 4.), floor(pose / 4.));
  let sprite = textureSampleLevel(picture, clamped, (vec2f(0., HEIGHT) + cell * CELL + clamp(uv, vec2f(6.), vec2f(CELL - 6.))) / SHEET, max(0., level - log2(scale)));
  let shadow = .34 * pool((q - vec2f(13., 0.)) / vec2f(39., 8.)) + .39 * pool(q / vec2f(21., 3.8)) * exp(-jump * .11);
  let light = vec3f(1.025, 1.04, 1.065) + vec3f(.29, .065, -.1) * (1. - intoLight);
  let shade = vec4f(.084, .085, .1, 1.) * shadow;
  return over(vec4f(sprite.rgb * light, sprite.a), shade) * smoothstep(0., .6, intoLight);
}

@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at; let t = its.since; let age = t - BURST;
  let level = min(3., log2(PAINTING.x * frame.grain.x / its.area.z));
  var c = vec4f(0.);
  if (age > 0. && t < SEATED + .22) { c = rafters(p, age, level); }
  if (p.y > 404.) {
    let heat = smoothstep(-.55, 0., age) * exp(-max(0., age) * 8.);
    let fire = .9 + .1 * sin(frame.time * 14.);
    let lantern = pool((p - vec2f(805., 586.)) / vec2f(112., 85.));
    let floorGlow = pool((p - vec2f(777., 663.)) / vec2f(95., 20.));
    let glow = (.07 + .32 * its.gaze) * fire + 1.29 * heat;
    c += vec4f(1., .44, .094, 0.) * glow * (lantern + .54 * floorGlow) * smoothstep(404., 466., p.y);
  }
  if (age > 0. && age < 1.96) { c = over(billows(p, age), c); }
  // The falling corner squeezes out the last puff.
  let shut = t - SEATED;
  if (shut > 0. && shut < .74) {
    let q = p - vec2f(974. + 74. * shut, 492. - 39. * shut);
    let dust = soot(q / vec2f(23. + 95. * shut, 6. + 61. * shut), shut + .5, .19);
    c = over(dust * .52 * smoothstep(0., .07, shut) * smoothstep(.74, .13, shut), c);
  }
  if (its.disciple.w >= 0.) { c = over(apprentice(p, t, level), c); }
  return over(wisp(p, t), c) * its.opacity;
}`;

/** Flecks of glowing charcoal issue in two short spurts. The streak follows the tangent to the falling arc and shortens as it cools. */
export const CINDERS = `
struct Between {
  @builtin(position) position: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) fire: vec2f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let t = its.age - .024 - .16 * fract(seed.x * 9. + seed.y * 17.);
  let pipe = seed.z < .38;
  let side = sign(seed.y - .5);
  let start = select(vec2f(823. + 124. * side, 501. - 14. * seed.y), vec2f(936., 357.), pipe);
  let speed = select(vec2f(side * (125. + 260. * seed.w), -48. - 273. * seed.x),
    vec2f((seed.y - .5) * 428., -204. - 311. * seed.x), pipe);
  let p = start + t * (speed + vec2f(0., 350. * t));
  let along = normalize(speed + vec2f(0., 700. * t));
  let q = corner * 2. - 1.;
  let r = (.7 + 1.1 * seed.w) * (1. - .45 * t);
  let streak = q * vec2f(r + length(speed) * .011 * exp(-4. * t), r);
  let at = (p + along * streak.x + vec2f(-along.y, along.x) * streak.y) / ${vector(HOUSE.wide, HOUSE.high)};
  let glow = smoothstep(0., .027, t) * smoothstep(.46 + .63 * seed.z, .16, t) * (.38 + .49 * seed.y);
  return Between(clip(its.area.xy + at * its.area.zw), q, vec2f(glow * its.opacity, exp(-2. * t)));
}`;

export const COAL = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let r = dot(in.q, in.q);
  let hot = vec3f(1., .37, .035) + vec3f(.09, .51, .27) * exp(-r * 6.);
  let dye = mix(vec3f(.12, .079, .047), hot, min(1., 2.1 * in.fire.y));
  return vec4f(dye, .87) * in.fire.x * smoothstep(1., .055, r);
}`;
