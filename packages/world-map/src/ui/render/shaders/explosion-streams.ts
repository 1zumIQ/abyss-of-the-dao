import { RISE, TILT } from '../../art/kun';
import { SPIRAL } from '../../life/explosion-streams';
import { constants, EDGES, LOTS } from './numbers';
import type { Stages } from './source';

/**
 * The tones of what the spell draws together: black ink with violet in it, a violet rim, and along that a thin edge that is nearly white. One after the other from the rim inwards, with an edge between each two of them, as in a drawn film. `blue` turns the
 * light in it from violet to blue.
 */
const INKS = `
const INK = vec3f(.030, .012, .062); const DEEP = vec3f(.105, .034, .245);
fn inked(deep: f32, soft: f32, blue: f32) -> vec4f {
  let rim = mix(vec3f(.450, .130, .930), vec3f(.170, .300, .960), blue); let edge = mix(vec3f(.900, .640, 1.), vec3f(.640, .900, 1.), blue);
  var c = mix(edge, rim, smoothstep(.115 - soft, .115 + soft, deep)); c = mix(c, DEEP + rim * .10, smoothstep(.27 - soft, .27 + soft, deep)); c = mix(c, INK, smoothstep(.47 - soft, .47 + soft, deep));
  return vec4f(c, 1.) * smoothstep(-soft, soft, deep);
}`;

/** Where something that is drawn in is after such a share of its way: to the right and to the north on the ground, and how high it is over that. 'way' says from which side it comes, how far away it begins, how high it flies and how far around it goes. */
const DRAWN_IN = `
fn drawnIn(way: vec4f, bends: f32, falls: f32, share: f32) -> vec3f {
  let left = clamp(1. - share, 0., 1.); let s = 1. - left; let far = way.y * pow(left, bends); let turn = way.x + way.w * pow(s, 1.30);
  let climbs = pow(max(sin(3.14159 * pow(s, .86)), 0.), .85); let sinks = pow(left, .92);
  return vec3f(cos(turn) * far, sin(turn) * far, 2.5 + way.z * mix(climbs, sinks, falls));
}
fn seenAt(p: vec3f) -> vec2f { return vec2f(p.x, p.y * LIES + p.z * RISES); }`;

