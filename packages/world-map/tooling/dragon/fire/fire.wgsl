// A fire in three dimensions: hot gas rises, folds and is torn, and glows in the thin sheets where fuel meets air.
// x runs to the right, y up and z towards the viewer. Lengths are cells, times seconds. `MOST_BEDS` comes from fire.ts.

/** Something that burns. `numbersOf` in solver.ts writes both structs down, field after field. */
struct Bed {
  at: vec3f,
  /** Round the line of sight. */
  turn: f32,
  /** Half its size along each axis, and how wide its patches are. */
  half: vec3f,
  grain: f32,
  /** How fast it throws its gas, and how quickly gas takes on that speed. */
  throws: vec3f,
  hold: f32,
  fuel: f32,
  heat: f32,
  /** How unlike its patches are, and how quickly they flare up and die down. */
  uneven: f32,
  changes: f32,
}
struct Fire {
  size: vec3f,
  /** Cells a map unit. */
  fine: f32,
  time: f32,
  step: f32,
  seed: f32,
  beds: f32,
  wind: vec3f,
  windHold: f32,
  /** How fast heat rises, how fast it is lost, how much faster while it is great, and how fast fuel is used up. */
  lift: f32,
  cools: f32,
  coolsHot: f32,
  burns: f32,
  /** The restlessness of the air: how strong, how wide its whirls, how fast they rise, how much is left in the wind. */
  stir: f32,
  stirWide: f32,
  stirRises: f32,
  stirInWind: f32,
  /** The amount of fuel at which it glows, how far around that, how much the thick of it adds, and the heat from which
   * on it does. */
  sheet: f32,
  sheetWide: f32,
  core: f32,
  fades: f32,
  glow: f32,
  cover: f32,
  dark: f32,
  threads: f32,
  /** Under this line, from left and bottom to right and top, and behind this depth no wind blows. */
  lee: vec4f,
  /** What is shown: left, bottom, right and top. */
  view: vec4f,
  picture: vec2f,
  lull: f32,
  /** Whether it comes round again to the right. */
  round: f32,
  /** How much of the speed around it each cell takes on. What is finer than two cells would only be fuzz. */
  smooths: f32,
  all: array<Bed, MOST_BEDS>,
}

@group(0) @binding(0) var<uniform> fire: Fire;
@group(0) @binding(1) var clamped: sampler;
@group(0) @binding(2) var tiled: sampler;
@group(0) @binding(3) var noise: texture_3d<f32>;
@group(0) @binding(4) var velocity: texture_3d<f32>;
/** Fuel and heat. */
@group(0) @binding(5) var gas: texture_3d<f32>;
@group(0) @binding(6) var field: texture_3d<f32>;
@group(0) @binding(7) var carried: texture_3d<f32>;
@group(0) @binding(8) var returned: texture_3d<f32>;
@group(0) @binding(9) var spreads: texture_3d<f32>;
@group(0) @binding(10) var pressure: texture_3d<f32>;
@group(0) @binding(11) var out: texture_storage_3d<rgba16float, write>;
@group(0) @binding(12) var outSpreads: texture_storage_3d<r32float, write>;
@group(0) @binding(13) var pressureOut: texture_storage_3d<r32float, read_write>;
/** For each pixel how much it glows, how hot that is, and how fast it moves to the right and up. */
@group(0) @binding(14) var shown: texture_storage_2d<rgba16float, write>;

