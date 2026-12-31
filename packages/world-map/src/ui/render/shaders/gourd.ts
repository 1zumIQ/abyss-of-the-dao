import { CALABASH, GOURD_SHEET, STRANDS, TILT } from '../../art/gourd';
import { constants, float, LUMA, POOL, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

const { bulb, upper, waist, neck, rim, hat, worn } = CALABASH;

/** The colour of every shadow here. */
const SHADE = 'const SHADE = vec4f(.030, .105, .115, 1.);';
/** A shadow as it lies under everything here: two flat washes of blue green with dry borders, as under the dragons. */
const DUSK = `
${POOL}
${SHADE}
fn washed(shade: f32, spot: vec2f) -> vec4f {
  let grain = textureSampleLevel(grainMap, tiled, spot * vec2f(.34, .9), 0.).rg - .5;
  let s = shade + (.30 * grain.x + .14 * grain.y) * smoothstep(.02, .20, shade);
  return SHADE * (.25 * smoothstep(.04, .17, s) + .33 * smoothstep(.24, .44, s));
}`;

/** What is turned on a lathe, plaited or carved is worked out for every pixel, so that it can truly roll, and gets its tones as a painter would lay them. */
const TURNED = `
/** How far each kind of thing reaches from its middle. That of the gourd is where its upper bulb begins. */
const REACH = array<f32, 4>(.92, .26, .72, .19);
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let large = step(its.kind, .5);
  let r = REACH[i32(its.kind)] + .5 * large;
  // It has room for the shadow, which the higher it hangs falls the farther to the right and grows the wider, and farthest from what the gourd wears.
  let q = mix(vec2f(-r, -max(.36 + .4 * r, .36 * its.high + .2 + .35 * large)), vec2f(max(r, 1.13 * its.high + .47 + 1.08 * large), r + its.high), corner);
  return Between(clip(its.foot + q * its.unit), q);
}`;

const CALABASHES = `
${DUSK}
${constants({ sine: Math.sin(TILT), cosine: Math.cos(TILT), bulb, rise: worn })}
const UPPER = ${vector(...upper)}; const WAIST = ${vector(...waist)}; const NECK = ${vector(...neck)}; const RIM = ${vector(...rim)}; const HAT = ${vector(...hat)};
/** The screen to the right and up, and into it, in the world: east, north and up. */
const RIGHT = vec3f(1., 0., 0.); const UP = vec3f(0., SINE, COSINE); const INTO = vec3f(0., COSINE, -SINE);
const SUN = vec3f(-.52, -.34, .785);
const INK = vec3f(.315, .225, .195);
fn blend(a: f32, b: f32, soft: f32) -> f32 { let h = max(soft - abs(a - b), 0.) / soft; return min(a, b) - h * h * soft * .25; }
fn segment(q: vec2f, a: vec2f, b: vec2f) -> f32 { let pa = q - a; let ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)); }
/** The bare gourd, by how far a spot is from its axis and how far along it. No gourd is a ball: it hangs heavy below its waist and has a flat seat. */
fn gourd(q: vec2f) -> f32 {
  let pear = max(length(vec2f(q.x * mix(.975, 1.10, smoothstep(-.10, .34, q.y)), q.y * .97 + .012)) - BULB, -q.y - BULB * .955);
  let bulbs = blend(pear, length(q - vec2f(0., UPPER.x)) - UPPER.y, .17);
  let neck = blend(bulbs, segment(q, vec2f(0., NECK.x), vec2f(0., NECK.y)) - NECK.z, .09);
  return min(neck, length(q - vec2f(RIM.y - .028, RIM.x)) - .03);
}
/** A plaited hat from its middle. The brim hangs by its droop, most at the front. */
fn straw(b: vec3f) -> f32 {
  let r = length(b.xy); let front_ = .5 + .5 * b.x / max(r, .001);
  let fall = its.droop * (.35 + .65 * front_);
  let q = vec2f(r, b.z);
  // Steep at the crown and flatter towards the brim, with a knot of straw on top.
  let bend = vec2f(HAT.y * .42, HAT.x * .47 - .05 * fall);
  let cone = min(segment(q, vec2f(0., HAT.x), bend), segment(q, bend, vec2f(HAT.y * (1. - .13 * fall), -.36 * fall))) - .018;
  return blend(cone, length(q - vec2f(0., HAT.x + .035)) - .036, .03);
}
/** The stopper: a turned plug, narrower towards its end, with a round knob to hold it by. */
fn peg(b: vec3f) -> f32 {
  let q = vec2f(length(b.xy), b.z);
  let plug = segment(q, vec2f(0., -.17), vec2f(0., .0)) - .046 - .10 * clamp(b.z + .17, 0., .17);
  return blend(plug * .95, length(q - vec2f(0., .085)) - .082, .02);
}
/** Where the hat is that the gourd wears: tipped back, so that the red under it shows. */
fn worn(b: vec3f) -> vec3f {
  let c = b - vec3f(-.03, 0., RIM.x - RISE + .03 + its.lift);
  return vec3f(.978 * c.x + .208 * c.z, c.y, .978 * c.z - .208 * c.x);
}
/** How far the nearest surface is, and what it is of: 0 the gourd, 1 its bead, 2 the stopper, 3 straw. */
fn nearest(b: vec3f) -> vec2f {
  if (its.kind > 2.5) { return vec2f(min(length(b) - .125, max(length(b - vec3f(0., 0., .12)) - .045, -b.z)), 4.); }
  if (its.kind > 1.5) { return vec2f(straw(b) * .86, 3.); }
  if (its.kind > .5) { return vec2f(peg(b), 2.); }
  // It has grown a little crooked, too.
  let bent = b.xy - vec2f(.028, .02) * sin(3.1 * b.z);
  var near = vec2f(gourd(vec2f(length(bent), b.z)), 0.);
  let bead = length(b - vec3f(WAIST.y + .035, 0., WAIST.x)) - .062;
  if (bead < near.x) { near = vec2f(bead, 1.); }
  if (its.shut > .5) { let one = peg(b - vec3f(0., 0., RIM.x + .02)); if (one < near.x) { near = vec2f(one, 2.); } }
  if (its.hatted > .5) { let one = straw(worn(b)) * .86; if (one < near.x) { near = vec2f(one, 3.); } }
  return near;
}
/** Three tones with a brushed border between them, and a touch of the fourth. */
fn tones(k: f32, dark: vec3f, middle: vec3f, light: vec3f) -> vec3f { return mix(mix(dark, middle, smoothstep(-.14, .16, k)), light, smoothstep(.44, .72, k)); }
/** A pool of shade that ends somewhere, or the surface on which this is drawn would cut it. */
fn dusk(q: vec2f) -> f32 { return max(0., pool(q) - .06) / .94; }
/** The shade of one ball on the ground. */
fn shadeOf(ground: vec2f, ball: vec3f, r: f32) -> f32 {
  let high = max(0., ball.z - r);
  let from_ = ground - ball.xy - ball.z * vec2f(.42, -.22);
  return dusk(from_ / (r * .98 + .42 * high)) / (1. + 1.5 * high);
}
/** What is seen of the thing itself in one spot, as light times cover, and the cover. */
fn painted(p: vec2f) -> vec4f {
  let axis = its.axis; let front_ = its.front_; let side = cross(axis, front_);
  let turn = mat3x3f(vec3f(front_.x, side.x, axis.x), vec3f(front_.y, side.y, axis.y), vec3f(front_.z, side.z, axis.z));
  // Everything is measured from the middle of the lower bulb, or of what is drawn alone.
  let start = turn * (RIGHT * p.x + UP * (p.y - its.high * COSINE) - INTO * 1.7);
  let into = turn * INTO;
  let pixel = frame.grain.x / its.unit;
  var way = 0.; var closest = 9.; var hit = vec2f(0., -1.);
  for (var i = 0; i < 40; i++) {
    let here = nearest(start + into * way);
    closest = min(closest, here.x);
    if (here.x < .0025) { hit = vec2f(way, here.y); break; }
    way += here.x;
    if (way > 3.4) { break; }
  }
  // A line of ink around everything, thinner and broken where the light falls.
  let paper = textureSampleLevel(grainMap, tiled, p * .9 + its.axis.xz, 0.);
  let line = clamp(.017 * its.unit, .7, 1.35) * mix(.25, 1.2, smoothstep(.34, .66, paper.g)) * frame.grain.x;
  var c = vec4f(0.);
  if (hit.y >= 0.) {
    let b = start + into * hit.x;
    let e = vec2f(.004, 0.);
    let slope = vec3f(nearest(b + e.xyy).x - nearest(b - e.xyy).x, nearest(b + e.yxy).x - nearest(b - e.yxy).x, nearest(b + e.yyx).x - nearest(b - e.yyx).x);
    let own = normalize(slope);
    let n = own * turn;
    let facing = -dot(n, INTO);
    let angle = atan2(b.y, b.x);
    // Strokes go round the bulbs, as a brush would.
    let brushed = textureSampleLevel(grainMap, tiled, vec2f(angle * .16, b.z * 1.15), 0.).rg - .5;
    var k = dot(n, SUN) + .30 * brushed.x + .16 * brushed.y;
    var paint: vec3f;
    if (hit.y > 3.5) {
      // A berry with its small green star.
      paint = tones(k, vec3f(.345, .085, .11), vec3f(.565, .165, .155), vec3f(.69, .32, .26));
      paint += vec3f(.34, .24, .10) * its.lamp * clamp(.5 + k, 0., 1.);
      let leaf = b.z - .092 - .022 * cos(angle * 5.);
      paint = mix(paint, vec3f(.29, .38, .19) * (1. + .5 * k), smoothstep(-.004, .008, leaf));
    } else if (hit.y > 2.5) {
      var q = b;
      if (its.kind < .5) { q = worn(b); }
      let r = length(q.xy) / HAT.y; let a = atan2(q.y, q.x);
      let blades = textureSampleLevel(grainMap, tiled, vec2f(a * 1.9, r * .22), 0.).r - .5;
      paint = tones(k + .5 * blades, vec3f(.45, .335, .225), vec3f(.75, .605, .38), vec3f(.925, .825, .60));
      // Laid in ribs from the crown to the brim, each a little to the shade of the next, and bound by a few rings.
      let ribs = fract(a * 5.0930 + .5 * blades);
      let fine = 9. * frame.grain.x / max(its.unit * r, 1.);
      paint *= 1. - (.17 * smoothstep(.55, 1., ribs) + .20 * smoothstep(1.2 * fine, .3 * fine, min(ribs, 1. - ribs))) * smoothstep(.10, .34, r) * smoothstep(.7, .25, fine);
      let ring = abs(fract(r * 3.4 + .05 * blades + .12) - .5);
      paint = mix(paint, vec3f(.40, .275, .17), .50 * smoothstep(.055, .012, ring) * smoothstep(.12, .3, r));
      paint = mix(paint, vec3f(.44, .30, .18) * (1. + .5 * k), smoothstep(.925, .95, r) * .8);
      // From below one sees the shaded inside.
      let inside = smoothstep(.1, -.1, own.z * 1.);
      if (its.kind > 1.5) { paint = mix(paint, mix(vec3f(.36, .265, .19), paint * vec3f(.62, .56, .52), .6), inside); }
    } else if (hit.y > 1.5) {
      paint = tones(k, vec3f(.36, .20, .13), vec3f(.60, .39, .23), vec3f(.84, .64, .42));
      var end = b.z;
      if (its.kind < .5) { end -= RIM.x + .02; }
      // The plug is of paler wood than the knob, and worn where it sits in the neck.
      paint = mix(paint, tones(k, vec3f(.50, .37, .26), vec3f(.79, .64, .45), vec3f(.95, .84, .66)), smoothstep(.012, -.004, end));
    } else if (hit.y > .5) {
      paint = tones(k, vec3f(.54, .52, .56), vec3f(.79, .765, .72), vec3f(.92, .895, .83));
      paint = mix(paint, mix(vec3f(.97, .46, .26), vec3f(1., .90, .68), smoothstep(.45, .95, facing)), its.lamp);
    } else {
      let red = tones(k, vec3f(.38, .125, .115), vec3f(.60, .20, .145), vec3f(.735, .335, .225));
      let white = tones(k, vec3f(.485, .465, .50), vec3f(.71, .675, .625), vec3f(.845, .805, .725));
      // The lacquer was dipped by hand, so its border runs a little.
      let seam = WAIST.x + .018 * sin(angle * 3. + 1.) + .03 * brushed.x;
      paint = mix(white, red, smoothstep(-.012, .012, b.z - seam));
      let band = abs(b.z - WAIST.x) - .043;
      paint = mix(paint, tones(k, vec3f(.13, .095, .10), vec3f(.215, .165, .165), vec3f(.41, .325, .31)), smoothstep(.012, -.006, band));
      paint = mix(paint, vec3f(.40, .27, .16) * (1. + .5 * k), smoothstep(-.02, 0., b.z - (RIM.x - .035)));
      // The lacquer is old: worn down to the gourd where hands take hold of it, and only a dull light lies on the rest.
      let rubbed = smoothstep(.10, .24, brushed.y + .5 * brushed.x + .22 * dot(n, SUN) - .12);
      paint = mix(paint, vec3f(.70, .47, .31) * (.88 + .3 * k), .50 * rubbed * smoothstep(WAIST.x + .05, WAIST.x + .12, b.z) * step(b.z, NECK.x));
      let shine = dot(reflect(INTO, n), SUN) + .30 * brushed.y;
      paint = mix(paint, vec3f(.95, .66, .54), .55 * smoothstep(.84, .97, shine) * step(b.z, NECK.x) * smoothstep(WAIST.x + .06, WAIST.x + .16, b.z));
      // The cord by which it hangs is wound twice about its waist.
      let wound = abs(abs(b.z - (WAIST.x - .073)) - .0145) - .0125;
      paint = mix(paint, mix(vec3f(.38, .105, .10), vec3f(.66, .25, .195), clamp(.45 + .5 * k + .22 * sin(angle * 24. + b.z * 90.), 0., 1.)), smoothstep(.007, -.004, wound));
      let mouth = smoothstep(RIM.y - .022, RIM.y - .04, length(b.xy)) * smoothstep(NECK.y - .02, NECK.y, b.z);
      paint = mix(paint, mix(vec3f(.09, .05, .05), vec3f(1., .93, .88), its.glow), mouth);
      paint += vec3f(.55, .22, .08) * its.lamp * exp(-9. * length(b - vec3f(WAIST.y + .06, 0., WAIST.x)));
      paint += vec3f(.80, .44, .26) * its.glow * exp(-7.5 * length(b - vec3f(0., 0., RIM.x + .03)));
    }
    // The grass throws its green back up, and the light out of the opening whatever colour that has.
    paint = mix(paint, paint * vec3f(.72, .92, .52) + vec3f(.02, .05, .0), .55 * smoothstep(-.05, -.8, n.z));
    let rim_ = smoothstep(.34, .10, facing) * mix(.85, .15, smoothstep(-.2, .5, dot(n, SUN)));
    // The silk shows through every wash.
    let silk = textureSampleLevel(grainMap, tiled, b.xz * 1.7 + b.y * .6, 0.).ba - .5;
    paint *= 1. + .16 * silk.x + .10 * silk.y;
    c = vec4f(mix(paint, INK, rim_ * .62), 1.);
  } else {
    // It breaks off where the brush was lifted, most of all towards the sun.
    let drawn = mix(.35, 1., smoothstep(-.25, .30, dot(p - vec2f(dot(axis, RIGHT), dot(axis, UP)) * .4 * step(its.kind, .5) - vec2f(0., its.high * COSINE), vec2f(.6, -.8)) / REACH[i32(its.kind)])) * smoothstep(.30, .44, paper.r);
    c = vec4f(INK, 1.) * drawn * smoothstep(line + .5 * frame.grain.x, max(0., line - .7 * frame.grain.x), closest / pixel * frame.grain.x);
  }
  return c;
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at; let axis = its.axis;
  let pixel = frame.grain.x / its.unit;
  let heart = vec3f(0., 0., its.high) + axis * .42 * step(its.kind, .5);
  var c = vec4f(0.);
  if (length(p - vec2f(dot(heart, RIGHT), dot(heart, UP))) < REACH[i32(its.kind)] + pixel) {
    // The smaller it is on the canvas the more often it is looked at within a pixel, or its ribs and its edge would break into dots.
    let looks = 2 + i32(pixel > .013) + i32(pixel > .03);
    for (var i = 0; i < looks * looks; i++) { c += painted(p + ((vec2f(f32(i % looks), f32(i / looks)) + .5) / f32(looks) - .5) * pixel); }
    c /= f32(looks * looks);
  }
  // Two balls and what they carry throw all of its shadow.
  let ground = vec2f(p.x, p.y / SINE);
  let middle = vec3f(0., 0., its.high);
  var shade = 0.;
  if (its.kind < .5) {
    let head = middle + axis * UPPER.x;
    shade = max(shadeOf(ground, middle, BULB), .92 * shadeOf(ground, head, UPPER.y));
    if (its.hatted > .5) { shade = max(shade, .8 * shadeOf(ground, middle + axis * .85, HAT.y)); }
    shade = .62 * shade + .5 * dusk((ground - middle.xy) / .27) * exp(-7. * max(0., its.high - BULB));
  } else if (its.kind > 2.5) { shade = .7 * shadeOf(ground, middle, .12); }
  else if (its.kind > 1.5) { shade = .5 * shadeOf(ground, middle, HAT.y * .8); }
  else { shade = .5 * shadeOf(ground, middle, .1); }
  // It is dark under the brim, and nobody sees who crouches there.
  if (its.hidden > 0.) { shade = max(shade, its.hidden * dusk((p - vec2f(-.03, its.high * COSINE - .19)) / vec2f(.42, mix(.15, .21, step(.6, its.hidden))))); }
  shade *= its.casts;
  let over_ = smoothstep(-.5, 5., pixelOf(in.position).y - its.least);
  return (c + washed(shade, p) * (1. - c.a)) * over_ * its.opacity;
}`;

/** The drawing that lies in a box of the sheet: by pixels from the corner of that, and by how far to the right of its spot on the ground and down from that, in 亿里. `fineness` is how many pixels the sheet as it was loaded has for one that was drawn. */
const DRAWN = `
fn sampled(p: vec2f, level: f32) -> vec4f {
  return textureSampleLevel(picture, clamped, (its.box.xy + clamp(p, vec2f(.5), its.box.zw - .5)) / its.sheet, level);
}
fn drawing(q: vec2f, level: f32) -> vec4f {
  let p = q * FINE + its.sole;
  if (any(p < vec2f(0.)) || any(p > its.box.zw)) { return vec4f(0.); }
  return sampled(p, level);
}
fn fineness() -> f32 { return f32(textureDimensions(picture).x) / its.sheet.x; }
/** The level at which it is as fine as the canvas. */
fn levelOf(fine: f32) -> f32 { return clamp(log2(fine * frame.grain.x * FINE / frame.scale), 0., 3.); }`;

/** A drawing over its spot on the ground, to the right and down from that, with room for the shadow that it casts. */
const { scale, cell, foot } = GOURD_SHEET;
const BEAST = `
${constants({ fine: scale })}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let q = mix(${vector(...foot.map((far) => -far / scale))} - vec2f(.2, .2 + max(its.high, 0.)), ${vector(...cell.map((far, way) => (far - foot[way]) / scale))} + vec2f(1.25, .54), corner);
  return Between(clip(its.foot + q * vec2f(1., -1.) * frame.scale), q);
}`;

const PELT = `
/** The middle of the ball, over the spot. */
const MIDDLE = vec2f(0., ${float(-GOURD_SHEET.middle)});
/** Half the width of the hat's brim, and half its height as the map looks down on it. */
const BRIM = ${vector(hat[1], hat[1] * Math.sin(TILT))};
${DUSK}
${LUMA}
${DRAWN}
/** How far the fur comes down over what lies in it, where it ends in tufts, by how many of them the spot is along that border and how long the shortest and the longest are. */
fn tufts(along: f32, least: f32, most: f32) -> f32 { return mix(least, most, fract(sin(floor(along) * 12.99) * 4375.85)) * (1. - pow(abs(2. * fract(along) - 1.), 1.25)); }
/** An enlarged drawing whose outlines stay as smooth and as sharp as the brush left them: evened out over the pixels of the sheet, then drawn together again. */
fn inked(q: vec2f, fine: f32) -> vec4f {
  let spot = (q * FINE + its.sole) * fine - .5;
  if (any(spot < vec2f(-1.)) || any(spot > its.box.zw * fine)) { return vec4f(0.); }
  let f = fract(spot); let i = floor(spot) + .5;
  let before = (1. - f) * (1. - f) * (1. - f) / 6.; let here = (4. - 6. * f * f + 3. * f * f * f) / 6.; let next = (1. + 3. * f + 3. * f * f - 3. * f * f * f) / 6.;
  let first = before + here; let second = 1. - first;
  let low = i - 1. + here / first; let high = i + 1. + (1. - before - here - next) / second;
  let one = sampled(low / fine, 0.); let two = sampled(vec2f(high.x, low.y) / fine, 0.); let three = sampled(vec2f(low.x, high.y) / fine, 0.); let four = sampled(high / fine, 0.);
  let even = first.y * (first.x * one + second.x * two) + second.y * (first.x * three + second.x * four);
  let e = 1.35;
  let around = .25 * (sampled((spot + .5 + vec2f(e, e)) / fine, 0.) + sampled((spot + .5 + vec2f(-e, e)) / fine, 0.) + sampled((spot + .5 + vec2f(e, -e)) / fine, 0.) + sampled((spot + .5 - vec2f(e, e)) / fine, 0.));
  let sharp = clamp(even + 1.7 * (even - around), min(min(one, two), min(three, four)), max(max(one, two), max(three, four)));
  return vec4f(min(sharp.rgb, sharp.aaa), sharp.a);
}
fn turned(v: vec2f) -> vec2f { return MIDDLE + mat2x2f(its.turn.x, its.turn.y, -its.turn.y, its.turn.x) * (v - MIDDLE); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = in.at;
  let fine = fineness();
  let level = levelOf(fine);
  let v = q + vec2f(0., its.high);
  let at = turned(v);
  var body: vec4f;
  if (level > 0.) { body = drawing(at, level); } else { body = inked(at, fine); }
  if (its.high < 0.) { body *= smoothstep(.19, -.08, q.y); }
  if (its.round < .5) {
    // The rear end of the sleeve is lost in the shade between the blades.
    let dry = textureSampleLevel(grainMap, tiled, vec2f(at.x * .12, at.y * .9), 0.).g - .5;
    body = vec4f(mix(body.rgb, vec3f(.12, .21, .215) * body.a, .85 * smoothstep(.74, 1.14, at.x)), body.a) * (1. - smoothstep(.86, 1.2, at.x + .6 * dry));
  }
  // The sun stands high on the left, and a ball that turns under it keeps its light above and its shade below.
  if (its.round > 0.) {
    let b = (v - MIDDLE) / vec2f(.98, .94); let far = length(b);
    let n = vec3f(b.x, -b.y, 0.) / max(far, 1.) + vec3f(0., 0., sqrt(max(0., 1. - far * far)));
    let dry = textureSampleLevel(grainMap, tiled, v * .42, 0.).rg - .5;
    let k = dot(n, vec3f(-.52, .60, .61)) + .22 * dry.x + .10 * dry.y;
    // Fur that is white stays so in the shade, and an ear or the tail stands out of the ball into the light.
    let pale = smoothstep(.45, .80, dot(body.rgb, LUMA) / max(body.a, .01));
    let shade = mix(mix(vec3f(.70, .70, .84), vec3f(.80, .80, .88), pale), vec3f(1.), .7 * smoothstep(1., 1.35, far));
    body = vec4f(body.rgb * mix(mix(shade, vec3f(.97, .96, .985), smoothstep(-.22, .16, k)), vec3f(1.07, 1.055, 1.03), smoothstep(.58, .92, k)), body.a);
    // The meadow throws its green up from below, and where the sun strikes it the line of the brush is lost in light.
    body = vec4f(body.rgb * mix(vec3f(1.), vec3f(.86, 1.02, .84), .7 * smoothstep(-.15, -.85, n.y)), body.a);
    let sunward = drawing(turned(v + vec2f(-.032, -.036)), level).a;
    let lost = clamp(body.a - sunward, 0., 1.) * smoothstep(.30, .62, .5 + 1.5 * dry.y + .25 * k);
    body = vec4f(mix(body.rgb, vec3f(.80, .765, .80) * body.a, .55 * lost), body.a);
  }
  if (its.lit.z > 0.) {
    let ray = its.lit.xy - v;
    let toward = ray / max(length(ray), .02);
    // The light of the opening is one broad plane of cream on the side that is turned to it.
    let dry = textureSampleLevel(grainMap, tiled, v * .40 + .2, 0.).r - .5;
    let plane = smoothstep(.10, .34, dot((v - MIDDLE) / .95, toward) - .28 + .55 * dry);
    body = vec4f(body.rgb * (1. + vec3f(.26, .20, .06) * plane * its.lit.z * exp(-length(ray) * .34)), body.a);
  }
  if (its.front_ > 2.5) {
    // The mane falls over the waist of the gourd, where its cord is, on the side that is turned to the chin.
    let c = cos(its.brim.z); let s = sin(its.brim.z);
    let d = v - its.brim.xy; let l = dot(d, vec2f(s, -c)); let up = -dot(d, vec2f(c, s));
    let top = .19 + 2.1 * l * l;
    let tuft = (l + .35 * (top - up)) / .16 + 20.6;
    let long_ = tufts(tuft, .07, .21) * smoothstep(.34, .20, abs(l + .02));
    let inside = up - top + long_ - .01; let pixel = .7 * frame.grain.x / frame.scale;
    let cover = smoothstep(-pixel, pixel, inside) * smoothstep(.16, .10, up - top) * step(abs(l), .34);
    // Its border is dark only where the gourd lies under it.
    return vec4f(body.rgb * mix(.66, 1., max(smoothstep(.0, .035, inside), smoothstep(-.05, -.01, up - top))), body.a) * cover * its.opacity;
  }
  if (its.front_ > 1.5) {
    // The hat sits in its fur, so some of that falls over the brim, in tufts as the painter ends it.
    let c = cos(its.brim.z); let s = sin(its.brim.z);
    let p = mat2x2f(c, -s, s, c) * (v - its.brim.xy);
    let edge = BRIM.y * sqrt(max(0., 1. - p.x * p.x / (BRIM.x * BRIM.x)));
    let up = max(edge - p.y, 0.);
    // They part above the brow and lean outwards.
    let tuft = (p.x - (2.2 * up + 6. * up * up) * clamp(4. * p.x + .3, -1., 1.) * .42) / .19 + 40.7;
    let long_ = tufts(tuft, .05, .19) * smoothstep(.57, .38, abs(p.x));
    let inside = p.y - edge + long_ - .012; let pixel = .7 * frame.grain.x / frame.scale;
    let cover = smoothstep(-pixel, pixel, inside) * smoothstep(.15, .10, p.y - edge) * step(abs(p.x), BRIM.x);
    return vec4f(body.rgb * mix(.66, 1., smoothstep(.0, .035, inside)), body.a) * cover * its.opacity;
  }
  if (its.front_ > .5) {
    let arm = vec2f(.5, -.375) - at;
    return body * smoothstep(.354, .29, length(arm * vec2f(1., .72))) * its.opacity;
  }
  let h = max(0., q.y) / .24;
  let thrown = drawing(turned(vec2f(q.x - .46 * h, -h)), max(2.6, level)).a * smoothstep(-.02, .06, q.y) * max(0., 1. - h / 3.1) * step(its.high, .5);
  let under = pool((q - vec2f(.06, .02)) / vec2f(.92 - .12 * its.high, .17));
  let shade = (.36 * thrown + .70 * under) * exp(-.86 * abs(its.high)) * abs(its.casts);
  // What the light tears off leaves its shadow behind for a moment.
  if (its.casts < 0.) { return washed(shade, q) * its.opacity; }
  return (body + washed(shade, q) * (1. - body.a)) * its.opacity;
}`;

/** The three tones of the light out of the opening, laid on like opaque paint: a pale heart, rose around it and vermilion where the brush runs dry. */
const LIGHT = `
fn glowing(k: f32) -> vec3f { return mix(mix(vec3f(1., .975, .93), vec3f(1., .76, .64), smoothstep(.26, .42, k)), vec3f(.87, .29, .22), smoothstep(.62, .80, k)); }`;

const UNRAVEL = `
struct Between {
  @builtin(position) position: vec4f, @location(0) rest: vec2f, @location(1) go: f32, @location(2) @interpolate(flat) own: vec4f, @location(3) @interpolate(flat) along: vec2f,
}
${constants({ long: STRANDS.long, room: STRANDS.room, middle: GOURD_SHEET.middle, fine: GOURD_SHEET.scale })}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) strand: vec4f) -> Between {
  let middle = vec2f(0., MIDDLE + its.high);
  let pull = its.mouth - middle; let far = length(pull);
  let along = pull / far; let across = vec2f(-along.y, along.x);
  let off = (corner.y * 2. - 1.) * (strand.y + ROOM);
  let rest = vec2f((corner.x - .5) * LONG, strand.x + off);
  // What is nearest to the opening goes in first and draws the rest out behind it.
  let late = .52 * (1. - corner.x) + .16 * strand.z;
  let t = clamp((its.gone * 1.03 - late) / .32, 0., 1.);
  let go = t * t * (1.6 - .6 * t);
  let left = 1. - go;
  // On its way it winds about the pull, and gets as narrow as a stroke of the brush.
  let wind = (4.2 + 2. * strand.w) * go;
  let side = (strand.x * cos(wind) + (strand.w * 2. - 1.) * .95 * sin(wind)) * pow(max(left, 0.), .8) + off * mix(1., .55, smoothstep(.14, .50, go)) * smoothstep(1., .86, go);
  return Between(clip(its.foot + (its.mouth - along * (far - rest.x) * left + across * side) * frame.scale), rest, go, strand, along);
}`;

const STROKED = `
${LIGHT}
${DRAWN}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let r = in.rest;
  // The borders between the strands waver. As long as they have hardly set out each lies over the next, or the body would show cracks before it dissolves.
  let waver = textureSampleLevel(grainMap, tiled, vec2f(r.x * .22 + .3, r.y * .21), 0.).r - .5;
  let w = (r.y + waver * .32 - in.own.x) / (in.own.y * mix(1.85, 1.004, smoothstep(.34, .80, in.go)));
  if (abs(w) > 1.) { discard; }
  let across = vec2f(-in.along.y, in.along.x);
  let q = in.along * r.x + across * r.y;
  let c = drawing(mat2x2f(its.turn.x, its.turn.y, -its.turn.y, its.turn.x) * vec2f(q.x, -q.y) - vec2f(0., MIDDLE), levelOf(fineness()));
  if (c.a <= 0.) { discard; }
  // How far the paint is drawn out here. The farther, the more the bristles show in it, and at last only they leave a trace.
  let stretch = frame.grain.x / frame.scale / max(length(vec2f(dpdx(r.x), dpdy(r.x))), .0001);
  let thin = smoothstep(1.25, 4.5, stretch) * smoothstep(.20, .52, in.go);
  let finer_ = log2(max(1., .5 * 1.9 * length(vec2f(dpdx(r.y), dpdy(r.y))) * f32(textureDimensions(grainMap).y)));
  let hair = textureSampleLevel(grainMap, tiled, vec2f(r.x * .10 + in.own.z, r.y * 1.9 + in.own.w), finer_).rg;
  let a = c.a * smoothstep(mix(-.1, .56, thin), mix(.0, .70, thin), hair.r + .34 * (1. - abs(w)));
  // It keeps its own colours, and takes that of the light only where it goes in.
  let hot = smoothstep(.40, .92, in.go + .30 * (hair.g - .5));
  let lit = mix(c.rgb / max(c.a, .01), glowing(clamp(.30 + .55 * abs(w) + .5 * (hair.g - .5), 0., 1.)), .92 * hot);
  return vec4f(lit * a, a) * its.opacity;
}`;

const COILS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec4f, @location(1) near: f32, @location(2) @interpolate(flat) own: vec4f }
fn spot(u: f32, seed: vec4f) -> vec3f {
  let far = length(its.reach); let along = its.reach / far; let across = vec2f(-along.y, along.x);
  // Around a body they wind themselves. Out of a sleeve they come as a fan, all of them on the side that is seen.
  let round = mix(.3 + 2.5 * seed.x, seed.x * 6.2832, its.winds) + its.winds * ((4.4 + 2.4 * seed.y) * u - its.turned);
  // A cone from the opening that opens around what it fetches and closes again behind that.
  let open_ = its.wide * (.72 + .40 * seed.z) * smoothstep(-.02, .80, u) * smoothstep(1.46, .86, u);
  let x = far * u * 1.16 + .34 * open_ * sin(round);
  return vec3f(along * x + across * open_ * cos(round), sin(round));
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let more = .84 + .3 * fract(seed.x * 7.3);
  // One after the other they race into the opening, each at a pace of its own. Those before the thing that they fetch begin at its near side, and the others behind it.
  let stands = step(its.flow, .0001);
  let head = mix(1.02, -1.02, fract(seed.x * 3.7 + its.flow * (.8 + .5 * seed.z))) - 9. * stands;
  let first = max(its.out.x * more, head);
  let last = max(first + .001, min(its.out.y * more * mix(its.before, 1., its.behind), head + 1.02 + 18. * stands));
  let u = mix(first, last, corner.x);
  let here = spot(u, seed); let next = spot(u + .01, seed);
  let way = normalize(next.xy - here.xy + vec2f(1e-5, 0.));
  // A stroke of a full brush: it swells, and runs out into a point at both ends.
  let ends = min(last - u, (u - first) + 9. * step(first, .01));
  let turned = .62 + .38 * abs(sin(u * 4.1 + seed.y * 9. - its.turned * .35));
  let thick = seed.w * turned * smoothstep(.0, .92, abs(here.z)) * mix(.16, 1., smoothstep(-.03, .42, u)) * pow(smoothstep(0., .46, ends), .8);
  let q = here.xy + vec2f(-way.y, way.x) * (corner.y * 2. - 1.) * (thick + .002);
  return Between(clip(its.mouth + q * frame.scale), vec4f(u, corner.y * 2. - 1., ends, u - head * (1. - stands)), here.z, seed);
}`;

const BANDS = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let front_ = smoothstep(-.05, .05, in.near);
  let side = mix(front_, 1. - front_, its.behind);
  let w = in.at.y;
  // Every bristle leaves its own trace over the whole length of the stroke, and the more of them the drier the brush is.
  let long_ = in.at.w * .13 + its.turned * .09 + in.own.x * 3.; let broad = .5 + 4. * in.own.w;
  let soft = fwidth(in.at.y);
  // What is finer than a pixel is evened out, or the bristles would fall apart into dots.
  let even = log2(max(1., soft * .55 * broad * f32(textureDimensions(grainMap).y)));
  let hair = textureSampleLevel(grainMap, tiled, vec2f(long_, w * .55 * broad + in.own.z * 5.), even).rg - .5;
  let fine = textureSampleLevel(grainMap, tiled, vec2f(long_ * 1.3, w * 1.7 * broad + in.own.x), even + 1.6).b - .5;
  let dry = mix(.18, .95, smoothstep(.55, .04, in.at.z));
  let full = 1. - w * w * .95 + dry * (1.5 * hair.g + 1.3 * fine - .30);
  // The strip on which it is drawn ends beyond it, or its border would show in steps.
  let a = smoothstep(.24 - .06 - soft, .24 + .06 + soft, full) * smoothstep(1., 1. - 1.6 * soft, abs(w)) * side;
  // One wash each, some of them pale and some deep, in the colours of what they have got hold of. They warm only where that goes in.
  let deep = fract(in.own.x * 5.7 + in.own.y);
  let own = mix(its.pale, its.tint, smoothstep(.45, .75, deep)) * (1. + .20 * hair.r + .16 * fine);
  let warm = mix(vec3f(.965, .885, .745), vec3f(.875, .555, .42), smoothstep(.30, .80, deep + .5 * hair.r));
  let c = mix(own, warm, smoothstep(.46, .02, in.at.x + .22 * hair.g)) * mix(1., .84, its.behind);
  return vec4f(c * a, a) * .94 * its.opacity;
}`;

