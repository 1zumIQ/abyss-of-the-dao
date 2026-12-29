import { BERRY, CASTS, DUST_SHEET, FLARE as FLARE_SIZE, GINSENG, RINGS, ROOT_SHEET, SHORE_REACH } from '../../art/ginseng';
import { BREEZE, BURSTS, CANOPY } from '../../life/ginseng';
import { EDGES, float, LEVEL, LUMA, OVER, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

const { land: [west, south, east, north], anew, stone: [x, y], burrow, pebbles } = GINSENG;
const { scale } = ROOT_SHEET;
const ring = [...pebbles].sort((a, b) => b[1] - a[1]);
/** What the green shade of the wood leaves of each colour. */
const SHADE = 'vec3f(.31, .58, .47)';

/**
 * The shore and the land around it, with their own water, wind and mist, for the maps of the land know nothing of what was painted there. All of it is as opaque as the
 * tiles that it lies on, and goes over into them. The falls and their foam are left to the map, and from afar all but what is new there. Spots are counted in map units
 * from the stone, to the right and up. `home` tells what the paint is: red how far it gives way to the wind, green how far the waterline is and blue how much mist hangs there.
 */
const SHORE = `
${EDGES}
${LUMA}
${LEVEL}
const LAND = ${vector(west - x, north - y, east - west, north - south)};
const CROWN = ${vector(...CANOPY)};
/** The near ones last, for they lie before the others. */
const PEBBLES = array<vec4f, ${pebbles.length}>(${ring.map((pebble) => vector(...pebble)).join(', ')});
/** A pattern so many times over a map unit that drifts, no finer than the pixels, which lie so far apart. */
fn grain(p: vec2f, often: vec2f, drift: vec2f, apart: f32) -> vec4f {
  return textureSampleLevel(grainMap, tiled, p * often + drift * frame.time, max(0., levelOf(grainMap, max(often.x, often.y) * apart))) - .5;
}
fn paint(q: vec2f, level: f32) -> vec3f { return textureSampleLevel(picture, clamped, (q - its.land.xy) * vec2f(1., -1.) / its.land.zw, level).rgb; }
/** Paint that runs on and on towards one side, by so many units a second. It is seen twice, half a round apart, and each time shown where it has not yet run far. */
fn running(q: vec2f, way: vec2f, reach: f32, speed: f32, level: f32) -> vec3f {
  let round_ = fract(frame.time * speed / reach + textureSampleLevel(grainMap, tiled, q * .021, 2.).r);
  return mix(paint(q - way * reach * round_, level), paint(q - way * reach * fract(round_ + .5), level), abs(1. - 2. * round_));
}
/** The breeze for whatever stands there: the same for the leaves under the stone, which mind it in their own way. */
fn breeze(x: f32) -> f32 {
  let late = frame.time - x * ${float(BREEZE.late)};
  return ${float(BREEZE.rest)}${BREEZE.waves.map(([high, fast, from, aside]) => ` + ${float(high)} * sin(late * ${float(fast)} + ${float(from)} + ${float(aside)} * x)`).join('')};
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let own = in.at * its.land.zw;
  let q = its.land.xy + own * vec2f(1., -1.);
  // The same spot for all pictures of this land, to the right and down.
  let p = (q - LAND.xy) * vec2f(1., -1.);
  let apart_ = fwidth(own.x); let ragged = grain(p, vec2f(.025), vec2f(0.), apart_).r;
  let edge = min(own, its.land.zw - own) + ragged * .6 * its.soft;
  let bank = length((q - ${vector(anew[0], anew[1])}) / ${vector(anew[2], anew[3])});
  let shown = its.opacity * smoothstep(.5, .5 + its.soft, edge.x) * smoothstep(.5, .5 + its.soft, edge.y)
    * (1. - smoothstep(30., 44., q.x + 6. * ragged) * smoothstep(10.5, 17., q.y + 3. * ragged)) * mix(1., smoothstep(1.3, 1., bank + .3 * ragged), its.only);
  if (shown <= 0.) { return vec4f(0.); }
  let lies = apart(home, p / LAND.zw, 0.);
  let far = (lies.g - .5) * ${float(2 * SHORE_REACH)};
  let level = max(0., levelOf(picture, apart_ / its.land.z));
  let alive = frame.alive; let t = frame.time;

  // Reeds and leaves lean over with the breeze, and everything shivers when the stone comes down.
  let sway = lies.r * (.72 * (breeze(q.x) - .3) + .10 * sin(t * 5.3 + p.x * .9) + its.shiver) * alive;
  let struck = exp(-dot((q - CROWN) / vec2f(9., 5.5), (q - CROWN) / vec2f(9., 5.5)));
  var from_ = vec2f(-sway, -.25 * sway * sway) + its.crown * vec2f(-1., -1.) * struck;

  // The ring trembles when the stone comes down in it, every pebble as a whole.
  if (its.thud.x >= 0.) {
    for (var i = 0; i < ${pebbles.length}; i++) {
      let pebble = PEBBLES[i]; let own = fract(f32(i) * .618);
      let high = its.thud.y * (.05 + .06 * own) * abs(sin(its.thud.x * (30. + 9. * own))) * exp(-9. * its.thud.x);
      let up = smoothstep(1.05, .97, length((q - pebble.xy - vec2f(0., high)) / (pebble.zw + .07)));
      from_ = mix(from_, vec2f(0., -high), up);
    }
  }
  var c = vec3f(0.);
  if (far > -.05 && q.y < -17.5 && far < 2.6) {
    // The rapids run down to the pool below.
    let way = normalize(mix(vec2f(-.8, -.6), vec2f(-1., -.12), smoothstep(-22., -18., q.y)));
    c = mix(paint(q, level), running(q, way, 1.9, 2.9, level), smoothstep(.0, .5, far) * alive);
    c *= 1. + .6 * grain(vec2f(dot(q, vec2f(way.y, -way.x)), dot(q, way)), vec2f(.3, .07), vec2f(0., -.22), apart_).r * smoothstep(.2, .6, c.r) * alive;
  } else if (far > -.05) {
    // Nothing that stands before the water is stirred by it.
    let open = smoothstep(.05, .7, far) * smoothstep(.22, .04, lies.r); let deep = smoothstep(.4, 3.4, far);
    let long_ = grain(p, vec2f(.016, .060), vec2f(.010, -.016), apart_); let short_ = grain(p, vec2f(.055, .21), vec2f(-.021, .034), apart_);
    var slope = (long_.rg * vec2f(1.1, .55) + short_.ba * vec2f(.42, .30)) * (.3 + .7 * deep);
    var lit = 0.;
    for (var i = 0; i < ${RINGS}; i++) {
      let ring = its.rings[i];
      if (ring.w <= 0.) { continue; }
      let d = (q - ring.xy) * vec2f(1., 2.); let r = length(d); let front_ = r - .2 - 1.5 * ring.z;
      let wave = cos(front_ * 8.) * exp(-front_ * front_ * 2.2) * exp(-1.0 * ring.z) * ring.w * smoothstep(0., .12, ring.z) * smoothstep(.1, .3, r);
      slope += d / max(r, .1) * vec2f(1., .5) * wave * .34; lit += wave;
    }
    c = paint(q + from_ + slope * .6 * open * alive, level);
    // The painted foam comes and goes in place, and a few long strokes of light lie on the open water.
    let foam = smoothstep(.34, .62, c.r) * open;
    let breath = grain(p, vec2f(.07, .36), vec2f(.030, .022), apart_).r + .7 * grain(p, vec2f(.16, .62), vec2f(-.040, -.031), apart_).g;
    c *= 1. + .42 * breath * foam * alive;
    let stroke = smoothstep(.10, .24, short_.g + .55 * long_.b) * smoothstep(-.12, .20, long_.a);
    // Where one sees the ground through the water, light and shade wander over it.
    let ground = smoothstep(.58, .85, c.r / max(c.g, .05)) * smoothstep(.07, .16, c.r) * (1. - foam);
    let wander = grain(p, vec2f(.085, .19), vec2f(.021, .027), apart_).r + grain(p, vec2f(.12, .26), vec2f(-.029, -.017), apart_).g;
    c *= 1. + .55 * wander * ground * open * alive;
    c *= 1. - .42 * max(0., -lit) * open;
    let shine = (.10 * stroke * deep + .55 * max(0., lit)) * open * alive;
    c += (vec3f(.62, .88, .82) - c * .5) * shine;
  } else { c = paint(q + from_, level); }

  for (var i = 0; i < ${CASTS}; i++) {
    let cast_ = its.casts[i];
    if (cast_.w <= 0.) { continue; }
    let d = (q - cast_.xy) / vec2f(cast_.z, cast_.z * .5);
    c *= 1. - cast_.w * vec3f(1., .93, .88) * smoothstep(1.5, .45, length(d));
  }
  // Light through leaves is never quite still on the ground.
  let dapple = grain(p, vec2f(.055), vec2f(.004, .002), apart_).r + .6 * grain(p, vec2f(.17), vec2f(-.012, -.005), apart_).g;
  c *= 1. + .24 * dapple * smoothstep(-.1, -1.2, far) * smoothstep(.12, .42, dot(c, LUMA)) * alive;
  // Mist drifts before the foot of the cliff and trails over the pool.
  if (lies.b > .01) {
    let drifts = grain(p, vec2f(.011, .026), vec2f(-.0075, .001), apart_).r + .45 * grain(p, vec2f(.032, .085), vec2f(-.016, .003), apart_).g;
    c = mix(c, vec3f(.46, .62, .67), .30 * lies.b * smoothstep(-.12, .34, drifts) * alive);
  }
  // The charm throws its light on all that lies around, strongest where that is close by.
  if (its.flash.z > 0.) {
    let to = (q - its.flash.xy + vec2f(0., 2.)) * vec2f(1., 1.5);
    c += (c * vec3f(1.5, .92, .34) + vec3f(.055, .030, .008)) * its.flash.z * exp(-dot(to, to) / 95.);
  }
  // From afar the bank lies in the green shade of the wood. The sun comes out on it for whoever comes close.
  let dry = max(smoothstep(.3, -.4, far), smoothstep(.05, .2, lies.r) * smoothstep(.12, .30, c.r));
  c *= mix(vec3f(1.), ${SHADE}, its.shade * smoothstep(1.2, .8, bank) * dry * smoothstep(.08, .30, dot(c, LUMA)));
  return vec4f(c * edged(pixelOf(in.position) / frame.pixels), 1.) * shown;
}`;

/** One drawing over the spot between its soles, in pixels of the sheet to the right and down. */
const ROOT = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let q = corner * its.box.zw - its.sole;
  return Between(clip(its.foot + (q * vec2f(1., -1.) + vec2f(0., its.high)) * its.unit), q);
}`;

const SKIN = `
const BURROW = ${vector(...burrow.map((far) => far * scale))};
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let level = clamp(log2(f32(textureDimensions(picture).x) / its.sheet.x * frame.grain.x / its.unit), 0., 3.);
  var body = textureSampleLevel(picture, clamped, (its.box.xy + clamp(in.at + its.sole, vec2f(.5), its.box.zw - .5)) / its.sheet, level);
  // What is below the ground is not seen, and in its burrow the near edge of that is before it and it is dark down there.
  let below = in.at.y - its.high;
  let sunk = smoothstep(-2., -14., its.high);
  let across = in.at.x / BURROW.x;
  let rim = its.edge * BURROW.y * sqrt(max(0., 1. - across * across));
  body *= mix(1., smoothstep(rim + 1.6, rim - 1.6, below), sunk);
  let deep = its.edge * sunk * smoothstep(-20., 34., below);
  body = vec4f(body.rgb * mix(vec3f(1.), vec3f(.42, .44, .46), deep), body.a);
  body = vec4f(body.rgb * (1. - its.dim * vec3f(.9, .78, .7)), body.a);
  // The light of the charm comes from above.
  return vec4f(body.rgb * (1. + its.glow * smoothstep(-20., 150., in.at.y) * vec3f(.42, .22, .0)), body.a) * its.opacity;
}`;

/** A leaf as a strip that bends along its rib. The broad side turns away from the reader where it is seen from the edge. */
const BLADE = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) leaf: vec2f, @location(2) light: f32 }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) grows: vec4f, @location(2) size: vec4f) -> Between {
  let s = corner.x; let t = corner.y * 2. - 1.;
  let begins = grows.z; let bend = select(grows.w, .01, abs(grows.w) < .01);
  let a = begins + bend * s;
  let p = vec2f(cos(begins) - cos(a), sin(a) - sin(begins)) / bend;
  let way = vec2f(sin(a), cos(a));
  let left = sin(begins + .5 * bend) < 0.;
  let light = 1. + .16 * dot(way, vec2f(-.45, .75));
  return Between(clip(grows.xy + p * size.x + vec2f(way.y, -way.x) * t * size.y), vec2f(s, select(corner.y, 1. - corner.y, left)), size.zw, light);
}`;

