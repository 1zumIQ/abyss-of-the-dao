import { RISE, TILT } from '../../art/kun';
import { RELIEVED } from './blast';
import { constants, EDGES, LUMA } from './numbers';

const LAND = `
${constants({ lies: TILT, rises: RISE })}
${EDGES}
fn grain(at: vec2f) -> vec4f { return textureSampleLevel(grainMap, tiled, at, 0.); }
`;

/** What the dusk leaves of a colour on the ridge, and what the light of the fire over the valley adds where it falls. `its.air` has that light and, last, how deep the dusk is. */
export const AIRED = `
fn aired(c: vec3f, falls: f32) -> vec3f {
  let light = dot(c, vec3f(.299, .587, .114)); let own = mix(c, mix(vec3f(light), c, .72) * vec3f(.30, .39, .56) * (1. - .30 * light), min(its.air.a, 1.)) * (1. - .97 * max(its.air.a - 1., 0.));
  return own + (c * .85 + .09) * its.air.rgb * falls;
}`;

/** The talisman script that is cut into the rings and into the sword. */
export const SCRIPT = `
fn luck(n: f32) -> vec4f { return fract(sin(n * vec4f(12.9898, 78.233, 37.719, 93.989) + 4.1) * 43758.5453); }
fn segment(p: vec2f, a: vec2f, b: vec2f) -> f32 { let d = b - a; return length(p - a - d * clamp(dot(p - a, d) / max(dot(d, d), 1e-6), 0., 1.)); }
/** How far a spot of its cell, from -1 to 1, is from the strokes of a rune. */
fn rune(p: vec2f, number: f32) -> f32 {
  let a = luck(number); let b = luck(number + 57.); let c = luck(number + 131.);
  var d = 9.;
  for (var i = 0; i < 4; i++) {
    let has = a[i]; if (has < .32) { continue; }
    let y = .78 - .52 * f32(i); let long = .32 + .45 * b[i];
    d = min(d, segment(p, vec2f(-long, y - .06 * c[i]), vec2f(long, y + .06 * c[i])));
  }
  let stem = (floor(c.x * 3.) - 1.) * .34;
  d = min(d, segment(p, vec2f(stem, .85 * step(.35, c.y) + .1), vec2f(stem, -.86)));
  if (c.z > .45) { d = min(d, segment(p, vec2f(-.12, -.28), vec2f(-.68, -.88))); d = min(d, segment(p, vec2f(.12, -.28), vec2f(.68, -.88))); }
  else { let q = p - vec2f(.30, -.46); d = min(d, max(abs(length(q) - .36), -q.y - .05)); }
  if (b.w > .6) { d = min(d, length(p - vec2f(.62, .62)) - .06); }
  return d;
}`;

