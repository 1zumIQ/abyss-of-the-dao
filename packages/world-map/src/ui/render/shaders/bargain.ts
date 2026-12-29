import { BARGAIN, STREET_SCALE } from '../../art/bargain';
import { float, vector } from './numbers';
import type { Stages } from './source';

const { cell, sole, chase: { grid, roof: [x, y, across, down] } } = BARGAIN;

/** Turn the blade about the soles, leaving room behind the hilt for a fading brush of light. */
const RIDER = `
const CELL = ${vector(...cell)};
const GRID = ${vector(...grid)};
const FOOT = ${vector(...sole)};
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) street: vec2f,
}
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let q = corner * (CELL + vec2f(94., 46.)) - FOOT - vec2f(94., 0.);
  let angle = its.rider.z;
  let axis = vec2f(cos(angle), sin(angle));
  let along = axis * q.x + vec2f(-axis.y, axis.x) * q.y;
  let street = its.rider.xy + its.rider.w * vec2f(its.side, 1.) * along;
  let p = its.origin + street * vec2f(1., -1.) * (frame.scale / ${float(STREET_SCALE)});
  return Between(clip(p), q, street);
}`;

const EAVES = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let uv = (in.at + FOOT) / CELL;
  let cell = vec2f(wrapped(its.pose, GRID.x), floor(its.pose / GRID.x));
  let level = clamp(log2(f32(textureDimensions(picture).x) * frame.grain.x * ${float(STREET_SCALE)} / (CELL.x * GRID.x * frame.scale * its.rider.w)), 0., 2.8);
  var ink = vec4f(0.);
  if (all(uv > vec2f(.015)) && all(uv < vec2f(.985))) {
    ink = textureSampleLevel(picture, clamped, (cell + uv) / GRID, level);
  }
  // Two threads part in the slipstream. The shopkeeper leaves a much shorter, amber stroke.
  let span = select(135., 82., its.shop > .5);
  let t = clamp((-in.at.x - 12.) / span, 0., 1.);
  let d = in.at.y - 2. - t * t * its.bend;
  let line = exp(-abs(d) * .96) + .53 * exp(-abs(d + 1. + t * 6.) * 1.5);
  let streak = (.25 * exp(-d * d * .024) + .7 * line) * (1. - t) * its.light * smoothstep(0., .17, t);
  let hue = mix(vec3f(.72, .98, 1.), vec3f(1., .77, .36), its.shop);
  ink += vec4f(hue, 1.) * streak * (1. - ink.a);
  // A little of the light of the stair between the ridges. The shadow stays level when a blade banks.
  let flat = in.street - its.rider.xy;
  let foot = (flat - vec2f(8., 19.)) / vec2f(28., 6.);
  let shade = .32 * exp(-dot(foot, foot));
  let sun = smoothstep(985., 1170., its.rider.x);
  ink = vec4f(ink.rgb + vec3f(.095, .082, .052) * (sun * ink.a), ink.a);
  ink += vec4f(.1, .16, .2, 1.) * shade * (1. - ink.a) * its.light;
  if (its.behind > .5) {
    let spot = (in.street - ${vector(x, y)}) / CELL;
    let roof = clamp(spot, vec2f(.05), ${vector(across, down)} - vec2f(.05));
    let cover = textureSampleLevel(picture, clamped, (roof + ${vector(0, grid[1] - down)}) / GRID, level).a;
    ink *= (1. - cover) * .95;
  }
  return ink;
}`;

export const STAGES = {
  bargain: [RIDER, EAVES],
} satisfies Stages;
