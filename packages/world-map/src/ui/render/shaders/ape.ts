import { APE as peak } from '../../art/ape';
import { float, POOL, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

const { cub, hand } = peak;

/** A narrow band of the map, in pixels of the tracing, down from the toes. The two sheets meet at the star. */
const APE = `
const YOUNG = ${vector(...cub.grid)};
const GIANT = ${vector(...hand.grid)};
const TRACE = ${vector(...hand.tracing)};
const SCALE = ${float(peak.scale)};
const SUN = vec3f(1., .56, .19);
${POOL}
fn cell(uv: vec2f, grid: vec2f, id: f32) -> vec2f {
  return (uv + vec2f(wrapped(id, grid.x), floor(id / grid.x))) / grid;
}

fn little(p: vec2f, ray: vec2f, level: f32) -> vec4f {
  let q = p - vec2f(its.cub.y, -its.cub.z);
  let uv = (q + ${vector(...cub.sole)}) / ${vector(...cub.size)};
  if (any(uv < vec2f(.014)) || any(uv > vec2f(.986))) { return vec4f(0.); }
  let pose = its.cub.x;
  let a = textureSampleLevel(picture, clamped, cell(uv, YOUNG, floor(pose)), level);
  let b = textureSampleLevel(picture, clamped, cell(uv, YOUNG, ceil(pose)), level);
  let ink = mix(a, b, fract(pose));
  let cheek = pool((q + vec2f(18., 96.)) / vec2f(36., 27.));
  let warm = (.13 + .21 * its.light) * pool(ray / 76.) + .27 * its.light * cheek;
  let coat = ink.rgb * vec3f(.91, .94, .94) + vec3f(.019, .052, .082) * ink.a;
  let bounce = vec3f(1., .63, .17) * warm * (.11 * ink.a + .93 * ink.r);
  return vec4f(coat + bounce * (1. - coat * .55), ink.a);
}

// The mist separates before the index appears. Some of it rolls back across the wrist.
fn through(p: vec2f, ray: vec2f, step_: f32, ridge: f32) -> vec4f {
  let gust = p + vec2f(62., 15.) * its.since;
  let n = textureSampleLevel(grainMap, tiled, gust * vec2f(.0014, .0029), 0.);
  let wisps = textureSampleLevel(grainMap, tiled, gust * vec2f(.0031, .0071) + n.gb * .18, 0.);
  let swirl = .58 * n.r + .29 * wisps.g + .13 * wisps.a;
  let cloud = mix(vec3f(.28, .38, .48), vec3f(.83, .9, .98), swirl);
  let bank = (p - vec2f(95., -347.)) / vec2f(551., 436.);
  let air = (1. - smoothstep(.24, 1., dot(bank, bank))) * its.mist * (1. - ridge);
  let fume = vec4f(cloud, 1.) * air * (.09 + .42 * smoothstep(.37, .75, swirl));
  let c = cos(its.grip.z);
  let s = sin(its.grip.z);
  let q = mat2x2f(c, -s, s, c) * (p - its.grip.xy) / 1.12;
  let uv = (q + ${vector(...hand.pinch)}) / ${vector(...hand.size)};
  if (any(uv < vec2f(.008)) || any(uv > vec2f(.992))) { return fume; }
  let pose = its.grip.w;
  let level = clamp(log2(step_ * ${float(hand.pixels[0] / hand.size[0])} / 1.12) + .41, 0., 3.);
  let a = textureSampleLevel(hand, clamped, cell(uv, GIANT, floor(pose)), level);
  let b = textureSampleLevel(hand, clamped, cell(uv, GIANT, ceil(pose)), level);
  let ink = mix(a, b, fract(pose));
  let behind = smoothstep(54., 462., q.x + 228. * (swirl - .5));
  let veil = smoothstep(.42, .75, swirl) * (.06 + .77 * behind);
  let comes = smoothstep(.1, .92, 1.26 * its.mist - behind * .36 - .67 * (swirl - .4));
  let distance_ = max(p.x, -p.y - 190.) + 97. * (swirl - .5);
  let fades = (1. - smoothstep(355., 509., q.x)) * (1. - smoothstep(401., 589., distance_));
  let cover = comes * (1. - ridge) * fades * (1. - veil);
  let bounced = SUN * pool(ray / 75.) * .47 * its.star.z;
  let dry = textureSampleLevel(grainMap, tiled, q * vec2f(.013, .032), 0.).rg - .5;
  let grain = dry.x * .18 + dry.y * .09;
  let gold = ink.rgb * (vec3f(.86, .89, .92) + grain) + (vec3f(.026, .052, .082) + bounced) * ink.a;
  let flesh = mix(gold, ink.a * cloud, .09 + behind * .36 + .32 * (1. - comes));
  return vec4f(flesh, ink.a) * cover + fume * (1. - ink.a * cover);
}

fn glint(d: vec2f, step_: f32) -> vec3f {
  let q = abs(d) / max(1., step_ * .27);
  let r = length(q);
  let spark = 1. - smoothstep(3.4, 6., r);
  let width = its.star.w * (.95 + .13 * sin(5.7 * frame.time));
  let along = pool(q / vec2f(22. * width, 1.16)) + pool(q / vec2f(1.2, 32. * width));
  let cross_ = pool(vec2f(q.x - q.y, r) / vec2f(1.2, 15. * width));
  let flare = exp(-q.x * q.y * .05 - r * .085 / width);
  let rays = along + cross_ * .43 + flare;
  let halo = .6 * pool(q / 11.) + .31 * pool(q / 31.) + .12 * pool(q / 61.);
  return (vec3f(1., .96, .78) * (spark + rays) + SUN * halo) * its.star.z * (1. - smoothstep(75., 114., length(d)));
}

@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = its.area.xy + in.at * its.area.zw;
  let p = (pixel - its.origin) * vec2f(1., -1.) * SCALE / frame.scale;
  let step_ = SCALE * frame.grain.x / frame.scale;
  let ray = p - its.star.xy;
  let level = clamp(log2(f32(textureDimensions(picture).x) / ${float(cub.grid[0] * cub.size[0])} * step_) + .46, 0., 3.);
  let lip = .5 + p / ${vector(...cub.size)};
  var wash = vec4f(0.);
  if (all(lip > vec2f(.1)) && all(lip < vec2f(.9))) {
    wash = textureSampleLevel(picture, clamped, cell(lip, YOUNG, ${float(cub.rock)}), level);
    let weight = .79 * pool((p - vec2f(2., 1.)) / vec2f(19., 5.)) * exp(-its.cub.z * .046);
    wash = vec4f(mix(wash.rgb, vec3f(.07, .11, .16) * wash.a, weight), wash.a);
  }
  if (its.mist > 0. || its.light > 0.) {
    let uv = clamp((p - TRACE.xy) / TRACE.zw, vec2f(.009), vec2f(.991));
    let profile = textureSampleLevel(hand, clamped, cell(uv, GIANT, ${float(hand.shut + 1)}), .52).rg;
    if (its.mist > 0.) {
      let limb = through(p, ray, step_, profile.r);
      wash = limb + wash * (1. - limb.a);
    }
    if (its.light > 0.) {
      let rock = textureSampleLevel(scene, clamped, pixel / frame.pixels, 0.).rgb;
      let fall = 1. - smoothstep(124., 314., length(p));
      let facet = smoothstep(.085, .39, rock.r - rock.b);
      let pulse = pool(vec2f((length(p) - (its.since - 6.2) * 165.) / 72., 0.));
      let ore = (.45 + pulse) * (.23 * facet + .49 * profile.g) * (.28 + .87 * rock.r);
      wash += vec4f(SUN * its.light * (ore + .18 * pool(p / 113.)) * fall, 0.);
    }
  }
  let fur = little(p, ray, level);
  return (fur + wash * (1. - fur.a) + vec4f(glint(ray, step_), 0.)) * its.opacity;
}`;

export const STAGES = {
  ape: [RECTANGLE, APE],
} satisfies Stages;