/** The ground over which it turns. */
const SPIRALS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = (corner * 2. - 1.) * vec2f(REACH, REACH * LIES) + vec2f(0., 26. * corner.y); return Between(clip(its.origin + p * frame.scale), p);
}`;
/**
 * A spiral like that of a drain, on the ground: its arms run along the way that everything takes, so that whatever is seen in them runs inwards along them. It is only the undertow of the streams above, dark violet over the land with fine lines in it: broad and faint
 * farther out, and narrow and dark on its way in.
 */
const SPIRAL_ARMS = `
${constants({ lies: TILT, rises: RISE, reach: SPIRAL })}
${EDGES}
${LOTS}
const ARMS = 5.; const WINDS = 1.18;
/** How deep a spot lies in one of the arms, below 0 beside them, and how fine lines run in it. */
fn arm(round_: f32, far: f32) -> vec2f {
  let turns = round_ * ARMS; let which = floor(turns); let own = lots(which, 1.7); let along = log(max(far, 1.) / REACH);
  // All that is seen in them is drawn out along their way.
  let flow = textureSampleLevel(grainMap, tiled, vec2f(round_ * 5., along * .30 + .26 * frame.time), 2.4); let hair = textureSampleLevel(grainMap, tiled, vec2f(round_ * 14., along * .16 + .34 * frame.time), 1.4);
  let off = abs(fract(turns) - .5 + .16 * (own.x - .5) + .10 * (flow.g - .5)) * 2.; let room = .66 * (.66 + .50 * own.y) * mix(.45, 1., smoothstep(20., 170., far));
  // Its head comes in pointed, and in the end its rim follows.
  let head = far - its.comes * (.86 + .28 * own.z); let rim = its.goes * (.80 + .20 * own.x) - far; let ends = min(smoothstep(0., .15 * REACH, head), smoothstep(0., .34 * REACH, rim));
  return vec2f((1. - off / max(room, .001)) * .90 + .50 * (flow.r - .5) - 1.25 * (1. - ends), hair.g);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let g = vec2f(in.at.x, in.at.y / LIES); let far = length(g); if (far > REACH || far < 1.) { discard; }
  let found = arm(fract((atan2(g.y, g.x) - its.turned + WINDS * log(far / REACH)) / 6.28319), far); let deep = found.x; if (deep < -.2) { discard; }
  let cover = smoothstep(-.06, .34, deep); let lines = smoothstep(.50, .70, found.y) * smoothstep(.05, .30, deep); let rim = smoothstep(-.02, .06, deep) * smoothstep(.24, .08, deep);
  let light = vec3f(.300, .085, .660) * (.62 * rim + .42 * lines) * mix(.7, 1.3, smoothstep(220., 60., far)); let fades = its.shine * smoothstep(REACH, .42 * REACH, far) * edged(pixelOf(in.position) / frame.pixels);
  return vec4f(vec3f(.034, .012, .070) * cover * .66 + light, cover * .66) * fades;
}`;

/** A stream as a strip along its way. It turns over as it goes, and where it does it is narrow. */
const STREAMERS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) place: vec2f, @location(2) @interpolate(flat) looks: vec4f, @location(3) @interpolate(flat) form: vec4f, @location(4) half_: vec2f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) way: vec4f, @location(2) form: vec4f, @location(3) looks: vec4f) -> Between {
  let from_ = looks.y; let to_ = min(looks.x, 1.); let s = mix(from_, to_, corner.x); let here = drawnIn(way, form.x, form.y, s); let p = seenAt(here); let next = seenAt(drawnIn(way, form.x, form.y, min(s + .004, 1.))); let last = seenAt(drawnIn(way, form.x, form.y, max(s - .004, 0.)));
  let along = normalize(next - last + vec2f(1e-4, 0.)); let side = corner.y * 2. - 1.; let far = length(here.xy);
  // The nearer it gets to the seal, the more of it is light and the less of it is left: over that it is a thin strand.
  let twist = .42 + .58 * abs(cos(s * (3.4 + 3. * form.w) - 1.1 * frame.time + form.w * 19.)); let slim = smoothstep(0., .24, s) * mix(.20, 1., mix(smoothstep(40., 190., far), 1., .30 * form.y)) * smoothstep(0., 26., far + 3.); let ends = pow(clamp((to_ - s) / .20 + step(1., looks.x), 0., 1.), .7) * pow(clamp((s - from_) / .18 + step(from_, .001) * .4, 0., 1.), .7);
  // One that would be thinner than a pixel gets fainter instead. What goes on is how far a spot is from its middle and how wide it is there: as a share of its width, that would bend wherever it gets narrower.
  let own = form.z * twist * slim * ends; let least = .60 / frame.scale; let half_ = max(own, least); let off = side * (half_ * ROOM + 1.2 / frame.scale); return Between(clip(its.origin + (p + vec2f(-along.y, along.x) * off) * frame.scale), vec2f(s, off), vec2f(here.y, far), looks, vec4f(form.zw, form.y, way.y), vec2f(half_, min(own / least, 1.)));
}`;
const STREAMER = `
${constants({ lies: TILT, rises: RISE })}
/** So many times as wide as itself it is seen with the light around it. */
const ROOM = 3.2;
${EDGES}
${INKS}
${DRAWN_IN}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // Behind the tower or before it. Where it comes round, what lies before it takes over little by little.
  let near = smoothstep(10., -16., in.place.x); let before_ = its.half_ < 0.; if (select(1. - near, near, before_) <= .004) { discard; }
  let s = in.at.x; let v = in.at.y / in.half_.x; let luck = in.form.y; let long = in.form.w; let px = 1. / (max(in.half_.x, .01) * frame.scale); let broad = smoothstep(1.2, 5., in.half_.x);
  // Hairs of a brush that was drawn along it. They are long, and run ahead with what runs in it.
  let flow = textureSampleLevel(grainMap, tiled, vec2f(s * long / 520. - .30 * frame.time + luck * 7., v * .17 + luck * 3.), 2.2); let hair = textureSampleLevel(grainMap, tiled, vec2f(s * long / 640. - .46 * frame.time + luck * 5., v * .62 + luck), 1.2);
  let young = smoothstep(.34, 0., s); let deep = 1. - abs(v) + (.44 * (flow.r - .5) + .36 * (hair.g - .5)) * mix(.30, 1., broad) - young * mix(.10, .20 + 1.2 * abs(hair.b - .3), broad);
  let blue = clamp(in.looks.w + .6 * (flow.g - .5), 0., 1.); let hot = smoothstep(150., 26., in.place.y) * mix(1., .8, in.form.z); let soft = clamp(1.3 * px, .02, .30);
  // Black in its middle as long as it is broad. As it runs together violet comes up in that, and in the end it is light alone.
  let tone = mix(deep * .50, deep, broad) - .30 * hot * step(0., deep); var paint = inked(tone, soft, blue);
  // Strands of light within the black.
  let strand_ = abs(fract(v * .80 + 1.1 * flow.b + luck) - .5); let veins = (smoothstep(.10, .015, strand_) * .8 + .8 * smoothstep(.63, .76, hair.r)) * smoothstep(.22, .46, deep) * broad; let violet = mix(vec3f(.360, .120, .820), vec3f(.150, .290, .900), blue);
  paint = vec4f(mix(paint.rgb, mix(violet, vec3f(.86, .66, 1.), .35 * hair.b) * paint.a, min(veins, 1.) * .66), paint.a); paint = vec4f(mix(paint.rgb, mix(violet * 1.1, vec3f(.98, .86, 1.), hot) * paint.a, .82 * hot), paint.a);
  // One that is about as thin as a pixel has a single tone, or it would be a row of dots.
  let thick = in.half_.x * frame.scale; paint = mix(paint, vec4f(violet * .75, .70) * clamp(thick + .5 - abs(in.at.y) * frame.scale, 0., 1.), 1. - smoothstep(.8, 2.2, thick));
  let out_ = max(abs(v) - .86, 0.) / (ROOM - .86); let glow = (.55 * exp(-out_ * 9.) + .45 * exp(-out_ * 2.6)) * smoothstep(1., .55, out_) * (1. - paint.a); paint += vec4f(violet * glow * mix(.62, .95, hot), 0.);
  paint *= vec4f(vec3f(edged(pixelOf(in.position) / frame.pixels)), 1.) * in.looks.z * in.half_.y * mix(1., .45, young);
  // The part behind and the part before it add up to all of it, however much shines through.
  return paint * select((1. - near) / max(1. - paint.a * near, .004), near, before_);
}`;