/** Light that bursts out in the middle of the clump, two flat tones in strokes that all begin there. The blades before it stand dark. */
const GLIMPSE = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let q = corner * 2. - 1.;
  return Between(clip(its.foot + q * its.half_), q);
}`;

const GAPING = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // It stays in the clump, so that the blades before it give it its shape, and only its dry end is seen above them.
  let q = (in.at + vec2f(0., .60)) * vec2f(1.05, .80);
  let r = length(q); let angle = atan2(q.x, q.y);
  let stroke = textureSampleLevel(grainMap, tiled, vec2f(angle * .62, .30 + r * .05), 0.).rg - .5;
  let hair = textureSampleLevel(grainMap, tiled, vec2f(angle * 3.4, r * .22), 0.).rb - .5;
  let reach = its.opens * (.70 + .42 * stroke.x) * (.70 + .30 * cos(angle));
  let ends = r / max(reach, .05);
  let a = smoothstep(.06, -.06, ends - 1. + mix(.12, 1.1, smoothstep(.45, 1., ends)) * hair.x + .35 * hair.y) * smoothstep(-.02, .05, in.at.y + .58 + .05 * hair.x) * smoothstep(1., .94, max(abs(in.at.x), abs(in.at.y)));
  let c = mix(vec3f(.985, .965, .895), vec3f(.95, .865, .665), smoothstep(.50, .62, ends + .5 * stroke.y + .25 * hair.x));
  return vec4f(c, 1.) * a * its.opacity;
}`;

