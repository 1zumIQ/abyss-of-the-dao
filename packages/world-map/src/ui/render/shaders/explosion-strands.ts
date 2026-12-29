import { AIRED } from './explosion-spell';
import { EDGES } from './numbers';
import type { Stages } from './source';

/** A strand through its joints, as wide as it is there. */
const STRANDS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) across: vec2f }
fn joint(index: i32) -> vec2f { let i = clamp(index, 0, i32(its.count) - 1); let pair = its.joints[i / 2]; return select(pair.zw, pair.xy, i % 2 == 0); }
fn spot(s: f32) -> vec2f {
  let whole = clamp(s, 0., 1.) * (its.count - 1.); let i = i32(min(floor(whole), its.count - 2.)); let u = whole - f32(i);
  let a = joint(i - 1); let b = joint(i); let c = joint(i + 1); let d = joint(i + 2);
  return .5 * (2. * b + (c - a) * u + (2. * a - 5. * b + 4. * c - d) * u * u + (3. * b - a - 3. * c + d) * u * u * u);
}
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let s = corner.x; let side = corner.y * 2. - 1.; let way = normalize(spot(min(s + .02, 1.)) - spot(max(s - .02, 0.)) + vec2f(0., -1e-4)); let across = vec2f(-way.y, way.x);
  let wide = mix(its.wide.x, its.wide.y, smoothstep(0., .35, s)) * mix(1., its.wide.z, smoothstep(.35, 1., s));
  return Between(clip(its.origin + (spot(s) + across * side * wide * 1.25) * its.size), vec2f(s, side * 1.25), across);
}`;
/** Hair, or cloth where `cloth` is 1. The end of the one runs out into points, and the other has a hem and turns over in the wind, or as it lies there with `folds`. */
const STRAND = `
${EDGES}
${AIRED}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let s = in.at.x; let v = in.at.y; let across = normalize(in.across); let sun = dot(across, normalize(vec2f(-.6, .8)));
  let pixel = fwidth(v) + .01; let own = its.luck * 7.3;
  let threads = textureSampleLevel(grainMap, tiled, vec2f(s * .55 + own, v * .37 + own), 0.); let fine = textureSampleLevel(grainMap, tiled, vec2f(s * .8 + own, v * 1.35 + .4 * s), 0.);
  if (its.cloth > .5) {
    // Folds that run across it, and its other side where it is turned over.
    let turns = sin(s * 9. + own * 3. - frame.time * 5. * its.blows) * .5 + sin(s * 17. - frame.time * 8. * its.blows + own) * .25; let wide = mix(1., .55 + .45 * abs(turns), smoothstep(.12, .5, s) * max(its.blows, its.folds));
    let inside = wide - abs(v); let cover = smoothstep(-pixel, pixel, inside) * smoothstep(1., .985, s + .05 * (threads.r - .5) + .02 * abs(v));
    let tone = .50 + .30 * sun * sign(v) * abs(v) + .34 * turns + .30 * (threads.g - .5);
    var c = mix(its.hue * .42, its.hue * .78, smoothstep(.30, .36, tone)); c = mix(c, its.hue * 1.16 + .03, smoothstep(.56, .62, tone)); c = mix(c, its.hue * 1.2 + vec3f(.20, .15, .12), smoothstep(.82, .87, tone));
    c = mix(c, vec3f(.86, .70, .42), smoothstep(.93 - .5 * pixel, .95, s) * smoothstep(.985, .97, s) * .8);
    return vec4f(aired(c, .35 + .5 * max(dot(across, vec2f(.86, .5)) * v, 0.)) * edged(pixelOf(in.position) / frame.pixels), 1.) * cover * its.amount;
  }
  // It splits into points towards its end, and a few single hairs stand off.
  let torn = (fine.r * .7 + threads.b * .3 - .32) * smoothstep(.38, 1., s) * 1.9; let inside = 1. - abs(v) - torn - smoothstep(.80, 1.02, s) * .5 + (threads.r - .5) * .16;
  let cover = smoothstep(-pixel, pixel * 1.5, inside);
  let tone = .40 + .24 * sun * sign(v) * abs(v) + .85 * (fine.g - .5) + .30 * (threads.g - .5) + .16 * smoothstep(.42, .14, abs(s - .22));
  var c = mix(its.hue * .55, its.hue, smoothstep(.30, .38, tone)); c = mix(c, its.hue * 1.9 + vec3f(.015, .025, .045), smoothstep(.60, .66, tone)); c = mix(c, vec3f(.36, .40, .50), smoothstep(.86, .91, tone) * .8);
  c = aired(c, .2 + 2.2 * smoothstep(.45, .9, abs(v)) * step(0., v * dot(across, vec2f(.86, .5))));
  return vec4f(c * edged(pixelOf(in.position) / frame.pixels), 1.) * cover * its.amount;
}`;

/** A leather pouch on its cord, full to bursting, and heavier than it looks. */
const POUCHES = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let q = (corner * 2. - 1.) * vec2f(1.35, 1.6) + vec2f(0., .15); let down = normalize(its.down);
  return Between(clip(its.origin + (vec2f(-down.y, down.x) * q.x - down * q.y) * its.size), q);
}`;
const POUCH = `
${EDGES}
${AIRED}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = in.at; let pixel = 1.3 / its.size; let grain = textureSampleLevel(grainMap, tiled, q * vec2f(.21, .17) + its.luck * 5., 0.);
  // A round belly, a neck that is tied, and a frill over that.
  let belly = 1. - length((q - vec2f(0., -.28)) / vec2f(.86 + .08 * grain.r, .84)); let neck = .30 + .30 * smoothstep(.62, .92, q.y) - abs(q.x) + .07 * sin(q.x * 14.); let frill = min(neck, min(q.y - .36, .98 - q.y + .06 * sin(q.x * 19. + its.luck * 9.)));
  let inside = max(belly, frill); let cover = smoothstep(-pixel, pixel, inside); let cord = smoothstep(.060 + pixel, .060 - pixel, abs(q.x)) * smoothstep(.9, .95, q.y);
  let light = dot(normalize(vec3f(q.x / .86, (q.y + .28) / .84, .75)), normalize(vec3f(-.55, .70, .45)));
  let tone = .42 + .40 * light + .35 * (grain.g - .5) - .30 * smoothstep(.10, 0., abs(q.y - .40)) - .22 * step(.36, q.y) * (.5 + .5 * sin(q.x * 22.));
  var c = mix(its.hue * .36, its.hue * .70, smoothstep(.26, .31, tone)); c = mix(c, its.hue, smoothstep(.50, .55, tone)); c = mix(c, its.hue * 1.15 + vec3f(.16, .13, .09), smoothstep(.76, .81, tone));
  let tie = smoothstep(.055 + pixel, .055 - pixel, abs(q.y - .40)) * smoothstep(.36, .33, abs(q.x)); c = mix(c, vec3f(.62, .10, .10), tie);
  c = aired(c, .25 + 1.1 * smoothstep(.2, .8, q.x));
  // Something in it glows.
  c += vec3f(.20, .62, .58) * smoothstep(.34, .05, length((q - vec2f(.12, -.32)) / vec2f(1., .8))) * its.shines;
  let shown = max(cover, cord); c = mix(vec3f(.23, .10, .09), c, cover);
  return vec4f(c * edged(pixelOf(in.position) / frame.pixels), 1.) * shown * its.amount;
}`;

export const STAGES = {
  strand: [STRANDS, STRAND], pouch: [POUCHES, POUCH],
} satisfies Stages;