/** Sparks that are carried along: small stars with four points and mere dots. Each follows from four chance numbers and the time. */
const MOTES = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) looks: vec4f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let lives = its.lives * (.62 + .60 * fract(seed.w * 7.31)); let turns = its.age / lives + seed.z * 3.; let own = fract(seed + floor(turns) * vec4f(.754, .569, .438, .618)); let age = fract(turns); let born = its.age - age * lives;
  let falls = step(.72, own.z); let way = vec4f(own.x * 6.28319 + .16 * its.age, mix(mix(90., 310., own.y), 60. + 80. * own.y, falls), mix(6. + 90. * own.w * own.w, 40. + 140. * own.w, falls), mix(3.4, 7., falls) * (.8 + .4 * own.w));
  // Others climb along the ray, close around it.
  let climbs = vec3f(vec2f(cos(own.x * 6.28319 + age * 5.), sin(own.x * 6.28319 + age * 5.)) * (1.5 + 11. * own.y * own.y) * (1. + .8 * age), its.climbs * age * (.45 + .65 * own.z));
  let here = select(drawnIn(way, mix(1.15, .62, falls), falls, pow(age, 1.5)), climbs, its.climbs > 0.); let star = step(select(.55, .30, its.climbs > 0.), fract(own.y * 13.7)); let twinkles = .55 + .45 * sin(age * 34. + own.x * 50.);
  let size = max((mix(.55, 1.15, own.w) + star * mix(1.7, 7.2, pow(fract(own.x * 9.1), 3.))) * frame.scale, mix(1.1, 2.6, star) * frame.ratio) * mix(1., .55, age); let q = corner * 2. - 1.; let shown = step(0., born) * step(born, its.until) * smoothstep(0., .14, age) * smoothstep(1., .82, age) * select(step(0., here.y * its.half_ + 1e-3), 1., its.climbs > 0.);
  return Between(clip(its.origin + seenAt(here) * frame.scale + q * size), q, vec4f(star, select(fract(own.z * 5.3 + own.x), .9 + .2 * own.w, its.climbs > 0.), shown * twinkles * its.amount, size));
}`;
const MOTE = `
${constants({ lies: TILT, rises: RISE })}
${DRAWN_IN}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let a = abs(in.at); let px = 1.2 / in.looks.w; let kind = in.looks.y;
  let hue = select(select(select(mix(vec3f(1., .72, .28), vec3f(1., .90, .56), smoothstep(.9, 1.1, kind)), vec3f(.38, .94, 1.), kind < .86), vec3f(1., .36, .92), kind < .62), vec3f(.76, .52, 1.), kind < .42);
  let point = max((1. - a.y) * (1. - a.y) * .17 - a.x, (1. - a.x) * (1. - a.x) * .17 - a.y); let star = smoothstep(-px * .4, px * .8, point) + exp(-dot(a, a) * 26.); let dot_ = smoothstep(1., .55, length(a)); let body = mix(dot_, star, in.looks.x); let heart = mix(smoothstep(.65, .2, length(a)), exp(-dot(a, a) * 34.), in.looks.x);
  let air = exp(-dot(a, a) * 7.) * smoothstep(1., .7, length(a)) * .22 * in.looks.x;
  return vec4f(mix(hue, vec3f(1.), min(heart, 1.)) * min(body, 1.4) + hue * air, .75 * min(body, 1.)) * in.looks.z;
}`;

/** The spot in which all of it ends. */
const FOCI = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between { let q = corner * 2. - 1.; return Between(clip(its.origin + q * its.wide * vec2f(2.4, 1.5) * frame.scale), q * vec2f(2.4, 1.5)); }`;
/** A star that burns white, with a violet rim: two long points that lie across, two short ones that stand up, and between them the slants. Around it rings of light close in on it over the ground, one after the other. */
const FOCUS = `
${constants({ lies: TILT })}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = in.at; let a = abs(q); let px = 1.2 / (its.wide * frame.scale); let t = frame.time; let lives = .94 + .06 * sin(37. * t);
  // Its points are drawn with four strokes, thick where they begin.
  let across = pow(max(1. - a.x / 1.42, 0.), 1.7) * .115 - a.y; let up = pow(max(1. - a.y / .98, 0.), 1.7) * .100 - a.x; let o = abs(vec2f(q.x + q.y, q.x - q.y)) * .7071; let slant = pow(max(1. - max(o.x, o.y) / .50, 0.), 1.5) * .062 - min(o.x, o.y);
  // Where a point has run out there is nothing left of it, not even a line.
  let rays = max(max(across, up), slant) - 1.1 * px; let body = smoothstep(-px, px, rays); let far = length(q * vec2f(1., 1.28));
  let core = smoothstep(.165 + px, .165 - px, far / lives); let shell = smoothstep(.250 + px, .250 - px, far / lives); let halo = exp(-far * 4.4) * .80 + exp(-far * far * 1.7) * .22;
  // They run together faster and faster.
  let ground_ = length(q * vec2f(1., 1. / LIES)); var rings = 0.;
  for (var i = 0; i < 3; i++) { let share = fract(t * (.85 + .75 * its.drawn) + f32(i) / 3.); let r = 1.45 * (1. - share * share); let thin = .010 + .016 * share; rings += smoothstep(thin + px * 1.6, thin - px, abs(ground_ - r)) * smoothstep(0., .25, share) * smoothstep(1., .80, share); }
  let violet = vec3f(.56, .22, 1.); let rose = vec3f(1., .56, .96);
  let light = violet * halo + mix(violet, rose, .5) * rings * .75 + rose * max(body, shell) + vec3f(1.) * max(core, smoothstep(-px, px, rays - .020)) * .9;
  return vec4f(light, clamp(max(core, max(body, shell * .8)) + .25 * halo, 0., 1.)) * its.shine;
}`;

