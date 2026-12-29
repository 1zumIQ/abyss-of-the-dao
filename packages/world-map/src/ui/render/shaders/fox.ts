import { FOX as CLEARING } from '../../art/fox';
import { SHEET, SHEET_BETWEEN } from './motes';
import { float, POOL, vector } from './numbers';
import type { Stages } from './source';

const { sheet: { cell, sole, columns, rows, boughs, mask } } = CLEARING;
const PAVING = `
const PAVING = ${vector(CLEARING.wide, CLEARING.high)};
fn onto(p: vec2f) -> vec4f { return clip(its.area.xy + p / PAVING * its.area.zw); }`;

/** Leave enough room west of the feet for the shadow of the lifted hands. */
const FOX = `
${PAVING}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = corner * vec2f(364., 382.) - vec2f(224., 308.);
  return Between(onto(its.pose.xy + p), p);
}`;

const CUB = `
const GRID = ${vector(columns, rows)};
const BOUGHS = ${vector(...boughs)};
const MASK = ${vector(...mask)};
${POOL}
fn figure(q: vec2f, grid: vec2f, level: f32) -> vec4f {
  let p = (q + ${vector(...sole)}) / ${float(cell)};
  if (any(p < vec2f(0.)) || any(p > vec2f(1.))) { return vec4f(0.); }
  let cell = vec2f(wrapped(its.pose.w, grid.x), floor(its.pose.w / grid.x));
  return textureSampleLevel(picture, clamped, (cell + p) / grid, level);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = in.at;
  let grid = select(vec2f(2.), GRID, its.close > .5);
  let pixels = f32(textureDimensions(picture).x) / grid.x;
  let level = clamp(log2(pixels / ${float(cell)} * PAVING.x * frame.grain.x / its.area.z), 0., 2.6);
  let high = its.pose.z;
  let body = figure(q + vec2f(0., high), grid, level);
  // Low afternoon sun, in the direction of the shadow of the stone lantern.
  let h = q.y / .22;
  let shadow = figure(vec2f(q.x + .54 * h, high - h), grid, max(2.5, level)).a;
  let foot = figure(vec2f(q.x, -6.), grid, max(2.3, level)).a;
  let weight = .43 * foot * pool(vec2f(0., q.y / 5.5)) + .26 * pool((q + vec2f(16., -2.)) / vec2f(61., 11.));
  let shade = .32 * shadow + weight * exp(-high * .066);
  let light = its.flash * pool((q + vec2f(10., 106.)) / vec2f(79., 98.));
  let ink = vec4f(body.rgb + vec3f(.23, .16, .10) * body.a * light, body.a);
  var c = ink + vec4f(.16, .13, .23, 1.) * shade * (1. - ink.a);
  let gleam = .44 * light;
  c = mix(c, vec4f(1., .88, .69, 1.), gleam);
  // This mask follows the five-petalled tips as well as the dense heart of the spray.
  let at = (its.pose.xy + q - BOUGHS.xy) / BOUGHS.zw;
  if (its.close > .5 && all(at >= vec2f(0.))) {
    let uv = MASK.xy + clamp(at, vec2f(.008), vec2f(.992)) * MASK.zw;
    c *= 1. - textureSampleLevel(picture, clamped, uv / GRID, level).a;
  }
  return c * its.opacity;
}`;

/** A tight turn round the paws opens into a shower. A run into the flowers sends up a much looser fan. */
const PETALS = `
${PAVING}
${SHEET_BETWEEN}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let spell = its.spray.w > 0.;
  let t = its.spray.z;
  let travel = max(0., t - seed.w * .095);
  let spread = 1. - exp(-travel * 4.);
  let charge = smoothstep(-.6, .02, t);
  let spin = 6.283185 * seed.x + 4.8 * charge + 1.6 * spread;
  if ((spell && sin(spin) < 0.) != (its.behind > 0.)) {
    return Between(vec4f(0., 0., 0., 1.), vec2f(0.), 0., vec2f(0.));
  }
  let side = cos(spin);
  let arc = seed.z * .72 + .28;
  var a = smoothstep(-.6, -.24, t - seed.z * .22) * (1. - smoothstep(.38, 1.28, travel + .22 * seed.y));
  let lift = charge * (52. + seed.y * 76.) + spread * 128. * arc - 230. * travel * travel;
  var path = vec2f(side * (95. - 55. * charge + 132. * spread * arc), 15. * sin(spin) - lift) * its.spray.w;
  if (!spell) {
    a = smoothstep(0., .13, travel) * (1. - smoothstep(.43, 1.18, travel + .26 * seed.w));
    path = vec2f(42. * side + (seed.x - .48) * spread * 363., -spread * 211. * arc + 176. * travel * travel);
  }
  let twist = spin + 6. * t * seed.z;
  let p = corner * 2. - 1.;
  let roll = 8. * t + seed.y * 29.;
  let tilt = cos(roll);
  let size = 2.3 + 5.2 * seed.z;
  let offset = mat2x2f(cos(twist), sin(twist), -sin(twist), cos(twist)) * vec2f(p.x * .84 * tilt, p.y) * size;
  let light = vec2f(.47 + .29 * sin(roll) + .16 * p.x, tilt);
  return Between(onto(its.spray.xy + path + offset), p, a * its.opacity * .68, light);
}`;

export const STAGES = {
  fox: [FOX, CUB], peach: [PETALS, SHEET],
} satisfies Stages;
