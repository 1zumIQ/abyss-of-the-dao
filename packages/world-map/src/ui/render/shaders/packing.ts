import { BLOCK, type Packing, type Way } from '../packing';
import { WHOLE } from './whole';

/**
 * Ways to write four by four pixels as one block that graphics cards read directly, worked out on the card itself.
 * `colours` puts them into sixteen bytes: a block holds two of them, and for each pixel in how many steps it lies between
 * the two. The colours of a painting nearly lie on such a line, but it has no room for what is transparent. `channel` does the
 * same with a single number for each pixel, more exactly and in eight bytes.
 */
const PIXELS = `
/** A pixel of a block. Beyond the picture its last row and column go on. */
fn pixelOf(block: vec2i, index: i32) -> vec4f { return textureLoad(plain, min(block * 4 + vec2i(index & 3, index >> 2), vec2i(textureDimensions(plain)) - 1), 0); }
/** Writes three bits into a block, which may reach over from one of its words into the next. */
fn put(words: ptr<function, vec4u>, at: u32, bits: u32) {
  let word = at >> 5u; let from_ = at & 31u;
  (*words)[word] |= bits << from_;
  if (from_ > 29u) { (*words)[word + 1u] |= bits >> (32u - from_); }
}
`;

const LINE = `
/** The two ends of the line, in the 255 steps of a colour, and how far along it each pixel lies. */
struct Line { start: vec3f, end: vec3f, places: array<f32, 16> }

fn lineOf(block: vec2i) -> Line {
  var colors: array<vec3f, 16>; var mean = vec3f(0.);
  for (var i = 0; i < 16; i++) { colors[i] = pixelOf(block, i).rgb * 255.; mean += colors[i] / 16.; }
  // How the colours spread around their mean, and by repeated turning the way in which they do so most.
  var red = vec3f(0.); var green = vec3f(0.); var blue = vec3f(0.);
  for (var i = 0; i < 16; i++) { let off = colors[i] - mean; red += off * off.r; green += off * off.g; blue += off * off.b; }
  var way = red;
  if (green.g > way.r) { way = green; }
  if (blue.b > max(red.r, green.g)) { way = blue; }
  for (var i = 0; i < 4; i++) { way = way / max(length(way), .001); way = red * way.r + green * way.g + blue * way.b; }
  way = way / max(length(way), .001);
  var low = 0.; var high = 0.;
  for (var i = 0; i < 16; i++) { let along = dot(colors[i] - mean, way); low = min(low, along); high = max(high, along); }

  var start = mean + way * low; var end = mean + way * high;
  var best: Line; var least = 1e9;
  for (var turn = 0; turn < 3; turn++) {
    // Only what a block can hold counts. From where the pixels then lie follow better ends.
    var line = Line(held(start), held(end), array<f32, 16>());
    let along = line.end - line.start;
    var missed = 0.; var shares = vec3f(0.); var starts = vec3f(0.); var ends = vec3f(0.);
    for (var i = 0; i < 16; i++) {
      let place = round(clamp(dot(colors[i] - line.start, along) / max(dot(along, along), 1.), 0., 1.) * STEPS); let share = place / STEPS;
      let miss = line.start + along * share - colors[i];
      line.places[i] = place; missed += dot(miss, miss);
      shares += vec3f((1. - share) * (1. - share), (1. - share) * share, share * share); starts += colors[i] * (1. - share); ends += colors[i] * share;
    }
    if (missed < least) {
      least = missed;
      // Copy fields separately. A whole Line assignment can zero ASTC endpoints and weights on Immortalis-G925 (#1545).
      best.start = line.start;
      best.end = line.end;
      best.places = line.places;
    }
    let whole = shares.x * shares.z - shares.y * shares.y;
    if (whole < .01) { break; }
    start = (starts * shares.z - ends * shares.y) / whole; end = (ends * shares.x - starts * shares.y) / whole;
  }
  return best;
}
`;
const COLOURS = `
fn blockOf(block: vec2i, channel: u32) -> vec4u {
  let line = lineOf(block); let turns = turned(line);
  var places: array<u32, 16>;
  for (var i = 0; i < 16; i++) { places[i] = u32(select(line.places[i], STEPS - line.places[i], turns)); }
  return written(vec3u(select(line.start, line.end, turns)), vec3u(select(line.end, line.start, turns)), &places);
}
`;

