import { WALL } from '../../art/scroll';
import { float } from './numbers';

/** Where mist hangs. */
export const MIST = `
/** What the map says of the mist at a spot, each from 0 to 1: painted cloud, and how much low mist hangs between things that stand in it. */
var<private> cloudy: f32; var<private> hazy: f32;
/** How far the maps tell where it hangs. From afar the paint alone does. */
var<private> mapped: f32;
/** How far painted cloud is from anything solid, in 亿里 up to 16. */
var<private> room: f32;
/** What the map says of the mist beside a pixel. */
fn hangs(offset: vec2f) -> f32 { let q = here + offset / frame.pixels; return textureSampleLevel(air, clamped, q, 0.).r / max(textureSampleLevel(motion, clamped, q, 0.).a, .02); }
/** How much of what a pixel shows is mist, from 0 to 1; 'step' is how many pixels of the scene it stands for. */
fn misty(step: f32) -> f32 {
  // The maps take over slowly as the reader comes closer, so that nobody sees them arrive.
  mapped = known * smoothstep(1.4, 2.8, frame.level);
  let mist = hung.r / max(known, .02);
  // Between .40 and .66 lies cloud. The value climbs through that range once more where low mist ends at a rock, but far more steeply.
  let span = clamp((mist - .40) / .26, 0., 1.);
  cloudy = mapped * smoothstep(.30, .40, mist) * (1. - smoothstep(.68, .74, mist));
  if (cloudy > 0.) {
    let steep = max(abs(hangs(vec2f(step, 0.)) - mist), abs(hangs(vec2f(-step, 0.)) - mist)) + max(abs(hangs(vec2f(0., step)) - mist), abs(hangs(vec2f(0., -step)) - mist));
    cloudy *= 1. - smoothstep(.10, .25, steep / (frame.camera.z * step));
  }
  hazy = mapped * clamp((mist - .76) / .24, 0., 1.);
  room = cloudy * span * span * 16.;
  // From afar no map says where mist hangs, but it has no colour of its own and is paler than what lies around it. Heaven is all pale cloud.
  let unmapped = (1. - mapped) * there.b * (1. - there.r);
  if (unmapped <= 0.) { return cloudy + hazy; }
  let around = textureSampleLevel(scene, clamped, here, 6.).rgb; let near = textureSampleLevel(scene, clamped, here, 2.5).rgb;
  let high = max(near.r, max(near.g, near.b)); let low = min(near.r, min(near.g, near.b));
  let pale = max(smoothstep(-.03, .12, dot(near - around, LUMA)), heaven * smoothstep(.36, .60, dot(near, LUMA))) * (1. - smoothstep(.12, .30, high - low));
  return cloudy + hazy + unmapped * pale;
}
/**
 * Four smooth fields from -1 to 1 that wander along 'way', at 'pace' CSS pixels a second at the closest zoom of a screen with two pixels to each. Their heaps are 'size' CSS pixels
 * wide at the closest zoom and smaller from afar, where the painted ones are as well.
 */
fn swell(spot: vec2f, size: f32, way: vec2f, pace: f32) -> vec4f {
  let part = fract(frame.level);
  var fields: array<vec4f, 2>;
  for (var i = 0; i < 2; i++) {
    let n = floor(frame.level) + f32(i); let wide = 4. * size * exp2((n - 7.) * .5) * sqrt(frame.ratio);
    let q = (spot * COARSEST * exp2(n) - way * pace * sqrt(2. * frame.ratio) * exp2((n - 7.) * .5) * frame.time) / wide * 16. + .5; let f = fract(q);
    fields[i] = endless((floor(q) + f * f * f * (f * (f * 6. - 15.) + 10.) - .5) / 16., 4.) * 2. - 1.;
  }
  return mix(fields[0], fields[1], part) / length(vec2f(1. - part, part));
}
/** Which way steam rises at a spot, as the maps tell, or nothing where none does. */
fn rises() -> vec2f {
  let up = moving.rg * 2. - 1.;
  return select(vec2f(0.), normalize(up), up.y > .25 && cloudy > .01);
}
/** How far mist has rolled at a spot, as a share of 24 CSS pixels at the closest zoom, how much light its slope catches, and which moment of its own it has, all from -1 to 1. */
fn heaving() -> vec4f {
  let steams = step(.5, length(rises()));
  let blows = select(vec2f(wind, .06), vec2f(.45, .89), steams > 0.);
  // The same field a quarter of a wave farther on: together they carry the paint round in circles.
  let ahead = 135. * exp2((frame.level - 7.) * .5) * sqrt(frame.ratio) * frame.camera.z * vec2f(blows.x, blows.y * steams);
  let rise = swell(ground, 270., blows, 85.).r; let lean = swell(ground + ahead, 270., blows, 85.).r;
  return vec4f(-(vec2f(lean * wind, rise * 1.15) * 14. + swell(ground, 90., blows, 60.).gb * 3.) / 24., rise * .6 + lean * .4, swell(ground, 560., vec2f(0.), 0.).a);
}`;

