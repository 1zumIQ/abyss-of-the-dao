import type { Stages } from './source';
import { RECTANGLE } from './tiles';
import { COURSE } from './water';

const FOLD = `
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) fold: vec3f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) a: vec4f, @location(2) b: vec4f, @location(3) cell: vec4f, @location(4) state: vec4f) -> Between {
  let cross_ = mix(a, b, corner.x);
  let spot = mix(cross_.xy, cross_.zw, corner.y);
  let at = mix(cell.xy, cell.zw, corner);
  let fold = vec3f(mix(state.xy, state.zw, corner.x), corner.y);
  let away = select(.14 + fold.x * .68, .48 + 2.3 * (1. - fold.x), its.water > 0.);
  let offset = vec2f(.27, -1.) * away * its.shadow * frame.scale;
  return Between(clip(spot + offset), at, fold);
}`;

/** The fine front holds back even a thread of silk crossing the little island. */
const POOL = `
${COURSE}
fn clearWater(uv: vec2f) -> f32 {
  let wet = course(textureSampleLevel(motion, clamped, uv, 0.)).w;
  return wet * (1. - textureSampleLevel(front, clamped, uv, 0.).r);
}`;

const SHED = `
${POOL}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let near = in.fold.x;
  let s = in.at.x;
  let uv = pixelOf(in.position) / frame.pixels;
  var strength = in.fold.y * its.opacity;
  var at = in.at;
  var blur = its.shadow * 1.8;
  var crest = 0.;
  if (its.water > 0.) {
    strength *= clearWater(uv);
    if (strength <= 0.) { return vec4f(0.); }
    let p = frame.camera.xy + (pixelOf(in.position) - frame.pixels * .5) * frame.camera.z;
    let current = textureSample(grainMap, tiled, p * vec2f(.037, .13) - frame.time * vec2f(.037, .13)) - .5;
    let ripple = textureSample(grainMap, tiled, p * vec2f(.09, .47) + .13 * current.rb + vec2f(.06, -.23) * frame.time) - .5;
    let deep = 1. - near;
    at += (current.rg + ripple.ba * .5) * vec2f(.009, .055) * (.25 + deep);
    blur += 2.3 * deep;
    crest = smoothstep(.02, .42, current.g * .7 + ripple.r);
    strength *= near * (.71 + .29 * near) * (.75 + .28 * crest);
  }
  // The faintest folds still belong to their own cell, even in the shadow on the bottom of the pool.
  let pixel = at * vec2f(textureDimensions(picture));
  let spread = max(length(dpdx(pixel)), length(dpdy(pixel)));
  let level = clamp(log2(spread) + blur, 0., 3.4);
  let skin = textureSampleLevel(picture, clamped, at, level);
  if (its.shadow > 0.) {
    return vec4f(.048, .142, .174, 1.) * (skin.a * strength * mix(.32, .41, its.water));
  }
  var ink = skin.rgb;
  if (its.water > 0.) {
    let lake = textureSampleLevel(scene, clamped, uv, 0.).rgb;
    let thin = textureSampleLevel(scene, clamped, uv, 3.).rgb;
    let jade = vec3f(.37, .84, .87);
    ink *= mix(jade, vec3f(.99, 1., 1.), smoothstep(.18, 1., near));
    ink += skin.a * ((lake - thin) * .78 + vec3f(.056, .068, .076) * crest * crest);
    // A broken bead of water catches the light just outside the wet edge.
    let rim = at + vec2f(0., (.5 - in.fold.z) * .048);
    let bead = max(0., textureSampleLevel(picture, clamped, rim, level).a - skin.a);
    ink += vec3f(.54, .81, .86) * (bead * crest * near * near);
  } else if (its.glint > 0.) {
    let fleck = exp(-180. * pow(abs(s - 1.46 * fract(frame.time * .37) + .19), 2.));
    ink += vec3f(.43, .36, .24) * skin.a * (fleck + .21) * its.glint;
  }
  return vec4f(ink, skin.a) * strength;
}`;

/** One low, spreading wave, with a thin broken line of sun on the far edge and a trough just behind it. */
const SPRING = `
${POOL}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let t = its.age;
  let p = 2. * in.at - 1.;
  let radius = t * (1.4 - .44 * t);
  let r = length(p);
  let beside = abs(r - radius) < .096 && t > 0.;
  if (its.calm == 0. && !beside) { return vec4f(0.); }
  let uv = pixelOf(in.position) / frame.pixels;
  // The far lip steps down twice. The hot pools above those steps have their own water.
  let lip = .33 - .19 * smoothstep(.075, .27, p.x);
  let lower = select(1., smoothstep(-lip, .073 - lip, p.y), its.calm > 0.);
  let amount = its.amount * clearWater(uv) * lower * (1. - smoothstep(.61, 1., t));
  if (amount <= 0.) { return vec4f(0.); }
  // Still water shows the original painting. Let the wind back in behind the wave.
  let hush = its.calm * (1. - smoothstep(.57, .86, r)) * smoothstep(-.14, .03, r - radius);
  let pool = vec4f(textureSampleLevel(scene, clamped, uv, 0.).rgb, 1.) * (.86 * hush * amount);
  if (!beside) { return pool; }
  let wash = textureSample(grainMap, tiled, p * vec2f(.9, .7) + vec2f(.04, -.21) * t) - .5;
  let grain = textureSample(grainMap, tiled, p * vec2f(4., 7.) - .22 * wash.rg + .12 * t) - .5;
  let small = 1. - its.calm;
  let d = (r + (.019 + .018 * small) * wash.g + .006 * grain.r - radius) / (.009 + .005 * t + .019 * small);
  let light = smoothstep(-.16, .47, wash.r + grain.a);
  let edge = exp(-9. * d * d);
  let under = exp(-1.6 * (d + .90) * (d + .90));
  let shoulder = exp(-.32 * d * d);
  let off = p / max(.02, r) * vec2f(1., -.5) * (under - edge) * mix(.89, .19, small);
  let paint = textureSampleLevel(scene, clamped, uv + off * frame.scale / frame.pixels, 0.).rgb;
  let colour = mix(vec3f(.39, .81, .82), vec3f(1., .98, .82), light);
  let rim = edge * (.07 + .38 * light);
  let body = paint * (.59 - .26 * under + .08 * edge) * shoulder;
  let power = mix(1., .21 + .47 * light, small);
  let wave = vec4f(body + colour * rim, .59 * shoulder + rim * .18) * power * amount * smoothstep(0., .075, t);
  return wave + pool * (1. - wave.a);
}`;

export const STAGES = {
  shed: [FOLD, SHED], spring: [RECTANGLE, SPRING],
} satisfies Stages;
