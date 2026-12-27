// The forms of the water: where every strand of every wave goes. A wave has ACROSS strands with ALONG points each, one
// strand after the other.

const POINTS = ACROSS * ALONG;
/** East, north and up, and how long the strand is: before the sheets are folded, and after that. */
@group(0) @binding(3) var<storage, read_write> outFlats: array<vec4f>;
@group(0) @binding(4) var<storage, read> flats: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> outGrids: array<vec4f>;
@group(0) @binding(6) var<storage, read> grids: array<vec4f>;

fn rotated(v: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  return v * c + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1. - c);
}

/** Lays out a strand, its points at even distances: the strands of a wave across, the waves down, the moments deep. */
@compute @workgroup_size(ACROSS) fn layStrands(@builtin(global_invocation_id) id: vec3u) {
  let own = id.y + id.z * MOST_WAVES;
  let fan = fans[own];
  let a = f32(id.x) / (ACROSS - 1);
  let seed = u32(fan.seed);

  // The curve through four points.
  var p: array<vec3f, 4>;
  let bulge = 4. * a * (1. - a) * fan.bulge;
  for (var k = 0; k < 4; k += 1) {
    let outer = fan.outer[k];
    let inner = fan.inner[k];
    p[k] = mix(outer.xyz, inner.xyz, a) + vec3f(0., -bulge * (1. - .30 * f32(k)), 0.);
    if (fan.stands > .5) {
      let bearing = mix(outer.w, inner.w, a);
      let far = mix(distance(outer.xy, fan.ring), distance(inner.xy, fan.ring), a);
      p[k] = vec3f(fan.ring + far * vec2f(cos(bearing), sin(bearing)), p[k].z);
    }
  }
  // No strand comes to quite the same height as the next one.
  let ragged = (noise(vec2f(a * 5., .5), seed) * .6 + noise(vec2f(a * 14., 3.5), seed) * .4) * fan.ragged;
  p[3] += (p[3] - p[2]) * .16 * ragged;
  // The rim of a wall is torn: it rises to points and sinks between them.
  if (fan.stands > 1.5) {
    let torn = .34 * noise(vec2f(a * 7.5, 1.5), seed + 9u) + .18 * noise(vec2f(a * 19., 2.5), seed + 9u);
    p[3].z *= 1. + torn;
    p[2].z *= 1. + .55 * torn;
  }
  let b = (-5. * p[0] + 18. * p[1] - 9. * p[2] + 2. * p[3]) / 6.;
  let c = (2. * p[0] - 9. * p[1] + 18. * p[2] - 5. * p[3]) / 6.;

  const STEPS = 72;
  var path: array<vec3f, STEPS + 1>;
  var gone: array<f32, STEPS + 1>;
  for (var i = 0; i <= STEPS; i += 1) {
    let t = f32(i) / STEPS;
    let u = 1. - t;
    path[i] = u * u * u * p[0] + 3. * u * u * t * b + 3. * u * t * t * c + t * t * t * p[3];
    if (i > 0) { gone[i] = gone[i - 1] + distance(path[i], path[i - 1]); }
  }
  let bearing = fan.rolls + select(0., mix(fan.outer[3].w, fan.inner[3].w, a), fan.stands > 1.5);
  let comes = normalize(p[3] - c);
  let axis = normalize(cross(vec3f(0., 0., 1.), vec3f(cos(bearing), sin(bearing), 0.)));
  // The strands on the outside of the roll go round those within it, and farther, so that the crest runs out in a beak.
  let over = fan.over * mix(1., 1. - fan.beak, pow(a, .8)) * (1. + .16 * ragged);
  let wide = fan.radius * mix(1.75, .60, pow(a, .7));
  let body = gone[STEPS];
  let roll = max(1., over * wide);
  let long = body + roll;

  var line: array<vec3f, ALONG>;
  var at = 0;
  var here = p[3];
  var rolled = 0.;
  for (var j = 0; j < ALONG; j += 1) {
    let s = long * f32(j) / (ALONG - 1);
    if (s <= body) {
      while (at < STEPS - 1 && gone[at + 1] < s) { at += 1; }
      here = mix(path[at], path[at + 1], (s - gone[at]) / max(1e-3, gone[at + 1] - gone[at]));
    } else {
      let stride = (s - body - rolled) / 4.;
      if (rolled == 0.) { here = p[3]; }
      for (var k = 0; k < 4; k += 1) {
        let q = (rolled + stride / 2.) / roll;
        here += stride * rotated(comes, axis, over * ((1. - fan.tightens) * q + fan.tightens * q * q));
        rolled += stride;
      }
    }
    line[j] = here;
  }
  // Where it begins to roll the strand would have a corner. It is drawn round there.
  for (var turn = 0; turn < 36; turn += 1) {
    var last = line[0];
    for (var j = 1; j < ALONG - 1; j += 1) {
      let off = (long * f32(j) / (ALONG - 1) - body) / (.10 * long);
      let before = line[j];
      line[j] = mix(before, (last + 2. * before + line[j + 1]) / 4., exp(-off * off));
      last = before;
    }
  }
  for (var j = 0; j < ALONG; j += 1) { outFlats[own * POINTS + id.x * ALONG + u32(j)] = vec4f(line[j], long); }
}

