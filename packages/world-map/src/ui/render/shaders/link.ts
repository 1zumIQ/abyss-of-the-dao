import { DYES, LINK } from '../../art/link';
import { SEA_SHORE } from '../../art/motion';
import { strokeTable, THICK } from '../../art/thread-type';
import { float, GEOGRAPHY, vector } from './numbers';
import { WHOLE } from './scene';

/**
 * The hairline in the wall of heaven. Close by, the wall is drawn finer than it was painted: strands of its own light, which run south-west and part around the rift. What shows between them is
 * cold and runs the other way. While the reader is held here two streaks of the wall lead to it from either side.
 */
export const HAIRLINE = `
const STRANDS = ${vector(Math.cos(LINK.strands), Math.sin(LINK.strands))};
const LEANS = ${vector(Math.cos(LINK.leans), Math.sin(LINK.leans))};
const REACH = ${float(LINK.reach)};
fn noise(at: vec2f) -> vec4f { return textureSampleLevel(grainMap, tiled, at, 0.); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = (pixelOf(in.position) - its.origin) / frame.scale; let t = frame.time;
  let css = frame.scale / frame.ratio; let rim = min(in.at, 1. - in.at); let shown = smoothstep(0., .16, min(rim.x, rim.y));
  let a = dot(p, LEANS); let s = dot(p, STRANDS); let v = dot(p, vec2f(-STRANDS.y, STRANDS.x));
  // It does not run straight, for it follows the threads that have given way.
  let b = dot(p, vec2f(-LEANS.y, LEANS.x)) - (noise(vec2f(a * .0034 + .13, .31)).r - .5) * 15. - (noise(vec2f(a * .019, .7)).g - .5) * 3.6;
  let u = a / REACH; let inside = max(0., 1. - u * u);
  let wide = pow(inside, .75) * (mix(.5, 4.3, its.gaze) + .8 * its.held) * (.55 + .9 * noise(vec2f(a * .013, .1)).b);
  let half_ = max(wide, .62 / css * smoothstep(0., .25, inside));
  let away = abs(b) - half_;
  let paint = textureSampleLevel(scene, clamped, pixelOf(in.position) / frame.pixels, 1.5).rgb; let light = dot(paint, vec3f(.299, .587, .114));

  // The strands of the wall, pushed aside by what comes through.
  let pushed = v - sign(b) * (3. + 3.4 * wide) * exp(-b * b / 260.) * inside;
  let wall = dot(textureSampleLevel(scene, clamped, pixelOf(in.position) / frame.pixels, clamp(4.5 + log2(css), 3., 7.)).rgb, vec3f(.299, .587, .114));
  let close = smoothstep(.75, 2.4, css) * smoothstep(.075, .135, wall); let drift = vec2f(0., t * .011);
  let broad = noise(vec2f(pushed * .0105, s * .0011) + drift * .7); let fine = noise(vec2f(pushed * .043 + broad.g * .06, s * .0021) + drift);
  let hair = 1. - abs(fract(pushed * .31 + broad.r * 3. + fine.b * 1.6) * 2. - 1.); let strand = (fine.r - .5) * 1.1 + (broad.b - .5) * .7 + (smoothstep(.72, .98, hair) - .16) * .36 * smoothstep(1.4, 3.4, css);
  let lifts = max(strand, 0.) * (.10 + 1.15 * light) * close; let sinks = max(-strand, 0.) * .62 * close;
  var c = vec4f(vec3f(.40, .56, .98) * lifts, sinks);

  // Its light catches the nearest of them.
  let near = exp(-max(away, 0.) / (2.6 + 5. * its.gaze + 2. * its.held)) * inside;
  c += vec4f(vec3f(.42, .68, .98) * near * (.26 + .5 * max(fine.r, .2)) * mix(.55, 1., close), 0.);
  // From afar it is one streak that lies out of line.
  let streak = exp(-pow(b * css / 1.05, 2.)) * smoothstep(1.7, .2, abs(u)) * (1. - close);
  c += vec4f(vec3f(.62, .78, 1.) * streak * (.5 + .12 * sin(t * .9)), 0.);

  // Cold white strands, against the current.
  let cover = clamp(.5 - away * frame.scale, 0., 1.) * smoothstep(0., .06, inside);
  if (cover > 0.) {
    let q = b / max(half_, .01);
    // While it is a mere line it is all light. Once it has parted there is room to see the strands apart, and the depth between them.
    let room = smoothstep(2., 9., half_ * css); let sway = (noise(vec2f(a * .007 - t * .05, .6)).b - .5) * 2.4;
    let up = noise(vec2f((b + sway) * .041 + .4, a * .0031 - t * .05)); let quick = noise(vec2f((b + sway) * .105 + .2, a * .0052 - t * .12));
    let thread = max(smoothstep(.50, .66, up.r), .8 * smoothstep(.55, .72, quick.g)); let edge = smoothstep(1.02, .7, abs(q));
    let deep = mix(vec3f(.05, .13, .30), vec3f(.20, .42, .74), smoothstep(.3, .75, up.b)); let core = mix(mix(vec3f(.80, .92, .99), deep, room), vec3f(.95, .985, 1.), clamp(thread * mix(1., edge, room), 0., 1.));
    c = c * (1. - cover) + vec4f(core, 1.) * cover;
  }

  // Two streaks come down with the current from either side of the wall and run together into the rift.
  let far = s / 560.;
  if (its.held > 0. && far > 0. && far < 1.) {
    let way = abs(v) - 122. * pow(far, 1.3); let breadth = .75 / css + 2. + 15. * far; let q = way / breadth;
    let silk = noise(vec2f(way * .021 + .37 * sign(v), s * .0013 + t * .045)); let hairs = 1. - abs(fract(way * mix(.5, .16, far) + silk.b * 2.2) * 2. - 1.);
    let threads = (.24 + .8 * smoothstep(.34, .7, silk.r)) * mix(1., .35 + .9 * smoothstep(.35, .95, hairs), smoothstep(.5, 1.4, css));
    let run = pow(.5 + .5 * sin(s * .017 + t * 2.2 + sign(v) * .5), 2.);
    let line = exp(-q * q) * smoothstep(1., .68, far) * smoothstep(0., .05, far);
    c += vec4f(mix(vec3f(.60, .78, 1.), vec3f(.34, .50, .95), smoothstep(0., .6, far)) * line * threads * (.34 + .42 * run) * its.held, 0.);
  }
  return c * shown;
}`;