const SHINE = `
${LUMA}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position);
  let far = max(length(its.reach), 1.); let along = its.reach / far;
  let q = pixel - its.from_;
  let t = clamp(dot(q, along) / far, -.06, 1.);
  // Seen from so low a circle on the ground is less than half as high as it is wide. It opens like a fan, and the farther it falls the less is left of it.
  let away = (q - along * t * far) * vec2f(1., 2.5) / (far * (.13 + .36 * smoothstep(0., 1., t)));
  let paint = textureSampleLevel(scene, clamped, pixel / frame.pixels, 0.).rgb;
  let grain = textureSampleLevel(grainMap, tiled, q / frame.scale * vec2f(.24, .56), 0.).rg - .5;
  let stands = clamp(.5 + 5. * dot(paint - textureSampleLevel(scene, clamped, pixel / frame.pixels, 3.).rgb, LUMA), 0., 1.6);
  let fall = exp(-dot(away, away) * 1.5) * mix(1.15, .34, smoothstep(0., .95, t)) + .30 * grain.x + .14 * grain.y;
  let wash = .5 * smoothstep(.16, .36, fall) + .5 * smoothstep(.52, .74, fall);
  return vec4f(paint * vec3f(.50, .385, .135) * wash * (.45 + .75 * stands) * its.amount, 0.);
}`;

