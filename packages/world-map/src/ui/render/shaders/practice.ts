import { BRUSH } from './brush';
import { OPEN } from './living';
import type { Stages } from './source';

const INK = `
var<private> pixel: vec2f;
${OPEN}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  pixel = pixelOf(in.position);
  let p = (pixel - its.origin) / frame.scale;
  var cover = its.amount * (1. - .4 * its.far);
  // The head goes through the bank before the boots. Break its edge with the light in the painted mist.
  if (p.y < -3.) {
    let cloud = textureSampleLevel(scene, clamped, pixel / frame.pixels, 2.).g;
    let bank = textureSampleLevel(grainMap, tiled, p * .055, 0.).b;
    cover *= smoothstep(-9., -4., p.y - 7. * (cloud - .68) + (bank - .5) * 2.2);
  }
  if (its.far > .4) { cover *= open(1. - its.far); }
  return pigment(in) * cover;
}`;

export const STAGES = {
  practice: [BRUSH, INK],
} satisfies Stages;
