import { INK_SCALE } from '../../art/cranes';
import { BRUSH } from './brush';
import { float } from './numbers';
import type { Stages } from './source';

/** The outline of the valley already holds the rock, the roofs and the far parapet. On the deck only the
 * near rail stands in front. Let its dark uprights show through all the way up to the sunlit caps. */
const CRANES = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position);
  let uv = pixel / frame.pixels;
  let p = (pixel - its.origin) * vec2f(1., -1.) * (${float(INK_SCALE)} / frame.scale);
  let solid = textureSampleLevel(front, clamped, uv, 0.).r;
  var show = its.amount;
  var light = vec3f(1., 1., 1.);
  if (its.foot.x > 0.) {
    let height = its.foot.y + its.foot.z * (p.x - its.foot.x) - p.y;
    let cap = min(min(abs(p.x - 446.), abs(p.x - 596.)), min(abs(p.x - 764.), abs(p.x - 924.)));
    let rail = smoothstep(7., 4., cap);
    let wood = textureSampleLevel(scene, clamped, uv, 0.).g;
    show *= 1. - smoothstep(.58, .31, wood) * smoothstep(1., -2., height - mix(3., 35., rail));
    show *= smoothstep(302., 310., p.x) * smoothstep(1098., 1076., p.x);
    if (p.x > 1000.) {
      let post = min(abs(p.x - 1051.), abs(p.x - 1081.));
      show *= smoothstep(5., 8., post) * smoothstep(540., 552., p.y + (1080. - p.x) * .37);
    }
    let lamps = smoothstep(433., 286., p.x) + smoothstep(966., 1090., p.x);
    light = mix(vec3f(.95,.97,1.), vec3f(1.15,.88,.63), lamps);
  } else {
    let tower = max(smoothstep(438., 408., p.x), smoothstep(995., 1010., p.x));
    let rail = smoothstep(383., 439., p.y);
    show *= 1. - solid * max(its.behind, max(tower, rail));
  }
  let ink = pigment(in);
  let haze = textureSampleLevel(air, clamped, uv, 0.).r;
  let fog = .057 + its.mist * (.23 + .2 * haze);
  return vec4f(mix(ink.rgb * light, vec3f(.38, .56, .62) * ink.a, fog), ink.a) * show;
}`;

export const STAGES = {
  cranes: [BRUSH, CRANES],
} satisfies Stages;