/** A ring lies flat over the ground, so that one looks at it from the side. Its light stands up from its edge like the wall of a glass. */
export const SEALS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let wide = its.wide * (1.12 + .5 * its.ground_ + 1.9 * its.broken);
  let p = vec2f((corner.x * 2. - 1.) * wide, mix(-wide * LIES - .4 * its.tall, wide * LIES + 4.8 * its.tall, corner.y));
  return Between(clip(its.origin + (p + vec2f(0., its.y)) * frame.scale), p);
}`;
/**
 * What is engraved in it: rims, broken grooves, a band of talisman script and a figure of its own within, which are the eight trigrams around the two halves of a whole, two squares laid over each other, or the seven stars. The runes
 * are made of strokes by chance, as a seal is of bars, stems and hooks. They catch fire one after the other.
 */
export const SEAL = `
${LAND}
const TRIGRAMS = array(7u, 6u, 5u, 4u, 0u, 1u, 2u, 3u);
const STARS = array(vec2f(-.46, .10), vec2f(-.30, .17), vec2f(-.16, .10), vec2f(-.02, .06), vec2f(.05, -.11), vec2f(.29, -.14), vec2f(.31, .07));
fn turned(p: vec2f, by: f32) -> vec2f { let c = cos(by); let s = sin(by); return vec2f(c * p.x - s * p.y, s * p.x + c * p.y); }
${SCRIPT}
/** A line of the engraving: 1 on it, and a trace of its light beside it. */
fn cut(d: f32, thick: f32, px: f32) -> f32 { return smoothstep(thick + px, thick - px, d) + .16 * exp(-max(d - thick, 0.) / .022); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let w = its.wide; let flat_ = vec2f(in.at.x, in.at.y / LIES) / w;
  // Behind the shaft or before it.
  let half_ = select(1., select(smoothstep(.02, -.02, flat_.y), smoothstep(-.02, .02, flat_.y), its.half_ > 0.), its.half_ != 0.);
  var r = length(flat_); var turn = atan2(flat_.y, flat_.x) - its.turned; var gone = 0.;
  if (its.broken > 0.) {
    // It flies apart in arcs, each at a pace of its own.
    let many = 9. + 2. * its.style; let which = floor(fract(turn / 6.28319) * many); let own = luck(which + 11. * its.style);
    r -= its.broken * (.55 + 1.5 * own.x); turn -= (own.y - .5) * its.broken * 1.1; gone = smoothstep(.10 + .25 * own.z, .30 + .45 * own.z, its.broken);
  }
  let px = clamp(length(vec2f(dpdx(r), dpdy(r))) * .75, .0015, .03);
  let whole = fract(turn / 6.28319); let spot = vec2f(cos(turn), sin(turn)) * r;
  let count = its.runes; let cell = whole * count; let number = floor(cell);
  // How long ago this part of the ring caught fire, in runes.
  // On the ground it burns outwards from under whoever stands there.
  let spread = (its.lit * 1.22 - r + .16 * (grain(flat_ * .8).r - .5)) * count; let since = mix(its.lit * count - cell, spread, its.ground_); let on = smoothstep(0., .5, since); let fresh = on * exp(-.55 * max(since, 0.)); let runOn = mix(its.lit * count - number - 1., spread - 1.5, its.ground_); let own = smoothstep(-.6, 0., runOn);
  // The stone under it is rough, and has cracks.
  let worn = mix(1., smoothstep(.31, .45, grain(flat_ * .85 + .2).g * .6 + grain(flat_ * 2.9 + .4).b * .4), its.ground_);
  var lines = 0.; var script = 0.;
  if (r < 1.06 && r > .02) {
    lines += cut(abs(r - .985), .011, px) * 1.1 + cut(abs(r - .935), .004, px) * .7;
    let part = floor(whole * 40.); let gap = smoothstep(.06, .10, abs(fract(whole * 40.) - .5) - .36 + .5 * luck(part + 7.).x * step(.55, luck(part).y));
    lines += cut(abs(r - .905), .010, px) * (1. - gap) * .9;
    lines += cut(abs(r - .695), .006, px) + cut(abs(r - .665), .003, px) * .6;
    let p = vec2f((fract(cell) - .5) * 2.35, (r - .80) / .078);
    if (max(abs(p.x), abs(p.y)) < 1.2) { script = smoothstep(.17 + px / .078, .17 - px / .078, rune(p, number + 40. * its.style)) + .22 * exp(-max(rune(p, number + 40. * its.style) - .17, 0.) / .24); }
    if (its.style < .5) {
      let eighth = floor(whole * 8.); let q = turned(spot, -(eighth + .5) * .785398); let bits = TRIGRAMS[i32(eighth)];
      for (var i = 0u; i < 3u; i++) {
        let at = .43 + .075 * f32(i); let full = ((bits >> i) & 1u) == 1u;
        lines += cut(max(abs(q.x - at) - .014, abs(q.y) - .145), .004, px) * select(smoothstep(.022, .036, abs(q.y)), 1., full) * .9;
      }
      lines += cut(abs(r - .335), .006, px);
      // Two halves of one whole.
      let up = length(spot - vec2f(0., .15)); let down = length(spot + vec2f(0., .15));
      lines += (cut(abs(up - .15), .006, px) * step(0., spot.x) + cut(abs(down - .15), .006, px) * step(spot.x, 0.) + cut(up - .035, .004, px) + cut(down - .035, .004, px)) * .9;
    } else if (its.style < 1.5) {
      let q = abs(spot); let o = abs(turned(spot, .785398));
      lines += (cut(abs(max(q.x, q.y) - .465), .006, px) + cut(abs(max(o.x, o.y) - .465), .006, px)) * step(r, .665) + cut(abs(r - .335), .007, px) + cut(abs(r - .30), .003, px) * .6;
      let ray = abs(fract(whole * 16.) - .5) * r; lines += cut((.5 * r - ray) * .39, .003, px) * step(.10, r) * step(r, .30);
    } else {
      lines += cut(abs(r - .56), .004, px) * .7;
      let tick = abs(fract(whole * 28.) - .5); lines += cut((.5 - tick) * r * .224, .003, px) * step(.60, r) * step(r, .665);
      for (var side = 0; side < 2; side++) {
        let q = turned(spot, f32(side) * 3.14159);
        for (var i = 0; i < 7; i++) {
          let star = STARS[i] + vec2f(0., .22); lines += cut(length(q - star) - .012, .004, px);
          if (i < 6) { lines += cut(segment(q, star, STARS[i + 1] + vec2f(0., .22)), .0025, px) * .6; }
        }
      }
    }
  }
  // Scarlet, and white gold where it has only just caught fire.
  let warm = clamp(fresh + .55 * its.jerk + .35 * (its.shine - .72), 0., 1.);
  lines *= mix(.12, 1., worn); script *= mix(.35, 1., worn); let engraved = lines * mix(.30, 1., on) * mix(1., step(.001, since), its.ground_) + script * mix(.22, 1.25, own) * mix(1., step(.001, since), its.ground_);
  let hue = mix(vec3f(1., .085, .035), vec3f(1., .80, .50), clamp(warm * .8 + .25 * script * own, 0., 1.));
  var light = hue * min(engraved, 1.6) * half_;
  var cover = min(lines + script, 1.) * .55 * half_ * mix(1., on, its.ground_);
  // The wall of light over its edge, behind and in front.
  let x = flat_.x;
  if (abs(x) < 1. && its.broken <= 0.) {
    let edge = sqrt(1. - x * x); let high = its.tall * (1. + 2.6 * its.jerk);
    for (var i = 0; i < 2; i++) {
      let side = select(-1., 1., i == 0); if (its.half_ != 0. && its.half_ != side) { continue; }
      let h = in.at.y - side * edge * w * LIES;
      if (h < 0. || h > 3.5 * high) { continue; }
      let around = atan2(side * edge, x) - its.turned; let streaks = grain(vec2f(around * mix(1.9, .7, its.ground_), .13 + h / its.tall * .02 - frame.time * .11)).r * .6 + grain(vec2f(around * mix(5.7, 1.9, its.ground_), .57)).g * .6;
      let lit = mix(smoothstep(0., .5, its.lit * count - fract(around / 6.28319) * count), smoothstep(.80, .95, its.lit), its.ground_);
      light += vec3f(1., .13, .05) * mix(1., lit, its.ground_) * exp(-2.1 * h / high / mix(1., .3 + 1.6 * grain(vec2f(around * 1.1, .81)).b, its.ground_)) * smoothstep(.36, .86, streaks) * (.20 + .5 * lit + .8 * its.jerk) * .8;
    }
  }
  // Thin air over it glows a little, in two flat steps.
  let haze = smoothstep(1.02, .99, r) * half_ * (.030 + .035 * step(.69, r)) * (.5 + .5 * on);
  light += vec3f(1., .06, .03) * haze;
  if (its.ground_ > 0.) {
    // It lies on the ground, and that is red with it, in flat steps with a ragged border.
    let own_ = grain(flat_ * .30 + .37); let reach = r + (own_.r - .5) * .42; let lies_ = smoothstep(1.58, 1.52, reach) * .07 + smoothstep(1.32, 1.27, reach) * .09 + smoothstep(1.03, .97, r) * .13;
    light += vec3f(1., .13, .06) * lies_ * clamp(its.lit, 0., 1.) * (1. + .9 * its.jerk) * its.ground_;
  }
  let shown = its.shine * (1. - gone);
  return vec4f(light * shown, min(cover, .6) * shown) * edged(pixelOf(in.position) / frame.pixels);
}`;

/** The ray from the tip of the sword to the ring, tight as a string, and trembling like one that was plucked. It is thickest at the sword, and as it flies it has a head that blazes. */
export const THREADS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) nose: f32 }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let head = min(its.head, 1.); let u = mix(its.tail, head, 1. - pow(1. - corner.x, 1.6)); let chord = its.to - its.from_; let long = max(length(chord), 1.); let side = vec2f(chord.y, -chord.x) / long;
  let bow = 4. * u * (1. - u) * its.bow * long; let shakes = sin(3.14159 * u) * (its.shaken * .006 * long * sin(19. * u - 27. * frame.time) + .0012 * long * sin(41. * u - 13. * frame.time));
  let slope = normalize(chord + side * (4. * (1. - 2. * u) * its.bow * long)); let back = (head - u) * long;
  // A comet: round before, and drawn out behind.
  let blaze = its.blaze * 3.4 * exp(-back / (its.thick * 70.)); let thick = its.thick * (mix(1., 1.9 - 1.1 * smoothstep(0., .16, u), 1. - its.gold) + blaze); let room = thick * 5.;
  let last = corner.x > .999; let ahead = select(0., room * .9 * its.blaze, last);
  let p = its.from_ + chord * u + side * (bow + shakes) + vec2f(-slope.y, slope.x) * (corner.y * 2. - 1.) * room + slope * ahead;
  return Between(clip(p), vec2f(u, (corner.y * 2. - 1.) * 5.), select(-back / thick, 4.5 * its.blaze, last));
}`;
export const THREAD = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // Its head is round.
  let d = length(vec2f(in.at.y, max(in.nose, 0.) * .62)); let runs = .5 + .5 * sin(in.at.x * 60. - frame.time * 24.); let head = exp(-90. * abs(in.at.x - min(its.head, 1.))) * step(its.head, 1.);
  let core = smoothstep(1.15, .55, d); let red = smoothstep(2.4, 1.2, d) * .80 + exp(-.95 * d) * .16;
  // The light runs along it in drops. The ray through the rings is white gold, and nothing of it is red.
  let drops = pow(runs, 3.); let light = mix(vec3f(1., .60, .48), vec3f(1., .95, .80), max(its.gold, its.blaze * head)) * core * (.62 + .75 * drops + 1.5 * head) + mix(vec3f(1., .07, .04), vec3f(1., .44, .16), max(its.gold, .8 * its.blaze * head)) * red * (.7 + .5 * drops);
  return vec4f(light, .7 * core) * its.shine * smoothstep(0., .0015, in.at.x - its.tail + step(its.tail, 0.) * .002) * smoothstep(5., 3.6, d);
}`;

/** The shaft from the sky down to the ground. */
export const SHAFTS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = vec2f((corner.x * 2. - 1.) * (its.wide * 7. + 6.), mix(-its.wide * 2.2 - 4., its.top, corner.y));
  return Between(clip(its.origin + p * frame.scale), p);
}`;
export const SHAFT = `
${LAND}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let y = in.at.y; let w = its.wide; let soft = 1. / (w * frame.scale) + .02; let calm = smoothstep(3.4, 1.4, abs(in.at.x) / w);
  // It races down, so all that is seen in it is drawn out along its way. Each of its tones has an edge of its own, as a dry brush leaves it.
  let a = grain(vec2f(in.at.x * .021 + .3, y * .0011 + frame.time * 3.1)).r - .5; let b = calm * (grain(vec2f(in.at.x * .09, y * .004 + frame.time * 5.7)).g - .5); let c = calm * (grain(vec2f(in.at.x * .19 + .6, y * .0065 + frame.time * 7.9)).b - .5); let edge = a * .55 + b * .35;
  // Wider where it comes from and where it strikes.
  let flare = (1. + .5 * a) * (1. + 1.9 * exp(-max(y, 0.) / (w * 1.7)) + .0011 * min(y, 460.));
  let d = abs(in.at.x) / (w * flare); let below = smoothstep(its.from_ - 6., its.from_ + 14., y);
  let foot = length(vec2f(in.at.x / (w * 4.6), y / (w * 1.5))) + edge * .35;
  let body = min(d + step(y, 0.) * 9., foot * select(9., 1., its.from_ < 8.));
  let inside = select(1., 0., y < 0. && foot > 2.);
  var light = vec3f(1., .16, .05) * smoothstep(2.1 + soft, 2.1 - soft, d + step(y, 0.) * 9. + 1.1 * a + .5 * b) * .26;
  light = mix(light, vec3f(1., .45, .12) * .75, smoothstep(1.5 + soft, 1.5 - soft, body + 1.2 * b + .5 * c));
  light = mix(light, vec3f(1., .78, .36), smoothstep(1. + soft, 1. - soft, body + .8 * c + .4 * a));
  light = mix(light, vec3f(1., .965, .86), smoothstep(.62 + soft, .62 - soft, body + .55 * b + .5 * c));
  let cover = smoothstep(1.5 + soft, 1. - soft, body + .8 * c);
  return vec4f(light, cover * .92) * its.shine * below * inside;
}`;