/** The light that the tower sheds on the air around: 'at' is a spot on the picture from its foot, in 亿里. */
const BLOOMS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between { let p = mix(vec2f(-1.75 * its.wide, -1.25 * its.wide), vec2f(1.75 * its.wide, its.high + 1.2 * its.wide), corner); return Between(clip(its.origin + p * frame.scale), p); }`;
/** Broad and soft, red around all of it, warmer in its middle, and violet over the ground where everything runs together. It lies behind the seals, so these stand out from it. */
const BLOOM = `
${constants({ lies: TILT })}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at; let w = its.wide; let up = clamp(p.y, 0., its.high); let body = length(vec2f(p.x, (p.y - up) * 1.35)) / w; let foot = length(vec2f(p.x, p.y / .63)) / w;
  let thin = (fract(sin(dot(pixelOf(in.position), vec2f(12.9898, 78.233))) * 43758.5453) - .5) / 160.; let edge = smoothstep(1.7, 1.0, body);
  let light = vec3f(1., .110, .045) * exp(-2.3 * body * body) * .34 + vec3f(1., .330, .090) * exp(-9. * body * body) * .22 + vec3f(1., .100, .050) * exp(-2.6 * foot * foot) * .26 + vec3f(.420, .130, .900) * exp(-7. * foot * foot) * .55 * its.drawn;
  return vec4f(max(light + thin, vec3f(0.)) * edge * its.shine, 0.);
}`;

export const STAGES = {
  spiral: [SPIRALS, SPIRAL_ARMS], stream: [STREAMERS, STREAMER], mote: [MOTES, MOTE], bloom: [BLOOMS, BLOOM], focus: [FOCI, FOCUS],
} satisfies Stages;
