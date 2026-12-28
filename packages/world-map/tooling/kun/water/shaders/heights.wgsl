// How high the sea itself stands at each spot, which gives it a body: the swells that run outwards, the pit into which it
// sinks, the wave that comes in over that, and the mound where it swells up.

/** The sea where it is stirred, round a spot of it. */
struct Pool {
  middle: vec2f,
  /** How far from there it is stirred, in map units, and how strong. */
  reach: f32,
  strong: f32,
  /** The swells that run outwards: how far from the middle the highest one is, how high its crest stands, how far they are
   * apart, and how far from the middle all of them begin. */
  ran: f32,
  high: f32,
  apart: f32,
  calm: f32,
  /** How far before the highest one and how far behind it there are others, how high the small waves are that lie on
   * everything, and how far the swells run in the time of a picture. */
  ahead: f32,
  behind: f32,
  chops: f32,
  goes: f32,
  /** How much foam lies on it, how far that has been drawn apart (1 is not at all), how far from `about` it lies, and how
   * much room its lace has round that. */
  foam: f32,
  spread: f32,
  strewn: f32,
  room: f32,
  /** How far from `about` no foam has come yet, and how much of a pit that is, from 0 for the open sea to 1. How far the
   * sea sinks in it, and how high the wave is that stands on its edge. */
  hole: f32,
  deep: f32,
  sinks: f32,
  lip: f32,
  about: vec2f,
  /** Where the pit is deepest. */
  deepest: vec2f,
  /** How far `about` goes in the time of a picture, how far the edge of the hole comes in then, and by which share of itself
   * the foam is drawn apart. */
  drifts: vec2f,
  nears: f32,
  opens: f32,
  /** How unsteady the edge of the hole is. How high the sea has swollen up over its middle, and how wide that is. */
  loose: f32,
  mound: f32,
  wide: f32,
  /** How far the water has run down into the pit, and how far it does in the time of a picture. */
  slid: f32,
  slides: f32,
  seed: f32,
  /** How far its middle goes in the time of a picture. */
  moves: vec2f,
}
/** What there is now, and after that the same half a picture earlier, and half a picture later. */
@group(0) @binding(11) var<storage, read> pools: array<Pool>;
@group(0) @binding(12) var outHeights: texture_storage_2d_array<r32float, write>;
@group(0) @binding(16) var heights: texture_2d_array<f32>;
fn poolsNow() -> u32 { return arrayLength(&pools) / 3u; }

/** The south-western corner of the net by which the sea is told, so far down that nothing is missed that stands high. */
fn cornerOf() -> vec2f {
  return vec2f(scene.ground.x - CELL * CELLS_EAST / 2., (scene.ground.y - scene.ground.w / 2. - RISE * HIGHEST) / TILT);
}
fn placeOf(cell: vec2f) -> vec2f { return cornerOf() + cell * CELL; }
/** How high the sea stands at a place, at one of the three moments. */
fn highAt(place: vec2f, moment: i32) -> f32 {
  let at = clamp((place - cornerOf()) / CELL, vec2f(0.), vec2f(CELLS_EAST, CELLS_NORTH) - 1.001);
  let low = vec2i(floor(at));
  let t = at - vec2f(low);
  let south = mix(textureLoad(heights, low, moment, 0).r, textureLoad(heights, low + vec2i(1, 0), moment, 0).r, t.x);
  let north = mix(textureLoad(heights, low + vec2i(0, 1), moment, 0).r, textureLoad(heights, low + 1, moment, 0).r, t.x);
  return mix(south, north, t.y);
}

/** Where a spot lies round the middle of a pool: how far from it, which way, how far out on its rings, for none of those is
 * quite a circle, and how far along them. */
struct Around { far: f32, way: vec2f, out: f32, along: f32 }
/** So long a ring is told to be, however far out it runs. */
const RING = 2400.;
fn turnOf(way: vec2f) -> f32 { return (atan2(way.y, way.x) / (2. * PI) + .5) * RING; }
fn aroundOf(pool: Pool, place: vec2f, time: f32) -> Around {
  let off = place - pool.middle;
  let far = max(length(off), 1.);
  let way = off / far;
  let seed = u32(pool.seed);
  let wanders = 46. * waves(vec3f(way * 1.5, time * .12), seed) + 13. * waves(vec3f(way * 4. + far / 400., time * .2), seed + 1u);
  return Around(far, way, far + smoothstep(0., 240., far) * wanders, turnOf(way));
}

