import { strokeTable } from '../../art/login-type';
import { FOCAL, LOGIN_TIME } from '../../life/login';
import { DITHER, float, OVER, vector } from './numbers';
import { WHOLE } from './scene';
import type { Stages } from './source';

/** The white in which all of it takes place. */
export const SILK = 'const SILK = vec3f(.957, .974, .988);';
/** Lengths are shares of the shorter side of the canvas, counted from its middle, so that a phone held upright shows the same picture. */
export const SPACE = `
${SILK}
fn short() -> f32 { return min(frame.pixels.x, frame.pixels.y); }
fn spotOf(at: vec2f) -> vec2f { return (at - .5) * frame.pixels / short(); }
/** Where such a spot lies on the canvas, in pixels. */
fn pixelsOf(spot: vec2f) -> vec2f { return spot * short() + .5 * frame.pixels; }
fn own(n: f32) -> f32 { return fract(sin(n * 127.1 + 11.7) * 43758.5453); }
/** How much of a pixel lies within an edge from which its middle is so many pixels away, negative inside. */
fn within(away: f32) -> f32 { return clamp(.5 - away, 0., 1.); }
`;

/**
 * That white, and the level line of light into which the login folds. The world is woven from there, so what comes before the login and after it takes both from here. 'p' is a spot from the middle.
 */
export const BARE = `
/** Bare silk in the light, a little greyer towards the corners. */
fn bareSilk(at: vec2f, p: vec2f) -> vec3f { let corner = at - .5; return SILK * (1. - .16 * dot(corner, corner) - .05 * smoothstep(.1, 1.1, length(p))); }
/** With so much of the line on it. */
fn lined(c: vec3f, p: vec2f, line: f32) -> vec3f {
  let level = abs(p.y) * short() / frame.ratio;
  let light = line * (exp(-level * level / 5.) + .34 * exp(-level * level / 900.)) * smoothstep(1., .3, abs(p.x) / (.2 + 1.4 * line));
  return mix(mix(c, vec3f(.30, .67, .93), .62 * light), vec3f(1.), line * exp(-level * level / 1.2));
}
`;

/**
 * The white void. It is a little greyer towards the corners, and pale strokes run out from the middle, faster and longer the faster the reader flies. In the end one level line of light is left.
 */
const VOID = `
${SPACE}
${BARE}
${DITHER}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = spotOf(in.at) - vec2f(its.aside, 0.); let far = length(p); let turn = atan2(p.y, p.x) / 6.2831853;
  var c = bareSilk(in.at, p);
  // The same strokes in two depths. Their pattern closes round the circle, as all noise repeats after a whole turn.
  let deep = log(max(far, .004));
  let near = textureSampleLevel(grainMap, tiled, vec2f(turn * 3., deep * .035 - its.gone * .0009), 0.).r;
  let fine = textureSampleLevel(grainMap, tiled, vec2f(turn * 11. + .37, deep * .02 - its.gone * .0004), 0.).g;
  let strokes = (smoothstep(.56, .72, near) * .6 + smoothstep(.6, .7, fine) * .5) * smoothstep(.02, .34, far);
  c -= vec3f(.038, .024, .012) * strokes * its.pace;
  return vec4f(dithered(lined(c, p, its.line), in.at * frame.pixels), 1.);
}`;

/** Main tone, shaded side and lit end of cyan, blue, yellow, red, violet and silver. The red keeps just enough of the other two colours not to count as saturated, which flashes far more harmfully than any other. Silver is as bright as the void with its pale strokes: it is seen by its edges alone, and may pass as often as it likes. */
export const HUES = [
  [[.13, .71, .92], [.05, .56, .80], [.62, .90, .98]], [[.10, .39, .86], [.06, .27, .70], [.50, .70, .98]],
  [[.99, .80, .20], [.93, .67, .08], [1., .93, .62]], [[.95, .425, .355], [.83, .345, .30], [1., .76, .70]],
  [[.51, .34, .88], [.38, .22, .73], [.78, .69, .98]], [[.915, .935, .95], [.88, .905, .926], [.93, .948, .96]],
] as const;

