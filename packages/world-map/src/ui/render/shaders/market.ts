import type { Stages } from './source';
/** Both sheets have four square cells across. The lights take a single row, and the walks use the whole height. */
const MARKET = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) tint: vec4f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) area: vec4f, @location(2) pose: vec4f) -> Between {
  let lamp = pose.y < 0.;
  let size = vec2f(textureDimensions(picture));
  let at = (vec2f(pose.x, max(0., pose.y)) + corner) * vec2f(1., size.x / size.y) * .25;
  let ink = mix(vec3f(.46, .60, .71), vec3f(.99, .89, .76), pose.w);
  return Between(clip(area.xy + corner * area.zw), at, vec4f(select(ink, vec3f(1.), lamp), 1.) * pose.z);
}`;

const STALLS = `
@fragment fn fragment(in: Between) -> @location(0) vec4f { return textureSample(picture, clamped, in.at) * in.tint; }
`;

export const STAGES = {
  market: [MARKET, STALLS],
} satisfies Stages;
