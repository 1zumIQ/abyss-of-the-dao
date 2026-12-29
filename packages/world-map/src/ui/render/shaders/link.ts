import { LINK } from '../../art/link';
import { SEA_SHORE } from '../../art/motion';
import { float, GEOGRAPHY, vector } from './numbers';
import { WHOLE } from './scene';

const NOISE = 'fn noise(at: vec2f) -> vec4f { return textureSampleLevel(grainMap, tiled, at, 0.); }';

/**
 * The hairline in the wall of heaven. Close by, the wall is drawn finer than it was painted: strands of its own light, which run south-west and part around the rift. What shows between them is
 * cold and runs the other way. While the reader is held here two streaks of the wall lead to it from either side.
 */
export const HAIRLINE = `
const STRANDS = ${vector(Math.cos(LINK.strands), Math.sin(LINK.strands))};
const LEANS = ${vector(Math.cos(LINK.leans), Math.sin(LINK.leans))};
const REACH = ${float(LINK.reach)};
${NOISE}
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
`;

/** What the login begins and ends with. */
const SILK = `
/** Bare silk in the light, a little greyer towards the corners. */
fn bareSilk(at: vec2f) -> vec3f { let corner = at - .5; return vec3f(.957, .974, .988) * (1. - .16 * dot(corner, corner) - .05 * smoothstep(.1, 1.1, length(spotOf(at)))); }
/** The silk with the level line of light on it that the login leaves. */
fn linedSilk(at: vec2f) -> vec3f {
  let p = spotOf(at); let level = abs(p.y) * short() / frame.ratio;
  let shade = (exp(-level * level / 5.) + .34 * exp(-level * level / 900.)) * smoothstep(1., .3, abs(p.x) / (.2 + 1.4 * its.line));
  return mix(mix(bareSilk(at), vec3f(.30, .67, .93), .62 * its.line * shade), vec3f(1.), its.line * exp(-level * level / 1.2));
}
`;

/** The light washes the painting off the silk along its own threads, from the rift and from the middle. */
export const BLEACH = `
${WHOLE}
${SPACE}
${NOISE}
${SILK}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = spotOf(in.at);
  // How far a spot is from the edge of the light. Each thread takes it up a little sooner or later than its neighbours.
  let far = noise(p * .55 + .3).r - .5; let thread = own(floor(p.y * short() / (2.6 * frame.ratio)) + 17.) - .5;
  let burst = distance(p, its.source) - its.reach.x;
  let lens = abs(p.y) - its.reach.y * (1. - pow(abs(p.x) / its.reach.z, 2.));
  let k = clamp(.5 + .5 * (lens - burst) / .2, 0., 1.);
  let edge = mix(lens, burst, k) - .2 * k * (1. - k) + far * .16 + thread * .06;
  let lit = smoothstep(.0, -.012, edge);
  let c = mix(vec3f(.247, .561, .878), mix(vec3f(.749, .902, 1.), linedSilk(in.at), smoothstep(-.05, -.16, edge)), smoothstep(0., -.06, edge));
  return vec4f(dithered(c, in.at), 1.) * lit;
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
 * How the weft goes in: row by row from the level line outwards, each shot from the other side than the last. Gives how far ahead of its shuttle a spot still is, in widths of the picture, below 0
 * once that has gone by.
 */
const WEFT = `
fn aheadOf(p: vec2f, weft: f32) -> f32 {
  let half_ = .5 * frame.pixels / short(); let row = floor(p.y * short() / (3.2 * frame.ratio));
  let from_ = select(-1., 1., wrapped(row, 2.) < 1.); let far = abs(p.y) / half_.y;
  let shot = weft * 1.77 - far * 1.1 - .12 * own(row + 5.);
  return (p.x * from_ / half_.x + 1.) * .5 - shot / .42;
}`;

/** The way back into the painting: from the white horizon outwards the weft goes in row by row, sea and sky first. The land is bare silk for a moment, then it takes its ink, the darkest strokes first, and last its colours. */
export const WOVEN = `
${WHOLE}
${GEOGRAPHY}
${SPACE}
${NOISE}
${SILK}
${WEFT}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = spotOf(in.at); let ahead = aheadOf(p, its.weft);
  if (ahead > 0.) { return vec4f(dithered(linedSilk(in.at), in.at), 1.); }
  let ground = frame.camera.xy + (in.at - .5) * frame.pixels * frame.camera.z;
  let sea_ = apart(sea, vec2f(ground.x - WORLD.x, WORLD.y - ground.y) / WORLD.z, 0.).rg;
  // Out at sea and beyond the wall this grows with the way to the coast. Only land has none.
  let shore = sea_.g - ${float(SEA_SHORE.at)};
  let world = all(ground > vec2f(WORLD.x, WORLD.y - WORLD.z)) && all(ground < vec2f(WORLD.x + WORLD.z, WORLD.y));
  let land = select(0., smoothstep(.034, .016, shore), world);
  let fresh = exp(ahead * 7.) * .5 * its.lit;
  let paint = textureSampleLevel(scene, clamped, in.at, 0.).rgb;
  let light = dot(paint, vec3f(.299, .587, .114)); let around = dot(textureSampleLevel(scene, clamped, in.at, 4.5).rgb, vec3f(.299, .587, .114));
  // Ink first where the brush was darkest against what lies around it.
  let depth = clamp(.5 + (light - around) * 3.2, 0., 1.) * .8 + .2 * noise(p * 1.3).r;
  let inked = smoothstep(depth, depth + .22, its.ink * 1.3);
  let coloured = smoothstep(.45, 1., its.ink * 1.15 + .25 * (noise(p * .9 + .4).g - .5));
  let silk = bareSilk(in.at) * (.955 + .045 * noise(p * .7 + .1).r);
  let grey = vec3f(light) * vec3f(.86, .95, 1.08);
  var drawn = mix(silk, mix(grey, paint, coloured), inked);
  let kept = land * (1. - smoothstep(.85, 1., its.ink) * coloured);
  return vec4f(drawn * kept + vec3f(.6, .74, .86) * fresh * (1. - land) * .55, max(kept, fresh * .3 * (1. - land)));
}`;