fn within(c: vec3i) -> bool { return all(c >= vec3i(0)) && all(c < vec3i(fire.size)); }
fn held(c: vec3i) -> vec3i { return clamp(c, vec3i(0), vec3i(fire.size) - 1); }
/** Beyond the right border the left one follows again, where the fire comes round. */
fn wrapped(c: vec3i) -> vec3i {
  var w = c;
  let across = i32(fire.size.x);
  if (fire.round > 0.) { w.x = (w.x + across) % across; }
  return w;
}
fn beside(c: vec3i) -> vec3i { return held(wrapped(c)); }
fn outside(p: vec3f) -> bool {
  return any(p.yz < vec2f(0.)) || any(p.yz > fire.size.yz) || (fire.round == 0. && (p.x < 0. || p.x > fire.size.x));
}
fn readAt(texture: texture_3d<f32>, p: vec3f) -> vec4f {
  let q = p / fire.size;
  if (fire.round == 0.) { return textureSampleLevel(texture, clamped, q, 0.); }
  let rim = .5 / fire.size.yz;
  return textureSampleLevel(texture, tiled, vec3f(q.x, clamp(q.yz, rim, 1. - rim)), 0.);
}
fn cloud(p: vec3f) -> vec4f { return textureSampleLevel(noise, tiled, p, 0.); }

// ---- What it carries along goes the way of the gas there and back again, and by what is missing then the first way is
// ---- put right (MacCormack), or everything fine would be lost.

override backwards = false;
/** Whether nothing comes in from outside. */
override fades = false;

fn cameFrom(c: vec3i, way: f32) -> vec3f {
  let p = vec3f(c) + .5;
  let step = fire.step * way;
  let half_ = readAt(velocity, p).xyz;
  return p - step * readAt(velocity, p - .5 * step * half_).xyz;
}
@compute @workgroup_size(8, 8, 4) fn carry(@builtin(global_invocation_id) id: vec3u) {
  let c = vec3i(id);
  if (!within(c)) { return; }
  let p = cameFrom(c, select(1., -1., backwards));
  var value = readAt(field, p);
  if (fades && outside(p)) { value = vec4f(0.); }
  textureStore(out, c, value);
}
@compute @workgroup_size(8, 8, 4) fn mend(@builtin(global_invocation_id) id: vec3u) {
  let c = vec3i(id);
  if (!within(c)) { return; }
  let p = cameFrom(c, 1.);
  let once = textureLoad(carried, c, 0);
  if (outside(p)) {
    textureStore(out, c, select(once, vec4f(0.), fades));
    return;
  }
  // Never beyond what was there around the place it came from.
  let low = vec3i(floor(p - .5));
  var least = vec4f(1e9);
  var most = vec4f(-1e9);
  for (var k = 0; k < 8; k += 1) {
    let value = textureLoad(field, beside(low + vec3i(k & 1, (k >> 1) & 1, k >> 2)), 0);
    least = min(least, value);
    most = max(most, value);
  }
  let missing = textureLoad(field, c, 0) - textureLoad(returned, c, 0);
  textureStore(out, c, clamp(once + .5 * missing, least, most));
}

// ---- The beds

/** How strongly a bed burns at a spot: in patches, which flare up and die down. */
fn burning(bed: Bed, p: vec3f, time: f32) -> f32 {
  let d = p - bed.at;
  let a = cos(bed.turn);
  let b = sin(bed.turn);
  let q = vec3f(a * d.x + b * d.y, -b * d.x + a * d.y, d.z);
  let far = length(q / bed.half);
  if (far > 1.25) { return 0.; }
  let grain = 1. / (64. * bed.grain);
  let fine = cloud(vec3f(q.x * grain, q.z * grain, time / (64. * bed.changes)) + bed.at * .0137);
  let wide = cloud(vec3f(q.x * grain * .37, q.z * grain * .37, time / (150. * bed.changes) + .3) + bed.at.zxy * .021);
  let lively = clamp(.5 + bed.uneven * ((fine.x + fine.y) * .5 - .5) * 2.4 + bed.uneven * (wide.y - .5) * 1.5, 0., 1.);
  return smoothstep(1.2, .75, far) * smoothstep(.12, .62, lively);
}

// ---- What moves the gas

