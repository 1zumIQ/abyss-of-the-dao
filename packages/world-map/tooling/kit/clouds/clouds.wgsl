// Billows of dust or snow. Each is a ball with round lobes that turn over as it rolls, and in the end it breaks up into
// wisps. All of them are laid into cells that lie as the painter looks: across and down as the film, and one behind the
// other by their ground line. Lengths are pixels of the canvas, and a place is told as east, south and up.
//
// `clouds.ts` writes the numbers before this that it has to know as well: SIN and COS (so much of a step to the south, and
// of one upwards, shows on the picture), LINES (ground lines are told as shares of so many pixels), CELL (pixels of the
// film in a cell), LIGHT_CELL and TILE (such cells in one of light, and in a tile, for which it is known what lies in it),
// SUN (the way to the light), FORMS (how large the forms are whose light counts), NEAR (so far before the body they get
// thin), DARKEST and LIGHTEST (between so much light they go from the shade to the light), and how the two kinds look
// there: DRY_SHADE, DRY_BETWEEN and DRY_LIGHT, and the same of WET. SHADOW is what colour their shadow on the ground has.

struct Sight {
  /** Pixels of the film, and the ground lines of the farthest cell and from one to the next. */
  picture: vec2f,
  farthest: f32,
  deep: f32,
  /** Where the canvas begins on the film, how many pixels of that one of its own takes, and tiles in a row. */
  corner: vec2f,
  fine: f32,
  across: f32,
}
struct Billow {
  at: vec3f,
  /** Farther out than this, squared, there is nothing of it. */
  reach: f32,
  /** One through its size along each axis. */
  size: vec3f,
  dense: f32,
  turnEast: vec3f,
  /** How much of it is gone, from where it is thinnest, and how soft its edge is. */
  gone: f32,
  turnSouth: vec3f,
  soft: f32,
  turnUp: vec3f,
  uneven: f32,
  seed: vec3f,
  wet: f32,
  /** The way it moves, along which it is torn into streaks, and how far it is. */
  along: vec3f,
  wisp: f32,
}

@group(0) @binding(0) var<uniform> sight: Sight;
@group(0) @binding(1) var<storage, read> billows: array<Billow>;
/** For each tile where its list begins and how long that is. */
@group(0) @binding(2) var<storage, read> tiles: array<vec2u>;
@group(0) @binding(3) var<storage, read> lists: array<u32>;
@group(0) @binding(4) var grain: texture_3d<f32>;
@group(0) @binding(5) var tiled: sampler;
@group(0) @binding(6) var clamped: sampler;
@group(0) @binding(7) var outGrain: texture_storage_3d<rgba8unorm, write>;
/** How dense it is, and how much of that is wet. */
@group(0) @binding(8) var outDust: texture_storage_3d<rg16float, write>;
@group(0) @binding(9) var dust: texture_3d<f32>;
/** How much dust lies between a cell and the sun, and between it and the sky. */
@group(0) @binding(10) var outLight: texture_storage_3d<rg16float, write>;
@group(0) @binding(11) var light: texture_3d<f32>;
@group(0) @binding(12) var body: texture_2d<f32>;
/** The ground line of what is seen, as a share and below 0 where that is no part of the body, how much of it the map hides,
 * and of what the map has there that hides dust the ground line and how much there is. */
@group(0) @binding(13) var lines: texture_2d<f32>;
@group(0) @binding(14) var outFront: texture_storage_2d<rgba16float, write>;
@group(0) @binding(15) var outBehind: texture_storage_2d<rgba16float, write>;
@group(0) @binding(16) var outBody: texture_storage_2d<rgba16float, write>;
/** How far to the south stands what one sees, as a share of LINES. */
@group(0) @binding(18) var outGround: texture_storage_2d<rgba16float, write>;
/** Pixels of the body, and how many of them the dust hides, in 256ths. */
@group(0) @binding(17) var<storage, read_write> counts: array<atomic<u32>, 2>;

// ---- Grain: hills that are round on top and meet in creases, in three sizes, and soft clouds. It comes round again.

fn luck(c: vec3u) -> vec3f {
  var v = c * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v = v ^ (v >> vec3u(16u));
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return vec3f(v & vec3u(0xffffffu)) / 16777216.;
}
fn hills(p: vec3f, count: i32) -> f32 {
  let q = p * f32(count);
  let own = vec3i(floor(q));
  var near = 9.;
  for (var i = 0; i < 27; i += 1) {
    let c = own + vec3i(i % 3, (i / 3) % 3, i / 9) - 1;
    let to = vec3f(c) + luck(vec3u((c + count) % count) + vec3u(u32(count) * 71u)) - q;
    near = min(near, dot(to, to));
  }
  return clamp(1. - near, 0., 1.);
}
fn cloud(p: vec3f, count: i32) -> f32 {
  let q = p * f32(count);
  let own = vec3i(floor(q));
  let f = fract(q);
  let u = f * f * (3. - 2. * f);
  var sum = 0.;
  for (var i = 0; i < 8; i += 1) {
    let o = vec3i(i & 1, (i >> 1) & 1, i >> 2);
    let w = mix(1. - u, u, vec3f(o));
    sum += luck(vec3u((own + o) % count) + 911u).x * w.x * w.y * w.z;
  }
  return sum;
}
@compute @workgroup_size(4, 4, 4) fn makeGrain(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec3f(id) + .5) / vec3f(textureDimensions(outGrain));
  textureStore(outGrain, id, vec4f(hills(p, 4), hills(p, 9), hills(p, 20), cloud(p, 6) * .6 + cloud(p, 13) * .4));
}

