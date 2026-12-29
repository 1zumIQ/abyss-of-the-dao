import { BRUSH } from './brush';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

/** The ridge tiles, upturned corners and the finial at the bend stand in front of figures and vapour alike. */
const ROOF = `
fn beyondRoof(p: vec2f) -> f32 {
  let x = p.x;
  let ledge = -8.16 + 1.13 * smoothstep(1.78, .07, abs(x + 8.46)) - 4.8 * smoothstep(-8.6, -12.85, x);
  let climb = x + 2.36;
  let up = -3.14 + climb * (.6 + .217 * climb);
  let ridge = 1.45 + .014 * (x - 7.2) * (x - 7.2);
  let curl = length((p - vec2f(1.72, 2.76)) * vec2f(1.14, .93));
  let finial = 1.5 + 1.34 * smoothstep(.94, .16, abs(x - 1.58));
  let top = min(up, max(ridge, finial));
  let slate = smoothstep(-2.64, -2.12, x) * smoothstep(top + .11, top - .11, p.y);
  return smoothstep(ledge - .1, ledge + .06, p.y) * (1. - slate) * smoothstep(.78, .93, curl);
}
`;

const PEACHES = `
${ROOF}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position);
  let p = (pixel - its.origin) / frame.scale;
  var show = beyondRoof(p);
  // The low flowering bough at the gate and the hanging flowers across the last turn.
  if (p.x < -11. || p.x > 15.5) {
    let c = textureSampleLevel(scene, clamped, pixel / frame.pixels, 0.).rgb;
    let flower = smoothstep(.035, .13, c.r - c.g) * smoothstep(.04, -.035, c.g - c.b);
    let branch = smoothstep(-5.6, -9.3, p.y) + smoothstep(15.5, 16.2, p.x) * smoothstep(7.8, 9.1, p.y);
    show *= 1. - flower * branch;
    show *= smoothstep(-26., -23.2, p.x) * smoothstep(21.6, 20.6, p.x);
  }
  let ink = pigment(in);
  let distance = smoothstep(11., 21., p.x);
  let light = mix(vec3f(.65, .55, .61), vec3f(.59, .68, .75), distance);
  let cloth = mix(ink.rgb, light * ink.a, .075 + .18 * distance);
  return vec4f(cloth, ink.a) * (its.amount * show);
}`;

/** Three wisps of spray pass up the gully behind the eaves. The sun picks out their upper edges. */
const PEACH_MIST = `
${ROOF}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = (in.at - .5) * its.area.zw / frame.scale;
  let t = its.since - 6.;
  let wide = textureSampleLevel(grainMap, tiled, p * vec2f(.038, .056) - t * vec2f(.049, .043), 1.).rgb - .5;
  let curl = textureSampleLevel(grainMap, tiled, (p + 1.5 * wide.gb) * vec2f(.079, .12) - t * vec2f(.038, .081), 0.).rgb - .5;
  let w = wide.r * 2.1 + curl.g * 1.04;
  let q = p - vec2f(.93 + t * .59, .84 + t * .96);
  let bank = vec2f(q.x + 1.5 * wide.g, q.y - .24 * q.x + w);
  let body = smoothstep(1.16, .19, length(bank / vec2f(6.83, 6.24)) - .21 * wide.b - .1 * curl.b);
  let high = smoothstep(1., .12, length((bank - vec2f(-3.8, 2.76)) / vec2f(10.1, 3.02)));
  let low = smoothstep(1., .14, length((bank - vec2f(3.4, -2.48)) / vec2f(8.6, 2.35)));
  let roll = clamp(.39 + .4 * wide.r + .27 * curl.b + bank.y * .043, 0., 1.);
  let edge = max(abs(in.at.x - .5), abs(in.at.y - .5));
  let cover = min(1., body * (1.14 + .28 * wide.b) + (.54 * high + .51 * low) * (.8 + w * .63));
  let cloud = mix(vec3f(.44, .53, .66), vec3f(.98, .89, .95), roll);
  return vec4f(cloud, 1.) * (its.amount * cover * smoothstep(.5, .39, edge) * beyondRoof(p));
}`;

export const STAGES = {
  peaches: [BRUSH, PEACHES], peachMist: [RECTANGLE, PEACH_MIST],
} satisfies Stages;
