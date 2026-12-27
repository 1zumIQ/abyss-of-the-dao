import { LABEL, NAME_ROOM } from '../contract';
import { DUSK } from './numbers';

/** What stands around a sign, softened as a stylesheet softens a shadow: a rectangle of half this size, and how far from its middle a spot lies. */
const SOFTENED = `
fn erf(x: f32) -> f32 { let a = abs(x); let b = 1. + a * (.278393 + a * (.230389 + a * (.000972 + a * .078108))); let c = b * b; return sign(x) * (1. - 1. / (c * c)); }
fn softened(at: vec2f, half_: vec2f, blur: f32) -> f32 {
  let wide = max(blur, .01) * .70711; let near = (half_ - at) / wide; let far = (half_ + at) / wide;
  return .25 * (erf(near.x) + erf(far.x)) * (erf(near.y) + erf(far.y));
}
/** Lays one colour over another; both have their alpha multiplied in. */
fn over(top: vec4f, below: vec4f) -> vec4f { return top + below * (1. - top.a); }
const DARK = vec3f(.0196, .0314, .0588);
${DUSK}
`;

/** The dark on which an inscription stands: a gradient over the side of the picture where it is told. */
export const SCRIM = `
fn fall(t: f32, from_: f32, to_: f32) -> f32 { return clamp((t - from_) / (to_ - from_), 0., 1.); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let x = in.at.x; let y = in.at.y;
  let aside = .76 - .02 * fall(x, 0., .25) - .17 * fall(x, .25, .5) - .35 * fall(x, .5, .75) - .22 * fall(x, .75, 1.);
  let below = .86 - .06 * fall(y, 0., .4) - .30 * fall(y, .4, .7) - .50 * fall(y, .7, 1.);
  let dark = mix(aside, below, its.up) * its.amount;
  return vec4f(vec3f(.0196, .0314, .0588) * dark, dark);
}
`;

/** Recorded distances, dashed. Each is a band wide enough for its soft sides, and a circle finds its line again in every pixel. */
export const RULES = `
struct Between { @builtin(position) position: vec4f, @location(0) spot: vec2f, @location(1) along: f32, @location(2) aside: f32, @location(3) @interpolate(flat) ends: vec4f, @location(4) @interpolate(flat) round: f32 }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) ends: vec4f, @location(2) round: f32) -> Between {
  let side = corner.y * 2. - 1.; let wide = 4. * frame.ratio;
  // A circle begins in the east and runs to the south.
  let turn = corner.x * 6.2831853; let out = vec2f(cos(turn), -sin(turn));
  let way = ends.zw - ends.xy; let long = max(length(way), .001); let across = vec2f(-way.y, way.x) / long;
  let spot = select(mix(ends.xy, ends.zw, corner.x) + across * side * wide, ends.xy + out * (ends.z + side * wide), round > .5);
  return Between(clip(spot), spot, select(long * corner.x, turn * ends.z, round > .5), side * wide, ends, round);
}
`;
export const RULED = `
${DUSK}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let off = select(abs(in.aside), abs(distance(in.spot, in.ends.xy) - in.ends.z), in.round > .5);
  let place = in.along - 12. * frame.ratio * floor(in.along / (12. * frame.ratio));
  let dash = clamp(.5 + min(place, 7. * frame.ratio - place), 0., 1.);
  let shown = clamp(.5 + .7 * frame.ratio - off, 0., 1.) * dash * its.amount * (1. - dusk(pixelOf(in.position)));
  return vec4f(vec3f(.9255, .8235, .5490) * shown, shown);
}
`;