/** Waves that lie over each other like scales. Each is an arc, highest in its middle and lost at both ends, which lag behind,
 * and steeper before its crest than behind it. Its crest wavers, and runs up into points. None is like another, the less
 * the more `uneven` they are. They stand so far `apart`, and about so `many` of them all round. What is seen at a spot is
 * the highest of them: how high that is there, of 1, how far the spot is from its crest, in map units, before that or behind
 * it (below 0), how far in the picture, and how much of the wave there is at that place. */
struct Scale { high: f32, before: f32, off: f32, there: f32 }
fn scaleOn(at: Spot, apart: f32, many: i32, uneven: f32, seed: u32) -> Scale {
  let long = RING / f32(many);
  var place = vec2f(at.x / apart, at.runs / long);
  lap = 2 * many;
  let wavers = wavesOf(vec3f(place.x * .7, 2. * place.y, .5), seed + 1u);
  lap = 5 * many;
  let points = wavesOf(vec3f(place.x * .8, 5. * place.y, .5), seed + 2u);
  let much = .42 * uneven;
  let little = .12 * uneven;
  place.x += much * wavers.x + little * points.x;
  let bends = 1. + much * .7 * wavers.y + little * .8 * points.y;
  let sways = much * 2. * wavers.z + little * 5. * points.z;
  // It is highest where its points are.
  let peak = 1. + .62 * uneven * points.x;
  let first = vec2i(floor(place));
  var out = Scale(0., 1e3, 1e3, 0.);
  lap = many;
  for (var k = 0; k < 9; k += 1) {
    let cell = first + vec2i(k % 3 - 1, k / 3 - 1);
    let lots = lotsOf(vec4i(inLaps(cell), i32(seed), 0));
    let half = mix(.62, 1.15, lots.w);
    let q = (place.y - f32(cell.y) - .5 - .6 * (lots.y - .5)) / half;
    if (abs(q) >= 1.) { continue; }
    let x = place.x - f32(cell.x) - .5 - .7 * (lots.x - .5) + .32 * q * q;
    // Each of them swells and sinks as it goes.
    let there = mix(.30, 1., lots.z) * (.84 + .16 * sin(2.6 * scene.time + 40. * lots.x)) * pow(1. - q * q, 1.15);
    let high = there * peak * exp(-2.3 * pow(abs(x) / select(.62, .36, x > 0.), 1.4));
    if (high > out.high) {
      let steep = bends * at.dx / apart + (sways + .64 * q / half) * at.druns / long;
      out = Scale(high, x * apart, x / max(length(steep) * scene.scale, 1e-5), there);
    }
  }
  lap = 0;
  return out;
}

/** The swells at a spot: a shoulder of water all round, on which the waves lie that go out with it. How high the sea is
 * lifted by them, and the wave that is seen there with how much of the swell there is. */
