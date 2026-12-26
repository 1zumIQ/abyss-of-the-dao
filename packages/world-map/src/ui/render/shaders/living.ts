import { DIAL_RINGS, JET_SPREAD, JOINTS, PLUME_FOOT, STREAK } from '../contract';
import { LUMA } from './numbers';

/** A leaning rectangle of the screen around the middle of a layer. */
export const PANEL = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }    // -1 to 1 across it
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let at = corner * 2. - 1.; let d = at * its.area.zw; let lean = its.lean;
  return Between(clip(its.area.xy + vec2f(lean.x * d.x - lean.y * d.y, lean.y * d.x + lean.x * d.y)), at);
}`;

const HEAD = `
/** The pixel, from the south-west corner of the canvas. */
var<private> pixel: vec2f;
const TAU = 6.2831853;
${LUMA}
/** Light over what lies behind it. It takes the place of what it outshines, so it never burns out to white. */
fn shine(light: vec3f) -> vec4f {
  let c = 1. - exp(-light);
  return vec4f(c, max(c.r, max(c.g, c.b)));
}
/** The painting so many pixels from this one, with all that moves where it is now, and more blurred the higher the level. */
fn paint(offset: vec2f, level: f32) -> vec3f { return textureSampleLevel(scene, clamped, (pixel + offset) / frame.pixels, level).rgb; }
/** How much paint is of the layer's own colour, so that only what is painted in it comes to life. */
fn own(c: vec3f) -> f32 { return smoothstep(.86, .975, dot(normalize(c + .01), normalize(its.hue + .01))); }
/** How vivid a colour is, from grey to pure. */
fn vivid(c: vec3f) -> f32 { let high = max(c.r, max(c.g, c.b)); return (high - min(c.r, min(c.g, c.b))) / max(high, .02); }
/**
 * Lets a share of each colour through and lays light over it, on the scene as it stands. That has laid light and mist over
 * the paint already and may have moved it, so nothing more is taken from it.
 */
fn relit(was: vec3f, share: vec3f, light: vec3f) -> vec4f {
  let white = min(light.r, min(light.g, light.b)); let kept = min(share.r, min(share.g, share.b));
  // About as bright as the light in the air has made it by now. The fuller a colour is already, the less it can gain.
  let there = 1. - (1. - was) * (1. - was * .2);
  return vec4f(white + (light - white) * (1. - there) + there * (share - kept) * (1. - white), 1. - kept * (1. - white));
}
/** Turns the paint that was there into another: what a colour gains is laid on as light, and only what it loses is taken away. */
fn instead(was: vec3f, now: vec3f) -> vec4f { return relit(was, min((now + .05) / (was + .05), vec3f(1.)), clamp((now - was) / (1.02 - was), vec3f(0.), vec3f(1.))); }
/** Light added to paint, which never burns out to white. */
fn lit(c: vec3f, light: vec3f) -> vec3f { return 1. - (1. - c) * exp(-light); }`;

/** Each of them says how it looks at a spot: what it adds, and in alpha how much of what is there it covers. */
const panel = (look: string) => `${HEAD}
/** The spot in the panel. */
var<private> at: vec2f;
${look}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  pixel = pixelOf(in.position);
  at = in.at;
  return look() * its.amount;
}`;

/** What flies knows from the maps where the air is open, so that whatever stands there hides it. */
export const OPEN = `
/** How much shows of something that flies over this pixel: all of it in front (1), and only what hangs in open air behind (0). */
fn open(near: f32) -> f32 {
  let spot = pixel / frame.pixels;
  return max(smoothstep(.10, .40, textureSampleLevel(air, clamped, spot, 0.).r) * (1. - textureSampleLevel(front, clamped, spot, 0.).r), smoothstep(.40, .60, near));
}`;

/** Line art: widths and distances are in pixels, so a line stays crisp at every size. */
const LINES = `
fn chance(a: f32, b: f32) -> f32 { return fract(sin(dot(vec2f(a, b) + its.seed, vec2f(127.1, 311.7))) * 43758.5453); }
/** Light of a line 'width' pixels wide at 'd' pixels from it: a crisp core in a thin glow. */
fn stroke(d: f32, width: f32) -> f32 {
  let w = max(width, .9);
  return (smoothstep(w * .5 + .7, w * .5 - .5, d) + .22 * exp(-d * d / (w * w * 9.)) + .10 * exp(-d / (w * 6.))) * min(1., width / .9);
}`;

export const PATCHES = {
  /** One small living flame, or a ghost's: thin tongues of light that split and tear off, clear between them, around a small bright heart. */
  flame: panel(`
fn look() -> vec4f {
  let h = at.y * .5 + .5; let t = frame.time * its.speed + its.seed * 7.;
  let n = textureSample(grainMap, tiled, vec2f(at.x * .30 + its.seed, h * .30 - t * .30)); let m = textureSample(grainMap, tiled, vec2f(at.x * .85 - its.seed, h * .62 - t * .62));
  let x = at.x * .5 + (textureSample(grainMap, tiled, vec2f(its.seed, h * .13 - t * .17)).r - .5) * 1.1 * h * h + (m.r - .5) * .16 * h;
  let broad = .24 * pow(max(sin(3.14159 * pow(clamp(h, 0., 1.), .58)), 0.), .8) * (.55 + .9 * n.b); let side = abs(x) / max(broad, .001);
  let veil = smoothstep(1.05, .25, side) * smoothstep(0., .07, h) * smoothstep(1., .45, h + (n.g - .5) * .7);
  // Light runs up in folds, brightest where one is seen from its edge.
  let fold = 1. - abs(m.g * 2. - 1.); let tongue = veil * (.14 + 1.1 * fold * fold * fold + .5 * smoothstep(.45, .95, side) * veil);
  let q = vec2f(x * 7., (h - .17) * 5.5); let away = vec2f(at.x, (h - .28) * 1.7);
  let core = exp(-dot(q, q)) * (.7 + .6 * m.b); let flicker = .75 + .5 * textureSample(grainMap, tiled, vec2f(t * .19, its.seed)).a;
  let halo = exp(-dot(away, away) * 4.5) * smoothstep(1., .4, length(at)) * .20;
  return shine((its.hue * (tongue * 1.5 + core * .5 + halo) + its.second * (core * 1.5 + tongue * fold * .4)) * its.strength * flicker * smoothstep(0., .16, h));
}`),
  /** Steam or smoke: thin sheets of it that rise, fold over each other, lean with the wind and thin out. */
  plume: panel(`
/** A sheet seen from its edge is bright, from its face it hardly shows. */
fn fold(n: f32) -> f32 { let edge = 1. - abs(n * 2. - 1.); return edge * edge; }
fn look() -> vec4f {
  let h = at.y * .5 + .5; let t = frame.time * its.speed; let tall = its.area.w / its.area.z;
  let middle = -${PLUME_FOOT} + .84 * pow(h, 1.35) + (sin(h * 3.1 - t * .23 + its.seed * 5.) * .07 + sin(h * 7.3 - t * .41) * .03) * h;
  let broad = .06 + .46 * pow(h, .85); let x = (at.x - middle) / broad;
  // Height is read in widths of the plume, so its billows grow as it spreads and never stretch.
  var q = vec2f(x, tall * 3.4 * log(1. + 6.5 * h) - t);
  q += (textureSampleLevel(grainMap, tiled, q * .040 + vec2f(its.seed, t * .006), 3.).rg - .5) * vec2f(3., 2.4);
  let broadly = textureSampleLevel(grainMap, tiled, q * vec2f(.085, .050) + its.seed, 2.).b;
  let sheets = fold(textureSampleLevel(grainMap, tiled, q * vec2f(.120, .042) + vec2f(.3, its.seed), 2.).r) * .62 + fold(textureSampleLevel(grainMap, tiled, q * vec2f(.270, .100) + vec2f(its.seed, .7 - t * .004), 2.).g) * .38;
  let body = exp(-x * x * 1.7) * smoothstep(.18, .72, broadly + .22 - h * .30); let thick = body * (.22 + .95 * sheets);
  return vec4f(mix(its.second, its.hue, clamp(.35 + sheets * 1.1 - x * .15, 0., 1.)), 1.) * clamp(thick, 0., 1.) * smoothstep(0., .07, h) * smoothstep(1., .35, h) * its.strength;
}`),
  /** A tall column of killing aura, dark smoke with veins of its own light. */
  column: panel(`