/** The line in which it cuts the foothills. It runs out to both sides from where it struck. */
export const CUTS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) spot: vec4f) -> Between {
  return Between(clip(its.origin + spot.xy * frame.scale + vec2f(0., spot.w * 26. * frame.ratio)), vec2f(spot.z, spot.w * 26.));
}`;
export const CUT_LIGHT = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let far = abs(in.at.x) / max(its.ran, .001); if (far > 1.) { discard; }
  // As thin as a hair, and swollen where the shaft has struck.
  let swell = 1. + 4. * exp(-pow(in.at.x * 19., 2.)); let thin = 1.8 * pow(1. - far, .30) * swell; let d = abs(in.at.y);
  let core = smoothstep(1.5 * thin + .6, .9 * thin, d); let gold = smoothstep(3.2 * thin + .8, 1.9 * thin, d); let red = smoothstep(11. * thin + 1., 3.2 * thin, d);
  var light = vec3f(1., .13, .045) * red * .42; light = mix(light, vec3f(1., .56, .16), gold); light = mix(light, vec3f(1., .97, .88), core);
  return vec4f(light, max(core, gold * .8)) * its.shine;
}`;

/** The air around it as it strikes, over land that has gone black: red in five flat steps with torn edges, as if printed. */
export const FLARES = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = mix(vec2f(-262., -128.), vec2f(262., 222.), corner);
  return Between(clip(its.origin + p * frame.scale), p);
}`;
export const FLARE = `
${LAND}
const REDS = array(vec3f(.100, .010, .018), vec3f(.235, .014, .022), vec3f(.440, .020, .024), vec3f(.690, .030, .028), vec3f(.930, .050, .036));
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at; let n = grain(p * vec2f(.0030, .0042) + .21); let m = grain(p * vec2f(.010, .013) + .57); let o = grain(p * vec2f(.034, .041) + .13);
  // Widest along the line, and it stands up over the middle of that.
  let q = vec2f(p.x / (206. - .42 * max(p.y, 0.)), p.y / select(92., 168., p.y > 0.));
  let f = its.aura * 1.12 - pow(length(q), .86) + (n.r - .5) * .40 + (m.g - .5) * .17 + (o.b - .5) * .05;
  let soft = 1.2 / (190. * frame.scale) + .003; var paint = vec4f(0.);
  for (var i = 0; i < 5; i++) { let part = smoothstep(f32(i) * .185 - soft, f32(i) * .185 + soft, f) * mix(.80, 1., min(f32(i) * .5, 1.)); paint = vec4f(REDS[i], 1.) * part + paint * (1. - part); }
  return paint * vec4f(vec3f(edged(pixelOf(in.position) / frame.pixels)), 1.);
}`;

/** The dust that the wave tears off the ground as it runs. */
export const SURGES = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let wide = its.gone + 12.; let p = vec2f((corner.x * 2. - 1.) * wide, mix(-wide * LIES, wide * LIES + 150., corner.y));
  return Between(clip(its.origin + p * frame.scale), p);
}`;
/**
 * The front is a stroke of light on the ground, now thicker and now thinner. Wisps of mist trail close behind it and are torn off, few on level ground and more where it climbs a slope, and streaks that point away from the blast lie where it
 * has gone. The wisps are looked through from their tips down to the ground, in a few layers. What a ridge hides of the ground it hides of this as well.
 */
