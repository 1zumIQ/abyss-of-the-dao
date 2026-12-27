// Writes a picture down as a sheet that the map plays. `SHEETS` in the map's own code says what stands where on it, and
// `render/shaders/kun.ts` reads it.

struct Packing {
  /** The plain sea. */
  ground: vec3f,
  /** Pixels of the picture to a map unit. */
  scale: f32,
  /** Pixels of the picture in each of the cells for which it is told where the water goes. */
  cell: vec2f,
  /** How many times finer the picture was drawn. */
  finer: f32,
  /** The farthest from the edge of what is before the Kun that is told, and the farthest that water is told to go until
   * the next picture, in map units. */
  edge: f32,
  reach: f32,
  /** The parts of the sheet, in pixels: from the left, from the top, and how wide and high. */
  colour: vec4u,
  cover: vec4u,
  within: vec4u,
  east: vec4u,
  south: vec4u,
  shown: vec4u,
}
@group(0) @binding(0) var<uniform> packing: Packing;
@group(0) @binding(1) var sheet: texture_storage_2d<rgba8unorm, write>;
/** A picture of the film, what is seen when half the time to the next one has gone by, and that. */
@group(0) @binding(2) var first: texture_2d<f32>;
@group(0) @binding(3) var between: texture_2d<f32>;
@group(0) @binding(4) var second: texture_2d<f32>;
/** Of a picture how much of it is before the Kun, and how it goes. */
@group(0) @binding(5) var told: texture_2d<f32>;
/** Where the water goes, on far fewer cells than a picture has pixels. */
@group(0) @binding(6) var moves: texture_2d<f32>;
@group(0) @binding(7) var outMoves: texture_storage_2d<rgba32float, write>;
/** The same softened a little, more, and most. */
@group(0) @binding(8) var close: texture_2d<f32>;
@group(0) @binding(9) var wide: texture_2d<f32>;
@group(0) @binding(10) var far: texture_2d<f32>;

/** Half of 255 lies between two bytes, so it is rounded here and not by the graphics card. */
fn put(part: vec4u, at: vec2u, colour: vec3f) {
  textureStore(sheet, part.xy + at, vec4f(floor(clamp(colour, vec3f(0.), vec3f(1.)) * 255. + .5) / 255., 1.));
}
fn isBeyond(at: vec2u, part: vec4u) -> bool { return any(at >= part.zw); }
fn held(at: vec2i, size: vec2u) -> vec2i { return clamp(at, vec2i(0), vec2i(size) - 1); }

/** The water in its colours on the plain sea. */
@compute @workgroup_size(8, 8) fn packColours(@builtin(global_invocation_id) id: vec3u) {
  if (isBeyond(id.xy, packing.colour)) { return; }
  let own = textureLoad(first, id.xy, 0);
  put(packing.colour, id.xy, own.rgb + packing.ground * (1. - own.a));
}

/** The map takes what covers less than a half for the soft edge of what is beside it, and shows nothing of it: that is
 * how foam keeps clean edges, though this is told on fewer pixels than the colours. So whatever covers a spot in part
 * is told above a half, where the map finds it again by `smoothstep(.5, 1., it)`. */
fn coded(cover: f32) -> f32 {
  return select(.5 + .5 * (.5 - sin(asin(1. - 2. * min(cover, 1.)) / 3.)), 0., cover < .004);
}
fn nearAt(at: vec2i) -> f32 { return textureLoad(told, held(at, textureDimensions(told)), 0).z; }
/** How much it covers, and how far within what is before the Kun each spot lies: on fewer pixels than the colours. */
@compute @workgroup_size(8, 8) fn packCover(@builtin(global_invocation_id) id: vec3u) {
  if (isBeyond(id.xy, packing.cover)) { return; }
  let fine = vec2i(packing.colour.zw / packing.cover.zw);
  let corner = vec2i(id.xy) * fine;
  var cover = 0.;
  var own = 0.;
  for (var k = 0; k < fine.x * fine.y; k += 1) {
    let spot = corner + vec2i(k % fine.x, k / fine.x);
    cover += textureLoad(first, spot, 0).a / f32(fine.x * fine.y);
    own += nearAt(spot) / f32(fine.x * fine.y);
  }
  put(packing.cover, id.xy, vec3f(coded(cover)));

  // The nearest spot on the other side of the edge, looked for between the pixels.
  let inside = own > .5;
  var least = packing.edge * packing.scale;
  let around = i32(ceil(least)) + 1;
  for (var y = -around; y <= around; y += 1) {
    for (var x = -around; x <= around; x += 1) {
      let here = nearAt(corner + vec2i(x, y));
      if ((here > .5) == inside) { continue; }
      // How much of that pixel is on the other side tells where in it the edge runs.
      let share = select(here - .5, .5 - here, inside);
      least = min(least, max(0., distance(vec2f(vec2i(x, y)) + .5, vec2f(fine) / 2.) - share));
    }
  }
  put(packing.within, id.xy, vec3f(.5 + select(-least, least, inside) / packing.scale / (2. * packing.edge)));
}

