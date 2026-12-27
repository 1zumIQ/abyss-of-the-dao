// Lays wave over wave, and in the end makes the picture.

/** The part of the picture on which each wave lies with its foam, and some room around it: its left and upper edge, its
 * width and its height. Where nothing of it is seen it has none. */
@group(0) @binding(16) var<storage, read_write> outParts: array<vec4u>;
@compute @workgroup_size(1) fn findParts(@builtin(global_invocation_id) id: vec3u) {
  let own = id.x;
  var low = vec2f(1e9);
  var high = vec2f(-1e9);
  if (own < MOST_WAVES) {
    for (var point = own * POINTS; point < (own + 1u) * POINTS; point += 3u) {
      let at = pixelOf(grids[point].xyz);
      low = min(low, at);
      high = max(high, at);
    }
  }
  for (var k = own * GRAINS; k < (own + 1u) * GRAINS; k += 1u) {
    let bead = beads[k];
    if (bead.radius > 0.) {
      low = min(low, bead.place - bead.radius);
      high = max(high, bead.place + bead.radius);
    }
  }
  low = max(low - 34. * scene.scale, vec2f(0.));
  high = min(high + 34. * scene.scale, scene.size);
  outParts[own] = select(vec4u(0u), vec4u(vec2u(low), vec2u(high) - vec2u(low)), all(high - low > vec2f(2.)));
}

/** What is laid over the picture: a wave with its foam, or drops. */
struct Layer {
  /** The part of the picture on which it lies. */
  corner: vec2u,
  size: vec2u,
  /** How blue or green it is, whether it is before the Kun, and how near the middle of it is to the viewer. */
  hue: f32,
  before: f32,
  near: f32,
}
@group(0) @binding(17) var<uniform> layer: Layer;
/** What was painted of it: its body and its foam (`Painted` and `Foam`), and how near the body is, as a depth. */
@group(0) @binding(18) var body: texture_2d<f32>;
@group(0) @binding(19) var bodyFacts: texture_2d<f32>;
@group(0) @binding(20) var bodyDepth: texture_depth_2d;
@group(0) @binding(21) var foam: texture_2d<f32>;
@group(0) @binding(22) var foamFacts: texture_2d<f32>;
/** How much foam there is around a pixel, close to it and farther off, and how much of all of the wave. */
@group(0) @binding(23) var close: texture_2d<f32>;
@group(0) @binding(24) var wide: texture_2d<f32>;
@group(0) @binding(25) var shade: texture_2d<f32>;
@group(0) @binding(26) var sharp: texture_2d<f32>;
@group(0) @binding(27) var out: texture_storage_2d<r16float, write>;

/** All of a wave, for its shadow. */
@compute @workgroup_size(8, 8) fn findOutline(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= layer.size)) { return; }
  let at = id.xy + layer.corner;
  textureStore(out, at, vec4f(max(textureLoad(body, at, 0).a, textureLoad(foam, at, 0).r)));
}

/** So far it softens, in map units, and whether it does so downwards or across. */
override far = 1.;
override down = false;
@compute @workgroup_size(8, 8) fn soften(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= layer.size)) { return; }
  let least = vec2i(layer.corner);
  let most = least + vec2i(layer.size) - 1;
  let at = least + vec2i(id.xy);
  let way = select(vec2i(1, 0), vec2i(0, 1), down);
  let sigma = far * scene.scale;
  let reach = i32(ceil(sigma * 2.6));
  var sum = 0.;
  var weights = 0.;
  for (var k = -reach; k <= reach; k += 1) {
    let weight = exp(-.5 * f32(k * k) / (sigma * sigma));
    sum += weight * textureLoad(sharp, clamp(at + way * k, least, most), 0).r;
    weights += weight;
  }
  textureStore(out, at, vec4f(sum / weights));
}

