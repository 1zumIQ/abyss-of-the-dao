import { BRUSH } from './brush';
import type { Stages } from './source';

/** The pale eastern saddle and the dark spur with the lone tree. Along the tracing let the
 * actual edge of the paint break the line. The same rocks hide the skiff, the blade and the wake. */
const SKIFF = `
fn aboveRidge(p: vec2f, light: f32) -> f32 {
  let x = p.x;
  if (x < -29.) {
    let spur = -.314 * (x + 47.) + 3. * smoothstep(-83., -97., x);
    let crown = 10. * smoothstep(16., 4., abs(x + 102.));
    return smoothstep(-1.8, 1.3, p.y - spur - crown + 8. * (light - .45));
  }
  let peak = max(0., 5. - .39 * abs(x - 17.)) + max(0., 3. - .52 * abs(x - 36.));
  let crest = max(0., 5.4 - .33 * abs(x - 64.)) + max(0., 7. - .22 * abs(x - 80.));
  let lip = -11. + peak + crest + min(0., .32 * x);
  return smoothstep(-1.2, 1.2, p.y - lip + 9. * (light - .59));
}

@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position);
  let uv = pixel / frame.pixels;
  let p = (pixel - its.origin) / frame.scale;
  let land = textureSampleLevel(scene, clamped, uv, 0.).rgb;
  var show = its.amount * aboveRidge(p, land.g);
  if (its.cut > 0.) {
    let sand = textureSampleLevel(grainMap, tiled, p * vec2f(.016, .058), 1.).r;
    let height = p.y - its.keel.y - its.keel.z * (p.x - its.keel.x);
    show *= smoothstep(-.55, .63, height + (sand - .5) * 1.4);
  }
  // Scuff along the grain of each plank and the folds of cloth. Loose sand breaks
  // against the grain of the ground instead, so it stays put as the hull goes by.
  let wood = in.along.xy / frame.scale;
  let paper = select(p, wood, its.cut > 0.);
  let fleck = textureSampleLevel(grainMap, tiled, paper * vec2f(.068, .19) + in.colour.gb, 1.).rgb - .5;
  let tooth = textureSampleLevel(grainMap, tiled, paper * vec2f(.153, .31), 2.).rg - .5;
  var mark = in;
  let soft = select(.76, .87, its.cut > 0.);
  mark.along.y += (fleck.r * .53 + tooth.r * .23) * frame.scale;
  mark.along *= soft;
  mark.sizes = vec4f(in.sizes.xyz * soft, in.sizes.w);
  let ink = pigment(mark);
  let fog = smoothstep(-29., -103., p.x);
  let airLight = textureSampleLevel(scene, clamped, uv, 3.).rgb;
  let fade = .15 + .48 * fog + .06 * smoothstep(5., 0., p.y - its.keel.y);
  let paint = ink.rgb * (1. + .41 * fleck.g + .19 * tooth.g);
  let colour = mix(paint, airLight * ink.a, fade);
  if (its.cut < .5) { show *= clamp(.89 + .73 * fleck.b + tooth.r * .31, .24, 1.); }
  return vec4f(colour, ink.a) * show;
}`;

export const STAGES = {
  skiff: [BRUSH, SKIFF],
} satisfies Stages;