/** A blade keeps its length however it bends: its way up is added together from the root on. */
const REEDS = `
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) own: vec4f, @location(2) @interpolate(flat) look: vec4f, @location(3) @interpolate(flat) size: vec4f, @location(4) sun: vec3f,
}
const STEPS = 14;
@vertex fn vertex(@location(0) corner: vec2f, @location(1) root: vec4f, @location(2) own: vec4f, @location(3) look: vec4f) -> Between {
  let s = corner.x;
  var p = vec2f(0.); var a = own.x;
  for (var i = 0; i < STEPS; i++) {
    let step_ = min(s * f32(STEPS) - f32(i), 1.);
    if (step_ <= 0.) { break; }
    // Stiff at the root and limp at the tip.
    let t = (f32(i) + .5) / f32(STEPS);
    a = own.x + own.y * t * t * (1.6 - .6 * t);
    p += vec2f(sin(a), cos(a)) * step_ / f32(STEPS);
  }
  let plume = own.w > .5 && own.w < 1.5;
  var wide = root.w * smoothstep(-.12, .22, s) * pow(1. - s, .62) * 1.35;
  if (plume) { wide = root.w; }
  // What is thinner than a pixel is drawn as wide as one, and lets that much of the ground through. Its edge has room to fade.
  let pixel = frame.grain.x / frame.scale;
  let shown = max(wide, .7 * pixel);
  let side = (corner.y * 2. - 1.) * (shown + .8 * pixel);
  let q = p * root.z + vec2f(cos(a), -sin(a)) * side;
  return Between(clip(root.xy + q * frame.scale), vec2f(s, side), own, look, vec4f(root.xy / frame.pixels, root.zw), vec3f(cos(a + .75), shown, wide / shown));
}`;

