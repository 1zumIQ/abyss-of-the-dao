import { MONK_SHEET } from '../../art/monk';
import { MONK_TIME, SWEEP } from '../../life/monk';
import { float, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE, THROUGH } from './tiles';

const { down, rest } = MONK_SHEET;
/** The centre of the paving comes into focus first. Leave the ends to the old stone. */
const GATE = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let c = textureSample(picture, clamped, in.at).rgb;
  let edge = min(in.at, 1. - in.at);
  let rim = smoothstep(vec2f(.01), vec2f(.17), edge);
  let a = rim.x * rim.y * its.opacity;
  return vec4f(c * a, a);
}`;

/** The leaves lie along the two kerbs or in a small drift ahead of the broom. A few more flutter down from the tree. */
const LEAVES = `
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) dye: vec4f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let t = frame.time;
  let beat = t * (1.6 + seed.z) + seed.w * 41.;
  let curb = seed.w < .46;
  let x = select(-3.9 + 3.3 * (seed.x + seed.z - 1.), seed.x * 18. - 8., curb);
  let y = -x * .17 + select(-.39, sign(seed.z - .5) * 1.13, curb) + (seed.y - .5) * 1.14;
  var base = vec2f(x, y);
  var lift = 0.;
  var alpha = its.opacity;
  var turn = 0.;
  if (seed.w > .84) {
    let age = fract(seed.y + t * (.13 + seed.w * .08));
    lift = (1. - age) * (6.7 + 5. * seed.x);
    base += vec2f(lift * .97 + 1.24 * sin(beat), .65 * cos(beat * .8));
    turn = beat;
    alpha *= frame.alive * smoothstep(0., .13, age) * smoothstep(1., .86, age);
  } else {
    // A small stir at every pass of the broom.
    let brush = 1. - min(1., its.pose / ${float(rest)}) + smoothstep(${float(MONK_SHEET.stroke)}, ${float(down)}, its.pose);
    let touch = smoothstep(1.3, .0, abs(x + 1.4 + 2. * brush)) * brush;
    lift = touch * (.06 + .31 * seed.y);
    base.x -= touch * .69;
    // Closer leaves rise first. A turn in the air, a bounce, then one settles on edge.
    let age = clamp((its.gaze - .13 * seed.w) / (.66 + .63 * seed.z), 0., 1.);
    let spread = age * (2. - age) * smoothstep(3.45 + .44 * seed.x, 1.45, its.gaze);
    let bounce = clamp((its.gaze - .13 * seed.w - .66 - .63 * seed.z) * 4.8, 0., 1.);
    let leap = 4. * age * (1. - age) + .42 * bounce * (1. - bounce);
    let sign_ = sign(x + 1.5);
    base += spread * vec2f(sign_ * (.54 + seed.z * 3.4), (seed.w - .5) * 1.5) + vec2f(.43 * leap * sin(beat), 0.);
    lift += leap * (1. + seed.y * 3.4);
    turn = age * 6.283185 * (1. + step(.5, seed.x)) + spread * .73;
  }

  // Even the leaves still aloft go the way of the straw.
  let age = max(0., its.since - ${float(MONK_TIME.begin)} - .14 - seed.z * .36);
  let swept = smoothstep(0., 1.6, age);
  let wake = 1. - smoothstep(5., 6., age);
  base += ${vector(...SWEEP)} * swept * (12. + 25. * seed.y) * wake;
  lift += sin(swept * 3.14159) * (1.6 + seed.x * 4.);
  turn += 15. * swept * wake;
  alpha *= 1. - smoothstep(.53, 1., swept) * (1. - smoothstep(6., 6.7, age));

  let yaw = seed.x * 13. + turn;
  let roll = min(1., max(0., lift) * 2.) * cos(beat + turn);
  let at = corner * 2. - 1.;
  let radius = (.14 + .12 * seed.z) * frame.scale;
  let shine = .5 + .46 * roll;
  var colour = mix(vec3f(.61, .29, .07), vec3f(1., .77, .22), seed.z * .55 + .56 * shine);
  var spot = vec2f(at.x * max(.18, 1. - abs(roll)), at.y);
  spot = mat2x2f(cos(yaw), sin(yaw), -sin(yaw), cos(yaw)) * spot;
  spot.y *= mix(.48, 1., smoothstep(0., .6, lift));
  if (its.shade > 0.) {
    colour = vec3f(.22, .13, .09);
    alpha *= .52 * smoothstep(2.2, 0., lift);
    base.x += .07 + lift * .44;
    spot = at * vec2f(1.2, .47);
  } else {
    base.y += lift;
  }
  let p = its.origin + base * frame.scale + spot * max(.85, radius);
  return Between(clip(p), at, vec4f(colour, alpha * min(1., radius)));
}`;

const LEAF = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at; let u = abs(p.x); let v = p.y + .65;
  let notch = .38 * smoothstep(.24, 0., u);
  let edge = min(1.45 - length(vec2f(u, v)) - notch, max(v * .75, .062) - u);
  let soft = max(.02, fwidth(edge));
  var solid = smoothstep(-soft * .6, soft * .6, edge);
  var colour = in.dye.rgb * (1. + .31 * p.x + .20 * smoothstep(.36, .82, v));
  if (its.shade > 0.) {
    colour = in.dye.rgb;
    solid = smoothstep(1., .1, length(p));
  }
  let a = solid * in.dye.a;
  return vec4f(colour * a, a);
}`;