/** Where the water goes, weighed by how much of a pixel moves. What is fast counts for more than what is slow beside
 * it, or the edge of a wave that shoots up would lag behind. */
@compute @workgroup_size(8, 8) fn gatherMoves(@builtin(global_invocation_id) id: vec3u) {
  if (isBeyond(id.xy, packing.east)) { return; }
  let corner = vec2u(vec2f(id.xy) * packing.cell);
  let size = vec2u(ceil(packing.cell));
  var sum = vec3f(0.);
  for (var y = 0u; y < size.y; y += 1u) {
    for (var x = 0u; x < size.x; x += 1u) {
      let own = textureLoad(told, held(vec2i(corner + vec2u(x, y)), textureDimensions(told)), 0);
      let fast = length(own.xy) / max(own.w, 1e-3) / (packing.scale * packing.finer);
      sum += own.xyw * (1. + fast * fast / 150.) / f32(size.x * size.y);
    }
  }
  textureStore(outMoves, id.xy, vec4f(sum, 0.));
}
/** So far it spreads, in map units, and whether it does so downwards or across. */
override reaches = 1.;
override down = false;
@compute @workgroup_size(8, 8) fn spreadMoves(@builtin(global_invocation_id) id: vec3u) {
  if (isBeyond(id.xy, packing.east)) { return; }
  let sigma = max(.4, reaches * packing.scale / select(packing.cell.x, packing.cell.y, down));
  let way = select(vec2i(1, 0), vec2i(0, 1), down);
  let reach = i32(ceil(sigma * 2.5));
  var sum = vec4f(0.);
  var weights = 0.;
  for (var k = -reach; k <= reach; k += 1) {
    let weight = exp(-.5 * f32(k * k) / (sigma * sigma));
    sum += weight * textureLoad(moves, held(vec2i(id.xy) + way * k, textureDimensions(moves)), 0);
    weights += weight;
  }
  textureStore(outMoves, id.xy, sum / weights);
}
/** Beyond its outline all goes as the water beside it, or that would be seen twice between two pictures. From here on
 * it is told in pixels. */
@compute @workgroup_size(8, 8) fn settleMoves(@builtin(global_invocation_id) id: vec3u) {
  if (isBeyond(id.xy, packing.east)) { return; }
  let sum = textureLoad(close, id.xy, 0) + .03 * textureLoad(wide, id.xy, 0) + .001 * textureLoad(far, id.xy, 0);
  let reach = vec2f(packing.reach * packing.scale);
  textureStore(outMoves, id.xy, vec4f(clamp(sum.xy / max(sum.z, 1e-6) / packing.finer, -reach, reach), 0., 0.));
}

/** What a picture holds between its pixels, the first of which has its middle at a half. */
fn mixed(picture: texture_2d<f32>, at: vec2f) -> vec3f {
  let low = floor(at - .5);
  let t = at - .5 - low;
  var sum = vec3f(0.);
  for (var k = 0; k < 4; k += 1) {
    let corner = vec2i(k & 1, k >> 1);
    let share = mix(1. - t, t, vec2f(corner));
    sum += share.x * share.y * textureLoad(picture, held(vec2i(low) + corner, textureDimensions(picture)), 0).rgb;
  }
  return sum;
}
fn colourAt(picture: texture_2d<f32>, at: vec2f) -> vec3f {
  return textureLoad(picture, held(vec2i(floor(at)), textureDimensions(picture)), 0).rgb;
}
fn apart(one: vec3f, other: vec3f) -> f32 {
  let by = abs(one - other);
  return max(by.x, max(by.y, by.z));
}