// ---- Where a cell lies, and the other way round

fn placeOf(cell: vec3f) -> vec3f {
  let at = (cell.xy * CELL - sight.corner) / sight.fine;
  let line = sight.farthest + cell.z * sight.deep;
  return vec3f(at.x, line / SIN, (line - at.y) / COS);
}
/** From 0 to 1 along each side of the cells. */
fn shareOf(place: vec3f) -> vec3f {
  let line = place.y * SIN;
  let at = vec2f(place.x, line - place.z * COS) * sight.fine + sight.corner;
  return vec3f(at / sight.picture, (line - sight.farthest) / (sight.deep * f32(textureDimensions(dust).z)));
}

// ---- The dust

@compute @workgroup_size(8, 8, 4) fn fill(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= textureDimensions(outDust))) { return; }
  let tile = tiles[(id.y / TILE) * u32(sight.across) + id.x / TILE];
  var sum = vec2f(0.);
  if (tile.y > 0u) {
    let place = placeOf(vec3f(id) + .5);
    for (var i = 0u; i < tile.y; i += 1u) {
      let b = billows[lists[tile.x + i]];
      let d = (place - b.at) * b.size;
      let far = dot(d, d);
      if (far > b.reach) { continue; }
      let q = vec3f(dot(b.turnEast, d), dot(b.turnSouth, d), dot(b.turnUp, d));
      let n = textureSampleLevel(grain, tiled, q * .27 + b.seed, 0.);
      let fine = textureSampleLevel(grain, tiled, q * .74 + b.seed.zxy, 0.);
      let lobes = n.r * .47 + n.g * .28 + fine.g * .15 + fine.b * .10;
      let streaks = textureSampleLevel(grain, tiled, (d - b.along * dot(d, b.along) * .74) * .42 + b.seed.yzx, 0.).a;
      let deep = 1. - sqrt(far) + b.uneven * mix(lobes - .58, (streaks - .5) * 2.1, b.wisp);
      let much = smoothstep(b.gone, b.gone + b.soft, deep) * b.dense;
      sum += much * vec2f(1., b.wet);
    }
    // It lies on the ground and is not cut off by it.
    sum *= smoothstep(-6., 16., place.z);
    sum *= min(1., 3. / max(sum.x, 1e-4));
  }
  textureStore(outDust, id, vec4f(sum, 0., 0.));
}

@compute @workgroup_size(8, 8, 4) fn shine(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(outLight);
  if (any(id >= size)) { return; }
  let place = placeOf((vec3f(id) + .5) * vec3f(LIGHT_CELL, LIGHT_CELL, 1.));
  var sun = 0.;
  var sky = 0.;
  if (place.z > -20.) {
    var last = 0.;
    for (var i = 1; i <= 10; i += 1) {
      let far = 3.2 * f32(i) * (1. + .22 * f32(i));
      sun += min(textureSampleLevel(dust, clamped, shareOf(place + SUN * (last + far) * .5), 0.).r, .8) * (far - last);
      last = far;
    }
    last = 0.;
    for (var i = 1; i <= 6; i += 1) {
      let far = 6. * f32(i) * (1. + .3 * f32(i));
      sky += min(textureSampleLevel(dust, clamped, shareOf(place + vec3f(.12, -.25, .96) * (last + far) * .5), 0.).r, .8) * (far - last);
      last = far;
    }
  }
  textureStore(outLight, id, vec4f(sun, sky, 0., 0.));
}

// ---- How one sees it

