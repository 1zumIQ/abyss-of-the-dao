import { LAKES, LINK } from '../../art/link';
import { SEA_SHORE } from '../../art/motion';
import { float, GEOGRAPHY, vector } from './numbers';
import { WHOLE } from './scene';

const NOISE = 'fn noise(at: vec2f) -> vec4f { return textureSampleLevel(grainMap, tiled, at, 0.); }';

/**
 * The rift in the wall of heaven: a slit in the painting, with the white silk behind it. The wall has slipped along it, so that every stroke breaks off there and goes on a little farther along. Close by the
 * wall is drawn finer than it was painted, in strands that run south-west. While the reader is held here the threads on either side run together in the two ends of the slit.
 */
export const HAIRLINE = `
const STRANDS = ${vector(Math.cos(LINK.strands), Math.sin(LINK.strands))};
const LEANS = ${vector(Math.cos(LINK.leans), Math.sin(LINK.leans))};
/** How far the strands fall off beside the slit for each step along it. */
const TURNS = ${float(Math.tan(LINK.strands - LINK.leans))};
const REACH = ${float(LINK.reach)};
${NOISE}
fn lightOf(c: vec3f) -> f32 { return dot(c, vec3f(.299, .587, .114)); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let at = pixelOf(in.position); let p = (at - its.origin) / frame.scale; let t = frame.time;
  let css = frame.scale / frame.ratio; let rim = min(in.at, 1. - in.at); let shown = smoothstep(0., .16, min(rim.x, rim.y));
  let a = dot(p, LEANS); let u = a / REACH; let inside = max(0., 1. - u * u);
  // It does not run quite straight, for it follows the threads that have given way.
  let b = dot(p, vec2f(-LEANS.y, LEANS.x)) - (3.6 * sin(a * .024 + .7) + 1.5 * sin(a * .057 + 2.1) + .3 * sin(a * .16)) * exp(-max(abs(a) - REACH, 0.) / 70.);
  let half_ = max((mix(.42, 4.8, its.gaze) + .9 * its.held) * pow(inside, .85) * (1. + .16 * sin(a * .041 + 1.2)), .55 / css * smoothstep(0., .22, inside));
  let away = abs(b) - half_; let side = sign(b);

  // The wall on either side has slipped the other way.
  let slip = side * exp(-max(away, 0.) / 46.) * smoothstep(0., .4, inside);
  let moved = STRANDS * slip * 17. + vec2f(-STRANDS.y, STRANDS.x) * slip * 3.2;
  let wall = lightOf(textureSampleLevel(scene, clamped, at / frame.pixels, clamp(4.5 + log2(css), 3., 7.)).rgb); let woven = smoothstep(.075, .135, wall);
  // From so close the painting would show its grain. It is made smooth and in the end painted over, and the strands are drawn upon that.
  let calm = smoothstep(.9, 2.6, css) * mix(2.8, 4.4, woven);
  let here = textureSampleLevel(scene, clamped, at / frame.pixels, 0.).rgb; let there = textureSampleLevel(scene, clamped, (at + moved * frame.scale) / frame.pixels, calm).rgb;
  let light = lightOf(there);
  var c = vec4f(max(there - here, vec3f(0.)), clamp(1. - light / max(lightOf(here), .004), 0., 1.));
  c = mix(c, vec4f(there, 1.), smoothstep(1.3, 2.4, css) * woven);

  // The strands of the wall.
  let q = p + moved; let s = dot(q, STRANDS); let v = dot(q, vec2f(-STRANDS.y, STRANDS.x));
  let close = smoothstep(.75, 2.4, css) * woven; let drift = vec2f(0., t * .011);
  let broad = noise(vec2f(v * .0105, s * .0011) + drift * .7); let fine = noise(vec2f(v * .043 + broad.g * .06, s * .0021) + drift);
  let hair = 1. - abs(fract(v * .31 + broad.r * 3. + fine.b * 1.6) * 2. - 1.); let strand = (fine.r - .5) * 1.1 + (broad.b - .5) * .7 + (smoothstep(.72, .98, hair) - .16) * .36 * smoothstep(1.4, 3.4, css);
  c = c * (1. - max(-strand, 0.) * .62 * close) + vec4f(vec3f(.40, .56, .98) * max(strand, 0.) * (.10 + 1.15 * light) * close, max(-strand, 0.) * .62 * close);
  // The light that comes through runs out along them, thread by thread.
  let lit = smoothstep(.42, .72, noise(vec2f(v * .16 + .3, s * .0034)).r) * .75 + .5 * smoothstep(.6, .95, hair) * smoothstep(1.4, 3.4, css);
  c += vec4f(vec3f(.36, .60, .94) * lit * exp(-max(away, 0.) / (5. + 8. * its.gaze + 3. * its.held)) * smoothstep(0., .5, inside) * mix(.3, .52, its.gaze) * mix(.6, 1., close), 0.);
  // From afar it is one streak that lies out of line.
  c += vec4f(vec3f(.62, .78, 1.) * exp(-pow(b * css / 1.05, 2.)) * smoothstep(1.7, .2, abs(u)) * (1. - close) * (.5 + .12 * sin(t * .9)), 0.);

  // One lip lies in the light, and the other one throws a shadow.
  let pixel = away * frame.scale; let edge = smoothstep(0., .1, inside);
  let lip = clamp(1.6 - abs(pixel - .8 * frame.ratio) / (.7 * frame.ratio), 0., 1.) * edge * smoothstep(1., 3., half_ * css);
  c = mix(c, select(vec4f(.01, .025, .07, .72), vec4f(.42, .62, .93, .85), side > 0.), lip * .8);
  // Behind it hangs white silk. Strands of light run through it against the current of the wall.
  let cover = clamp(.5 - pixel, 0., 1.) * edge;
  if (cover > 0.) {
    let room = smoothstep(1.5, 6., half_ * css);
    let runs = noise(vec2f(b * .034 + .2, a * .0038 - t * .045)); let strands = .5 * smoothstep(.5, .68, runs.r) + .35 * smoothstep(.52, .7, runs.b);
    // The lip shades it.
    let silk = mix(mix(vec3f(.957, .974, .988), vec3f(.66, .83, .97), strands), vec3f(.60, .78, .95), .8 * smoothstep(3.2, 0., b + half_));
    c = c * (1. - cover) + vec4f(mix(vec3f(.93, .97, 1.), silk, room), 1.) * cover;
  }

  // Beyond either end three threads bend into the current of the wall and go round with it, farther for a reader who sees them from afar. Light runs in along them.
  let far = abs(a) - REACH * .96; let distant = smoothstep(.7, .14, css); let long = mix(470., 940., distant);
  if (its.held > 0. && far > 0. && far < long) {
    let bent = sign(a) * TURNS * (far - 105. * (1. - exp(-far / 105.))) - far * far * .00008; let gone = far / long;
    var threads = 0.;
    for (var i = -1; i <= 1; i++) {
      let beside = abs(b - bent - f32(i) * 17. * pow(gone, 1.1));
      // Each comes to a point where it goes into the slit, and thins out the other way.
      let thin = max(1.5 * smoothstep(0., .22, gone) * (1. - .75 * gone), mix(.5, .8, distant) / css);
      threads = max(threads, clamp((thin - beside) * frame.scale + .5, 0., 1.) * mix(1., .55, f32(i * i)) * min(1., thin * css * 1.6));
    }
    let run = pow(.5 + .5 * sin(far * mix(.021, .009, distant) + t * 2.4), 4.);
    c += vec4f(mix(vec3f(.80, .92, 1.), vec3f(.33, .52, .95), smoothstep(0., .7, gone) * mix(1., .6, distant)) * threads * pow(1. - gone, 1.3) * (.5 + .5 * run) * its.held * mix(.9, 1.5, distant), 0.);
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
  let head = length(vec2f(behind * long * select(.075, .5, behind < 0.), in.at.x)) / (1.5 * frame.ratio);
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
`;