/** The marks of the places: diamonds with a dark rim and a shadow. */
export const DIAMONDS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) look: vec2f, @location(2) @interpolate(flat) fill: vec4f, @location(3) @interpolate(flat) rims: vec4f, @location(4) @interpolate(flat) shade: vec4f, @location(5) @interpolate(flat) line: f32 }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) where_: vec4f, @location(2) fill: vec4f, @location(3) rims: vec4f, @location(4) shade: vec4f, @location(5) line: f32) -> Between {
  let reach = fill.w + max(max(rims.y, rims.w), max(line + 1., shade.y + shade.x * 2.5 + shade.w)) + 1.;
  let at = (corner * 2. - 1.) * reach;
  // It stands on its corner, and rows run south on the page.
  return Between(clip(where_.xy + vec2f(at.x - at.y, -at.x - at.y) * .70711 * where_.z), at, where_.zw, fill, rims, shade, line);
}
`;
export const DIAMOND = `
${SOFTENED}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let out = max(abs(in.at.x), abs(in.at.y)) - in.fill.w; let fine = in.look.x;
  /** How much of a pixel lies less than so far outside of the diamond. */
  let body = clamp(.5 - out * fine, 0., 1.);
  let shadow = softened(in.at - in.shade.w, vec2f(in.fill.w + in.shade.y), in.shade.x) * in.shade.z;
  var color = vec4f(DARK * shadow, shadow);
  let golden = clamp(.5 - (out - in.rims.w) * fine, 0., 1.) * step(.01, in.rims.w); color = over(vec4f(.9529, .8627, .6157, 1.) * golden, color);
  let dark = clamp(.5 - (out - in.rims.y) * fine, 0., 1.) * in.rims.z; color = over(vec4f(vec3f(.0392, .0588, .0902) * dark, dark), color);
  let inner = clamp(.5 - (out + in.rims.x) * fine, 0., 1.);
  color = over(vec4f(mix(vec3f(.9412, .8902, .7490), in.fill.rgb, select(1., inner, in.rims.x > 0.)), 1.) * body, color);
  let line = clamp(.5 + min(out - in.line, in.line + 1. - out) * fine, 0., 1.) * step(.01, in.line);
  return over(vec4f(.9529, .8627, .6157, 1.) * line, color) * in.look.y * (1. - dusk(pixelOf(in.position)));
}
`;

/** The names, from the sheet on which the page has drawn them. */
export const NAMES = `
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) look: vec2f, @location(2) @interpolate(flat) box: vec4f, @location(3) @interpolate(flat) cell: vec4f,
  @location(4) @interpolate(flat) ink: vec4f, @location(5) @interpolate(flat) label: vec4f, @location(6) @interpolate(flat) how: vec4f, @location(7) @interpolate(flat) sheen: f32,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) where_: vec4f, @location(2) box: vec4f, @location(3) cell: vec4f, @location(4) ink: vec4f, @location(5) label: vec4f, @location(6) how: vec4f, @location(7) sheen: f32) -> Between {
  let at = (corner * 2. - 1.) * (box.xy + ${NAME_ROOM}.);
  return Between(clip(where_.xy + vec2f(at.x, -at.y) * where_.z), at, where_.zw, box, cell, ink, label, how, sheen);
}
`;
export const LETTERED = `
${SOFTENED}
fn rounded(at: vec2f, half_: vec2f, corner: f32) -> f32 { let q = abs(at) - half_ + corner; return length(max(q, vec2f(0.))) + min(max(q.x, q.y), 0.) - corner; }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let at = in.at; let half_ = in.box.xy; let fine = in.look.x;
  let room = abs(at) - half_ - in.box.z;
  let written = textureSampleLevel(letters, clamped, in.cell.xy + (at + half_ + in.box.z) * in.cell.zw, 0.).rg * step(max(room.x, room.y), 0.);
  let body = clamp(.5 - rounded(at, half_, ${LABEL.corner}.) * fine, 0., 1.);
  // A label throws its shadow only around itself.
  let rim = clamp(.5 - rounded(at, half_ + 1., ${LABEL.corner + 1}.) * fine, 0., 1.) * (1. - body) * in.how.x * .18;
  let fallen = softened(at - vec2f(0., 6.), half_ - 4., 8.) * (1. - body) * in.how.x;
  var color = over(vec4f(vec3f(.9686, .9412, .8706) * rim, rim), vec4f(0., 0., 0., fallen));
  color = over(vec4f(in.label.rgb, 1.) * in.label.a * body, color);
  let shadow = written.g * in.ink.a; color = over(vec4f(DARK * shadow, shadow), color);
  color = over(vec4f(in.ink.rgb, 1.) * written.r, color);
  let gleam = max(1. - abs(at.x - in.sheen) / ${LABEL.sheen / 2}., 0.) * in.how.w * body; color = over(vec4f(.9529, .8627, .6157, 1.) * gleam, color);
  // It is written away from its mark, or opens to both sides from its middle.
  let way = select(at.x * in.box.w + half_.x, abs(at.x), in.box.w == 0.);
  return color * clamp((in.how.y - way) / in.how.z, 0., 1.) * in.look.y * (1. - dusk(pixelOf(in.position)));
}
`;
