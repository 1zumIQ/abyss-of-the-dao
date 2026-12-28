import { LANDS } from '@daoyuan/world-map/atlas';
import { SWEEP } from '../../life/monk';
import { vector } from './numbers';

const desert = LANDS.find(({ id }) => id === 'ximo')!.extent!;

/** Dry sand, and loose snow like it: it pours over an edge and frays into dust, creeps along its ripples and blows over the crests in gusts. */
export const SAND = `
/** Patterns that run for ever lie along one of 32 ways, so a bend in the stream never drags them. */
const WAYS = 32.;
/** The angle of a way by its number. Due west is reached from both sides, as 16 and as -16, and has to be the same way. */
fn angleOf(way: f32) -> f32 { return wrapped(way, WAYS) * 6.2832 / WAYS; }

/** Where a pixel lies along and across a way, in pixels of detail on the ground. */
fn alongAcross(angle: f32) -> vec2f {
  let d = vec2f(cos(angle), sin(angle));
  return vec2f(dot(ground, d), dot(ground, vec2f(-d.y, d.x))) * patternScale(1.);
}
/** Noise drawn out along a way and running along it: 'size' pixels to a repeat across, 'long_' times as many along. */
fn combedAlong(angle: f32, size: vec2f, speed: f32) -> f32 {
  let p = alongAcross(angle); let sharp = log2(256. / (size.y * frame.detail));
  var found: vec2f;
  for (var i = 0; i < 2; i++) {
    let q = p * f32(i + 1);
    // Leaning the rows against each other hides that the noise repeats.
    found[i] = textureSampleLevel(grainMap, tiled, vec2f((q.x - frame.time * speed) / size.x + q.y * .382 / size.y, q.y / size.y) + angle * vec2f(1.7, 2.9), sharp + f32(i)).r;
  }
  return mix(found.x, found.y, fract(frame.patternLevel));
}
/** The same along any way, about 0. It lies in the nearest of 32 ways, so a bend never drags it. */
fn combed(way: vec2f, size: vec2f, speed: f32) -> f32 {
  let turn = atan2(way.y, way.x) * WAYS / 6.2832; let low = floor(turn); let next = smoothstep(.25, .75, turn - low); var found = -.5;
  if (next < 1.) { found += (1. - next) * combedAlong(angleOf(low), size, speed); }
  if (next > 0.) { found += next * combedAlong(angleOf(low + 1.), size, speed); }
  return found;
}
/** Single grains that fall in rows, each row at its own speed. 'often' is the share of places that hold one. */
fn grains(way: vec2f, size: vec2f, speed: f32, often: f32) -> f32 {
  let angle = angleOf(floor(atan2(way.y, way.x) * WAYS / 6.2832 + .5)); let p = alongAcross(angle) / size;
  var found: vec2f;
  for (var i = 0; i < 2; i++) {
    var q = p * f32(i + 1);
    let row = floor(q.y);
    let own = fract(sin(row * vec4f(12.9898, 78.233, 37.719, 93.989) + angle * 7.) * 43758.5453);
    q.x += own.x * 31. - frame.time * speed / size.x * (.75 + .5 * own.y);
    let one = fract(sin(vec2f(dot(vec2f(floor(q.x), row), vec2f(127.1, 311.7)), dot(vec2f(floor(q.x), row), vec2f(269.5, 183.3)))) * 43758.5453);
    let d = vec2f(fract(q.x) - .5, (fract(q.y) - .5 - (own.z - .5) * .5) * 2.4);
    found[i] = step(1. - often, one.x) * smoothstep(1., 0., abs(d.y)) * smoothstep(-.5, .38, d.x) * smoothstep(.5, .38, d.x) * (.4 + .6 * one.y);
  }
  return mix(found.x, found.y, fract(frame.patternLevel)) * min(1., size.y * frame.detail);
}

/** Sand that falls: threads and single grains, uneven swells that travel down with them, and dust where they end. */
fn pouring(c_: vec3f, way: vec2f, pace: f32) -> vec3f {
  var c = c_;
  let gold = smoothstep(.03, .20, c.r - c.b); let quick = smoothstep(.45, .75, pace);
  var slow = vec2f(0.); var fast = vec2f(0.);
  // At the lip it still bends too sharply for long threads.
  if (quick < 1.) { slow = vec2f(combed(way, vec2f(230., 24.), 110.) * .5, grains(way, vec2f(17., 3.), 120., .15)); }
  if (quick > 0.) { fast = vec2f(combed(way, vec2f(420., 24.), 300.), grains(way, vec2f(34., 3.), 320., .13)); }
  let run = mix(slow, fast, quick);
  let swell = smoothstep(.25, .75, grainOver(ground, vec2f(1.6, .5), 300., vec2f(.004, .24) * frame.time).b) - .5;
  // Where the stream thins, the dark behind it shows.
  let behind = textureSampleLevel(scene, clamped, at, 6.).rgb;
  let before = gold * smoothstep(.04, .30, dot(c - behind, LUMA));
  c = mix(c, behind + (c - behind) * (.8 + .6 * swell), before) * (1. + gold * run.x * .8);
  // Around it and past its end hangs dust: it sinks slowly, curls and goes dark. The void is blue, so the least gold above a spot tells.
  let stray = (calm(ground, 340., vec2f(.022, .060) * frame.time).rg - .5) * 64.;
  let over = textureSampleLevel(scene, clamped, here + (stray + vec2f(0., 30.)) * frame.detail / frame.pixels, 4.2).rgb; let higher = textureSampleLevel(scene, clamped, here + (stray * 1.6 + vec2f(0., 88.)) * frame.detail / frame.pixels, 5.).rgb;
  let laden = smoothstep(-.02, .13, over.r - over.b); let trace = smoothstep(-.09, .06, higher.r - higher.b);
  let puffs = grainOver(ground + stray * frame.detail * frame.camera.z, vec2f(1.25, .8), 190., vec2f(-.016, .17) * frame.time);
  let dust = max(laden * .8, trace * .75) * (1. - gold) * smoothstep(.36, .82, puffs.g * .6 + puffs.b * .4) * smoothstep(.45, .75, pace);
  c = 1. - (1. - c) * (1. - vec3f(1., .74, .42) * dust * .47);
  return c + gleam(over) * run.y * max(gold, laden * .45) * (.40 + .3 * swell);
}

/** One stroke over the dunes. The broad veils bend around each other, with finer, faster streaks of sunlit dust inside them. */
fn sweptSand(c: vec3f, much: f32) -> vec3f {
  let d = ${vector(...SWEEP)};
  var p = vec2f(dot(ground, d), dot(ground, vec2f(-d.y, d.x)));
  let broad = noiseAt(frame.level, p, vec2f(.72, 1.), 970., vec2f(-.093, 0.) * frame.time);
  p.y += (broad.r - .5) * 53. * frame.camera.z * frame.ratio;
  let veil = noiseAt(frame.level, p, vec2f(.19, 1.), 221., vec2f(-.19, .005) * frame.time);
  let strands = noiseAt(frame.level, p, vec2f(.091, 1.), 58., vec2f(-.49, 0.) * frame.time);
  let dust = smoothstep(.23, .83, veil.g * .73 + broad.g * .27);
  let threads = smoothstep(.43, .92, strands.b) * smoothstep(.23, .65, veil.r);
  let weight = smoothstep(.02, .33, much) * (1. - stood);
  let sun = vec3f(1., .84, .55);
  let shade = c * (1. - .14 * weight * (1. - dust));
  return mix(shade, sun, weight * (.47 * dust + .39 * threads));
}

/** Sand or snow on the ground: grains creep along its ripples, fastest at a lip, and in gusts with calm between them a low veil of it streams over the crests and trails off the ridges. */
fn blown(c_: vec3f, way: vec2f, much: f32, pace: f32) -> vec3f {
  var c = c_;
  // A front runs over the land every ten seconds or so.
  let gust = smoothstep(.49, .67, stream(ground * vec2f(1., 1.5), 2300., vec2f(.078, .008)).r) * calmed; let lip = smoothstep(.18, .32, pace);
  // Where there is most of it, it is in the air already, unless it is about to fall.
  if (known > .01) { c *= 1. + known * combed(way, vec2f(300., 26.), 46.) * mix(min(much, 1. - much) * (.14 + .40 * gust), .55 * much, lip); }
  // Between two gusts the ground lies clear and a little deeper.
  c *= 1. - .09 * min(much * 3., 1.) * (1. - gust);
  let smoke = gust * smoothstep(.04, .60, much) * (1. - lip);
  if (smoke <= .01) { return c; }
  let around = textureSampleLevel(scene, clamped, at, 5.).rgb;
  // From afar all of it goes with the wind, and one noise is enough.
  var torn = 0.;
  if (known < .99) { torn = smoothstep(.30, .80, noiseAt(frame.level, ground, vec2f(.23, 1.), 130., vec2f(-.37 * wind, 0.) * frame.time).g); }
  if (known > .01) { torn = mix(torn, smoothstep(-.20, .30, combed(way, vec2f(560., 130.), 210.)) * (1. + .9 * combed(way, vec2f(260., 34.), 290.)), known); }
  return mix(c, 1. - (1. - around) * (1. - around * .9), smoke * (.07 + .58 * torn));
}

/**
 * Sand of the western desert and snow of the north where no map knows them, told by their colour. Both fade out beyond their lands, and the
 * snow with the wind that carries it. Where either ended at once, every gust would draw the line.
 */
fn loose(turn: f32) -> f32 {
  let sandy = smoothstep(-1250., -1450., ground.x) * smoothstep(2200., 2000., abs(ground.y)); let snowy = smoothstep(2500., 2250., abs(ground.x)) * smoothstep(1350., 1150., abs(ground.y - 3050.));
  if (max(sandy, snowy) <= 0.) { return 0.; }
  let near = textureSampleLevel(scene, clamped, here, 2.5).rgb;
  let dye = near.r - near.b; let light = dot(near, LUMA);
  let sand = smoothstep(.08, .20, dye) * (1. - smoothstep(.54, .66, dye / max(near.r, .01))) * smoothstep(.30, .52, light); let snow = smoothstep(.50, .74, light) * smoothstep(.12, .04, dye);
  let nearEnough = smoothstep(.4, 2., frame.level);
  return .38 * max(sandy * sand * max(nearEnough, turn), snowy * snow * nearEnough);
}
/** The maps say how much of it lies at a spot, and where it does, in place of a stream, which way it runs: half as long at rest as at full pace. They take over slowly as the reader comes closer. */
fn drySand(c_: vec3f) -> vec3f {
  var c = c_;
  var turn = 0.;
  if (its.sweep > 0.) {
    let desert = ${vector(...desert)};
    let edge = min(ground - desert.xy, desert.zw - ground);
    turn = its.sweep * smoothstep(0., 170., min(edge.x, edge.y));
  }
  let sure = known * smoothstep(1.4, 2.8, frame.level); var much = hung.b * sure;
  if (sure < .99) { much += loose(turn) * (1. - sure); }
  much *= frame.alive;
  if (much <= .01) { return c; }
  stir(SUDDENLY);
  let way = mix(vec2f(70. * wind, 0.), moving.rg * 255. - 128., sure);
  let pace = length(way) / 63.5 - 1.; let falls = smoothstep(.35, .8, -way.y / max(length(way), 1.)) * smoothstep(.2, .34, pace);
  if (falls < .99) {
    var run = c;
    if (turn < 1.) { run = blown(c, way, much, pace); }
    if (turn > 0.) { run = mix(run, sweptSand(c, much), turn); }
    c = mix(run, c, falls);
  }
  if (falls > .01) { c = mix(c, pouring(c, way, pace), much * falls); }
  return c;
}`;
