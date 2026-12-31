// What all shaders of the water are told, and what they share. `forms.ts` writes the structs down, field after field.
// Constants in capitals that are not found here come from `sizes.ts`.

struct Scene {
  /** Of the picture, in pixels, and how many of those make a map unit. */
  size: vec2f,
  scale: f32,
  /** Seconds after the press. */
  time: f32,
  /** The middle of the ground on which the film lies, in map units from where the Kun crosses the water: east, and up
   * the picture. And its width and height. */
  ground: vec4f,
  /** Pictures a second. */
  pace: f32,
  /** How far the water has climbed up on the Kun where that goes through the sea: 1 is all over it. */
  clings: f32,
  /** Where the Kun goes through the sea: how far to the east of where it crosses that, half as wide as it is there, and how
   * far it reaches towards the viewer. It is 0 wide while it does not. And how far to its sides the water still lies before it. */
  waist: vec4f,
}
@group(0) @binding(0) var<uniform> scene: Scene;
/** How near the land of the map is to the viewer, and very little where there is none. */
@group(0) @binding(2) var coast: texture_2d<f32>;

const PI = 3.14159265;

/** Where a point of the water is seen: to the east, and up the picture. */
fn seen(at: vec3f) -> vec2f { return vec2f(at.x, TILT * at.y + RISE * at.z); }
/** How near it is to the viewer. */
fn nearness(at: vec3f) -> f32 { return TILT * at.z - RISE * at.y; }
fn pixelOf(at: vec3f) -> vec2f {
  return scene.size / 2. + (seen(at) - scene.ground.xy) * vec2f(1., -1.) * scene.scale;
}
/** What is seen at a pixel: to the east, and up the picture. */
fn seenAt(pixel: vec2u) -> vec2f {
  return (vec2f(pixel) + .5 - scene.size / 2.) / scene.scale * vec2f(1., -1.) + scene.ground.xy;
}
/** So many map units lie between the nearest and the farthest that is told apart. */
const DEEP = 8000.;
fn depthOf(near: f32) -> f32 { return clamp(.5 - near / DEEP, 0., 1.); }
fn clipOf(pixel: vec2f, near: f32) -> vec4f {
  let at = pixel / scene.size * 2. - 1.;
  return vec4f(at.x, -at.y, depthOf(near), 1.);
}

/** How much sea there is at a spot of the picture, and how much of what is so near is seen before the land. */
fn openAt(at: vec2f, near: f32) -> vec2f {
  let size = vec2f(textureDimensions(coast));
  let place = ((at - scene.ground.xy) / scene.ground.zw * vec2f(1., -1.) + .5) * size - .5;
  let low = vec2i(floor(place));
  let t = place - vec2f(low);
  var open = vec2f(0.);
  for (var k = 0; k < 4; k += 1) {
    let corner = vec2i(k & 1, k >> 1);
    let land = textureLoad(coast, clamp(low + corner, vec2i(0), vec2i(size) - 1), 0).r;
    let share = mix(1. - t, t, vec2f(corner));
    open += share.x * share.y * vec2f(select(0., 1., land < -1e8), step(land, near));
  }
  return open;
}
/** How much of what is so near to the viewer is seen at a pixel. The land of the map hides what is behind it, and there
 * is no water on it, unless a crest reaches out over it. */
fn seenBefore(pixel: vec2u, near: f32) -> f32 {
  let at = seenAt(pixel);
  let high = RISE * at.y + TILT * near;
  let north = TILT * at.y - RISE * near;
  let below = openAt(vec2f(at.x, TILT * north), 0.).x;
  return openAt(at, near).y * max(below, smoothstep(50., 130., high));
}

// ---- Chance

/** Always the same four numbers from 0 to 1 for the same four. */
fn lotsOf(which: vec4i) -> vec4f {
  var v = bitcast<vec4u>(which) * 1664525u + 1013904223u;
  v += v.yzxy * v.wxyz;
  v ^= v >> vec4u(16u);
  v += v.yzxy * v.wxyz;
  return vec4f(v >> vec4u(8u)) / 16777216.;
}
/** After so many cells everything that goes along the water begins anew, for on the sea it runs round in rings, and after so
 * many what goes across it, for that does where it runs down into a pit. 0 is never. */
var<private> lap: i32 = 0;
var<private> lapAcross: i32 = 0;
fn inLaps(cell: vec2i) -> vec2i {
  let laps = vec2i(lapAcross, lap);
  return select(cell, ((cell % max(laps, vec2i(1))) + laps) % max(laps, vec2i(1)), laps > vec2i(0));
}
/** The way that belongs to a corner of a cell alone. */
fn wayAt(cell: vec3i, seed: u32) -> vec3f {
  return lotsOf(vec4i(inLaps(cell.xy), cell.z, i32(seed))).xyz * 2. - 1.;
}
/** Smooth waves from about -1 to 1 with cells of size 1, and how steeply they rise along each of the three ways. The
 * third number may be time, and then they change. */