/** What hangs in the air: mist, clouds, the wall of heaven and the lights over the northern snow. */
export const AIR = `
/** Noise without the fine grain, and without creases however large it is drawn. */
fn calm(ground: vec2f, size: f32, drift: vec2f) -> vec4f {
  let k = patternScale(size);
  var fields: array<vec4f, 2>;
  for (var i = 0; i < 2; i++) {
    let q = (ground * k * f32(i + 1) + drift) * 32. + .5; let f = fract(q);
    fields[i] = textureSampleLevel(grainMap, tiled, (floor(q) + f * f * f * (f * (f * 6. - 15.) + 10.) - .5) / 32., 3.);
  }
  return mix(fields[0], fields[1], fract(frame.patternLevel));
}

/** How much mist hangs at a pixel, and how much light its slope catches, from -1 to 1. */
var<private> much: f32; var<private> slope: f32;
/** Whether it is steam, which goes a way of its own. */
var<private> steams: bool;
/** The mist around a spot. Where there is hardly any, the little that was kept of its colour is too coarse to use, and a wider ground answers. */
fn nearby(q: vec2f) -> vec4f {
  let some = textureSampleLevel(haze, clamped, q, 3.);
  return some * smoothstep(.03, .25, some.a) + textureSampleLevel(haze, clamped, q, 6.) * .03;
}
/** The mist alone at a spot, and what hangs around it where something stands or none is. */
fn alone(offset: vec2f) -> vec4f {
  let q = here + offset / frame.pixels;
  let own = textureSampleLevel(haze, clamped, q, 0.); let mist = own * smoothstep(.05, .30, own.a) + nearby(q) * .05;
  // Of a mere trace no colour can be told.
  return vec4f(mist.rgb / max(mist.a, 1e-9), smoothstep(.0002, .002, mist.a));
}
/**
 * The mist as it was a way upwind. The way grows only slowly from the edge of the mist inwards, so nothing tears there.
 * In open cloud the paint itself comes along; where something stands in the mist or before it, that stays as it was painted and only the mist goes on.
 */
fn upwind(way_: vec2f, most: f32, open: f32) -> vec3f {
  var way = way_;
  way *= min(1., most / max(length(way), .01));
  let goes = open * (1. - stands(way));
  let c = paint(way * goes);
  if (goes > .99) { return c; }
  let begin = alone(way); let own = alone(way * goes);
  return c + (begin.rgb - own.rgb) * much * min(begin.a, own.a);
}
/** Seconds in which a heap of the painted cloud crosses its place before another has risen there. */
const CROSSING = 5.;
/**
 * The painted mist itself moves. Its heaps rise, lean over with the wind and sink again, their edges curl, and all of it
 * drifts. For that two samples of the paint take turns; they are never laid over each other, so nothing blurs: where a heap
 * rises, the bright crowns of the one that comes appear first, and where it sinks, its hollows. So the cloud as a whole never flares.
 */
fn rolling() -> vec3f {
  misty(1.);
  much = textureSampleLevel(haze, clamped, here, 0.).a * (1. - stood) * frame.alive * calmed;
  slope = 0.;
  steams = false;
  if (max(much, cloudy) * frame.alive * calmed <= .01) { return paint(vec2f(0.)); }
  stir(SLOWLY);
  // From afar the paint comes along where nothing but cloud lies around.
  let size = exp2((frame.level - 7.) * .5) * sqrt(frame.ratio); let open = max(cloudy, (1. - mapped) * smoothstep(.80, .97, textureSampleLevel(haze, clamped, here, 3.).a));
  let heave = textureSampleLevel(heaves, clamped, here, 0.);
  let up = rises();
  steams = any(up != vec2f(0.));
  slope = heave.b * 2. - 1.;
  let rolled = (heave.rg * 2. - 1.) * 24. * size; let drift = select(vec2f(wind, .05) * 56., up * 90., steams) * size;
  // Every spot has a moment of its own, or the sea would pulse.
  let turn = frame.time / CROSSING * select(1., 1.6, steams) + heave.a * 1.8 - .9; let a = fract(turn) * 2. - 1.; let b = fract(turn + .5) * 2. - 1.;
  let most = (cloudy * .5 * room / frame.camera.z + (hazy + much * (1. - mapped)) * 34. * size) * calmed * (1. - .8 * hushed());
  let old = upwind(rolled - drift * a, most, open); let fresh = upwind(rolled - drift * b, most, open);
  let brighter = dot(fresh - old, LUMA);
  return mix(old, fresh, smoothstep(-.15, .15, abs(a) - .5 + .34 * clamp(slope * 4., -1., 1.) * brighter / (abs(brighter) + .05)));
}
/** Fronts drawn out along the wind and streaming with it, as broad on screen at every zoom: 'size' CSS pixels to a repeat, 'way' repeats a second in the view of a whole place, faster close up and slower from afar. */
fn stream(spot: vec2f, size: f32, way: vec2f) -> vec4f {
  // The finer octave keeps nearly the pace of the coarser one, so that together they are seen to go one way.
  let n = floor(frame.level); let k = repeatsAt(n, size);
  let run = vec2f(way.x * wind, way.y) * frame.time * exp2((n - 5.) * .5) / sqrt(frame.ratio);
  let fine = log2(256. / (size * frame.ratio)) + fract(frame.level);
  return mix(textureSampleLevel(grainMap, tiled, spot * k - run, fine), textureSampleLevel(grainMap, tiled, spot * k * 2. - run * 1.4142, fine), fract(frame.level));
}
/** Where the five colours of 五色谷 rise and which way each drifts: 五行灵气升腾交织成笼罩整片山谷的浩瀚五色灵瘴. */
const SPRINGS = array(vec4f(2665., -640., .97, -.24), vec4f(2790., -612., -.94, -.34), vec4f(2815., -690., -.99, -.12), vec4f(2630., -728., 1., .06), vec4f(2850., -740., -.98, .18));
/** Each as bright as white, so that a colour is light in the mist and never a stain on it. */
const HUES = array(vec3f(1.16, 1.00, .58), vec3f(.70, 1.13, .94), vec3f(.72, .98, 1.72), vec3f(1.42, .78, .98), vec3f(1.02, 1., 1.03));
/** Each colour drifts from the tree it rises from. Where two meet they are white again. */
fn miasma(c: vec3f) -> vec3f {
  let out_ = ground - vec2f(2735., -690.);
  if (dot(out_, out_) > 40000.) { return c; }
  var dye = vec3f(0.);
  var laden = 0.;
  for (var i = 0; i < 5; i++) {
    let way = SPRINGS[i].zw; let d = ground - SPRINGS[i].xy - way * 40.;
    let reach = exp(-dot(d, d) / 3600.) * smoothstep(.25, .80, calm(ground * vec2f(.8, 1.2) + f32(i) * vec2f(37., 91.), 1100., -way * .022 * frame.time).g);
    dye += (HUES[i] - 1.) * reach;
    laden += reach;
  }
  // Only pale mist takes a colour, the more the farther it is from the edge, and grows paler with it. What is dark shows through as it was painted.
  // Both are told softly, or the colour would end in a contour.
  let light = dot(c, LUMA); let deep = smoothstep(.15, .85, textureSampleLevel(haze, clamped, here, 3.5).a); let share = min(laden * 1.4, 1.) * smoothstep(.26, .74, dot(textureSampleLevel(scene, clamped, here, 4.).rgb, LUMA)) * deep * (1. - stood);
  return mix(c, mix(c, vec3f(light), .55) * (1. + .7 * dye / max(laden, .45)) + .10 * (1. - light), share * .75);
}
/** Light on what rises, soft shade on what sinks. */
fn lit(c: vec3f, tone: vec3f, relief: f32) -> vec3f {
  if (relief > 0.) { return 1. - (1. - c) * (1. - c * relief * .45); }
  // The shade is the painter's own soft shadow: a fifth darker than the cloud as a whole, in heaven a tenth, blue-grey where that is cool, pearl to lilac where it is warm, and with little of the sun's gold.
  // What is as dark already, or shows through where the cloud is thin, stays as it was painted.
  let light = dot(c, LUMA); let soft = mix(.8, .9, heaven) * max(dot(tone, LUMA), dot(textureSampleLevel(scene, clamped, at, 7.).rgb, LUMA)); let room = clamp((light - soft) / (.2 * light + .001), 0., 1.);
  let shade = vec3f(c.rg, mix(c.b, max(c.b, min(c.r, c.g)), .65)) * mix(vec3f(.81, .785, .83), vec3f(.77, .813, .85), smoothstep(-.02, .07, tone.b - tone.r));
  return mix(c, shade, min(-relief * 1.3, 1.) * room);
}
/** How far a bank may rise at a spot, as the maps tell. On its way from one range to another their value passes through a third for a pixel or two, so it is asked a little to all sides. */
fn mayRise() -> f32 {
  var sum = 0.;
  for (var i = 0; i < 4; i++) {
    let mist = textureSampleLevel(air, clamped, here + (vec2f(f32(i & 1), f32(i >> 1)) * 6. - 3.) * frame.ratio / frame.pixels, 0.).r / max(known, .02);
    sum += smoothstep(0., .22, mist) * (1. - smoothstep(.24, .30, mist)) + smoothstep(.36, .42, mist) * (1. - smoothstep(.64, .70, mist)) + smoothstep(0., .35, (mist - .76) / .24);
  }
  return sum * .25;
}
/** What the mist does beside drifting: its heaps catch the light, and banks rise in it. */
fn veils(c_: vec3f) -> vec3f {
  var c = c_;
  let near = hung.r;
  if (max(much, near) <= .01) { return c; }
  stir(SLOWLY);
  // The colour of the mist as a whole, taken a little lower down, where it lies before the foot of a rock.
  let wide = nearby(here - vec2f(0., 26.) * frame.detail / frame.pixels);
  let tone = wide.rgb / max(wide.a, 1e-9);
  c = lit(c, tone, slope * .2 * much);
  // Now and then a bank rises, swallows the foot of what stands in it and lets it go again. It is densest there and thins out into the open cloud.
  var bank = select((1. - smoothstep(0., 4., room)) * smoothstep(.0005, .004, wide.a) * known * calmed, 0., steams);
  if (bank > .01) { bank *= mayRise() * smoothstep(.50, .74, calm(ground * vec2f(1., 1.6), 1300., vec2f(-.034 * wind, 0.) * frame.time).b); }
  if (bank > .01) {
    // What differs from it and has mist all around stands before it, a chain or a blade say, and stays clear.
    let before = smoothstep(.10, .28, distance(c, tone)) * mix(.35, 1., smoothstep(.15, .50, textureSampleLevel(haze, clamped, here, 3.5).a));
    c = mix(c, tone, bank * (1. - stood) * (1. - before) * .8 * smoothstep(.02, .15, dot(tone - c, LUMA)));
  }
  return miasma(c);
}

/** The wall of heaven flows around the world and light runs along in it. At its void the currents of chaos whirl and pour over the edge. */
fn wallOfHeaven(c_: vec3f) -> vec3f {
  var c = c_;
  if (wall <= .01 || frame.alive <= 0.) { return c; }
  stir(SLOWLY);
  let out_ = ground - MIDDLE; let eye = (ground - vec2f(700., 5960.)) / vec2f(430., 185.);
  let far = length(out_); let rim = length(eye); let pit = 1. - smoothstep(1.3, 2.6, rim); let pours = smoothstep(5800., 5740., ground.y) * (1. - smoothstep(380., 700., abs(ground.x - 720.)));
  let along = vec2f(-out_.y, out_.x) / far; let whirl = normalize(vec2f(-eye.y * 430., eye.x * 185.) + .001);
  let way = mix(mix(along, whirl * smoothstep(.45, .9, rim), pit), vec2f(0., -1.), pours);
  // Two samples of the paint take turns, so it runs for ever and never leaves its place.
  let flow = way * min(mix(150., 95., pit) / frame.camera.z, 90. * frame.ratio);
  let turn = frame.time * .085 + dot(ground, vec2f(.0004, .0003)); let a = fract(turn); let share = abs(1. - 2. * a);
  let back = -flow * (a - .5); let on = -flow * (fract(a + .5) - .5);
  c = mix(c, mix(paint(back), paint(on), share), wall * within(back) * within(on));
  let light = noiseAt(frame.level, vec2f(atan2(out_.y, out_.x) * far * .42, far), vec2f(1.), 420., vec2f(-.045, .003) * frame.time).r - .5;
  // Only the painted currents carry it. The night between them stays clear.
  return c * (1. + light * wall * (1. - pit) * 1.1 * smoothstep(.08, .34, dot(c, LUMA)));
}

/** The primordial lights over the northern snow: curtains that hang in slow folds, brightest at their hem, with rays that wander along them. */
fn aurora(c: vec3f) -> vec3f {
  let north = smoothstep(1500., 2300., ground.y) * (1. - smoothstep(4400., 5300., ground.y)) * (1. - smoothstep(1500., 2500., abs(ground.x)));
  if (north <= 0.) { return c; }
  stir(SLOWLY);
  var lights = vec3f(0.); let fine = levelOf(grainMap, frame.camera.z * 2.3 / 2600.);
  for (var i = 0; i < 3; i++) {
    let n = f32(i); let x = ground.x / 2600.;
    let fold = textureSampleLevel(grainMap, tiled, vec2f(x * .34 + frame.time * (.0024 + n * .0008), .17 + n * .31), 2.).r - .5; let up = ground.y - 2150. - n * 640. - 900. * fold;
    let ray = vec2f(textureSampleLevel(grainMap, tiled, vec2f(x * 2.3 + fold - frame.time * .007 * (n + 1.), .43 + n * .21), fine).g, textureSampleLevel(grainMap, tiled, vec2f(x * 8.5 + fold * 3. - frame.time * .013, .11 + n * .37), fine + 1.9).b);
    let wave = .62 + .38 * sin(x * 8. + n * 2.4 - frame.time * .23 * (1. + n * .3)); let high = max(up, 0.);
    let light = smoothstep(-30., 60., up) * (exp(-high / (230. + 640. * ray.x)) + .8 * exp(-high / 75.)) * smoothstep(.24, .78, ray.x * .72 + ray.y * .28) * wave;
    lights += light * mix(vec3f(.10, .95, .66), vec3f(.50, .32, 1.), clamp(up / 620., 0., 1.));
  }
  // Snow is bright already, so the lights tint it before they shine.
  lights *= north * mix(.52, .08, smoothstep(2.6, 5.6, frame.level));
  let power = min(1., dot(lights, vec3f(.8)));
  return mix(c, c * mix(vec3f(.78), lights / max(.001, max(lights.r, max(lights.g, lights.b))), .52) + lights * .36, power * .85);
}`;

