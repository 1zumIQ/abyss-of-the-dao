import { BRUSH } from './brush';
import type { Stages } from './source';

/** Edge of the willow over the stone, and the broken waterline through which a catch passes. */
const FISHING = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position);
  let p = (pixel - its.origin) / frame.scale;
  let wave = .055 * sin(p.x * 4. + frame.time * 4.) + .031 * sin(p.x * 8.1 - frame.time * 3.);
  var show = smoothstep(-.085, .09, p.y - its.water - wave);
  if (p.x < .1 && p.y > -.5) {
    let leaf = textureSampleLevel(scene, clamped, pixel / frame.pixels, 0.).rgb;
    let green = smoothstep(.004, .09, leaf.g - leaf.b);
    let edge = -.48 + .14 * sin(p.y * 1.9) - .34 * smoothstep(2.7, 3.9, p.y);
    show *= 1. - green * smoothstep(edge + .22, edge - .17, p.x) * smoothstep(-.5, .06, p.y);
  }
  let ink = pigment(in);
  let shade = smoothstep(1.4, -1.8, p.x) * smoothstep(3.6, .2, p.y);
  let colour = mix(ink.rgb, vec3f(.1, .26, .29) * ink.a, .044 + .21 * shade);
  return vec4f(colour, ink.a) * (its.amount * show);
}`;

export const STAGES = {
  fishing: [BRUSH, FISHING],
} satisfies Stages;