fn look() -> vec4f {
  let h = at.y * .5 + .5; let t = frame.time * its.speed;
  let middle = (sin(h * 4. - t * .5 + its.seed) * .06 + sin(h * 9. - t * .83) * .025) * h;
  let torn = (textureSample(grainMap, tiled, vec2f(at.x * .3 + its.seed, h * .42 - t * .24)).b - .5) * .55 * (.3 + h);
  let broad = .30 + .34 * exp(-h * 9.) + .30 * h * h; let u = clamp((at.x - middle) / broad + torn, -1., 1.);
  // Read round a cylinder, so the streaks wind about it and slip behind its edge.
  let turn = asin(u) / 3.14159;
  let n = textureSample(grainMap, tiled, vec2f(turn * .8 + h * .22 - t * .05, h * .17 - t * .19 + its.seed)); let m = textureSample(grainMap, tiled, vec2f(turn * 1.9 + h * .4 - t * .10, h * .21 - t * .33 - its.seed));
  let body = (1. - u * u) * smoothstep(1., .2, h + (n.b - .5) * .6) * smoothstep(0., .04, h) * smoothstep(1., .75, h);
  let cover = smoothstep(.26, .70, n.r * .6 + m.g * .4) * smoothstep(0., .95, body) * .75 * min(its.strength, 1.);
  let light = shine(its.hue * (pow(1. - abs(m.r * 2. - 1.), 6.) * (.3 + n.g) * 1.5 + .10 + exp(-h * 13.) * .8) * body * its.strength);
  return light + vec4f(its.second, 1.) * cover * (1. - light.a);
}`),
  /** Rings that spread over water, in groups, as the strokes of a bell send them out. */
  ripples: panel(`
fn look() -> vec4f {
  let r = length(at); let t = frame.time * its.speed; let turn = atan2(at.y, at.x);
  let o = at / max(r, .001);
  let across = its.area.z / length(vec2f(o.x, o.y * its.area.z / its.area.w)); let w = clamp(its.area.z * .0022, .9 * frame.detail / frame.ratio, 3.2 * frame.ratio);
  // The water carries them unevenly, and only here and there does a crest catch the light.
  let water = textureSample(grainMap, tiled, at * vec2f(.9, .55) + vec2f(t * .011, -t * .008) + its.seed); let small = textureSample(grainMap, tiled, at * vec2f(3.4, 2.1) + vec2f(-t * .023, t * .017));
  let s = r * 13. - t * 1.2 + r * (.24 * sin(turn * 3. + t * .3 + r * 9.) + .15 * sin(turn * 7. - t * .43 - r * 14.)) + (water.r - .5) * 1.1 * smoothstep(.05, .5, r) + (small.b - .5) * .20; let ring = floor(s);
  let group = .5 + .5 * sin(ring * .9 + 2.6 * sin(ring * .23 + its.seed)); let broken = smoothstep(.40, .78, textureSample(grainMap, tiled, at * vec2f(1.7, .95) + vec2f(t * .02, -t * .013) + vec2f(its.seed, ring * .37)).g * .7 + small.r * .3);
  let fade = pow(max(1. - r, 0.), 1.2) * smoothstep(.02, .10, r) * smoothstep(.15, .8, group); let d = (fract(s) - .5) / 13. * across;
  let light = shine(its.hue * (smoothstep(w + .7, w * .2, abs(d)) * broken + (.10 + .16 * broken) * exp(-d * d / (w * w * 14.))) * fade * 1.7 * its.strength * (.8 + .4 * o.y));
  // Each crest throws a soft shadow into the trough behind it.
  let shade = exp(-(d + w * 3.6) * (d + w * 3.6) / (w * w * 10.)) * .42 * fade * min(its.strength, 1.);
  return (light + vec4f(its.second, 1.) * shade * (1. - light.a)) * min(1., w / .9);
}`),
  /** Paint of one colour that breathes in its own light, unevenly and never as a whole. */
  glow: panel(`
fn look() -> vec4f {
  let was = paint(vec2f(0.), 0.);
  let t = frame.time * its.speed; let whole = textureSample(grainMap, tiled, vec2f(t * .021, its.seed * .37)).r; let spot = textureSample(grainMap, tiled, at * .22 + vec2f(its.seed, -t * .024)).g;
  let breath = smoothstep(.15, .85, whole) * .65 + smoothstep(.25, .8, spot) * .55; let r = length(at);
  // Mist may be of its tone, but never as vivid.
  let pure = vivid(its.hue); let shine = own(was) * smoothstep(pure * .6, pure * .9, vivid(was)) * smoothstep(.12, .6, dot(was, LUMA)) * smoothstep(1., .35, r) * breath * its.strength; let high = max(was.r, max(was.g, was.b));
  // It brightens only as far as its strongest colour allows, so fire never turns to lemon.
  return instead(was, was * min(1. + shine * .8, max(1., .97 / max(high, .01))) + its.hue * shine * .10 * (1. - high));
}`),
  /** A painted sun, as wide as five eighths of its patch. Its paint never moves: light runs out from the heart along its net, the cells between glow up and cool down, and long rays play in the air around it. */
  sun: panel(`
fn look() -> vec4f {
  let r = length(at) * 1.6; let turn = atan2(at.y, at.x) / TAU; let t = frame.time * its.speed + its.seed * 7.3; let inside = smoothstep(.96, .84, r) * smoothstep(.22, .46, r);
  let was = paint(vec2f(0.), 0.);
  // A line of the net is brighter than what lies around it, a cell is not.
  let soft = paint(vec2f(0.), log2(max(its.area.z * .05, 1.)));
  let net = smoothstep(.0, .18, dot(was - soft, LUMA));
  let run = textureSampleLevel(grainMap, tiled, vec2f(turn * 3., r * .42 - t * .075), 2.).g; let cell = textureSampleLevel(grainMap, tiled, at * .55 + t * vec2f(.008, -.005), 3.).r * .55 + textureSampleLevel(grainMap, tiled, at * 1.4 - t * vec2f(.006, .009), 2.).b * .45;
  let cooled = mix(vec3f(1.), vec3f(1., .74, .38), smoothstep(.68, .32, cell) * smoothstep(.85, .45, soft.b) * (1. - net)); let golden = mix(vec3f(1.), vec3f(1., .90, .60), net * smoothstep(.72, .42, run));
  var now = lit(was * mix(vec3f(1.), cooled * golden, inside), vec3f(1., .86, .52) * net * smoothstep(.52, .82, run) * inside);
  let ray = textureSampleLevel(grainMap, tiled, vec2f(turn * 3., .4 - t * .012 + r * .05), 0.).r;
  now = lit(now, its.hue * own(was) * smoothstep(.35, .85, ray) * smoothstep(1.02, 1.12, r) * smoothstep(1.6, 1.05, r) * its.strength);
  return instead(was, now) * step(r, 1.6);
}`),
  /** Painted fire that licks. The heat draws its paint up and aside, more the higher it stands, and nothing but fire moves. */
  burn: panel(`
