import { CHEST_SHEET } from '../../art/chest';
import { float, POOL, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

const { coffer: { cell, foot }, people: { airborne }, quiet: { grid, runs: { fringe } }, scale } = CHEST_SHEET;

/** A drawing over its spot on the ground, in pixels of the sheet to the right and down, with room for the shadow that it casts. */
const COFFER = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let low = -its.cell.zw - vec2f(16., 16. + its.high);
  let q = mix(low, its.cell.xy - its.cell.zw + vec2f(56., 30.), corner);
  return Between(clip(its.foot + q * vec2f(1., -1.) * its.unit), q);
}`;

const LACQUER = `
const PAW = ${vector(...foot)};
const CELL = ${vector(...cell)};
const TURF = ${vector(...grid)};
/** The middle of someone in the air, over the spot. */
const MIDDLE = vec2f(0., ${float(-airborne * scale)});
${POOL}
fn drawing(q: vec2f, level: f32) -> vec4f {
  let p = (q + its.cell.zw) / its.cell.xy;
  if (any(p < vec2f(0.)) || any(p > vec2f(1.))) { return vec4f(0.); }
  let row = floor(its.pose / its.grid.x);
  return textureSampleLevel(picture, clamped, (vec2f(its.pose - row * its.grid.x, row) + clamp(p, vec2f(.004), vec2f(.996))) / its.grid, level);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = in.at;
  let fine = f32(textureDimensions(picture).x) / (its.grid.x * its.cell.x);
  let level = clamp(log2(fine * frame.grain.x / its.unit), 0., 3.);
  let v = q + vec2f(0., its.high) - MIDDLE;
  var body = drawing(MIDDLE + mat2x2f(its.turn.x, its.turn.y, -its.turn.y, its.turn.x) * v, level);
  // The blades before the paws are part of the ground, which shows through where they stand.
  let beside = (vec2f(q.x + its.beside, q.y) + PAW) / CELL;
  var hidden = 0.;
  if (its.high < 1. && all(beside > vec2f(0.)) && all(beside < vec2f(1.))) {
    hidden = textureSampleLevel(home, clamped, (vec2f(${float(fringe.from % grid[0])}, ${float(Math.floor(fringe.from / grid[0]))}) + beside) / TURF, 0.).a;
  }
  body *= 1. - hidden;
  // Daylight comes over the ribs from the upper left, so a short soft shadow falls towards the reader and to the right.
  let h = max(0., q.y) / .2;
  let thrown = drawing(vec2f(q.x - .5 * h, -h), max(2.6, level)).a * smoothstep(-1., 3., q.y) * max(0., 1. - h / 150.);
  let under = pool((q - its.shade.xy) / its.shade.zw);
  let shade = (.36 * thrown + .56 * under) * exp(-.024 * its.high) * (1. - .6 * hidden * smoothstep(7., 1., q.y));
  // Gold light from the open lid catches whoever turns towards it.
  let lit = its.warm * smoothstep(34., -30., q.x) * smoothstep(8., -60., q.y);
  body = vec4f(body.rgb + vec3f(.26, .16, .03) * lit * body.a, body.a);
  return (body + vec4f(.055, .095, .12, 1.) * shade * (1. - body.a)) * its.opacity;
}`;

/** The light that falls out of the gap: a pool on the turf and a softer one in the air. It is added to what is there. */
const GOLD = `
${POOL}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = vec2f(in.at.x, in.at.y) * vec2f(9., 7.) - vec2f(3., 5.2);
  let spill = .17 * pool((p - vec2f(1.5, -.05)) / vec2f(2.1, .42));
  let haze = .25 * pool((p - vec2f(1.1, -2.1)) / vec2f(1.6, 1.15));
  let flicker = .92 + .05 * sin(frame.time * 7.) + .03 * sin(frame.time * 11.3);
  return vec4f(vec3f(1., .69, .25) * (spill + haze) * flicker * its.amount, 0.);
}`;

/** A coin in two passes: the shadow under it, then the coin. */
const COINS = `
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) coin: vec4f, @location(2) @interpolate(flat) turned: vec2f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) place: vec4f, @location(2) coin: vec4f) -> Between {
  let q = (corner * 2. - 1.) * 2.4;
  return Between(clip(place.xy + q * place.z), q, coin, vec2f(cos(coin.y), sin(coin.y)));
}`;

const CASH = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let face = in.coin.x; let p = in.at;
  if (face == 0.) { return vec4f(.05, .085, .1, 1.) * .5 * in.coin.w * exp(-dot(p * vec2f(.9, 2.6), p * vec2f(.9, 2.6))); }
  let wide = max(.16, abs(face));
  let soft = 1.7 * fwidth(p.x);
  let flat_ = p / vec2f(1., wide);
  let r = length(flat_);
  // The edge of the metal shows below the face as far as that leans back.
  let edge = length((p + vec2f(0., .2 * (1. - wide) + .04)) / vec2f(1., wide));
  let body = 1. - smoothstep(1. - soft, 1. + soft / wide, min(r, edge));
  let u = mat2x2f(in.turned.x, in.turned.y, -in.turned.y, in.turned.x) * flat_;
  let hole = 1. - smoothstep(.24, .24 + 1.4 * soft, max(abs(u.x), abs(u.y)));
  let ring = smoothstep(.62, .74, r) * smoothstep(1., .86, r);
  var gold = mix(vec3f(.56, .42, .20), vec3f(.86, .74, .42), clamp(.55 + .34 * flat_.y - .3 * flat_.x, 0., 1.));
  gold = mix(gold, vec3f(.93, .84, .55), .4 * ring);
  gold = mix(gold, vec3f(.30, .24, .14), max(.7 * hole, smoothstep(.94, 1.06, r)));
  let star = exp(-abs(p.x) * 5.) * exp(-abs(p.y) * 26.) + exp(-abs(p.y) * 5.) * exp(-abs(p.x) * 26.) + .5 * exp(-dot(p, p) * 5.);
  let shine = in.coin.z;
  return (vec4f(gold * (1. + .3 * shine), 1.) * body + vec4f(vec3f(1., .93, .68) * star * shine * .9, 0.)) * in.coin.w;
}`;

