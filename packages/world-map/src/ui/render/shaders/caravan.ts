import { RIM, SCALE } from '../../art/caravan';
import { BRUSH } from './brush';
import { float } from './numbers';
import type { Stages } from './source';

/** Shade the sand once, even where rope, saddlecloth and pannier overlap. */
const CARAVAN = `
fn rimAt(x: f32) -> f32 {
  ${RIM.slice(1).map(([x, y], i) => {
    const [u, v] = RIM[i];
    return `if (x < ${float(x)}) { return ${float(v)} + (x - ${float(u)}) * ${float((y - v) / (x - u))}; }`;
  }).join('\n  ')}
  return 0.;
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position);
  let p = (pixel - its.origin) * vec2f(1., -1.) * (${float(SCALE)} / frame.scale);
  let sand = textureSampleLevel(scene, clamped, pixel / frame.pixels, 0.).rgb;
  let grain = textureSampleLevel(grainMap, tiled, p * vec2f(.024, .092), 0.).rgb - .5;
  let rim = rimAt(p.x) - p.y;
  let feather = max(2., fwidth(rim));
  let show = smoothstep(-feather, feather, rim + grain.g * 2.) * its.amount;
  let shade = its.shade;
  var mark = in;
  mark.along.y += (grain.r + grain.b * .54) * (.048 + .012 * shade) * frame.scale;
  let ink = pigment(mark);
  let distance = smoothstep(1070., 1340., p.x);
  let light = mix(vec3f(.88, .91, .93), vec3f(.73, .78, .81), distance);
  let cloth = mix(ink.rgb * light * (1. + .39 * grain.g), sand * ink.a, .15 + .19 * distance);
  let shadow = sand * vec3f(.47, .5, .54) + vec3f(.032, .04, .052) + grain.r * .034;
  let colour = mix(cloth, shadow * ink.a, smoothstep(.1, .94, shade));
  let sun = (1. - smoothstep(.0, .29, abs(shade - .5))) * ink.a;
  return vec4f(colour + vec3f(.29, .23, .13) * sun, ink.a) * show * smoothstep(.032, .18, abs(shade - .5));
}`;

export const STAGES = {
  caravan: [BRUSH, CARAVAN],
} satisfies Stages;