/** What the login begins and ends with. */
const SILK = `
/** The tips of the threads, whether light runs along them or the painting comes back. */
const AZURE = vec3f(.247, .561, .878);
/** Bare silk in the light, a little greyer towards the corners. */
fn bareSilk(at: vec2f) -> vec3f { let corner = at - .5; return vec3f(.957, .974, .988) * (1. - .16 * dot(corner, corner) - .05 * smoothstep(.1, 1.1, length(spotOf(at)))); }
/** The silk with the level line of light on it that the login leaves. */
fn linedSilk(at: vec2f) -> vec3f {
  let p = spotOf(at); let level = abs(p.y) * short() / frame.ratio;
  let shade = (exp(-level * level / 5.) + .34 * exp(-level * level / 900.)) * smoothstep(1., .3, abs(p.x) / (.2 + 1.4 * its.line));
  return mix(mix(bareSilk(at), vec3f(.30, .67, .93), .62 * its.line * shade), vec3f(1.), its.line * exp(-level * level / 1.2));
}
`;

/**
 * The light washes the painting off the silk, from the rift and from the middle. It runs along the level threads: each of them takes it up a little sooner or later than its neighbours, and it comes to a
 * point in every one, azure at the tip, then pale, then white.
 */
export const BLEACH = `
${WHOLE}
${SPACE}
${NOISE}
${SILK}
/** How far a thread of light has come past a spot, and how much of its breadth it fills there. */
struct Lit { into: f32, cover: f32 }
fn litAt(p: vec2f, edge: f32, broad: f32, ahead: f32, seed: f32) -> Lit {
  // No thread is as heavy as the next.
  let line = (p.y + .011 * sin(p.y * 37. + seed) + .005 * sin(p.y * 91. + seed * 2.3)) / broad;
  let lead = pow(own(floor(line) + seed * 19.), 3.4) * ahead; let into = lead - edge;
  let pixels = broad * short(); let half_ = (.5 + 1. / pixels) * sqrt(clamp(into / .15, 0., 1.));
  return Lit(into, clamp((half_ - abs(fract(line) - .5)) * pixels + .5, 0., 1.) * step(0., into));
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = spotOf(in.at);
  // It breaks out along all of the rift, and runs faster along the threads than across them.
  let run = vec2f(.62, 1.); let rift = (its.source.zw - its.source.xy) * run; let from_ = (p - its.source.xy) * run;
  let along = clamp(dot(from_, rift) / dot(rift, rift), 0., 1.); let burst = length(from_ - rift * along) - its.reach.x * (1. - 1.6 * (along - .5) * (along - .5));
  let lens = abs(p.y) - its.reach.y * (1. - pow(abs(p.x) / its.reach.z, 2.6));
  // Where the two meet they run together.
  let k = clamp(.5 + .5 * (lens - burst) / .2, 0., 1.);
  let edge = mix(lens, burst, k) - .2 * k * (1. - k) + (noise(p * vec2f(.13, .8) + .3).r - .5) * .16;
  let fine = litAt(p, edge, 2.7 * frame.ratio / short(), .24, 1.); let broad = litAt(p, edge, 6. * frame.ratio / short(), .3, 5.);
  let into = max(fine.into * step(.01, fine.cover), broad.into * step(.01, broad.cover));
  let cover = max(fine.cover, broad.cover);
  var c = mix(AZURE, vec3f(.749, .902, 1.), smoothstep(0., .09, into));
  c = mix(c, linedSilk(in.at), smoothstep(.05, .2, into));
  // What it has not reached yet it shines upon.
  let glow = AZURE * .42 * exp(-max(edge, 0.) * 9.);
  return vec4f(dithered(c, in.at) * cover + glow * (1. - cover), cover);
}`;

