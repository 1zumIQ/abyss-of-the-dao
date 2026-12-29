import { RISE, TILT } from '../../art/kun';
import { CARP_SHEET } from '../../art/moons';
import { CARP_JOINTS, WATERLINE } from '../../life/moons';
import { CARP_PARTS } from '../contract';
import { BELL, constants, float, LUMA, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

/** The same curve carries the pearl and draws out the last threads of light behind it. */
const TAKEN = `
fn pearlAt(from_: vec2f, arc: vec4f, t: f32) -> vec2f {
  let forward = its.lip.zw;
  let side = vec2f(-forward.y, forward.x);
  let bend = forward * arc.z + side * arc.w;
  return mix(from_, its.lip.xy, smoothstep(0., 1., t)) + 3. * t * (1. - t) * frame.scale * mix(arc.xy, bend, t);
}`;

const MOON = `
${TAKEN}
struct Between {
  @builtin(position) position: vec4f, @location(0) local: vec2f,
  @location(1) light: vec2f, @location(2) water: vec3f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) disc: vec4f, @location(2) water: vec3f, @location(3) arc: vec4f) -> Between {
  let p = (corner - .5) * vec2f(5.6, 5.1) - vec2f(0., .36);
  let lift = smoothstep(0., 1., water.y);
  let radius = disc.z * (1. - .81 * sqrt(lift));
  let at = pearlAt(disc.xy, arc, water.y);
  return Between(clip(at + p * radius), p, vec2f(radius, disc.w), vec3f(water.x, lift, water.z));
}`;

const SILK = `
${TAKEN}
struct Between { @builtin(position) position: vec4f, @location(0) local: vec2f, @location(1) light: vec2f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) disc: vec4f, @location(2) water: vec3f, @location(3) arc: vec4f) -> Between {
  let t = water.y;
  let u = mix(max(0., t - .59), t, corner.x);
  let side = 2. * corner.y - 1.;
  let head = pearlAt(disc.xy, arc, u);
  let way = pearlAt(disc.xy, arc, u + .002) - head;
  let normal = vec2f(-way.y, way.x) / max(.001, length(way));
  let pos = head + normal * (side * frame.scale * 1.36);
  let glow = smoothstep(.0, .31, t) * (1. - smoothstep(.80, 1., t));
  return Between(clip(pos), vec2f(corner.x, side), vec2f(disc.w * glow, water.z));
}`;
const THREAD = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.local;
  let silk = textureSample(grainMap, tiled, p * vec2f(.92, .33) + vec2f(-frame.time, in.light.y));
  let axis = p.y + .27 * (silk.g - .5) + .21 * (1. - p.x) * sin(11. * p.x + in.light.y);
  let line = exp(-abs(axis) * min(11., frame.scale));
  let mist = exp(-abs(axis) * 2.8);
  let thread = .52 * line + .32 * mist * silk.b + .44 * smoothstep(.64, .89, silk.r) * mist;
  return vec4f(.96, .91, .71, .34) * (thread * in.light.x * p.x);
}`;

/** Distance behind the first crest, and the phase of the rings following it. */
const RINGS = `
fn behind(t: f32, r: f32) -> f32 { return t * (1.54 - .59 * t) - r; }
fn phaseAt(back: f32) -> f32 { return back * (40. + 47. * back); }`;

/** Long horizontal strokes carry the reflection. A passing wave leaves only their brightest edges. */
const MOONLIGHT = `
${LUMA}
${RINGS}
${BELL}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.local;
  var broken = in.water.x; let lifted = in.water.y; let seed = in.water.z;
  let px = pixelOf(in.position);
  let uv = px / frame.pixels;
  var bend = vec2f(0.);
  if (its.wave.z > 0.) {
    let d = (px - its.wave.xy) * vec2f(1., 2.) / its.wave.z;
    let r = length(d);
    let back = behind(its.wave.w, r);
    let reach = smoothstep(-.03, .03, back);
    let slope = reach * sin(phaseAt(back)) * exp(-6. * max(0., back)) * (1. - smoothstep(.52, 1., its.wave.w));
    bend = .28 * slope * d / max(.04, r);
    broken *= reach;
  }
  let t = frame.time + seed * 41.;
  let wide = textureSample(grainMap, tiled, p * vec2f(.12, .35) + vec2f(.013, .045) * t) - .5;
  let stroke = textureSample(grainMap, tiled, p * vec2f(.32, 1.82) + wide.rg * .062 + vec2f(-.022, .124) * t) - .5;
  let tip = textureSample(grainMap, tiled, p * vec2f(.75, 5.21) + wide.gb * .16 + vec2f(.04, .25) * t) - .5;
  let lake = textureSampleLevel(scene, clamped, uv, 0.).rgb;
  let tone = textureSampleLevel(scene, clamped, uv, 3.).rgb;
  let shore = textureSampleLevel(front, clamped, uv, 0.).r;
  let bare = mix(1. - shore, 1., lifted);
  let grain = .68 * stroke.g + .58 * tip.g + 2.3 * dot(lake - tone, LUMA);
  let crest = smoothstep(.04, .36, grain);
  let below = 1. - smoothstep(-1.1, .36, p.y);
  let lean = wide.r * .092 + stroke.b * .104 + tip.r * .08;
  let shear = stroke.r * 2.3 + tip.g * 1.36 + wide.a;
  let shift = vec2f(lean * (.8 + 1.7 * below) + broken * shear, .09 * wide.b + .047 * grain + broken * stroke.a * .83);
  let q = (p + (shift + bend) * (1. - lifted)) * vec2f(1., mix(1.10, 1., lifted));
  let r = length(q);
  let edge = .055 + 1.08 / in.light.x + .096 * below;
  let disc = 1. - smoothstep(1. - edge, 1. + edge, r);
  // The pale mountains in the moon are at rest even as the water that shows them turns.
  let ink = textureSample(grainMap, tiled, q * .39 + .37);
  let clouds = smoothstep(.38, .76, ink.r + .29 * (ink.g - .5) + .18 * stroke.a);
  let pearl = vec3f(1., .94, .787);
  let jade = vec3f(.51, .79, .83);
  let moon = mix(pearl, vec3f(.64, .80, .80), clouds * .69);
  let torn = smoothstep(-.29, .15, grain + tip.b * .24 - .22 * broken);
  let gleam = .77 + .09 * wide.a + .19 * grain;
  let surface = mix(mix(1., torn, .27 + .71 * below), torn * crest, broken);
  let seen = disc * mix(gleam * surface, 1., lifted);
  let hot = bell((r - .92) / (.045 + edge)) * (.39 + .57 * stroke.r) + .49 * crest;
  let body = mix(moon, pearl, lifted) * seen + vec3f(.16, .17, .14) * hot * disc * surface;
  // Long broken bars below the moon repeat the lights of the bell hall in the water.
  let fringe = bell((p.x + shift.x * .86) / (.57 + .51 * broken)) * bell((p.y + 1.2) / 1.1);
  let fleck = smoothstep(.13, .39, grain + .35 * tip.a);
  let shine = fringe * (.056 + .64 * fleck) * (1. - disc * .92);
  let glow = bell(length(p * vec2f(.94, 1.1)) / 1.8) * (.115 + .063 * wide.g + .29 * lifted);
  let chips = bell(length(p * vec2f(.64, 1.18))) * smoothstep(.15, .44, grain) * (.11 + .36 * broken);
  let light = glow * mix(jade, pearl, .48 + .38 * lifted) + (shine + chips) * mix(jade, pearl, .85) * (1. - lifted);
  let fade = 1. - smoothstep(1.99, 2.61, length(p * vec2f(1., 1.21)));
  let tint = 1. + .48 * (dot(lake, LUMA) - .25) + .15 * tip.a;
  let power = mix(select(.75, .9, seed == 0.), 1., lifted) * (1. - smoothstep(.984, 1., lifted));
  let shine_ = tint * body + light;
  return vec4f(shine_ / (1. + .84 * max(0., shine_.g - .91)), seen) * (in.light.y * bare * fade * power);
}`;

/** Dark troughs and broken crests travel over the paint. The map and outlines keep them off the boats and the landing. */
const EDDY = `
${RINGS}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = 2. * in.at - 1.;
  let t = its.age;
  let uv = pixelOf(in.position) / frame.pixels;
  let wash = textureSample(grainMap, tiled, p * vec2f(.82, .61) + vec2f(.01, -.08) * t);
  let ripple = textureSample(grainMap, tiled, p * vec2f(3.2, 4.1) + vec2f(-.13, .34) * t);
  let r = length(p + .036 * (wash.rg - .5) + .011 * (ripple.rg - .5));
  let back = behind(t, r);
  if (back < -.036 || (back > .54 && its.foam == 0.)) { return vec4f(0.); }
  let front_ = textureSampleLevel(front, clamped, uv, 0.).r;
  let wet = 1. - smoothstep(.39, .5, textureSampleLevel(motion, clamped, uv, 0.).b);
  let on = its.amount * wet * (1. - front_) * smoothstep(0., .07, t) * (1. - smoothstep(.48, 1., t));
  let phase = phaseAt(back);
  let slope = cos(phase);
  let feather = smoothstep(-.034, .002, back) * exp(-max(0., back) * 6.) * (1. - smoothstep(.4, .54, back));
  let ridge = pow(max(0., slope), 10.);
  let stroke = smoothstep(.28, .79, wash.a * .47 + ripple.b * .53);
  let bend = vec2f(p.x, -p.y * .5) / max(.06, r) * (.49 + .25 * its.foam) * sin(phase);
  let paint = textureSampleLevel(scene, clamped, uv + bend * frame.scale / frame.pixels, 0.).rgb;
  let silver = mix(vec3f(.43, .84, .94), vec3f(.99, .95, .79), stroke);
  let crest = ridge * (.061 + .39 * stroke) * (1. + .36 * its.foam);
  let surge = vec4f(paint * (.65 + .22 * slope) + silver * crest, .65) * (on * feather);
  if (its.foam == 0. || r > .65) { return surge; }
  let torn = r + .13 * (wash.a - .5) + .093 * (ripple.r - .5);
  let white = textureSample(grainMap, tiled, p * 8. + ripple.rg * .17 + vec2f(.13, -.32) * t);
  let edge = .08 + .34 * t + .059 * sin(13. * t);
  let hole = (1. - smoothstep(.08, .23, torn)) * (1. - smoothstep(.13, .36, t));
  let crest_ = exp(-abs(torn - edge) * 21.) * (.47 + 1.47 * white.g);
  let bubbles = smoothstep(.44, 1.1, white.r + .32 * ripple.b) * (1. - smoothstep(.10, .32, torn));
  let froth = (.79 * crest_ + bubbles * .66) * its.foam * on * smoothstep(0., .11, t);
  return surge + vec4f(.014, .081, .13, 1.) * hole * on * .65 + vec4f(.73, .94, 1., .7) * froth;
}`;

/** The eye and gill cover turn with the head. The two halves of the tail twist on the last joint and trail the turn of the spine. */
const CARP = `
${constants(CARP_PARTS)}
const SHEET = ${vector(CARP_SHEET.width, CARP_SHEET.height)};
const SKIN = ${vector(...CARP_SHEET.flank)}; const CREST = ${vector(...CARP_SHEET.dorsal)};
const FORK = ${vector(...CARP_SHEET.tail)}; const PADDLE = ${vector(...CARP_SHEET.fin)};
const PI = 3.14159265;
struct Between {
  @builtin(position) position: vec4f, @location(0) uv: vec2f, @location(1) normal: vec3f, @location(2) above: f32,
  @location(3) local: vec2f, @location(4) @interpolate(flat) part: f32,
}
fn joint(s: f32) -> vec4f {
  let link = s * ${float(CARP_JOINTS - 1)};
  let i = min(i32(link), ${CARP_JOINTS - 2});
  return mix(its.spine[i], its.spine[i + 1], link - f32(i));
}
fn girth(s: f32) -> f32 {
  let head = clamp(1. - s / .33, 0., 1.);
  return .034 + .136 * pow(max(0., 1. - head * head), .76) * (1. - .93 * smoothstep(.35, 1., s));
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) part: f32) -> Between {
  let u = corner.x; let v = corner.y; let t = its.flight;
  let beat = sin(12. * t - u * 3.6);
  let roll = -.22 + .29 * sin(6. * t - .7);
  var s = u; var offset = vec3f(0.); var n = vec3f(.05, .46, .82);
  var tile = SKIN; var skin = corner;
  if (part == FLANK) {
    s = .5 - .5 * cos(u * PI);
    let a = (v - .5) * PI;
    let up = -sin(a); let near = cos(a);
    let r = girth(s);
    let nose = 1. - smoothstep(.0, .138, s);
    let hinge = 1. - smoothstep(.01, .162, abs(v - .55));
    let chin = nose * smoothstep(.5, .68, v) * its.feeding;
    let jaw = nose * (.008 - .018 * abs(up) - (.012 + .049 * its.feeding) * hinge);
    offset = vec3f(jaw, up * r + .012 * nose - (.052 - .021 * its.gulp) * chin, .76 * near * r);
    n = normalize(vec3f((girth(s + .006) - girth(s - .006)) / .012, up, near / .76));
    skin = clamp(vec2f(s, v + roll * near / PI), vec2f(.009, .021), vec2f(.991, .979));
  } else if (part == TAIL) {
    tile = FORK;
    s = 1.;
    let reach = u * .655 - .064;
    let twist = .65 * sin(16. * t - 3.9 * u) + roll;
    let high = (.5 - v) * (.47 + .15 * u);
    offset = vec3f(-reach * (.94 + .06 * cos(twist)), high * cos(twist) + .11 * u * u * beat, high * sin(twist) + .13 * u * beat);
    n = normalize(vec3f(.31 * beat, .24 - sin(twist), 1.));
  } else if (part == DORSAL) {
    tile = CREST;
    s = .261 + .61 * u;
    let high = (.79 - v) * .206;
    offset = vec3f(0., girth(s) + high * cos(roll), high * (.19 * beat - roll));
  } else if (part >= WHISKER) {
    let side = select(-1., 1., part == WHISKER);
    s = .029;
    let long = select(.33, .48, part == WHISKER);
    let bend = sin(6.2 * u - 11. * t + side);
    let width = (.5 - v) * max(.014, 2.6 * frame.ratio / its.span) * (1. - .81 * u);
    offset = vec3f(-long * u, -.023 - .21 * (1. - exp(-5. * u)) + .06 * u * bend + width, side * (.055 + .16 * u));
  } else {
    tile = PADDLE;
    let belly = part == BELLY;
    s = select(.284, .639, belly);
    let side = select(1., -1., part == FAR);
    let size = select(.475, .26, belly);
    let open = select(.23 + .31 * sin(PI * t) + .14 * beat, .37, belly);
    let reach = u * size;
    let high = (.24 - v) * size * .56;
    let stroke = .74 + .49 * cos(t * 9. - 2.5 * u);
    offset = vec3f(-reach * cos(open) - high * sin(open),
      -girth(s) * select(.39, .86, belly) + high * cos(open) - reach * sin(open) * sin(stroke) * side,
      (girth(s) * .55 + reach * sin(open) * cos(stroke)) * side);
    n = normalize(vec3f(-.24, .47 + beat * .42, side));
  }
  let bone = joint(s);
  let forward = vec3f(cos(bone.z) * cos(bone.w), sin(bone.z) * cos(bone.w), sin(bone.w));
  let up = vec3f(-sin(bone.z), cos(bone.z), 0.);
  let basis = mat3x3f(forward, up, cross(forward, up));
  let turned = basis * offset;
  var at = bone.xy + turned.xy;
  let above = at.y - its.surface + turned.z * ${float(TILT / RISE)};
  if (its.mirror > 0.) {
    let wave = .047 * sin(at.y * 48. + 22. * t) + .022 * sin(at.y * 87. + at.x * 2. - t * 13.);
    at = vec2f(at.x + wave, its.surface - .34 * above - turned.z * .23);
  }
  return Between(clip(its.origin + at * its.span), (tile.xy + skin * tile.zw) / SHEET, basis * n, above, vec2f(s, v), part);
}`;

/** The lake lights the belly. As each moon goes in, a glint passes from the lip to the edge of the gill. */
const SCALES = `
fn fall(x: f32) -> f32 { return exp(-x * x); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let t = its.flight;
  let uv = in.uv; let p = in.local;
  let water = textureSample(grainMap, tiled, pixelOf(in.position) * vec2f(.002, .011) / frame.detail + vec2f(.03, -.11) * t);
  let edge = in.above + (water.b - .5) * .044;
  if (edge < -.32) { return vec4f(0.); }
  let ink = textureSample(picture, clamped, uv);
  if (its.mirror > 0.) {
    let a = smoothstep(0., .12, edge) * (.063 + .39 * smoothstep(.3, .83, water.r)) * its.amount;
    return vec4f(mix(vec3f(.025, .20, .26) * ink.a, ink.rgb, .46 * water.g), ink.a) * a;
  }
  if (in.part >= WHISKER) {
    let silk = (1. - smoothstep(.0, .49, abs(p.y - .5))) * smoothstep(-.08, .09, edge);
    return vec4f(.94, .75, .43, 1.) * silk * its.amount * .85;
  }
  let soft = textureSampleLevel(picture, clamped, uv, 1.6 + max(0., log2(694. / its.span)));
  let brush = textureSample(grainMap, tiled, uv * vec2f(12., 7.)) - .5;
  let wet = textureSample(grainMap, tiled, uv * vec2f(4., 11.) + brush.rg * .092 - vec2f(1.3, .04) * t) - .5;
  let n = normalize(in.normal + .26 * brush.rgb + .28 * wet.gba);
  let light = normalize(vec3f(-.48, .82, .51));
  let lit = max(0., dot(n, light));
  let sky = max(0., dot(n, normalize(light + vec3f(0., 0., 1.))));
  let highlight = pow(sky, 47.) * (.27 + .57 * brush.r) + .38 * pow(sky, 187.);
  let rim = (1. - smoothstep(.0, .52, abs(n.z))) * (.45 + .55 * lit);
  let flake = smoothstep(.02, .19, ink.g - soft.g);
  let silver = vec3f(.86, .98, 1.);
  let glint = (.046 + .33 * lit + .19 * rim) * flake + highlight;
  let streak = smoothstep(.24, .47, wet.b + .46 * brush.r);
  var colour = (ink.rgb + (ink.rgb - soft.rgb) * .14) * (.49 + .48 * lit + .29 * brush.r);
  colour *= vec3f(.96, 1., 1.063);
  colour += ink.a * (silver * (.74 * glint + .14 * rim + .20 * streak) + vec3f(.05, .25, .34) * max(0., -n.y));
  if (in.part == FLANK) {
    let gape = (1. - smoothstep(.0, .085, p.x)) * (.007 + .087 * its.feeding);
    let lip = abs(p.y - .55);
    let mouth = (1. - smoothstep(gape, gape + .025, lip)) * (1. - smoothstep(.03, .087, p.x));
    colour = mix(colour, vec3f(.19, .064, .047) * ink.a, mouth);
    let flush = fall(p.x / .083) * fall((p.y - .54) / .28) * its.gulp;
    colour += ink.a * vec3f(1., .76, .34) * (.72 * flush + .095 * its.feeding * fall((p.x - .24) / .095));
    colour *= 1. - .24 * smoothstep(.84, .995, p.x);
  } else {
    colour += max(0., ink.a - soft.a) * vec3f(.39, .31, .16);
    if (in.part == FAR) { colour *= .62; }
  }
  let peak = max(colour.r, max(colour.g, colour.b));
  colour /= 1. + .86 * max(0., peak - .88);
  let air = smoothstep(-.06, .04, edge);
  let shine = fall(edge / .035) * vec3f(.56, .86, .91);
  let deep = mix(vec3f(.036, .25, .29) * ink.a, colour * vec3f(.51, .79, .85), .67);
  let amount = mix(.51 * smoothstep(-.30, .0, edge), 1., air) * its.amount;
  return vec4f(mix(deep, colour, air) + shine * ink.a, ink.a) * amount;
}`;

const DROP = `
struct Between {
  @builtin(position) position: vec4f, @location(0) local: vec2f, @location(1) light: vec3f,
}`;

/** The first fans of water come apart into smaller drops, each with a different time of flight. */
const SPLASH = `
${DROP}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let drop = seed.x < .78;
  let lag = .55 * seed.y * seed.y;
  let life = (.32 + .81 * seed.z) * (1. + .15 * its.dive);
  let ago = (its.age - lag) / life;
  let trail = select(.51 - .29 * seed.z, .016 + seed.x * .075, drop);
  let u = clamp(ago - trail * (1. - corner.x), 0., 1.);
  let turn = 6.283 * seed.w + 1.8 * its.dive;
  let way = vec2f(cos(turn), .47 * sin(turn));
  let reach = (8. + 17. * fract(seed.y * 8.7)) * life;
  let drift = mix(-2.4, 3.1, its.dive);
  let speed = reach * way + vec2f(drift, 0.);
  let high = 43. * life * life;
  let path = (1.1 + 2.9 * seed.y) * way + u * speed + vec2f(0., high * u * (1. - u));
  let tangent = normalize(speed + vec2f(0., high * (1. - 2. * u)));
  let root = select(.24 + 1.06 * seed.y, .065 + .21 * seed.y, drop);
  let width = max(frame.detail, root * frame.scale * (1. - .44 * u));
  let at = its.origin + frame.scale * path + vec2f(-tangent.y, tangent.x) * width * (2. * corner.y - 1.);
  let strong = smoothstep(0., .086, ago) * (1. - smoothstep(.64, 1., ago)) * (.69 + .21 * cos(turn));
  return Between(clip(at), corner, vec3f(strong, seed.w, select(0., 1., drop)));
}`;

/** The beads leave the body behind and fall back to the water. */
const BEADS = `
${DROP}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) start: vec4f, @location(2) bead: vec2f) -> Between {
  let t = its.age - bead.x;
  let at = start.xy + t * (start.zw - vec2f(0., 37. * t));
  let speed = start.zw - vec2f(0., 74. * t);
  let along = speed / max(.001, length(speed));
  let size = max(frame.detail * 1.16, frame.scale * (.056 + .142 * bead.y));
  let d = (corner - .5) * size * 2.;
  let shift = along * (d.x * (1. + .031 * length(speed))) + vec2f(-along.y, along.x) * d.y;
  let pos = (at - frame.camera.xy) * frame.scale + frame.pixels * .5;
  let light = smoothstep(0., .065, t) * (1. - smoothstep(.47, .93, t)) * smoothstep(0., 1.4, at.y - ${float(WATERLINE)});
  return Between(clip(pos + shift * light), corner, vec3f(light, bead.y, 1.));
}`;
const SPRAY = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.local;
  let r = abs(2. * p.y - 1.);
  let noise = textureSample(grainMap, tiled, vec2f(p.x * .8, .16 * p.y + in.light.y * 7.) + vec2f(its.age * -.4, .0));
  let bead = 1. - smoothstep(.20, 1., length(vec2f(2. * p.x - 1., r)));
  let veil = (1. - smoothstep(.11, .87, r + .57 * (noise.b - .5))) * smoothstep(.01, .48, p.x) * (1. - smoothstep(.86, 1., p.x));
  let bright = mix(vec3f(.23, .64, .82), vec3f(.99, 1., .97), smoothstep(.1, .76, noise.g + p.y * .28));
  let light = mix(veil * (.47 + .36 * noise.r), bead, in.light.z) * in.light.x * its.amount;
  return vec4f(bright, .72) * light;
}`;

export const STAGES = {
  moon: [MOON, MOONLIGHT], moonTrail: [SILK, THREAD], eddy: [RECTANGLE, EDDY], carp: [CARP, SCALES], splash: [SPLASH, SPRAY], beads: [BEADS, SPRAY],
} satisfies Stages;