fn look() -> vec4f {
  let h = at.y * .5 + .5; let t = frame.time * its.speed; let tall = its.area.w / its.area.z;
  let q = vec2f(at.x * .16 + its.seed * .31, h * tall * .32);
  let n = textureSample(grainMap, tiled, q - vec2f(0., t * .10)) - .5; let m = textureSample(grainMap, tiled, q * 2.1 - vec2f(.3, t * .22)) - .5;
  let shift = vec2f(n.x * .9 + m.y * .4, -.10 - n.z * .45 - m.a * .25) * its.area.z * .42 * smoothstep(.04, .8, h);
  let was = paint(vec2f(0.), 0.); var moved = paint(shift, 0.); let air = paint(vec2f(0.), log2(max(its.area.z * .16, 1.)));
  // It narrows as it rises, so that what stands beside its tip never sways with it.
  let inside = smoothstep(1., .45, length(vec2f(at.x * (1. + 2.8 * smoothstep(.22, .60, h)), max(at.y, at.y * .72)))) * smoothstep(0., .08, h);
  // Fire is brighter than what lies around it, though that may be lit in the same colour.
  let dim = .8 * dot(paint(vec2f(0.), log2(max(its.area.z, 1.)) + .5), LUMA); let least = max(.10, dim) + .16 * h; let full = least + .22;
  let fire = max(own(was) * smoothstep(least, full, dot(was, LUMA)), max(own(moved) * smoothstep(least, full, dot(moved, LUMA)), own(air) * smoothstep(least, full, dot(air, LUMA) * 1.15))) * inside;
  // It covers what it burns before, because the scene may already have moved the paint there; between its tongues the air glows, and no dark paint is drawn into it.
  moved = max(moved, air * .92);
  return vec4f(lit(moved, moved * its.strength * (.35 + n.a * 1.6 + m.r)), 1.) * fire;
}`),
  /**
   * A painted beam that streams. Broad waves of light run through it and, where there is room for them, strands that race each
   * in its own lane; between them the beam shows its own colour, and the air beside it is lit as they pass.
   */
  jet: panel(`
/** A light with a round head and a long tail, once in every unit. */
fn comet(along: f32) -> f32 { let a = fract(along); return pow(a, 3.5) * smoothstep(1., .88, a); }
fn look() -> vec4f {
  let wide = its.area.z / ${JET_SPREAD}.; let tall = its.area.w * 2. / frame.scale; let x = at.x * ${JET_SPREAD}.; let h = at.y * .5 + .5;
  let on = select(1. - h, h, its.speed > 0.) * tall; let pace = abs(its.speed); let come = frame.time * pace;
  let ends = smoothstep(0., .04, h) * smoothstep(1., .88, h); var wave = 0.; var strands = 0.;
  for (var i = 0.; i < 2.; i += 1.) { wave += 1.1 * comet((on - come * (.8 + .23 * i)) / (tall * (.52 + .21 * i)) + .4 * i); }
  for (var i = 0.; i < 5.; i += 1.) {
    let lane = textureSample(grainMap, tiled, vec2f(i * .173 + its.seed * .31, .37));
    let aside = (x - (i - 2.) * .42 - .10 * sin(on * .6 + i * 2.1 - frame.time * 1.7)) / .19; let room = 3. + 4. * lane.g;
    strands += 1.7 * exp(-aside * aside) * comet((on - come * (.8 + lane.r) + aside * aside * .3) / room + lane.b * 7.);
  }
  let light = mix(wave, wave * .45 + strands, smoothstep(3.5 * frame.ratio, 9. * frame.ratio, wide));
  let past = (on - its.surge.x * pace * 1.5) / max(tall * .13, 1.); let crest = its.surge.y * exp(-past * past);
  // Its outline is read softly, or the shade between its lights would be drawn as a line around it.
  let was = paint(vec2f(0.), 0.); let body = paint(vec2f(0.), max(log2(wide * .7), 0.));
  let beam = smoothstep(1.25, .7, abs(x)) * ends * own(body) * smoothstep(-.02, .10, dot(body, LUMA) - dot(paint(vec2f(0.), max(log2(wide * 3.), 1.)), LUMA));
  let air = exp(-max(abs(x) - .7, 0.) * .75) * ends * smoothstep(1., .55, abs(at.x)) * (1. - beam);
  let glow = mix(its.hue, vec3f(1.), .55) * beam * (light * 1.1 + crest * 2.) + its.hue * (was * 1.4 + .16) * air * (.2 + 1.1 * wave + 3. * crest);
  // Between its lights it falls back to the depth of its own colour.
  return relit(was, mix(vec3f(1.), its.hue * .8 + .14, beam * .55 * (1. - min(light + crest, 1.))), 1. - exp(-glow * its.strength));
}`),
  /** The light a source throws on the paint around it, unsteady as the source is. What stands out of the dark catches it first. */
  cast: panel(`
fn look() -> vec4f {
  let r = length(at);
  if (r > .97) { return vec4f(0.); }
  let was = paint(vec2f(0.), 0.);
  let flicker = textureSample(grainMap, tiled, vec2f(frame.time * its.speed * .21, its.seed * .37)).r; let edge = smoothstep(0., .12, dot(was - paint(vec2f(0.), 3.), LUMA));
  let light = (.12 + .45 * flicker + its.level) * pow(max(1. - r, 0.), 1.7) * its.strength;
  // Coloured light keeps its colour on whatever it falls on.
  return instead(was, lit(was, its.hue * its.hue * (dot(was, LUMA) * (.55 + .8 * edge) + .06) * light));
}`),
  /** A wave of light that runs outward and wakes all paint of its colour on its way. */
  swell: panel(`
fn look() -> vec4f {
  let uneven = textureSample(grainMap, tiled, at * .45 + its.seed).rg - .5;
  let r = length(at); let behind = its.surge.x * its.speed - r - uneven.x * .16; let drifting = behind - uneven.y * .5;
  // It grows out of nothing; its front is sharp on lines, and in the mist it is soft and ragged.
  let power = its.surge.y * its.strength * smoothstep(0., .22, its.surge.x * its.speed); let crest = power * smoothstep(1., .8, r) * exp(select(-behind * behind * 420., -behind * 4., behind > 0.)); let haze = power * smoothstep(1., .5, r) * exp(select(-drifting * drifting * 28., -drifting * 4., drifting > 0.));
  if (max(crest, haze) < .008) { return vec4f(0.); }
  let was = paint(vec2f(0.), 0.); let soft = paint(vec2f(0.), max(log2(frame.scale * 1.2), 1.));
  // Paint is of its colour if it is as vivid, and it stands out from what is around it.
  let pure = vivid(its.hue); let light = dot(was, LUMA); let out_ = smoothstep(.0, .12, light - dot(soft, LUMA));
  let mark = own(was) * smoothstep(pure * .62, pure * .92, vivid(was)) * max(out_, .7 * smoothstep(.55, .8, light)) * crest;
  let glow = own(soft) * smoothstep(pure * .62, pure * .92, vivid(soft)) * smoothstep(.12, .40, dot(soft, LUMA)) * haze;
  // What is white already cannot grow brighter, so there the light shows by its colour.
  var now = was * mix(vec3f(1.), its.hue, min(glow, 1.) * .7 * smoothstep(.6, .9, light) * (1. - min(mark, 1.)));
  // It brightens along a curve that keeps light and dark apart, and only what stands out grows whiter.
  let high = clamp(max(was.r, max(was.g, was.b)), .01, .995);
  now *= (1. - pow(1. - high, 1. + min(mark, 1.2) * 1.5)) / high;
  now = lit(now, its.hue * (mark * .75 * out_ + glow * .32));
  // Red is soon full, and more light would only add green to it: warm paint keeps its own tone, and just its highlights grow paler.
  if (its.hue.r > its.hue.b) { now.g = min(now.g, now.r * mix(was.g / max(was.r, .02), 1., .45 * min(out_ * mark, 1.))); }
  return instead(was, now);
}`),
  /** A sign on a banner or a wall that lights up where it is written, and shines a little on what it is written on. */
  sign: panel(`