const REED = `
${LUMA}
const STRANDS = 24;
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // Of a strip that narrows both the way aside and the breadth run evenly over a triangle, but not the share of them.
  let s = in.at.x; let w = in.at.y / max(in.sun.y, .0004); let seed = in.own.z;
  // From farther off the grain is coarser, too.
  let grain = textureSampleLevel(grainMap, tiled, vec2f(s * in.size.z * .22 + seed * 7., w * .10 + seed * 3.), max(0., log2(56. * frame.grain.x / frame.scale))).rg - .5;
  let pixel = fwidth(w);
  // From the lilac shade deep in the clump to the yellow green where the sun gets.
  let deep = in.look.y;
  let up = smoothstep(.05, .75, s);
  var c: vec3f; var a: f32;
  if (in.own.w > .5 && in.own.w < 1.5) {
    // The stalk bows, and from its under side hangs strand below strand of silk. Above it the plume has a smooth back, below that every strand ends in a point.
    let lee = sign(in.own.y);
    let v = w * lee * in.size.w; let u = s * in.size.z;
    let apart = in.size.w * pixel;
    let head = in.size.z * vec2f(.44, 1.);
    let stem = .012 * (1. - smoothstep(.70, .86, s));
    let stalk = (1. - smoothstep(stem, stem + apart, abs(v))) * step(s, .86);
    var laid = vec4f(mix(vec3f(.33, .40, .30), vec3f(.60, .56, .60), smoothstep(.36, .56, s)), 1.) * stalk;
    for (var i = 0; i < STRANDS; i++) {
      if (s < .36) { break; }
      let f = f32(i) / f32(STRANDS - 1);
      let one = fract(sin(vec2f(f32(i) * 12.99 + seed * 71.3, f32(i) * 37.7 + seed * 19.1)) * 4375.85);
      // The lowest hang the longest. A few stand up on the back of it.
      let back = step(.86, one.y);
      let long_ = in.size.w * mix(.96, .30, f * f) * (.62 + .38 * one.x) * mix(1., .34, back);
      let t = v * mix(1., -1., back) / long_;
      if (t < -.1 || t > 1.) { continue; }
      let root = mix(head.x, head.y - .40, f) + .06 * (one.x - .5);
      let runs = long_ * mix(1.9, 3.4, f);
      let falls = long_ * mix(1.15, .9, f);
      let slope = (runs - 2. * falls * t) / long_;
      let d = (u - root - runs * t + falls * t * t) / sqrt(1. + slope * slope);
      let thick = .046 * mix(1., .8, f) * pow(1. - max(t, 0.), .8) * smoothstep(-.1, .1, t) + .003;
      let a_ = 1. - smoothstep(thick - .5 * apart, thick + .7 * apart, abs(d));
      let k = .34 + .46 * t + .34 * in.sun.x + .30 * d / thick + .5 * grain.x + .24 * (one.y - .5);
      let tone = mix(mix(vec3f(.50, .485, .51), vec3f(.63, .615, .615), smoothstep(.30, .54, k)), vec3f(.765, .745, .70), smoothstep(.72, .98, k));
      laid = vec4f(tone, 1.) * a_ + laid * (1. - a_);
    }
    a = laid.a; c = laid.rgb / max(a, .01);
    c = mix(c, vec3f(.40, .37, .47), .45 * deep);
  } else {
    let side = smoothstep(-.10 - pixel, .10 + pixel, w + .25 * grain.x);
    let k = in.sun.x * .55 + .32 * side + .5 * grain.y + .35 * up - .25;
    var shade = mix(vec3f(.105, .215, .215), vec3f(.165, .295, .275), up);
    var middle = mix(vec3f(.165, .31, .275), vec3f(.275, .42, .345), up);
    var light = mix(vec3f(.30, .43, .35), vec3f(.465, .575, .435), up);
    if (in.own.w > 1.5) { shade = mix(vec3f(.16, .26, .16), vec3f(.24, .35, .20), up); middle = mix(vec3f(.27, .38, .20), vec3f(.41, .51, .27), up); light = mix(vec3f(.44, .53, .28), vec3f(.68, .73, .43), up); }
    c = mix(mix(shade, middle, smoothstep(.12, .26, k)), light, smoothstep(.52, .68, k));
    // Some have withered, and their tips first.
    let dry = smoothstep(.80, .92, seed) + smoothstep(.80, 1., s) * step(.45, seed) * .7;
    c = mix(c, mix(vec3f(.40, .355, .245), vec3f(.62, .565, .405), smoothstep(.2, .7, k)), min(dry, 1.) * .8);
    // The tuft to which it belongs outweighs the blade, but for a few that the brush picked out.
    if (in.own.w < .5) {
      let tuft = mix(mix(vec3f(.40, .515, .405), vec3f(.285, .405, .345), smoothstep(.10, .42, deep)), vec3f(.175, .285, .275), smoothstep(.42, .85, deep)) * mix(.78, 1.10, up);
      c = mix(tuft, c, mix(.40, .85, smoothstep(.88, .93, fract(seed * 17.3))));
    }
    c = mix(c, c * 1.32 + .02, smoothstep(.12, .02, abs(w)) * .5 * up * smoothstep(.40, .14, pixel));
    a = (1. - smoothstep(1. - .5 * pixel, 1. + .5 * pixel, abs(w))) * in.sun.z;
    // Its foot has the tone of the ground out of which it comes.
    let soil = textureSampleLevel(scene, clamped, in.size.xy, 3.).rgb;
    c = mix(c, soil * mix(.62, 1.15, smoothstep(.2, .7, k)), max(.55 * smoothstep(.62, .0, s) * (1. - .6 * deep), step(1.5, in.own.w) * mix(.85, .30, up)));
    // A line of ink on the shaded edge, which breaks off where the brush was lifted. A blade that is hardly wider than that has none.
    c = mix(c, vec3f(.115, .175, .175), smoothstep(.62, .18, pixel) * smoothstep(1. - 2.6 * pixel, 1. - .8 * pixel, -w) * .36 * smoothstep(-.12, .1, grain.x + .1));
  }
  // What lights it up stands in the middle of it, and its foot stays in the dark.
  let from_ = smoothstep(-.05, .42, s);
  // Before the light a blade is dark, with a thin warm edge.
  let against = in.look.z;
  c = mix(c, c * vec3f(.50, .48, .58), .75 * against);
  c = mix(c, vec3f(1., .86, .74), against * from_ * .75 * smoothstep(.50, .92, abs(w)) * smoothstep(.62, .20, fwidth(w)));
  let lit = in.look.x * from_;
  c = mix(c, vec3f(.90, .84, .63) * (.42 + 1.05 * dot(c, LUMA)), min(.52 * lit, .8));
  let hot = in.look.w * from_;
  c = mix(c, mix(vec3f(1., .97, .92), vec3f(1., .70, .58), smoothstep(.2, .8, abs(w))), hot);
  // No two of them come out of the ground at the same height.
  a *= smoothstep(0., .03 + .13 * seed, s);
  return vec4f(c * a, a) * its.opacity;
}`;