@compute @workgroup_size(8, 8, 4) fn push(@builtin(global_invocation_id) id: vec3u) {
  let c = vec3i(id);
  if (!within(c)) { return; }
  let p = vec3f(c) + .5;
  // Read before the loop, not in it: compilers round differently there, and a fire that differs in its last digit at
  // first is another fire after a second.
  let time = fire.time;
  let dt = fire.step;
  let heat = textureLoad(gas, c, 0).y;
  var v = textureLoad(velocity, c, 0).xyz;
  var around = vec3f(0.);
  for (var k = 0; k < 3; k += 1) {
    var e = vec3i(0);
    e[k] = 1;
    around += textureLoad(velocity, beside(c + e), 0).xyz + textureLoad(velocity, beside(c - e), 0).xyz;
  }
  v = mix(v, around / 6., fire.smooths);
  v.y += fire.lift * heat * dt;

  let lee = fire.lee;
  let over = (p.y - mix(lee.y, lee.w, (p.x - lee.x) / max(lee.z - lee.x, 1.))) / (16. * fire.fine);
  let blows = select(1., smoothstep(-.4, 1., over), lee.z > lee.x) *
      smoothstep(fire.lull * .7, fire.lull * 1.3 + .01, p.z);
  let taken = 1. - exp(-fire.windHold * mix(.5, 1., blows) * dt * (1. + 2. * step(heat, .02)));
  v += (fire.wind * blows - v) * taken;

  let wide = 1. / (64. * fire.stirWide);
  let q = p * wide + vec3f(0., -time * fire.stirRises * wide, fire.seed + time * .004);
  let e = .5 / 64.;
  let x = cloud(q + vec3f(e, 0., 0.)) - cloud(q - vec3f(e, 0., 0.));
  let y = cloud(q + vec3f(0., e, 0.)) - cloud(q - vec3f(0., e, 0.));
  let z = cloud(q + vec3f(0., 0., e)) - cloud(q - vec3f(0., 0., e));
  let whirls = vec3f(y.z - z.y, z.x - x.z, x.y - y.x);
  v += whirls * fire.stir * mix(1., fire.stirInWind, blows) * smoothstep(.02, .3, heat) * dt;

  for (var k = 0; k < i32(fire.beds); k += 1) {
    let bed = fire.all[k];
    v = mix(v, bed.throws, clamp(burning(bed, p, time) * bed.hold * dt, 0., 1.));
  }
  textureStore(out, c, vec4f(v, 0.));
}

// ---- The pressure, which keeps the gas from piling up

@compute @workgroup_size(8, 8, 4) fn findSpreads(@builtin(global_invocation_id) id: vec3u) {
  let c = vec3i(id);
  if (!within(c)) { return; }
  let x = vec3i(1, 0, 0);
  let y = vec3i(0, 1, 0);
  let z = vec3i(0, 0, 1);
  let spread = textureLoad(velocity, beside(c + x), 0).x - textureLoad(velocity, beside(c - x), 0).x +
      textureLoad(velocity, held(c + y), 0).y - textureLoad(velocity, held(c - y), 0).y +
      textureLoad(velocity, held(c + z), 0).z - textureLoad(velocity, held(c - z), 0).z;
  textureStore(outSpreads, c, vec4f(.5 * spread));
}

/** Every other cell at a time, as on a chessboard. */
override colour = 0;
fn pressureBeside(c: vec3i) -> f32 {
  let w = wrapped(c);
  if (!within(w)) { return 0.; }
  return textureLoad(pressureOut, w).r;
}
@compute @workgroup_size(8, 8, 4) fn relax(@builtin(global_invocation_id) id: vec3u) {
  let c = vec3i(id);
  if (!within(c) || ((c.x + c.y + c.z) & 1) != colour) { return; }
  let own = textureLoad(pressureOut, c).r;
  let sum = pressureBeside(c + vec3i(1, 0, 0)) + pressureBeside(c - vec3i(1, 0, 0)) +
      pressureBeside(c + vec3i(0, 1, 0)) + pressureBeside(c - vec3i(0, 1, 0)) +
      pressureBeside(c + vec3i(0, 0, 1)) + pressureBeside(c - vec3i(0, 0, 1));
  textureStore(pressureOut, c, vec4f(mix(own, (sum - textureLoad(spreads, c, 0).r) / 6., 1.72)));
}

