import { DUST_SPEED, SWEEP } from '../../life/monk';
import { SHAPES } from '../contract';
import { OPEN } from './living';
import { float, vector } from './numbers';

/**
 * How a mote flies. Its whole flight follows from its seed and the time. Weather fills
 * the screen; a place's own motes stay around it. Gusts move all of them together, and
 * each sways in its own way as well.
 */
const FLIGHT = `
var<private> seed: vec4f;
/** Where a mote is at a time, in pixels, and how much of it shows. */
fn flight(t: f32) -> vec3f {
  let near = .35 + .65 * seed.z; let gust = sin(t * .43 + seed.y * 2.) + .6 * sin(t * .97 + seed.x * 3.) + .35 * sin(t * 1.9 + seed.w * 6.);
  if (its.around.z <= 0.) {
    // Each goes its own way, a little steeper or flatter than the others.
    let own_ = its.speed + abs(its.speed.x) * vec2f(seed.w - .5, (seed.x - .5) * .5) * .7;
    var p = seed.xy * frame.pixels + (own_ * frame.ratio * t + its.pan) * near + its.sway * frame.ratio * vec2f(sin(t * (.4 + seed.w) + seed.x * 40.) + gust * .4, gust * .15);
    return vec3f(wrapped2(p, frame.pixels + 160.) - 80., near * (.55 + .45 * sin(t * (.6 + seed.y * 1.8) + seed.w * 40.)));
  }
  if (its.spin != 0.) {
    // They circle the place, some high and some low, dimmer on the far side of the round, and with a speed upward they wind up.
    let a = seed.x * 6.2832 + its.spin * t * (.6 + .7 * seed.w); let r = .30 + .62 * sqrt(seed.y); let high = fract(seed.z + t * its.speed.y * .1);
    var p = vec2f(cos(a) * r, sin(a) * r * .42 + (high - .5) * mix(.7, 1.8, step(.001, its.speed.y))) + its.sway * vec2f(sin(t * .7 + seed.y * 40.), cos(t * .9 + seed.x * 40.)) * .05;
    // Those that wind upward come and go at the ends of their way.
    return vec3f(its.around.xy + p * its.around.z, (.62 - .38 * sin(a)) * mix(1., sin(3.1416 * high), step(.001, its.speed.y)));
  }
  let life = fract(seed.w + t * (.05 + .06 * seed.z));
  var p = (seed.xy * 2. - 1.) * vec2f(.95, .72) + its.speed * (life - .5) * near;
  p += its.sway * .10 * vec2f(sin(6.283 * (life * 1.4 + seed.x)) + gust * .55, cos(6.283 * (life + seed.y)));
  return vec3f(its.around.xy + p * its.around.z, sin(3.1416 * life) * smoothstep(1.2, .55, length(p)));
}`;

/** A spot of light or a grain, drawn out along the way it flies. */
export const SPARKS = `${FLIGHT}
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f,
  @location(1) trace: vec2f,                          // pixels behind its head, and to the side
  @location(2) @interpolate(flat) shine: f32,
  @location(3) @interpolate(flat) own: vec4f,         // three of its numbers, and half its width in pixels
  @location(4) @interpolate(flat) run: f32,           // pixels of its way that it draws out
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) numbers: vec4f) -> Between {
  seed = numbers;
  let p = flight(its.time);
  let trail = ${vector(...SWEEP)} * (${float(DUST_SPEED)} * its.drawn * frame.ratio * (.35 + .65 * seed.z));
  let way = mix(p.xy - flight(its.time - its.drawn).xy, trail, its.sweep);
  // Weather that leaves the screen on one side comes in on the other, which is no flight across it.
  let run = select(length(way), 0., length(way) > 200. * frame.ratio);
  let along = select(vec2f(1., 0.), way / run, run > .01);
  // A spark's soft edge belongs to it too. A subpixel spark covers only a share of the pixel.
  let edge = select(1., frame.detail / frame.ratio, its.around.z > 0.);
  let radius = max(1.2 * edge, its.size * (.35 + .65 * seed.z) * .5) + edge;
  let broad = max(1., radius);
  let at = corner * 2. - 1.;
  let trace = vec2f(run * .5 - at.x * (broad + run * .5), at.y * broad);
  return Between(clip(p.xy + vec2f(-along.y, along.x) * trace.y - along * trace.x), at, trace, p.z * its.amount * min(1., radius * radius), vec4f(seed.xzw, broad), run);
}`;

