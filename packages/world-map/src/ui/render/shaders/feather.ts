import { FEATHER as drawing } from '../../art/feather';
import { FEATHER_TIME } from '../../life/feather';
import { BELL, constants, float, OVER, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

const { sage, hand, sheet: { wide, high, cell } } = drawing;

/** Everything is measured down the close painting, from the still point inside the bend. */
const FEATHER = `
${constants(FEATHER_TIME)}
const BLUE = vec3f(.45, .87, 1.);
const INK = vec3f(.019, .073, .158);
const SIZE = ${vector(drawing.width, drawing.height)};
const SHEET = ${vector(wide, high + cell[1] * hand.rows)};
const CELL = ${vector(...cell)};
const COLUMNS = ${float(hand.columns)};
const LAST = ${float(hand.columns * hand.rows - 1)};
${BELL}
fn grain(p: vec2f) -> vec3f { return textureSampleLevel(grainMap, tiled, p, 0.).rgb - .5; }
${OVER}

// Slender barbs spring from a bowed shaft. They part in uneven locks and turn edge on at different times.
fn feather(p: vec2f, pixel: f32, t: f32) -> vec4f {
  let axis = vec2f(cos(its.quill.w), sin(its.quill.w));
  let local = (p - its.quill.xy) / its.quill.z;
  let x = dot(local, axis);
  let normal = vec2f(-axis.y, axis.x);
  let y = dot(local, normal);
  let aa = max(.001, pixel * frame.grain.x / its.quill.z);
  if (x < -.32 || x > 1.32 || abs(y) > .52 || its.visible == 0.) { return vec4f(0.); }
  let arc = .06 * sin(3.9 * x) + .042 * x - .063 * x * x + .017 * sin(3.1 * t + 4. * x) * x;
  let twist = its.roll + its.depth * .12 * sin(x * 4. + t * 3.);
  // A last meniscus travels from heel to tip, bending the submerged image at the crossing.
  let crossing = (its.since - DIP) * 1.39 - x + y * .35;
  let wet = smoothstep(-.023, .046, crossing) * smoothstep(CLEAR, SHUT, its.since);
  let line = bell(crossing / (.017 + aa));
  let v = (y - arc - .022 * line) / twist;
  let high = step(v, 0.);
  let s = clamp((x - .138) / .862, 0., 1.);
  let spread = abs(v);
  let barb = x - spread * (.85 + x) - .7 * spread * spread;
  let lock = grain(vec2f(barb * 2.21, high * .43)).r;
  let strokes = textureSampleLevel(grainMap, tiled, vec2f(barb * 12.4, high * .63), max(0., log2(aa * 1180.))).gb - .5;
  let fine = strokes.x * smoothstep(.03, .004, aa);
  let split = bell((barb - .45 - high * .16) / .016) + bell((barb - .27 + high * .04) / .01)
    + bell((barb - .75 + high * .32) / .009);
  let down = bell((x - .26) / .093);
  let width = pow(max(0., sin(3.14159 * s)), .83) * (.205 - .126 * s) * (1. - high * .23);
  let tufts = down * (.021 + .058 * lock + .032 * strokes.y);
  let rim = width * (1. + .22 * lock - .53 * split) + tufts + .017 * fine;
  let along = smoothstep(.12 - aa, .2 + aa, x) * smoothstep(1. + aa, .96 - aa, x);
  let vane = along * smoothstep(-1.1 * aa, 1.15 * aa, (rim - spread) * twist);
  let stem = smoothstep(-aa, aa, .009 * (1. - x) - abs(y - arc)) * smoothstep(-aa, aa, x) * smoothstep(1., .76, x);
  let ridge = bell((v - .013) / .011);
  let sheen = bell((barb - .6 - .23 * sin(1.62 * t)) / .22);
  let barbs = .26 * fine + .21 * lock + .07 * sheen - .24 * split * smoothstep(.023, .104, spread);
  let ivory = mix(vec3f(.56, .75, .85), vec3f(.96, .95, .9), high);
  let milk = vec3f(.98, .99, .98);
  let silk = ivory + barbs - vec3f(.34, .29, .19) * ridge;
  let body = mix(silk, milk, clamp(1.42 * stem + smoothstep(.014, .05, aa) * .8, 0., 1.));
  let core = max(vane * (.94 + .1 * fine), stem * min(1., .03 / aa));
  let taper = smoothstep(-.3, .15, x) * smoothstep(1.29, .88, x);
  let foam = grain(p / vec2f(174., 26.) + vec2f(.072, -.16) * t).g;
  let offset = dot(normal, vec2f(.012, .052 + .047 * foam));
  let shadow = bell((y - arc - offset) / .118) * bell((x - .52) / .45) * taper;
  let halo = bell((y - arc) / .19) * bell((x - .52) / .47) * taper;
  let shadeBelow = vec4f(.03, .16, .29, 1.) * ((shadow * (.62 + foam * .6) + halo * .17) * (1. - wet));
  let light = halo * (.04 + .12 * its.gaze + .23 * its.depth);
  let back = shadeBelow + vec4f(BLUE, 0.) * light;
  let below = vec3f(.53, .84, .96) + vec3f(.16, .09, .04) * (sheen + its.depth);
  let white = mix(body, body * below, wet) + BLUE * (line * .54);
  return (over(vec4f(white, 1.) * core, back) + vec4f(BLUE, 0.) * (line * halo * .43)) * its.visible;
}

// The water gives under the shaft. Leave small gaps in the two pressure waves.
fn ripple(p: vec2f, pixel: f32, t: f32) -> vec4f {
  if (t > 2.04) { return vec4f(0.); }
  let q = vec2f(p.x * .82, p.y * 2.21 - p.x * .094);
  let age = max(0., t - .29);
  let n = grain(q * .0036 + vec2f(.052, .014) * frame.time);
  let r = length(q) + 12. * n.r + 6. * n.b;
  let rim = max(pixel * .82, 1.24);
  let near = bell((r - 85. - 11. * sin(frame.time * 2.1)) / rim) * (.27 + .53 * its.gaze);
  let ring = bell((r - 156. * age) / rim) + .5 * bell((r - 156. * age + 47.) / rim);
  let line = near * smoothstep(DIP, .3, t) + ring * smoothstep(0., .42, age) * smoothstep(1.75, .67, age);
  let stroke = line * smoothstep(-.19, .34, n.g) * smoothstep(330., 210., r);
  return vec4f(.81, .98, 1., 1.) * stroke * .79;
}

fn gesture(q: vec2f, pose: f32, level: f32) -> vec4f {
  let row = floor(pose / COLUMNS);
  let start = vec2f(pose - row * COLUMNS, row) * CELL + vec2f(0., ${float(high)});
  return textureSampleLevel(curtain, clamped, (start + q) / SHEET, level);
}

// Rest the wrist on the end of the painted sleeve. Only the hand comes in front of the quill.
fn immortal(p: vec2f, t: f32, pixel: f32, quill: vec4f) -> vec4f {
  if (t <= 7.12) { return quill; }
  let q = (p - ${vector(sage.left, sage.top)} - vec2f(0., its.descent.w)) / ${float(sage.size)};
  let uv = q / ${vector(sage.width, sage.height)};
  let level = max(0., log2(pixel / ${float(sage.size)}));
  var cloth = vec4f(0.);
  if (all(uv > vec2f(0.)) && all(uv < vec2f(1.))) {
    cloth = textureSampleLevel(curtain, clamped, uv * ${vector(wide, high)} / SHEET, level);
  }
  var palm = vec4f(0.);
  let h = (q - ${vector(hand.left, hand.top)}) * ${float(hand.density)};
  if (all(h > vec2f(0.)) && all(h < CELL)) {
    let pose = its.grip * LAST;
    let cell = floor(pose);
    palm = mix(gesture(h, cell, level), gesture(h, min(LAST, cell + 1.), level), fract(pose));
  }
  let seen = smoothstep(7.12, 8.32, t);
  let nearness = bell(length(p - its.quill.xy) / 36.);
  let touch = bell((t - TOUCH) / .32) + .68 * bell((t - SHUT + .19) / .26);
  let lit = nearness * (.18 + .47 * touch);
  let water = vec3f(.63, .91, 1.03) + BLUE * lit;
  let mist = smoothstep(.61, 1., uv.y);
  let tint = vec4f(water, 1.) * seen * (1. - mist * .29);
  let body = vec4f(cloth.rgb + vec3f(.006, .064, .097) * cloth.a, cloth.a) * tint;
  let light = BLUE * (nearness * touch * .115 + bell(length(p - its.quill.xy) / 2.4) * touch * 1.06);
  return over(palm * tint, over(quill, body)) + vec4f(light, 0.);
}

// Two planes of fine suspended silt pass the falling vane at different speeds.
fn silt(p: vec2f, size: f32, time: f32) -> f32 {
  let at = p / size;
  let seed = grain(floor(at) * vec2f(.173, .217));
  let d = length(fract(at) - .5 - .72 * seed.xy);
  return (bell(d * 58.) + .14 * bell(d * 14.)) * max(0., .19 + seed.z) * (.74 + .26 * sin(time + seed.x * 20.));
}

// Air trapped between the barbs breaks away as the tip goes under. The near beads rise fastest.
fn air(p: vec2f, t: f32, pixel: f32) -> f32 {
  if (t < 1.54 || t > 3.42) { return 0.; }
  let rise = t - 1.83;
  let grid = vec2f(29., 24.);
  let q = (p + vec2f(4. * sin(t * 6.2 + p.y * .026), 156. * rise)) / grid;
  let seed = grain(floor(q) * vec2f(.14, .27));
  let cell = floor(q) + .5 + .63 * seed.xy;
  let age = rise + .25 - cell.y * .094;
  let inWater = smoothstep(0., .3, age) * smoothstep(1.44, .57, age);
  let scatter = bell((cell.x + .35) / 1.13) * smoothstep(.49, .04, abs(cell.y - 1.6) * .12);
  let bead = (q - cell) * grid;
  let d = length(bead);
  let r = (2.16 + 3.6 * seed.z) * (1. + .35 * age);
  let edge = bell((d - r) / max(.49, pixel * .81));
  let glint = bell(length(bead + r * vec2f(.57, .63)) / max(.84, pixel));
  return (edge * .47 + glint * .96 - bell(d / r) * .15) * inWater * scatter;
}

fn deep(p: vec2f, t: f32, n: vec3f, pixel: f32, quill: vec4f) -> vec3f {
  let far = its.descent.xy + p * its.descent.z;
  let uv = (far + n.xy * 2.1) / ${vector(...drawing.abyss)};
  let ink = textureSample(picture, clamped, uv).rgb;
  let sides = smoothstep(.0, .1, min(uv.x, 1. - uv.x));
  let painted = sides * smoothstep(1., .935, uv.y) * smoothstep(.0, .041, uv.y);
  let top = smoothstep(.126, -.07, uv.y);
  let sky = INK + BLUE * ((.37 + n.y * .12) * top);
  let blue = mix(sky, ink * vec3f(.79, .96, 1.13), painted);
  let ray = grain(vec2f((p.x - .32 * p.y) * .0019 + t * .012, .37 + .022 * t)).g;
  let shaft = (p.x - .32 * p.y + 85.) / 97.;
  let shimmer = grain(vec2f(shaft * .56 + t * .083, p.y * .00057 - t * .034)).r;
  let sift = smoothstep(.03, .36, ray + .17 * shimmer);
  let light = BLUE * (.027 + .061 * sift + .041 * bell(shaft)) * bell(p.y / 272.);
  let inFront = immortal(p, t, pixel, quill);
  let tide = vec2f(5. * sin(t), t * 14. + .61 * its.descent.y);
  let dust = silt(p + tide, 36., t) + silt(p + tide * 1.63, 79., t * 1.31);
  let detail = inFront.rgb + blue * (1. - inFront.a);
  let silver = smoothstep(.19, .55, detail.b) * (.07 + shimmer * .08) * sift;
  return detail + light + BLUE * (silver + air(p, t, pixel) + .63 * dust + n.r * .014);
}

@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = ${float(drawing.scale)} / frame.scale;
  let p = (pixelOf(in.position) - its.origin) * vec2f(pixel, -pixel);
  let t = its.since;
  let quill = feather(p, pixel, frame.time);
  let rings = ripple(p, pixel, t);
  if (t <= 0. && its.close == 0.) { return over(quill, rings) * its.opacity; }
  let uv = (p + ${vector(...drawing.centre)}) / SIZE;
  let border = min(uv, 1. - uv);
  let close = max(its.close, smoothstep(.37, 1.23, t) * smoothstep(END - .26, CLEAR + .23, t));
  let edge = smoothstep(.003, .17, min(border.x, border.y));
  let shore = textureSample(home, clamped, uv).rgb;
  let stream = smoothstep(.44, .93, shore.b) * smoothstep(.33, .68, shore.g);
  let wake = rings * stream;
  let base = vec4f(shore, 1.) * (close * edge);
  if (its.depth == 0. || stream == 0.) { return over(quill, over(wake, base)) * its.opacity; }
  let n = grain(p / vec2f(275., 59.) + vec2f(t * .044, -t * .12));
  // Stop on the water side of every twig, leaving the original silver brush lines over the deep.
  let along = p.y + .18 * p.x + 27. * n.b;
  let bank = textureSampleLevel(home, clamped, uv, 5.).b;
  let reach = length(vec2f((p.x + p.y * .16) / 365., along / 315.));
  let enter = smoothstep(reach - .17, reach + .61, its.depth * 1.39) * smoothstep(0., .18, its.depth);
  let pool = enter * smoothstep(1.18, .85, reach) * stream * mix(.36, 1., smoothstep(.49, .93, bank));
  let glints = smoothstep(.54, .93, shore.r) * .43;
  let water = deep(p, t, n, pixel, quill);
  let painted = vec4f(water + glints * BLUE, 1.) * (edge * pool);
  return over(wake, over(painted, over(quill, base))) * its.opacity;
}`;

export const STAGES = {
  feather: [RECTANGLE, FEATHER],
} satisfies Stages;