/** Two strands of silk laid round each other. The line of the cord is bent by handles, so that one length runs on into the next. Its last number is 1 for a shadow and -1 for a cord that comes out of fur where it begins. */
const CORD = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) own: vec2f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) from_: vec4f, @location(2) to: vec4f, @location(3) own: vec4f) -> Between {
  let t = corner.x; let u = 1. - t;
  let p = u * u * u * from_.xy + 3. * u * u * t * (from_.xy + from_.zw) + 3. * u * t * t * (to.xy - to.zw) + t * t * t * to.xy;
  let way = normalize(3. * u * u * from_.zw + 6. * u * t * (to.xy - to.zw - from_.xy - from_.zw) + 3. * t * t * to.zw + vec2f(1e-5, 0.));
  // However small the map, it stays a hair, but a thinner one lets the ground through.
  let half_ = max(own.z * frame.scale, .6 * frame.grain.x);
  let side = (corner.y * 2. - 1.) * (half_ + frame.grain.x);
  return Between(clip(its.origin + p * frame.scale + vec2f(-way.y, way.x) * side), vec2f(own.x + own.y * t, side / half_), vec2f(own.w, own.z * frame.scale / half_));
}`;

const TWIST = `
${SHADE}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  if (pixelOf(in.position).y < its.least) { discard; }
  let w = in.at.y;
  if (in.own.x > .5) { return SHADE * exp(-2.6 * w * w) * .55 * in.own.y * its.opacity; }
  let pixel = fwidth(w);
  let a = (1. - smoothstep(1. - .5 * pixel, 1. + .5 * pixel, abs(w))) * in.own.y * smoothstep(-.02, .16, in.at.x + step(-.5, in.own.x));
  let silk = textureSampleLevel(grainMap, tiled, vec2f(in.at.x * 1.3, w * .12), 0.).rg - .5;
  // Every strand comes up on one side and goes down on the other.
  let lay = fract(in.at.x * 7.5 + w * .30);
  let k = .52 + .26 * w + .42 * (sin(lay * 3.1416) - .62) * smoothstep(.9, .3, pixel) + .4 * silk.x;
  var c = mix(mix(vec3f(.42, .125, .12), vec3f(.585, .20, .17), smoothstep(.20, .44, k)), vec3f(.70, .32, .255), smoothstep(.62, .90, k));
  c = mix(c, vec3f(.25, .095, .10), smoothstep(.75, .30, pixel) * smoothstep(1. - min(1.6 * pixel, .8), 1., abs(w)) * mix(.55, .85, smoothstep(.2, -.4, w)));
  return vec4f(c, 1.) * a * its.opacity;
}`;

const STARS = `
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) star: vec4f, @location(2) @interpolate(flat) size: f32,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) place: vec4f, @location(2) star: vec4f) -> Between {
  let q = (corner * 2. - 1.) * 1.35;
  return Between(clip(place.xy + q * place.z), q, star, place.z);
}`;

/** Torn out of gold leaf by hand and laid on flat: five blunt points, no two alike, dull, without a line around them. In the end it crumbles where it is. */
const STRUCK = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let turn = in.star.y; let crumbles = in.star.z;
  let p = mat2x2f(cos(turn), -sin(turn), sin(turn), cos(turn)) * in.at;
  let a = atan2(p.x, p.y); let r = length(p);
  let fifth = 6.2831853 / 5.;
  let which = floor(a / fifth + .5);
  let chance_ = fract(which * .37 + in.star.x * 3.7);
  let own = a - which * fifth - .12 * (chance_ - .5);
  // The edge runs from the tip to the notch between two points, and wavers as it was torn.
  let tip = vec2f(0., 1. - .17 * chance_); let notch = .48 * vec2f(sin(fifth * .5), cos(fifth * .5));
  let q = vec2f(abs(sin(own)) * r, cos(own) * r);
  let edge = notch - tip; let normal = normalize(vec2f(-edge.y, edge.x));
  let torn = textureSampleLevel(grainMap, tiled, p * .42 + in.star.x, 0.).rg - .5;
  let d = -dot(q - tip, normal) + .055 + .14 * torn.x + .05 * torn.y;
  let pixel = 1.2 / in.size;
  let leaf = textureSampleLevel(grainMap, tiled, p * .12 + in.star.x * .7, 0.).rgb - .5;
  let body = smoothstep(-pixel, pixel, d) * smoothstep(-.05, .05, leaf.y + .7 * leaf.z + .62 - 1.25 * crumbles);
  let k = .52 + .10 * dot(p, vec2f(-.5, .85)) + .42 * leaf.x + .12 * torn.y;
  var c = mix(mix(vec3f(.775, .59, .255), vec3f(.875, .715, .345), smoothstep(.28, .44, k)), vec3f(.94, .82, .50), smoothstep(.60, .74, k));
  // Here and there the leaf has folded, and shows it as a fine crease.
  let crease = abs(textureSampleLevel(grainMap, tiled, p * vec2f(.22, .09) + .71 + in.star.x, 0.).g - .5);
  c = mix(c, vec3f(.70, .51, .21), mix(.12, .5, smoothstep(0., .25, crumbles)) * smoothstep(.022, .005, crease));
  return vec4f(c, 1.) * body * in.star.w;
}`;