fn look() -> vec4f {
  let was = paint(vec2f(0.), 0.); let near = paint(vec2f(0.), max(log2(frame.scale * .9), 0.));
  // What is written is more vivid than the cloth or the wall it stands on.
  let plain = vivid(paint(vec2f(0.), max(log2(frame.scale * 8.), 1.))); let power = min(its.level * its.strength, 1.) * smoothstep(1., .7, abs(at.x)) * smoothstep(1., .85, abs(at.y));
  let ink = own(was) * smoothstep(.10, .34, vivid(was) - plain) * power; let halo = own(near) * smoothstep(.03, .22, vivid(near) - plain) * power;
  let high = clamp(max(was.r, max(was.g, was.b)), .01, .995);
  let now = was * (1. - pow(1. - high, 1. + ink * 1.7)) / high * mix(vec3f(1.), its.hue, halo * (1. - ink) * .5 * smoothstep(.45, .8, high));
  return instead(was, lit(now, its.hue * (ink * .55 + halo * .28)));
}`),
};

/** A soul: smoke of pale light in which a wailing face shows, and which trails off like milk in water. */
export const SOUL = panel(`
fn look() -> vec4f {
  let t = frame.time * .8 + its.seed * 9.; let down = smoothstep(.5, -1., at.y);
  let q = at * vec2f(.30, .42) + vec2f(its.seed * .37, 0.);
  let n = textureSample(grainMap, tiled, q * .8 + vec2f(0., t * .05)); let m = textureSample(grainMap, tiled, q * 2.3 + vec2f(.4, t * .11));
  // It wavers, the more the farther from its brow.
  let p = at + (n.rg - .5) * vec2f(.12 + 1.25 * down, .10 + .12 * down) + (m.ba - .5) * (.07 + .16 * down); let f = (p - vec2f(0., .42)) / vec2f(.30, .40);
  let eye = vec2f(abs(f.x) - .40, f.y - .04 - .16 * abs(f.x)) / vec2f(.28, .21); let mouth = (f - vec2f(0., -.60)) / vec2f(.19, .38);
  let hollow = max(exp(-dot(eye, eye) * 1.4), .9 * exp(-dot(mouth, mouth) * 1.4)); let head = exp(-dot(f, f) * 1.3) * (1. - .96 * hollow);
  let broad = mix(.20, .55, down); let veil = exp(-p.x * p.x / (broad * broad) * 2.2) * smoothstep(.5, -.1, p.y); let smoke = smoothstep(.28, .85, n.b * .55 + m.r * .5);
  let edge = smoothstep(1., .6, abs(at.x)) * smoothstep(-1., -.35, at.y) * smoothstep(1., .85, at.y);
  return shine(its.hue * (head * (.62 + .58 * smoke) + veil * smoke * .50 + exp(-dot(at, at) * 2.6) * .16) * its.strength * edge);
}`);

/**
 * The painted rings of an array, each turned as one piece, with light that runs round their lines. Only the drawing on
 * them goes round; the light that lies on the platform stays where it falls.
 */
export const DIAL = panel(`
/** How far a spot is from the strokes of a rune, which says nothing. */
fn rune(q: vec2f, key: f32) -> f32 {
  let k = fract(sin(vec3f(key, key + 7.3, key + 3.1) * 91.7) * 43758.5);
  let stem = max(abs(q.x - (k.x - .5) * .7), abs(q.y) - .82); let bar = max(abs(q.y - (k.y - .5) * 1.1), abs(q.x) - .6);
  return min(min(stem, bar), abs(length(q - vec2f(.5 - k.x, k.z - .5) * .8) - .36));
}
fn turned(p: vec2f, by: f32) -> vec2f { let a = by * TAU; return vec2f(cos(a) * p.x + sin(a) * p.y, cos(a) * p.y - sin(a) * p.x); }
fn hidden(p: vec2f) -> f32 { return smoothstep(its.beam.y * 1.4, its.beam.y * .8, abs(p.x - its.beam.x)) * smoothstep(its.beam.z - its.beam.y, its.beam.z, p.y) * smoothstep(its.beam.w + its.beam.y, its.beam.w, p.y); }
fn look() -> vec4f {
  let p = at * its.area.zw;
  var begin = vec4f(its.rings[0].xy, 0., 0.); var to = begin;
  var past = 1.; var left = 0.;
  var by = vec2f(0.);
  for (var i = 0; i < ${DIAL_RINGS}; i++) {
    to = its.rings[i];
    by = its.turns[i].xy;
    left = 1. - length((p - to.xy) / max(to.zw, vec2f(.001)));
    if (left > 0.) { past = select(past, 1. - left, i == 0); break; }
    past = -left;
    begin = to;
  }
  if (left <= 0.) { return vec4f(0.); }
  // Rings are never painted quite round one middle, so between two of them the drawing goes round on an ellipse between theirs.
  let e = mix(begin, to, past / (past + left));
  let o = (p - e.xy) / max(e.zw, vec2f(.5)); let q = e.xy + turned(o, by.x) * e.zw; let other = e.xy + turned(o, by.x + .23) * e.zw;
  let blur = log2(max(frame.scale * 1.1, 1.));
  let was = paint(vec2f(0.), 0.); let light = paint(vec2f(0.), blur);
  // Where the beam hides a part of a ring, another part of the same ring stands in for it. Two rings meet in the line between them, which stands.
  let drawing = mix(paint(q - p, 0.) - paint(q - p, blur), paint(other - p, 0.) - paint(other - p, blur), hidden(q));
  let border = vec2f(left / fwidth(left), past / fwidth(past));
  let free = (1. - hidden(p)) * smoothstep(0., 1., (min(border.x, border.y) - .5) / max(.3 * frame.scale, 2.));
  let now = mix(was, max(light + drawing, vec3f(0.)), free);
  let line = smoothstep(.02, .20, dot(now - light, LUMA)) * (1. - hidden(p)); let turn = atan2(o.y, o.x) / TAU;
  let run = pow(.5 + .5 * cos((turn - by.y) * TAU), 6.); let breath = textureSample(grainMap, tiled, vec2f(frame.time * .031, its.seed + length(p) / its.area.z * .3)).r;
  var written = 0.;
  if (its.runes > 0. && to.z > its.area.z * .99) {
    let u = (turn - by.y * .3) * its.runes; let high = (to.w - begin.w) / frame.ratio;
    let cell = vec2f(fract(u) * 2. - 1., past / (past + left) * 2. - 1.);
    let d = rune(cell, floor(u));
    // What stands on the platform is darker than it, and hides them.
    written = smoothstep(.85 * frame.detail, .2 * frame.detail, d / max(fwidth(d), .01)) * smoothstep(2.5, 6., high) * smoothstep(.96, .84, abs(cell.y)) * smoothstep(.20, .36, dot(paint(vec2f(0.), 1.), LUMA)) * (1. - hidden(p));
  }
  // A ring of light runs outward over the drawing, and once it is there the rim answers.
  let out_ = length(at); let front = its.surge.x / 1.3; let behind = front - out_;
  let ring = its.surge.y * exp(select(-behind * behind * 500., -behind * 7., behind > 0.)) * smoothstep(1.5, .9, front); let rim = its.surge.y * smoothstep(.90, .96, out_) * smoothstep(.9, 1., front) * exp(-max(front - 1., 0.) * 2.2);
  return instead(was, lit(now, its.hue * its.strength * (line * (run * 1.5 + breath * .4) + .16 * breath * smoothstep(1., .1, out_) + ring * (.45 + line * 2.2) + rim * (.3 + line * 1.8) + written * (.55 + 1.3 * run + 1.2 * ring))));
}`);

/** A shooting star, its head to the right. */
export const METEOR = panel(`
fn look() -> vec4f {
  let head = at.x * .5 + .5; let y = at.y / (.16 + .84 * head);
  let q = vec2f((1. - head) * 2. * its.area.z / its.area.w - 1., at.y);
  return shine(mix(its.hue, vec3f(1.), .5 * head) * (exp(-y * y * 14.) * head * head * head * smoothstep(1., .96, head) * 1.8 + exp(-dot(q, q) * 9.) * 1.6) * its.strength);
}`);

/** A band along a path, `half` its width in pixels to either side. */
const band = (half: string) => `
struct Between {
  @builtin(position) position: vec4f,
  @location(0) v: vec4f,        // pixels to the side, share of the path, front, and the room as it is given
  @location(1) edge: vec2f,     // -1 to 1 from one edge of the ribbon to the other, and how far away the edges are
}
/** \`spine\` is where it lies and which way it runs, \`lane\` its side, share of the path behind it, whether it passes in front, and how much room there is on this side. */
@vertex fn vertex(@location(0) spine: vec4f, @location(1) lane: vec4f) -> Between {
  let side = lane.x * ${half};
  return Between(clip(its.origin + spine.xy * frame.scale + vec2f(-spine.w, spine.z) * side), vec4f(side, lane.yzw), vec2f(lane.x, abs(side)));
}`;
/** A ribbon as wide as its light reaches. On the inside of a tight bend it stops where it would fold over itself. */
export const RIBBON = band('min(its.reach, frame.scale * .92 * lane.w)');

const ribbon = (look: string) => `${HEAD}
${LINES}
/** Pixels to the side, share of the path, front, and the room as it is given, and where the edges of the ribbon are. */
var<private> v: vec4f; var<private> edge: vec2f;
${look}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  pixel = pixelOf(in.position);
  v = in.v;
  edge = in.edge;
  return look() * its.amount;
}`;

/** Lights with tails that run along a path. */
export const TRAIL = ribbon(`
fn look() -> vec4f {
  let d = abs(v.x); let front = mix(.22, 1., smoothstep(-.5, .35, v.z));
  let n = textureSample(grainMap, tiled, vec2f(v.y * its.span * .021 - frame.time * .03, v.x / its.reach * .22 + its.seed));
  // A veil of finer threads drifts about the line.
  let rest = its.line * ((.55 + .9 * n.r) * stroke(d, its.width) + .5 * exp(-d * d / (its.reach * its.reach * .10)) * smoothstep(.45, .8, n.g));
  let u = v.y * its.lights - its.phase; let room = its.span / max(its.lights, 1.); var run = 0.; var head = 0.;
  for (var i = -1.; i < 2.; i += 1.) {
    // Each light keeps its own brightness and its own place in the row all the way.
    let k = floor(u) + i; let id = wrapped(k, its.row); let behind = (k + .5 + .8 * (chance(id, 1.) - .5) - u) * room; let bright = .30 + .70 * chance(id, 2.);
    let fade = exp(-max(behind, 0.) / its.tail * 2.6); let away = length(vec2f(behind * frame.scale, v.x)) / (its.width * 1.8 + 1.8 * frame.detail);
    run += bright * fade * stroke(length(vec2f(min(behind, 0.) * frame.scale, v.x)), its.width * (.6 + 1.5 * fade * fade));
    head += bright * (exp(-away * away) * 1.7 + .30 * exp(-away * .8));
  }
  let moving = step(.5, its.lights) * smoothstep(1., .5, d / its.reach); let open = select(1., smoothstep(0., its.ends, v.y) * smoothstep(1., 1. - its.ends, v.y), its.ends > 0.);
  return shine((its.hue * (rest + run * 1.4 * moving) + mix(its.hue, vec3f(1.), .6) * head * moving) * 1.6 * its.strength * front * open);
}`);

/**
 * The light of a sword: a needle of white light with a sharp point, cool only at its edges, and behind it a tail as thin
 * as a hair. Close up the sword shows in it, and the mist it passes takes up a little of its light.
 */
export const SWORD = ribbon(`${OPEN}
fn look() -> vec4f {
  let back = v.y; let d = abs(v.x); let close = smoothstep(70., 150., its.blade / frame.ratio); let tip = clamp(back / .22, 0., 1.);
  let needle = pow(max(1. - back, 0.), .6); let steel = select(.42 * step(back, .97), 1. - .25 * back, back < .82);
  let broad = max(its.blade * .016, .95 * frame.detail) * tip * (2. - tip) * mix(needle, steel, close);
  // Close up the steel is bright along its ridge, and one side of it lies in shade.
  let body = smoothstep(broad + .5, broad - .5, d) * step(.004, broad) * mix(1., (.62 + .38 * smoothstep(-.8, .8, v.x)) * (1. - .3 * d / max(broad, .1)), close);
  let hilt = (back - .82 + d / its.blade * .5) * 110.; let guard = close * exp(-hilt * hilt) * smoothstep(its.blade * .040 + .7, its.blade * .040 - .7, d) * .55;
  let past = max(d - broad, 0.) / (broad * .5 + 1.5 * frame.detail); let rim = exp(-past * past) * smoothstep(-.03, .12, back) * smoothstep(1.15, .7, back);
  let hair = smoothstep(1.2 * frame.detail, 0., d) * smoothstep(.6, 1., back) * exp(-(back - .8) * .75) * smoothstep(${STREAK}., ${STREAK - 2}., back);
  // The mist it passes takes up its light, before it as well as behind.
  let halo = exp(-d * d / (its.blade * its.blade * .030)) * smoothstep(-.45, .35, back) * exp(-max(back - .5, 0.) * .9);
  let light = mix(its.hue, vec3f(1.), .92) * (body + guard) * 3. + its.hue * rim * 1.7 + mix(its.hue, vec3f(1.), .3) * hair * 1.7 + its.hue * halo * dot(paint(vec2f(0.), 2.), LUMA) * mix(.62, .42, close);
  return shine(light * its.strength) * open(v.z);
}`);

/**
 * A furnace that is ridden through the air, as the painting shows one: a bronze vessel under a curved roof, which stays almost
 * upright whatever its way, on two fires that draw out into threads behind it.
 */
export const FURNACE = ribbon(`${OPEN}
fn turned(p: vec2f, by: f32) -> vec2f { return vec2f(cos(by) * p.x - sin(by) * p.y, sin(by) * p.x + cos(by) * p.y); }
fn look() -> vec4f {
  // Everything is measured in its own lengths: behind its tip and to the right of its way, and from its middle with its front to the right.
  let aside = vec2f(its.way.y, -its.way.x); let q = its.way * (.5 - v.y) + aside * v.x / its.blade;
  let front = select(1., -1., its.way.x < 0.); let tilt = .35 * front * asin(clamp(its.way.y, -.95, .95));
  let p = turned(q, -tilt) * vec2f(front, 1.);
  let wide = abs(p.x); let eave = .09 + .14 * p.x * p.x + 2.2 * p.x * p.x * p.x * p.x; let high = clamp((p.y - eave) / (.40 - eave), 0., 1.);
  let roof = min(.05 + .45 * pow(1. - high, 1.6) - wide, min(p.y - eave, .42 - p.y)); let belly = min(min(.12 + .75 * (p.y + .24), .30) - wide, min(eave + .01 - p.y, p.y + .26));
  let knob = max(max(.045 - length(p - vec2f(0., .56)), .055 - length((p - vec2f(0., .48)) * vec2f(.8, 2.))), min(.018 - wide, .11 - abs(p.y - .48)));
  let vessel = max(max(roof, belly), knob); let cover = clamp(.5 + vessel * its.blade, 0., 1.);
  // Slate between gilded ridges, lit from the upper left, over dark bronze.
  let gilt = max(smoothstep(.034, .010, abs(p.y - eave - .012)) * step(wide, .5), step(max(roof, belly), knob)); let ribs = .5 + .5 * cos(p.x / (.06 + .45 * (1. - high)) * 22.);
  var tone = select(mix(vec3f(.09, .10, .11), vec3f(.40, .37, .31), smoothstep(.08, .0, abs(wide - .17)) * .7), mix(vec3f(.10, .15, .19), vec3f(.30, .40, .46), ribs * .55 + high * .35), roof > belly);
  tone = mix(tone, mix(vec3f(.34, .27, .18), vec3f(.78, .65, .45), smoothstep(-.3, .6, p.y - p.x * 1.6)), gilt * .9) * (1. + .3 * p.y - .45 * p.x);
  var fire = 0.; var threads = 0.;
  for (var i = 0; i < 2; i++) {
    let at_ = turned(select(vec2f(-.17, -.24), vec2f(-.36, -.07), i == 0) * vec2f(front, 1.), tilt); let d = vec2f(v.y - .5 + dot(at_, its.way), v.x / its.blade - dot(at_, aside));
    let far = max(d.x, 0.); let flank = d.y / (.05 + .035 * far); let lick = .7 + .6 * textureSample(grainMap, tiled, vec2f(far * .35 - frame.time * 1.3, f32(i) * .4 + .1)).r;
    fire += exp(-dot(d, d) * 300.) * 2. + step(0., d.x) * exp(-flank * flank - far * 1.3 * lick);
    for (var side = -1.; side < 2.; side += 2.) { threads += smoothstep(1.2 * frame.detail, 0., abs(d.y - side * (.012 + .020 * far)) * its.blade) * smoothstep(0., .1, far) * exp(-far * .62 * lick); }
  }
  let glow = q + its.way * .55;
  let halo = exp(-dot(glow, glow) * 2.2) * smoothstep(.78, .35, abs(v.x) / its.blade) * (.10 + dot(paint(vec2f(0.), 2.), LUMA));
  let light = shine((mix(its.hue, vec3f(1.), .8 * clamp(fire - .3, 0., 1.)) * fire * 2. + mix(its.hue, vec3f(1.), .4) * threads * 1.7 + its.hue * halo * .7) * its.strength);
  return (light + vec4f(tone, 1.) * cover * (1. - light.a)) * open(v.z);
}`);

/** The lights that run unevenly through a painted line, for the line itself and for the air around it. */
const RUNNING = `
/** How brightly the lights shine at a pixel, and how brightly their heads do. */
fn lights() -> vec2f {
  // A light has a round head: beside the line it comes a little later and begins more softly.
  let u = v.y / its.gap - its.phase; var run = 0.; var head = 0.; let aside = abs(v.x) / frame.scale; let late = aside * aside / (its.tail * .5); let front = max(its.tail * .16, its.width / frame.scale * .6) + aside * .7;
  let pulsed = its.surges.y > 0.;
  for (var i = -1.; i < select(2., 1., pulsed); i += 1.) {
    let k = floor(u) + i; let id = wrapped(k, 97.); var behind = (k + .5 + .4 * (chance(id, 1.) - .5) - u) * its.gap; var bright = .6 + .4 * chance(id, 2.);
    if (pulsed) { let surge = select(its.surges.zw, its.surges.xy, i < 0.); behind = surge.x * its.speed - v.y; bright = surge.y; }
    behind -= late;
    let near = exp(-behind * behind / (front * front));
    run += bright * select(near, exp(-behind / its.tail * 2.6), behind > 0.);
    head += bright * near;
  }
  let n = textureSample(grainMap, tiled, vec2f(v.y / its.tail * .6 - frame.time * .02, v.x / its.width * .13 + its.seed)).r;
  return vec2f(min(run * (.6 + .8 * n) * its.strength, 1.), min(head, 1.)) * smoothstep(0., its.tail * .35, v.z);
}
/** Inside a tight bend the ribbon is narrower than a light so wide, which is gone before the ribbon ends. */
fn within(wide: f32) -> f32 {
  let side = abs(v.x); let limit = (edge.y + side) / max(1. + sign(v.x) * edge.x, .001);
  return smoothstep(0., min(wide * .7, limit), limit - side);
}
/** How much a spot is white ground. That cannot grow brighter, so there light shows by its colour, and white lines on it stay white. Paint that moves is not tinted. */
fn pale(light: f32, around: f32) -> f32 { return (1. - its.loose) * smoothstep(.58, .86, around) * smoothstep(.10, -.02, light - around); }
/** Lays the new paint over the old one. From paint that moves nothing is taken: it may be another by now. */
fn laid(was: vec3f, now: vec3f) -> vec4f { return instead(was, select(now, max(now, was), its.loose > 0.)); }`;

/** The painted line lights up where a light runs through it. */
export const VEIN = ribbon(`${RUNNING}
fn look() -> vec4f {
  let side = v.x / its.width;
  let power = lights() * within(its.width);
  if (power.x < .008) { return vec4f(0.); }
  // Its colour is read a little softly: a single pixel of another tone would stay dark between lit ones.
  let soft = paint(vec2f(0.), log2(max(frame.scale * .6, 1.))); let was = paint(vec2f(0.), log2(max(frame.scale * .15 * its.loose, 1.)));
  let light = dot(was, LUMA); let around = dot(paint(vec2f(0.), log2(max(frame.scale * 1.4, 2.))), LUMA); let white = pale(light, around);
  // What stands out of the paint around it takes most of the light, so that broad things keep their texture.
  let line = own(soft) * max(smoothstep(-.04, .12, light - around), .85 * white) * exp(-side * side * 2.2); let hot = line * power.x;
  // The light has the colour of the line and is white only at its hottest.
  var now = was + (1. - was) * mix(its.second, vec3f(1.), .45 * line * power.y) * hot;
  // On a pale ground it shows by its colour, but what glows white itself only gains.
  now = mix(now, mix(its.second, now * its.second, .5), hot * .8 * white * (1. - smoothstep(.03, .12, light - around)));
  now += (1. - now) * mix(its.second, vec3f(1.), power.y * .75) * its.body * exp(-side * side * 7.) * power.x;
  return laid(was, now);
}`);

/** What is around a painted line lights up as a light passes. */
export const AIR = ribbon(`${RUNNING}
fn look() -> vec4f {
  let air = exp(-v.x * v.x / (its.halo.x * its.halo.x)) * within(its.halo.x) * its.halo.y * lights().x;
  if (air < .006) { return vec4f(0.); }
  let soft = paint(vec2f(0.), log2(max(frame.scale * .6, 1.))); let was = paint(vec2f(0.), log2(max(frame.scale * .15 * its.loose, 1.)));
  let light = dot(was, LUMA); let around = dot(paint(vec2f(0.), log2(max(frame.scale * 1.4, 2.))), LUMA); let white = pale(light, around);
  // It keeps its own colour over whatever lies there. However strong it is, paint that was brighter than its neighbour stays brighter.
  return laid(was, lit(was * mix(vec3f(1.), its.second, .7 * air * white), its.second * (.12 + around + light * own(soft) * step(.5, its.halo.y)) * air * 1.7 * (1. - white)));
}`);

/** The light of fire, from a red ember to its yellow heart. */
const EMBER = 'fn ember(heat: f32) -> vec3f { return vec3f(1., .16 + .60 * heat, .02 + .26 * heat * heat); }';

/** A band that stands upright on a skyline, however steep that is. */
export const CURTAIN = band('its.reach');

/**
 * Painted fire over a skyline. Its strokes travel a short way along their own sweep, up and to the right, and tongues of
 * light of three sizes run up through them. Where no fire is painted nothing burns, and nothing is drawn up from below the skyline.
 */
export const FIRE = ribbon(`
${EMBER}
fn look() -> vec4f {
  let h = v.x / its.reach * .5 + .5; let over = h * 2. * its.reach / frame.scale; let t = frame.time + its.seed;
  let p = vec2f(v.y, over + v.w); let sweep = vec2f(.60, .80);
  let along = dot(p, sweep); var aside = dot(p, vec2f(sweep.y, -sweep.x));
  let bend = textureSample(grainMap, tiled, vec2f(aside * .012, along * .009 - t * .06)) - .5;
  aside += bend.r * 7.;
  let big = textureSample(grainMap, tiled, vec2f(aside * .026, along * .008 - t * .13)).g; let mid = textureSample(grainMap, tiled, vec2f(aside * .066 + .3, along * .020 - t * .30)).b; let small = textureSample(grainMap, tiled, vec2f(aside * .16, along * .046 - t * .62)).r;
  // Two samples of the paint take turns, so it runs for ever and never leaves its place.
  let turn = t * .55 + bend.g * 1.4; let a = fract(turn); let b = fract(turn + .5); let share = abs(1. - 2. * a); let room = min(3.4, over * .7) * frame.scale;
  let way = (sweep + vec2f(sweep.y, -sweep.x) * (mid - .5) * .9) * room;
  let was = paint(vec2f(0.), 0.); let soft = paint(vec2f(0.), log2(max(frame.scale * 1.6, 2.))); let moved = mix(paint(-way * (a - .5), 0.), paint(-way * (b - .5), 0.), share);
  // Smoke is of the same tone as fire, but not as vivid.
  let heat = own(soft) * smoothstep(.48, .80, vivid(soft)) * smoothstep(.10, .42, dot(soft, LUMA)); let inside = smoothstep(.0, .07, h) * smoothstep(1., .75, h) * smoothstep(0., 7., v.z);
  let tongue = smoothstep(.44, .78, big * .50 + mid * .34 + small * .16 + heat * .14) * heat; let core = smoothstep(.52, .84, mid * .5 + small * .28 + big * .22 + heat * .12) * heat;
  // The light lies in the strokes: it is strongest where they are.
  var now = lit(moved, ember(.15 + .75 * core) * (tongue * .55 + core * .75) * (.22 + 1.15 * dot(moved, LUMA)) * its.strength);
  // Fire is never greener than it is yellow.
  now.g = min(now.g, now.r * .88);
  return vec4f(now, 1.) * smoothstep(.0, .5, heat) * inside;
}`);

/** A thin ring of light with highlights that run around it. */
export const HALO = ribbon(`
/** A highlight with a long tail, and a short slope ahead of it. */
fn chase(turn: f32, tail: f32) -> f32 { let a = fract(turn); return max(exp(-a * tail), smoothstep(.94, 1., a)); }
fn look() -> vec4f {
  let d = v.x; let turn = v.y; let run = chase(its.phase - turn, 7.) + .7 * chase(its.phase * .62 - turn + .4, 10.);
  let n = textureSample(grainMap, tiled, vec2f(turn * 4. - its.phase, its.seed + .3)).r;
  var light = stroke(abs(d), its.width * (1. + run)) * (.5 + .4 * n + 1.5 * run) + stroke(abs(d - its.width * 4.5), its.width * .5) * (.22 + run);
  light += exp(-d * d / (its.reach * its.reach * .10)) * (.05 + .16 * n + .6 * run);
  return shine(mix(its.hue, its.second, clamp(run, 0., 1.) * .8) * light * smoothstep(1., .6, abs(d) / its.reach) * 1.5 * its.strength * mix(.4, 1., smoothstep(-1., .7, v.z)));
}`);

/** Stars that twinkle each in its own time. */
export const STARS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) bright: f32, @location(2) @interpolate(flat) broad: f32 }
/** A star is where it is, its width, and its own number. */
fn shown(star: vec4f, corner: vec2f, bright: f32, broad: f32) -> Between {
  let at = corner * 2. - 1.;
  return Between(clip(its.origin + star.xy * frame.scale + at * broad * .5), at, bright, broad);
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) star: vec4f) -> Between {
  if (its.chase.y > 0.) {
    // The round quickens and slows a little.
    let since = wrapped((frame.time + .8 * sin(frame.time * .31) + .5 * sin(frame.time * .173 + 2.)) / its.chase.x - star.w, its.chase.y) * its.chase.x;
    return shown(star, corner, smoothstep(0., .18, since) * exp(-since * 1.1), min(star.z * frame.scale, 120. * frame.ratio));
  }
  // Its pace wanders, or it would blink like a signal.
  let beat = sin(frame.time * (.5 + star.w * 1.7) + star.w * 91. + 1.7 * sin(frame.time * (.17 + .21 * star.w) + star.w * 31.) + .9 * sin(frame.time * .113 + star.w * 63.)) * .5 + .5; let flash = pow(sin(frame.time * (.11 + .13 * star.w) + star.w * 47.) * .5 + .5, 24.);
  return shown(star, corner, .35 + .4 * beat + .9 * flash, clamp(star.z * frame.scale, 5. * frame.detail, 60. * frame.ratio) * (.85 + .5 * flash));
}`;