export const SPARK = `
var<private> pixel: vec2f;
${OPEN}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  pixel = pixelOf(in.position);
  let at = in.at; let trace = in.trace; let own = in.own; let run = in.run;
  let r = length(at); var a = 0.;
  var c = its.hue;
  if (its.shape == ${SHAPES.glow[1]}) {
    a = (pow(max(0., 1. - r), 2.4) + .8 * smoothstep(.30, .0, r)) * (.7 + .3 * sin(its.time * (1.1 + own.x * 2.) + own.z * 40.));
    c = mix(its.hue, vec3f(1.), .55 * smoothstep(.35, 0., r));
  } else if (its.shape == ${SHAPES.snow[1]}) {
    a = smoothstep(1., mix(.45, 0., max(its.soft, own.y * .5)), r) * mix(1., .45, its.soft);
  } else if (its.shape == ${SHAPES.ember[1]}) {
    // It cools from its head to the end of its streak, and gutters.
    let beat = .4 + .6 * textureSample(grainMap, tiled, vec2f(its.time * .9 + own.z * 7., own.x)).r; let back = clamp(trace.x / max(run, 1.), 0., 1.);
    let d = length(vec2f(min(trace.x, 0.), trace.y)) / own.w; let thin = mix(.5, .16, back);
    a = exp(-d * d / (thin * thin)) * (1. - back) * (1. - back) * 1.4 + exp(-dot(trace, trace) / (own.w * own.w) * 3.) * .5;
    a *= beat * 1.3 * smoothstep(1., .7, abs(at.y));
    c = mix(its.second, mix(its.hue, vec3f(1., .94, .78), .6 * exp(-d * d * 14.) * (1. - back)), clamp((1.1 - back) * beat * 1.5, 0., 1.));
  } else if (its.shape == ${SHAPES.star[1]}) {
    let beat = pow(.5 + .5 * sin(its.time * (.8 + own.x * 1.9) + own.z * 50.), 3.);
    let q = abs(at);
    a = exp(-r * r * 40.) * 1.3 + (exp(-q.y * q.y * own.w * own.w * .9 - q.x * 3.5) + exp(-q.x * q.x * own.w * own.w * .9 - q.y * 3.5)) * .7 * beat * smoothstep(1., .5, r);
    a *= .25 + beat;
    c = mix(its.hue, vec3f(1.), exp(-r * 8.) * .7);
  } else if (its.shape == ${SHAPES.wisp[1]}) {
    // A will-o'-the-wisp: a small soft flame whose tip bends and wavers as it drifts.
    let h = at.y * .5 + .5; let t = its.time * (.8 + .5 * own.x) + own.z * 40.;
    let n = textureSample(grainMap, tiled, vec2f(own.z + t * .05, h * .28 - t * .17));
    let x = at.x + ((n.r - .5) * 1.5 + .4 * sin(t * .8)) * h * h; let broad = .07 + .20 * smoothstep(.75, .15, h);
    let body = exp(-x * x / (broad * broad) * 1.3) * smoothstep(.04, .24, h) * smoothstep(1., .3, h + (n.g - .5) * .5); let core = exp(-(x * x * 60. + (h - .28) * (h - .28) * 110.));
    a = (body * .75 + core * 1.1 + exp(-r * r * 4.) * .22 * smoothstep(1., .6, r)) * (.7 + .5 * n.b);
    c = mix(its.hue, vec3f(1.), .65 * core);
    // The small ones are far away, and what stands there hides them.
    a *= open(own.y);
  } else {
    // Sand flies over the dunes, and is lost before dark rock.
    a = exp(-at.y * at.y * 5.) * smoothstep(1., .0, abs(at.x)) * .8 * smoothstep(.22, .52, textureSampleLevel(scene, clamped, pixel / frame.pixels, 5.).r);
  }
  a = min(a * in.shine, 1.);
  return vec4f(c * a, a * max(its.solid, max(c.r, max(c.g, c.b)) * .85));
}`;

export const SHEET_BETWEEN = `
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) shine: f32,
  @location(2) light: vec2f,    // how squarely it meets the light, and which side it shows
}`;