export const SURGE = `
${LAND}
${RELIEVED}
const LAYERS = 3;
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let lies_ = relieved(in.at); let p = vec2f(in.at.x, in.at.y - lies_.x); let ground_ = vec2f(p.x, p.y / LIES); let far = max(length(ground_), .01); let lag = its.gone - far; let deep = 12. + .045 * its.gone;
  // Only where the front is or was a moment ago is there anything to see.
  if (lag < -24. || lag > 3.2 * deep) { discard; }
  // What stands before the mist stands before this as well.
  let open = 1. - textureSampleLevel(front, clamped, pixelOf(in.position) / frame.pixels, 0.).r;
  if (open <= .003) { discard; }
  let night = its.night; let turn = atan2(ground_.y, ground_.x) / 6.28319; let lead = lag + 9. * (grain(vec2f(turn * 6., .31)).r - .5); var out_ = vec4f(0.);
  if (lag > 0.) {
    let streak = grain(vec2f(turn * 34., far * .0042)).g * .55 + grain(vec2f(turn * 83., far * .0065 + .5)).b * .45; let thin = smoothstep(0., 6., lead) * exp(-max(lead, 0.) / deep) * smoothstep(3.2 * deep, 2.2 * deep, lag) * smoothstep(.42, .70, streak) * its.strong * .30;
    out_ = vec4f(vec3f(.54, .47, .45) * night + vec3f(.70, .62, .60) * its.glare * exp(-far / 250.), 1.) * thin;
  }
  // On a wall that faces us the ground does not go on, and where something floats there is none.
  let steep = vec2f(relieved(in.at + vec2f(3., 0.)).x - relieved(in.at - vec2f(3., 0.)).x, relieved(in.at + vec2f(0., 3.)).x - relieved(in.at - vec2f(0., 3.)).x) / 6.;
  let whole = smoothstep(.95, .74, steep.y) * smoothstep(-2.6, -1.4, steep.y) * smoothstep(2.6, 1.4, abs(steep.x)) * smoothstep(.006, .018, lies_.z);
  // How much the ground rises on the way that the wave takes.
  let way = normalize(in.at + vec2f(.001, 0.)); let climbs = smoothstep(.02, .30, dot(steep, way)); let warm = its.glare * exp(-far / 290.); let rolls = its.gone * .030 + .30 * frame.time;
  for (var i = 0; i < LAYERS; i++) {
    let up = (f32(i) + .2) / f32(LAYERS); let g = vec2f(p.x, (p.y - up * its.high * RISES) / LIES); let r = max(length(g), .01); let a = atan2(g.y, g.x) / 6.28319;
    let behind = its.gone - r + 9. * (grain(vec2f(a * 6., .31)).r - .5) - 3. * up; if (behind < -3. || behind > deep) { continue; }
    // Thin and long, drawn out along the way of the wave, and curled at their ends.
    let bends = grain(vec2f(a * 13., behind / 96. - .4 * rolls)); let hair = grain(vec2f(a * 37. + .16 * (bends.r - .5), behind / 120. - rolls + .31 * up)); let fine = grain(vec2f(a * 91. + .22 * (bends.g - .5), behind / 58. - 1.6 * rolls));
    let forms = hair.g * .60 + fine.r * .40; let part = smoothstep(-1.5, 2., behind) * pow(max(1. - behind / deep, 0.), 1.4) * (1. - .5 * up);
    let least = .60 - .12 * climbs + .10 * up; let cover = smoothstep(least, least + .16, forms + .10 * part) * part * its.strong * mix(.34, .74, climbs) * whole;
    let c = mix(vec3f(.52, .55, .585), vec3f(.76, .785, .80), smoothstep(.3, .9, up + .5 * (fine.g - .5))) * night + (vec3f(.72, .74, .74)) * warm * 1.0;
    out_ = vec4f(c, 1.) * cover + out_ * (1. - cover);
  }
  if (abs(lead) < 20.) {
    // A brush drew it in one go, pressing here and hardly touching there.
    let swells = smoothstep(.34, .64, grain(vec2f(turn * 11., .53)).b * .55 + grain(vec2f(turn * 4., .13)).g * .45); let wide = min(.36 + .0015 * its.gone, 9. / frame.scale) * (.30 + 1.4 * swells); let px = 1.1 / frame.scale + .01;
    let line = smoothstep(wide + px, max(wide - px, 0.), abs(lead - .8)) * its.strong * (.16 + .84 * swells) * min(wide / px, 1.) * whole;
    out_ = vec4f((vec3f(.62, .62, .62) * night + its.glare * 1.15 + .14) * line, .5 * line) + out_ * (1. - .5 * line);
  }
  if (max(out_.a, out_.r) <= .004) { discard; }
  return out_ * vec4f(vec3f(edged(pixelOf(in.position) / frame.pixels)), 1.) * open;
}`;