/** A spark that runs out from the seal towards the rift, on the thread it draws behind it, and burns out on the way. */
export const GUIDES = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) broad: f32 }
fn pathOf(q: f32) -> vec2f { return mix(mix(its.from_, its.over_, q), mix(its.over_, its.to_, q), q); }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let at = pathOf(corner.y); let way = normalize(pathOf(corner.y + .01) - at); let broad = 5. * frame.ratio;
  return Between(clip(at + vec2f(-way.y, way.x) * (corner.x * 2. - 1.) * broad), vec2f((corner.x * 2. - 1.) * broad, corner.y), broad);
}`;
export const GUIDE = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let behind = its.run - in.at.y; let long = distance(its.from_, its.to_);
  if (behind < -.03) { return vec4f(0.); }
  let tail = exp(-max(behind, 0.) * 4.2) * (1. - smoothstep(.8, 1., its.run) * .9);
  let half_ = mix(.55, 1.5, exp(-max(behind, 0.) * 26.)) * frame.ratio;
  let thread = clamp(half_ - abs(in.at.x) + .5, 0., 1.) * step(0., behind);
  let head = length(vec2f(behind * long * select(.32, 1., behind < 0.), in.at.x)) / (2.3 * frame.ratio);
  let bead = smoothstep(1.25, .75, head) * (1. - smoothstep(.86, 1., its.run));
  let ink = mix(vec3f(.84, .27, .18), vec3f(.95, .985, 1.), exp(-max(behind, 0.) * 9.));
  return vec4f(ink, 1.) * max(thread * tail, bead);
}`;

/** Lengths of the login are shares of the shorter side of the canvas, counted from its middle, so that a phone held upright shows the same picture. */
const SPACE = `
fn short() -> f32 { return min(frame.pixels.x, frame.pixels.y); }
fn spotOf(at: vec2f) -> vec2f { return (at - .5) * frame.pixels / short(); }
fn own(n: f32) -> f32 { return fract(sin(n * 127.1 + 11.7) * 43758.5453); }
/** Hides the steps between two neighbouring colours of a wide, calm plane. */
fn dithered(c: vec3f, at: vec2f) -> vec3f { return c + (fract(sin(dot(at * frame.pixels, vec2f(12.9898, 78.233))) * 43758.5453) - .5) / 255.; }
const FOCAL = .5;
const NIGHT = vec3f(.035, .065, .135);
const SILK = vec3f(.957, .974, .988);
const CINNABAR = vec3f(.78, .235, .165);
`;

const NOISE = 'fn noise(at: vec2f) -> vec4f { return textureSampleLevel(grainMap, tiled, at, 0.); }';

/** A dye by its number, from its deepest tone at 0 to its palest at 1. */
const DYED = `
const TONES = array(${DYES.flat().map((tone) => vector(...tone)).join(', ')});
fn dyed(which: f32, v: f32) -> vec3f {
  let at = clamp(v, 0., 1.) * 3.; let low = min(floor(at), 2.); let from_ = i32(which + .5) * 4 + i32(low);
  return mix(TONES[from_], TONES[from_ + 1], at - low);
}`;

/** Bare silk, thread by thread: how light it is, and which thread lies on top. */
const WEAVE = `
struct Woven { shade: f32, thread: f32, level: bool }
fn woven(q: vec2f) -> Woven {
  let cell = floor(q); let f = fract(q) - .5;
  let level = wrapped(cell.x + cell.y, 2.) < 1.;
  let aside = select(f.x, f.y, level) * 2.; let along = select(f.y, f.x, level) * 2.;
  // Each thread is a few filaments side by side, and goes down under its neighbours at both ends.
  let filament = .5 + .5 * cos(aside * 12.566);
  let round_ = (.62 + .38 * sqrt(max(0., 1. - aside * aside))) * (.8 + .2 * cos(along * 1.5708)) * (.93 + .07 * filament);
  return Woven(round_, select(own(cell.x + 91.), own(cell.y + 17.), level), level);
}`;