export const STAR = `${HEAD}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  pixel = pixelOf(in.position);
  let at = in.at; let bright = in.bright; let broad = in.broad;
  if (its.chase.y > 0.) {
    // The stone itself takes up the light, and shines on what is next to it.
    let was = paint(vec2f(0.), 0.);
    let r = length(at); let around = smoothstep(1., .1, r) * bright * its.strength;
    return instead(was, lit(was, its.hue * (dot(was, LUMA) * 1.4 + .26) * around + mix(its.hue, vec3f(1.), .5) * exp(-r * r * 26.) * bright * its.strength)) * its.amount;
  }
  let q = abs(at);
  let r = length(q); let px = broad * .5;
  // Two thin spikes, as a bright star draws in the eye.
  let spikes = exp(-q.y * q.y * px * px / .9 - q.x * 3.2) + exp(-q.x * q.x * px * px / .9 - q.y * 3.2);
  let light = exp(-r * r * 60.) * 2.4 * min(1., px * px * .25) + exp(-r * 6.) * .55 + spikes * .8 * smoothstep(3., 9., px) * bright;
  return shine(mix(its.hue, vec3f(1.), exp(-r * 8.) * .8) * light * bright * its.strength * 2. * smoothstep(1., .5, r)) * its.amount;
}`;