/** A picture divided by its own coarser self says for each colour how much of what lies there is too much, and how much is missing. */
const finer = (part: 'shade' | 'light') => `
fn paint(at: vec2f, level: f32) -> vec4f { let c = textureSampleLevel(picture, clamped, at, level); return vec4f(c.rgb / max(c.a, .02), c.a); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // The flank has risen as in the cutout, so each of its spots is looked up lower down.
  var at = in.at;
  for (var i = 0; i < 2; i++) {
    let share = (its.hinge.y - at.y) / its.reach.y; let side = (at.x - its.hinge.x) / its.reach.x;
    at.y = in.at.y + its.swell * smoothstep(0., .8, share) * exp(-side * side / 1.4);
  }
  let level = log2(abs(dpdx(in.at.x)) * f32(textureDimensions(picture).x));
  let fine = paint(at, max(level, 0.));
  let coarse = paint(at, max(level, its.coarse));
  let ratio = clamp((fine.rgb + .012) / (coarse.rgb + .012), vec3f(.35), vec3f(2.4));
  let least = min(min(ratio.r, ratio.g), min(ratio.b, 1.));
  let shown = fine.a * its.opacity;
  let kept = mix(1., least, shown);
  ${part === 'shade' ? 'return vec4f(0., 0., 0., 1. - kept);' : 'return vec4f(mix(vec3f(1.), ratio, shown) / kept - 1., 0.);'}
}`;

export const STAGES = {
  fineShade: [RECTANGLE, finer('shade')], fineLight: [RECTANGLE, finer('light')], calabash: [TURNED, CALABASHES], beast: [BEAST, PELT],
  unravel: [UNRAVEL, STROKED], coils: [COILS, BANDS], glimpse: [GLIMPSE, GAPING], shine: [RECTANGLE, SHINE], reeds: [REEDS, REED], cord: [CORD, TWIST],
  goldStars: [STARS, STRUCK],
} satisfies Stages;