/** The light washes the painting off the silk along its own threads, from the rift and from behind the title. Then the silk comes closer and opens along the one thread. */
export const BLEACH = `
${WHOLE}
${SPACE}
${NOISE}
${WEAVE}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = spotOf(in.at);
  let size = 3.2 * frame.ratio / short() * its.zoom;
  let q = p / size; let w = woven(q);
  // How far a spot is from the edge of the light. Each thread takes it up a little sooner or later than its neighbours.
  let far = noise(p * .55 + .3).r - .5;
  let burst = distance(p, its.source) - its.reach.x;
  let lens = abs(p.y) - its.reach.y * (1. - pow(abs(p.x) / its.reach.z, 2.));
  let k = clamp(.5 + .5 * (lens - burst) / .2, 0., 1.);
  let edge = mix(lens, burst, k) - .2 * k * (1. - k) + far * .16 + (w.thread - .5) * .05;
  if (edge > .03) { return vec4f(0.); }
  // Pigment gathers before the edge, as it does round a drop of water.
  let tide = smoothstep(.03, .0, edge) * smoothstep(-.012, .0, edge);
  if (edge > 0.) { return vec4f(.012, .024, .05, 1.) * tide * .62; }
  let left = exp(edge / .06);
  let paint = textureSampleLevel(scene, clamped, in.at, 1.5 + 3. * (1. - left)).rgb;
  let calm = smoothstep(5., 46., size * short());
  let shade = mix(.985 + .015 * w.shade, .905 + .095 * w.shade, calm);
  // Broad, shallow folds, hardly more than a breath.
  let fold = noise(p * vec2f(.16, .42) + .6).b * .6 + noise(p * vec2f(.31, .11) + .2).g * .4;
  var c = SILK * vec3f(pow(shade, 1.25), pow(shade, 1.08), shade) * (1. - .04 * dot(p, p)) * mix(vec3f(.972, .982, .990), vec3f(1.), smoothstep(.3, .62, fold));
  c = mix(c, mix(vec3f(dot(paint, vec3f(.299, .587, .114))), paint, .6) * .85, left * (.35 + .65 * step(w.thread, left * 1.4)));
  // The two threads beside the opening round off into its shadow.
  let gap = abs(p.y) - its.open;
  let cover = smoothstep(-.6, .6, gap * short());
  c *= mix(vec3f(1.), mix(vec3f(.72, .80, .89), vec3f(1.), smoothstep(0., .11, gap)), step(.0001, its.open));
  return vec4f(dithered(c, in.at), 1.) * cover;
}`;

/** Between floor and roof of the warp, as the shuttle flies: two sheets of silk threads that rise and sink. They end at the cloth, and the light comes in where they meet it. */
export const WARP = `
${WHOLE}
${SPACE}
${NOISE}
fn sheet(x: f32, z: f32, roof: f32) -> vec2f {
  let w = z + its.gone; let big = 1. / (1. + z * .04) * smoothstep(0., 9., its.away - z);
  let a = w * .125 + x * .34 + roof * 1.7; let b = w * .052 - x * .19 + roof * 4.1;
  return vec2f(1. + (.26 * sin(a) + .3 * sin(b)) * big, (.0325 * cos(a) + .0156 * cos(b)) * big);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = spotOf(in.at);
  let roof = step(0., p.y); let tall = max(abs(p.y), 1e-4);
  var z = FOCAL / tall; var h = vec2f(1., 0.);
  for (var i = 0; i < 3; i++) { h = sheet(p.x * z / FOCAL, min(z, its.away), roof); z = FOCAL * h.x / tall; }
  if (z > its.away * 1.02) { return vec4f(vec3f(.9, .95, .99), 1.); }
  let x = p.x * z / FOCAL + .0425; let pixel = z / (FOCAL * short());
  // The nearest threads can be told apart. Farther off they run together into strands, and these into broader ones.
  let u = x / .085; let du = pixel / .085;
  let s = fract(u) * 2. - 1.; let near = smoothstep(.2, .055, du);
  let round_ = sqrt(max(0., 1. - s * s));
  let thread = own(floor(u) + roof * 311.);
  var tone = (thread - .5) * .8 * near;
  var wide = .34;
  for (var i = 0; i < 4; i++) {
    if (its.fine < .5 && i > 1) { break; }
    let v = x / wide; let f = fract(v); let n = floor(v) + f32(i) * 57. + roof * 131.;
    tone += (mix(own(n), own(n + 1.), f * f * (3. - 2. * f)) - .5) * .8 * smoothstep(.34, .1, pixel / wide);
    wide *= 3.7;
  }
  // Each strand is dyed lighter and darker by turns along its way, so that all of the warp is seen to run.
  let deep_ = z * z / (FOCAL * h.x * short());
  let runs = textureSampleLevel(grainMap, tiled, vec2f(x * .61 + roof * .37, (z + its.gone) * .011), max(log2(max(pixel * .61, deep_ * .011) * 256.), 0.)).rg - .5;
  tone += (runs.r + .7 * runs.g) * 1.15;
  let lift = tall / FOCAL;
  // What the silk throws back of the light at the end depends on how it leans there.
  let shine = exp(-pow((lift - 13. * h.y) / .58, 2.)) * exp(-p.x * p.x * 1.2);
  let line = exp(-pow((s + p.x * .5) / .42, 2.));
  let deep = mix(vec3f(.018, .095, .19), vec3f(.062, .052, .19), roof);
  let pale = mix(vec3f(.80, .87, .92), vec3f(.85, .87, .93), roof);
  let middle = mix(vec3f(.30, .47, .62), vec3f(.44, .43, .64), roof);
  let body = select(mix(deep, middle, its.day * 2.), mix(middle, pale, its.day * 2. - 1.), its.day > .5);
  let lit = mix(vec3f(.24, .62, .84), vec3f(.60, .47, .92), roof);
  var c = body * (1. + tone * mix(.8, .06, its.day)) * mix(1., .55 + .45 * round_, near * (1. - .8 * its.day));
  c += lit * shine * (.5 + .9 * tone) * mix(1., .22 + 1.1 * line, near) * (1. - smoothstep(0., .8, its.day)) * .78;
  // Sparks run along single threads towards the reader.
  let lane = floor(x / .255); let luck = own(lane + roof * 77.) + (1. - its.fine);
  let at = fract((z + its.gone * 1.35) / 34. + luck * 9.);
  let run = exp(-at * 30.) * step(luck, .3) * exp(-pow((fract(x / .255) - .5) / max(.05, pixel / .5), 2.)) * smoothstep(.5, .1, pixel);
  c += vec3f(.75, .9, 1.) * run * its.pace * (1. - its.day) * .8;
  // Where floor and roof meet the cloth.
  let off = tall - FOCAL / its.away;
  let glow = exp(-off * 11.) * .9 + .5 * exp(-off * 3.2) * exp(-p.x * p.x * 1.1);
  let light = mix(vec3f(.88, .955, .99), vec3f(.95, .93, .99), roof);
  // Far off it takes the colour of the air first, and only close to the light its paleness.
  let air_ = mix(mix(vec3f(.20, .47, .70), vec3f(.44, .40, .74), roof), light, its.day);
  c = mix(c, air_, (1. - exp(-z * mix(.028, .07, its.day))) * .8);
  c = mix(c, light, clamp(glow, 0., 1.));
  return vec4f(dithered(c, in.at), 1.);
}`;

