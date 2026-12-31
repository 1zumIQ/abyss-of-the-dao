import { AVATAR as FIGURE, BLOCK, MIDDLE, ROLLS, SUN_REACH, SUNS as PLACE, SUNS_SHEET, THREE_SUNS } from '../../art/suns';
import { ARMS_CELS } from '../../art/suns-arms-cels';
import { PILGRIM_CELS } from '../../art/suns-cels';
import { AVATAR_TIME, CLIMBING, EMBLEM, HEAVES, MIRRORED } from '../../life/suns';
import { BEATS } from '../../life/exposure';
import { BELL, constants, float, GRAIN, LOTS, LUMA, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

const { foot: [east, north], height: tall, bed: [west, south, right, top] } = PLACE;
const { scale, cell, foot } = SUNS_SHEET;
const { slopes, lights } = PLACE;
/** Eases from 0 to 1 between two differences of the paint. */
const turning = ([from, to]: readonly [number, number], difference: string) => `smoothstep(${float(from)}, ${float(to)}, ${difference})`;

/** The drawings of the pilgrim. A spot is told in map units from his feet, to the right and up, and `side` is -1 where he is shown in a mirror. The box and the spot under his soles in that are pixels of a sheet that is as large as `whole`. */
const DRAWN = `
fn drawn(sheet: texture_2d<f32>, q: vec2f, side: f32, box: vec4f, sole: vec2f, whole: vec2f, level: f32) -> vec4f {
  let p = sole + vec2f(q.x * side, -q.y) * ${float(scale)};
  if (any(p < vec2f(0.)) || any(p > box.zw)) { return vec4f(0.); }
  // The rim of a box is empty, so no neighbour shows in it.
  return textureSampleLevel(sheet, clamped, (box.xy + clamp(p, vec2f(.5), box.zw - .5)) / whole, level);
}
/** How tall he is, in map units. */
const TALL = ${float(tall)};
/** From how far one sees him: 0 close by, and 1 where he is a sign of a few pixels, which has to be drawn bolder to be read. */
fn afar() -> f32 { return 1. - smoothstep(20., 70., TALL * frame.scale); }
/** The same by how large he looks, however fine the screen is. */
fn looksSmall() -> f32 { return 1. - smoothstep(20., 70., TALL * frame.scale / frame.ratio); }
/** The level at which a sheet that is so many pixels wide as a whole has as many as one sees. */
fn seenAt(sheet: texture_2d<f32>, wide: f32) -> f32 {
  return log2(f32(textureDimensions(sheet).x) / wide * ${float(scale)} * frame.grain.x / frame.scale);
}`;

/** How high the crest of the saddle runs, in map units from his spot. */
const CREST = `
fn crestAt(x: f32) -> f32 { return ${PLACE.crest.reduce((sum, [from, height], corner) => {
  const slope = (at: number) => at < 1 || at >= PLACE.crest.length ? 0 : (PLACE.crest[at]![1] - PLACE.crest[at - 1]![1]) / (PLACE.crest[at]![0] - PLACE.crest[at - 1]![0]);
  return corner ? `${sum} + ${float(slope(corner + 1) - slope(corner))} * max(0., x - ${float(from)})` : `${float(height)} + ${float(slope(1))} * max(0., x - ${float(from)})`;
}, '')}; }`;

/**
 * How much of a spot is hidden by land that stands nearer to us: the hill in the west, up to its ridge with the spires, and the foot of the one in the east. What stands
 * beyond the valley stands before the mist as well, but behind all that happens here. A spot is told in map units from his.
 */
const NEARER = `
fn nearer(spot: vec2f, screen: vec2f) -> f32 {
  let west_ = (1. - smoothstep(-22., -8., spot.x)) * (1. - smoothstep(0., 8., spot.y - 28. - .85 * max(0., -20. - spot.x)));
  let east_ = smoothstep(30., 44., spot.x) * (1. - smoothstep(-4., 6., spot.y - 10. - .85 * (spot.x - 38.)));
  return textureSampleLevel(front, clamped, screen, 0.).r * max(west_, east_);
}`;

/** Soft noise that repeats `often` times on a map unit. The smaller a unit is on the canvas the coarser it gets, or it would sparkle from afar. */
const GRAINY = `
fn grain(at: vec2f, often: f32) -> vec4f {
  return textureSampleLevel(grainMap, tiled, at, clamp(log2(often * f32(textureDimensions(grainMap).x) * frame.grain.x / frame.scale) - .8, 0., 5.));
}`;

/** The colour of the mist around a spot of the canvas. Where there is none it is that of the land. */
const MISTY = `
fn mistAt(at: vec2f) -> vec3f {
  let own = textureSampleLevel(haze, clamped, at, 3.5);
  return mix(textureSampleLevel(scene, clamped, at, 6.5).rgb, own.rgb / max(own.a, .02), smoothstep(.05, .35, own.a));
}`;
/** It grows dark before the golden figure comes. Yellow that only grows darker turns to olive, so gold and fire go to orange, and what is left of the rest towards red. */
const DUSKY = `
fn dusky(c: vec3f, dusk: f32) -> vec3f {
  let gold = smoothstep(.09, .36, min(c.r, c.g) - c.b);
  return c * (1. - dusk) * (vec3f(1.) + vec3f(.08, -.34, -.28) * gold * smoothstep(.22, .66, dusk)) + (vec3f(.018, .008, .026) + vec3f(.215, .024, .0) * dot(c, LUMA)) * dusk;
}`;

/**
 * How long ago the mist has left a spot of the saddle, in seconds, and below 0 how long it still has. The hot wind of the sun that was touched blows it away from him.
 * In the end it wells up from below and from both sides, and gets to him last. `late` goes from 0 at his feet to 1 where the saddle ends.
 */
const PARTING = `
fn parted(q: vec2f, late: f32, rough: f32) -> vec2f {
  let ahead = dot(q / ${float(90)}, its.wind);
  // It comes over the far edge before that could be left as a line.
  let over = min(1., late + .62 * smoothstep(-11., -1., q.y));
  return vec2f(its.parts - .05 - 1.35 * late + .42 * ahead + .62 * (rough - .5), its.closes - 1.75 * (1. - over) + .7 * (rough - .5));
}`;

/**
 * The band of light that a sun sends to him over the land. A spot is told in map units from his own on the saddle, and he stands `aside` of that. `sent` says how far it has
 * got, from 0 to 1, and how much of it there is. Gives how much of that is at the spot, and how far on the way that is.
 */
const SENT = `
fn sunAt(sun: i32) -> vec2f { if (sun == 0) { return ${vector(THREE_SUNS[0][0] - east, THREE_SUNS[0][1] - north)}; } if (sun == 1) { return ${vector(THREE_SUNS[1][0] - east, THREE_SUNS[1][1] - north)}; } return ${vector(THREE_SUNS[2][0] - east, THREE_SUNS[2][1] - north)}; }
fn sentBy(sun: i32, spot: vec2f, aside: f32, sent: vec2f, rough: f32) -> vec2f {
  let from_ = sunAt(sun); let to = vec2f(aside, 12.) - from_; let d = spot - from_; let long = length(to);
  let along = dot(d, to) / long; let share = clamp(along / long, 0., 1.);
  // It narrows on its way and grows brighter with that, so it points at him.
  let across = (dot(d, vec2f(-to.y, to.x)) / long + (rough - .5) * 34. * (1. - share)) / mix(82., 27., share);
  let head = mix(40., long + 40., sent.x);
  return vec2f(sent.y * exp(-across * across) * smoothstep(head + 26., head - 40., along) * exp(-max(0., head - along) / 330.)
    * smoothstep(84., 170., along) * smoothstep(long + 92., long - 4., along) * (1. + 1.5 * share * share), share);
}`;

/** How long after the light begins to sink the last of it reaches him, in seconds. */
const DRAWN_IN = AVATAR_TIME.gone - AVATAR_TIME.sinks - .3;
/** In the end all of the light runs back to him. `q` is told in map units from his spot on the saddle. Gives how long ago it has left a spot there, in seconds, or below 0 how long it still has. */
const DRAWS_IN = `
fn drawnIn(q: vec2f, f: f32) -> f32 { return f - ${float(AVATAR_TIME.sinks)} - ${float(DRAWN_IN)} * pow(clamp(1. - length(q * vec2f(1., 1.4)) / 105., 0., 1.), .8); }`;

/**
 * The dust that the falling blocks throw up: billows that swell, roll outwards and rise, the lowest before the others, until the mist takes them in. Gives how thick it is at
 * a spot, and how much its billows turn to the light there. A spot is told in map units from where the golden figure stood.
 */
const DUSTY = `
const BILLOWS = 20;
fn dusty(p: vec2f, f: f32) -> vec2f {
  let since = f - ${float(AVATAR_TIME.breaks + .7)};
  if (since <= 0. || f > ${float(AVATAR_TIME.settles)} || abs(p.x) > 160. || p.y > 104.) { return vec2f(0.); }
  let stirs = (grain(p * vec2f(.0064, .0092) + vec2f(.3, -f * .012), .0092).rg - .5) * .95 + (grain(p * vec2f(.019, .030) + vec2f(.1, -f * .026), .030).gb - .5) * .34;
  var thick = 0.; var turns = 0.;
  for (var i = 0; i < BILLOWS; i++) {
    let share = (f32(i) + .5) / f32(BILLOWS); let luck = fract(sin(f32(i) * vec4f(12.9898, 78.233, 39.346, 11.135) + 1.7) * 43758.5453);
    let age = since - 1.55 * luck.y;
    if (age <= 0.) { continue; }
    let runs = 1. - exp(-1.1 * age); let side = luck.x * 2. - 1.; let wide = 8. + (14. + 14. * luck.w) * runs;
    let d = (p - vec2f(side * (40. + 76. * runs), 2. + (6. + 50. * (1. - share) * (1. - .55 * side * side)) * runs)) / (wide * vec2f(1.45, 1.)) + stirs;
    let far = dot(d, d);
    if (far >= 1.) { continue; }
    let own = smoothstep(1., .06, far) * smoothstep(0., .45, age) * (1. - smoothstep(.9, 3.6, age)) * .80;
    turns = mix(turns, dot(vec3f(d, sqrt(1. - far)), vec3f(-.44, .76, .48)), own); thick = mix(thick, 1., own);
  }
  return vec2f(thick, clamp(turns / max(thick, .001), 0., 1.));
}
fn dustOf(mist: vec3f, turns: f32) -> vec3f { return mist * (.80 + .42 * turns) + vec3f(.070, .046, .044) * (.2 + turns); }`;

/**
 * Which way a shadow falls on the saddle for each sun, and how many times as long as he is tall. The ground is seen from above, so it lies flatter than the way from
 * the sun to him looks, and is shorter where it falls towards us.
 */
const ways = THREE_SUNS.map(([x, y], sun) => {
  const [dx, dy] = [east - x, (north - y) * .42];
  const long = Math.hypot(dx, dy);
  // Straight towards the reader it would look like his reflection in water, and his arms like legs.
  return sun === MIDDLE ? [.40, -.917, .78] : [dx / long, dy / long, 1.12];
});

/**
 * The saddle as the mist leaves it: its paint, the light of the three suns on that and the shadow that he throws in it. `curtain` says how much each spot faces each of
 * them, by the same rule as `DAYLIGHT` finds that for the hills around, and light lifts the paint here as it does there. Lengths are heights of him.
 */
const SADDLE = `
${DRAWN}
const WHOLE = ${vector(...PILGRIM_CELS.size)};
${LUMA}
${BELL}
${MISTY}
${DUSKY}
${PARTING}
${DRAWS_IN}
${SENT}
${GRAINY}
${CREST}
${NEARER}
${DUSTY}
const COMES = ${float(AVATAR_TIME.cracks)}; const LEAVES = ${float(AVATAR_TIME.gone)};
const FROM = ${vector(west - east - ROLLS[0], top - north + ROLLS[3])}; const SIZE = ${vector(right - west + ROLLS[0] + ROLLS[2], top - south + ROLLS[1] + ROLLS[3])};
const BED = ${vector(west - east, top - north)}; const WIDE = ${vector(right - west, top - south)};
fn wayOf(sun: i32) -> vec3f { if (sun == 0) { return ${vector(...ways[0])}; } if (sun == 1) { return ${vector(...ways[1])}; } return ${vector(...ways[2])}; }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let t = frame.time;
  let spot = FROM + in.at * SIZE * vec2f(1., -1.); let q = spot / TALL;
  let at = (spot - BED) / WIDE * vec2f(1., -1.);
  let screen = pixelOf(in.position) / frame.pixels;
  let level = log2(f32(textureDimensions(picture).y) * frame.grain.y / (abs(its.area.w) * WIDE.y / SIZE.y));
  // From afar a pixel takes in more than the rim of the picture, which is empty.
  let rims = smoothstep(vec2f(0.), vec2f(.04), at) * smoothstep(vec2f(1.), vec2f(.96), at); let inside = rims.x * rims.y;
  let form = apart(hand, clamp(at, vec2f(.002), vec2f(.998)), max(0., level - .4)) * vec3f(inside, 1., inside);
  // The mist of this land runs in long soft wisps, from afar as from close by.
  let away = looksSmall(); let calm = 3.;
  let coarse = grain(q * vec2f(.27, .66) + its.wind * t * -.010, .016 * calm); let middle = grain(q * vec2f(.62, 1.75) + coarse.rg * .11 + its.wind * t * -.017, .042 * calm);
  let fine = grain(q * vec2f(2.1, 4.4) + middle.rg * .09 - vec2f(t * .012, 0.), .11 * calm);
  let far_ = max(form.g, length(spot * vec2f(1. / 100., 1. / 84.) - vec2f(0., -.18)));
  // It parts in broad soft shapes that drift away from him.
  let drift = q * vec2f(.31, .56) / (1. + .32 * min(its.parts, 3.)) + .4;
  let gone = parted(spot, far_, .72 * textureSampleLevel(grainMap, tiled, drift, 4.).r + .28 * textureSampleLevel(grainMap, tiled, drift * 2.3, 4.).g);
  let opens = smoothstep(0., .3, its.parts); let shuts = smoothstep(0., .35, its.closes);
  let clear = smoothstep(-.05, .70, gone.x) * opens * (1. - smoothstep(-.1, .75, gone.y) * shuts);

  // What rolls off it, and what comes back: mist of the land around, in broad billows that are light where they look to the north-west.
  let puff = .60 * coarse.b + .30 * middle.r + .10 * fine.g;
  let lobe = clamp((puff - .60 * grain(q * vec2f(.27, .66) + its.wind * t * -.010 + vec2f(.012, .020), .016 * calm).b - .30 * middle.b - .05) * 3.4, -.5, .7);
  let rolls = (bell((gone.x + .10) / .52) * opens + bell((gone.y - .05) / .70) * shuts * (1. - smoothstep(2.3, 3., its.closes))) * (1. - smoothstep(.80, 1.32, length(spot * vec2f(1. / 96., 1. / 62.) - vec2f(0., -.42))));
  let mist = mistAt(screen);
  let below = crestAt(spot.x) - spot.y;
  // It thins out all around, in a frayed round, long before the rectangle ends in which this is drawn. Above the crest it lies in the valley, behind both hills.
  let fades = (1. - smoothstep(.52, .92, length((in.at - .5) * 2.08) + (coarse.g - .5) * .5)) * (1. - nearer(spot, screen) * smoothstep(5., -4., below));
  // A little of it always creeps up its front.
  let low = smoothstep(.95, .25, form.b) * .55 + .30 * smoothstep(-.55, -1.1, q.y);
  let creeps = clear * form.b * smoothstep(.44, .72, puff + .12 * low) * low;
  // The golden figure stands behind its crest. The mist that it pushes out of the valley pours over that and down towards us, and no light gets to the ground at its foot.
  let stood = smoothstep(${float(AVATAR_TIME.climbs - .1)}, ${float(AVATAR_TIME.climbs + 1.1)}, its.since) * (1. - smoothstep(${float(AVATAR_TIME.breaks + .4)}, ${float(AVATAR_TIME.breaks + 1.8)}, its.since)) * smoothstep(80., 52., abs(spot.x));
  var billows = .5; var pours = 0.;
  if (stood > .003) {
    billows = .70 * grain(q * vec2f(.44, .74) + vec2f(coarse.r * .12, t * .018), .040 * calm).g + .22 * grain(q * vec2f(1.1, 1.6) + vec2f(coarse.b * .10, t * .040), .090 * calm).b + .08 * fine.g;
    pours = stood * smoothstep(-13., -2., below + (billows - .5) * 26.) * exp(-pow(max(0., below) / 11., 1.4)) * smoothstep(.25, .53, billows);
  }
  let veil = clamp(rolls * smoothstep(.30, .62, puff) * .86 + creeps * .8 + pours * .88, 0., .92) * fades;
  var sent = 0.;
  for (var sun = 0; sun < 3; sun++) { if (its.casts[sun].w > .004) { sent += sentBy(sun, spot, its.east, its.casts[sun].zw, .5).x; } }
  // All three suns together shine on it and on that mist as they do on the hills around.
  let blazes = smoothstep(${float(AVATAR_TIME.flares)}, ${float(AVATAR_TIME.full)}, its.since) * (1. - smoothstep(${float(AVATAR_TIME.sinks + .6)}, ${float(AVATAR_TIME.gone)}, its.since));
  // As long as the figure burns it lights that as well.
  let fire = stood * (1. - smoothstep(${float(AVATAR_TIME.first)}, ${float(AVATAR_TIME.flares)}, its.since)) * exp(-pow(spot.x / 70., 4.)) * (1. + .9 * (1. - smoothstep(${float(AVATAR_TIME.climbs + .5)}, ${float(AVATAR_TIME.body)}, its.since)));
  // In the blaze of the suns behind it the golden figure throws its own shade towards us.
  let shelter = exp(-pow(spot.x / 56., 4.)) * smoothstep(-74., -6., spot.y);
  let haze_ = dusky(mist * (1.04 + mix(.34 * lobe, 1.5 * (billows - .5), min(1., pours * 2.))), its.dusk) * (1. + vec3f(1.5, 1.08, .52) * sent + vec3f(.52, .34, .20) * blazes * (1. - .8 * shelter)) + vec3f(.37, .155, .055) * fire * smoothstep(12., -10., below) * smoothstep(.40, .66, billows);

  // Some of it stays behind him and is lighter than the hills, so that he can be told from them. It makes room for the golden figure.
  let him = (spot - vec2f(its.east, ${float(.66 * tall)})) / vec2f(mix(${float(1.05 * tall)}, ${float(1.35 * tall)}, away), ${float(.60 * tall)});
  let stays = exp(-dot(him, him)) * smoothstep(-3., 5., spot.y) * smoothstep(.2, 1.4, its.parts) * (1. - shuts) * (1. - smoothstep(${float(AVATAR_TIME.climbs - .7)}, ${float(AVATAR_TIME.climbs + .2)}, its.since) * (1. - smoothstep(LEAVES, LEAVES + 1.2, its.since)));
  let bank = fades * stays * smoothstep(mix(.34, .30, away), .64, puff) * (.50 + .22 * away);
  let behind = dusky(mist * 1.16 + vec3f(.130, .092, .092) * (1. + .5 * away), its.dusk) * (1. + vec3f(1.3, .96, .44) * sent) + vec3f(1., .62, .28) * .24 * sent;

  // Dust rolls over its crest, and thinly down towards us.
  let dust = dusty(spot - ${vector(...FIGURE.behind)}, its.since); let covers = fades * dust.x * mix(.62, 1., smoothstep(.36, .60, puff)) * mix(.30, .80, smoothstep(-4., 5., spot.y)) * smoothstep(-44., -12., spot.y) * smoothstep(1., .8, in.at.x) * smoothstep(0., .2, in.at.x) * smoothstep(0., .22, in.at.y);
  let over = vec4f(haze_, 1.) * veil + vec4f(dustOf(dusky(mist, its.dusk), clamp(dust.y + 1.1 * (puff - .48), 0., 1.)), 1.) * covers * (1. - veil); let under_ = (1. - veil) * (1. - covers);

  let seen = form.b * clear;
  if (seen < .004) { return (over + vec4f(behind, 1.) * bank * under_) * its.opacity; }
  let rock = textureSampleLevel(picture, clamped, at, level).rgb;
  let caught = apart(curtain, at, max(0., level - .4)); let faces = vec3f(caught.g, caught.r, caught.b) * ${float(slopes.whole)};
  // The swells and the single strokes of the ground, which bend and break the edge of a shadow.
  let swells = apart(curtain, at, max(2.6, level + 1.)) * ${float(slopes.whole)}; let strokes = dot(textureSampleLevel(picture, clamped, at, max(1.6, level)).rgb - textureSampleLevel(picture, clamped, at, max(1.6, level) + 3.).rgb, LUMA);
  let own = seenAt(home, WHOLE.x);
  // He throws no shadow before the mist has left him down to his boots, nor after it has come back to them.
  let falls = smoothstep(1.2, 2.1, its.parts) * (1. - smoothstep(.2, 1.2, its.closes));
  var lifts = 0.; var shade = 0.; var all = 0.; var touch = 0.;
  for (var sun = 0; sun < 3; sun++) {
    let shines = its.casts[sun].y;
    if (shines < .004) { continue; }
    let way = wayOf(sun); let d = q - vec2f(its.east / TALL, 0.);
    let far = dot(d, way.xy); let bends = smoothstep(.04, .5, far);
    // Between his boots light gets in under the hem of his cloak. That would part him from his shadow, so it begins with the cloak.
    let high = max((far + ((swells.r - swells.b) * .16 + (faces[sun] - .35) * .05) * bends) / way.z, .11 + .06 * away);
    // It spreads a little on its way, and its edge gets softer. Where it falls to the side the ground shows it to us foreshortened.
    let across = dot(d, vec2f(-way.y, way.x));
    let aside = (across + ((swells.g - .45) * .13 + (faces[sun] - .35) * .05) * bends) / ((1. + .22 * max(0., far - .5)) * mix(1., .56, way.x * way.x));
    let soft = max(own, 0.) + 1.7 + 1.1 * smoothstep(0., .9, far) + 1.2 * away + 2. * smoothstep(.0, .7, its.closes);
    // It begins round his boots.
    let begins = far - .15 * (1. - sqrt(max(0., 1. - aside * aside / .045)));
    let thrown = drawn(home, vec2f(aside, high + .062) * TALL, its.casts[sun].x, its.cels[2 * sun], its.cels[2 * sun + 1].xy, WHOLE, min(soft, 4.6)).a;
    // It takes the light away and leaves the ground its colours. Towards his hands more and more of the sky gets in, and from afar it is no more than a breath.
    let dark = smoothstep(.06, .98, thrown - strokes * 3.5 * (1. - away)) * smoothstep(-.09, -.01, begins) * mix(1., .60, smoothstep(.10, 1.05, far)) * mix(1., .38, away) * falls;
    // Right under his soles no light gets in at all.
    touch = max(touch, falls * shines * smoothstep(0., .5, drawn(home, vec2f(d.x, max(d.y, 0.) + .05) * TALL, its.casts[sun].x, its.cels[2 * sun], its.cels[2 * sun + 1].xy, WHOLE, own + 3.2).a) * exp(-pow((d.y - .012) / .042, 2.)));
    // Light lies around him, and else only on what faces that sun.
    let pool = exp(-1.1 * (pow((far - .30) / .95, 2.) + pow(across / .95, 2.)));
    lifts += shines * (.05 + .62 * pool + .95 * faces[sun]) * (1. - .8 * dark);
    shade += shines * dark;
    all += shines;
  }
  shade = min(1., shade / max(all, 1.)); touch = min(1., touch / max(all, .5));
  // Where several suns meet it grows no brighter than old lava can. The band of light that one of them sends falls on it as well.
  let most = max(faces.x, max(faces.y, faces.z));
  let lift = lifts / (1. + .22 * max(0., all - 1.)) * .62 + sent * (1.5 + 1.6 * most) * (1. - .75 * shade) + blazes * (.45 + 1.1 * most) * (1. - .86 * shelter);
  var c = 1. - pow(max(1. - rock, vec3f(.001)), 1. + vec3f(1., .64, .38) * lift);
  c = dusky(c * (1. - vec3f(.34, .38, .34) * shade) * (1. - .62 * touch) * (1. - .5 * stood * smoothstep(${float(AVATAR_TIME.body - .9)}, ${float(AVATAR_TIME.body + .9)}, its.since) * exp(-max(0., below) / 6.)), its.dusk);
  if (its.since > COMES) {
    // Before the figure stands, melt breaks out all over the saddle, and in the end it runs back to him.
    let runs = its.since - ${float(AVATAR_TIME.cracks)} - length((q - vec2f(0., .1)) * vec2f(1., 1.15)) / 1.7 + (fine.g - .5) * .3;
    let past = drawnIn(spot, its.since) + (fine.r - .5) * .2;
    let there = smoothstep(0., .14, runs) * (1. - smoothstep(-.05, .12, past));
    // As the figure turns to rock, a crust closes over the melt as well.
    let cools = smoothstep(${float(AVATAR_TIME.body)}, ${float(AVATAR_TIME.flares)}, its.since);
    let heat = (.52 + .38 * smoothstep(.30, .66, .5 * coarse.r + .5 * middle.g) + .20 * sin(t * 1.3 + q.x * 4.6 + q.y * 2.9) * coarse.r) * (1. - .7 * cools) + .8 * exp(-max(0., runs) * 2.2) + .9 * bell((past + .1) / .16);
    // What burns behind its crest shines on everything that faces it.
    let stands = smoothstep(${float(AVATAR_TIME.climbs - .3)}, ${float(AVATAR_TIME.climbs + 1.1)}, its.since) * (1. - smoothstep(-1.1, .1, past));
    let near = exp(-pow((q.y - .16) / .62, 2.)) * smoothstep(2.1, .7, abs(q.x)) * stands;
    c += vec3f(1., .42, .10) * near * (rock * 1.35 + .34 * faces.x * faces.x) * (.75 + .4 * fine.g) * (1. - .7 * touch);
    // It is bright in the middle and red where it touches the rock, and lights that up on both sides.
    c += vec3f(.50, .13, .02) * there * smoothstep(0., .4, apart(hand, at, level + 3.2).r) * .42 * (1. - .6 * cools);
    let melt = form.r * (1. + .4 * near + 1.6 * afar()) * (1. - cools * mix(.28, .80, smoothstep(.36, .62, .6 * middle.b + .4 * fine.r)));
    c = mix(c, max(c * vec3f(1., .74, .62), vec3f(.50, .085, .012)), smoothstep(.10, .45, melt) * there);
    c = mix(c, vec3f(.95, .33, .035), smoothstep(.40, .76, melt) * clamp(.40 + heat, 0., 1.) * there);
    c = mix(c, vec3f(1., .78, .30), smoothstep(.70, 1., melt) * clamp(1.5 * heat - .45, 0., 1.) * there);
  }
  return (over + (vec4f(behind, 1.) * bank + vec4f(c, 1.) * seen * (1. - bank)) * under_) * its.opacity;
}`;

/** One drawing of him over his spot on the saddle, with room for the light around him. */
const PILGRIM = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let q = mix(${vector(-foot[0] / scale - 1, -(cell[1] - foot[1]) / scale - 1)}, ${vector((cell[0] - foot[0]) / scale + 1, foot[1] / scale + 1)}, corner);
  let side = select(1., -1., its.pose >= ${float(MIRRORED)});
  return Between(clip(its.foot + q * vec2f(side, 1.) * frame.scale), q * vec2f(side, 1.));
}`;

/** How high the mist stands around him while nobody has touched a sun, in map units: only his hands can be seen above it, two crooked rocks beside those on the ridge. */
const MIST_LINE = 1.06 * tall;
const GILDED = `
${LUMA}
${BELL}
${GRAINY}
${DRAWN}
const CELL = ${vector(...cell)};
${MISTY}
${DUSKY}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = in.at; let t = frame.time; let level = max(0., seenAt(picture, its.sheet.x));
  let side = select(1., -1., its.pose >= ${float(MIRRORED)});
  let given = drawn(picture, q, side, its.box, its.sole, its.sheet, level);
  // A thin arm is hardly there where it is less than a pixel wide.
  let far = afar(); var body = mix(given.a, smoothstep(.0, .55, given.a), far);
  let paint = given.rgb / max(given.a, .001);
  let bristle = grain(q * vec2f(1.7, 2.3) / TALL + its.pose * .071, .057);

  // He stands against the light, so what we see of him is his shade, in the darks of the land. Every sun that he praises gives him back some of his gold and his red.
  let own = dot(paint, LUMA); let cloth = smoothstep(.06, .16, paint.r - 1.35 * paint.g);
  var c = own + (paint - own) * mix(mix(.72, .60, cloth), 1., .8 * its.gilt);
  c = c * vec3f(.74, .64, .66) * (.52 + .98 * own) * (1.12 + .42 * its.gilt) + vec3f(.026, .020, .030);

  // How much of an edge turns towards each sun: what is there no longer a little closer to it, and in a softer light a little farther.
  let nigh = .008 * TALL + .5 * exp2(level) / ${float(scale)}; let wide = nigh + .042 * TALL;
  let soft = min(level + .5, 3.4); let softer = min(level + 2., 4.);
  var ways = array<vec2f, 3>(vec2f(-.12, .99), vec2f(-.88, .47), vec2f(.88, .47));
  var rim = 0.; var glow = 0.;
  for (var sun = 0; sun < 3; sun++) {
    if (its.light[sun] < .01) { continue; }
    rim += max(0., given.a - drawn(picture, q + ways[sun] * nigh, side, its.box, its.sole, its.sheet, soft).a) * its.light[sun];
    glow += max(0., given.a - drawn(picture, q + ways[sun] * wide, side, its.box, its.sole, its.sheet, softer).a) * its.light[sun];
  }
  // Light on an edge is a few short strokes and no line.
  let strokes = smoothstep(.22, .62, bristle.g + .25 * far);
  c += vec3f(1., .60, .24) * min(rim, 1.2) * (.16 + .84 * strokes) * (.66 + .62 * far) + (paint * 1.1 + .10) * vec3f(1., .55, .22) * min(glow, 1.1) * (.62 + .3 * its.gilt);

  // The light sinks into the sun on his back, spreads from there and runs along the folds of his cloak.
  let from_ = (q / TALL - vec2f(0., its.heart.x)) * vec2f(1., .86); let away = dot(from_, from_); let filled = smoothstep(0., .22, its.glow);
  let spreads = smoothstep(.30, -.06, sqrt(away) - 1.05 * its.glow + .16 * (bristle.r - .5)) * filled; let sun_ = exp(-away / .012) * (1. - cloth) * filled * its.heart.y;
  c += vec3f(1., .40, .085) * spreads * (cloth * (.02 + .52 * pow(own / .20, 1.8) * (.55 + 1.1 * exp(-away / .06))) + (.08 + .75 * own) * (1. - cloth)) + vec3f(1., .62, .20) * (sun_ * .90 + .18 * exp(-away / .010) * filled * its.heart.y);

  if (its.stone > 0.) {
    // As he was found: rock, with a crust that cracks and falls off him piece by piece.
    let shell = drawn(home, q, 1., vec4f(0., 0., CELL), ${vector(...foot)}, CELL, max(0., seenAt(home, CELL.x)));
    let bare = shell.rgb / max(shell.a, .001); let grey = dot(bare, LUMA);
    let chip = .62 * grain(q / TALL * vec2f(1.15, 1.3) + .37, .033).g + .38 * grain(q / TALL * vec2f(3.9, 4.3), .11).r;
    let holds = smoothstep(-.03, .03, its.stone * 1.12 - .06 - chip);
    var rock = bare * vec3f(.70, .62, .66) * (.55 + .9 * grey) + vec3f(.022, .017, .026) + vec3f(1., .60, .26) * min(rim, 1.) * strokes * .34;
    // Light gets out where it has just come apart.
    let seam = bell((its.stone * 1.12 - .06 - chip) / .060) * step(.001, its.stone) * step(its.stone, .999) * smoothstep(.30, .60, bristle.r + .3 * its.stone);
    rock += vec3f(.95, .33, .06) * seam * its.warm * .75;
    c = mix(c, rock, holds); body = mix(body, mix(shell.a, smoothstep(.0, .55, shell.a), far), holds);
    c += vec3f(.85, .27, .05) * seam * (1. - holds) * its.warm * .4;
  }
  // His gold is as warm as that of the land.
  let brass = smoothstep(.03, .24, min(c.r, c.g) - c.b);
  c = dusky(min(c * vec3f(1., 1. - .11 * brass, 1. - .12 * brass), vec3f(1.)), its.dusk * .72);
  // The mist of the valley lies around his boots, and up to his wrists before anybody has touched a sun.
  let at = pixelOf(in.position) / frame.pixels;
  let wisp = grain(q / TALL * vec2f(.34, .95) + vec2f(t * .006, -t * .002), .024);
  let line = mix(-9., ${float(MIST_LINE)}, its.mist) + (wisp.g - .5) * mix(13., 6., its.mist) + (wisp.r - .5) * 5.;
  let veil = 1. - smoothstep(-5.5, 5.5, q.y - line);
  let thin = .07 + .26 * pow(clamp(1. - q.y / TALL, 0., 1.), 2.2) + .36 * its.mist;
  c = mix(c, dusky(mistAt(at), its.dusk), thin);
  return vec4f(c, 1.) * body * (1. - veil) * its.opacity;
}`;

/**
 * One of the three suns in eclipse. A dark disc slides over it from the side that was touched, leaves a crescent and then a few beads, and once the whole sun is
 * covered its rim burns and strokes of light stand on that. Where the disc does not lie, the painted sun is what it always was.
 */
const SUNLIT = `
const TAU = 6.2831853;
${LUMA}
${BELL}
${GRAIN}
/** So many radii around its middle. */
const REACH = ${float(SUN_REACH)};
${LOTS}
fn luck(key: f32) -> vec4f { return lots(key + its.seed * 9., 0.); }
/**
 * Strokes of a brush that stand on the rim, so many around it and the longest so long. Each keeps its place and only breathes. Gives how much of one covers a
 * spot, and how far up on it that is.
 */
