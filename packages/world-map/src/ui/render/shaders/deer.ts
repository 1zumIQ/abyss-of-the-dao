import { LAST_MOMENT } from '../contract';
import { float } from './numbers';

/** What belongs to the beast lies in the same light as the painting, which gets darker towards the edges of the canvas. When it grows dark, it keeps a little more of the light than the land does. */
const AIRY = `
fn shaded(c: vec3f, position: vec4f) -> vec3f {
  let v = pixelOf(position) / frame.pixels - .5; let dim = mix(vec3f((c.r + c.g + c.b) / 3.), c, .90) * vec3f(.85, .88, .90);
  return mix(c, dim, frame.dusk) * (1. - .30 * dot(v, v));
}
fn noise(p: vec2f, level: f32) -> vec4f { return textureSampleLevel(grainMap, tiled, p, level); }`;

/** What was filmed: its colours in the left half of every picture, and how much of it there is in the right half. */
export const PLAYED = `
${AIRY}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let half_ = 1. / f32(textureDimensions(picture).x); let x = clamp(in.at.x * .5, half_, .5 - half_);
  // What is nothing at all is written down as a little more than that.
  let a = clamp((textureSampleLevel(picture, clamped, vec2f(x + .5, in.at.y), 0.).g - .014) / .972, 0., 1.);
  return vec4f(shaded(min(textureSampleLevel(picture, clamped, vec2f(x, in.at.y), 0.).rgb, vec3f(a)), in.position), a) * its.opacity;
}`;

/** The beast as it stands, finer than any film shows it. The wind is in its crown, and in nothing else. `shade` is how much of the shadow on the land is its own: a film that shows beside it throws the same. */
export const STANDING = `
${AIRY}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let high = smoothstep(.36, .02, in.at.y) * its.loose; let own = noise(in.at * vec2f(.9, .7), 1.).b * 6.;
  let gust = noise(vec2f(in.at.x * .35 - .021 * frame.time, .3), 3.).r - .42;
  let sway = vec2f(gust * .016 + .0016 * sin(frame.time * 1.3 + own), .0011 * sin(frame.time * 1.7 + own * 1.4)) * high;
  let c = textureSample(picture, clamped, in.at - sway); let shadow = smoothstep(.10, .02, max(c.r, max(c.g, c.b))) * step(c.a, .62);
  return vec4f(shaded(c.rgb, in.position), c.a) * its.opacity * mix(1., its.shade, shadow);
}`;

/**
 * Land that takes the place of what the tiles show, every spot just before its own time, so that all of it is there in the last moment. That time is chosen so that rock or dust hides it just then. Where nothing
 * is new but the beast itself, that time is a little after the last moment.
 */