const VEINS = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(picture)) / its.sheet;
  let uv = (its.cell.xy + vec2f(0., in.leaf.x * its.cell.w) + clamp(in.at, vec2f(.004, .01), vec2f(.996, .99)) * its.cell.zw) * size;
  let level = clamp(log2(max(length(dpdx(uv)), length(dpdy(uv)))), 0., 3.);
  let ink = textureSampleLevel(picture, clamped, uv / vec2f(textureDimensions(picture)), level);
  return vec4f(ink.rgb * in.light, ink.a) * in.leaf.y;
}`;

/** Something solid from a sheet, held by one spot of it and turned about that. Paper bends round what it sticks to and burns up from its lower end, and the pot goes down in the pool. */
const THING = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) high: f32 }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let q = (corner * its.cell.zw - its.held) * vec2f(1., -its.tall);
  let p = vec2f(q.x * its.turn.x - q.y * its.turn.y, q.x * its.turn.y + q.y * its.turn.x);
  return Between(clip(its.at + p * its.unit), corner, p.y);
}`;

const SOLID = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(picture)) / its.sheet;
  let level = clamp(log2(size.x * frame.grain.x / its.unit), 0., 3.);
  // Seen from above, what goes round a pot hangs lower in the middle than at both sides.
  let side = 2. * in.at.x - 1.; let v = in.at.y + its.bow * side * side;
  var ink = textureSampleLevel(picture, clamped, (its.cell.xy + clamp(vec2f(in.at.x, v), vec2f(.004), vec2f(.996)) * its.cell.zw) / its.sheet, level) * step(v, 1.);
  ink = vec4f(ink.rgb * (1. - 1.6 * its.bow * smoothstep(-.2, 1., side)), ink.a);
  if (its.burnt > 0.) {
    let x = in.at.x; let ragged = .055 * sin(x * 9. + its.burnt * 7.) + .035 * sin(x * 23. - its.burnt * 11.) + .02 * sin(x * 51.);
    let left_ = 1.10 - 1.25 * its.burnt + ragged - v;
    let ember = smoothstep(.075, .01, left_) * smoothstep(-.03, .0, left_);
    ink = vec4f(ink.rgb * mix(.16, 1., smoothstep(.03, .24, left_)) + ink.a * ember * vec3f(1., .52, .13), ink.a) * smoothstep(-.02, .01, left_);
  }
  if (its.sunk > 0.) {
    // Its foot goes over into the water, which bends round it, and a thin line of light lies there.
    let above = in.high - (its.sunk - .5) * ${float(88)} - 21. * side * side + 7.;
    ink = mix(ink * vec4f(.35, .7, .7, .8) * smoothstep(-20., -2., above), ink, smoothstep(-1.5, 1.5, above));
    ink += vec4f(.62, .82, .78, .7) * ink.a * .34 * smoothstep(2.6, 0., abs(above));
  }
  let faces = select(smoothstep(.35, .95, in.at.y), smoothstep(.75, .15, in.at.y), its.glow < 0.);
  ink = vec4f(ink.rgb * (1. + abs(its.glow) * faces) + ink.a * abs(its.glow) * faces * vec3f(.62, .30, .08), ink.a);
  return vec4f(ink.rgb * mix(vec3f(1.), ${SHADE}, its.shade), ink.a) * its.opacity;
}`;

/** The berry is round, so its light stays where it is while the dent of its stalk goes round. */
const FRUIT = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = (in.at * 2. - 1.) * ${float(BERRY.room)}; let r = length(p);
  let soft = 1.5 * fwidth(p.x);
  let cover = 1. - smoothstep(1. - soft, 1. + soft, r);
  if (cover <= 0.) { return vec4f(0.); }
  let n = vec3f(p, sqrt(max(0., 1. - r * r)));
  let sun = clamp(dot(n, normalize(vec3f(-.5, .62, .6))), 0., 1.);
  var c = mix(vec3f(.30, .03, .05), vec3f(.86, .10, .09), smoothstep(.0, .75, sun));
  c = mix(c, vec3f(1., .40, .22), .55 * smoothstep(.68, .98, sun));
  let dent = vec2f(sin(its.roll), cos(its.roll)) * .66;
  let d = length((p - dent) / vec2f(.26, .22));
  c = mix(c, vec3f(.20, .05, .03), .85 * smoothstep(1.1, .5, d));
  c += vec3f(1., .93, .82) * .85 * smoothstep(.26, .10, length((p - vec2f(-.36, .44)) * vec2f(1., 1.3)));
  if (its.deep <= 0.) { return vec4f(c, 1.) * cover * its.opacity; }
  // It lies in the water up to a line that bends round it and rises until nothing of it is left. Below that it only shines through.
  let line = mix(-.35, 1.2, smoothstep(.0, .92, its.deep)) - .22 * sqrt(max(0., 1. - p.x * p.x));
  let above = smoothstep(line - soft, line + soft, p.y);
  let under = vec4f(mix(c, vec3f(.05, .30, .29), .62), 1.) * .55 * (1. - its.deep);
  let rim = .5 * smoothstep(3. * soft, 0., abs(p.y - line)) * (1. - its.deep);
  return (mix(under, vec4f(c, 1.), above) + vec4f(.62, .82, .78, .7) * rim) * cover * its.opacity;
}`;

