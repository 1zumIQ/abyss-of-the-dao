import { BOTTLE as drawing } from '../../art/bottle';
import { CORK_FLIGHT, LIP } from '../../life/bottle';
import { float, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

const { width, height, left, axis, pivot, scale, mouth, stopper } = drawing.glass;

/** The two pieces share a sheet. Carry the waterline straight across both, even as they turn. */
const BOTTLE = `
const SHEET = ${vector(width, height)};
const DENSITY = ${float(scale)};
fn upright(p: vec2f, angle: f32) -> vec2f {
  let turn = vec2f(cos(angle), sin(angle));
  return vec2f(dot(p, turn), dot(p, vec2f(turn.y, -turn.x)));
}
fn vessel(p: vec2f) -> vec4f {
  var q = upright(p - its.glass.xy, its.glass.z) * DENSITY;
  // Two frayed ends catch the breeze. The knot is fixed under the lip.
  let loose = smoothstep(-120., -393., q.x) * smoothstep(-89., -217., q.y);
  q.y += loose * (31. * sin(frame.time * 4.6 + q.x * .018) + 16. * sin(frame.time * 2.7 + q.x * .01));
  let uv = (q + ${vector(axis - left, pivot)}) / SHEET;
  let margin = min(uv, vec2f(.75, 1.) - uv);
  let ink = textureSample(picture, clamped, uv) * smoothstep(0., .026, min(margin.x, margin.y));
  // At the back of the lip the folded paper has already cleared the glass.
  let neck = smoothstep(111., 92., abs(q.x)) * smoothstep(${float(mouth - pivot + 35)}, ${float(mouth - pivot + 14)}, q.y);
  let passing = smoothstep(.39, .51, its.cork.w) * smoothstep(1.12, .91, its.cork.w);
  return ink * (1. - neck * passing);
}
fn glimmer(q: vec2f) -> f32 {
  let d = length(q);
  let cross = min(abs(q.x - .17 * q.y), abs(q.y + .17 * q.x));
  return exp(-d * 3.) * .47 + exp(-cross * 21. - d * 1.95);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = (in.at - .5) * its.area.zw / frame.scale;
  let t = frame.time;
  let n = textureSampleLevel(grainMap, tiled, p * vec2f(.051, .164) - vec2f(t * .082, t * .034), 0.).rgb - .5;
  let chop = .083 * sin(p.x * 2.8 - t * 3.1) + n.r * .19 + n.b * .16;
  let line = p.y + .46 + chop;
  let deep = smoothstep(.04, -.21, line);
  let high = p + deep * vec2f(n.g * .42, .18 + n.b * .13);
  let vial = vessel(high);
  let q = upright(high - its.cork.xy, its.cork.z) * (DENSITY / 1.24);
  let plug = textureSample(picture, clamped, (q + ${vector(stopper[0] - left, stopper[1])}) / SHEET) * smoothstep(108., 94., max(abs(q.x), abs(q.y)));
  let age = its.cork.w - ${float(CORK_FLIGHT)};
  let cork = plug * smoothstep(.85, .19, age);
  let rimHeight = upright(high - its.glass.xy, its.glass.z).y + ${float(LIP)};
  let glass = mix(cork + vial * (1. - cork.a), vial + cork * (1. - vial.a), smoothstep(.13, .2, rimHeight));
  let above = mix(glass, cork + vial * (1. - cork.a), smoothstep(0., .06, its.cork.w));
  let wet = mix(1., .38 * smoothstep(-1.51, -.23, line), deep);
  var paint = above * vec4f(mix(vec3f(.9, .98, 1.), vec3f(.33, .74, .86), deep), 1.) * wet;
  // Broken strokes of reflected green below, and a thin run of foam along the shoulder.
  let reflection = vessel(vec2f(p.x + n.b * 1.25, -.84 - .92 * p.y + n.g * .9));
  let shade = vec2f(p.x - .4, line * 3.);
  let shadow = .61 * exp(-dot(shade, shade) * .43);
  let wake = reflection * vec4f(.52, .89, .95, 1.) * (deep * .27 * (.77 + n.g));
  paint += (1. - paint.a) * (wake + vec4f(.015, .085, .15, 1.) * shadow * (1. - wake.a));
  let swell = length(vec2f(p.x - .27, line * 3.7)) + n.g * .51;
  let side = abs(swell - 2.02 - .19 * sin(t * 2.37));
  let drop = length(vec2f(p.x - its.cork.x, line * 3.5)) + n.b * .28;
  let ring = smoothstep(.16, .015, abs(drop - 2.58 * age)) * smoothstep(1., .04, age) * step(0., age);
  let fringe = smoothstep(.148, .016, abs(line)) * smoothstep(2.64, 1.5, abs(p.x - .38));
  let foam = clamp((fringe + .58 * smoothstep(.27, .015, side) + ring) * (.59 + n.r + .81 * n.g), 0., 1.);
  paint = mix(paint, vec4f(.78, .94, .99, 1.), foam);
  let rim = upright(p - its.glass.xy, its.glass.z) - ${vector(-.69, -LIP)};
  let flash = pow(.5 + .5 * sin(t * 2.37), 12.);
  let gleam = glimmer(rim * clamp(frame.scale / 5., .55, 1.)) * (.18 + .69 * flash + its.gaze * .95) * (1. - deep);
  return (paint + vec4f(1., .87, .57, 0.) * gleam) * its.opacity;
}`;

/** Each small triangle is drawn to the last hairline even at the edge of a turn. Distances to the three folds in pixels. */
const CREASES = `
struct Between {
  @builtin(position) position: vec4f,
  @location(0) sides: vec3f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) ink: vec4f,
}
fn across(a: vec2f, b: vec2f) -> f32 { return a.x * b.y - a.y * b.x; }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) base: vec4f, @location(2) tip: vec2f, @location(3) ink: vec4f) -> Between {
  let a = base.xy * frame.scale;
  let b = base.zw * frame.scale;
  let c = tip * frame.scale;
  let q = mix(min(a, min(b, c)) - 2., max(a, max(b, c)) + 2., corner);
  let area = across(b - a, c - a);
  let d = vec3f(across(c - b, q - b), across(a - c, q - c), across(b - a, q - a)) * select(-1., 1., area > 0.);
  let sides = d / max(vec3f(.001), vec3f(length(c - b), length(a - c), length(b - a)));
  return Between(clip(its.origin + q), sides, d.yz / max(.001, abs(area)), ink);
}`;

const PAPER = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let d = min(in.sides.x, min(in.sides.y, in.sides.z));
  let fibre = textureSampleLevel(grainMap, tiled, in.uv * vec2f(.53, .32), 0.).rg - .5;
  let aa = max(.74, frame.grain.x * .55);
  let cover = smoothstep(-aa, aa * .29, d + fibre.g * .31);
  let light = smoothstep(.0, .83, in.uv.y);
  var ink = in.ink.rgb * (.93 + .09 * light + .095 * fibre.r + .052 * fibre.g);
  // The vermilion seal and the fine gilt rule belong to the paper, so both foreshorten with it.
  if (in.ink.w > .5) {
    let seal = length((in.uv - vec2f(.23, .48)) * vec2f(1., 1.72));
    let stamp = smoothstep(.115, .089, seal + .017 * fibre.r);
    let rule = smoothstep(.014, .004, abs(in.uv.y - .73)) * .87;
    ink = mix(ink, vec3f(.78, .21, .125), stamp);
    ink = mix(ink, vec3f(.94, .67, .31), rule);
  }
  let rim = smoothstep(1.65 * aa, 0., d);
  ink = mix(ink, vec3f(.39, .27, .19), .45 * rim);
  ink = mix(ink, vec3f(1., .97, .81), .51 * smoothstep(1.12, .03, abs(in.sides.y - 1.1)));
  // The lantern is behind the bird. Only the thin edge of a fold transmits the light.
  ink = mix(ink, ink * vec3f(.94, .88, .81) + vec3f(.13, .1, .04) * rim, its.lamp);
  return vec4f(ink, 1.) * (its.opacity * cover);
}`;

export const STAGES = {
  bottle: [RECTANGLE, BOTTLE], paperCrane: [CREASES, PAPER],
} satisfies Stages;