/** A sash of silk that streams along with the reader and turns over as it goes. All of them come from one spot of the cloth. */
export const SASHES = `
${SPACE}
struct Between {
  @builtin(position) position: vec4f, @location(0) aside: f32, @location(1) away: f32, @location(2) @interpolate(flat) hue: f32, @location(3) light: vec3f, @location(4) broad: f32, @location(5) along: f32, @location(6) within: f32,
}
fn pathOf(z: f32, path: vec4f, turns: vec4f, sways: vec4f) -> vec3f {
  let l = log(z); let a = l * sways.x - its.since * 1.3 + sways.y; let b = l * sways.x * .53 - its.since * .8 + sways.y * 2.3;
  let sway = sways.z * pow(z, .4) / (1. + z * .1) * vec2f(sin(a) + .5 * sin(b), .8 * cos(a * .87 + 1.1) + .5 * cos(b));
  return vec3f((path.xy + sway) * (1. - pow(min(z / its.away, 1.), 1.4)), z);
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) path: vec4f, @location(2) turns: vec4f, @location(3) sways: vec4f) -> Between {
  // The far end first, so that what is nearer lies over it. In the end that comes past as well.
  let last = its.away * pow(.12 / its.away, clamp(its.left * 1.5 - .5 * turns.w / 50., 0., 1.));
  let tip = min(max(turns.w - its.gone * 1.25, .11), last);
  let z = last * pow(tip / last, corner.y);
  let here = pathOf(z, path, turns, sways); let next = pathOf(z * 1.02 + .002, path, turns, sways);
  let angle = turns.x + turns.y * sin(log(z) * turns.z - its.since * 1.05 + sways.w);
  // It comes out of the distance to a point, as a stroke of the brush begins.
  let drawn = mix(1., smoothstep(0., .5, 1. - corner.y), smoothstep(.25, 1.4, tip));
  let across = vec2f(cos(angle), sin(angle)) * path.z * .5 * (1. - .7 * pow(min(z / its.away, 1.), 2.)) * drawn;
  let side = corner.x * 2. - 1.;
  let half_ = max(FOCAL * length(across) / z * short(), .001);
  // Both hems lie a little beyond the silk, away from it as the screen shows it, so that they end softly wherever they fold.
  let edge = (here.xy + across * side) * FOCAL / z; let ahead = (next.xy + across * side) * FOCAL / next.z;
  let run = (ahead - edge) * short(); let out_ = vec2f(-run.y, run.x) / max(length(run), 1e-4);
  let facing = sign(dot(out_, across) * side); let hem = step(.99, abs(side));
  let thin = abs(dot(out_, across)) * FOCAL / z * short();
  let spot = edge + out_ * facing * hem * max(.75, 1.1 - thin) / short();
  let grown = 1.;
  let normal = normalize(cross(next - here, vec3f(across + vec2f(1e-5, 0.), 0.)));
  let front = dot(normal, here); let faces = select(normal, -normal, front > 0.);
  let place = clip((spot + .5 * frame.pixels / short()) * short());
  // With its distance as the fourth number the stripes run straight across the two halves of each piece.
  return Between(vec4f(place.xy * z, 0., z), side * grown, z, path.w, vec3f(dot(faces, normalize(vec3f(-.35, .75, .55))), dot(faces, normalize(vec3f(.2, -.1, 1.))), front), half_, corner.y, mix(thin * (1. - abs(side)), -.75, hem));
}`;
export const SASH = `
${DYED}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let soft = fwidth(in.aside);
  let cover = clamp(in.within + .75, 0., 1.) * min(1., in.broad * 1.3);
  // The end that comes past last is cut like the tail of a swallow.
  let ends = in.along * 16. - 1. + abs(in.aside); let nick = clamp(ends / max(fwidth(ends), 1e-4) + .5, 0., 1.);
  let back = step(in.light.z, 0.);
  // Six stripes from deep to pale, then a fine line of gold and a dark hem.
  let across = (in.aside * mix(1., -1., back) * .5 + .5) * 7.; let stripe = floor(across); let f = fract(across); let fine = clamp(fwidth(across), .001, 1.);
  let resolved = smoothstep(.8, .3, fine);
  let v = mix(.42, (stripe + smoothstep(1. - fine, 1., f)) * .155, resolved);
  // Painted light: three tones with a short passage between them, not a gradient.
  let tone = .5 + .5 * in.light.x; let shade = .64 + .2 * smoothstep(.24, .38, tone) + .18 * smoothstep(.62, .8, tone);
  let sheen = pow(clamp(in.light.y, 0., 1.), 4.);
  var c = dyed(in.hue, mix(v, .25 + v * .75, back)) * shade;
  c = mix(c, dyed(in.hue, 1.), sheen * .16);
  let gold = smoothstep(.5 + fine, .5, abs(across - 6.35) * 3.2) * resolved;
  c = mix(c, vec3f(.98, .83, .50) * (.45 + .55 * shade), gold);
  c = mix(c, dyed(in.hue, 0.) * .7, smoothstep(.93 - soft, .93, abs(in.aside)) * resolved * .85);
  let far = smoothstep(.15, .95, in.away / its.away);
  c = mix(c, mix(vec3f(.36, .52, .78), vec3f(.90, .955, .99), max(its.day, .35)), clamp(far * .72 + its.day * .35, 0., 1.));
  return vec4f(c, 1.) * cover * nick;
}`;