/**
 * Dust that bursts out from under the rim of the stone, in painted puffs. Every one of them shoots out along its way, slows down and swells. Meanwhile one drawing gives way
 * to the next: first a full billow or a low roll, then an airy one, and in the end only a veil that drifts off with the breeze. A stone that is set down hardly stirs any.
 */
const DUST = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) looks: vec4f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) goes: vec4f, @location(2) puff: vec4f) -> Between {
  let t = its.age - puff.w; let hard = its.hard;
  let burst = 1. - exp(-9. * max(0., t)); let rolls = 1. - exp(-1.9 * max(0., t));
  let at = goes.xy + goes.zw * (.35 + .65 * hard) * (.70 * burst + .34 * rolls) + vec2f(.45 * t * t, .22 * t);
  let size = puff.x * (.45 + .55 * hard) * (.36 + .46 * burst + .36 * rolls);
  let q = vec2f(corner.x - .5, ${float(DUST_SHEET.ground)} - corner.y) * vec2f(1., ${float(DUST_SHEET.cell[1] / DUST_SHEET.cell[0])}) * size;
  // The rolls to the left are the first two of their row and those to the right the others, so either only changes with its neighbour.
  let column = select((puff.z + its.other) % 4., floor(puff.z * .5) * 2. + (puff.z + its.other) % 2., puff.y == 1.);
  let shown = step(0., t) * step(t, its.lasts);
  return Between(clip(its.foot + (at + q * shown) * its.large * frame.scale), corner, vec4f(t / its.lasts, puff.y, column, puff.z));
}`;

const PUFF = `
const GRID = ${vector(...DUST_SHEET.grid)};
fn puff(at: vec2f, row: f32, column: f32) -> vec4f { return textureSample(picture, clamped, (vec2f(column, row) + clamp(at, vec2f(.01), vec2f(.99))) / GRID); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let age = in.looks.x; let own = in.looks.z;
  let full = puff(in.at, in.looks.y, own); let airy = puff(in.at, 2., own); let veil = puff(in.at, 3., own);
  let slows = smoothstep(.03, .26, age); let tears = smoothstep(.36, .78, age);
  let c = mix(mix(full, airy, slows), veil, tears) * vec4f(its.tint, 1.);
  return c * smoothstep(.0, .03, age + .012) * smoothstep(1., .72, age) * smoothstep(.02, .5, its.hard) * its.opacity;
}`;

/** Wet crumbs of soil: some fall out from under the stone as that goes up or is stopped in the air, and some fly as the root breaks through. */
const CRUMBS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) own: vec2f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let t = its.age - select(.5 * seed.w * seed.w, 0., its.thrown > 0.);
  let side = seed.x * 2. - 1.;
  var at = vec2f(side * 2.1, 0.); var ground = -(.25 + 1. * seed.y) * sqrt(max(0., 1. - side * side));
  if (its.thrown > 0.) {
    let speed = its.hard * (7. + 11. * seed.y);
    at = vec2f(side * (.7 + 4.4 * its.hard * t), speed * t - 34. * t * t);
    ground = ground * .7 - .2;
  } else {
    // It leaves the stone on its way up, and soon falls behind it.
    let high = its.high * clamp(1.6 * seed.w * seed.w + .1, 0., 1.);
    at.y = high - 26. * t * t;
  }
  // Soil that has come down on soil is not seen any more.
  let lies = smoothstep(0., -.35, at.y);
  at.y = max(at.y, 0.) + ground;
  let shown = step(0., t) * step(t, 1.) * step(seed.z, .35 + .65 * its.hard);
  let size = (.07 + .17 * seed.z * seed.z) * (1. - lies) * frame.scale * shown;
  let turn = seed.w * 6.283 + (seed.x - .5) * 9. * t; let q = (corner * 2. - 1.) * vec2f(1., -1.) * size;
  return Between(clip(its.foot + at * frame.scale + vec2f(q.x * cos(turn) - q.y * sin(turn), q.x * sin(turn) + q.y * cos(turn))), corner, vec2f(floor(seed.y * 1.999), floor(fract(seed.w * 7.3) * 2.999)));
}`;

