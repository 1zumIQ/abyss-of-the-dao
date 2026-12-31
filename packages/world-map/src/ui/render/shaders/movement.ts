import { MOST_SWELLS } from '../../art/deer';

/** The wind that leaves and cloth share. */
export const WIND = `
/** Which way the wind blows over a spot: 1 east, over the northern snow -1 west, and less where the two meet. */
fn windOver(ground: vec2f) -> f32 { return clamp((abs(ground.y - 3050.) - 1350.) / 70., -1., 1.); }
/**
 * How hard the wind blows over a spot of the ground, from 0 to 1. Soft fronts travel over the land and
 * leave calm behind them: to the east, and over the northern snow to the west.
 */
fn gust(ground: vec2f) -> f32 {
  let way = select(1., -1., windOver(ground) < 0.);
  let q = vec2f(ground.x - way * 24. * frame.time, ground.y + 5. * frame.time);
  let front = textureSampleLevel(grainMap, tiled, q / vec2f(640., 1300.), 3.).r;
  let flurry = textureSampleLevel(grainMap, tiled, vec2f(q.x - way * 11. * frame.time, q.y) / vec2f(210., 340.) + .37, 2.).g;
  return smoothstep(.40, .74, front * .68 + flurry * .32);
}`;

/** What gives way to the wind bends with it. */
export const MOVEMENT = `
${WIND}
const SWELLS = ${MOST_SWELLS};
/** How far leaves and soft things give way here, from 0 at the root to 1 at the freest end, and how hard the wind blows. */
var<private> soft: f32; var<private> blow: f32;

/** How far the wind has fallen silent at a pixel: over the sleeper it does when somebody comes near. */
fn hushed() -> f32 {
  if (its.breath.z <= 0.) { return 0.; }
  return its.breath.z * smoothstep(1., .5, length((ground - its.sleeper.xy) / (its.sleeper.zw * 1.9)));
}
/** How much fuller a stream runs at a pixel: as the sleeper breathes out the land over it sinks, and the water around rises. */
fn swollen() -> f32 { return its.breath.y * smoothstep(1., .4, length((ground - its.sleeper.xy) / (its.sleeper.zw * 1.4))); }
/** How far the land over the sleeper has risen with its breath: most in the middle, and nothing where it goes over into the land around. Before the beast breaks through it, it swells much higher. */
fn risen() -> vec2f {
  var high = 0.;
  for (var i = 0; i < SWELLS; i++) { let d = (ground - its.swells[i].xy) / its.swells[i].zw; high += its.lifts[i] * exp(-dot(d, d)); }
  let d = (ground - its.sleeper.xy) / its.sleeper.zw; let still = max(1. - dot(d, d), 0.) * frame.alive;
  if (its.breath.x * still > 0.) { stir(SLOWLY); }
  return vec2f(0., (high + its.breath.x * still * still) * frame.scale);
}
/** How far the wind has bent the paint at a pixel. */
fn bent() -> vec2f {
  soft = textureSampleLevel(things, clamped, at, 0.).r * frame.alive;
  if (soft <= .01) { return vec2f(0.); }
  stir(SUDDENLY);
  let silent = hushed(); blow = gust(ground) * (1. - silent);
  // Every part has a moment of its own; within a plant the motion runs from the root to the free ends.
  let own = grain(ground, 210., vec2f(0.)).b * 9.; let time_ = frame.time * 1.9 + own - soft * 4.;
  let swing = .62 * blow + .38 * (sin(time_) * .6 + sin(time_ * 1.63 + own) * .4) * (.25 + blow) * (1. - silent);
  let shift = vec2f(swing, -.22 * swing * swing) * soft * .34 / frame.camera.z + bowed(soft);
  // Beyond the frame nothing is painted, so at its edge the paint stays where it is.
  let edge = min(px, frame.pixels - px);
  return shift * smoothstep(0., 1., min(edge.x, edge.y) / (2. * abs(shift.x) + 1.));
}
/** A gust turns the leaves, and their pale undersides catch the light. A smooth meadow has none to turn: only what is painted leaf by leaf shows it. */
fn rustle(c: vec3f) -> vec3f {
  if (soft <= .01) { return c; }
  let fine = 1. + log2(frame.detail); let broad = dot(textureSampleLevel(scene, clamped, here, fine + 2.5).rgb, LUMA);
  let drawn = smoothstep(.04, .20, abs(dot(textureSampleLevel(scene, clamped, here, fine).rgb, LUMA) - broad) / (broad + .08)) * smoothstep(.03, .3, soft);
  let leaf = grain(ground, 58., vec2f(.05, .01) * frame.time).r - .42; let light = dot(c, LUMA);
  return c * (1. + drawn * (.16 * (blow - .3) + .9 * leaf * blow * (1. - light)));
}`;