/**
 * A bar with round ends, seen by somebody who flies along beside it. Both ends are circles on a line through the middle of the picture, and its two sides are the lines through that which touch them.
 * Only the part that shows is drawn, from the far end up to beyond the corners.
 */
const BARS = `
${SPACE}
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f,
  @location(1) @interpolate(flat) ends: vec4f, @location(2) @interpolate(flat) path: vec4f, @location(3) @interpolate(flat) look: vec4f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) path: vec4f, @location(2) span: vec4f) -> Between {
  let since = its.since - ${float(LOGIN_TIME.dives)};
  // First it is a dot. Then its far end stays behind, and it becomes as long as it is.
  let born = smoothstep(0., .14, since + .1 - .16 * own(path.w));
  let stretched = smoothstep(.02, .46, since - .1 * own(path.w + 3.));
  let near = span.x - its.gone; let far = near + (span.y - span.x) * stretched;
  let away = path.y * ${float(FOCAL)}; let wide = sin(path.z);
  // Beyond the corners nobody sees it any more.
  let first = away / max(near, away / 2.6); let last = away / max(far, .01);
  let a = vec2f(first, first * wide * born); let b = vec2f(last, last * wide * born);
  let pixel = 2. / short();
  let along = mix(b.x - b.y - pixel, a.x + a.y + pixel, corner.x);
  let half_ = mix(b.y + pixel, (a.x + a.y) * tan(path.z) + pixel, corner.x);
  let at = vec2f(along, (corner.y * 2. - 1.) * half_);
  let way = vec2f(cos(path.x), sin(path.x));
  var spot = way * at.x + vec2f(-way.y, way.x) * at.y;
  spot.x += its.aside;
  if (far <= away / 2.6 || born <= 0.) { spot = vec2f(9.); }
  return Between(clip(pixelsOf(spot)), at, vec4f(a, b), path, vec4f(span.zw, near, away));
}`;
const BAR = `
const HUES = array(${HUES.flat().map((tone) => vector(...tone)).join(', ')});
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let s = in.at.x; let aside = abs(in.at.y); let sine = sin(in.path.z); let cosine = cos(in.path.z);
  let a = in.ends.xy; let b = in.ends.zw; let front = distance(in.at, vec2f(a.x, 0.)) - a.y;
  var edge = aside * cosine - s * sine;
  if (s < b.x * cosine * cosine) { edge = distance(in.at, vec2f(b.x, 0.)) - b.y; }
  if (s > a.x * cosine * cosine) { edge = front; }
  // What is thinner than a pixel is drawn as wide as one, and shows less instead. Otherwise it would break into dots.
  let half_ = s * sine; let least = .62 / short();
  let cover = within((edge - max(0., least - half_)) * short()) * min(1., half_ / least);
  if (cover <= 0.) { discard; }
  let hue = i32(in.look.x + .5) * 3;
  // It has two sides that meet in one edge, and both end where it does.
  let slope = max(s * tan(in.path.z), .00001);
  let shaded = within((in.look.y * slope - in.at.y) * short());
  var c = mix(HUES[hue], HUES[hue + 1], shaded);
  // How far away it is where a pixel sees it, and which stretch of it that is. The stretches differ by a trace of tone, and one sees by them how fast it goes.
  let depth = in.look.w / max(s, .002); let own_ = depth - in.look.z;
  let long = 2.6 + 3. * own(in.path.w + 5.); let piece = floor(own_ / long);
  let clear = smoothstep(.0035, .009, slope) * (1. - smoothstep(.12, .5, depth * depth / in.look.w / short() / long));
  // The brighter a hue is, the less its stretches may differ, or each of them would count as a flash.
  let tread = .012 / max(.14, dot(c * c, vec3f(.213, .715, .072)));
  c *= 1. + clear * tread * 2. * ((piece - 2. * floor(piece / 2.)) - .5);
  // The end that comes towards us catches the light.
  if (in.look.z > in.look.w / 2.4) { c = mix(c, HUES[hue + 2], within(front * short())); }
  // Farther away it fades into the white, and in the end the white comes to us.
  c = mix(SILK, c, exp(-depth / 62.));
  let left = smoothstep(its.cleared - .16, its.cleared + .05, length(in.at));
  return vec4f(c, 1.) * cover * left;
}`;