const CLOD = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  return textureSample(picture, clamped, (its.cell.xy + (in.own + clamp(in.at, vec2f(.02), vec2f(.98))) * its.cell.zw) / its.sheet) * its.opacity;
}`;

/**
 * The charm goes off, once. For a moment it glows white and gold under the stone. Then strokes of a wet brush burst out from there, and a ring with the eight trigrams opens
 * round it, gold at first and then vermilion, until its brush runs dry. It is paint and no light, so it keeps its colour over the water. Measured in map units.
 */
const FLARE = `
${OVER}
const BARS = array<u32, 8>(7u, 3u, 5u, 1u, 0u, 4u, 2u, 6u);
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = (in.at - vec2f(.5)) * ${vector(...FLARE_SIZE)};
  let pressed = smoothstep(${float(-BURSTS)}, 0., its.age); let t = max(0., its.age);
  let q = vec2f(p.x, p.y * 2.05); let r = length(q); let a = atan2(q.y, q.x) / 6.283185;
  let paper = textureSampleLevel(grainMap, tiled, vec2f(a * 3., r * .06 - t * .2), 1.).rg - .5;
  let hairs = textureSampleLevel(grainMap, tiled, vec2f(a * 2., r * .55), 1.).b;
  let open = 1. - exp(-6.2 * t); let gone = smoothstep(.66, .20, t);
  // One pressed brush stroke all round. It begins broad and wet, and its end is dry.
  let rim = .6 + 6.7 * open; let turn = fract(a + .37 + .1 * open);
  let wide = (.07 + .15 * (1. - open)) * (1. + 1.4 * paper.x) * (.5 + .8 * smoothstep(0., .35, turn));
  let brush = smoothstep(1.2, .75, abs(r - rim - .5 * paper.y) / wide) * smoothstep(.30, .55, hairs + 1.05 - .55 * open - .45 * smoothstep(.55, 1., turn)) * smoothstep(0., .03, t);
  // The trigrams stand inside it and turn a little as it opens.
  let k = a * 8. + .5 + .35 * open; let sign_ = u32(wrapped(floor(k), 8.)); let u = (fract(k) - .5) * .785398 * r;
  var bars = 0.;
  for (var i = 0; i < 3; i++) {
    let off = r - rim * .60 - f32(i - 1) * .34 * (.4 + .6 * open);
    let split = select(smoothstep(.07, .13, abs(u)), 1., (BARS[sign_] & (1u << u32(i))) != 0u);
    bars += smoothstep(.115, .06, abs(off)) * smoothstep(.72, .62, abs(u)) * split;
  }
  bars *= smoothstep(.05, .14, t) * smoothstep(.52, .26, t);
  // Strokes shoot out before it, each of its own length and a little bent, thick at its head and dry behind, and are gone at once.
  let spoke = (a + .010 * (r - 3.) * sin(floor(a * 13.) * 2.1)) * 13. + .2; let which = floor(spoke); let own = fract(sin(which * 12.9) * 43758.5);
  let flies = 1. - exp(-(13. + 7. * own) * t); let head = .7 + (4.6 + 5.6 * own) * flies; let along = (head - r) / (.7 + 2.9 * (1. - flies) + 1.6 * own);
  let across = abs(fract(spoke) - .3 - .4 * own) * r * .483;
  let strokes = smoothstep(0., .12, along) * smoothstep(1., .3, along) * smoothstep(1., .55, across / (.02 + (.06 + .09 * own) * (1. - along))) * smoothstep(.20, .08, t) * smoothstep(0., .02, t);
  // White in the middle and gold around that, with a torn edge.
  let core = length(p * vec2f(1., 1.3)) / ((.40 + .75 * pressed + 1.5 * open) * (1. + 1.1 * paper.x + .5 * (hairs - .5)));
  let heart = smoothstep(1.08, .82, core) * pressed * smoothstep(.13, .03, t);
  let halo = .42 * exp(-dot(p, p) * .16) * pressed * exp(-9. * t);
  let gold = vec3f(1., .76, .34); let red = vec3f(.90, .27, .10); let white = vec3f(1., .96, .82);
  let line = mix(gold, red, smoothstep(.06, .40, t + .12 * paper.x));
  var ink = vec4f(gold, 1.) * halo;
  ink = over(vec4f(line, 1.) * clamp(max(brush, .9 * bars) * gone, 0., 1.), ink);
  ink = over(vec4f(mix(gold, white, .8), 1.) * clamp(strokes, 0., 1.), ink);
  ink = over(vec4f(mix(white, gold, smoothstep(.45, 1., core)), 1.) * clamp(heart, 0., 1.), ink);
  return ink * its.opacity;
}`;

export const STAGES = {
  shore: [RECTANGLE, SHORE], root: [ROOT, SKIN], rootLeaves: [BLADE, VEINS], thing: [THING, SOLID], fruit: [RECTANGLE, FRUIT], rootDust: [DUST, PUFF],
  clods: [CRUMBS, CLOD], charmFlare: [RECTANGLE, FLARE],
} satisfies Stages;
