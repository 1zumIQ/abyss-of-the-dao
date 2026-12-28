// The sea as the brush leaves it, on the body that `heights.wgsl` has given it and in the light of `lights.wgsl`. And mist,
// which hangs over it.

/** The picture so far: the colour of the water times how much it covers, and that. And how many pixels it goes in the
 * time of a picture, how much of it is before the Kun, and how much of it is there at all, all of it times that. */
@group(0) @binding(14) var picture: texture_storage_2d<rgba16float, read_write>;
@group(0) @binding(15) var facts: texture_storage_2d<rgba16float, read_write>;

fn over(below: vec4f, colour: vec3f, cover: f32) -> vec4f {
  return vec4f(colour * cover, cover) + below * (1. - cover);
}

struct Sea {
  @builtin(position) position: vec4f,
  @location(0) place: vec2f,
  /** Whether only that is painted which lies before the Kun. */
  @location(1) @interpolate(flat) before: u32,
}
/** The sea is laid out in strips from west to east, one after the other to the north. After all of them they come once more,
 * for what of it is before the Kun. */
@vertex fn seaCorner(@builtin(vertex_index) corner: u32, @builtin(instance_index) strip: u32) -> Sea {
  let cell = vec2u(corner / 2u, strip % CELLS_NORTH + (corner & 1u));
  let place = placeOf(vec2f(cell));
  let at = vec3f(place, textureLoad(heights, cell, 0, 0).r);
  return Sea(clipOf(pixelOf(at), nearness(at)), place, strip / CELLS_NORTH);
}
/** Whether the water at a place hides some of the Kun while that goes through the sea: what stands before it, and is seen
 * above where the calm sea would cut it. The map itself cuts it there. */
fn isBefore(place: vec2f) -> bool {
  let aside = abs(place.x - scene.waist.x);
  if (scene.waist.y < 1. || aside > scene.waist.y + scene.waist.w) { return false; }
  // It is no quite round body, so where that is cut is told a little wider than it is.
  let shares = aside / vec2f(scene.waist.y, 1.25 * scene.waist.y + 20.);
  let near = -scene.waist.z * sqrt(max(vec2f(0.), 1. - shares * shares));
  let lowest = mix(near.y, -scene.waist.z, scene.clings);
  return place.y < (1. - scene.clings) * near.x && TILT * place.y + RISE * highAt(place, 0) > TILT * lowest - 16.;
}

/** Where a brush is on the sea: at which spot of the water, where that lies, and how one gets on there across the water and
 * along it. */
struct Brush { at: Spot, place: vec2f, across: vec2f, along: vec2f }
/**
 * Strokes as `strokesOn` lays them. But each of them is one mark: it takes its light from where its middle lies, as a
 * painter does who looks once for every stroke. So whatever has a form on the sea gets the edges of a brush. How much of
 * them is seen is told, and how unlike they are. Strokes of `foam` lie only where there is some.
 */
fn marksOn(brush: Brush, wide: f32, long: f32, own: Brushed, much: f32, unlike: f32, foam: bool, seed: u32) -> Brushed {
  var out = own;
  let at = brush.at;
  let place = vec2f(at.x / wide, at.runs / long);
  let first = vec2i(floor(place));
  let pixel = max(length(at.dx), 1e-4);
  let shows = much * smoothstep(.40, .16, pixel / wide);
  if (shows <= 0.) { return out; }
  for (var layer = 0; layer < 2; layer += 1) {
    for (var k = 0; k < 9; k += 1) {
      let stroke = strokeIn(cellOf(first, k, layer), place, wide, pixel, i32(seed) + layer * 97);
      if (stroke.cover <= 0. && stroke.edge <= 0.) { continue; }
      let off = stroke.middle - place;
      let seen = lightAt(brush.place + off.x * wide * brush.across + off.y * long * brush.along);
      let luck = stroke.last.x * 2. - 1.;
      var tone = seen.x + unlike * luck * (.35 + 2.2 * seen.x);
      var cover = stroke.cover * mix(.55, 1., stroke.more.w) * shows;
      if (foam) {
        tone = .72 + .14 * luck + .08 * (stroke.tip - .6);
        cover = stroke.cover * shows * smoothstep(0., .12, seen.z * 1.1 - stroke.last.z);
      }
      out.tone = mix(out.tone, tone, cover);
      out.hue = mix(out.hue, seen.y + 1.6 * (stroke.last.y * 2. - 1.), cover * .8);
      out.tone += (.03 + .14 * seen.x) * stroke.edge * cover * step(0., luck);
    }
  }
  return out;
}