/** Petals, leaves and paper slips: a small bent sheet that tumbles in space. */
export const SHEETS = `${FLIGHT}${SHEET_BETWEEN}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) numbers: vec4f) -> Between {
  seed = numbers;
  let p = flight(its.time);
  let paper = its.shape == ${SHAPES.paper[1]};
  let own = seed.x * 6.283; let beat = its.time * (.7 + seed.y * .9); let cup = select(.38, .10, paper);
  let at = corner * 2. - 1.;
  // It rolls about its length, swings like a falling leaf, and slowly turns about.
  let roll = beat * select(1.7, .9, paper) + own * 3.; let pitch = sin(beat * 1.1 + own) * .9 + .4; let yaw = its.time * (seed.w - .5) * 1.2 + own + its.spin * its.time;
  let wave = at.y * 2.4 + beat * 2.;
  let s = vec3f(at.x * select(.80, .42, paper), at.y, cup * at.x * at.x - select(.30 * at.y * at.y, .16 * sin(wave), paper));
  var n = normalize(vec3f(-2. * cup * at.x, select(.60 * at.y, .38 * cos(wave), paper), 1.));
  let turn = mat3x3f(cos(yaw), sin(yaw), 0., -sin(yaw), cos(yaw), 0., 0., 0., 1.)
    * mat3x3f(1., 0., 0., 0., cos(pitch), sin(pitch), 0., -sin(pitch), cos(pitch))
    * mat3x3f(cos(roll), 0., -sin(roll), 0., 1., 0., sin(roll), 0., cos(roll));
  n = turn * n;
  let light = vec2f(dot(n * sign(n.z), normalize(vec3f(-.45, .65, .6))), n.z);
  return Between(clip(p.xy + (turn * s).xy * its.size * (.45 + .55 * seed.z) * .5), at, p.z * its.amount, light);
}`;