/**
 * How the weft goes in: row by row from the thread outwards, each shot from the other side than the last. Gives how far ahead of its shuttle a spot still is, in widths of the picture, below 0
 * once that has gone by. The cloth gives way where a row lies, and what the row brings lies over that.
 */
const WEFT = `
fn aheadOf(p: vec2f, weft: f32) -> f32 {
  let half_ = .5 * frame.pixels / short(); let row = floor(p.y * short() / (3.2 * frame.ratio));
  let from_ = select(-1., 1., wrapped(row, 2.) < 1.); let far = abs(p.y) / half_.y;
  let shot = weft * 1.77 - far * 1.1 - .12 * own(row + 5.);
  return (p.x * from_ / half_.x + 1.) * .5 - shot / .42;
}`;

/** The cloth on which the shed closes: night-blue silk with waves woven into its lower half and drifts of cloud into its upper one, tone on tone. Between the hems of the pass it is undyed. */
export const CLOTH = `
${WHOLE}
${SPACE}
${NOISE}
${WEAVE}
${WEFT}
fn waves(q: vec2f) -> f32 {
  var best = 0.; let row = floor(q.y * 2.);
  for (var i = 1; i >= 0; i--) {
    let y = row + f32(i); let shift = .5 * wrapped(y, 2.);
    let x = floor(q.x - shift) + .5 + shift; let r = distance(q, vec2f(x, y * .5 - .5));
    if (r < .5) { best = .5 + .5 * cos(r * 6.2832 * 6.); }
  }
  return best;
}
/** Long bars of mist with round ends, one above the other and drawn in the same lines as the waves. */
fn mists(q: vec2f) -> f32 {
  let row = floor(q.y / .062); var away = 9.;
  for (var j = -1; j <= 1; j++) {
    let n = row + f32(j); let long = .22 + .2 * own(n + 3.); let every = 2.6 * long + .5 * own(n + 40.);
    let x = q.x + 7. * own(n + 21.); let aside = abs(x - every * (floor(x / every) + .5)) - long;
    away = min(away, length(vec2f(max(aside, 0.), q.y - (n + .5) * .062)));
  }
  return select(0., .5 + .5 * cos(away * 6.2832 / .0135), away < .0472);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = spotOf(in.at);
  let edge = (FOCAL / its.away - abs(p.y)) * short();
  let cover = clamp(edge + .5, 0., 1.);
  if (cover <= 0. || (its.weft > 0. && aheadOf(p, its.weft) <= 0.)) { return vec4f(0.); }
  // The cloth comes to rest so close that it fills the picture. All patterns on it are measured there.
  let nearer = its.away / its.rest; let c_ = p * nearer;
  let clear = smoothstep(5., 1.2, nearer);
  let sea = waves(c_ * vec2f(4.2, 7.));
  let sky = mists(c_ * vec2f(1., 1.) + vec2f(.31, 0.));
  let motif = select(sea, sky, c_.y > 0.);
  let w = woven(c_ * short() / (3.4 * frame.ratio));
  let q = p * vec2f(.72, 1.2); let lit = exp(-dot(q, q) * 1.7);
  var c = NIGHT * (.6 + 1.3 * lit) + vec3f(.016, .03, .055) * (motif - .4) * (.4 + 1.1 * lit) * clear;
  c *= 1. + (w.shade - .8) * .22 * smoothstep(1.6, 1., nearer);
  // The light of the shed still lies along its rim.
  c += vec3f(.5, .62, .74) * exp(-edge / short() * 26.) * smoothstep(1.02, 1.6, nearer);
  let inside = its.hem - abs(p.y);
  if (its.hem > 0.) {
    let v = woven(p * short() / (3.4 * frame.ratio));
    let pale = SILK * (.965 + .03 * v.shade) * (1. - .07 * smoothstep(.05, .0, inside)) * (1. - .06 * p.x * p.x);
    c = mix(c * mix(.45, 1., smoothstep(0., .1, -inside)), pale, clamp(inside * short() + .5, 0., 1.));
  }
  return vec4f(dithered(c, in.at), 1.) * cover;
}`;