fn strokes(turn: f32, up: f32, count: f32, key: f32, long: f32, wide: f32, pixel: f32) -> vec2f {
  let at = turn * count; var most = vec2f(0.);
  // Long ones stand together, with low places between them.
  let group = .55 + .85 * smoothstep(.30, .72, grain(vec2f(cos(turn * TAU), sin(turn * TAU)) * .47 + its.seed * 3.1).b);
  for (var i = 0; i < 3; i++) {
    let own = floor(at) + f32(i) - 1.;
    let one = luck(wrapped(own, count) * 1.37 + key);
    let sways = sin(frame.time * (.16 + .20 * one.x) + one.y * TAU);
    let tall = long * (.22 + 1.02 * one.z * one.z) * (.88 + .12 * sways) * group;
    let u = up / tall;
    if (u >= 1.) { continue; }
    // It leans the more the higher it stands, as a flame does, and thins out to a point.
    let lean = ((one.w - .5) * .50 + .05 * sways) * u * u * tall;
    let off = abs((at - own - .5 - (one.x - .5) * .8) / count * TAU * (1. + up) - lean);
    let thick = wide * (.40 + .95 * one.y) * pow(1. - u, .66);
    let body = (1. - smoothstep(thick * .45, thick + pixel, off)) * min(1., thick / pixel);
    if (body > most.x) { most = vec2f(body, u); }
  }
  return most;
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = (in.at * 2. - 1.) * vec2f(1., -1.) * REACH;
  let r = length(p); let lit = its.lit; let flare = its.flare; let rays = its.rays;
  if (r > 1.85 + .55 * rays + 1.15 * flare || lit + its.covers + its.gaze + flare < .004) { return vec4f(0.); }
  let t = frame.time; let turn = fract(atan2(p.y, p.x) / TAU + 1.);
  let pixel = 2. * REACH * frame.grain.x / its.area.z;
  let ring = vec2f(cos(turn * TAU), sin(turn * TAU));
  let coarse = grain(ring * .31 + vec2f(t * .0021, -t * .0014) + its.seed);
  let middle = grain(ring * .93 + vec2f(-t * .0043, t * .0031) + its.seed * 1.7);
  let fine = grain(ring * 2.7 + r * .09 + vec2f(t * .008, -t * .006));

  // The disc that covers it. Its edge is rough, so the last of the sun breaks into beads. Beside the sun it still hides the glow, so one sees that it is round.
  let q = p - its.disc; let far = length(q);
  let rough = grain(q / max(far, .01) * 1.9 + its.seed).r - .5;
  let edge = .992 + .017 * rough; let within = smoothstep(1.004 + pixel, 1.004 - pixel, r);
  // As it comes and goes all of it fades alike, and so does what it hides.
  let covers = its.covers * smoothstep(1.98, 1.66, length(its.disc));
  let lies = covers * smoothstep(-pixel, pixel, edge - far) * within; let hides = covers * smoothstep(-pixel - .015, pixel + .015, edge - far) * (1. - within);
  let beside = hides * mix(.955, .16, smoothstep(.03, .60, r - 1.));
  let at = pixelOf(in.position) / frame.pixels;
  let was = textureSampleLevel(scene, clamped, at, 0.).rgb;
  let broad = dot(textureSampleLevel(scene, clamped, at, max(0., log2(.16 / pixel * frame.grain.x))).rgb, LUMA);
  // Under it the net of the sun is no more than embers.
  let net = smoothstep(.015, .20, dot(was, LUMA) - broad) * smoothstep(.95, .82, r);
  let depth = smoothstep(.15, 1., r);
  // Where the sun was white the paint has no net, so the coal cracks there by itself.
  let crackle = grain(p * .62 + its.seed); let split = grain(p * 1.55 + crackle.rg * .16);
  let vein = bell((split.r - .5) / .035) * .8 + bell((split.b - .47) / .022) * .45;
  let heart = smoothstep(.66, .98, broad);
  let coal = mix(net * (.34 + .5 * fine.g), vein * (.30 + .5 * crackle.g), heart);
  let ember = (vec3f(.105, .026, .014) + vec3f(.60, .135, .022) * coal + vec3f(.075, .014, .004) * heart) * (1. - .5 * depth);

  // The rim once all of it is covered: one stroke that is thick here and thin there, and what burns on it.
  let total = its.covers * smoothstep(.42, .06, length(its.disc)) * lit;
  let up = max(0., r - 1.);
  let thick = .018 + .030 * middle.r * middle.r + .014 * rays;
  let line = bell((r - 1.008 - .008 * (fine.g - .5)) / max(thick, 1.1 * pixel));
  let burr = bell((r - 1.024) / (.062 + .045 * coarse.g + .7 * pixel)) * (.42 + .58 * fine.r);
  let petals = strokes(turn, up, 23., 3.1, .46 + .52 * rays + 1.05 * flare, .135, pixel);
  let flames = strokes(turn + .004 * sin(t * .3 + r * 5.), up, 47., 17.7, .31 + .46 * rays + .80 * flare, .046, pixel);
  let threads = strokes(turn, up, 109., 31.3, .15 + .20 * rays + .34 * flare, .015, pixel);
  let glowing = exp(-up / (.10 + .10 * rays + .16 * flare)) * (.6 + .4 * coarse.r);
  let outside = step(1., r);
  // Bristles that ran dry leave gaps.
  let dry = smoothstep(.20, .52, fine.b * .6 + middle.g * .4);
  var light = vec3f(1., .94, .74) * line * 1.25 + vec3f(1., .66, .22) * burr * .70;
  light += mix(vec3f(1., .50, .13), vec3f(.86, .15, .035), petals.y) * petals.x * (1. - petals.y) * outside * (.42 + .2 * flare);
  light += mix(vec3f(1., .80, .38), vec3f(1., .30, .06), petals.y * .3 + flames.y * .7) * flames.x * pow(1. - flames.y, .8) * dry * outside * .82;
  light += vec3f(1., .90, .62) * threads.x * (1. - threads.y) * outside * .60;
  light += vec3f(1., .52, .13) * glowing * outside * .55;
  light *= total + flare * (1. - total);
  // Where the disc comes to a stop, and where it sets off again, the last and the first of the sun flash out as one bead.
  let gap = length(its.disc);
  let bead = its.covers * bell((gap - .10) / .085) * smoothstep(.012, .05, gap);
  let side = -its.disc / max(gap, .001);
  let off = p - side * 1.003;
  light += (vec3f(1., .97, .86) * exp(-dot(off, off) / .0042) * 1.6 + vec3f(1., .78, .36) * exp(-dot(off, off) / .030) * .8) * bead * its.lit;

  // A glint goes slowly round the rim under a pointer.
  let glint = bell((fract(turn - t * .11 + .5) - .5) / .06) + bell((fract(turn - t * .11) - .5) / .06) * .6;
  light += vec3f(1., .86, .50) * its.gaze * (line * (.45 + 1.1 * glint) + burr * (.12 + .42 * glint)) * (1. - .5 * total);

  // The air around a covered sun grows darker, so that every stroke stands out from it.
  let air = .56 * total * (1. - flare) * outside * exp(-up / .34) * smoothstep(.80, .35, up);
  let cover = max(lies * .955 + beside, air);
  // It passes in front of all that burns there.
  let c = (1. - exp(-light)) * (1. - covers * smoothstep(.0, .05, edge - far));
  return vec4f(c * (1. - .4 * lies) + ember * lies + vec3f(.27, .050, .012) * air + (vec3f(.085, .024, .016) + vec3f(.80, .05, .0) * dot(was, LUMA) * (1. - beside)) * beside, max(cover, .30 * max(c.r - .5, 0.)));
}`;

/**
 * What the suns do to the land. Only slopes that face one of them catch its light, and it gets to them from the near ones to the far ones. The painted ridges are lit
 * from the west, so what is bright beside a ridge faces that way and what is dark there faces east. A sun that was touched first sends a band of light down to him, which
 * runs over the ridges and through the mist. With every sun that is covered it grows a little darker, and then night falls for the golden figure, whose melt shines on the
 * hills on both sides. All of that ends in the mountains around the realm.
 */
const DAYLIGHT = `
const SPOT = ${vector(east, north)};
${SENT}
${LUMA}
${GRAINY}
${DUSKY}
fn paint(uv: vec2f, wide: f32) -> f32 { return dot(textureSampleLevel(scene, clamped, uv, clamp(log2(wide * frame.scale), 0., 7.5)).rgb, LUMA); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position); let uv = pixel / frame.pixels;
  let spot = frame.camera.xy + (pixel - frame.pixels * .5) * frame.camera.z;
  let cloudy = grain(spot * .0023, .0023);
  let within = 1. - smoothstep(.78, 1., length((spot - ${vector(...lights.middle)}) / ${vector(...lights.half)}) + (cloudy.g - .5) * ${float(2 * lights.frays)});
  if (within < .004) { return vec4f(0.); }
  let here = textureSampleLevel(scene, clamped, uv, 0.).rgb;
  let own = dot(here, LUMA);
  let near = paint(uv, ${float(slopes.near)}); let around = paint(uv, ${float(slopes.around)}); let wide = paint(uv, ${float(slopes.wide)});
  let above = paint(uv + vec2f(0., ${float(slopes.above.up)} * frame.scale) / frame.pixels, ${float(slopes.above.wide)});
  // Lava runs and fire burns by its own light, and mist takes what falls through it.
  let rests = 1. - smoothstep(.02, .10, abs(textureSampleLevel(motion, clamped, uv, 0.).b - .5));
  let mist = textureSampleLevel(haze, clamped, uv, 3.2).a;
  let west = ${turning(slopes.west, 'near - around')} + ${float(slopes.half)} * ${turning(slopes.broad, 'around - wide')};
  let east = ${turning(slopes.east, 'around - near')} + ${float(slopes.half)} * ${turning(slopes.broad, 'wide - around')};
  let north = ${turning(slopes.north.from, 'near - above')} * ${float(slopes.north.most)} + ${float(slopes.north.least)};
  // Light lifts the paint that is there, so dark rock stays dark under it and keeps its colours. Only mist and air shine by themselves.
  var lifts = vec3f(0.); var light = vec3f(0.); var shaded = 1.;
  for (var sun = 0; sun < 3; sun++) {
    let its_ = its.suns[sun]; let far = length(spot - SPOT - sunAt(sun));
    let faces = select(select(east, west, sun == 1), north, sun == 0);
    if (its_.w > .004) {
      let sent = sentBy(sun, spot - SPOT, its.east, its_.zw, cloudy.b);
      lifts += sent.x * vec3f(1., .66, .38) * (1.5 + 2.6 * faces);
      light += sent.x * vec3f(1., .54, .27) * ((.02 + .11 * sent.y * sent.y) * (.3 + .7 * mist) + mist * (.20 + .20 * cloudy.g));
    }
    // It grows dark around the suns and not on them.
    shaded *= smoothstep(82., 90., far) * (1. - .5 * exp(-max(0., far - 90.) / 60.));
    if (its_.y < .004) { continue; }
    // It sets out from the sun and thins out with the distance.
    let come = smoothstep(0., 210., its_.x - far + (cloudy.r - .5) * 190.);
    let falls = come * exp(-far / 1050.) * smoothstep(84., 150., far) * its_.y;
    let crest = exp(-pow((its_.x - far) / 95., 2.));
    let warm = mix(vec3f(1., .54, .22), vec3f(1., .37, .14), smoothstep(200., 1300., far));
    lifts += falls * mix(warm, vec3f(1.), .24) * (.10 + 2.9 * faces * (1. + .55 * crest));
    light += falls * vec3f(1., .60, .33) * mist * (.05 + .15 * cloudy.g) * select(.5, 1., sun == 0);
  }
  // The melt that climbs behind him lights what faces it, and the mist before that.
  let burns = spot - SPOT - vec2f(0., 10. + 130. * its.fire.x);
  let warmth = its.fire.y * exp(-length(burns * vec2f(1., 1.2)) / 78.) * (.88 + .12 * sin(frame.time * 2.3) * sin(frame.time * 3.7 + 1.));
  let turned = mix(.45 * east + .55 * west, west, smoothstep(-70., 70., burns.x));
  lifts += warmth * vec3f(1., .46, .17) * (2.2 + 3.2 * turned);
  light += warmth * vec3f(1., .42, .15) * (.05 + .34 * mist * (.7 + .6 * cloudy.g));
  // What is bright already has little left to gain, but never less than what was darker. Fire glows by itself: more light would only turn it green. A spark is too small for that
  // and would get a dark ring.
  let broad = textureSampleLevel(scene, clamped, uv, clamp(log2(3.5 * frame.scale), 0., 6.)).rgb; let fires = min(here.r - here.b, broad.r - broad.b + .30);
  let lift = 1.7 * (1. - exp(-.62 * lifts * within)) * (1. - .55 * mist) * (1. - .92 * smoothstep(.28, .62, fires));
  let c = (1. - here - pow(max(1. - here, vec3f(.001)), 1. + lift) + (1. - exp(-light * within)) * (1. - .6 * own)) * mix(.45, 1., rests);
  // What glows by itself goes on glowing in the dark.
  // Behind the golden figure it gives way to that.
  let behind = exp(-dot((spot - SPOT - vec2f(-45., 125.)) / vec2f(205., 120.), (spot - SPOT - vec2f(-45., 125.)) / vec2f(205., 120.)));
  let dusk = its.dusk * within * shaded * mix(.62 + .34 * behind, .88 + .12 * cloudy.b, rests) * (1. - mix(.5, .12, behind) * max(smoothstep(.45, .85, here.r - here.b), smoothstep(.62, .86, own) * smoothstep(.86, .96, here.r)));
  // What of the land stays is the same share of every colour. The rest is laid over it.
  let falls = dusky(here, dusk); let shares = falls / max(here, vec3f(.004)); let keeps = clamp(min(shares.r, min(shares.g, shares.b)), 0., 1.);
  return vec4f(c + max(falls - here * keeps, vec3f(0.)), 1. - keeps);
}`;

/** Shafts of light, once he stands there with both arms up. They come from the sun that he praises, slantwise through the mist behind him, few and with clear edges, and the broadest falls between his hands. Lengths are heights of him. */
const SHAFTS = `
${LOTS}
${GRAINY}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = (its.from_ + in.at * its.size * vec2f(1., -1.)) / ${float(tall)};
  let t = frame.time;
  // They show in the mist more than in clear air.
  let uv = pixelOf(in.position) / frame.pixels; let smoke = textureSampleLevel(haze, clamped, uv, 3.5).a;
  // Fire shines by itself, and no light is seen before it.
  let under = textureSampleLevel(scene, clamped, uv, 2.5).rgb; let clear = 1. - .9 * smoothstep(.26, .54, under.r - under.b);
  let dust = grain(p * vec2f(.13, .21) + vec2f(t * .0030, -t * .0012), .005);
  var light = vec3f(0.);
  for (var sun = 0; sun < 3; sun++) {
    let amount = its.beams[sun].z;
    if (amount < .004) { continue; }
    // As one sees it from the sun: how far to the side of him, and how far on its way past him.
    let way = its.beams[sun].xy; let q = p - vec2f(its.beams[sun].w / ${float(tall)}, .62);
    let along = dot(q, way); let meet = ${float(9)};
    let aside = dot(q, vec2f(way.y, -way.x)) * meet / max(meet - along, 2.) + (dust.g - .5) * .30;
    var most = 0.;
    for (var i = 0; i < 5; i++) {
      let one = lots(f32(i) + 1.3 + f32(sun) * 7., 0.);
      let middle = (f32(i) - 2.) * 1.06 + (one.x - .5) * .55; let half = select(.13 + .20 * one.y, .36, i == 2);
      let off = (aside - middle * select(1., 0., i == 2)) / half;
      // One edge of each is sharp, and the other loses itself.
      let edge = select(1.7 + 1.2 * one.z, .85, off < 0.);
      let band = (1. - smoothstep(1., 1. + edge, abs(off))) * mix(.60, 1., .5 + .5 * sin(t * (.21 + .2 * one.z) + one.x * 20.)) * select(.62 + .3 * one.y, 1., i == 2);
      most = max(most, band);
    }
    // Between them it is less bright, but never dark.
    most = mix(most, 1., .42) * smoothstep(3.0, 1.2, abs(aside));
    let bristle = grain(vec2f(aside * .9, along * .07) + f32(sun) * .3, .022).g;
    let ends = smoothstep(-.05, .30, p.y + .10 * dust.r) * smoothstep(-1.9, -.1, along + 1.1) * smoothstep(5.2, 1.6, along) * smoothstep(3.1, 1.6, abs(aside));
    light += mix(vec3f(1., .42, .22), vec3f(1., .60, .38), most) * most * ends * amount * (.62 + .7 * dust.b) * (.66 + .6 * bristle) * (.26 + .30 * smoke) * select(1.5, 1., sun == 0);
  }
  return vec4f((1. - exp(-light)) * clear, 0.);
}`;

const [across, up] = [FIGURE.ground[2] - FIGURE.ground[0], FIGURE.ground[3] - FIGURE.ground[1]];
const { drawings, cell: [armsWide], ground: [armsWest, armsSouth, armsEast, armsNorth] } = FIGURE.arms;
/** Pixels to a map unit in the drawings of its arms. */
const armsFine = armsWide / (armsEast - armsWest);
/** How long the light of the figure takes to run down it, in seconds. */
const RUNS_DOWN = 1.5;
/** What the golden figure and the blocks into which it breaks have in common. A spot of it is told in map units from where it stands, to the right and up. */
const STONY = `
const FROM = ${vector(FIGURE.ground[0], FIGURE.ground[3])}; const SIZE = ${vector(across, up)}; const HIGH = ${float(FIGURE.height)};
/** Its paint without any light in it: old rock on which the leaf is dull. */
fn stoneOf(own: vec3f) -> vec3f {
  let luma = dot(own, LUMA);
  return mix(own * vec3f(.80, .74, .78) * (.52 + .72 * luma), vec3f(luma) * vec3f(.50, .44, .47), .62 * smoothstep(.16, .40, own.r - own.b));
}
/** Old lava breaks into columns, and these into pieces. Every other column stands half a block higher. */
const GRID = ${vector(...BLOCK)};
fn luckOf(cell: vec2f) -> vec4f {
  return fract(sin(vec4f(dot(cell, vec2f(12.9898, 78.233)), dot(cell, vec2f(39.346, 11.135)), dot(cell, vec2f(73.156, 52.235)), dot(cell, vec2f(27.17, 91.71)))) * 43758.5453);
}
fn middleOf(cell: vec2f) -> vec2f { return cell + vec2f(.5, .5 + .5 * wrapped(cell.x, 2.)) + (luckOf(cell).xy - .5) * vec2f(.52, .58); }
/** A spot by columns and rows. The borders between these are crooked. */
fn crooked(p: vec2f) -> vec2f {
  return (p + vec2f(1.3 * sin(p.y * .37 + 1.1) + .6 * sin(p.y * .93 + p.x * .2), 1.1 * sin(p.x * .44 + .6) + .5 * sin(p.x * 1.13 + p.y * .3))) / GRID;
}
/** How long ago a block has broken off, in seconds: the hands first and the foot last. */
fn brokenOff(cell: vec2f, f: f32) -> f32 {
  let luck = luckOf(cell);
  return f - ${float(AVATAR_TIME.breaks)} - ${float(RUNS_DOWN * .9)} * (1. - clamp(middleOf(cell).y * GRID.y / ${float(1.15 * FIGURE.height)}, 0., 1.)) - .5 * luck.w;
}
/** How deep in the mist at its foot a spot lies, from 0 to 1, and how thick that is there. Whatever falls into it throws it up. */
fn sunk(seen: vec2f, f: f32) -> vec2f {
  let t = frame.time;
  let wisp = .58 * grain(vec2f(seen.x * 1.1 - t * .005, seen.y * 2.4), .014).b + .42 * grain(vec2f(seen.x * 2.9 + t * .004, seen.y * 6.1), .035).g;
  let thrown = smoothstep(${float(AVATAR_TIME.breaks + .5)}, ${float(AVATAR_TIME.breaks + 1.5)}, f) * (1. - .5 * smoothstep(${float(AVATAR_TIME.gone - .6)}, ${float(AVATAR_TIME.gone + .6)}, f));
  let line = .035 + .10 * smoothstep(.22, .50, abs(seen.x)) + .21 * thrown;
  return vec2f(1. - smoothstep(-.075, .085, seen.y - line + (.5 - wisp) * mix(.13, .34, thrown)), wisp);
}`;

/**
 * The golden figure. Melt wells up from its foot, white where it has just come and then cooling to old rock with worn gold. `home` says how late it gets to a spot, how
 * much brighter that is in the blaze of three suns, and which spots are arms. As long as these go up they come from their own drawings in `curtain` and lie behind the rest.
 * Without its light it is only stone, and block after block of that breaks off. From then on these are drawn by themselves.
 */
const GOLDEN = `
${constants(AVATAR_TIME)}
${LUMA}
${BELL}
${MISTY}
${DUSKY}
${GRAINY}
${CREST}
${NEARER}
${STONY}
${DUSTY}
const DRAWINGS = ${float(drawings)};
/** The colour of melt by its heat, from 1 where it has only just come to 0 where it is stone: white, yellow, orange, and last a dark red. */
fn melting(heat: f32) -> vec3f {
  let warm = mix(vec3f(.34, .050, .022), vec3f(.94, .28, .042), smoothstep(.10, .45, heat));
  return mix(mix(warm, vec3f(1., .57, .14), smoothstep(.42, .74, heat)), vec3f(1., .93, .74), smoothstep(.78, .98, heat));
}
/** The figure at a spot, as sharp as one sees it or by so many levels softer. */
fn figureAt(at: vec2f, p: vec2f, arm: f32, level: f32, softer: f32) -> vec4f {
  let whole = textureSampleLevel(picture, clamped, at, level + softer);
  if (its.heaves >= DRAWINGS) { return whole; }
  // Not even the faint rim of its raised arms may be left.
  let body = whole * (1. - smoothstep(.03, .22, arm));
  let own = vec2f(-abs(p.x) - ${float(armsWest)}, ${float(armsNorth)} - p.y) * ${float(armsFine)} + its.sole;
  if (any(own < vec2f(0.)) || any(own > its.box.zw)) { return body; }
  let rate = log2(f32(textureDimensions(curtain).x) * ${float(armsFine / ARMS_CELS.size[0])} * frame.grain.x / frame.scale);
  let arms = textureSampleLevel(curtain, clamped, (its.box.xy + clamp(own, vec2f(.5), its.box.zw - .5)) / ${vector(...ARMS_CELS.size)}, max(0., rate) + softer);
  return body + arms * (1. - body.a);
}
struct Block { cell: vec2f, next: vec2f, far: f32 }
/** The block to which a spot belongs, the one next to it, and how many map units it is from there to that. */
fn blockAt(p: vec2f) -> Block {
  let at = crooked(p); let own = floor(at); var best = 9.; var second = 9.; var found = Block(own, own, 9.);
  for (var i = -1; i <= 1; i++) {
    for (var j = -2; j <= 1; j++) {
      let one = own + vec2f(f32(i), f32(j)); let d = middleOf(one) - at; let far = dot(d, d);
      if (far < best) { second = best; found.next = found.cell; best = far; found.cell = one; } else if (far < second) { second = far; found.next = one; }
    }
  }
  let from_ = middleOf(found.cell); let to = middleOf(found.next);
  found.far = dot((from_ + to) * .5 - at, normalize(to - from_)) * 17.;
  return found;
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let f = its.since; let t = frame.time; let pixel = frame.grain.x / frame.scale;
  let p = FROM + in.at * SIZE * vec2f(1., -1.); let q = p / HIGH; let at = in.at;
  let level = max(0., log2(f32(textureDimensions(picture).x) * frame.grain.x / its.area.z));
  let told = apart(home, at, max(0., level - 1.)); let arm = told.r; let gain = told.g;
  let paint = figureAt(at, p, arm, level, 0.);
  // Haze stands behind its shoulders, so its black arms can be told from the dark behind them, and the glow of the melt goes ahead of that in the air. Its foot goes over into
  // the mist, and so does what is thrown up there.
  let hems = smoothstep(${float(FIGURE.ground[2])}, ${float(FIGURE.ground[2] - 24)}, abs(p.x)) * smoothstep(${float(FIGURE.ground[3])}, ${float(FIGURE.ground[3] - 26)}, p.y);
  let dome = clamp(p.y / 188. + .20 * pow(p.x / 62., 2.) * (1. - .75 * clamp(p.y / 188., 0., 1.)), 0., 1.);
  let round = (p - vec2f(0., 160.)) / vec2f(98., 60.);
  let hazy_ = .62 * smoothstep(BODY - .5, FIRST + 1.1, f) * (1. - smoothstep(SINKS + .7, SINKS + 2.4, f)) * exp(-dot(round, round)) * hems;
  let ahead = (dome - pow(clamp((f - CLIMBS) / (BODY - CLIMBS), 0., 1.), ${float(CLIMBING)})) * 188.;
  let glows = exp(-pow(max(0., ahead) / 19., 1.4) - pow(max(0., -ahead) / 55., 2.) - pow(max(0., abs(p.x) - mix(62., 8., dome * dome)) / mix(17., 30., dome * dome), 2.)) * smoothstep(CLIMBS - .1, CLIMBS + .3, f) * (1. - smoothstep(BODY - .2, BODY + .7, f)) * smoothstep(-.05, .04, q.y) * hems;
  let burns = smoothstep(CLIMBS - .5, CLIMBS + .8, f) * (1. - smoothstep(SINKS + ${float(RUNS_DOWN - .5)}, SINKS + ${float(RUNS_DOWN + .6)}, f));
  let thrown = smoothstep(${float(AVATAR_TIME.breaks + .5)}, ${float(AVATAR_TIME.breaks + 1.6)}, f);
  let foot = bell(q.x / (.42 + .12 * thrown)) * exp(-pow(max(0., q.y) / (.075 + .27 * thrown), 2.)) * max(.7 * burns, thrown * (1. - smoothstep(GONE - .2, GONE + 1.5, f))) * hems;
  let dust = dusty(p, f);
  if (max(max(paint.a, hazy_), max(max(glows, foot), dust.x)) < .003) { return vec4f(0.); }
  let rough = grain(q * vec2f(1.9, 1.2) + vec2f(0., -t * .010), .011); let fine = grain(q * vec2f(7.3, 4.6) + vec2f(t * .003, -t * .020), .041);
  let screen = pixelOf(in.position) / frame.pixels;

  // One closed front wells up from its foot to the crowns, first in the middle and in the gullies of the cloak. It gets into the folded arms from the shoulders.
  var late = mix(told.b, dome, .62);
  if (its.heaves < DRAWINGS) {
    let body = textureSampleLevel(picture, clamped, at, level).a * (1. - smoothstep(.03, .22, arm));
    late = mix(late, min(1., .67 + .0052 * length(vec2f(abs(p.x) - 28., p.y - 140.))), (1. - smoothstep(.2, .8, body)) * smoothstep(${float(armsSouth - 8)}, ${float(armsSouth + 6)}, p.y));
  }
  let climb = f - CLIMBS - (BODY - CLIMBS) * pow(clamp(late, 0., 1.), ${float(1 / CLIMBING)}) + (rough.g - .5) * .11 + (fine.r - .5) * .03;
  let there = smoothstep(0., .03, climb);
  // Before it falls, the light runs down from its hands to its foot.
  let down = 1. - clamp(q.y / 1.18, 0., 1.);
  let drained = f - SINKS - ${float(RUNS_DOWN)} * down + (rough.b - .5) * .22;

  var cover = paint.a * there;
  let own = paint.rgb / max(paint.a, .001); let luma = dot(own, LUMA);
  let leaf = smoothstep(.16, .40, own.r - own.b); let vein = smoothstep(.60, .85, own.r) * smoothstep(.42, .20, own.b / max(own.r, .01));
  let lives = 1. - smoothstep(-.10, .25, drained);
  // It stands in the dusk that it brings, lit from below by its own fire.
  var c = mix(stoneOf(own), own * mix(vec3f(.80, .74, .78), vec3f(1.12, 1., .86), leaf) * (.52 + .72 * luma), lives);
  // What looks down catches the light of its own fire, deep in the gullies and on their edges.
  let under = exp(-pow(max(q.y, 0.) / .30, 1.4)) * lives;
  c += vec3f(1., .34, .07) * under * (.10 + 1.5 * luma * luma) * smoothstep(.25, .65, rough.g) * .9;
  // The veins breathe, and light goes on running up through the gold.
  let run = smoothstep(.54, .82, grain(vec2f(q.x * 2.2, q.y * .9 - t * .046), .012).g) * lives;
  c = mix(c, own * (1.05 + .35 * sin(t * 1.1 + q.y * 9.)) + vec3f(.25, .07, .01) * run, vein * lives);
  c += vec3f(1., .60, .20) * leaf * run * .26 * luma * 2.;

  // The rims of the three dark suns shine on the edges of its arms and heads as these rise. Then the suns flare up, and their light comes down over it from its hands.
  let rims = smoothstep(FIRST - .5, FIRST + .7, f) * lives;
  let falls = smoothstep(0., .9, (f - FLARES) * 1.5 - down * .9 + (rough.r - .5) * .4) * lives;
  if (cover > .01 && rims > .002) {
    // From afar a rim of one map unit would be less than a pixel, and it has to tell the six arms from the night.
    let tiny = smoothstep(260., 90., HIGH * frame.scale);
    let reach = 1.6 + .6 * exp2(level) * SIZE.x / f32(textureDimensions(picture).x) + .5 * pixel * tiny;
    var rim = 0.; var ways = array<vec2f, 3>(vec2f(-.06, .99), vec2f(-.90, .43), vec2f(.90, .43));
    // Far from every edge there is none.
    if (figureAt(at, p, arm, level, 3.).a < .985) {
      for (var sun = 0; sun < 3; sun++) {
        let to = ways[sun] * reach;
        rim += max(0., paint.a - figureAt(at + to / SIZE * vec2f(1., -1.), p + to, arm, level, 1.).a);
      }
    }
    let strokes = .10 + .90 * smoothstep(.34, .66, .6 * fine.g + .4 * rough.r);
    c += vec3f(1., .50, .17) * min(rim, 1.) * (.34 + .66 * mix(strokes, 1., .25 * tiny)) * rims * (1. - falls) * (.80 + .60 * tiny) * smoothstep(mix(.30, .46, tiny), mix(.85, .80, tiny), q.y);
    // Folds, rims and leaf catch it, and between them the rock stays dark.
    c += ((own * vec3f(1.5, 1.02, .50) + vec3f(1., .58, .18) * .42) * gain * (.45 + 1.15 * gain) + vec3f(1., .64, .27) * min(rim, 1.) * strokes * .85 * smoothstep(.22, .80, q.y) + own * vec3f(.62, .34, .12) * (.35 + .65 * q.y)) * falls;
  }
  // What has just come glows. Then a dark crust grows over it from the ridges, and only its cracks and the deep places stay hot for a while.
  let heat = exp(-max(0., climb) * (2.3 + 3.2 * luma)); let net = min(abs(rough.b + .5 * fine.g - .75), abs(fine.b + .35 * rough.r - .68) * 1.4);
  let crack = bell(net / (.030 + .10 * heat)); let crust = smoothstep(-.12, .10, .55 * rough.r + .45 * fine.g + .55 * luma + .06 - heat * 1.12);
  // It runs up in streaks, and the folds under it show.
  let streak = grain(vec2f(q.x * 5.2, q.y * .55 - t * .05), .030).r;
  let molten = melting(heat * (.80 + .26 * streak)) * (.60 + .95 * luma + .32 * streak) + vec3f(1., .80, .48) * bell(climb / .055) * .85;
  let stone = c * mix(1., .55, smoothstep(.02, .3, heat)) + vec3f(.46, .085, .016) * smoothstep(.04, .55, heat) * (.55 + .9 * streak) + melting(min(.78, heat * 1.4 + .14)) * crack * smoothstep(.015, .16, heat) * (.35 + .65 * smoothstep(.05, .4, heat));
  // Its edge is deep orange, for yellow that is half gone over the dark turns green.
  c = mix(vec3f(1., .40, .07), mix(molten, stone, crust), smoothstep(.2, 1., there)); let hotness = smoothstep(.02, .4, heat);
  // The last of its light gathers in a line that runs down over it.
  c += vec3f(1., .56, .18) * bell(drained / .13) * (.02 + 4.2 * luma * luma + .5 * vein);
  if (f > ${float(AVATAR_TIME.breaks - .7)}) {
    // Behind that it is grey. Cracks open round each block before it falls, and where one has gone the rock shows its raw side.
    let block = blockAt(p); let age = brokenOff(block.cell, f); let beside = brokenOff(block.next, f);
    let opens = smoothstep(-.6, -.04, max(age, beside));
    let raw = mix(vec3f(.042, .030, .038), vec3f(.15, .095, .085), smoothstep(.3, .7, fine.r)) + vec3f(.95, .30, .05) * .6 * smoothstep(.5, .75, fine.g) * exp(-max(0., beside) * 2.4) * opens;
    c = mix(c, raw, opens * (1. - smoothstep(.10 + .55 * opens, .10 + .55 * opens + 1.4 * pixel, block.far)) * .9);
    c = mix(c, raw, step(0., beside) * (1. - smoothstep(.8, 3., block.far)) * .8);
    cover *= step(age, 0.) * mix(1., smoothstep(0., 1.2 * pixel, block.far), step(0., beside));
  }
  // Where red is full, more light would turn yellow to lemon.
  c.g = mix(c.g, min(c.g, min(c.r, 1.) * (.80 + .18 * c.b)), hotness);
  c = dusky(min(c, vec3f(1.)), .30 * its.dusk * (1. - hotness));

  // It rises out of the mist of the valley, which its fire lights.
  let deep = sunk(q, f); let sinks = deep.x; let wisp = deep.y;
  let blazes = smoothstep(FLARES, FULL, f) * (1. - smoothstep(SINKS + 1., SINKS + 3., f));
  let mist = dusky(mistAt(screen), its.dusk) * (.84 + .40 * wisp) * (1. + vec3f(.62, .38, .22) * blazes) + vec3f(.20, .072, .026) * burns * smoothstep(.44, .84, wisp) * exp(-pow(q.x / .30, 2.) - pow(max(0., q.y) / .14, 2.));
  // What glows in there makes the mist before it glow.
  c = mix(mix(c, c * vec3f(1.05, .58, .28), sinks * hotness), mix(mist, vec3f(.70, .26, .085) * (.35 + 1.1 * wisp), .78 * hotness), .04 + .86 * sinks * sinks * (.55 + .45 * smoothstep(.36, .62, wisp)));
  // It stands behind the crest of the saddle, on which stones and strokes of the brush lie, and behind the ridge in the west with its spires.
  let hides = nearer(p + ${vector(...FIGURE.behind)}, screen);
  let clears = p.y + ${float(FIGURE.behind[1])} - crestAt(p.x + ${float(FIGURE.behind[0])}) + (fine.g - .5) * 3.;
  let hidden = smoothstep(-.45, .45 + pixel, clears) * (1. - hides); c = mix(c, vec3f(.86, .27, .045), hotness * smoothstep(1., .3, hidden));
  let solid = cover * hidden * (1. - smoothstep(.02, -.045, q.y + (wisp - .5) * .10));

  var behind = vec4f(vec3f(1., .40, .09) * .46 * glows + vec3f(1., .72, .32) * .20 * glows * glows, 0.);
  if (hazy_ > .003) {
    let smoke = grain(vec2f(q.x * .9, q.y * .55 - t * .008), .010).g * .6 + grain(vec2f(q.x * 2.3 + .3, q.y * 1.5 - t * .013), .026).r * .4;
    // At night it is lighter than its arms. When these shine in the blaze it is the dark smoke of its rock, or their gold would be lost before the golden roofs.
    behind += vec4f(dusky(mistAt(screen) * 1.10, .55 * its.dusk) * (.80 + .5 * smoke) * mix(vec3f(1.), vec3f(.50, .37, .34), blazes) + vec3f(.17, .092, .050) * (1. - .55 * blazes), 1.) * hazy_ * (1. + .28 * blazes) * smoothstep(.22, .62, smoke);
  }
  let bank = .78 * foot * smoothstep(.40 - .12 * thrown, .74, wisp);
  behind = (vec4f(mist, 1.) * bank + behind * (1. - bank)) * (1. - hides);
  let covers = .92 * (1. - hides) * dust.x * hems * smoothstep(${float(FIGURE.ground[1])}, ${float(FIGURE.ground[1] + 12)}, p.y);
  return (vec4f(dustOf(dusky(mistAt(screen), its.dusk), dust.y), 1.) * covers + (vec4f(c, 1.) * solid + behind * (1. - solid)) * (1. - covers)) * its.opacity;
}`;

/**
 * The blocks into which it breaks, each with the paint that it had in the figure. They start slowly, turn as they fall and are lost in the mist. A few small ones get over
 * the crest of the saddle, jump there and lie still until the mist comes back. The light of the suns is on the sides of a block that look up, and one can see how thick it is.
 */
const FALLING = `
${constants(AVATAR_TIME)}
${LUMA}
${GRAINY}
${CREST}
${STONY}
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) own: vec4f, @location(2) @interpolate(flat) turns: vec4f,
  @location(3) @interpolate(flat) a: vec4f, @location(4) @interpolate(flat) b: vec4f, @location(5) @interpolate(flat) c: vec4f, @location(6) @interpolate(flat) d: vec4f,
}
const FALLS = 150.;
/** How high a stone is that landed so long ago and jumps up again three times. */
fn hops(since: f32, first: f32) -> f32 {
  var left = since; var high = first;
  for (var i = 0; i < 3; i++) {
    let half = sqrt(2. * high / FALLS);
    if (left < 2. * half) { return high - .5 * FALLS * (left - half) * (left - half); }
    left -= 2. * half; high *= .28;
  }
  return 0.;
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  var cell = seed.xy; var age = brokenOff(cell, its.since); let luck = luckOf(cell);
  var small = 1.; var turn = (luck.z - .5) * 2.8 * age * (.5 + age); var lifts = 0.;
  var middle = middleOf(cell) * GRID;
  // The arms fly a little outwards, and the rest goes down where it stood.
  var place = middle + vec2f((middle.x * .13 + (luck.x - .5) * 12.) * age, (3. + 9. * luck.y) * age - .5 * FALLS * age * age);
  var shown = step(0., age) * step(-34., place.y);
  if (its.lands > 0.) {
    // Each comes from its own side, never where he sits.
    let more = fract(seed * 7.13 + seed.yzwx * 3.7); let side = select(-1., 1., more.y > .5);
    cell = vec2f(floor(seed.x * 6.) - 3., 1. + floor(seed.y * 4.)); middle = middleOf(cell) * GRID; small = .06 + .12 * more.w * more.w;
    let lands = ${float(AVATAR_TIME.breaks + 1.05)} + 1.4 * seed.z; age = its.since - lands; let slides = (1. - exp(-2.1 * max(0., age))) / 2.1;
    // They roll down the slope on which they land, so they do not lie in a row.
    var ground = vec2f(side * (16. + 40. * more.x), -3. - 19. * seed.w) + vec2f(side * (5. + 20. * more.z), -(4. + 10. * more.w)) * (slides + .5 * min(0., age));
    ground.y += .7 * crestAt(ground.x);
    lifts = select(.5 * FALLS * age * age, hops(age, 6. + 7. * more.z), age > 0.);
    place = ground + vec2f(0., lifts + 9. * small) - ${vector(...FIGURE.behind)}; turn = side * -(3. + 5. * more.x) * (slides + min(0., age)) + seed.w * 6.;
    shown = step(-.75, age) * (1. - smoothstep(CLOSES + .5, CLOSES + 1.3, its.since + .012 * (abs(ground.x) - 40.)));
  }
  let mid = middleOf(cell); let reach = 23. * small + 1.6 * frame.grain.x / frame.scale + 7. * its.lands;
  let q = (corner * 2. - 1.) * reach;
  let clips = select(vec4f(0., 0., 0., 1.), clip(its.origin + (place + q) * frame.scale), shown > 0.);
  // What is beside a block bounds it.
  var ways = array<vec2f, 8>(vec2f(0., 1.), vec2f(0., -1.), vec2f(1., 1.), vec2f(1., 0.), vec2f(1., -1.), vec2f(-1., 1.), vec2f(-1., 0.), vec2f(-1., -1.));
  for (var i = 0; i < 8; i++) { ways[i] = middleOf(cell + ways[i]) - mid; }
  return Between(clips, q, vec4f(mid, small, lifts), vec4f(cos(turn), sin(turn), age, shown), vec4f(ways[0], ways[1]), vec4f(ways[2], ways[3]), vec4f(ways[4], ways[5]), vec4f(ways[6], ways[7]));
}`;
const STONES = `
${MISTY}
${DUSKY}
${DUSTY}
${NEARER}
/** How far inside a block a spot of the figure lies, in map units, and which way the nearest side looks. */
fn inside(p: vec2f, in: Between) -> vec3f {
  let at = crooked(p) - in.own.xy; var ways = array<vec2f, 8>(in.a.xy, in.a.zw, in.b.xy, in.b.zw, in.c.xy, in.c.zw, in.d.xy, in.d.zw);
  var least = 9.; var faces = vec2f(0., 1.);
  for (var i = 0; i < 8; i++) {
    let long = length(ways[i]); let far = .5 * long - dot(at, ways[i]) / long;
    if (far < least) { least = far; faces = ways[i] * GRID; }
  }
  return vec3f(least * 17., normalize(faces));
}
fn painted(p: vec2f, level: f32) -> vec4f { return textureSampleLevel(picture, clamped, (p - FROM) / SIZE * vec2f(1., -1.), level); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let small = in.own.z; let age = in.turns.z; let pixel = frame.grain.x / frame.scale / small; let lands = its.lands > 0.;
  let turned = mat2x2f(in.turns.x, -in.turns.y, in.turns.y, in.turns.x);
  let p = in.own.xy * GRID + turned * in.at / small;
  let level = max(0., log2(f32(textureDimensions(picture).x) / SIZE.x * pixel));
  let front = inside(p, in); let paint = painted(p, level);
  // Its far side shows below and to the right of it.
  let thick = p - turned * vec2f(1.5, -2.5); let side = inside(thick, in);
  let fronts = smoothstep(-.6 * pixel, .6 * pixel, front.x) * smoothstep(.2, .6, paint.a); let sides = smoothstep(-.6 * pixel, .6 * pixel, side.x) * smoothstep(.2, .6, painted(thick, level).a);
  let body = max(fronts, sides);
  // Under one that jumps on the saddle its shadow waits.
  let under = in.at / small + vec2f(-5.5, in.own.w / small + 10.);
  // Of one that is smaller than a pixel hardly anything is left, and nothing of its shadow.
  let wide_ = 10. * small * frame.scale / frame.grain.x;
  let shade = select(0., .80 * smoothstep(.7, 3., wide_) * exp(-dot(under, under * vec2f(1., 6.5)) / 170.) * exp(-in.own.w / 5.), lands);
  if (max(body, shade) < .004) { return vec4f(0.); }
  let own = paint.rgb / max(paint.a, .001); let rough = grain(p / HIGH * vec2f(6.1, 4.3) + in.own.xy, .035);
  let faces = vec2f(dot(vec2f(in.turns.x, -in.turns.y), front.yz), dot(vec2f(in.turns.y, in.turns.x), front.yz));
  let edge = 1. - smoothstep(.0, 2.6, front.x); let looks = dot(faces, vec2f(-.50, .87));
  let hot = exp(-max(0., age) * 2.4) * select(1., 0., lands);
  var c = stoneOf(own) * (1.06 + .34 * sin(atan2(in.turns.y, in.turns.x) + in.own.x * 2.4) * smoothstep(0., .3, age));
  c = c * (1. - .55 * edge * max(0., -looks)) + (vec3f(.30, .205, .165) + own * .5) * edge * max(0., looks) * (.45 + .8 * rough.g) * smoothstep(0., .22, age) + vec3f(.95, .30, .05) * edge * hot * .30 * smoothstep(.4, .7, rough.r);
  let raw = mix(vec3f(.040, .028, .036), vec3f(.135, .085, .078), smoothstep(.3, .7, rough.b)) + vec3f(.95, .28, .05) * hot * .5 * smoothstep(.45, .75, rough.r);
  c = dusky(mix(raw, c, fronts), .30 * its.dusk);
  var a = body;
  if (!lands) {
    // What falls into the mist is gone.
    let spot = (pixelOf(in.position) - its.origin) / frame.scale; let deep = sunk(spot / HIGH + vec2f(0., .15), its.since); let dust = dusty(spot, its.since);
    let mist = dusky(mistAt(pixelOf(in.position) / frame.pixels), its.dusk);
    c = mix(mix(c, mist, .10 + .45 * deep.x), dustOf(mist, dust.y), .80 * dust.x);
    // Before the hills they are only as long as they are up in the air.
    a *= (1. - smoothstep(.10, .80, deep.x)) * (1. - nearer(spot + ${vector(...FIGURE.behind)}, pixelOf(in.position) / frame.pixels));
  } else {
    // These are of the rock of the saddle, bright where they look up.
    let up_ = smoothstep(-.75, .85, dot(in.at / (11. * small), vec2f(-.42, .91)) + (rough.g - .5) * .9);
    c = dusky(mix(vec3f(.145, .100, .105), vec3f(.47, .325, .275), up_) * (.72 + .5 * rough.r) * (1. - .35 * (1. - fronts)), .30 * its.dusk);
    a *= smoothstep(0., 1.8, wide_);
  }
  // Not even their shadows are black.
  return vec4f(c * a + vec3f(.115, .072, .078) * shade * (1. - a), a + shade * (1. - a)) * in.turns.w * its.opacity;
}`;

/** The lines from each shoulder to the fingertips and the middle of its back, in map units from where it stands: ash falls from there. */
const FALLS_FROM = [[-30, 140, -50, 203], [30, 140, 50, 203], [-32, 134, -81, 183], [32, 134, 81, 183], [-32, 128, -100, 158], [32, 128, 100, 158], [-26, 128, -46, 30], [26, 128, 46, 30]] as const;
/** Seconds after they set out in which the arms of the figure are up. */
const HEAVED = 15 * HEAVES / BEATS;
/**
 * Crumbs of the crust that break off as the figure moves and splinters of the blocks into which it breaks: thin leaves that turn as they fall, bright on their hot side, and
 * cool to ash. The last of the light flies to him in long threads, into the sun on his cloak.
 */
const ASHES = `
${constants(AVATAR_TIME)}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) heat: vec3f, @location(2) @interpolate(flat) own: vec4f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  var from_ = array<vec4f, ${FALLS_FROM.length}>(${FALLS_FROM.map((one) => vector(...one)).join(', ')});
  let which = min(${FALLS_FROM.length - 1}, i32(seed.x * ${FALLS_FROM.length}.)); let line = from_[which];
  let along = fract(seed.y * 7.31 + seed.w); let more = fract(seed.zwxy * 13.7 + seed.x);
  let start = mix(line.xy, line.zw, along) + (more.xy - .5) * vec2f(15., 11.);
  // Some are shaken off by the arms on their way up, some are what is left of it, and some fly home with the light.
  let kind = select(select(0, 1, seed.w > .34), 2, seed.w > .78);
  let part = select(select(OTHERS, FIRST, which < 2), CLIMBS + (1. - along) * 1.9 + .3, which > 5);
  let down = 1. - clamp(start.y / ${float(1.18 * FIGURE.height)}, 0., 1.);
  var begins = part + more.z * ${float(HEAVED)}; var lasts = 1.3 + 1.5 * more.w;
  if (kind == 1) { begins = BREAKS + ${float(RUNS_DOWN * .9)} * down + .5 * more.z; lasts = 1.0 + .9 * more.w; }
  if (kind == 2) { begins = SINKS + ${float(RUNS_DOWN)} * down + more.z * .5; lasts = max(.9, GONE - begins) * (.72 + .28 * more.w); }
  let age = its.since - begins; let u = clamp(age / lasts, 0., 1.);
  var p = start + vec2f((more.x - .5) * 14. * age + 2.6 * sin(age * (2.1 + 2.4 * seed.z) + seed.x * 40.), 4. * more.y * age - (15. + 13. * seed.z) * select(1., 4.2, kind == 1) * age * age);
  var goes = vec2f(1., 0.); var long = 0.;
  if (kind == 2) {
    // On its way to him it swings round him once. Its trail shows how fast it goes.
    let home_ = vec2f(0., ${float(EMBLEM.sits * tall)}) - ${vector(...FIGURE.behind)}; let way = home_ - start; let before = max(0., u - .05);
    let pulls = vec2f(u * u * (2.4 - 1.4 * u), before * before * (2.4 - 1.4 * before)); let swings = vec2f(sin(3.1416 * u), sin(3.1416 * before)) * (more.y - .5) * .56;
    p = start + way * pulls.x + vec2f(-way.y, way.x) * swings.x;
    goes = p - start - way * pulls.y - vec2f(-way.y, way.x) * swings.y; long = clamp(length(goes) * 1.1, .9, 7.5); goes = normalize(goes + vec2f(.0001, 0.));
  }
  // What falls is lost in the mist at its foot.
  let shown = smoothstep(0., .06, u) * smoothstep(1., select(.78, .95, kind == 2), u) * step(0., age) * select(smoothstep(4., 22., p.y), 1., kind == 2);
  let size = select(.55 + 2.0 * seed.z * seed.z + select(0., .5, kind == 1), .42 + .55 * more.z, kind == 2) * (1. - .45 * u);
  let spin = seed.x * 40. + age * (1.6 + 3.4 * more.y) * select(1., -1., more.w > .5); let tilt = cos(age * (3.2 + 4. * more.z) + seed.y * 20.);
  let q = (corner * 2. - 1.) * vec2f(size, size * (.30 + .62 * abs(tilt)));
  var turned = vec2f(cos(spin) * q.x - sin(spin) * q.y, sin(spin) * q.x + cos(spin) * q.y);
  if (kind == 2) { let along = (corner.x * 2. - 1.) * (long + 1.); let across = (corner.y * 2. - 1.) * (.9 + .5 * more.z); turned = goes * (along - long) + vec2f(-goes.y, goes.x) * across; }
  let place = select(vec4f(0., 0., 0., 1.), clip(its.origin + (p + turned) * frame.scale), shown > 0.);
  // What the arms shake off is still hot and cools on its way. Of the stone that is left only the edges glow.
  return Between(place, corner * 2. - 1., vec3f(select(select(.10, .34, kind == 1) + u * 1.0 - .1 * tilt, .12, kind == 2), tilt, select(0., 1., kind == 2)), vec4f(shown * its.opacity * min(1., size * frame.scale * .9), more.xyz));
}`;
const ASH = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at;
  if (in.heat.z > .5) {
    // A thread of light: a bright head, and a trail that grows thinner and redder.
    let trail = clamp(p.x * .5 + .5, 0., 1.); let thin = p.y / (.16 + .84 * trail * trail);
    let glow = exp(-thin * thin * 5.) * trail * trail * smoothstep(1., .86, p.x); let core = exp(-thin * thin * 60.) * smoothstep(.35, .95, trail) * smoothstep(1., .90, p.x);
    return vec4f(mix(vec3f(1., .34, .06), vec3f(1., .60, .20), trail) * glow * .80 + vec3f(1., .82, .44) * core * .85, .16 * core) * in.own.x;
  }
  // A torn leaf, no round spark.
  let torn = textureSampleLevel(grainMap, tiled, p * .13 + in.own.yz * 7., 0.).r;
  let far = abs(p.x) * .78 + abs(p.y) * .72 + (torn - .5) * .9;
  let leaf = 1. - smoothstep(.52, .52 + 2.2 * fwidth(p.x) + .06, far);
  let heat = in.heat.x + .30 * smoothstep(.2, .7, far) * (1. - in.heat.z);
  let c = mix(mix(vec3f(1., .90, .58), vec3f(1., .47, .11), smoothstep(.0, .34, heat)), mix(vec3f(.62, .11, .03), vec3f(.085, .062, .070), smoothstep(.62, 1.0, heat)), smoothstep(.34, .70, heat));
  let a = leaf * in.own.x;
  // Hot ones shine, and cold ones only stand before what is behind.
  return vec4f(c, mix(.55, .92, smoothstep(.4, .9, heat))) * a;
}`;

export const STAGES = {
  saddle: [RECTANGLE, SADDLE], pilgrim: [PILGRIM, GILDED], sunlit: [RECTANGLE, SUNLIT], daylight: [RECTANGLE, DAYLIGHT], shafts: [RECTANGLE, SHAFTS],
  golden: [RECTANGLE, GOLDEN], stones: [FALLING, STONES], ashes: [ASHES, ASH],
} satisfies Stages;
