import { GROVE, MIST } from '../../life/tails';
import { vector } from './numbers';
import type { Stages } from './source';

/** The cross sections stay parallel even in the tightest curl. Measure the fur across the local tangent. */
const TAILS = `
struct Between {
  @builtin(position) position: vec4f,
  @location(0) stroke: vec4f,
  @location(1) @interpolate(flat) wash: vec3f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) ends: vec4f, @location(2) brush: vec3f, @location(3) wash: vec3f) -> Between {
  let t = corner.x;
  let chord = ends.zw - ends.xy;
  let span = max(length(chord), .001);
  let way = chord / span;
  let across = vec2f(-way.y, way.x);
  let bend = mix(brush.x, brush.y, t);
  let rise = 3. * ((1. - 2. * t) * bend + (brush.y - brush.x) * t * (1. - t)) / span;
  let facing = inverseSqrt(1. + rise * rise);
  let side = (corner.y * 2. - 1.) * 2.2;
  let p = ends.xy + t * chord + across * (3. * t * (1. - t) * bend + side * brush.z);
  let sun = dot(across - way * rise, vec2f(-.61, .79)) * facing;
  return Between(clip(its.origin + p * frame.scale), vec4f(t, side, sun, facing), wash);
}`;

const FUR = `
const BANKS = ${vector(...MIST.map((edge, axis) => edge - GROVE[axis % 2]))};
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position);
  let uv = pixel / frame.pixels;
  let p = (pixel - its.origin) / frame.scale;
  // The peach boughs and the pines stand in front, the dark cliffs beyond the hollow behind.
  let crest = mix(18., 2., smoothstep(-12., 22., p.x));
  let frontmost = textureSampleLevel(front, clamped, uv, 0.).r * smoothstep(crest + 10., crest, p.y);
  let room = min(p - BANKS.xy, BANKS.zw - p);
  let within = smoothstep(0., 12., min(room.x, room.y));
  let t = in.stroke.x;
  let seed = in.wash.y;
  let loose = in.wash.z;
  // Broad pink vapour drifts across all the tails. Finer wisps leave along each one's own curve.
  let mist = textureSampleLevel(grainMap, tiled, p * vec2f(.012, .029) - frame.time * vec2f(.032, .013), 1.).rgb - .5;
  let radius = (.24 + .93 * smoothstep(.07, .58, t)) * (1. - smoothstep(.58, 1.04, t)) + .061;
  let side = in.stroke.y * max(.8, in.stroke.w) / (radius + .3 * loose);
  let curl = textureSampleLevel(grainMap, tiled, vec2f(t * 1.62 - frame.time * .049, side * .47) + seed * .271, 1.).rgb - .5;
  let y = side + .21 * curl.r + (.21 + loose * .64) * mist.g;
  // The undercoat falls away from the spine. Long guard hairs carry the rose into the ivory tip.
  let comb = vec2f(t - .056 * y * y, y * (1.24 - .91 * t) + curl.g * .102);
  let silk = textureSample(grainMap, tiled, comb * vec2f(2.4, 2.19) + seed * .41).rgb - .5;
  let strands = textureSample(grainMap, tiled, comb * vec2f(4.11, 9.7) - seed * .183).rg - .5;
  let tuft = .65 * silk.r + .36 * strands.g + .27 * curl.g;
  let edge = abs(y) + tuft * .58 + .36 * curl.b;
  let cap = smoothstep(.614, .709, t + .152 * tuft + .043 * abs(y));
  let light = clamp(.55 + y * in.stroke.z * .65 + .41 * silk.g + .26 * strands.r + .38 * curl.r, 0., 1.);
  let rose = mix(vec3f(.455, .247, .445), vec3f(1., .756, .777), light);
  let pearl = mix(vec3f(.825, .63, .765), vec3f(1., .978, .914), light);
  let rim = smoothstep(.46, .85, edge) * smoothstep(.64, 1., light) * smoothstep(.41, .14, abs(t - .64));
  let body = mix(mix(rose, pearl, cap), vec3f(1., .935, .857), rim);
  let dry = smoothstep(1.05, .67, edge);
  let wet = smoothstep(1.65, .12, edge + .48 * mist.r);
  let fade = smoothstep(.02, .49, t) * smoothstep(1., .926, t + .041 * tuft);
  let bank = textureSampleLevel(air, clamped, uv, 0.).r;
  let colour = textureSampleLevel(scene, clamped, uv, 2.).rgb;
  let plume = mix(colour, body, .93 - .16 * bank);
  let veiled = clamp(.77 + .58 * mist.b + .35 * curl.b - .68 * loose, 0., 1.);
  let ink = mix(dry, wet, .53 + loose * .46) * fade * (.68 + .118 * cap - .29 * tuft + .32 * rim);
  return vec4f(plume, 1.) * (min(1., ink * in.wash.x * veiled) * its.amount * within * (1. - frontmost));
}`;

export const STAGES = {
  tails: [TAILS, FUR],
} satisfies Stages;