/** The channels of a bolt, each tapering to its tip. */
export const BOLT = `
struct Between { @builtin(position) position: vec4f, @location(0) v: vec3f }
/** \`spine\` is where it lies from the storm's middle and the way across it, \`lane\` its side, how much of the bolt has struck before here, and its width beside the main channel. */
@vertex fn vertex(@location(0) spine: vec4f, @location(1) lane: vec3f) -> Between {
  let w = its.width * lane.z * mix(1., .35, lane.y); let side = lane.x * (w * 1.6 + 1.5 * frame.detail);
  return Between(clip(its.origin + spine.xy * frame.scale + spine.zw * side), vec3f(side, lane.y, w));
}`;

export const CORE = `${HEAD}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let v = in.v; let d = abs(v.x); var light = smoothstep(v.z * .5 + .8, v.z * .5 - .5, d) * min(1., v.z) + .5 * exp(-d * d / (v.z * v.z + frame.detail * frame.detail / frame.ratio));
  // It comes out of the cloud, and feels its way down before it burns whole.
  light *= smoothstep(-.02, .05, v.y) * smoothstep(its.struck, its.struck - .06, v.y) * (1. - .45 * v.y);
  return shine(mix(its.hue, vec3f(1.), .72) * light * 2.6 * its.strength) * its.amount;
}`;

