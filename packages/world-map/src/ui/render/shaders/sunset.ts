import { SUNSET as BAY } from '../../art/sunset';
import { SUNSET_TIME } from '../../life/sunset';
import { BELL, constants, GRAIN, LUMA, vector, WASH } from './numbers';
import type { Stages } from './source';
import { PICTURE, RECTANGLE, THROUGH } from './tiles';

/** Pixels of the bay study, down from the snowfields towards the sea. The ice never moves. */
const SUNSET = `
${constants(SUNSET_TIME)}
${LUMA}
const SIZE = ${vector(BAY.wide, BAY.high)};
const SUN = ${vector(...BAY.sun)};
${BELL}
${GRAIN}
${WASH}

// A broken path, only on the water between the two spurs. It draws in to the foot of the ice.
fn reflection(p: vec2f, t: f32, water: f32, value: f32) -> vec4f {
  let down = p.y - 676.;
  let reach = smoothstep(.4, KINDLE, t) * (1. - smoothstep(SINK - 1.9, SINK + .45, t + down * .004));
  let wave = grain(p / vec2f(241., 39.) + vec2f(.04, -.07) * t).rgb;
  let cut = grain(p / vec2f(98., 21.) - vec2f(.09, -.04) * t + wave.rg * .18).rgb;
  let pool = bell((p.x - 759. - down * .15 + (wave.r - .5) * 84.) / (34. + .16 * down)) * bell(down / 181.);
  let stroke = smoothstep(.56, .84, cut.r * .7 + wave.g * .3);
  let fleck = pool * water * reach;
  return wash(vec3f(1., .46, .16), .13 * fleck) + vec4f(1., .62, .26, 0.) * fleck * (.54 * stroke + .28 * value);
}

@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let t = its.since;
  let p = in.at * SIZE;
  let offset = p - SUN.xy;
  let reach = length(offset);
  if (t <= 0. && reach > 265.) { return vec4f(0.); }
  let paint = textureSampleLevel(scene, clamped, pixelOf(in.position) / frame.pixels, 0.).rgb;
  let value = dot(paint, LUMA);
  let thaw = smoothstep(0., THAW, t);
  let hot = smoothstep(0., KINDLE, t) * (1. - smoothstep(SINK - 1.2, COLD, t));
  let progress = clamp((t - THAW) / (SINK - THAW), 0., 1.);
  let fall = progress * (.7 + .3 * progress);
  let still = its.held * (1. - thaw);
  let held = still * (.53 + .22 * its.gaze);
  var light = vec3f(0., 0., .5);
  if (t > 0.) {
    let level = log2(SIZE.x * frame.grain.x / its.area.z);
    light = apart(picture, in.at, level);
  }
  let water = max(0., .94 - 2. * light.b);
  if (water > .001 && p.y > 650.) { return reflection(p, t, water, value) * its.opacity; }

  // Each ridge receives the light a little later than its foot. The tips hold it as the shadow climbs back up.
  let snow = max(0., 2. * light.b - 1.026);
  let delay = reach * .0027;
  let lit = smoothstep(.44, KINDLE, t - delay) * (1. - smoothstep(SINK - 2.55, COLD - 1.3, t - delay * .48));
  let rose = smoothstep(KINDLE, SINK + .35, t);
  let golden = mix(vec3f(1., .78, .44), vec3f(1., .49, .29), rose);
  let reflected = golden * (.36 + .81 * value);
  var c = wash(reflected, snow * lit * .7);
  if (reach > 345.) { return c * its.opacity; }

  // The oblique layers refract separate slices of the disc. Thin streaks of cloud are caught behind them.
  let frost = grain(p / vec2f(142., 86.)).rgb - .5;
  let layer = p.y + .64 * p.x;
  let facet = smoothstep(.27, .45, value) - .5;
  let bend = .5 * sin(layer * .21) + 7.6 * facet + 1.6 * frost.g;
  let across = offset + vec2f(25., -146.) * fall + vec2f(.51, 1.) * bend;
  let q = across / (SUN.z * vec2f(1., 1. - .08 * fall));
  let r = length(q);
  let cloud = grain(vec2f(p.x / 350. + .014 * max(0., t), (p.y + frost.b * 2.3 + offset.x * .065) / 85.)).rgb;
  let wisp = smoothstep(.51, .86, cloud.g) * (.12 + .43 * cloud.r);
  let pane = mix(1. - smoothstep(.31, .58, value), smoothstep(.014, .94, light.r), thaw);
  let front = max(0., light.g - .018);
  let last = 1. - smoothstep(.83, 1., fall);
  let fire = held + thaw * (1. - smoothstep(.94, 1., fall));
  let depth = clamp(.4 + .46 * q.y + .7 * fall, 0., 1.);
  let colour = mix(vec3f(1., .93, .6), vec3f(1., .27, .042), depth);
  let soft = .023 + .085 * (1. - hot) + .64 * frame.grain.x * SIZE.x / (its.area.z * SUN.z);
  let disc = 1. - smoothstep(1. - soft, 1. + soft, r + .014 * frost.r);
  let sun = fire * disc * pane * (1. - wisp * .6) * (.86 - .28 * facet);
  let halo = (held * .83 + (.56 * thaw + .44 * hot) * last) * bell(r / 2.1) * (.22 + .78 * pane);
  let haze = (1. - .45 * wisp) * halo;
  c += (1. - c.a) * wash(vec3f(1., .34, .13), .54 * haze);
  c = wash(colour, sun) + c * (1. - sun);
  var radiance = vec3f(1., .54, .19) * (.33 * haze + .26 * fire * pane * bell((r - .92) / .17));

  // A slant of gold runs out along each crack. As the disc goes under, one thin line remains at the sill.
  let along = p.x - .53 * p.y;
  let turn = bell((along - 285. - 105. * t) / 55.);
  let glint = bell((layer - 957. - t * 26.) / 21.);
  let seam = front * hot * (.65 + .55 * turn + .72 * glint) * (1. - smoothstep(197., 323., reach));
  let warm = min(.93, seam);
  c = wash(vec3f(1., .63, .2), warm) + c * (1. - warm);
  radiance += vec3f(1., .56, .13) * (.31 * seam + .12 * hot * front);
  let slit = bell((r - .99) / .049) * bell(q.x / .67) * (1. - smoothstep(-1., -.4, q.y));
  radiance += vec3f(1., .57, .12) * slit * bell((t - SINK + .56) / .63) * pane;
  return (c + vec4f(radiance, 0.)) * its.opacity;
}`;

export const STAGES = {
  glacier: [THROUGH, PICTURE], sunset: [RECTANGLE, SUNSET],
} satisfies Stages;
