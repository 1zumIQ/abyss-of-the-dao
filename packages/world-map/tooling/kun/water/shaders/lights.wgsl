// What the body of the sea (`heights.wgsl`) makes of the light, before a brush has touched it, and how the hairs of that brush
// will run over it.

/** The light of the map comes from the north-west. */
const LIGHT = vec3f(-.60, .36, .714);
/** What the form of the sea makes of its light: how light it is, and how far it glows, as water does below a crest. */
struct Modelled { tone: f32, glow: f32, lit: f32 }
fn modelledAt(place: vec2f) -> Modelled {
  let high = highAt(place, 0);
  let slope = vec2f(
    highAt(place + vec2f(CELL, 0.), 0) - highAt(place - vec2f(CELL, 0.), 0), highAt(place + vec2f(0., CELL), 0) - highAt(place - vec2f(0., CELL), 0),
  ) / (2. * CELL);
  let normal = normalize(vec3f(-slope, 1.));
  var around = vec2f(0.);
  for (var k = 0; k < 8; k += 1) {
    let turn = f32(k) * PI / 4.;
    let way = vec2f(cos(turn), sin(turn));
    around += vec2f(highAt(place + 95. * way, 0), highAt(place + 30. * way, 0)) / 8.;
  }
  // How far it stands out from what is around it, far and near. A hollow is dark, and a crest is thin and lets light through.
  let out = high - around;
  let faces = dot(normal, vec3f(0., -RISE, TILT));
  let lit = dot(normal, LIGHT) - LIGHT.z;
  let glow = smoothstep(2., 42., out.x) * smoothstep(.45, .95, faces);
  return Modelled(.092 + .0022 * clamp(out.x, -26., 40.) + .0032 * clamp(out.y, -9., 14.) + .14 * glow, glow, lit * select(2.2, .60, lit < 0.));
}

/** How far the sea has swollen up over the middle of a pool, so that light comes through it. */
fn swollenAt(pool: Pool, at: Around, time: f32) -> f32 {
  let share = moundOf(pool, at, time);
  return smoothstep(20., 130., pool.mound) * exp(-1.6 * share * share);
}
/** What a wave makes of the light: below its crest it glows, behind that it is quiet, and its foot is dark, where it stands
 * before the next one. How light it may be is told, and how much there is of it. */
fn waveOn(own: Brushed, wave: Scale, light: f32, much: f32) -> Brushed {
  let there = much * smoothstep(.05, .45, wave.there);
  let front = smoothstep(-6., 6., wave.before);
  let up = wave.high / max(wave.there, .01);
  let tone = mix(mix(.10, .12 + .20 * light, pow(up, 2.4)), mix(.045, .14 + .34 * light, pow(up, 1.5)), front);
  return Brushed(mix(own.tone, max(tone, own.tone * mix(1., .55, front * (1. - up))), there), mix(own.hue, mix(-.3, 1.1, front * up), there));
}

/** The light of the sea as it lies there, before a brush has touched it: how light it is, how blue or green, how much foam
 * there is, and how much of the map it covers. */