/** The cells whose way a cell may take over, and the spots by which it tells which of them is best. */
const BESIDE = array<vec2i, 27>(
  vec2i(0, 0), vec2i(4, 0), vec2i(-4, 0), vec2i(8, 0), vec2i(-8, 0), vec2i(14, 0), vec2i(-14, 0),
  vec2i(0, 1), vec2i(0, -1), vec2i(5, 1), vec2i(-5, 1), vec2i(5, -1), vec2i(-5, -1),
  vec2i(0, 2), vec2i(0, -2), vec2i(4, 2), vec2i(-4, 2), vec2i(4, -2), vec2i(-4, -2),
  vec2i(9, 2), vec2i(-9, 2), vec2i(9, -2), vec2i(-9, -2), vec2i(0, 4), vec2i(0, -4), vec2i(7, 3), vec2i(-7, -3),
);
const SPOTS = 35;
fn spotAt(k: i32) -> vec2f { return vec2f(f32(k % 5 - 2), f32(k / 5 - 3)) * vec2f(3., 4.); }
/** At the edge of a wave two waters meet that go different ways, and a cell is too large to tell both. The map has to
 * carry that edge along unbroken, whatever becomes of the water behind it. What is seen between the two pictures is
 * known, so each cell takes over from those round it the way that comes nearest to that. */
@compute @workgroup_size(8, 8) fn seekMoves(@builtin(global_invocation_id) id: vec3u) {
  if (isBeyond(id.xy, packing.east)) { return; }
  let middle = (vec2f(id.xy) + .5) * packing.cell;
  var own: array<vec3f, SPOTS>;
  for (var k = 0; k < SPOTS; k += 1) { own[k] = colourAt(between, middle + spotAt(k)); }
  let before = textureLoad(moves, id.xy, 0).xy;
  var best = before;
  var least = 1e9;
  for (var n = 0; n < 27; n += 1) {
    let way = textureLoad(moves, held(vec2i(id.xy) + BESIDE[n], textureDimensions(moves)), 0).xy;
    var missed = 0.;
    for (var k = 0; k < SPOTS; k += 1) {
      let at = middle + spotAt(k);
      let here = apart(own[k], colourAt(first, at - way / 2.));
      let there = apart(own[k], colourAt(second, at + way / 2.));
      missed += min(.4, here) + min(.4, there);
    }
    missed = missed / f32(SPOTS) + .0004 * distance(way, before);
    if (missed < least) {
      least = missed;
      best = way;
    }
    // Where nothing is amiss all stays as it is.
    if (n == 0 && missed < .006) { break; }
  }
  textureStore(outMoves, id.xy, vec4f(best, 0., 0.));
}

@compute @workgroup_size(8, 8) fn packMoves(@builtin(global_invocation_id) id: vec3u) {
  if (isBeyond(id.xy, packing.east)) { return; }
  let way = .5 + textureLoad(moves, id.xy, 0).xy / packing.scale / (2. * packing.reach);
  put(packing.east, id.xy, vec3f(way.x));
  put(packing.south, id.xy, vec3f(way.y));
}

/** Where one wave passes another the two pictures show different water. This tells which of them shows what is seen
 * between them, 0 for the first and 1 for the second. */
@compute @workgroup_size(8, 8) fn packShown(@builtin(global_invocation_id) id: vec3u) {
  if (isBeyond(id.xy, packing.shown)) { return; }
  let size = packing.colour.zw / packing.shown.zw;
  var wrong = vec2f(0.);
  for (var y = 0u; y < size.y; y += 1u) {
    for (var x = 0u; x < size.x; x += 1u) {
      let at = vec2f(id.xy * size + vec2u(x, y)) + .5;
      let way = mixed(moves, at / packing.cell).xy / 2.;
      let one = mixed(first, at - way);
      let other = mixed(second, at + way);
      let own = mixed(between, at);
      wrong += smoothstep(.12, .30, apart(one, other)) * vec2f(apart(own, one), apart(own, other));
    }
  }
  put(packing.shown, id.xy, vec3f(.5 + .5 * (wrong.x - wrong.y) / (wrong.x + wrong.y + .3)));
}