/** The light a bolt throws into the air. What a glowing line sends out falls off with the distance from all of it, so no joint shows. */
export const GLARE = panel(`
fn look() -> vec4f {
  let p = at * its.area.zw;
  var light = 0.;
  for (var i = 0; i < ${JOINTS - 1}; i++) {
    let q = p - its.joints[i].xy; let run = its.joints[i + 1].xy - its.joints[i].xy;
    let whole = max(length(run), .01); let s = dot(q, run) / whole; let d = sqrt(max(dot(q, q) - s * s, 0.) + 70. * frame.detail * frame.detail);
    light += (atan2(whole - s, d) + atan2(s, d)) / d;
  }
  let mist = textureSample(grainMap, tiled, p / (520. * frame.detail) + its.seed).r * .6 + textureSample(grainMap, tiled, p / (190. * frame.detail) - its.seed).g * .4;
  // The cloud it leaves is lit from within.
  let cloud = (p - its.joints[0].xy) / (its.area.z * .45);
  light = (light * 3.4 * frame.detail + 2.2 * its.cloudy * smoothstep(.36, .74, mist) * exp(-dot(cloud, cloud) * 1.6)) * (.35 + 1.1 * mist) * smoothstep(1., .35, length(at));
  // What is bright already takes less of it, so white threads stay threads.
  light *= 1. - .68 * smoothstep(.30, .85, dot(paint(vec2f(0.), 1.), LUMA));
  return shine((its.hue * light + light * light * .12) * its.strength);
}`);