@group(0) @binding(20) var outLights: texture_storage_2d<rgba16float, write>;
@group(0) @binding(21) var lights: texture_2d<f32>;
@compute @workgroup_size(8, 8) fn layLights(@builtin(global_invocation_id) id: vec3u) {
  let place = placeOf(vec2f(id.xy));
  let still = mat2x2f(0., 0., 0., 0.);
  let time = scene.time;
  let form = modelledAt(place);
  var out = vec4f(form.tone, .2, 0., 0.);
  for (var k = 0u; k < poolsNow(); k += 1u) {
    let pool = pools[k];
    if (!stirs(pool, place)) { continue; }
    let seed = u32(pool.seed);
    let at = aroundOf(pool, place, time);
    let ring = ringOf(pool, at, still);
    let rolling = rollingAt(pool, at, ring, time);
    let swells = rolling.there * smoothstep(0., 40., pool.high);
    let fades = smoothstep(1.06, .62, at.far / pool.reach + .16 * waves(vec3f(at.way * 2.4, time * .15), seed + 2u));
    // Far out the waves are low, and only their crests are seen on the sea of the map.
    let bright = mix(.34, 1., fades);
    var water = Brushed(form.tone + .02 * waves(vec3f(place / 260., time * .1), seed + 3u), .2);
    water = waveOn(water, rolling.wave, bright, swells);
    water = waveOn(water, chopOn(pool, ring, place, still), .30 + .5 * swells * rolling.wave.high, .85 * fades);
    water.tone += .30 * form.lit;
    let swollen = swollenAt(pool, at, time);
    water = Brushed(water.tone + swollen * (.17 + .45 * form.lit), mix(water.hue, .9, swollen));
    let patches = smoothstep(-.45, .5, waves(vec3f(at.way * 3.1 + at.far / 300., time * .2), seed + 9u));
    var foam = swells * smoothstep(.55, 1., rolling.wave.high / max(rolling.wave.there, .01)) * rolling.wave.there * patches * fades;
    var cover = pool.strong * mix(fades, 1., .8 * swells * smoothstep(.1, .7, rolling.wave.high));
    if (pool.deep > 0.) {
      let edge = edgeOf(pool, place, time);
      let flood = floodOn(pool, edge, still);
      let floods = flood.there * smoothstep(0., 40., pool.lip);
      water = waveOn(water, flood.wave, .95, floods);
      foam = max(foam, floods * smoothstep(.5, 1., flood.wave.high / max(flood.wave.there, .01)) * flood.wave.there);
      // Within the walls of a crown the water runs down into the deep, and takes the light with it.
      let inside = insideOf(pool, place, edge);
      let depth = clamp(1. - inside.share, 0., 1.);
      let light = mix(1., .10, smoothstep(0., .60, depth));
      var pitch = Brushed(.035 + .20 * light + .24 * form.lit * (.3 + .7 * light), .1);
      let fold = foldsIn(pool, inside, slopeOf(pool, inside, still));
      pitch = waveOn(pitch, fold, .9 * light, .9);
      pitch.tone *= .25 + .75 * smoothstep(.0, .5, light);
      let dark = smoothstep(1.03, .97, inside.share) * pool.deep;
      water = Brushed(mix(water.tone, pitch.tone, dark), mix(water.hue, pitch.hue, dark));
      foam = mix(foam, .8 * light * smoothstep(.6, 1., fold.high / max(fold.there, .01)) * fold.there, dark);
      cover = max(cover, dark);
    }
    out = mix(out, vec4f(water.tone, water.hue, foam, 1.), vec4f(vec3f(cover), 0.));
    out.a += cover * (1. - out.a);
  }
  textureStore(outLights, id.xy, out);
}
/** What a chart of the sea tells of a place. It is so many times finer than the net of its heights. */
fn toldOf(chart: texture_2d<f32>, place: vec2f, finer: f32) -> vec4f {
  let at = clamp((place - cornerOf()) / CELL * finer, vec2f(0.), vec2f(textureDimensions(chart)) - 1.001);
  let low = vec2i(floor(at));
  let t = at - vec2f(low);
  return mix(
    mix(textureLoad(chart, low, 0), textureLoad(chart, low + vec2i(1, 0), 0), t.x),
    mix(textureLoad(chart, low + vec2i(0, 1), 0), textureLoad(chart, low + 1, 0), t.x), t.y,
  );
}
fn lightAt(place: vec2f) -> vec4f { return toldOf(lights, place, 1.); }