/**
 * Deep, middle, light and pale, then the two foreign colours. The second row is what they turn to once a sense has been found in order. **Middle, light and both foreign ones are equally bright** and differ
 * in their hue alone: rings in them can turn, grow and give way to each other as fast as they like, and nothing flashes. Deep and pale are for what stays in its place, or is too thin to matter.
 */
export const TONES = [
  [[.045, .43, .79], [.215, .665, .925], [.375, .725, .94], [.74, .895, .98], [.635, .605, .93], [.655, .725, .56]],
  [[.045, .57, .29], [.225, .735, .42], [.38, .785, .50], [.79, .955, .83], [.32, .74, .66], [.60, .755, .36]],
] as const;

/** A disc of rings that turn against each other and come to rest. */
const DISCS = `
${SPACE}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) place: vec4f, @location(2) @interpolate(flat) state: vec4f, @location(3) @interpolate(flat) more: vec3f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) place: vec4f, @location(2) state: vec4f, @location(3) more: vec3f) -> Between {
  // A little more than the disc, for the shadow under it. The heart that lies over it alone has none.
  let at = (corner * 2. - 1.) * select(1.16, state.z * 1.02, more.z > 0.);
  return Between(clip(pixelsOf((place.xy + at * place.z) * vec2f(1., its.squash))), at, place, state, more);
}`;
const DISC = `
const TONES = array(${TONES.flat().map((tone) => vector(...tone)).join(', ')});
${OVER}
/** Pixels to a radius of the disc, and how much of its rings has opened as far out as this pixel. */
var<private> fine: f32; var<private> shown: f32;
fn tone(which: i32, green: f32) -> vec3f { return mix(TONES[which], TONES[which + 6], green); }
/** A ring between two radii, as far as it has opened. */
fn ring(r: f32, inner: f32, outer: f32) -> f32 { return shown * within((abs(r - .5 * (inner + outer)) - .5 * (outer - inner)) * fine); }
/** Pieces of a ring: so many seats round it, each of which one piece fills up to a share of its own, or not at all. */
fn pieces(r: f32, turn: f32, seats: f32, seed: f32, least: f32, most: f32, empty: f32) -> f32 {
  let spot = fract(turn / 6.2831853) * seats; let seat = floor(spot);
  if (own(seat * 7. + seed) < empty) { return 0.; }
  let filled = mix(least, most, own(seat * 3. + seed + 17.));
  return within((abs(fract(spot) - .5 * filled) - .5 * filled) * 6.2831853 / seats * r * fine);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let radius = in.place.z; let turned = in.place.w; let seed = in.state.x; let green = in.state.y; let open = in.state.z; let struck = in.state.w; let hollow = in.more.x; let heart = in.more.y;
  fine = radius * short();
  let r = length(in.at); let turn = atan2(in.at.y, in.at.x);
  shown = within((r - open) * fine);
  // Its shadow lies a little below it.
  let under = length(in.at + vec2f(0., .035)) / min(1., open); let shade = .20 * smoothstep(1.12, .93, under) * (1. - in.more.z);
  var c = vec4f(vec3f(.10, .24, .42) * shade, shade);
  // Its rings open one after the other from the middle outwards.
  let light = tone(2, green); let pale = tone(3, green); let middle = tone(1, green); let deep = tone(0, green); let violet = tone(4, green); let olive = tone(5, green);
  let white = vec3f(.985, .993, 1.);
  // The plate on which everything lies has a fine weave of its own.
  let hatch = .5 + .5 * sin((in.at.x + in.at.y) * 150.); let weave = smoothstep(260., 520., fine) * .05 * hatch;
  c = over(vec4f(mix(light, middle, .16 + weave), 1.) * within((r - min(.915, open)) * fine), c);
  c = over(vec4f(pale, 1.) * ring(r, .355, .385) * .9, c);
  c = over(vec4f(middle, 1.) * ring(r, .40, .475) * pieces(r, turn + turned + seed, 5., seed + 1., .45, .94, .12), c);
  c = over(vec4f(violet, 1.) * ring(r, .415, .505) * pieces(r, turn - turned + seed * 2., 9., seed + 2., .3, .8, .52), c);
  c = over(vec4f(white, 1.) * ring(r, .512, .519) * .75, c);
  let dots = pieces(r, turn + turned, 72., 3., .42, .43, 0.);
  c = over(vec4f(white, 1.) * ring(r, .536, .549) * dots * smoothstep(120., 260., fine) * .85, c);
  c = over(vec4f(pale, 1.) * ring(r, .565, .655) * .16, c);
  c = over(vec4f(olive, 1.) * ring(r, .575, .645) * pieces(r, turn - turned * 2. + seed * 3., 7., seed + 4., .35, .8, .6), c);
  c = over(vec4f(middle, 1.) * ring(r, .575, .645) * pieces(r, turn - turned * 2. + seed * 3., 7., seed + 9., .3, .7, .5), c);
  c = over(vec4f(deep, 1.) * ring(r, .672, .682), c);
  c = over(vec4f(middle, 1.) * ring(r, .70, .80) * pieces(r, turn + turned + seed * 5., 6., seed + 5., .5, .97, .18), c);
  c = over(vec4f(violet, 1.) * ring(r, .72, .845) * pieces(r, turn - turned + seed * 7., 8., seed + 6., .3, .78, .58), c);
  c = over(vec4f(white, 1.) * ring(r, .857, .864) * .8, c);
  // Two hoops hold it together, and heavy pieces of a third run round outside.
  c = over(vec4f(white, 1.) * ring(r, .915, .957), c);
  c = over(vec4f(olive, 1.) * ring(r, .922, .950) * pieces(r, turn - its.since * .21, 3., 7., .25, .5, .3), c);
  c = over(vec4f(deep, 1.) * ring(r, .884, .915), c);
  c = over(vec4f(deep, 1.) * ring(r, .960, 1.) * pieces(r, turn + its.since * .32, 4., 11., .45, .86, .1), c);
  // The dark middle, with the label's plate over it.
  c = over(vec4f(deep * (.94 + .06 * hatch * smoothstep(260., 520., fine)), 1.) * within((r - min(heart, open)) * fine), c);
  c = over(vec4f(pale, 1.) * ring(r, heart * .845, heart * .869) * .9, c);
  c = over(vec4f(white, 1.) * ring(r, heart * .895, heart * .904) * .5 * smoothstep(60., 200., fine), c);
  // While it changes its size it is nothing but thin pale hoops, and closes like an iris. Its white hoops and dark heart would flash if they swept over the picture.
  c *= 1. - hollow;
  let hair = .9 * frame.ratio;
  let hoops = within(abs(r - .985) * fine - 1.5 * hair) + .8 * within(abs(r - .90) * fine - .5 * hair) + .8 * within(abs(r - .66) * fine - .8 * hair) + .7 * within(abs(r - .335) * fine - .5 * hair);
  c = over(vec4f(light, 1.) * min(hoops, 1.) * hollow, c);
  // An answer runs through it as light, from the middle outwards.
  let late = (r - 1.1 * (1. - struck)) * 5.; let wave = exp(-late * late) * struck;
  return vec4f(mix(c.rgb, vec3f(c.a), .55 * wave), c.a);
}`;