/** A spot of a sheet. Beyond its first and last strand it goes on as if there were more of them, for wisps. */
fn pointAt(own: u32, a: f32, v: f32) -> vec4f {
  let at = vec2f(clamp(a, -.2, 1.2), clamp(v, 0., 1.)) * vec2f(ACROSS - 1, ALONG - 1);
  let low = vec2u(clamp(vec2i(floor(at)), vec2i(0), vec2i(ACROSS - 2, ALONG - 2)));
  var t = at - vec2f(low);
  let outside = t.x < 0.;
  if (outside) { t.x /= 4.; }
  let first = (own * ACROSS + low.x) * ALONG + low.y;
  let second = first + select(1u, 4u, outside) * ALONG;
  let one = mix(grids[first], grids[first + 1u], t.y);
  let other = mix(grids[second], grids[second + 1u], t.y);
  let out = mix(one, other, t.x);
  return vec4f(out.xyz, select(out.w, one.w, outside || t.x > 1.));
}

/** The way from the strand before a point of a grid to the one after it. */
fn besideOf(points: ptr<storage, array<vec4f>, read>, own: u32, i: u32, j: u32) -> vec3f {
  let first = own * POINTS + j;
  return points[first + min(i + 1u, ACROSS - 1) * ALONG].xyz - points[first + (max(i, 1u) - 1u) * ALONG].xyz;
}
/** Which way the surface looks at a point of a grid. */
fn facing(points: ptr<storage, array<vec4f>, read>, own: u32, i: u32, j: u32) -> vec3f {
  let strand = own * POINTS + i * ALONG;
  let along = points[strand + min(j + 1u, ALONG - 1)].xyz - points[strand + max(j, 1u) - 1u].xyz;
  return normalize(cross(besideOf(points, own, i, j), along) + 1e-5);
}

/** Folds the sheets a little: long swells that run up them with the water. */
@compute @workgroup_size(ALONG) fn foldSheets(@builtin(global_invocation_id) id: vec3u) {
  let own = id.y + id.z * MOST_WAVES;
  let fan = fans[own];
  let first = own * POINTS;
  let i = id.x / ALONG;
  let j = id.x % ALONG;
  let flat = flats[first + id.x];
  let a = f32(i) / (ACROSS - 1);
  let v = f32(j) / (ALONG - 1);
  // Towards the crest they gather round one of the outer ones.
  let lead = flats[first + ((ACROSS - 1) / 5) * ALONG + j].xyz;
  let here = mix(lead, flat.xyz, mix(1., fan.gathered, smoothstep(.40, .97, v)));
  let seed = u32(fan.seed) * 7u;
  let runs = v * flat.w - fan.flow;
  let fold = noise(vec2f(a * 4.5 + .0012 * runs, runs / 420.), seed) +
      .45 * noise(vec2f(a * 11. + .002 * runs, runs / 260.), seed + 1u);
  let much = flat.w * .022 * smoothstep(.02, .3, v) * (1. - .6 * smoothstep(.7, 1., v));
  // Where the sea lies flat it swells.
  let swell = noise(vec2f(a * 1.3 + .0011 * runs, runs / 330.), seed + 2u) +
      .5 * noise(vec2f(a * 2.4, runs / 170.), seed + 3u);
  let lifts = vec3f(0., 0., fan.swells * swell * smoothstep(0., .2, v) * (1. - smoothstep(.8, 1., v)));
  // Its edges are never smooth: they swing out and in as the water runs along them, each in its own way. The crest is
  // calm, or its claws would twitch.
  let edge = pow(abs(2. * a - 1.), 3.);
  let side = select(9., 0., a < .5);
  let beside = besideOf(&flats, own, i, j);
  let wide = length(beside) * (ACROSS - 1) / 2.;
  let swings = .075 * noise(vec2f(runs / 175., side), seed + 5u) + .045 * noise(vec2f(runs / 74., side), seed + 6u) +
      .018 * noise(vec2f(runs / 31., side), seed + 7u);
  let strays = beside / max(length(beside), 1e-3) * min(wide, 420.) * swings * edge * smoothstep(.05, .30, v) *
      (1. - .85 * smoothstep(.66, .90, v));
  outGrids[first + id.x] = vec4f(here + facing(&flats, own, i, j) * fold * much + lifts + strays, flat.w);
}