/** How much light a spot of the dust gives back, from 0 to 1. */
fn lit(share: vec3f) -> f32 {
  let shade = textureSampleLevel(light, clamped, share, 0.).rg;
  // The way a great form faces counts for more than what lies on it.
  var faces = 0.;
  var up = 0.;
  for (var i = 0; i < 2; i += 1) {
    let e = select(vec3f(9., 9., 4.), vec3f(3., 3., 1.6), i == 1) * FORMS / vec3f(textureDimensions(dust));
    let east = textureSampleLevel(dust, clamped, share + vec3f(e.x, 0., 0.), 0.).r - textureSampleLevel(dust, clamped, share - vec3f(e.x, 0., 0.), 0.).r;
    let down = textureSampleLevel(dust, clamped, share + vec3f(0., e.y, 0.), 0.).r - textureSampleLevel(dust, clamped, share - vec3f(0., e.y, 0.), 0.).r;
    let near = textureSampleLevel(dust, clamped, share + vec3f(0., 0., e.z), 0.).r - textureSampleLevel(dust, clamped, share - vec3f(0., 0., e.z), 0.).r;
    let slope = vec3f(east, near * CELL / sight.fine / sight.deep * e.y / e.z * f32(textureDimensions(dust).y) / f32(textureDimensions(dust).z) + down * SIN, -down * COS);
    let out = -slope / (length(slope) + .02) * select(.62, .38, i == 1);
    faces += dot(out, SUN);
    up += out.z;
  }
  let sun = exp(-shade.x * .034) * .68 + exp(-shade.x * .007) * .32;
  let sky = exp(-shade.y * .022);
  return clamp(.02 + sun * (.22 + .56 * smoothstep(-.50, .80, faces)) + (.12 + .88 * sky) * (.07 + .17 * smoothstep(-.6, .9, up)), 0., 1.);
}
/** In few tones, as they are painted: a cool shadow, and a warm light where it catches the sun. */
fn toned(v: f32, wet: f32) -> vec3f {
  let t = smoothstep(DARKEST, LIGHTEST, v);
  let dry = mix(mix(DRY_SHADE, DRY_BETWEEN, smoothstep(.04, .42, t)), DRY_LIGHT, smoothstep(.40, .97, t));
  let spray = mix(mix(WET_SHADE, WET_BETWEEN, smoothstep(.02, .36, t)), WET_LIGHT, smoothstep(.34, .92, t));
  return mix(dry, spray, wet);
}
fn dither(p: vec2u) -> f32 { return fract(52.9829189 * fract(dot(vec2f(p), vec2f(.06711056, .00583715)))); }

@compute @workgroup_size(8, 8) fn show(@builtin(global_invocation_id) id: vec3u) {
  if (any(vec2f(id.xy) >= sight.picture)) { return; }
  let pixel = vec2f(id.xy) + .5;
  let at = (pixel - sight.corner) / sight.fine;
  let own = textureLoad(lines, id.xy, 0);
  let line = abs(own.r) * LINES;
  var solid = textureLoad(body, id.xy, 0);
  let cells = f32(textureDimensions(dust).z);
  let tile = tiles[(id.y / CELL / TILE) * u32(sight.across) + id.x / CELL / TILE];
  // Lightness, spray and cover of what lies before all, between what the map hides the body with and that, and behind.
  var layers: array<vec3f, 3>;
  var through = 1.;
  var layer = 0;
  let edge = own.b * LINES;
  // Such water as only shades what lies under it is no part of the body here.
  let isBody = solid.a > .1;
  if (tile.y > 0u) {
    for (var k = cells - 1. + dither(id.xy); k > 0.; k -= 1.) {
      let g = sight.farthest + k * sight.deep;
      if (g < at.y - 6.) { break; }
      if (layer == 0 && own.a > .02 && g <= edge) {
        layer = 1;
        through = 1.;
      }
      if (layer < 2 && isBody && g <= line) {
        layer = 2;
        through = 1.;
      }
      let share = vec3f(pixel / sight.picture, k / cells);
      let d = textureSampleLevel(dust, clamped, share, 0.).rg;
      if (d.r < .004) { continue; }
      // Where it touches the body it gets thin, so that no line shows where they meet.
      let touches = select(1., smoothstep(0., NEAR, g - line), layer < 2 && isBody);
      let a = 1. - exp(-d.r * touches * sight.deep * .050);
      layers[layer] += through * a * vec3f(lit(share), d.g / d.r, 1.);
      through *= 1. - a;
    }
  }
  var seen: array<vec4f, 3>;
  for (var i = 0; i < 3; i += 1) {
    let v = layers[i];
    // Where there is little of it, it lies in no shadow of its own.
    if (v.z > .002) { seen[i] = vec4f(toned(mix(.60, v.x / v.z, smoothstep(.15, .85, v.z)), v.y / v.z) * v.z, v.z); }
  }
  // Little of the dust behind the range and the hills is seen through the air before them.
  let free = 1. - .88 * own.a;
  let shows = 1. - own.g;
  let front = seen[0] + seen[1] * free * (1. - seen[0].a);
  if (solid.a > .5 && own.r > 0. && own.g < .5) {
    atomicAdd(&counts[0], 1u);
    atomicAdd(&counts[1], u32(front.a * 256.));
  }
  // Dust throws its shadow on the body and on the ground.
  if (solid.a > .004) {
    let up = (line - at.y) / COS;
    let shade = textureSampleLevel(light, clamped, shareOf(vec3f(at.x, line / SIN, up) + SUN * 5.), 0.).r;
    solid = vec4f(solid.rgb * mix(.74, 1., exp(-shade * .014)), solid.a);
  }
  let ground = textureSampleLevel(light, clamped, shareOf(vec3f(at.x, at.y / SIN, 3.)), 0.).r;
  let dark = .26 * (1. - exp(-ground * .014));
  let behind = vec4f(seen[2].rgb + (1. - seen[2].a) * dark * SHADOW, seen[2].a + (1. - seen[2].a) * dark);
  textureStore(outFront, id.xy, front);
  textureStore(outBehind, id.xy, behind * free);
  textureStore(outBody, id.xy, solid * shows);
  textureStore(outGround, id.xy, vec4f(select(select(at.y, edge, own.a > .5), line, isBody) / LINES));
}
