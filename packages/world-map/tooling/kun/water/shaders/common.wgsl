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
}

/** A sheet of water: strands that run from the sea to a crest, which rolls over. */
struct Fan {
  /** Four points through which its outermost strand goes: east, north and up, and the bearing from `ring`. */
  outer: array<vec4f, 4>,
  /** And its innermost one. */
  inner: array<vec4f, 4>,
  /** The bearing in which the crest rolls, how far, how wide the roll is, and how much it tightens. */
  rolls: f32,
  over: f32,
  radius: f32,
  tightens: f32,
  /** How far the strands between bulge, how ragged the crest is, how much farther the outer ones roll, and how high the
   * water swells. */
  bulge: f32,
  ragged: f32,
  beak: f32,
  swells: f32,
  /** How far the water has run along its strands, a number of its own, how solid it is, and how light. */
  flow: f32,
  seed: f32,
  solid: f32,
  light: f32,
  /** From which part of a strand it is foam, how many heads ride on that, and the size and the number of its claws. */
  foam: f32,
  heads: f32,
  claw: f32,
  claws: f32,
  /** The middle of the ring round which its strands stand, if `stands` is 1. If it is 2 each of them rolls its own way
   * outwards. If `frays` is 1 they fray at their ends as at the foot. */
  ring: vec2f,
  stands: f32,
  frays: f32,
  /** How far up the outermost and the innermost strands are lost in the water beside them, how far apart they still are
   * at the crest, and how dark their foot is. */
  merges: vec2f,
  gathered: f32,
  sinks: f32,
  /** How wide the light on its back is as a share of its strands, how much of its body is seen, how many of its
   * strokes, and how blue (-1) or green (1) it is. */
  lit: f32,
  body: f32,
  strokes: f32,
  hue: f32,
  /** How strong its veils are, and how it fades at the foot. */
  ridge: f32,
  fades: f32,
}

@group(0) @binding(0) var<uniform> scene: Scene;
/** The waves of this moment. After MOST_WAVES come the same half a picture earlier, and then half a picture later. */
@group(0) @binding(1) var<storage, read> fans: array<Fan>;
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

fn scrambled(number: u32) -> u32 {
  var x = (number ^ 61u) ^ (number >> 16u);
  x *= 9u;
  x ^= x >> 4u;
  x *= 0x27d4eb2du;
  return x ^ (x >> 15u);
}
/** Always the same number from 0 to 1 for the same three. */
fn chance(a: u32, b: u32, c: u32) -> f32 {
  return f32(scrambled(a + scrambled(b + scrambled(c + 1013904223u)) * 1664525u) & 0xffffffu) / 16777216.;
}
fn chanceIn(cell: vec2i, seed: u32) -> f32 { return chance(u32(cell.x + 32768), u32(cell.y + 32768), seed); }
/** Smooth noise from -1 to 1 with cells of size 1. */
fn noise(at: vec2f, seed: u32) -> f32 {
  let cell = vec2i(floor(at));
  let within = at - vec2f(cell);
  let t = within * within * within * (within * (within * 6. - 15.) + 10.);
  let a = chanceIn(cell, seed);
  let b = chanceIn(cell + vec2i(1, 0), seed);
  let c = chanceIn(cell + vec2i(0, 1), seed);
  let d = chanceIn(cell + vec2i(1, 1), seed);
  return mix(mix(a, b, t.x), mix(c, d, t.x), t.y) * 2. - 1.;
}
/** The same while it changes: the third number is time. */
fn restless(at: vec3f, seed: u32) -> f32 {
  let low = floor(at.z);
  let share = at.z - low;
  let first = seed + u32(i32(low) + 4096) * 7919u;
  return mix(noise(at.xy, first), noise(at.xy, first + 7919u), share * share * (3. - 2. * share));
}
fn clouds(at: vec2f, seed: u32) -> f32 {
  return .57 * noise(at, seed) + .29 * noise(at * 2.03 + 11.3, seed + 1u) + .14 * noise(at * 4.1 + 5.7, seed + 2u);
}

/** The colours of the water in the reference paintings, from the darkest to the lightest, each as blue and as green as
 * it is found there. */
const TONES = 15;
const BLUE = array<vec3f, TONES>(
  vec3f(.012, .062, .140), vec3f(.027, .124, .249), vec3f(.052, .170, .307), vec3f(.092, .240, .387),
  vec3f(.137, .308, .459), vec3f(.199, .376, .516), vec3f(.274, .447, .571), vec3f(.354, .515, .621),
  vec3f(.442, .579, .662), vec3f(.540, .644, .701), vec3f(.639, .707, .740), vec3f(.727, .767, .782),
  vec3f(.802, .825, .833), vec3f(.873, .886, .890), vec3f(.945, .955, .950),
);
const GREEN = array<vec3f, TONES>(
  vec3f(.012, .070, .140), vec3f(.027, .135, .236), vec3f(.053, .196, .313), vec3f(.082, .265, .393),
  vec3f(.125, .332, .464), vec3f(.176, .402, .532), vec3f(.235, .468, .588), vec3f(.303, .532, .637),
  vec3f(.376, .590, .681), vec3f(.469, .648, .721), vec3f(.564, .708, .764), vec3f(.655, .768, .811),
  vec3f(.743, .824, .850), vec3f(.833, .879, .887), vec3f(.930, .955, .950),
);
/** A colour of the water. `tone` is how light it is, `hue` from -1 for blue to 1 for green. */
fn colourOf(tone: f32, hue: f32) -> vec3f {
  let at = clamp((tone - .027) / .0662, 0., f32(TONES) - 1.001);
  let low = i32(at);
  let blue = mix(BLUE[low], BLUE[low + 1], at - f32(low));
  let green = mix(GREEN[low], GREEN[low + 1], at - f32(low));
  var out = mix(blue, green, .5 + .5 * clamp(hue, -1.4, 1.4));
  // Strokes that lie half over each other come out a little greyer than they are. And foam is cream.
  out.b *= 1. + .035 * smoothstep(.22, .42, tone) * (1. - smoothstep(.50, .64, tone)) - .03 * smoothstep(.6, .8, tone);
  return out;
}