/** A flat plate with round corners and a crisp rim. */
const PLATES = `
${SPACE}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) box: vec4f, @location(2) @interpolate(flat) fill: vec4f, @location(3) @interpolate(flat) rim: vec4f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) box: vec4f, @location(2) fill: vec4f, @location(3) rim: vec4f) -> Between {
  let at = (corner * 2. - 1.) * (box.zw + 2. / short());
  return Between(clip(pixelsOf(box.xy + at)), at, box, fill, rim);
}`;
const PLATE = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // The last of the rim's numbers is the radius of the corners. Its breadth is the same for all.
  let corner = min(in.rim.w, min(in.box.z, in.box.w)); let q = abs(in.at) - in.box.zw + corner;
  let edge = length(max(q, vec2f(0.))) + min(max(q.x, q.y), 0.) - corner;
  let c = mix(in.fill.rgb, in.rim.rgb, within((-edge - .0028) * short()));
  return vec4f(c, 1.) * within(edge * short()) * in.fill.a;
}`;

const { rows: STROKES, begins: BEGINS } = strokeTable();
/** The letters of the login, drawn from the strokes of \`art/login-type.ts\`. */
const LETTERS = `
${SPACE}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) spot: vec2f, @location(2) @interpolate(flat) which: vec2f, @location(3) @interpolate(flat) ink: vec4f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) where_: vec4f, @location(2) ink: vec4f) -> Between {
  let at = mix(vec2f(-.12, -.42), vec2f(.98, 1.14), corner); let spot = (where_.xy + at * where_.z) * vec2f(1., its.squash);
  return Between(clip(pixelsOf(spot)), at, spot, vec2f(where_.w, where_.z), ink);
}`;
const LETTER = `
const STROKES = array(${STROKES.map((row) => vector(...row)).join(', ')});
const BEGINS = array(${BEGINS.map(float).join(', ')});
fn strokeAway(p: vec2f, stroke: vec4f) -> f32 {
  let q = p - stroke.xy;
  if (stroke.w > -5.) { let way = stroke.zw - stroke.xy; return length(q - way * clamp(dot(q, way) / dot(way, way), 0., 1.)); }
  // A quarter of a circle about its middle way. Past its ends the lines that it joins are nearer.
  let middle = vec2f(cos(-stroke.w - 10.), sin(-stroke.w - 10.));
  if (dot(q, middle) < length(q) * .7071) { return 9.; }
  return abs(length(q) - stroke.z);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let letter = i32(in.which.x + .5); var away = 9.;
  for (var i = i32(BEGINS[letter]); i < i32(BEGINS[letter + 1]); i++) { away = min(away, strokeAway(in.at, STROKES[i])); }
  let shown = within((away - its.weight) * in.which.y * short() * mix(1., its.squash, .5)) * within((abs(in.spot.y - its.window.x) - its.window.y) * short());
  return vec4f(in.ink.rgb, 1.) * in.ink.a * shown;
}`;

/** What the page has written for the login, in one ink. Level edges may uncover it as they part. */
const LEGENDS = `
${SPACE}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) y: f32 }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = its.area.xy + (corner - .5) * its.area.zw;
  return Between(clip((p + .5 * frame.pixels / short()) * short()), its.cell.xy + vec2f(corner.x, 1. - corner.y) * its.cell.zw, p.y);
}`;
const LEGEND = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(picture)); let step_ = its.cell.zw * size / (its.area.zw * short());
  let cover = textureSampleLevel(picture, clamped, in.at, max(log2(max(step_.x, step_.y)), 0.)).r;
  let shown = clamp((its.within - abs(in.y)) * short() + .5, 0., 1.);
  return vec4f(its.ink.rgb, 1.) * cover * its.ink.a * shown;
}`;

export const STAGES = {
  loginVoid: [WHOLE, VOID], loginBars: [BARS, BAR], loginDiscs: [DISCS, DISC], loginPlates: [PLATES, PLATE], loginLetters: [LETTERS, LETTER],
  legend: [LEGENDS, LEGEND],
} satisfies Stages;
