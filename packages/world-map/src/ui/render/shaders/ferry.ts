import { BRUSH } from './brush';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

/** Keep the water across the planks when the boat settles. The ripples leave the ink
 * as it lifts clear. Between the last two banks of mist only lamplight carries. */
const FERRY = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position);
  let p = (pixel - its.origin) / frame.scale;
  let uv = pixel / frame.pixels;
  let line = its.waterline;
  let wave = .063 * sin(3.8 * p.x + frame.time * 3.4) + .033 * sin(8.2 * p.x - frame.time * 4.);
  let h = p.y - line.y - (p.x - line.x) * line.z;
  var show = its.amount * smoothstep(-.11, .1, h - wave);
  let ink = pigment(in);
  let grain = textureSampleLevel(grainMap, tiled, in.along.xy * vec2f(.13, .31) / frame.scale, 0.).b;
  var colour = mix(ink.rgb * (.91 + .18 * grain), vec3f(.32, .37, .41) * ink.a, .086);
  // A short wet edge travels over the dark wood as it dips.
  let lip = smoothstep(.135, .01, abs(h - wave)) * (.3 + .7 * grain);
  colour = mix(colour, vec3f(.59, .59, .53) * ink.a, lip);
  if (its.reflected > 0.) {
    let flow = textureSampleLevel(grainMap, tiled, p * vec2f(.06, .135) + frame.time * .064, 0.).gr;
    let broken = textureSampleLevel(grainMap, tiled, p * vec2f(.083, .42) + flow * .31 + frame.time * vec2f(.14, .21), 0.).b;
    let ripple = smoothstep(.37, .82, broken * .74 + flow.x * .43);
    let river = textureSampleLevel(scene, clamped, uv, 0.).rgb;
    show *= 1. - its.reflected * (.19 + .47 * ripple);
    colour = mix(colour, river * ink.a, its.reflected * (.21 + .37 * ripple));
  }
  if (its.mist > 0.) {
    let veil = textureSampleLevel(grainMap, tiled, p * vec2f(.028, .074) + frame.time * .027, 0.).gb;
    let light = smoothstep(.48, .88, in.colour.r) * smoothstep(.04, .28, in.colour.r - in.colour.b);
    let depth = its.mist + its.mist * (1. - its.mist) * ((veil.x - .5) * 1.4 - light * 2.58);
    colour = mix(colour, vec3f(.49, .51, .52) * ink.a, smoothstep(.04, .96, depth));
    show *= smoothstep(1., .57, depth);
  }
  // The last filament of the low lily crosses the child's sleeve.
  if (p.x > 7.5 && p.y > -.7) {
    let white = textureSampleLevel(scene, clamped, uv, 0.).g;
    show *= 1. - smoothstep(.42, .69, white) * smoothstep(7.5, 8.3, p.x);
  }
  return vec4f(colour, ink.a) * show;
}`;

/** Loose horizontal washes on the bend. The pointed rock and the white lilies stand in front. */
const RIVER_MIST = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = (in.at - .5) * its.area.zw / frame.scale;
  let flow = frame.time * vec2f(.023, -.011);
  let wind = textureSampleLevel(grainMap, tiled, p * vec2f(.023, .061) + flow, 1.).rgb - .5;
  let wisps = textureSampleLevel(grainMap, tiled, (p + wind.rg * 3.1) * vec2f(.067, .157) + flow * 1.6, 0.).rgb - .5;
  let q = p + vec2f(4. * wind.b, wind.g * 3.8 + wisps.r * 1.75 - p.x * .21);
  let cloud = smoothstep(1., .06, length(q / vec2f(22., 7.6)) - wind.r * .43);
  let wisp = smoothstep(1., .26, length((q - vec2f(3., 3.5)) / vec2f(17., 2.55)));
  let low = smoothstep(1., .21, length((q + vec2f(1., 3.8)) / vec2f(19., 2.3)));
  let cover = cloud * (.79 + .53 * wind.b + .47 * wisps.g) + wisp * .31 + low * .27;
  let fog = mix(vec3f(.31, .36, .42), vec3f(.77, .79, .8), .53 + .42 * wind.r + .17 * wisps.g);
  let rocks = textureSampleLevel(front, clamped, pixelOf(in.position) / frame.pixels, 0.).r;
  let rim = smoothstep(.5, .4, max(abs(in.at.x - .5), abs(in.at.y - .5)));
  return vec4f(fog, 1.) * (its.amount * rim * min(1., cover) * (1. - rocks));
}`;

export const STAGES = {
  ferry: [BRUSH, FERRY], riverMist: [RECTANGLE, RIVER_MIST],
} satisfies Stages;
