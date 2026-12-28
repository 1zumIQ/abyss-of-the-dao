// Has the dust painted: strokes along its edges, a wide brush first and then a smaller one, before and behind the body. The
// colours are times cover.

@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var edges: texture_2d<f32>;
@group(0) @binding(2) var clamped: sampler;
@group(0) @binding(3) var out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(4) var behind: texture_2d<f32>;
@group(0) @binding(5) var body: texture_2d<f32>;
@group(0) @binding(6) var film: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(7) var ground: texture_2d<f32>;

const LUMA = vec3f(.299, .587, .114);

fn lightAt(p: vec2i, size: vec2i) -> f32 {
  let c = textureLoad(picture, clamp(p, vec2i(0), size - 1), 0);
  return dot(c.rgb, LUMA) + c.a * .35;
}
/** Where the edges run (structure tensor). */
@compute @workgroup_size(8, 8) fn findEdges(@builtin(global_invocation_id) id: vec3u) {
  let n = vec2i(textureDimensions(picture));
  let p = vec2i(id.xy);
  if (any(p >= n)) { return; }
  let x = vec2i(1, 0);
  let y = vec2i(0, 1);
  let gx = lightAt(p + x - y, n) + 2. * lightAt(p + x, n) + lightAt(p + x + y, n) - lightAt(p - x - y, n) -
      2. * lightAt(p - x, n) - lightAt(p - x + y, n);
  let gy = lightAt(p + y - x, n) + 2. * lightAt(p + y, n) + lightAt(p + y + x, n) - lightAt(p - y - x, n) -
      2. * lightAt(p - y, n) - lightAt(p - y + x, n);
  textureStore(out, p, vec4f(gx * gx, gy * gy, gx * gy, 0.));
}

override down = false;
@compute @workgroup_size(8, 8) fn soften(@builtin(global_invocation_id) id: vec3u) {
  let n = vec2i(textureDimensions(picture));
  let p = vec2i(id.xy);
  if (any(p >= n)) { return; }
  let along = select(vec2i(1, 0), vec2i(0, 1), down);
  var sum = vec4f(0.);
  var weight = 0.;
  for (var i = -12; i <= 12; i += 1) {
    let k = exp(-f32(i * i) / 40.);
    sum += k * textureLoad(picture, clamp(p + along * i, vec2i(0), n - 1), 0);
    weight += k;
  }
  textureStore(out, p, sum / weight);
}

/** Of eight sectors around a pixel, stretched along the edge there, those count in which least changes (anisotropic Kuwahara
 * filter). Only what stands about as far away is mixed, or a seam without dust opens around whatever dust lies behind. */
override wide = 4.;
@compute @workgroup_size(8, 8) fn stroke(@builtin(global_invocation_id) id: vec3u) {
  let n = vec2f(textureDimensions(picture));
  if (any(vec2f(id.xy) >= n)) { return; }
  let at = vec2f(id.xy) + .5;
  let t = textureLoad(edges, id.xy, 0);
  let own = textureLoad(ground, id.xy, 0).r;
  let d = sqrt((t.x - t.y) * (t.x - t.y) + 4. * t.z * t.z);
  let a = .5 * atan2(2. * t.z, t.x - t.y) + 1.5708;
  let k = d / (t.x + t.y + 1e-6);
  let la = wide * (1. + 1.5 * k);
  let lb = wide / (1. + .8 * k);
  let co = cos(a);
  let si = sin(a);
  var means: array<vec4f, 8>;
  var squares: array<vec2f, 8>;
  for (var i = 0; i < 8; i += 1) {
    means[i] = vec4f(0.);
    squares[i] = vec2f(0.);
  }
  for (var ring = 0; ring < 5; ring += 1) {
    let rad = f32(ring) * .235;
    let count = select(ring * 7, 1, ring == 0);
    for (var j = 0; j < count; j += 1) {
      let th = 6.28318 * (f32(j) + .5 * f32(ring & 1)) / f32(count);
      let u = rad * cos(th) * la;
      let v = rad * sin(th) * lb;
      let there = (at + vec2f(co * u - si * v, si * u + co * v)) / n;
      let p = textureSampleLevel(picture, clamped, there, 0.);
      let l = dot(p.rgb, LUMA) + p.a * .3;
      let away = (textureSampleLevel(ground, clamped, there, 0.).r - own) * 100.;
      let e = exp(-1.8 * rad * rad - away * away);
      for (var i = 0; i < 8; i += 1) {
        let f = select(cos(th - .785398 * f32(i)), 1., ring == 0);
        if (f < .5) { continue; }
        let w = e * f * f * f;
        means[i] += p * w;
        squares[i] += vec2f(l * l, 1.) * w;
      }
    }
  }
  var sum = vec4f(0.);
  var weight = 0.;
  for (var i = 0; i < 8; i += 1) {
    let c = means[i] / squares[i].y;
    let l = dot(c.rgb, LUMA) + c.a * .3;
    let v = max(squares[i].x / squares[i].y - l * l, 0.) * 65025.;
    let o = squares[i].y / (1. + v * v * v * .02);
    sum += c * o;
    weight += o;
  }
  textureStore(out, id.xy, sum / weight);
}

/** The dust before the body, the body, and the dust behind it. Nothing reaches the border of the film. */
@compute @workgroup_size(8, 8) fn join(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(picture);
  if (any(id.xy >= n)) { return; }
  let f = textureLoad(picture, id.xy, 0);
  let y = textureLoad(body, id.xy, 0);
  var c = textureLoad(behind, id.xy, 0);
  c = y + c * (1. - y.a);
  c = f + c * (1. - f.a);
  let q = (vec2f(id.xy) + .5) / vec2f(n);
  let e = min(min(q.x, 1. - q.x) * f32(n.x), min(q.y, 1. - q.y) * f32(n.y));
  c *= smoothstep(0., f32(n.x) * .05, e);
  textureStore(film, id.xy, vec4f(min(max(c.rgb, vec3f(0.)), vec3f(c.a)), clamp(c.a, 0., 1.)));
}