fn wavesOf(at: vec3f, seed: u32) -> vec4f {
  let cell = vec3i(floor(at));
  let f = at - vec3f(cell);
  let t = f * f * f * (f * (f * 6. - 15.) + 10.);
  let dt = 30. * f * f * (f * (f - 2.) + 1.);
  // How each corner rises, and how high it is here by that.
  let ga = wayAt(cell, seed);
  let gb = wayAt(cell + vec3i(1, 0, 0), seed);
  let gc = wayAt(cell + vec3i(0, 1, 0), seed);
  let gd = wayAt(cell + vec3i(1, 1, 0), seed);
  let ge = wayAt(cell + vec3i(0, 0, 1), seed);
  let gf = wayAt(cell + vec3i(1, 0, 1), seed);
  let gg = wayAt(cell + vec3i(0, 1, 1), seed);
  let gh = wayAt(cell + vec3i(1, 1, 1), seed);
  let a = dot(ga, f);
  let b = dot(gb, f - vec3f(1., 0., 0.));
  let c = dot(gc, f - vec3f(0., 1., 0.));
  let d = dot(gd, f - vec3f(1., 1., 0.));
  let e = dot(ge, f - vec3f(0., 0., 1.));
  let g = dot(gf, f - vec3f(1., 0., 1.));
  let h = dot(gg, f - vec3f(0., 1., 1.));
  let i = dot(gh, f - vec3f(1., 1., 1.));
  // Between the corners all that is mixed, along one way after the other.
  let xy = a - b - c + d;
  let yz = a - c - e + h;
  let zx = a - b - e + g;
  let xyz = -a + b + c - d + e - g - h + i;
  let value = a + t.x * (b - a) + t.y * (c - a) + t.z * (e - a) + t.x * t.y * xy + t.y * t.z * yz + t.z * t.x * zx + t.x * t.y * t.z * xyz;
  let steep = ga + t.x * (gb - ga) + t.y * (gc - ga) + t.z * (ge - ga) + t.x * t.y * (ga - gb - gc + gd) + t.y * t.z * (ga - gc - ge + gg) +
      t.z * t.x * (ga - gb - ge + gf) + t.x * t.y * t.z * (-ga + gb + gc - gd + ge - gf - gg + gh) +
      dt * (vec3f(b, c, e) - a + t.yzx * vec3f(xy, yz, zx) + t.zxy * vec3f(zx, xy, yz) + t.yzx * t.zxy * xyz);
  return 1.35 * vec4f(value, steep);
}
fn waves(at: vec3f, seed: u32) -> f32 { return wavesOf(at, seed).x; }

// ---- Colour

/** The colours of the water in the two painted designs, from the darkest to the lightest, as blue and as green as they
 * are found there. */
const TONES = 15;
const FIRST_TONE = .030;
const TONE_STEP = .0662;
const BLUE = array<vec3f, TONES>(
  vec3f(.013, .058, .128), vec3f(.034, .113, .218), vec3f(.055, .170, .302), vec3f(.095, .247, .399),
  vec3f(.139, .317, .480), vec3f(.197, .388, .553), vec3f(.257, .454, .618), vec3f(.330, .521, .674),
  vec3f(.407, .586, .724), vec3f(.494, .648, .765), vec3f(.587, .710, .805), vec3f(.668, .768, .842),
  vec3f(.747, .827, .884), vec3f(.827, .888, .932), vec3f(.925, .958, .975),
);
const GREEN = array<vec3f, TONES>(
  vec3f(.013, .066, .128), vec3f(.034, .128, .222), vec3f(.053, .200, .330), vec3f(.079, .268, .416),
  vec3f(.116, .337, .493), vec3f(.162, .405, .560), vec3f(.223, .473, .620), vec3f(.289, .538, .675),
  vec3f(.363, .601, .725), vec3f(.451, .663, .767), vec3f(.541, .722, .809), vec3f(.644, .782, .846),
  vec3f(.738, .836, .879), vec3f(.824, .896, .923), vec3f(.925, .965, .970),
);
/** A colour of the water. `tone` is how light it is, `hue` from -1 for blue to 1 for green. */
fn colourOf(tone: f32, hue: f32) -> vec3f {
  let at = clamp((tone - FIRST_TONE) / TONE_STEP, 0., f32(TONES) - 1.001);
  let low = i32(at);
  let blue = mix(BLUE[low], BLUE[low + 1], at - f32(low));
  let green = mix(GREEN[low], GREEN[low + 1], at - f32(low));
  return max(mix(blue, green, .5 + .5 * clamp(hue, -2.6, 2.6)), vec3f(0.));
}
