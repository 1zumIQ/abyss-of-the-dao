import { LIP, PERCH, SPRAY } from '../../art/falling-isle';
import { BRUSH } from './brush';
import { EDGES, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

/** A tear in the blue current. Its shape is the same above the gate and in the clouds. */
const FOLD = `
fn lip(p: vec2f) -> f32 {
  let r = textureSampleLevel(grainMap, tiled, vec2f(p.x * .054, .37), 0.).rg - .5;
  return p.y + .175 * p.x + .42 * sin(.57 * p.x) + .76 * r.x + .34 * r.y;
}
fn spray(p: vec2f) -> vec3f {
  let slow = textureSampleLevel(grainMap, tiled, p * vec2f(.017, .045) - frame.time * vec2f(.016, .009), 0.).rgb - .5;
  let fine = textureSampleLevel(grainMap, tiled, (p + slow.xy) * vec2f(.055, .11) - frame.time * vec2f(.03, .046), 0.).rgb - .5;
  return slow + fine * .42;
}`;

/** The two parts of a stone keep their place on either side of the fold. Mist hides the upper edge. */
const THROUGH = `
${FOLD}
${EDGES}
fn through(paint: vec4f, pixel: vec2f) -> vec4f {
  let p = (pixel - .5 * frame.pixels) / frame.scale + (frame.camera.xy - ${vector(...PERCH)});
  let at = pixel / frame.pixels;
  let low = lip(p - ${vector(...LIP)});
  let q = p - ${vector(...SPRAY)};
  let high = lip(q) + 2.2 * spray(q).g;
  let cover = smoothstep(-.1, .17, low) * smoothstep(.7, -3., high);
  // Only the upright shard and the gate stand in front. The bright current between them is behind the rock.
  let behind = textureSampleLevel(front, clamped, at, 0.).r * max(smoothstep(8.3, 9.1, p.x), smoothstep(-26., -28., p.y));
  let mist = smoothstep(-8., 1., high);
  let there = textureSampleLevel(scene, clamped, at, 3.).rgb;
  let gleam = smoothstep(.5, .96, there.b);
  let light = vec3f(.12, .24, .46) * exp(-.44 * max(0., low)) + there * (.082 + .117 * gleam);
  let ink = mix(paint.rgb, paint.a * vec3f(.59, .72, .87), .068 + .42 * mist);
  let c = ink + (paint.a - ink) * light;
  return vec4f(c * edged(at), paint.a) * (its.amount * cover * (1. - behind));
}`;

const SHARD = `
struct Between {
  @builtin(position) position: vec4f, @location(0) uv: vec2f, @location(1) surface: vec2f,
}
@vertex fn vertex(@location(0) at: vec4f, @location(1) surface: vec2f) -> Between {
  return Between(clip(its.origin + at.xy * frame.scale), at.zw, surface);
}`;

const CLIFF = `
${THROUGH}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position);
  if (in.surface.y > .5) {
    // A line of gold follows one hem and is lost on the back of a fold.
    let f = in.surface.x;
    let v = in.uv.y;
    let grain = textureSampleLevel(grainMap, tiled, in.uv * vec2f(.72, .23), 0.).r - .5;
    let red = mix(vec3f(.46, .05, .1), vec3f(1., .26, .1), .47 + .36 * f + v * .19 + grain * .17);
    let hem = smoothstep(.49, .89, v) * (.56 + .32 * f);
    let silk = mix(red, vec3f(1., .77, .39), hem) * (.85 + .15 * smoothstep(-1., -.6, v));
    let a = smoothstep(0., max(.12, fwidth(v)), 1. - abs(v));
    return through(vec4f(silk, 1.) * a, pixel);
  }
  let c = textureSample(picture, clamped, in.uv / vec2f(textureDimensions(picture)));
  return through(vec4f(c.rgb * in.surface.x, c.a), pixel);
}`;

const GILT = `
${THROUGH}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  return through(pigment(in), pixelOf(in.position));
}`;

const RIFT = `
${FOLD}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = (in.at - .5) * its.area.zw / frame.scale;
  let at = pixelOf(in.position) / frame.pixels;
  let open = 1. - textureSampleLevel(front, clamped, at, 0.).r;
  // First a hairline where the rubble goes through, then a fork of light, widening under the weight.
  let t = its.crossing;
  let hair = smoothstep(-1.48, -1.03, t) * smoothstep(.89, .17, t);
  let pull = smoothstep(-.7, .03, t) * smoothstep(1.02, .12, t);
  let hit = exp(-abs(t + .03) * 7.);
  let d = p.x + .7 * sin(1.1 + p.x * .65);
  let edge = smoothstep(.5, .39, max(abs(in.at.x - .5), abs(in.at.y - .5)));
  let along = smoothstep(14., 3., abs(d));
  let width = 3. + 7. * hair + 5. * pull;
  let q = lip(p);
  let n = spray(p);
  let a = smoothstep(width, .31 * width, abs(d) + n.b);
  let r = abs(q) / (.62 + .29 * pull + .27 * hit);
  let fork = abs(q - along * (.86 + 1.41 * n.r + .62 * sin(.45 * d)));
  let vein = exp(-r * 8.) + .39 * exp(-fork * 10.);
  let flare = .27 * exp(-r * 1.36) + .13 * exp(-r * .39);
  let thread = mix(vec3f(1., .54, .66), vec3f(.42, .75, 1.), smoothstep(-9., 5., p.x));
  let shine = (.32 * hair + .5 * pull + .27 * hit) * a * mix(1., .23, its.high);

  // Spray over the upper edge. The island takes a wisp with it and tears the rest in two.
  let drop = 5. * smoothstep(-.14, .72, t);
  let drift = spray(p + vec2f(1.2 * n.b, drop));
  let h = q + 2.3 * n.g;
  let cloud = smoothstep(5.2, .1, abs(h - .62)) * (.51 + .57 * n.r);
  let caught = smoothstep(2.75, .2, abs(h + drop + 2.18 * drift.b + .32 * d)) * (.47 + drift.g);
  let parted = smoothstep(1., 7., abs(d + n.r * 3.));
  let roll = cloud * (.62 + .64 * pull * (parted - .42)) + caught * .63 * pull;
  let haze = clamp(mix(cloud * .24 * pull, roll, its.high) * along, 0., .74);
  let bank = mix(vec3f(.38, .56, .73), vec3f(.86, .94, 1.), clamp(.56 + n.b + .11 * h + hit * .21, 0., 1.));
  let lit = (mix(thread, vec3f(1.), .74) * vein + thread * flare) * shine;
  let light = 1. - exp(-lit * 1.54);
  return vec4f(bank * haze * (1. - light) + light, haze + max(light.r, light.b) * (1. - haze)) * (edge * open * its.amount);
}`;

export const STAGES = {
  shard: [SHARD, CLIFF], gilt: [BRUSH, GILT], rift: [RECTANGLE, RIFT],
} satisfies Stages;