/**
 * The fire that sleeps in a wonder. Its map says of every spot how hot it burns there, how late the fire that wakes in the heart gets
 * there, and how freely it licks. What stays of it in the sleep is a breath of embers about the heart. When it wakes, a front of light runs
 * through the body, the fire behind it stands high, and where bones are long gone it draws them once more.
 */
export const REMAINS = `${HEAD}
${EMBER}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  pixel = pixelOf(in.position);
  // Patterns are measured on the ground, and run upward with the heat.
  let size = its.area.zw / frame.scale; let ground = in.at * size; let t = frame.time;
  let broad = textureSample(grainMap, tiled, ground * vec2f(.0021, .0012) - vec2f(.03 * t, .085 * t)); let fine = textureSample(grainMap, tiled, ground * vec2f(.0068, .0036) + vec2f(.3, -.21 * t));
  // The heat draws free flames up and aside, the more the freer they burn.
  let lick = textureSample(picture, clamped, in.at).b * vec2f((broad.r - .5) * 34. + (fine.g - .5) * 16., (broad.b - .30) * 30. + (fine.a - .5) * 14.);
  let fire = textureSample(picture, clamped, in.at - lick / size);
  let behind = its.wave - fire.g;
  let breath = textureSample(grainMap, tiled, vec2f(t * .026, .41)).r; let near = exp(-fire.g * 4.2);
  let sleeps = near * (.16 + .30 * smoothstep(.2, .8, breath)) * (.55 + .9 * broad.g);
  let front = its.burns * smoothstep(-.02, .0, behind) * exp(-max(behind, 0.) * 9.);
  let wakes = its.burns * smoothstep(-.01, .07, behind) * (.55 + .62 * smoothstep(.25, .8, mix(broad.g, fine.b, .45)));
  // Pointed at, it stirs: all of the body glimmers, as if it drew breath.
  let stirs = its.glows * (.24 + .40 * smoothstep(.25, .8, textureSample(grainMap, tiled, vec2f(fire.g * .9 - t * .11, .17)).r) + .16 * near) * (.6 + .8 * broad.g);
  let heat = min(fire.r * (max(max(sleeps, wakes), stirs) + front * .8), 1.35);
  if (heat < .012) { return vec4f(0.); }
  let was = paint(vec2f(0.), 0.);
  var now = lit(was, ember(min(heat, 1.)) * heat * (1.3 + heat));
  // Its hue goes with its heat, from orange at the edges over amber to gold, so it is never lemon or pink. How pale it is depends on the paint that it lights.
  let warm = smoothstep(.12, .7, heat); let hot = smoothstep(.7, 1.35, heat);
  now.b = min(now.b, max(was.b, now.r * mix(mix(.15, .27, warm), .57, hot)));
  now.g = min(now.g, mix(now.b, now.r, mix(mix(.39, .55, warm), .65, hot)));
  return instead(was, now) * its.amount;
}`;

/**
 * The soul of a wonder: a creature painted in light alone, stretched out straight, which is laid along its way and bends with it. Its light runs
 * from the head to the tail, and what streams from it, mane, claws and tuft, wavers as flames do.
 */
export const SPIRIT = ribbon(`
fn look() -> vec4f {
  let back = v.y; let side = v.x / its.reach;
  let n = textureSample(grainMap, tiled, vec2f(back * 1.9 - frame.time * .30, side * .22 + its.seed)); let m = textureSample(grainMap, tiled, vec2f(back * 5.3 - frame.time * .74, side * .50 + .4));
  // The trunk and the face keep their form.
  let free = smoothstep(.16, .62, abs(side)) * smoothstep(.02, .16, back) + smoothstep(.80, 1., back);
  // The ribbon runs from the head to the tail, so its right side is the back.
  let at = vec2f(1. - back + ((n.r - .5) * .022 + (m.b - .5) * .008) * free, .5 + side * .5 + ((n.g - .5) * .13 + (m.a - .5) * .06) * free);
  let c = textureSample(picture, clamped, at).rgb; let halo = textureSampleLevel(picture, clamped, at, 5.5).rgb;
  let runs = .66 + .72 * smoothstep(.35, .78, textureSample(grainMap, tiled, vec2f(back * 2.2 - frame.time * .46, .37)).g);
  // As dark and as bright as it was painted, only deeper: what lies behind it shows through its shades, and scales and face stay clear.
  let light = -log(max(1. - c * mix(c, vec3f(1.), .28), vec3f(.012))) * runs + halo * halo * .26;
  return shine(light * its.strength) * smoothstep(0., 1., v.z) * smoothstep(1., .9, abs(side));
}`);
