import { BANKS } from '../../life/dunes';
import { EDGES } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

/** The slit in the sunward slope. The sky stays fixed while the two lips carry sand away and spill it back. */
const DUNES = `
${EDGES}

fn flecks(p: vec2f) -> f32 {
  let cell = floor(p);
  var q = fract(vec3f(cell.xyx) * vec3f(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  let seed = fract((q.xxy + q.yzz) * q.zyx);
  let delta = fract(p) - .5 - .56 * (seed.xy - .5);
  return smoothstep(.36, .03, length(delta)) * smoothstep(.44, 1., seed.z);
}

// Under the ridge the same river of stars lies deeper in blue shadow.
fn sky(p: vec2f, depth: f32) -> vec3f {
  let uv = its.sky.xy + p * vec2f(.89, -.96) * its.sky.z;
  let field = textureSample(picture, clamped, uv).rgb;
  let mist = textureSampleLevel(picture, clamped, uv, 3.2).rgb;
  let glimmer = textureSampleLevel(grainMap, tiled, p * .046 + frame.time * vec2f(.027, .044), 1.).r;
  let stars = max(field - mist, vec3f(0.));
  var colour = field * vec3f(.42, .54, .66) + vec3f(.021, .027, .029);
  colour += stars * (.26 + .48 * glimmer);
  let q = abs(p);
  let rays = exp(-q.x * 1.36 - q.y * 19.) + exp(-q.y * 1.62 - q.x * 17.);
  let beat = .69 + .17 * sin(3.7 * frame.time) + .63 * smoothstep(2., .25, depth);
  colour += vec3f(.68, .86, 1.) * beat * (.73 * rays + .35 * exp(-length(q) * .84));
  return colour;
}

// Each little fall bends over the lip and draws into a few threads, like those on the far wall of the pit.
fn fall(x: f32, down: f32, width: f32, drop: f32, bend: f32) -> f32 {
  let along = max(down, 0.) / drop;
  let turn = 1. - exp(-along * 6.);
  let across = (x - bend * turn) / (width * (1. - .86 * turn));
  let threads = textureSampleLevel(grainMap, tiled, vec2f(across * .34, .012 * down - .34 * frame.time), 0.).gb;
  return exp(-across * across) * smoothstep(1.18, .08, along) * (.28 + threads.x * .68 + .32 * threads.y);
}

@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = (in.at - .5) * its.area.zw / frame.scale;
  let column = in.at.x * ${BANKS - 1}.;
  let i = i32(round(column));
  let t = column - f32(i);
  let bank = its.banks[i] * (.75 - t * t)
    + its.banks[max(0, i - 1)] * (.5 - t) * (.5 - t) * .5
    + its.banks[min(${BANKS - 1}, i + 1)] * (.5 + t) * (.5 + t) * .5;
  let halfGap = .5 * (bank.y - bank.x);
  let centre = .5 * (bank.y + bank.x);
  let height = p.y - centre;
  if (halfGap <= .001 || abs(height) > halfGap + 7.) { return vec4f(0.); }

  let uv = pixelOf(in.position) / frame.pixels;
  let original = textureSampleLevel(scene, clamped, uv, 0.).rgb;
  let mask = 1. - textureSampleLevel(front, clamped, uv, 0.).r;
  let sand = mask * smoothstep(.004, .092, original.r - original.b);
  // Follow the combed strokes that cross the ridge, broken into ever finer threads.
  let out = min(1., bank.z);
  let back = max(0., bank.z - 1.);
  let gust = smoothstep(1., .29, out);
  let flow = vec2f(p.x, p.y - p.x * .31);
  let swell = textureSampleLevel(grainMap, tiled, flow * vec2f(.017, .041), 0.) - .5;
  let comb = vec2f(flow.x, flow.y + .92 * swell.g);
  let folds = textureSampleLevel(grainMap, tiled, comb * vec2f(.026, .145), 0.) - .5;
  let hair = textureSample(grainMap, tiled, comb * vec2f(.073, .69)) - .5;
  let side = sign(height);
  let force = smoothstep(.0, 3., halfGap);
  // The first spray flies with the hand and loses speed. The fine veil catches up with it.
  let travel = 1. - exp(-2.3 * out);
  let thrust = vec2f(bank.w * 10.5, side * 10. + 3.1 * bank.w) * travel - vec2f(0., 3.56 * out * out);
  let blown = comb - vec2f(thrust.x, thrust.y - thrust.x * .31);
  let blowing = textureSampleBias(grainMap, tiled, (blown + side * back * vec2f(9., 4.2)) * vec2f(.046, .47), -1.).rgb;
  // Runnels reach across the opening ahead of the bank, then run out of loose sand.
  let roll = smoothstep(.02, .46, back) * smoothstep(1., .79, back);
  let returning = roll * smoothstep(.38, .90, blowing.g * .68 + folds.r * .32 + .16);
  let broken = force * (swell.x * 1.38 + folds.g * .43 + hair.r * .18 + .72 * gust * (blowing.r - .5)) - .74 * returning;
  // The crest is thinnest just west of the pair of pale stones. A strong stroke can open it all the way to the pit.
  let neck = p.x - 6.4 - p.y * .21;
  let breach = exp(-neck * neck * .049) * smoothstep(3.5, 6.1, halfGap);
  // Only here do the last pale pixels of the crest itself fall away. Keep the stones in front.
  let bridge = smoothstep(.19, .74, breach) * smoothstep(8., 9.4, p.y) * smoothstep(10.9, 10.2, p.y);
  let cover = max(sand, bridge) * smoothstep(.0, .26, halfGap) * its.amount;
  if (cover <= .001) { return vec4f(0.); }
  let far = halfGap - height + 3.6 * breach + broken + force * (swell.z * 1.35 + folds.a * .39);
  let near = halfGap + height + broken - force * (swell.z * 1.35 + folds.a * .39);
  let depth = min(near, far);
  let blur = .08 + .6 * fwidth(depth) + .2 * returning;
  let edge = smoothstep(-blur, blur, depth);
  let down = vec2f(p.x - .054 * p.y + .12 * swell.r, p.y);
  let falls = textureSampleLevel(grainMap, tiled, down * vec2f(.113, .018), 0.);
  let streams = textureSampleBias(grainMap, tiled, down * vec2f(.65, .051) + vec2f(0., frame.time * .43), -1.5).rg;
  let pour = force * smoothstep(.31, .89, falls.g) * (.13 + streams.r);
  let wall = (.37 + 1.36 * falls.r + .38 * pour) * force;
  let spill = force * (fall(p.x + 21., far, 3.9, 7.3, 2.3) + .67 * fall(p.x + 8., far, 2.3, 4.6, .93)
    + fall(p.x - 12.2, far, 2.6, 8.4, -1.42) + .83 * fall(p.x - 24., far, 2.8, 5.5, 1.28));
  let base = original * edged(uv);
  let gold = vec3f(1., .84, .59);
  let warm = mix(base, gold, .5 + .39 * folds.r);
  let inside = mix(sky(p, depth), vec3f(.204, .269, .31) * edged(uv), smoothstep(.2, .81, breach) * smoothstep(6., 9.65, p.y));
  let face = mix(base * vec3f(.25, .26, .29), warm, .09 + pour * .15 + .13 * streams.r);
  let shadow = smoothstep(-.05, wall + .34, far);
  let night = inside * (1. - .17 * force * smoothstep(3.4, .0, depth) * (1. - breach));
  var hollow = mix(face, night, mix(shadow, 1., breach));
  let wisps = pour * .58 * exp(-max(0., far - .22) * .54) * (1. - breach);
  hollow = mix(hollow, warm, min(1., wisps + spill));
  hollow = mix(hollow, warm, (.16 + .14 * hair.r) * smoothstep(.94, .0, near) + .47 * returning * smoothstep(2.1, .1, depth));

  // A low rolled lip. Its near slope catches the sun and casts a short umber shadow.
  let rim = depth + .35 + .24 * hair.g;
  let gleam = exp(-rim * rim * 2.3) * (.45 + hair.b * .52 + blowing.b * .28);
  let shade = smoothstep(-4.8, -1.2, depth) * smoothstep(.15, -1.8, depth);
  let bankLight = mix(base * (1. - .28 * shade), vec3f(1., .91, .76), gleam);
  let dust = smoothstep(-5.4, -.4, depth) * (.12 + .83 * smoothstep(.29, .95, blowing.g)) * (.24 + .76 * gust + .53 * roll);
  let swept = mix(bankLight, warm * 1.12, dust);
  // A little of the last star's cold light catches on the grains that cover it.
  let light = exp(-dot(p, p * vec2f(.29, .73))) * smoothstep(2.3, .54, halfGap);
  let outer = mix(base, swept + light * vec3f(.07, .14, .24), smoothstep(0., .68, halfGap));
  var ink = mix(outer, hollow, edge);

  // Sand lifts with the hand, then slips over both banks into the opening.
  let lift = flecks((p - thrust + swell.rg * .69) * vec2f(1.28, 1.92));
  let sliding = p + vec2f(side * 3.9, side * 7.) * frame.time + swell.ba * .49;
  let slide = flecks(sliding * vec2f(2.6, 2.1)) * (.4 + .63 * streams.g);
  let grains = mix(slide, lift, gust) * (.39 + .62 * blowing.r) * smoothstep(4.8, .15, abs(depth)) * force * (1. - bridge);
  ink = mix(ink, vec3f(1., .92, .71), grains);
  let painted = max(edge, smoothstep(-5.5, -1., depth) * smoothstep(0., .7, halfGap));
  return vec4f(ink, 1.) * (painted * cover);
}`;

export const STAGES = {
  dunes: [RECTANGLE, DUNES],
} satisfies Stages;