struct Rolling { high: f32, wave: Scale, there: f32 }
fn rollingAt(pool: Pool, at: Around, ring: Spot, time: f32) -> Rolling {
  let past = at.out - pool.ran;
  // They do not reach equally far everywhere.
  let reaches = 1. + .55 * waves(vec3f(at.way * 1.9, 3.5 + time * .1), u32(pool.seed) + 35u);
  let share = past / max(select(pool.behind, pool.ahead * reaches, past > 0.), 1.);
  let there = exp(-share * share) * smoothstep(0., 170., at.far - pool.calm) * step(1e-3, pool.high);
  let uneven = .80 + .55 * waves(vec3f(at.way * 2.1 + at.far / 1500., time * .15), u32(pool.seed) + 30u);
  let shoulder = uneven * exp(-pow(abs(past) / (pool.apart * select(.8, .55, past > 0.)), 1.6));
  let wave = scaleOn(ring, pool.apart, 5, .4, u32(pool.seed) + 33u);
  return Rolling(pool.high * (.62 * shoulder + there * .85 * wave.high), wave, there);
}
/** How far the water of the open sea goes along with the swells that lift it. */
const DRAGS = .8;
fn ringOf(pool: Pool, at: Around, by: mat2x2f) -> Spot {
  return Spot(at.out - DRAGS * pool.ran, at.along, at.way * by, vec2f(-at.way.y, at.way.x) * by * RING / (2. * PI * at.far));
}
/** The small waves on it. They come in flocks, with quiet water between them. */
fn chopOn(pool: Pool, ring: Spot, place: vec2f, by: mat2x2f) -> Scale {
  // These run round only on the whole. And about the middle, where all rings meet, they lie across.
  let strays = 170. * waves(vec3f(place / 430., .5), u32(pool.seed) + 38u);
  let flocks = mix(.22, 1., smoothstep(-.42, .30, waves(vec3f(place / 310., .12 * scene.time), u32(pool.seed) + 43u)));
  let round = scaleOn(Spot(ring.x + strays, ring.runs, ring.dx, ring.druns), 78., 17, 1., u32(pool.seed) + 34u);
  let middle = smoothstep(330., 190., distance(place, pool.middle));
  let across = scaleOn(Spot(strays - place.y, place.x - pool.middle.x + RING / 2., vec2f(0., -1.) * by, vec2f(1., 0.) * by), 78., 15, 1., u32(pool.seed) + 39u);
  var out = across;
  if (round.high * (1. - middle) > across.high * middle) { out = round; }
  let much = flocks * select(middle, 1. - middle, round.high * (1. - middle) > across.high * middle);
  return Scale(out.high * much, out.before, out.off, out.there * much);
}

/** The edge of the hole that is in the foam or in the sea: which way it lies from the middle of that, how far from there a
 * spot is, and how far beyond the edge. From all sides the sea floods in over it, the more slowly the farther it is. */
struct Edge { towards: vec2f, farther: f32, behind: f32, follows: f32, torn: f32 }
fn edgeOf(pool: Pool, place: vec2f, time: f32) -> Edge {
  let seed = u32(pool.seed);
  let follows = smoothstep(1300., 500., distance(place, pool.middle));
  let within = place - pool.middle - follows * (pool.about - pool.middle);
  let farther = max(length(within), 1.);
  let towards = within / farther;
  let open = smoothstep(0., 30., pool.hole);
  let behind = farther - pool.hole + 40. * (1. - open) + pool.loose * (waves(vec3f(towards * 2.3, time * .4), seed + 21u) + .4 * waves(vec3f(towards * 5., time * .6), seed + 22u));
  let torn = pool.loose * (.20 * waves(vec3f(towards * 9., time * .7), seed + 25u) + .12 * waves(vec3f(towards * 17., time * .9), seed + 23u));
  return Edge(towards, farther, behind, follows, torn);
}
/** The way that the water goes which comes in with the edge. */
fn inwardsOf(edge: Edge, by: mat2x2f) -> Spot {
  return Spot(-edge.behind, turnOf(edge.towards), -edge.towards * by, vec2f(-edge.towards.y, edge.towards.x) * by * RING / (2. * PI * edge.farther));
}
/** The water that floods in over a pit: a wave on its edge that rolls down into it, and others behind that one. How high they
 * lift the sea, of 1, and the wave that is seen there with how much there is of it. */
fn floodOn(pool: Pool, edge: Edge, by: mat2x2f) -> Rolling {
  let wave = scaleOn(inwardsOf(edge, by), 150., 8, .5, u32(pool.seed) + 37u);
  let there = smoothstep(20., 110., edge.behind) * exp(-max(0., edge.behind - 110.) / 330.);
  let front = smoothstep(-52., 40., edge.behind) * exp(-max(0., edge.behind - 40.) / 230.);
  return Rolling(front * .8 + .62 * there * wave.high, wave, there);
}

/** Where a spot lies in a pit: which share of the way it is from where that is deepest to its edge, how long that way is,
 * which way that goes, and how far down it from the edge. */