const BESIDE = array<vec2i, 8>(
  vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1), vec2i(1, 1), vec2i(-1, 1), vec2i(1, -1), vec2i(-1, -1),
);
/** Lays a wave with its foam over what is already in the picture. */
@compute @workgroup_size(8, 8) fn layOver(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= layer.size)) { return; }
  let at = id.xy + layer.corner;
  var under = textureLoad(picture, at);
  var known = textureLoad(facts, at);

  // A dark breath of ink sets a wave off from what is behind it. It is blue, or light water would look dirty in it.
  let around = textureLoad(shade, at, 0).r;
  under = vec4f(mix(under.rgb, colourOf(.115, 0.) * under.a, .46 * smoothstep(.02, .75, around)), under.a);

  // Beyond the edge of a sheet its strokes are as near as its strands are.
  let depth = textureLoad(bodyDepth, at, 0);
  let open = seenBefore(at, select(layer.near, (.5 - depth) * DEEP, depth < 1.));
  var own = textureLoad(body, at, 0) * open;
  let way = textureLoad(bodyFacts, at, 0) * open;
  // The edges of a sheet catch the light, also where it is seen before itself.
  if (own.a > .02) {
    var rim = 0.;
    for (var k = 0; k < 12; k += 1) {
      let angle = f32(k) * PI / 6.;
      for (var ring = 1; ring <= 2; ring += 1) {
        let spot = vec2f(at) + vec2f(cos(angle), sin(angle)) * scene.scale * f32(ring);
        let there = textureLoad(bodyDepth, vec2u(clamp(spot, vec2f(0.), scene.size - 1.)), 0);
        if (there - depth > 14. / DEEP) { rim += select(.055, .10, ring == 1); }
      }
    }
    let strong = way.z / max(way.w, 1e-3);
    own = vec4f(mix(own.rgb, colourOf(.86, layer.hue * .3) * own.a, min(1., rim * 1.25) * strong * .9), own.a);
  }
  under = own + under * (1. - own.a);
  known = vec4f(way.xy, layer.before * way.w, way.w) + known * (1. - way.w);

  let there = textureLoad(close, at, 0).r;
  if (there > .02) {
    let mine = textureLoad(foam, at, 0).rg;
    let told = textureLoad(foamFacts, at, 0);
    let isFoam = mine.x > .5;
    // Well within the sheet its own foam is seen.
    let isSheet = isFoam && mine.y < 1.5;
    var cover = smoothstep(.40, .60, there);
    let line = smoothstep(.10, .42, there) * (1. - cover) * (1. - own.a) * open;
    under = vec4f(mix(under.rgb, vec3f(.030, .120, .215) * under.a, line * .30 * under.a), under.a);

    // Foam is cream, brightest at its rim. What the brush left within it was told with it.
    let water = .67 + 1.1 * (select(.84, told.z, isFoam && !isSheet) - .84) +
        .07 * smoothstep(.55, .98, textureLoad(wide, at, 0).r);
    // A thin line parts one head of foam from the next.
    var parts = 0.;
    if (isFoam) {
      for (var k = 0; k < 8; k += 1) {
        let spot = vec2u(clamp(vec2i(at) + BESIDE[k], vec2i(0), vec2i(scene.size) - 1));
        let other = textureLoad(foam, spot, 0).rg;
        if (other.x > .5 && abs(other.y - mine.y) > .5 && textureLoad(foamFacts, spot, 0).w > told.w + 1.5) {
          parts += select(.10, .22, k < 4);
        }
      }
    }
    let tone = mix(.95, water, smoothstep(.62, .97, there)) + .24 * min(1., parts);
    if (isSheet) {
      cover = 0.;
    } else if (!isFoam) {
      cover *= 1. - own.a;
    }
    cover *= seenBefore(at, select(layer.near, told.w, isFoam));
    under = vec4f(mix(under.rgb, colourOf(tone, layer.hue * .4 - .1), cover), max(under.a, cover));
    known = mix(known, vec4f(select(known.xy, told.xy, isFoam), layer.before, 1.), cover);
  }
  textureStore(picture, at, under);
  textureStore(facts, at, known);
}

/** What `picture` and `facts` hold in the end, on as many pixels as are wanted. */
@group(0) @binding(28) var outColours: texture_storage_2d<rgba32float, write>;
@group(0) @binding(29) var outFacts: texture_storage_2d<rgba32float, write>;
@compute @workgroup_size(8, 8) fn show(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(outColours);
  if (any(id.xy >= size)) { return; }
  let finer = textureDimensions(picture) / size;
  var colours = vec4f(0.);
  var known = vec4f(0.);
  for (var y = 0u; y < finer.y; y += 1u) {
    for (var x = 0u; x < finer.x; x += 1u) {
      let at = id.xy * finer + vec2u(x, y);
      colours += textureLoad(picture, at);
      known += textureLoad(facts, at);
    }
  }
  let many = f32(finer.x * finer.y);
  textureStore(outColours, id.xy, colours / many);
  textureStore(outFacts, id.xy, known / many);
}
