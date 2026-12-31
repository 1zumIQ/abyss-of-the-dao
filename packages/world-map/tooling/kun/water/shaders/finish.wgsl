// Lays layer over layer, and in the end makes the picture.

/** What is laid over the picture: a sheet, or drops. */
struct Layer {
  /** The part of the picture on which it lies. */
  corner: vec2u,
  size: vec2u,
  /** Whether it is before the Kun, how dark it makes what is behind it, and how near the middle of it is. */
  before: f32,
  shades: f32,
  near: f32,
  /** 1 if whoever painted it has seen to it already what the land hides. */
  cleared: f32,
}
@group(0) @binding(17) var<uniform> layer: Layer;
/** What was painted of it (`Painted`). */
@group(0) @binding(18) var body: texture_2d<f32>;
@group(0) @binding(19) var bodyFacts: texture_2d<f32>;
@group(0) @binding(25) var shade: texture_2d<f32>;
@group(0) @binding(26) var sharp: texture_2d<f32>;
@group(0) @binding(27) var out: texture_storage_2d<r16float, write>;

/** All of a layer, for its shadow, which is soft and so told on COARSER times fewer pixels each way. */
@compute @workgroup_size(8, 8) fn findOutline(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= layer.size / COARSER)) { return; }
  let at = id.xy + layer.corner / COARSER;
  var sum = 0.;
  for (var k = 0u; k < COARSER * COARSER; k += 1u) { sum += textureLoad(body, at * COARSER + vec2u(k % COARSER, k / COARSER), 0).a; }
  textureStore(out, at, vec4f(sum / (COARSER * COARSER)));
}

/** So far it softens, in map units, and whether it does so downwards or across. */
override far = 1.;
override down = false;
@compute @workgroup_size(8, 8) fn soften(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= layer.size / COARSER)) { return; }
  let least = vec2i(layer.corner / COARSER);
  let most = least + vec2i(layer.size / COARSER) - 1;
  let at = least + vec2i(id.xy);
  let way = select(vec2i(1, 0), vec2i(0, 1), down);
  let sigma = far * scene.scale / COARSER;
  let reach = i32(ceil(sigma * 2.4));
  var sum = 0.;
  var weights = 0.;
  for (var k = -reach; k <= reach; k += 1) {
    let weight = exp(-.5 * f32(k * k) / (sigma * sigma));
    sum += weight * textureLoad(sharp, clamp(at + way * k, least, most), 0).r;
    weights += weight;
  }
  textureStore(out, at, vec4f(sum / weights));
}
fn shadeAt(at: vec2u) -> f32 {
  let least = vec2i(layer.corner / COARSER);
  let most = least + vec2i(layer.size / COARSER) - 1;
  let place = (vec2f(at) + .5) / COARSER - .5;
  let low = vec2i(floor(place));
  let t = place - vec2f(low);
  var sum = 0.;
  for (var k = 0; k < 4; k += 1) {
    let corner = vec2i(k & 1, k >> 1);
    let share = mix(1. - t, t, vec2f(corner));
    sum += share.x * share.y * textureLoad(shade, clamp(low + corner, least, most), 0).r;
  }
  return sum;
}

/** Lays a layer over what is already in the picture. */
@compute @workgroup_size(8, 8) fn layOver(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= layer.size)) { return; }
  let at = id.xy + layer.corner;
  var under = textureLoad(picture, at);
  var known = textureLoad(facts, at);
  // A dark breath of ink sets it off from what is behind it.
  let around = shadeAt(at);
  under = vec4f(mix(under.rgb, colourOf(.10, 0.) * under.a, layer.shades * smoothstep(.02, .8, around)), under.a);

  let own = textureLoad(body, at, 0);
  let told = textureLoad(bodyFacts, at, 0);
  let open = select(seenBefore(at, select(layer.near, 1000. * told.z / max(told.w, 1e-4), told.w > .004)), 1., layer.cleared > 0.);
  under = own * open + under * (1. - own.a * open);
  known = vec4f(told.xy, layer.before * told.w, told.w) * open + known * (1. - told.w * open);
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
