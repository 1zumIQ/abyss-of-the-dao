import { BRIDGE_SCALE, WEDDING_SHEET } from '../../art/wedding';
import { float, LUMA, vector } from './numbers';
import type { Stages } from './source';

const { cell, foot, steps, rows, mask } = WEDDING_SHEET;

/** The men, the box between them and both ends of each pole all use the same paving as the tracing. */
const WEDDING = `
const GRID = ${vector(steps, rows.length + mask.high)};
const CELL = ${float(cell)};
struct Between {
  @builtin(position) position: vec4f, @location(0) uv: vec2f, @location(1) stone: vec2f,
  @location(2) @interpolate(flat) pose: vec4f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) spot: vec4f, @location(2) pose: vec4f, @location(3) down: vec2f) -> Between {
  let q = corner * CELL - ${vector(cell / 2, foot)};
  let at = spot.xy + q.x * spot.zw + q.y * down;
  let p = its.origin + at * vec2f(1., -1.) * (frame.scale / ${float(BRIDGE_SCALE)});
  let stone = (at - ${vector(mask.x, mask.y)}) / CELL + ${vector(mask.column, rows.length)};
  let uv = (floor(pose.xy) + corner) / GRID;
  return Between(clip(p), uv, stone / GRID, pose);
}`;

const ROAD = `
${LUMA}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let next = select(1., 1. - GRID.x, in.pose.x >= GRID.x - 1.);
  let a = textureSample(picture, clamped, in.uv);
  let b = textureSample(picture, clamped, in.uv + vec2f(next / GRID.x, 0.));
  let paint = mix(a, b, smoothstep(.15, .85, fract(in.pose.x)));
  let stone = clamp(in.stone, ${vector(mask.column + .1, rows.length + .1)} / GRID, 1. - vec2f(.1) / GRID);
  let cover = textureSample(picture, clamped, stone).a;
  let light = mix(vec3f(.63, .72, .8), vec3f(1.05, .97, .86), in.pose.w);
  let colour = mix(vec3f(dot(paint.rgb, LUMA)), paint.rgb, .9) * light + vec3f(.025, .05, .065) * paint.a;
  // Leave the last few hairs of a cell clear even when a coarser level includes ink from its neighbour.
  let edge = abs(fract(in.uv * GRID) - .5);
  let margin = smoothstep(.5, .45, max(edge.x, edge.y));
  return vec4f(colour, paint.a) * (its.opacity * in.pose.z * margin * (1. - cover));
}`;

export const STAGES = {
  wedding: [WEDDING, ROAD],
} satisfies Stages;