/** The one thread, two plies of cinnabar silk. When the pass folds it turns to light. */
export const CORDS = `
${SPACE}
struct Between { @builtin(position) position: vec4f, @location(0) p: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let half_ = .5 * frame.pixels / short(); let reach = its.cord.y * 1.5 + its.glow * .22 + abs(its.cord.z) + 3. / short();
  let p = vec2f((corner.x * 2. - 1.) * half_.x, its.cord.x + (corner.y * 2. - 1.) * reach);
  return Between(clip((p + half_) * short()), p);
}`;
export const CORD = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let y = its.cord.x + its.cord.z * sin(in.p.x * 9.4248);
  let r = its.cord.y; let s = (in.p.y - y) / r;
  let cover = clamp((r - abs(in.p.y - y)) * short() + .5, 0., 1.) * min(1., r * short() * 1.3);
  let ply = .5 + .5 * cos((in.p.x / r * .42 + s * .9) * 3.14159);
  let round_ = sqrt(max(0., 1. - s * s));
  var c = CINNABAR * (.5 + .55 * round_ * mix(.65, 1., ply)) + vec3f(.5, .3, .22) * pow(round_, 6.) * ply * .5;
  c = mix(c, vec3f(1.), its.glow);
  let under_ = smoothstep(its.gap - .004, its.gap + .004, abs(in.p.x));
  let halo = its.glow * (exp(-abs(in.p.y - y) * 60.) * .8 + exp(-abs(in.p.y - y) * 16.) * .45) * (1. - cover);
  return (vec4f(c, 1.) * cover + vec4f(.86, .94, 1., 1.) * halo) * under_;
}`;

/** A knot: one curve that goes round \`strands\` times with \`lobes\` bends, over and under itself by turns. */
export const KNOTS = `
${SPACE}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) size: vec4f, @location(2) @interpolate(flat) form: vec4f, @location(3) @interpolate(flat) dye: vec4f, @location(4) @interpolate(flat) state: vec4f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) size: vec4f, @location(2) form: vec4f, @location(3) dye: vec4f, @location(4) state: vec4f) -> Between {
  let at = (corner * 2. - 1.) * (size.z * (1. + form.z) + size.w * 3.);
  return Between(clip((size.xy + at + .5 * frame.pixels / short()) * short()), at, size, form, dye, state);
}`;
export const KNOT = `
${DYED}
struct Strand { away: f32, high: f32, along: f32, aside: f32 }
fn strandAt(at: vec2f, form: vec4f, radius: f32, k: f32) -> Strand {
  let r = length(at); let a = atan2(at.y, at.x) - form.w; let turned = a - 6.28319 * floor(a / 6.28319);
  let phi = turned + 6.28319 * k; let bent = phi * form.y / form.x;
  let here = radius * (1. + form.z * cos(bent)); let steep = radius * form.z * form.y / form.x * sin(bent) / max(r, radius * .4);
  let aside = (r - here) / sqrt(1. + steep * steep);
  return Strand(abs(aside), sin(bent), phi, aside);
}
/** Half as broad as the thread is where it has come so far. */
fn bodyOf(along: f32, first: f32, whole: f32, thick: f32, radius: f32, loose: f32) -> f32 {
  let left = min(whole - along, along - first) * radius / thick;
  return thick * mix(1., sqrt(clamp(left * .22, 0., 1.)), loose);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let radius = in.size.z; let thick = in.size.w; let pixel = 1. / short();
  let round_ = 6.28319 * in.form.x; let first = round_ * in.state.y; let whole = round_ * in.state.x;
  // Until its ends meet both of them run out to a point, and so do their shadows.
  let loose = min(1., 1. - smoothstep(.95, 1., in.state.x) + smoothstep(0., .03, in.state.y));
  var c = vec4f(0.); var shadow = 0.;
  var found: array<Strand, 3>;
  let strands = i32(in.form.x + .5);
  for (var i = 0; i < 3; i++) {
    found[i] = Strand(9., -9., 0., 0.);
    if (i >= strands) { continue; }
    let one = strandAt(in.at, in.form, radius, f32(i));
    if (one.along <= whole && one.along >= first) { found[i] = one; }
    let fallen = strandAt(in.at - vec2f(.3, -.7) * thick, in.form, radius, f32(i));
    let falls = max(bodyOf(fallen.along, first, whole, thick, radius, loose), pixel);
    if (fallen.along <= whole && fallen.along >= first) { shadow = max(shadow, smoothstep(falls * 1.9, falls * .5, fallen.away)); }
  }
  c = vec4f(0., .008, .025, 1.) * shadow * .5;
  // Silk laid flat, in stripes from a deep hem to a pale middle. Where it passes over itself a gap keeps the two apart.
  let fine = pixel / thick;
  for (var pass_ = 0; pass_ < 3; pass_++) {
    var pick = -1; var low = 9.;
    for (var i = 0; i < 3; i++) { if (found[i].high < low && found[i].high > -1.5) { low = found[i].high; pick = i; } }
    if (pick < 0) { break; }
    let one = found[pick]; found[pick].high = -9.;
    let body = bodyOf(one.along, first, whole, thick, radius, loose);
    let cover = clamp((body - one.away) / pixel + .5, 0., 1.);
    let gap = clamp((body * 1.32 - one.away) / pixel + .5, 0., 1.);
    let under_ = smoothstep(body * 2.5, body * 1.2, one.away);
    c = mix(c * (1. - .5 * under_), vec4f(.02, .04, .09, 1.) * c.a, gap * (1. - cover));
    let s = one.away / max(body, pixel);
    var v = .1;
    v += .23 * smoothstep(.86 + fine, .86 - fine, s); v += .17 * smoothstep(.6 + fine, .6 - fine, s);
    v += .16 * smoothstep(.36 + fine, .36 - fine, s); v += .26 * smoothstep(.13 + fine, .13 - fine, s);
    v = mix(v, .46, smoothstep(.12, .4, fine));
    let turn = .5 + .5 * sin(one.along * 2. + in.form.w * 3. + 1.2 * one.high);
    var ink = dyed(in.dye.x, v) * (.74 + .2 * smoothstep(.2, .8, turn) + .1 * one.high);
    ink = mix(ink, dyed(in.dye.x, 1.), in.dye.w * (.2 + .45 * v));
    c = over(vec4f(ink, 1.) * cover, c);
  }
  return c;
}`;

/** The hems of the pass uncover what is written on it as they part. */
const UNCOVERED = 'fn uncovered(y: f32) -> f32 { return clamp((its.within - abs(y)) * short() + .5, 0., 1.); }';

const { rows: STROKES, begins: BEGINS } = strokeTable();
/** The letters of the login, each drawn from the strokes of \`art/thread-type.ts\`: a loop of ink round one thread. */
export const CAPITALS = `
${SPACE}
${UNCOVERED}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) which: vec2f, @location(2) @interpolate(flat) ink: vec4f, @location(3) @interpolate(flat) core: vec4f, @location(4) y: f32 }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) where_: vec4f, @location(2) ink: vec4f, @location(3) core: vec4f) -> Between {
  let at = mix(vec2f(-.14), vec2f(1.1, 1.14), corner);
  // The thread is drawn tight, and the letters go down into it.
  let p = where_.xy + at * vec2f(1., its.stands) * where_.z;
  return Between(clip((p + .5 * frame.pixels / short()) * short()), at, vec2f(where_.w, where_.z), ink, core, p.y);
}`;
export const CAPITAL = `
const STROKES = array(${STROKES.map((row) => vector(...row)).join(', ')});
const BEGINS = array(${BEGINS.map(float).join(', ')});
fn strokeAway(p: vec2f, i: i32) -> f32 {
  let a = STROKES[2 * i]; let b = STROKES[2 * i + 1];
  if (dot(b, b) == 0.) { let way = a.zw - a.xy; let q = p - a.xy; return length(q - way * clamp(dot(q, way) / dot(way, way), 0., 1.)); }
  let q = p - a.xy; let up = dot(q, b.xy); let aside = abs(dot(q, vec2f(-b.y, b.x)));
  if (b.w * aside > b.z * up) { return distance(vec2f(aside, up), b.zw * a.z); }
  return abs(length(q) - a.z);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let letter = i32(in.which.x + .5); var away = 9.;
  for (var i = i32(BEGINS[letter]); i < i32(BEGINS[letter + 1]); i++) { away = min(away, strokeAway(in.at, i)); }
  let fine = in.which.y * short() * mix(1., its.stands, .5);
  let loop_ = clamp((${float(THICK)} - away) * fine + .5, 0., 1.) * clamp((away - .044) * fine + .5, 0., 1.);
  let core = clamp((.024 - away) * fine + .5, 0., 1.);
  return (vec4f(in.ink.rgb, 1.) * loop_ * in.ink.a + vec4f(in.core.rgb, 1.) * core * in.core.a) * uncovered(in.y);
}`;

/** What the page has written for the login, in one ink. */
export const LEGENDS = `
${SPACE}
${UNCOVERED}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) y: f32 }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = its.area.xy + (corner - .5) * its.area.zw;
  return Between(clip((p + .5 * frame.pixels / short()) * short()), its.cell.xy + vec2f(corner.x, 1. - corner.y) * its.cell.zw, p.y);
}`;
export const LEGEND = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(picture)); let step_ = its.cell.zw * size / (its.area.zw * short());
  let cover = textureSampleLevel(picture, clamped, in.at, max(log2(max(step_.x, step_.y)), 0.)).r;
  return vec4f(its.ink.rgb, 1.) * cover * its.ink.a * uncovered(in.y);
}`;