const WAYS: Readonly<Record<Way, string>> = {
  /** Mode 6: seven bits of each colour and one more that the three share, and sixteen places. The first pixel lies in the nearer half. */
  bc7: `
const STEPS = 15.;
fn held(end: vec3f) -> vec3f {
  let even = clamp(round(end * .5), vec3f(0.), vec3f(127.)) * 2.; let odd = clamp(round(end * .5 - .5), vec3f(0.), vec3f(127.)) * 2. + 1.;
  return select(odd, even, distance(even, end) <= distance(odd, end));
}
fn turned(line: Line) -> bool { return line.places[0] > 7.; }
fn written(start: vec3u, end: vec3u, places: ptr<function, array<u32, 16>>) -> vec4u {
  let a = start >> vec3u(1u); let b = end >> vec3u(1u);
  var words = vec4u(64u | (a.r << 7u) | (b.r << 14u) | (a.g << 21u) | (b.g << 28u), (b.g >> 4u) | (a.b << 3u) | (b.b << 10u) | (0x3fffu << 17u) | (start.r << 31u), (end.r & 1u) | ((*places)[0] << 1u), 0u);
  for (var i = 1u; i < 16u; i++) { words[2u + (i >> 3u)] |= (*places)[i] << (4u * (i & 7u)); }
  return words;
}
${LINE}${COLOURS}`,
  /** Eight bits of each colour and eight places, which are written from the other end of the block. The brighter end is the second. */
  astc: `
const STEPS = 7.;
fn held(end: vec3f) -> vec3f { return clamp(round(end), vec3f(0.), vec3f(255.)); }
fn turned(line: Line) -> bool { return dot(line.end - line.start, vec3f(1.)) < 0.; }
fn written(start: vec3u, end: vec3u, places: ptr<function, array<u32, 16>>) -> vec4u {
  var words = vec4u(0x10053u | (start.r << 17u) | (end.r << 25u), (end.r >> 7u) | (start.g << 1u) | (end.g << 9u) | (start.b << 17u) | (end.b << 25u), end.b >> 7u, 0u);
  for (var i = 0u; i < 16u; i++) { let place = (*places)[i]; put(&words, 125u - 3u * i, ((place & 1u) << 2u) | (place & 2u) | (place >> 2u)); }
  return words;
}
${LINE}${COLOURS}`,
  /** The largest and the smallest number, and eight places from the one to the other. */
  bc4: `
fn blockOf(block: vec2i, channel: u32) -> vec4u {
  var own: array<f32, 16>; var high = 0.; var low = 255.;
  for (var i = 0; i < 16; i++) { own[i] = round(pixelOf(block, i)[channel] * 255.); high = max(high, own[i]); low = min(low, own[i]); }
  var words = vec4u(u32(high) | (u32(low) << 8u), 0u, 0u, 0u);
  // The two ends come first in the count of the places.
  for (var i = 0u; i < 16u; i++) { let place = u32(round((high - own[i]) / max(high - low, 1.) * 7.)); put(&words, 16u + 3u * i, select(select(place + 1u, 1u, place == 7u), 0u, place == 0u)); }
  return words;
}`,
  /** A middle, a factor, and one of sixteen rows of four steps to either side. The block is written from its end, column by column. */
  eac: `
const ROWS = array(vec4f(3., 6., 9., 15.), vec4f(3., 7., 10., 13.), vec4f(2., 5., 8., 13.), vec4f(2., 4., 6., 13.), vec4f(3., 6., 8., 12.), vec4f(3., 7., 9., 11.), vec4f(4., 7., 8., 11.), vec4f(3., 5., 8., 11.),
  vec4f(2., 6., 8., 10.), vec4f(2., 5., 8., 10.), vec4f(2., 4., 8., 10.), vec4f(2., 5., 7., 10.), vec4f(3., 4., 7., 10.), vec4f(1., 2., 3., 10.), vec4f(4., 6., 8., 9.), vec4f(3., 5., 7., 9.));
/** Which of its steps comes closest to a number, counted in the factor from the middle: three below or above another belong to its sides. The last is how far off it is. */
fn stepOf(row: vec4f, off: f32) -> vec2f {
  let below = off < -.5; let far = select(off + 1., -off, below);
  let place = dot(step((row.xyz + row.yzw) * .5, vec3f(far)), vec3f(1.));
  return vec2f(place + select(4., 0., below), abs(row[u32(place)] - far));
}
fn blockOf(block: vec2i, channel: u32) -> vec4u {
  // It counts to 2047, in eighths of the middle.
  var own: array<f32, 16>; var high = 0.; var low = 2047.;
  for (var i = 0; i < 16; i++) { own[i] = pixelOf(block, i)[channel] * 2047.; high = max(high, own[i]); low = min(low, own[i]); }
  var least = 1e9; var best = vec4f(0.);
  for (var i = 0; i < 16; i++) {
    let factor = clamp(round((high - low) / (16. * ROWS[i].w - 8.)), 0., 15.); let unit = max(8. * factor, 1.);
    let middle = clamp(round(((high + low + unit) * .5 - 4.) / 8.), 0., 255.);
    var missed = 0.;
    for (var j = 0; j < 16; j++) { let miss = stepOf(ROWS[i], (own[j] - middle * 8. - 4.) / unit).y * unit; missed += miss * miss; }
    if (missed < least) { least = missed; best = vec4f(middle, factor, f32(i), unit); }
  }
  var words = vec4u(0u);
  for (var i = 0u; i < 16u; i++) { put(&words, 45u - 3u * i, u32(stepOf(ROWS[u32(best.z)], (own[(i & 3u) * 4u + (i >> 2u)] - best.x * 8. - 4.) / best.w).x)); }
  words.y |= (u32(best.x) << 24u) | (u32(best.y) << 20u) | (u32(best.z) << 16u);
  let turned = words.yx; let swapped = ((turned & vec2u(0xff00ffu)) << vec2u(8u)) | ((turned >> vec2u(8u)) & vec2u(0xff00ffu));
  return vec4u((swapped << vec2u(16u)) | (swapped >> vec2u(16u)), 0u, 0u);
}`,
};