/** What the page has written for the login, in one ink. Level edges may uncover it as they part. */
export const LEGENDS = `
${SPACE}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) y: f32 }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = its.area.xy + (corner - .5) * its.area.zw;
  return Between(clip((p + .5 * frame.pixels / short()) * short()), its.cell.xy + vec2f(corner.x, 1. - corner.y) * its.cell.zw, p.y);
}`;
export const LEGEND = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(picture)); let step_ = its.cell.zw * size / (its.area.zw * short());
  let cover = textureSampleLevel(picture, clamped, in.at, max(log2(max(step_.x, step_.y)), 0.)).r;
  let shown = clamp((its.within - abs(in.y)) * short() + .5, 0., 1.);
  return vec4f(its.ink.rgb, 1.) * cover * its.ink.a * shown;
}`;

/**
 * The world is woven again from the level line outwards: what is above it from the west and what is below it from the east, so that the two halves close like a taiji. The threads are azure at their tips, and
 * then sea and sky as they are painted. The land is bare silk for a moment, its lakes as well. Its strokes come in behind the threads, and from the north on the colours soak into it.
 */
export const WOVEN = `
${WHOLE}
${GEOGRAPHY}
${SPACE}
${NOISE}
${SILK}
const LAKES = array(${LAKES.map((lake) => vector(...lake)).join(', ')});
fn lightOf(at: vec2f, level: f32) -> f32 { return dot(textureSampleLevel(scene, clamped, at, level).rgb, vec3f(.299, .587, .114)); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = spotOf(in.at); let half_ = .5 * frame.pixels / short();
  // Its thread, which runs a little ahead of its neighbours or behind them, as the hairs of a brush do.
  let line = (p.y + .006 * sin(p.y * 83.)) * short() / (3. * frame.ratio); let row = floor(line); let aside = abs(fract(line) - .5);
  let lead = .2 * noise(vec2f(.17, p.y * .9)).r + .12 * noise(vec2f(.61, p.y * 3.7)).g + .13 * pow(own(row + 5.), 2.4);
  // Each half comes from its own side, and reaches a little way across the level line into the other one.
  let way = select(.5 - .5 * p.x / half_.x, .5 + .5 * p.x / half_.x, p.y > 0.); let high = abs(p.y) / half_.y;
  let into = its.weft * 2.5 - .5 + lead + max(-.9 * high - way, .62 * pow(own(row + 29.), 2.2) - 3.4 * high - 1.12 + way);
  let pixels = 3. * frame.ratio;
  let laid = select(0., clamp(((.5 + 1. / pixels) * sqrt(clamp(into / .05, 0., 1.)) - aside) * pixels + .5, 0., 1.), into > 0.);
  let white = dithered(linedSilk(in.at), in.at);
  if (laid <= 0.) { return vec4f(white, 1.); }

  let ground = frame.camera.xy + (in.at - .5) * frame.pixels * frame.camera.z;
  // Out at sea and beyond the wall this grows with the way to the coast. Only land has none.
  let shore = apart(sea, vec2f(ground.x - WORLD.x, WORLD.y - ground.y) / WORLD.z, 0.).g - ${float(SEA_SHORE.at)};
  let world = all(ground > vec2f(WORLD.x, WORLD.y - WORLD.z)) && all(ground < vec2f(WORLD.x + WORLD.z, WORLD.y));
  // No map tells what is land in the immortal realm, but there it is lighter than the sky, and so are the clouds that carry it.
  let realm = max(smoothstep(.07, .11, lightOf(in.at, 2.)), smoothstep(.15, .2, lightOf(in.at, 5.))) * smoothstep(150., 500., ground.y - WORLD.y);
  var lake = 0.;
  for (var i = 0; i < ${LAKES.length}; i++) { lake = max(lake, smoothstep(LAKES[i].z + 14., LAKES[i].z - 14., distance(ground, LAKES[i].xy))); }
  let land = max(select(realm, smoothstep(.034, .016, shore), world), lake);

  // What is left of the thread: its tip, and its round back for as long as it is fresh.
  let tip = exp(-into * 13.) * its.lit; let round_ = sqrt(max(0., 1. - aside * aside * 3.4)); let fresh = its.lit * exp(-into * 4.);
  var over_ = vec4f(AZURE, 1.) * tip * .85 + vec4f(0., .01, .03, 1.) * (1. - round_) * fresh * .8 * (1. - tip);

  if (land > 0. && its.ink < 1.2) {
    // Strokes are what is darker than all around it. They follow a little behind the threads.
    let around = lightOf(in.at, 3.4);
    let darker = around - lightOf(in.at, .6);
    let stroke = max(smoothstep(.016, .1, darker), .8 * smoothstep(.07, .34, darker / max(around, .05))) * smoothstep(.2, .95, into);
    let coast = select(0., smoothstep(.006, .016, shore) * smoothstep(.034, .022, shore), world) * (1. - lake);
    var c = bareSilk(in.at) * (.95 + .08 * (noise(p * vec2f(.5, 1.3) + .4).b - .5) - .1 * (1. - round_) * fresh);
    c = mix(c, vec3f(.10, .15, .25), max(stroke * .8, coast * .5));
    // The colours soak in from the north, and stand darker for a moment where the silk is just taking them up.
    let field = .5 * (.5 - .5 * p.y / half_.y) + .36 * clamp((noise(p * .55 + .2).r - .3) * 2.5, 0., 1.) + .1 * noise(p * 2.6).g + .04 * noise(p * 9.).b;
    let behind = its.ink - field; let soaked = smoothstep(0., .03, behind); let wet = exp(-pow((behind - .022) / .022, 2.));
    c = mix(c, textureSampleLevel(scene, clamped, in.at, 0.).rgb, soaked) * (1. - .24 * wet);
    let kept = land * (1. - smoothstep(.09, .2, behind));
    over_ = over_ * (1. - kept) + vec4f(mix(c, AZURE, tip * .5), 1.) * kept;
  }
  // The line of light burns between the two until both have come.
  let level = abs(p.y) * short() / frame.ratio; let core = its.line * exp(-level * level / 1.4);
  over_ = over_ * (1. - core) + vec4f(vec3f(core), core) + vec4f(vec3f(.62, .84, 1.) * its.line * .34 * exp(-level / 5.), 0.);
  return mix(vec4f(white, 1.), over_, laid);
}`;
