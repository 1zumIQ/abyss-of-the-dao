import { RISE, TILT } from '../../art/kun';
import { AIRED } from './explosion-spell';
import { constants, EDGES } from './numbers';

/** The shade of whoever lies on the flower, along \`its.rests\`: how deep it is at a spot of the picture. */
const BORNE = `
fn borne(at: vec2f, own: f32) -> f32 {
  let a = its.rests.xy; let way = its.rests.zw - a; let near = length((at - a - way * clamp(dot(at - a, way) / dot(way, way), 0., 1.)) * vec2f(1., 1.25)) + own;
  return (.55 * smoothstep(.44, .38, near) + .45 * smoothstep(.27, .22, near)) * its.bears;
}`;

/** A petal: a leaf that bends along its middle and is hollow across it, turned about the heart of the flower and seen as all of the land is. */
export const PETALS = `
${constants({ lies: TILT, rises: RISE })}
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) normal: vec3f, @location(2) spot: vec3f, @location(3) @interpolate(flat) own: vec3f,
}
/** Half its width, as a share of the widest: a narrow foot, broad shoulders and a point. */
fn leaf(u: f32) -> f32 { return (.30 + .70 * smoothstep(0., .52, u)) * pow(max(1. - pow(u, 3.1), 0.), .60) * (1. - .10 * u); }
fn placed(u: f32, v: f32, turn: vec4f, bend: vec4f, more: vec4f) -> vec3f {
  let k = bend.y - bend.x + .011; let e = bend.x + k * u;
  let out_ = turn.w + turn.y * (sin(e) - sin(bend.x)) / k; let up = more.x + turn.y * (cos(bend.x) - cos(e)) / k;
  let w = turn.z * leaf(u); let c = bend.z; let side = w * sin(c * v) / c; let hollow = w * (1. - cos(c * v)) / c;
  let o = out_ - sin(e) * hollow; let h = (up + cos(e) * hollow) * its.squash;
  let east = o * cos(turn.x) - side * sin(turn.x); let north = o * sin(turn.x) + side * cos(turn.x);
  // To the right, up the picture and towards us.
  return vec3f(east, north * LIES + h * RISES, h * LIES - north * RISES);
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) turn: vec4f, @location(2) bend: vec4f, @location(3) more: vec4f) -> Between {
  let u = corner.x; let v = corner.y * 2. - 1.; let d = .02;
  let p = placed(u, v, turn, bend, more);
  let a = placed(min(u + d, .999), v, turn, bend, more) - placed(max(u - d, 0.), v, turn, bend, more); let b = placed(u, v + d, turn, bend, more) - placed(u, v - d, turn, bend, more);
  return Between(clip(its.origin + p.xy * its.size), vec2f(u, v), cross(a, b), p, vec3f(bend.w, more.y, turn.x));
}`;

/**
 * Jade with light behind it: palest at the tips, and lit from the heart of the flower. Its veins run from the foot to the tip as a brush would draw them. In few tones, for it lies beside painted things.
 */
export const JADE = `
${EDGES}
${AIRED}
${BORNE}
fn over(low: vec3f, high: vec3f, at: f32, x: f32, soft: f32) -> vec3f { return mix(low, high, smoothstep(at - soft, at + soft, x)); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let u = in.at.x; let v = in.at.y; let luck = in.own.x; let whorl = in.own.y;
  var n = normalize(in.normal + vec3f(1e-5)); let inner = n.z > 0.; if (!inner) { n = -n; }
  let grain = textureSampleLevel(grainMap, tiled, vec2f(u * .55, v * .22) + luck * 7., 0.); let fine = textureSampleLevel(grainMap, tiled, vec2f(u * .35, v * 2.3) + luck * 3., 0.);
  // Light from the heart, from the sky at the upper left, and what is left of the fire at the right.
  let to = vec3f(0., .62, .30) - in.spot; let far = length(to); let heart = its.glow * exp(-far * .62); let faces = dot(n, to / max(far, .01));
  let sky = .5 + .5 * dot(n, normalize(vec3f(-.55, .72, .42))); let through = select(.55, .20, inner) * max(-dot(n, normalize(vec3f(-.5, .7, -.5))), 0.);
  // The wash is uneven: it has run together here and dried there.
  let wash = textureSampleLevel(grainMap, tiled, vec2f(u * .30 + luck * 2., v * .16 + luck * 11.), 0.); let own = (wash.g - .5) * .25 + (grain.r - .5) * .22;
  let tone = .05 + .42 * sky + select(.05, .40 * max(faces, 0.), inner) * heart * 1.5 + through + .24 * u * u + own - .16 * (1. - whorl) * (1. - u) - .12 * smoothstep(.70, 1., abs(v) + .3 * (fine.g - .5));
  var c = over(vec3f(.060, .235, .270), vec3f(.130, .390, .395), .30, tone, .030); c = over(c, vec3f(.275, .580, .545), .46, tone, .028);
  c = over(c, vec3f(.490, .770, .695), .62, tone, .026); c = over(c, vec3f(.740, .915, .840), .79, tone, .026); c = over(c, vec3f(.925, .985, .930), .97, tone, .026);
  // The outside is a little deeper, and the tips have a breath of the dawn.
  c = mix(c, c * vec3f(.84, .94, .96), select(1., 0., inner)); c = mix(c, vec3f(.985, .935, .880), smoothstep(.72, 1.02, u + .10 * (fine.g - .5)) * .46);
  // Veins, from the middle one outwards ever finer.
  let lines = v * 5.5; let near = abs(fract(lines + .5) - .5); let wide = fwidth(lines); let thick = .055 * (1. - .55 * u) * (1. + .8 * step(abs(v), .1)) + (fine.r - .5) * .05;
  let vein = smoothstep(thick + wide, thick - wide * .2, near) * smoothstep(.98, .80, u) * smoothstep(1., .86, abs(v)) * smoothstep(1.1, .35, wide) * smoothstep(.22, .46, grain.b + .35 * (1. - u));
  // They are dark at the foot, where they gather, and lost towards the tip.
  c = mix(c, vec3f(.075, .300, .315), vein * mix(.72, .16, smoothstep(.12, .75, u)));
  // A dry brush went along its edge: here it left a light line, and there none.
  let rim = smoothstep(.90, .985, max(abs(v), smoothstep(.0, 1., u) * u)) * smoothstep(.46, .60, wash.b * .6 + fine.b * .4); c = mix(c, vec3f(.93, 1., .96), rim * .62);
  c += vec3f(.42, .56, .22) * heart * exp(-3.8 * u) * .85;
  c *= mix(vec3f(1.), vec3f(.36, .50, .56), .80 * borne(in.spot.xy, .20 * (fine.g - .5)));
  c = aired(c, .8 * max(dot(n, vec3f(.86, .40, .30)), 0.));
  let torn = .085 * smoothstep(.44, .72, fine.g * .55 + grain.b * .45) * smoothstep(.15, .5, u); let edge = smoothstep(0., 1.5, (1. - abs(v) - torn) / max(fwidth(v), 1e-5)) * smoothstep(0., 1.5, (1. - u - .6 * torn) / max(fwidth(u), 1e-5));
  let cover = edge * its.amount * mix(.97, .90, u);
  return vec4f(c * edged(pixelOf(in.position) / frame.pixels), 1.) * cover;
}`;