export const RENEWED = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // Of the scenes that count the first one in which it changes.
  let own = textureSampleLevel(home, clamped, in.at, 0.).rgb / ${float(LAST_MOMENT)} + 9. * (1. - its.by); let late = min(own.r, min(own.g, own.b));
  let edge = min(in.at, 1. - in.at);
  let come = smoothstep(late - .032, late, its.since) * step(late, max(1.004, its.since)) * smoothstep(0., .03, min(edge.x, edge.y));
  return vec4f(textureSample(picture, clamped, in.at).rgb, 1.) * come * its.opacity;
}`;

/**
 * An eye that opens in a little lake. Rings run out over the water, and under that the bottom falls away into a deep green, with a rift of darkness lying across it. It keeps to its painted shore, where nothing
 * of it is seen, and shows through moving water, so that no line of it is ever quite still.
 */
export const LID = `
struct Between { @builtin(position) position: vec4f, @location(0) q: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let q = (corner * 2. - 1.) * vec2f(1.3, 1.4); let p = q * its.eye.zw;
  return Between(clip(its.eye.xy + vec2f(p.x * its.leans.x - p.y * its.leans.y, p.x * its.leans.y + p.y * its.leans.x)), q);
}`;
export const GAZE = `
${AIRY}
/** How far out a spot is, 0 in the middle of the lake and 1 at its shore. */
fn outward(q: vec2f) -> f32 {
  let a = atan2(q.y, q.x); var shore = 1.;
  for (var i = 0; i < 3; i++) { let w = its.shore[i]; let k = f32(i * 2 + 1) * a; shore += w.x * cos(k) + w.y * sin(k) + w.z * cos(k + a) + w.w * sin(k + a); }
  return length(q) / shore;
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let t = frame.time; let q = in.q; let r = outward(q); let water = smoothstep(1., .93, r); let open = its.open;
  // Rings set out one after another and die away before they reach the shore.
  var ring = 0.; var lean = vec2f(0.);
  for (var i = 0; i < 4; i++) {
    let age = its.rung - f32(i) * .62; if (age <= 0.) { continue; }
    let off = r - age * .62; let w = exp(-off * off * 110.) * exp(-age * .75); ring += w * sin(off * 34.); lean += q / max(r, .05) * w * cos(off * 34.);
  }
  let wave = noise(q * vec2f(.31, .13) + vec2f(.011, .019) * t, 0.).rg - .5; let fine = noise(q * vec2f(1.1, .33) - vec2f(.017, .012) * t, 0.).rg - .5;
  let s = q + (wave * vec2f(.10, .26) + fine * vec2f(.03, .09)) + lean * .12 - vec2f(.17 * its.looks, .03); let d = length(s);
  // The bottom falls away from the middle outwards, and leaves the painted water as it is along the shore.
  let deep = smoothstep(.98, .28, r + .10 * wave.x) * smoothstep(0., .45, open - .30 * r); let strands = noise(vec2f(atan2(s.y, s.x) * 1.9, d * .21 - .006 * t), 0.).r;
  // A deer has a pupil that lies across its eye. This one is a rift, which widens as it wakes.
  let slit = pow(abs(s.x) / .50, 2.4) + pow(abs(s.y) / (.05 + .23 * open), 1.8); let rift = smoothstep(1.35, .45, slit) * smoothstep(.25, .8, open);
  let glows = smoothstep(.92, .30, d) * (.62 + .60 * strands) * deep; let rim = exp(-pow((slit - 1.55) / .62, 2.)) * deep * smoothstep(.35, 1., open);
  var c = mix(vec3f(.004, .064, .058), vec3f(.026, .305, .222), glows); c += vec3f(.10, .42, .29) * rim * (.45 + .55 * strands); c = mix(c, vec3f(.001, .014, .017), rift);
  let depth = clamp(deep * .92 + rift * .5, 0., .95) * water;
  let light = max(ring, 0.) * .42 * water; let dark = max(-ring, 0.) * .26 * water;
  return vec4f(shaded(c, in.position), 1.) * depth + vec4f(vec3f(.60, .84, .78) * light, light * .30 + dark) * (1. - .4 * depth);
}`;

/** How a flock leaves the trees: every bird from a spot of its own, up in a scare and then away on the wind, each at its own pace. */
export const FLOCK = `
struct Between {
  @builtin(position) position: vec4f, @location(0) p: vec2f,
  @location(1) @interpolate(flat) left: vec4f, @location(2) @interpolate(flat) right: vec4f, @location(3) @interpolate(flat) ahead: vec3f, @location(4) @interpolate(flat) near: f32,
}
fn flown(seed: vec4f, t: f32) -> vec2f {
  let out = mix(-1., 1., seed.x); let swift = .75 + .5 * seed.y; let up = 1. - exp(-t * 1.5 * swift);
  return vec2f(out * (60. + 210. * up) + its.wind.x * t * swift + 26. * sin(t * 1.3 + seed.w * 9.), (130. + 260. * seed.z) * up + its.wind.y * t * swift + 16. * sin(t * 1.9 + seed.x * 7.));
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let t = its.since - seed.w * its.spread; let shown = smoothstep(0., .25, t) * smoothstep(its.lasts, its.lasts - 1.8, t);
  let spot = its.from_.xy + (seed.xz - .5) * its.from_.zw + flown(seed, max(t, 0.)); let way = flown(seed, max(t, 0.) + .06) - flown(seed, max(t, 0.)); let g = way / max(length(way), .001);
  let scared = exp(-max(t, 0.) * .5); let beat = frame.time * mix(6.5, 15., scared) * (.85 + .3 * seed.y) + seed.x * 30.; let glide = smoothstep(-.1, .6, sin(frame.time * .5 + seed.z * 20.)) * (1. - scared); let bank = -.22 * g.x;
  let flat_ = vec2f(1., .5); let up = vec2f(0., .87); let aside = vec2f(g.y, -g.x) * flat_; let inner = mix(.80 * sin(beat), .10, glide); let outer = mix(.95 * sin(beat - .8), -.06, glide);
  let right = vec4f(aside * cos(inner - bank) + up * sin(inner - bank), aside * cos(outer - bank) + up * sin(outer - bank)); let left = vec4f(-aside * cos(inner + bank) + up * sin(inner + bank), -aside * cos(outer + bank) + up * sin(outer + bank));
  let span = its.size * (.75 + .5 * seed.y) * .5 * shown; let p = (corner * 2. - 1.) * 1.15;
  return Between(clip(its.origin + spot * frame.scale + p * span), p, left, right, vec3f(g * flat_, span), 1.);
}`;

/**
 * Pollen and seeds of ten thousand years. They are shaken off the crowns, sink, and are taken along by the wind, each over one of the valleys that lead away from here.
 */
export const SEEDS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) shine: f32, @location(2) @interpolate(flat) own: f32, @location(3) @interpolate(flat) veil: f32 }
fn valley(way: i32, along: f32) -> vec2f { let far = clamp(along, 0., 2.999); let i = i32(far); let a = its.valleys[way * 2 + i / 2]; let b = its.valleys[way * 2 + (i + 1) / 2]; let p = select(a.xy, a.zw, i % 2 == 1); let q = select(b.zw, b.xy, i % 2 == 1); let s = fract(far); return mix(p, q, s); }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) begins: vec4f, @location(2) seed: vec4f) -> Between {
  let veil = step(40., begins.w); let t = its.since - begins.z; let way = i32(seed.x * 5.999); let slow = 1. / (7. + 5. * seed.y); let along = max(t - .8, 0.) * slow;
  let drift = vec2f(sin(t * .7 + seed.w * 40.) + .5 * sin(t * 1.7 + seed.x * 30.), cos(t * .6 + seed.y * 40.) * .6); let wide = (vec2f(seed.w, fract(seed.w * 7.3)) - .5) * (190. + 260. * along) * vec2f(1., .55);
  let first = begins.xy + vec2f((seed.y - .5) * 190. * smoothstep(0., 2.5, t), -34. * t - 26. * t * t * exp(-t * .5)); let p = mix(first, valley(way, along * 3.) + wide, smoothstep(.2, 3.6, t)) + drift * (8. + 22. * along);
  let shows = step(0., t) * smoothstep(0., .5, t) * smoothstep(1., .72, along) * mix(.45 + .55 * sin(frame.time * (1.2 + seed.y * 2.4) + seed.w * 60.), 1., veil); let half_ = max(begins.w * frame.scale, 1.4 * frame.ratio);
  return Between(clip(its.origin + p * frame.scale + (corner * 2. - 1.) * half_ * 2.6), corner * 2. - 1., shows, seed.z, veil);
}`;
export const SEED = `
${AIRY}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let r = length(in.at); let c = mix(vec3f(.70, .92, .46), vec3f(1., .88, .52), in.own);
  // The finest of it is only a breath of gold in the air.
  if (in.veil > .5) { let drifts = noise(in.at * vec2f(.22, .34) + in.own * 7. + vec2f(.02, .01) * its.since, 1.); let m = smoothstep(1., .1, r) * smoothstep(.34, .80, drifts.r * .6 + drifts.g * .4) * in.shine * its.amount; return vec4f(c * vec3f(1., .86, .72), .7) * m * .034; }
  let a = (exp(-r * r * 26.) * 1.1 + exp(-r * r * 5.) * .30 * smoothstep(1., .5, r)) * in.shine * its.amount;
  return vec4f(mix(c, vec3f(1.), exp(-r * r * 40.) * .6), .45) * a;
}`;
