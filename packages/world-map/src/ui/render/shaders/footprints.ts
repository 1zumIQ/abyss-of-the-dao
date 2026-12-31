import type { Stages } from './source';
/** Keep the sole on the slope, but let loose snow fall straight down past it. */
const STEPS = `
struct Between {
  @builtin(position) position: vec4f,
  @location(0) at: vec4f,                             // along and across the sole, then east and north from its centre
  @location(1) @interpolate(flat) mark: vec4f,         // age, opacity, above the sea, left or right
  @location(2) @interpolate(flat) drift: vec2f,        // when the gust reaches it, and its own grain
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) foot: vec4f, @builtin(instance_index) index: u32) -> Between {
  let sky = select(0., 1., foot.x < 0.);
  let age = its.since - foot.w;
  let swept = its.wind - 1.3 + foot.x * .0055;
  let amount = its.amount * mix(1., its.beyond, sky) * smoothstep(0., .08, age) * (1. - smoothstep(.9, 1.25, swept));
  let side = select(1., -1., index % 2u == 0u);
  // Only a fresh print or one in the path of the gust needs room for loose snow.
  let fall = select(0., 26., sky > 0. && age < 1.35);
  let drift = select(vec2f(0.), vec2f(29., 9.), swept > -.4);
  let d = (corner * 2. - 1.) * vec2f(10., 7.) - (drift + vec2f(0., fall)) * (1. - corner);
  let axis = vec2f(cos(foot.z), sin(foot.z));
  let p = vec2f(dot(d, axis), dot(d, vec2f(-axis.y, axis.x))) / vec2f(5.1, 2.44);
  let spot = its.origin + (foot.xy + d) * frame.scale * step(.001, amount);
  return Between(clip(spot), vec4f(p, d), vec4f(age, amount, sky, side), vec2f(swept, foot.w));
}`;

const FOOTPRINT = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let age = in.mark.x;
  let sky = in.mark.z;
  let side = in.mark.w;
  let p = in.at.xy;
  let d = in.at.zw;
  let seed = in.drift.y;
  let n = textureSample(grainMap, tiled, p * vec2f(.29, .17) + seed).rgb - .5;

  // One soft-soled shoe. The outside stays deeper than the instep, and the heel lands first.
  let q = p + n.xy * vec2f(.31, .42);
  let width = .87 - .32 * smoothstep(-.46, .22, q.x) + .19 * smoothstep(.25, .56, q.x);
  let crosswise = q.y + side * .16 * (1. - smoothstep(.03, .58, abs(q.x - .16)));
  let edge = length(vec2f(max(0., abs(q.x) - .51) * 2.04, crosswise / width));
  let contact = smoothstep(-.06, .14, age + p.x * .105);
  let pressed = (1. - smoothstep(.53, 1.29, edge)) * contact;
  let rim = (1. - smoothstep(.91, 1.67, edge)) * (1. - pressed) * contact;
  let light = clamp(.42 - q.y * .62 + n.z, 0., 1.);
  let fresh = 1. - smoothstep(.08, .52, age);
  let snow = vec3f(.85, .95, 1.);
  var ink: vec3f;
  var dust = 0.;
  if (sky > 0.) {
    ink = mix(vec3f(.30, .67, .81), snow, min(1., light + .16 + .26 * fresh));
    dust = (.10 + fresh * .26) * exp(-dot(p, p) * .72);
    // Frost loosens from underneath the step and falls through the gap.
    if (age < 1.35) {
      let trail = d + vec2f(2.8 * age, 13. * age * age);
      let chips = textureSampleLevel(grainMap, tiled, trail * vec2f(.11, .075) + seed, 2.).b;
      let cloud = (1. - smoothstep(.12, 1., length(trail / vec2f(6., 3. + 7. * age)))) * (1. - smoothstep(.44, 1.35, age));
      dust += cloud * (.045 + .78 * smoothstep(.64, .95, chips));
    }
  } else {
    let ground = textureSampleLevel(scene, clamped, pixelOf(in.position) / frame.pixels, 0.).rgb;
    ink = ground * mix(vec3f(.12, .25, .45), vec3f(.67, .81, .91), light);
    dust = fresh * max(0., .42 + n.z) * (1. - smoothstep(.07, .64, abs(edge - 1. - age)));
  }

  // The gust travels west. It fills the shadow from one side and tears the last frost away in streaks.
  let swept = in.drift.x + d.x * .042 + n.x * .37;
  let left = 1. - smoothstep(.12, .79, swept);
  var spindrift = 0.;
  if (in.drift.x > -.4) {
    let wind = vec2f(d.x, d.y - d.x * (.16 + .07 * side));
    let threads = textureSample(grainMap, tiled, (wind + vec2f(52. * in.drift.x, 0.)) * vec2f(.021, .18) + seed).rg;
    let gust = smoothstep(-.4, .35, in.drift.x) * (1. - smoothstep(.35, 1.22, in.drift.x));
    let plume = (wind + vec2f(9. + 11. * in.drift.x, 0.)) / vec2f(18., 6.);
    spindrift = gust * .35 * smoothstep(.24, .88, threads.r) * (1. - smoothstep(.1, 1., length(plume) + (threads.g - .5) * .32));
  }
  let a = pressed * mix(.77, .75, sky) * (.93 + n.y * .47) * left;
  let glint = rim * (.65 + fresh * .30) * light;
  let loose = clamp((glint + dust) * left + spindrift, 0., 1.);
  return vec4f(ink * a + snow * loose * (1. - a), a + loose * (1. - a)) * in.mark.y;
}`;

export const STAGES = {
  footprints: [STEPS, FOOTPRINT],
} satisfies Stages;