/** The light on the crest of a wave: a thin line that is lost at both ends, and broken on its way. */
fn crestOf(wave: Scale, place: vec2f, wide: f32, seed: u32) -> f32 {
  let thick = wide * smoothstep(.12, .85, wave.there);
  return lineOf(wave.off - .3 * thick, thick) * smoothstep(.16, .42, wave.there) * smoothstep(-.18, .30, waves(vec3f(place / vec2f(74., 120.), scene.time * .4), seed));
}

/**
 * Foam, as water brings it that comes in over a pit or falls. The edge of that is white and torn, and behind it the foam is
 * drawn apart into lace: into threads round open eyes, which get thinner and thinner, in drifts with clear water between them.
 * Besides the water with it on, this tells how much of the map it covers, how much of the water, and how it goes on the sea
 * in the time of a picture.
 */
struct Foamed { water: Brushed, much: f32, covers: f32, goes: vec2f }
fn foamOn(own: Brushed, pool: Pool, edge: Edge, place: vec2f, by: mat2x2f, form: Modelled) -> Foamed {
  let time = scene.time;
  let seed = u32(pool.seed);
  let behind = edge.behind + edge.torn;
  // It is told where it lies when the hole is closed, but for some room about the middle: so it is not drawn out too
  // far round the edge before that.
  let long = edge.farther - edge.follows * pool.hole + pool.room;
  let narrow = long / edge.farther;
  let towards = edge.towards;
  let eastwards = vec2f(towards.x * towards.x + narrow * towards.y * towards.y, (1. - narrow) * towards.x * towards.y);
  let northwards = vec2f(eastwards.y, towards.y * towards.y + narrow * towards.x * towards.x);
  let lies = towards * long / pool.spread;
  let drawn = Spot(lies.y, lies.x, northwards * by / pool.spread, eastwards * by / pool.spread);
  let bent = bentBy(bentBy(drawn, 34., swellOf(drawn, 150., 190., time * .16, seed + 9u)), 15., swellOf(drawn, 58., 80., time * .24, seed + 10u));
  let eyes = swellOf(bent, 60., 88., time * .22, seed + 12u);
  let small = swellOf(bent, 25., 38., time * .3, seed + 13u);
  let drifts = waves(vec3f(lies / 330., time * .12), seed + 14u) + .7 * waves(vec3f(lies / 150., time * .16), seed + 15u) + .35 * waves(vec3f(lies / 66., time * .2), seed + 16u);
  let fresh = exp(-max(behind, 0.) / 170.) * smoothstep(.1, .7, pool.foam);
  let strewn = pool.foam * smoothstep(1.05, .7, edge.farther / pool.strewn) * mix(.70 * smoothstep(-.30, .75, drifts + .20 * pool.foam), 1., fresh) * smoothstep(-4., 26., behind);
  // It foams round the Kun as well.
  let density = max(strewn, pool.foam * .85 * smoothstep(120., 10., offKun(place) + 50. * drifts));
  // Some of it is thick and most of it is thin. Where it is thick small eyes open in it as well.
  let thick = .5 + 1.1 * smoothstep(-.1, .6, waves(vec3f(lies / 140., time * .1), seed + 17u));
  let half = .56 * pow(density, 1.6) * thick;
  let lace = max(
    min((half - abs(eyes.high)) / max(length(eyes.steep), .003), (.05 + .34 * density - abs(small.high)) / max(length(small.steep), .003)),
    max((.32 * half - abs(eyes.high)) / max(length(eyes.steep), .003), (.12 * density * density * thick - abs(small.high)) / max(length(small.steep), .003)),
  );
  let least = .5 / scene.scale;
  // Where it meets from all sides nothing is seen but white.
  let meets = smoothstep(150., 40., edge.farther) * smoothstep(.3, .8, pool.foam) * smoothstep(-4., 26., behind) * step(1., pool.room);
  let foams = max(smoothstep(-least, least, lace) * smoothstep(.04, .30, density) * smoothstep(-2., 2., behind), meets);
  // Between them lies a thin veil.
  let veil = .36 * density * density * smoothstep(-.5, .5, eyes.high + .6 * small.high);
  let brim = lineOf(behind - 3., 4.) * smoothstep(.25, .8, pool.foam) * fresh * smoothstep(.05, .45, small.high + .5 * eyes.high) * .6;
  let rim = lineOf(lace - 1.6, 3.) * (1. - meets);
  let shaded = .55 * form.lit + .10 * form.glow;
  var tone = mix(own.tone, .40 + shaded, veil);
  tone = mix(tone, .50 + .24 * density + .10 * (1. - meets) * small.high + .12 * rim + shaded, foams * .92);
  tone = mix(tone, .84, brim * .85);
  let goes = edge.follows * (pool.drifts - towards * pool.nears) + towards * long * pool.opens;
  return Foamed(Brushed(tone, own.hue), max(veil, max(foams * (.35 + .60 * density), brim)), max(foams, max(veil, brim)), goes);
}