/** Works out a block of the picture `plain`, for one of its channels where the way takes only one. */
export const packingOf = (way: Way) => PIXELS + WAYS[way];

/** Pixels in a row of what the shaders below draw, which hold sixteen bytes each. */
export const BLOCKS_ROW = 1024;
const DRAWN = `
@group(1) @binding(0) var plain: texture_2d<f32>;
${WHOLE}
`;
/** The same as a drawing, for WebGL, which has no compute shaders: all blocks follow one another row by row, as a graphics card takes them up. */
export const drawnPacking = ({ way, bytes, channels }: Packing) => `
${DRAWN}
${packingOf(way)}
fn blockAt(place: u32) -> vec4u {
  let across = (textureDimensions(plain).x + ${BLOCK - 1}u) / ${BLOCK}u; let row = across * ${channels}u; let along = place % row;
  return blockOf(vec2i(vec2u(along % across, place / row)), along / across);
}
@fragment fn fragment(@builtin(position) position: vec4f) -> @location(0) vec4u {
  let place = u32(position.y) * ${BLOCKS_ROW}u + u32(position.x);
  return ${bytes === 16 ? 'blockAt(place)' : 'vec4u(blockAt(place * 2u).xy, blockAt(place * 2u + 1u).xy)'};
}
`;
/** The channels of a picture side by side, where the graphics card reads nothing that is packed. */
export const BESIDE = `
${DRAWN}
@fragment fn fragment(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let at = vec2u(position.xy); let across = textureDimensions(plain).x;
  return vec4f(textureLoad(plain, vec2u(at.x % across, at.y), 0)[at.x / across], 0., 0., 1.);
}
`;