/** The seal on the pass: a stone cut with 入, "enter", in two strokes of the thread, and pressed into the silk with a little too much paste on one side. */
export const SEALS = `
${SPACE}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let at = (corner * 2. - 1.) * 1.3; let turn = vec2f(cos(-.045), sin(-.045));
  let p = its.seal.xy + vec2f(at.x * turn.x - at.y * turn.y, at.x * turn.y + at.y * turn.x) * its.seal.z;
  return Between(clip((p + .5 * frame.pixels / short()) * short()), at);
}`;
export const SEAL = `
${NOISE}
fn from_(p: vec2f, a: vec2f, b: vec2f) -> f32 { let w = b - a; return length(p - a - w * clamp(dot(p - a, w) / dot(w, w), 0., 1.)); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let grain = noise(in.at * .16 + .37); let fine = noise(in.at * .7 + .11);
  let fine_ = 1. / (its.seal.z * short());
  let q = abs(in.at + (fine.rg - .5) * .05); let box = length(max(q - .8, vec2f(0.))) + min(max(q.x, q.y) - .8, 0.) - .16 + (grain.b - .5) * .06;
  let stone = clamp(-box / fine_ + .5, 0., 1.);
  // A frame, then the two strokes that lean on each other.
  let frame_ = abs(max(q.x, q.y) - .76) - .035;
  let bend = .16 * (in.at.y + .5) * (in.at.y - .5);
  let right = min(from_(in.at + vec2f(bend, 0.), vec2f(-.10, .50), vec2f(.52, -.50)), from_(in.at, vec2f(-.27, .52), vec2f(-.10, .50)));
  let left = from_(in.at - vec2f(bend, 0.), vec2f(.01, .22), vec2f(-.52, -.50));
  let cut = min(frame_, min(left, right) - .08 + (fine.b - .5) * .03);
  let carved = clamp(-cut / fine_ + .5, 0., 1.);
  let paste = .86 + .14 * smoothstep(.3, .62, grain.r + .22 * in.at.x) - .3 * smoothstep(.66, .8, fine.a);
  return vec4f(mix(vec3f(.70, .12, .09), vec3f(.82, .21, .14), grain.g), 1.) * stone * (1. - carved) * paste * its.seal.w;
}`;