/** It is lost before the ground of the film ends, and before the net does. */
fn withinFilm(place: vec2f) -> f32 {
  let edges = scene.ground.zw / 2. - abs(vec2f(place.x, TILT * place.y) - scene.ground.xy);
  let north = cornerOf().y + CELL * CELLS_NORTH - place.y;
  return smoothstep(0., 260., edges.x) * smoothstep(0., 150., edges.y) * smoothstep(30., 420., north);
}

@fragment fn paintSea(in: Sea) -> Painted {
  let place = in.place;
  // How a spot moves on the sea from one pixel to the next: `way * by` tells that along a way.
  let by = mat2x2f(dpdx(place), dpdy(place));
  if (in.before == 1u && !isBefore(place)) { discard; return Painted(); }
  // It is seen wherever the map shows sea, and nowhere else: a swell rises behind an iceberg and not before it.
  let wet = openAt(seenAt(vec2u(in.position.xy)), 0.).x;
  let light = lightAt(place);
  if (min(light.a, wet) < .004) { discard; return Painted(); }
  let time = scene.time;
  let form = modelledAt(place);
  var water = Brushed(light.x, light.y);
  var cover = light.a;
  var moves = vec2f(0.);
  var deep = 0.;
  var white = 0.;
  var lines = 0.;
  for (var k = 0u; k < poolsNow(); k += 1u) {
    let pool = pools[k];
    if (!stirs(pool, place)) { continue; }
    let seed = u32(pool.seed);
    let at = aroundOf(pool, place, time);
    let ring = ringOf(pool, at, by);
    var goes = pool.moves + at.way * pool.goes * DRAGS;
    var own = pool.strong * smoothstep(1.7, .9, at.far / pool.reach);
    let edge = edgeOf(pool, place, time);
    let inside = insideOf(pool, place, edge);
    let dark = smoothstep(1.03, .97, inside.share) * pool.deep;
    deep = max(deep, dark);

    // On the open sea the strokes run along the crests.
    let around = Brush(ring, place, at.way, vec2f(-at.way.y, at.way.x) * 2. * PI * at.far / RING);
    let open = own * (1. - dark);
    lap = 18;
    water = marksOn(around, 42., RING / 18., water, open * .35, .13, false, seed + 5u);
    lap = 32;
    water = marksOn(around, 20., RING / 32., water, open * .45, .13, false, seed + 6u);
    lap = 24;
    water = marksOn(around, 17., RING / 24., water, open, 0., true, seed + 7u);
    lap = 40;
    water = marksOn(around, 9., RING / 40., water, open, 0., true, seed + 8u);
    lap = 0;
    let fades = smoothstep(1.02, .55, at.far / pool.reach);
    var crests = max(.85 * crestOf(chopOn(pool, ring, place, by), place, 3.6, seed + 40u), crestOf(rollingAt(pool, at, ring, time).wave, place, 6., seed + 41u) * smoothstep(20., 70., pool.high)) * open * fades;
    white = max(white, smoothstep(.46, .98, swollenAt(pool, at, time)) * smoothstep(-.6, .4, waves(vec3f(place / 95., time * .9), seed + 32u)));
    goes = mix(goes, edge.follows * (pool.drifts - edge.towards * pool.nears), smoothstep(8., 20., floodOn(pool, edge, by).there * pool.lip));
    goes = mix(goes, pool.drifts - inside.way * (pool.nears + pool.slides), dark);
    if (pool.deep > 0.) {
      let folds = crestOf(foldsIn(pool, inside, slopeOf(pool, inside, by)), place, 4.6, seed + 42u);
      crests = max(crests, folds * dark * smoothstep(.16, .62, inside.share));
    }
    lines = max(lines, crests);
    if (pool.foam > 0.) {
      let foamed = foamOn(water, pool, edge, place, by, form);
      water = foamed.water;
      own = max(own, foamed.much);
      cover = max(cover, foamed.much);
      goes = mix(goes, foamed.goes, foamed.covers);
    }
    moves = mix(moves, goes, max(own, dark));
  }
  let hair = hairsAt(place);
  water.tone += (hair.y - .5) * mix(.9, 1.5, deep) * (.05 + .85 * water.tone);
  water.tone += smoothstep(.22, .50, hair.x) * (.02 + .42 * water.tone);
  water.tone = mix(water.tone, max(water.tone + .10, .20 + 1.05 * water.tone), .85 * lines);
  // Where it has swollen up most it is white with foam, in streaks that the brush has drawn out.
  let streaks = smoothstep(-.03, .12, hair.y - .68 + .42 * white) * smoothstep(.02, .25, white);
  water.tone = mix(water.tone, .60 + .7 * (hair.y - .5) + .5 * hair.x + .4 * form.lit, .85 * streaks);
  // What covers little is dark, or it would be grey.
  cover *= wet * withinFilm(place);
  let tone = max(mix(.10 + .35 * water.tone, water.tone, smoothstep(.0, .8, cover)), .03);
  // It goes along on the sea, and is lifted by that.
  let was = place - moves / 2.;
  let soon = place + moves / 2.;
  let goes = pixelOf(vec3f(soon, highAt(soon, 2))) - pixelOf(vec3f(was, highAt(was, 1)));
  return Painted(vec4f(colourOf(tone, water.hue), 1.) * cover, vec4f(goes, nearness(vec3f(place, highAt(place, 0))) / 1000., 1.) * cover);
}