fn pressureAt(c: vec3i) -> f32 {
  let w = wrapped(c);
  if (!within(w)) { return 0.; }
  return textureLoad(pressure, w, 0).r;
}
@compute @workgroup_size(8, 8, 4) fn yieldTo(@builtin(global_invocation_id) id: vec3u) {
  let c = vec3i(id);
  if (!within(c)) { return; }
  let slope = .5 * vec3f(
      pressureAt(c + vec3i(1, 0, 0)) - pressureAt(c - vec3i(1, 0, 0)),
      pressureAt(c + vec3i(0, 1, 0)) - pressureAt(c - vec3i(0, 1, 0)),
      pressureAt(c + vec3i(0, 0, 1)) - pressureAt(c - vec3i(0, 0, 1)));
  textureStore(out, c, vec4f(textureLoad(velocity, c, 0).xyz - slope, 0.));
}

// ---- What burns

@compute @workgroup_size(8, 8, 4) fn burn(@builtin(global_invocation_id) id: vec3u) {
  let c = vec3i(id);
  if (!within(c)) { return; }
  let p = vec3f(c) + .5;
  let time = fire.time;
  let dt = fire.step;
  let now = max(textureLoad(gas, c, 0), vec4f(0.));
  var fuel = now.x * exp(-fire.burns * dt);
  var heat = now.y * exp(-(fire.cools + fire.coolsHot * now.y * now.y * now.y) * dt);
  for (var k = 0; k < i32(fire.beds); k += 1) {
    let bed = fire.all[k];
    let strong = burning(bed, p, time);
    let taken = clamp(strong * 14. * dt, 0., 1.);
    let fine = cloud(p / (64. * 1.7 * fire.fine) + vec3f(0., -time * .35, time * .21));
    let threads = 1. + fire.threads * ((fine.x + fine.y) - 1.) * 2.2;
    if (bed.fuel > 0.) {
      fuel = max(fuel, mix(fuel, bed.fuel * strong * threads, taken));
      heat = max(heat, mix(heat, bed.heat * strong, taken));
    }
  }
  let rim = min(min(p.y, fire.size.y - p.y), min(p.z, fire.size.z - p.z));
  let side = select(min(p.x, fire.size.x - p.x), 99., fire.round > 0.);
  textureStore(out, c, vec4f(fuel, heat, 0., 0.) * smoothstep(0., 6., min(rim, side)));
}

// ---- What one sees of it

/** The part that is shown, from its back to its front. */
override back = 0.;
override front = 0.;
@compute @workgroup_size(8, 8) fn show(@builtin(global_invocation_id) id: vec3u) {
  if (any(vec2f(id.xy) >= fire.picture)) { return; }
  let u = (vec2f(id.xy) + .5) / fire.picture;
  let spot = mix(fire.view.xy, fire.view.zw, vec2f(u.x, 1. - u.y));
  let stride = .5;
  var through = 1.;
  var light = 0.;
  var heat = 0.;
  var moves = vec2f(0.);
  for (var z = front * fire.fine - .25; z > back * fire.fine; z -= stride) {
    let p = vec3f(spot, z);
    let here = readAt(gas, p);
    if (here.y < .004) { continue; }
    let off = (here.x - fire.sheet) / fire.sheetWide;
    let thin = exp(-off * off);
    let thick = smoothstep(fire.sheet, .95, here.x) * fire.core;
    let lit = (thin + thick) * smoothstep(fire.dark, fire.fades, here.y) * fire.glow * stride;
    let hot = clamp(here.y * (.62 + .5 * smoothstep(.1, .9, here.x)), 0., 1.);
    light += through * lit;
    heat += through * lit * hot;
    moves += through * lit * readAt(velocity, p).xy;
    through *= exp(-lit * fire.cover);
  }
  textureStore(shown, id.xy, vec4f(light, heat / max(light, 1e-4), moves / max(light, 1e-4)));
}