/** The river below the far bank. */
export const MIRRORS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = mix(vec2f(-372., -186.), vec2f(26., 132.), corner);
  return Between(clip(its.origin + p * frame.scale), p);
}`;
/** What stands over the water shows in it upside down, straight below. The current breaks it into short strokes that lie across. */
export const MIRROR = `
${LAND}
${LUMA}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let spot = pixelOf(in.position) / frame.pixels; let map = textureSampleLevel(motion, clamped, spot, 0.); let water = smoothstep(.47, .38, map.b) * map.a;
  let p = in.at; let t = frame.time;
  // The brooks on the near side are too small to show anything.
  if (water <= .01 || (p.y < -8. && p.x < -58.)) { discard; }
  let a = grain(p * vec2f(.013, .047) + vec2f(.02, .13) * t); let b = grain(p * vec2f(.034, .121) + vec2f(-.05, .29) * t);
  let q = vec2f(p.x + (a.r - .5) * 13. + (b.g - .5) * 6., -p.y + (a.b - .5) * 9.);
  // Strokes of a brush that lie across the stream, long and short, thick and thin: many near the fire, and ever fewer the farther away and the later it is.
  let one = grain(vec2f(p.x * .050 + a.r * .30, p.y * .115 + .13 * t)); let two = grain(vec2f(p.x * .115 + .3, p.y * .290 + .21 * t + .2 * a.g)); let least = mix(.64, .47, clamp(its.fire.x, 0., 1.)) + .00045 * length(p);
  let strokes = smoothstep(least - .045, least + .045, one.g * .60 + two.b * .40 + .16 * (b.r - .5));
  var light = vec3f(0.);
  for (var i = 0; i < 3; i++) {
    let ring = its.rings[i]; if (ring.z <= 0.) { continue; }
    let d = abs(length(vec2f(q.x, (q.y - ring.x) / LIES)) / ring.y - 1.);
    light += vec3f(1., .10, .05) * ring.z * (smoothstep(.16, .05, d) * 1.1 + exp(-9. * d) * .28) * mix(.16, 1.1, strokes);
  }
  if (its.fire.x > 0.) {
    let crown = its.fire.yzw; let up = (q.y - crown.x) / crown.z; let body = exp(-pow(abs(q.x) / (crown.y * .95), 2.) - up * up) + .9 * exp(-pow(q.x / (crown.y * .40), 2.)) * smoothstep(-6., 8., q.y) * smoothstep(crown.x + 10., crown.x - 20., q.y);
    let heat = body * its.fire.x * (.10 + 1.05 * strokes);
    light += mix(vec3f(.80, .16, .06), vec3f(1., .56, .20), smoothstep(.20, .46, heat)) * smoothstep(.10, .24, heat) * .70 + vec3f(1., .88, .64) * smoothstep(.62, .86, heat) * .75;
  }
  // The first light runs over it before anything else gets there.
  let far = length(vec2f(p.x, p.y / LIES)); let front = its.ran - far;
  light += vec3f(1., .88, .62) * its.streak * (smoothstep(-26., 4., front) * exp(-max(front, 0.) / 90.)) * (.30 + .95 * strokes);
  let shine = max(light.r, max(light.g, light.b));
  return vec4f(light, min(.75 * shine, .7)) * water * edged(spot);
}`;