/** The ground and the island written over the water see the very same cloud and shadow. */
export const CLOUDS = `
fn wallAt(spot: vec2f) -> f32 {
  let far = distance(spot, MIDDLE);
  return smoothstep(${float(WALL)}, 5500., far) * (1. - smoothstep(6250., 6650., far));
}
/** How dense the clouds are over a spot of the ground, where neighbouring pixels lie so many 亿里 apart: heaps with puffs on them, torn at their edges. */
fn cloud(spot: vec2f, apart: f32) -> f32 {
  let bend = textureSampleLevel(grainMap, tiled, spot / 7400. - vec2f(frame.time * .0009, .4), 3.).rg - .5;
  let q = spot * vec2f(1., 1.45) + bend * 700.; let fine = levelOf(grainMap, apart * 1.45);
  let puffs = 1. - abs(vec3f(textureSampleLevel(grainMap, tiled, q / 3100. - vec2f(frame.time * .0029, .3), fine - log2(3100.)).g, textureSampleLevel(grainMap, tiled, q / 1300. - vec2f(frame.time * .0046, .6), fine - log2(1300.)).b, textureSampleLevel(grainMap, tiled, q / 560. - vec2f(frame.time * .0080, .1), fine - log2(560.)).a) * 2. - 1.);
  return textureSampleLevel(grainMap, tiled, q / 6400. - vec2f(frame.time * .0018, 0.), fine - log2(6400.)).r * .56 + dot(puffs, vec3f(.24, .14, .06 * smoothstep(.5, 2.2, frame.level)));
}
/** Clouds over sea and coasts: a layer the camera dives through, lit from the north-west, and its shadow on the land. */
fn clouds(c_: vec3f, ground: vec2f, open: f32) -> vec3f {
  var c = c_;
  // They thin out over the land, long before and after the coast itself.
  let sea = textureSampleLevel(regions, clamped, (ground - SCROLL.xw) / (SCROLL.zy - SCROLL.xw), 3.6).r;
  c *= 1. - .22 * smoothstep(.55, .78, cloud(ground + vec2f(420., -520.), frame.camera.z)) * open * (1. - smoothstep(3., 5., frame.level)) * (1. - sea * .8);
  // The nearer the camera comes the faster they part before it.
  let near = 1. - 2.5 / frame.ratio / frame.camera.z; let over = smoothstep(.10, .45, near) * open;
  if (over <= .01) { return c; }
  let spot = frame.camera.xy + (ground - frame.camera.xy) * near;
  let dense = cloud(spot, frame.camera.z * near); let thick = smoothstep(.58, .86, dense + its.rush * .10 - (1. - sea) * .09);
  if (thick <= .01) { return c; }
  // A heap is bright where it falls away towards the light, and its thin edges let light through.
  let lit = clamp(.46 + (dense - cloud(spot + vec2f(-150., 210.), frame.camera.z * near)) * 1.9 + (1. - thick) * .16, 0., 1.);
  return mix(c, mix(vec3f(.24, .30, .46), vec3f(.93, .93, .94), lit * lit * (3. - 2. * lit)), thick * over * mix(.24, .72, sea));
}`;