/** What lies under the flower and in the middle of it: its light on the ground with the shade of its petals, or, with `heart` 1, the pod with its seeds and a crown of stamens. */
export const HEARTS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let q = select((corner * 2. - 1.) * vec2f(4.6, 2.5), mix(vec2f(-.72, -.35), vec2f(.72, .95), corner), its.heart > .5);
  return Between(clip(its.origin + q * select(1., 1.36, its.heart > .5) * its.size), q);
}`;
export const HEART = `
${EDGES}
${BORNE}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = in.at; let pixel = .9 / max(its.size, 1.);
  if (its.heart < .5) {
    let far = length(q / vec2f(4.4, 2.3)); let grain = textureSampleLevel(grainMap, tiled, q * .11, 0.);
    // Under the petals there is shade, and around them the light of jade in two soft steps.
    let shade = max(smoothstep(1., .35, length((q + vec2f(-.12, .10)) / vec2f(2.7, 1.25))) * .46, .5 * borne(q, .14 * (grain.b - .5))); let light = (smoothstep(.96, .70, far + .16 * (grain.r - .5)) * .11 + smoothstep(.70, .44, far + .16 * (grain.g - .5)) * .13) * its.amount;
    return vec4f(vec3f(.42, .95, .78) * light + vec3f(.02, .055, .06) * shade * its.amount, (shade + light * .25) * its.amount);
  }
  // Stamens all around, those behind first, each a thread with a grain of gold on it.
  var c = vec4f(0.); let press = its.squash;
  for (var i = 0; i < 26; i++) {
    let turn = f32(i) * .2416 + .06 * sin(f32(i) * 7.); let back = sin(turn * 1.); let a = turn; let root = vec2f(cos(a) * .235, sin(a) * .12 + .20 * press); let sway = .02 * sin(frame.time * 1.9 + f32(i) * 2.1);
    let tip = root + vec2f(cos(a) * (.17 + .05 * sin(f32(i) * 5.)) + sway, .20 * press + sin(a) * .07 + .05 * sin(f32(i) * 3.));
    let d = tip - root; let h = clamp(dot(q - root, d) / dot(d, d), 0., 1.); let away = length(q - root - d * h); let thread = smoothstep(.011 + pixel, .011 - pixel, away); let grain = smoothstep(.030 + pixel, .030 - pixel, length((q - tip) * vec2f(1., 1.5)));
    let own = mix(vec4f(.90, .93, .62, 1.) * thread, vec4f(1., .82, .36, 1.), grain); c = own + c * (1. - own.a);
  }
  // The pod: a cone with a flat top, in which the seeds sit.
  let top = q - vec2f(0., .30 * press); let lid = 1. - length(top / vec2f(.235, .118)); let side = min(.235 - .30 * max(-top.y, 0.) - abs(top.x), min(-top.y + .02, .30 * press + top.y)); let light = .5 - 1.3 * top.x;
  let cone = smoothstep(-pixel, pixel, side); let body = mix(vec3f(.17, .40, .33), vec3f(.36, .60, .43), smoothstep(.36, .44, light)); c = mix(c, vec4f(body, 1.), cone);
  let flat_ = smoothstep(-pixel * 5., pixel * 5., lid); var face = mix(vec3f(.44, .66, .48), vec3f(.68, .84, .60), smoothstep(.42, .5, light + top.y));
  for (var i = 0; i < 8; i++) { let a = f32(i) * .8976; let spot = select(vec2f(cos(a) * .150, sin(a) * .074), vec2f(0.), i == 7); let seed = length((top - spot) / vec2f(1., .52)); face = mix(face, vec3f(.30, .50, .24), smoothstep(.040 + pixel, .040 - pixel, seed)); face = mix(face, vec3f(.96, .98, .74), smoothstep(.022 + pixel, .022 - pixel, length((top - spot - vec2f(-.004, .006)) / vec2f(1., .52)))); }
  c = mix(c, vec4f(face, 1.), flat_);
  c = vec4f(c.rgb + vec3f(.30, .32, .14) * c.a * its.glow * .5, c.a);
  return c * its.amount * vec4f(vec3f(edged(pixelOf(in.position) / frame.pixels)), 1.);
}`;