/** Each veil starts on a painted lip. It folds over the ridge, then thins into long loose strands. */
const DRIFTS = `
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) own: vec2f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) crest: vec4f) -> Between {
  let along = ${vector(...SWEEP)};
  let across = vec2f(along.y, -along.x);
  let p = vec2f(corner.x, corner.y * 2. - 1.);
  let at = crest.xy + along * (p.x - .14) * crest.z + across * p.y * crest.w * 1.6;
  let pixel = (at - frame.camera.xy) * frame.scale + frame.pixels * .5;
  return Between(clip(pixel), p, vec2f(fract(crest.x * .73 + crest.y * .11), 310. / crest.z));
}`;

const DRIFT = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at;
  let seed = in.own.x;
  let run = its.since * in.own.y;
  let curl = sin((p.x + seed) * 7.5 - run * 2.2);
  let arch = sin(3.14159 * p.x);
  let u = p.x - run;
  let n = textureSample(grainMap, tiled, vec2f(u * .62, p.y * .37) + seed * 5.);
  let y = p.y - (.11 + .19 * curl + (n.r - .5) * .42) * arch;
  let ragged = textureSampleLevel(grainMap, tiled, vec2f(1.29 * u, y * .91) + seed * 11., 1.6);
  let threads = textureSampleLevel(grainMap, tiled, vec2f(.55 * u, y * 2.4 + ragged.g * .15) + seed * 7., 1.2);
  let width = .19 + .40 * p.x + (n.b - .5) * .26;
  let plume = smoothstep(width * 1.5, .0, abs(y) + .16 * (ragged.g - .5));
  let body = plume * smoothstep(.15, .81, .55 * n.g + .45 * ragged.r);
  let hair = smoothstep(.45, .95, threads.b) * exp(-abs(y) * 2.9) * (.40 + .60 * n.b);
  let fade = smoothstep(.01, .23, p.x + .08 * y) * smoothstep(1., .17, p.x + .21 * (ragged.g - .5)) * smoothstep(1., .68, abs(p.y));
  let at = pixelOf(in.position) / frame.pixels;
  let rock = textureSampleLevel(front, clamped, at, 0.).r;
  let ground = textureSampleLevel(scene, clamped, at, 3.).rgb;
  let glow = smoothstep(-.045, .13, ground.r - ground.b) * smoothstep(.22, .52, ground.r);
  let sun = mix(vec3f(.93, .65, .32), vec3f(1., .94, .77), .40 * n.b + .60 * threads.g);
  let a = min(1., body * .88 + hair * .52) * fade * its.sweep * (1. - rock) * glow;
  return vec4f(sun * a, a);
}`;

/** Adjacent drawings of a figure, or a single cell for an integer pose. */
const POSES = `
fn pose(at: vec2f, index: f32, level: f32) -> vec4f {
  let row = floor(index / its.grid.x);
  return textureSampleLevel(picture, clamped, (vec2f(index - row * its.grid.x, row) + at) / its.grid, level);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(picture)) / its.grid;
  let level = clamp(log2(size.x * frame.grain.x / its.area.z), 0., 3.);
  let first = floor(its.pose);
  let ink = mix(pose(in.at, first, level), pose(in.at, min(first + 1., its.grid.x * its.grid.y - 1.), level), fract(its.pose));
  return ink * its.opacity;
}`;

export const STAGES = {
  gate: [THROUGH, GATE], poses: [RECTANGLE, POSES], leaves: [LEAVES, LEAF], drifts: [DRIFTS, DRIFT],
} satisfies Stages;