/** The way back into the painting: from the white horizon outwards the weft goes in row by row, sea and sky first. The land is bare silk for a moment, then it takes its ink, the darkest strokes first, and last its colours. */
export const WOVEN = `
${WHOLE}
${GEOGRAPHY}
${SPACE}
${NOISE}
${WEAVE}
${WEFT}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = spotOf(in.at); let size = 3.2 * frame.ratio / short();
  let ahead = aheadOf(p, its.weft);
  // The light of the thread that is just being laid.
  if (ahead > 0.) { return vec4f(vec3f(.62, .74, .84), .6) * exp(-ahead * 26.) * step(ahead, .4) * its.lit; }
  let ground = frame.camera.xy + (in.at - .5) * frame.pixels * frame.camera.z;
  let sea_ = apart(sea, vec2f(ground.x - WORLD.x, WORLD.y - ground.y) / WORLD.z, 0.).rg;
  // Out at sea and beyond the wall this grows with the way to the coast. Only land has none.
  let shore = sea_.g - ${float(SEA_SHORE.at)};
  let world = all(ground > vec2f(WORLD.x, WORLD.y - WORLD.z)) && all(ground < vec2f(WORLD.x + WORLD.z, WORLD.y));
  let land = select(0., smoothstep(.034, .016, shore), world);
  let w = woven(p / size);
  let fresh = exp(ahead * 7.) * .5 * its.lit;
  let paint = textureSampleLevel(scene, clamped, in.at, 0.).rgb;
  let light = dot(paint, vec3f(.299, .587, .114)); let around = dot(textureSampleLevel(scene, clamped, in.at, 4.5).rgb, vec3f(.299, .587, .114));
  // Ink first where the brush was darkest against what lies around it.
  let depth = clamp(.5 + (light - around) * 3.2, 0., 1.) * .8 + .2 * noise(p * 1.3).r;
  let inked = smoothstep(depth, depth + .22, its.ink * 1.3);
  let coloured = smoothstep(.45, 1., its.ink * 1.15 + .25 * (noise(p * .9 + .4).g - .5));
  let silk = SILK * (.95 + .04 * w.shade) * (.955 + .045 * noise(p * .7 + .1).r);
  let grey = vec3f(light) * vec3f(.86, .95, 1.08);
  var drawn = mix(silk, mix(grey, paint, coloured), inked);
  let kept = land * (1. - smoothstep(.85, 1., its.ink) * coloured);
  return vec4f(drawn * kept + vec3f(.6, .74, .86) * fresh * (1. - land) * .55, max(kept, fresh * .3 * (1. - land)));
}`;