/** Instead of all that: the bare form of the sea, lit like clay, and the darker the deeper it lies. */
@fragment fn showForm(in: Sea) -> Painted {
  let high = highAt(in.place, 0);
  let lit = modelledAt(in.place).lit;
  let clay = clamp(.42 + select(.52, 1.9, lit < 0.) * lit, 0., 1.) * mix(1., .55, smoothstep(0., -400., high));
  return Painted(vec4f(vec3f(clay), 1.), vec4f(0., 0., nearness(vec3f(in.place, high)) / 1000., 1.));
}

/** A wash of mist. */
struct Puff {
  /** Where it is seen, east and up the picture, and half its width and height. */
  middle: vec2f,
  wide: vec2f,
  strong: f32,
  light: f32,
  age: f32,
  seed: f32,
}
@group(0) @binding(13) var<uniform> puff: Puff;

/** Mist is a wash of thin ink: it hangs in soft layers that drift past each other, and thins out to nothing. */
@compute @workgroup_size(8, 8) fn paintMist(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(picture))) { return; }
  let at = seenAt(id.xy);
  let within = (at - puff.middle) / puff.wide;
  let near = max(0., 1. - dot(within, within));
  if (near <= 0.) { return; }
  let seed = u32(puff.seed);
  let bent = at + 70. * vec2f(waves(vec3f(at / 260., puff.age * .25), seed), waves(vec3f(at / 260. + 7.7, puff.age * .25), seed + 1u));
  let layers = .5 + .42 * waves(vec3f(bent / vec2f(330., 120.) + vec2f(puff.age * .16, 0.), .5), seed + 2u) +
      .26 * waves(vec3f(bent / vec2f(150., 62.) - vec2f(puff.age * .22, 0.), .5), seed + 3u) +
      .12 * waves(vec3f(bent / vec2f(64., 30.), .5), seed + 4u);
  let cover = puff.strong * near * near * smoothstep(.18, .92, layers) * seenBefore(id.xy, -RISE * at.y / TILT);
  textureStore(picture, id.xy, over(textureLoad(picture, id.xy), colourOf(puff.light + .10 * (layers - .5), .2), cover));
}