struct Inside { share: f32, long: f32, way: vec2f, down: f32, along: f32 }
fn insideOf(pool: Pool, place: vec2f, edge: Edge) -> Inside {
  let off = place - pool.deepest;
  let far = max(length(off), 1.);
  let way = off / far;
  let hole = max(edge.farther - edge.behind, 1.);
  let aside = pool.deepest - pool.about;
  let b = dot(aside, way);
  let long = max(sqrt(max(b * b - dot(aside, aside) + hole * hole, 1.)) - b, 1.);
  let share = far / long;
  return Inside(share, long, way, long - far, turnOf(way));
}
/** The way down it. */
fn slopeOf(pool: Pool, inside: Inside, by: mat2x2f) -> Spot {
  return Spot(inside.down - pool.slid, inside.along, -inside.way * by, vec2f(-inside.way.y, inside.way.x) * by * RING / (2. * PI * max(inside.share * inside.long, 1.)));
}
/** The water slides down it in folds that lie over each other. */
fn foldsIn(pool: Pool, inside: Inside, slope: Spot) -> Scale {
  let fold = scaleOn(slope, 104., 15, 1., u32(pool.seed) + 36u);
  let much = smoothstep(.04, .34, inside.share) * smoothstep(1.02, .88, inside.share);
  return Scale(fold.high * much, fold.before, fold.off, fold.there * much);
}

/** How far out a spot lies on where the sea swells up, of 1. */
fn moundOf(pool: Pool, at: Around, time: f32) -> f32 {
  return at.far * (1. + .19 * waves(vec3f(at.way * 1.7, time * .3), u32(pool.seed) + 31u)) / max(pool.wide, 1.);
}

/** How far from the Kun a place is, in map units, where that goes through the sea. Within it that is below 0. */
fn offKun(place: vec2f) -> f32 {
  if (scene.waist.y < 1.) { return 1e4; }
  let half = vec2f(scene.waist.y, max(scene.waist.z, 1.));
  return (length((place - vec2f(scene.waist.x, 0.)) / half) - 1.) * min(half.x, half.y);
}

/** Whether a pool is there and has anything to do with a place: beyond its farthest swell nothing is stirred by it. */
fn stirs(pool: Pool, place: vec2f) -> bool {
  let reaches = max(1.8 * pool.reach, max(pool.ran + 3.6 * pool.ahead, pool.hole + 1400.));
  return (pool.strong > 0. || pool.deep > 0.) && distance(place, pool.middle) < reaches;
}

/** How high the sea stands at a place. */
fn standsAt(place: vec2f, moment: u32) -> f32 {
  let time = scene.time + (f32(moment == 2u) - f32(moment == 1u)) * .5 / scene.pace;
  let count = poolsNow();
  let still = mat2x2f(0., 0., 0., 0.);
  var high = 0.;
  for (var k = 0u; k < count; k += 1u) {
    let pool = pools[moment * count + k];
    if (!stirs(pool, place)) { continue; }
    let at = aroundOf(pool, place, time);
    let ring = ringOf(pool, at, still);
    let share = moundOf(pool, at, time);
    high += pool.mound * exp(-share * share) * (1. + .16 * waves(vec3f(place / 130., time * .8), u32(pool.seed) + 32u));
    let stirred = pool.strong * smoothstep(1.05, .5, at.far / pool.reach);
    var open = 1.;
    if (pool.deep > 0.) {
      let edge = edgeOf(pool, place, time);
      let inside = insideOf(pool, place, edge);
      let within = clamp(inside.share, 0., 1.);
      high += pool.deep * (4. * pool.chops * foldsIn(pool, inside, slopeOf(pool, inside, still)).high - pool.sinks * (1. - pow(within, 1.9)));
      high += pool.lip * floodOn(pool, edge, still).high;
      open = 1. - pool.deep * smoothstep(1.06, .94, inside.share);
    }
    high += open * (rollingAt(pool, at, ring, time).high + stirred * pool.chops * chopOn(pool, ring, place, still).high);
  }
  // The water is piled up a little round the Kun.
  let off = max(offKun(place), 0.) / 75.;
  high += min(46., .3 * scene.waist.z) * exp(-off * off);
  return min(high, HIGHEST);
}
@compute @workgroup_size(8, 8) fn layHeights(@builtin(global_invocation_id) id: vec3u) {
  textureStore(outHeights, id.xy, id.z, vec4f(standsAt(placeOf(vec2f(id.xy)), id.z)));
}