/** Blades, crumbs and a breath of dust where something lands hard. Each flies once and is gone when it is down again. */
const TURF = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) paint: vec4f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let side = sign(seed.x - .5);
  let out = side * (.35 + abs(seed.x - .5) * 2.2);
  let t = its.age - .05 * seed.w;
  let dust = seed.w > .74;
  let speed = its.hard * (1.3 + 2.2 * seed.y);
  var at = vec2f(out * (1. + (.7 + seed.z) * its.hard * (1. - exp(-3.2 * max(0., t)))), speed * t - 6.4 * t * t);
  var size = vec2f(.05 + .085 * seed.z, .024);
  var ink = vec4f(mix(vec3f(.42, .53, .24), vec3f(.68, .75, .41), seed.y), 1.);
  if (seed.z < .2) { ink = vec4f(.46, .39, .29, 1.); size = vec2f(.034); }
  var shown = smoothstep(0., .02, t) * smoothstep(-.12, .02, at.y);
  if (dust) {
    at = vec2f(out * (1. + 1.5 * (1. - exp(-3. * max(0., t)))), .08 + .5 * t * seed.y);
    size = vec2f(.3 + .75 * t, .16 + .42 * t);
    ink = vec4f(.72, .74, .68, 1.) * .2 * smoothstep(.85, .1, t);
    shown = smoothstep(0., .05, t);
  }
  let spin = (seed.x * 9. + t * 14. * side) * select(1., 0., dust);
  let q = corner * 2. - 1.;
  let blade = mat2x2f(cos(spin), sin(spin), -sin(spin), cos(spin)) * (q * size);
  return Between(clip(its.foot + (at + blade) * frame.scale), q, vec4f(ink.rgb, ink.a * select(1., -1., dust)) * shown * its.opacity);
}`;

const CRUMB = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let r = dot(in.at, in.at);
  if (in.paint.a < 0.) { return vec4f(in.paint.rgb, -in.paint.a) * exp(-3. * r) * smoothstep(1., .6, r); }
  return in.paint * smoothstep(1., .55, r);
}`;

export const STAGES = {
  coffer: [COFFER, LACQUER], gold: [RECTANGLE, GOLD], coins: [COINS, CASH], turf: [TURF, CRUMB],
} satisfies Stages;