export const SHEET = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let at = in.at; let light = in.light;
  let v = at.y * .5 + .5; let u = abs(at.x); var inside: f32;
  var c: vec3f; var under = its.second;
  if (its.shape == ${SHAPES.petal[1]}) {
    // Narrow where it grew, broad and notched at its tip, and deeper in colour towards its root.
    inside = min(.95 * pow(max(sin(3.1416 * pow(v, .72)), 0.), .5) - u, .92 + .07 * smoothstep(0., .4, u) - v);
    c = mix(its.second, its.hue, smoothstep(.05, .75, v + u * .15)) * (1. - .07 * smoothstep(.4, 1., sin(at.x / (.25 + v) * 11.)) * smoothstep(.9, .3, v));
  } else if (its.shape == ${SHAPES.leaf[1]}) {
    inside = .62 * pow(max(sin(3.1416 * v), 0.), .85) - u;
    c = mix(its.hue, its.second, .5 * smoothstep(.06, .0, u) + .22 * smoothstep(.55, 1., sin((v * 1.4 - u * .8) * 26.)));
  } else {
    // Strokes of cinnabar that say nothing.
    let ink = smoothstep(.10, .03, abs(at.x - .32 * sin(at.y * 7.) * (1. - at.y * at.y))) * step(abs(at.y), .74) + smoothstep(.05, .015, abs(abs(at.y) - .82)) * step(u, .62);
    inside = min(1. - u, 1. - abs(at.y)) * .5;
    c = mix(its.hue, its.second, .75 * min(ink, 1.));
    under = c * .6;
  }
  let blur = max(fwidth(inside), .001) * 1.1 + its.soft * .55;
  // Thin things let light through, so their shaded side only deepens.
  c = select(mix(c, under, .30), mix(c, vec3f(1.), .16), light.y > 0.);
  c *= .74 + .42 * clamp(light.x, 0., 1.) + .10 * pow(clamp(light.x, 0., 1.), 8.);
  // Where it bends out of sight its edge would be ragged, so it thins there.
  let a = smoothstep(-blur * .3, blur, inside) * mix(1., .55, its.soft) * min(in.shine * 1.5, 1.) * its.solid * smoothstep(0., .16, abs(light.y));
  return vec4f(min(c, vec3f(1.)) * a, a);
}`;

/** Cranes on their round: where the joints of a bird's wings are on screen, from the way it heads and the beat of its wings. */
export const BIRDS = `
struct Between {
  @builtin(position) position: vec4f, @location(0) p: vec2f,
  @location(1) @interpolate(flat) left: vec4f, @location(2) @interpolate(flat) right: vec4f,      // the inner and the outer half of each wing
  @location(3) @interpolate(flat) ahead: vec3f,       // the way it heads, and half its span in pixels
  @location(4) @interpolate(flat) near: f32,          // 0 on the far side of the round, where peaks and roofs hide it, 1 on the near side
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let a = (its.turn + (seed.x - .5) * .09) * 6.2832;
  let near = .5 - .5 * sin(a);
  let span = its.size * (.8 + .4 * seed.z) * (.74 + .26 * near) * .5;
  var q = its.around.xy + vec2f(cos(a), sin(a) * its.squash) * its.around.z * (1. + (seed.y - .5) * .28);
  q += vec2f(sin(frame.time * .31 + seed.w * 9.), cos(frame.time * .43 + seed.x * 9.)) * span * .8 + vec2f(0., (seed.w - .5) * span * 5.);
  let g = vec2f(-sin(a), cos(a)) * its.way; let flat_ = vec2f(1., .5); let up = vec2f(0., .87); let aside = vec2f(g.y, -g.x) * flat_;
  // They beat for a while and glide for a while, banking into the turn.
  let beat = frame.time * (5.2 + seed.y) + seed.x * 30.; let glide = smoothstep(-.2, .5, sin(frame.time * .37 + seed.z * 20.)); let bank = .22 * its.way;
  let inner = mix(.62 * sin(beat), .10, glide); let outer = mix(.75 * sin(beat - .8), -.06, glide);
  let right = vec4f(aside * cos(inner - bank) + up * sin(inner - bank), aside * cos(outer - bank) + up * sin(outer - bank));
  let left = vec4f(-aside * cos(inner + bank) + up * sin(inner + bank), -aside * cos(outer + bank) + up * sin(outer + bank));
  let p = (corner * 2. - 1.) * 1.15;
  return Between(clip(q + p * span), p, left, right, vec3f(g * flat_, span), near);
}`;

export const BIRD = `
var<private> pixel: vec2f; var<private> p: vec2f; var<private> ahead: vec3f;
${OPEN}
/** How far inside a tapering limb the point is. */
fn limb(begin: vec2f, to: vec2f, r0: f32, r1: f32) -> f32 {
  let q = p - begin; let d = to - begin;
  let t = clamp(dot(q, d) / dot(d, d), 0., 1.);
  return mix(r0, r1, t) - length(q - d * t);
}
/** How far inside half a wing the point is, and where along it, from the joint it starts at and its edges at both ends. */
fn wing(begin: vec2f, run: vec2f, lead: vec2f, trail: vec2f) -> vec2f {
  let f = ahead.xy; let q = p - begin;
  var whole = f.x * run.y - f.y * run.x;
  whole = select(whole, .03, abs(whole) < .03);
  let along = (f.x * q.y - f.y * q.x) / whole; let fore = (q.x * run.y - q.y * run.x) / whole;
  let inside = min(mix(lead.x, lead.y, along) - fore, fore + mix(trail.x, trail.y, along * along));
  return vec2f(min(inside, min(along + .03, 1.03 - along) * .5) * min(1., abs(whole) * 2.), along);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  pixel = pixelOf(in.position);
  p = in.p;
  ahead = in.ahead;
  let f = ahead.xy; let shoulder = f * .06;
  var white = max(limb(-f * .26, f * .22, .035, .062), limb(f * .2, f * .66, .034, .016)); let dark = max(limb(-f * .22, -f * .66, .014, .008), limb(f * .66, f * .80, .016, .004)); var ink = 0.;
  for (var side = 0; side < 2; side++) {
    let w = select(in.right, in.left, side == 0);
    let a = wing(shoulder, w.xy * .46, vec2f(.10, .15), vec2f(.17, .17)); let b = wing(shoulder + w.xy * .46, w.zw * .54, vec2f(.15, -.02), vec2f(.17, .05));
    white = max(white, max(a.x, b.x));
    ink = max(ink, clamp(.5 + b.x * ahead.z, 0., 1.) * smoothstep(.35, .75, b.y));
  }
  ink = max(ink, clamp(.5 + dark * ahead.z, 0., 1.));
  let a = clamp(.5 + max(white, dark) * ahead.z, 0., 1.) * its.amount * open(in.near);
  return vec4f(its.hue * mix(1., .16, ink) * a, a);
}`;