/** How far each hair of the brush is drawn out to both sides, in map units. */
const DRAWN = 64.;
/** Which way the brush goes at a spot of the sea, and what it has on it there: fine drops of light paint, and broad ones. */
@group(0) @binding(22) var outGrain: texture_storage_2d<rgba16float, write>;
@group(0) @binding(23) var grain: texture_2d<f32>;
/** The same drawn out along that way. */
@group(0) @binding(24) var outHairs: texture_storage_2d<rgba16float, write>;
@group(0) @binding(30) var hairs: texture_2d<f32>;
/** Paint lies on the water and goes along with that. */
fn paintOn(at: Spot, seed: u32) -> vec2f {
  lap = 1500;
  let fine = lotsOf(vec4i(inLaps(vec2i(floor(vec2f(at.x / 3.4, at.runs / 1.6)))), i32(seed) + 71, 0)).x;
  lap = 300;
  let broad = lotsOf(vec4i(inLaps(vec2i(floor(vec2f(at.x / 13., at.runs / 8.)))), i32(seed) + 72, 0)).x;
  lap = 0;
  return vec2f(step(.80, fine), broad);
}
@compute @workgroup_size(8, 8) fn layGrain(@builtin(global_invocation_id) id: vec3u) {
  let place = cornerOf() + vec2f(id.xy) * CELL / HAIRS;
  let still = mat2x2f(0., 0., 0., 0.);
  let slope = vec2f(highAt(place + vec2f(5., 0.), 0) - highAt(place - vec2f(5., 0.), 0), highAt(place + vec2f(0., 5.), 0) - highAt(place - vec2f(0., 5.), 0)) / 10.;
  var along = vec2f(1., 0.);
  var falls = 0.;
  var paint = vec2f(0.);
  var most = 0.;
  for (var k = 0u; k < poolsNow(); k += 1u) {
    let pool = pools[k];
    if (!stirs(pool, place)) { continue; }
    let at = aroundOf(pool, place, scene.time);
    // It is told by what stirs the sea most there.
    let own = pool.strong * smoothstep(1.7, .5, at.far / pool.reach);
    if (own > most) {
      most = own;
      along = vec2f(-at.way.y, at.way.x);
      paint = paintOn(ringOf(pool, at, still), u32(pool.seed));
    }
    if (pool.deep > 0.) {
      let edge = edgeOf(pool, place, scene.time);
      if (floodOn(pool, edge, still).there * pool.lip > 14.) {
        along = vec2f(-edge.towards.y, edge.towards.x);
        paint = paintOn(inwardsOf(edge, still), u32(pool.seed) + 6u);
      }
      let inside = insideOf(pool, place, edge);
      let dark = smoothstep(1.03, .97, inside.share) * pool.deep;
      along = mix(along, vec2f(-inside.way.y, inside.way.x), dark);
      falls = max(falls, dark);
      let runs = slopeOf(pool, inside, still);
      paint = mix(paint, paintOn(runs, u32(pool.seed) + 5u), step(.5, dark));
    }
  }
  // Along the crests, and down from them where it is steep, most of all in a pit.
  let way = along * mix(1., .42, falls) + slope * mix(.28, 1.25, falls);
  textureStore(outGrain, id.xy, vec4f(way / max(length(way), 1e-4), paint));
}
@compute @workgroup_size(8, 8) fn drawHairs(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2f(textureDimensions(grain)) - 1.;
  let step_ = 1.5 * HAIRS / CELL;
  let steps = i32(DRAWN / 1.5);
  var sum = textureLoad(grain, id.xy, 0).zw;
  var weights = 1.;
  for (var side = 0; side < 2; side += 1) {
    var at = vec2f(id.xy) + .5;
    var way = textureLoad(grain, id.xy, 0).xy * select(-1., 1., side == 0);
    for (var k = 1; k <= steps; k += 1) {
      at += way * step_;
      let here = textureLoad(grain, vec2i(clamp(at, vec2f(0.), size)), 0);
      way = here.xy * sign(dot(here.xy, way) + 1e-5);
      // A stroke begins sharply and is lost.
      let share = f32(k) / f32(steps);
      let weight = select(pow(max(0., 1. - share), 1.5), smoothstep(.30, .0, share), side == 0);
      sum += weight * here.zw;
      weights += weight;
    }
  }
  textureStore(outHairs, id.xy, vec4f(sum / weights, 0., 0.));
}
fn hairsAt(place: vec2f) -> vec2f { return toldOf(hairs, place, HAIRS).xy; }
