import { SHEETS } from '../../art/films';
import { KUN_SHEET, RISE, SEAS, TILT, WATER_EDGE, WATER_GROUND, WATER_REACH } from '../../art/kun';
import { SITES } from '../../art/sites';
import { BREACH, GRAVITY, SHOULDER, SOUND, SPINE, WESTWARD } from '../../life/kun';
import { KUN_PARTS } from '../contract';
import { readsOf } from './films';
import { constants, float, GEOGRAPHY, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

/** Where the open sea is. The small stacks off the capes count as land. */
const COAST = `
${GEOGRAPHY}
fn offRock(ground: vec2f) -> f32 {
  let at = vec2f(ground.x - WORLD.x, WORLD.y - ground.y) / WORLD.z;
  return apart(sea, at, 0.).r;
}
fn afloat(ground: vec2f) -> f32 { return smoothstep(.165, .253, offRock(ground)); }
fn aboveWater(ground: vec2f) -> f32 {
  let sky = smoothstep(5140., 5470., distance(ground, MIDDLE));
  return mix(afloat(ground), 1., sky);
}
`;

/** A broken glint passes from the brow to the flukes as the fish crosses the light above the snow. */
const [lightX, lightY] = SITES.tianyuan.view;
const REFLECTION = `
const WELL = vec2f(${float(lightX)}, ${float(lightY)});
fn reflected(at: vec2f) -> f32 {
  let distance_ = (at - WELL) / vec2f(873., 663.);
  return exp(-dot(distance_, distance_));
}
`;

/** The water and the fin that throws it use the same position on the same joint, even after the fish has moved on. */
const SHAPE = `
${constants(KUN_PARTS)}
const PI = 3.14159265;
const LINKS = ${SPINE - 1}.;
fn radius(s: f32) -> f32 {
  let brow = clamp(1. - s / .311, 0., 1.);
  return .155 * sqrt(1. - brow * brow) * (1. - .789 * smoothstep(.35, .891, s)) * (1. - smoothstep(.843, .984, s));
}
fn basisOf(bone: vec4f, roll: f32) -> mat3x3f {
  let forward = vec3f(cos(bone.z), -sin(bone.z), 0.);
  let axis = forward * cos(bone.w) + vec3f(0., 0., sin(bone.w));
  let vertical = vec3f(-forward.y, forward.x, 0.);
  let near = cross(axis, vertical);
  let up = vertical * cos(roll) + near * sin(roll);
  let side = near * cos(roll) - vertical * sin(roll);
  return mat3x3f(axis, up, side);
}
fn finFold(point: vec2f) -> f32 { return point.y - .236 - .434 * point.x; }
fn wing(part: f32, corner: vec2f, t: f32, turns: vec4f) -> vec3f {
  let u = corner.x; let roll = turns.x;
  let draped = sin(5.2 * u - 2.6 * t);
  let span = u * select(.448, .51, part == NEAR_FIN);
  let sweep = .064 + .80 * turns.y + .105 * part + .10 * sin(3.4 * u - 1.9 * t);
  let tilt = .88 - .48 * roll - .31 * turns.z + .14 * draped;
  let fold = finFold(corner) * .255;
  let wide = span * sin(sweep) + fold * cos(sweep);
  return vec3f(span * cos(sweep) - fold * sin(sweep), -.021 - part * wide * sin(tilt) + .037 * draped * u,
    part * (.114 + wide * cos(tilt)));
}
struct Leaf { offset: vec3f, bend: f32, across: f32, high: f32, stock: f32 }
fn fluke(fin: vec2f, t: f32, turns: vec4f) -> Leaf {
  let roll = turns.x;
  let reach = 1. - fin.y;
  let stock = .866 + .437 * reach;
  let across = (fin.x - .473) * .635 * mix(.48, 1., smoothstep(.08, .48, reach));
  let bend = roll + 1.01 + .43 * turns.w + .15 * sin(3.4 * reach - 2.3 * t);
  let high = reach * reach * (.087 * sin(2.8 * t - reach * 2.4) - .085 * abs(across));
  let offset = vec3f(max(0., stock - 1.), high + sin(bend) * across, across * cos(bend));
  return Leaf(offset, bend, across, high, stock);
}
`;

/**
 * The fish is seen from the south. The spine runs from the nose to the base of the flukes.
 * Each section is an ellipse in the plane normal to the spine. Roll turns that plane's two axes
 * towards the reader, exposing the pale underside on the way up and the scales on the way down.
 */
const KUN = `
${REFLECTION}
${COAST}
const TILT = ${float(TILT)};
const UP = ${float(RISE)};
struct Between {
  @builtin(position) position: vec4f, @location(0) uv: vec2f, @location(1) normal: vec3f,
  @location(2) above: f32, @location(3) local: vec2f, @location(4) @interpolate(flat) part: f32,
  @location(5) surface: vec2f,
}
${SHAPE}
/** The size of the sheet with its skin, and where each part lies on that: its corner and its size. */
const ATLAS = ${vector(KUN_SHEET.width, KUN_SHEET.height)};
const TRUNK_SKIN = ${vector(...KUN_SHEET.trunk)}; const FIN_SKIN = ${vector(...KUN_SHEET.fin)}; const FLUKES_SKIN = ${vector(...KUN_SHEET.flukes)}; const CREST_SKIN = ${vector(...KUN_SHEET.crest)};
fn joint(at: f32) -> vec4f {
  let t = clamp(at, 0., 1.) * LINKS;
  let i = min(i32(t), ${SPINE - 2});
  return mix(its.spine[i], its.spine[i + 1], t - f32(i));
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) part: f32) -> Between {
  let u = corner.x; let v = corner.y;
  let t = its.since;
  let draped = sin(5.2 * u - 2.6 * t);
  var at = .5 * (1. - cos(u * PI));
  var offset = vec3f(0.); var uv = vec2f(0.);
  var normal = vec3f(0., .36, .94);
  let roll = its.turns.x;
  if (part == TRUNK) {
    let a = (v * 2. - 1.) * PI;
    let r = radius(at);
    offset = vec3f(0., r * cos(a) - .023 * (1. - smoothstep(0., .28, at)), r * sin(a) * .92);
    normal = normalize(vec3f((radius(at - .003) - radius(at + .003)) / .006, cos(a), sin(a) / .92));
    let latitude = abs(v * 2. - 1.);
    let cap = .095 * smoothstep(.39, .56, at) * (1. - smoothstep(.0, .26, latitude));
    uv = TRUNK_SKIN.xy + TRUNK_SKIN.zw * vec2f(at, latitude + cap);
  } else if (abs(part) == NEAR_FIN) {
    // The near and far pectorals beat at the shoulder. The tips yield to the air after the leading edge.
    at = ${float(SHOULDER / (SPINE - 1))};
    offset = wing(part, corner, t, its.turns);
    let fold = finFold(corner);
    normal = normalize(vec3f(-.16 - fold * .51, .37 + .24 * draped + .115 * roll - .71 * fold, part * (.48 + v)));
    uv = FIN_SKIN.xy + corner * FIN_SKIN.zw;
  } else if (part == FLUKES || part >= LOWER_RAY) {
    // The flukes twist about the last joint, the two leaves lagging their narrow root.
    let tip = select(vec2f(.048, .14), vec2f(.965, .08), part == UPPER_RAY);
    let fin = select(corner, tip, part >= LOWER_RAY);
    let leaf = fluke(fin, t, its.turns);
    at = min(1., leaf.stock);
    offset = leaf.offset;
    let bend = leaf.bend;
    if (part >= LOWER_RAY) {
      let way = select(-1., 1., part == UPPER_RAY);
      let curl = way * (.084 * (1. - exp(-5. * u)) + .051 * u * sin(5. * u - 2.4 * t + way));
      offset += vec3f(u * (.186 + .039 * way), curl * sin(bend), curl * cos(bend));
    }
    normal = normalize(vec3f(-leaf.high * 3. + .13, cos(bend) - leaf.across * 1.65, .32 + sin(bend) * .5));
    uv = FLUKES_SKIN.xy + corner * FLUKES_SKIN.zw;
  } else if (part == CREST) {
    at = .254 + u * .615;
    let height = (.814 - v) * .166;
    offset = vec3f(0., radius(at) + height, height * (.068 + .13 * draped));
    normal = normalize(vec3f(-.31, .45 + .21 * draped + height * 3., .82));
    uv = CREST_SKIN.xy + corner * CREST_SKIN.zw;
  } else {
    // Two silver barbels. Their roots follow the lower lip and their ends trail behind the travelling head.
    at = .027 + .493 * u;
    let long = select(1., .8, part == FAR_BARBEL);
    let aside = select(1., -1., part == FAR_BARBEL);
    let flow = 1. - exp(-4.1 * u);
    offset = vec3f((long - 1.) * .493 * u, -.056 - .202 * flow + .032 * sin(7.2 * u - 2.4 * t + aside) * u,
      aside * (.046 + .103 * flow + .034 * u * draped));
  }
  let bone = joint(at);
  let basis = basisOf(bone, roll);
  let turned = basis * offset;
  let projection = bone.xy + turned.xy;
  let vertical = vec2f(sin(bone.z), cos(bone.z));
  var pixel = its.origin + projection * its.span;
  if (part >= NEAR_BARBEL) { pixel += vertical * (v - .5) * max(3. * frame.ratio, its.span * .009); }
  let depth = turned.z / UP;
  let rest = its.surface - TILT * depth;
  // The front of a round section comes through the water closer to the viewer than its far side.
  return Between(clip(pixel), uv / ATLAS, basis * normal, projection.y - rest, corner, part, (pixel - its.origin) / its.span);
}
`;

/** Raking light from above, glints of gold in the scales, reflected light under the jaw and the submerged part of a crossing. */
const SKIN = `
// Light from the sky breaks into short silver strokes on a moving film. The same ridges still catch light
// after the water drains. Orient the slope north on both APIs, which count rows in opposite directions.
fn slope(h: f32, north: f32) -> vec2f {
  return vec2f(dpdx(h), dpdy(h) * sign(dpdy(north))) * min(3., its.span / 590.);
}
// A lens of water has a dark core, a sliver of the white sky and a shorter reflection of the sea.
fn beads(uv: vec2f, wet: f32) -> vec2f {
  let q = uv * vec2f(48., 51.);
  let seed = textureSampleLevel(grainMap, tiled, floor(q) * vec2f(.337, .271), 0.);
  let radius = .056 + .139 * seed.b * seed.b;
  let at = (fract(q) - .5 + .48 * (seed.rg - .5)) * vec2f(.87, 1.11);
  let lens = at / radius;
  let d = length(lens);
  let fade = 1. - smoothstep(.54, 1.04, d);
  let light = 1.23 * exp(-11. * dot(lens + vec2f(.32, .26), lens + vec2f(.32, .26)));
  let caustic = smoothstep(.21, .84, lens.y) * (1. - smoothstep(.67, 1.2, d));
  let many = smoothstep(.53, .81, seed.a) * wet * smoothstep(.28, 1.52, radius * its.span / 59.);
  return vec2f(fade, light + .56 * caustic + .21 * fade) * many;
}
fn wetSkin(in: Between, ink: vec4f) -> vec3f {
  let t = its.since;
  let trunk = in.part == TRUNK;
  let n = normalize(in.normal);
  let v = vec3f(n.xy, abs(n.z));
  let uv = in.uv;
  var along = (uv.x * ATLAS.x - TRUNK_SKIN.x) / TRUNK_SKIN.z;
  if (in.part == FLUKES) { along = .87 + .42 * (1. - in.local.y); }
  if (in.part == CREST) { along = .25 + .61 * in.local.x; }
  if (abs(in.part) == NEAR_FIN) { along = .32 + .34 * in.local.x; }
  let clearAt = 1.6 + 2.12 * along;
  let wet = 1. - .5 * smoothstep(clearAt, clearAt + 5.42, t);
  let level = max(1.66, log2(1920. / its.span) + 1.47);
  let soft = textureSampleLevel(picture, clamped, uv, level);
  let lightEdge = ink.g - soft.g;
  // Central differences on the painting keep the small bevels stable as a scale crosses a pixel.
  let dx = dpdx(uv) * clamp(its.span / 1010., .75, 2.4);
  let dy = dpdy(uv) * sign(dpdy(in.surface.y)) * clamp(its.span / 1010., .75, 2.4);
  let relief = vec2f(textureSampleLevel(picture, clamped, uv + dx, level - 1.).g - textureSampleLevel(picture, clamped, uv - dx, level - 1.).g,
    textureSampleLevel(picture, clamped, uv + dy, level - 1.).g - textureSampleLevel(picture, clamped, uv - dy, level - 1.).g);
  // Runnels stretch towards the tail in the slipstream. Larger beads travel more slowly in the grooves.
  var flow = uv * vec2f(1., 1.14);
  if (trunk) { flow.y = (uv.y - .22) * (1. - .68 * smoothstep(.42, .91, uv.x)); }
  if (abs(in.part) == NEAR_FIN) { flow.y -= .51 * uv.x; }
  if (in.part == CREST) { flow.y += .19 * uv.x; }
  if (in.part == FLUKES) { flow = vec2f(-uv.y, abs(uv.x - .705) + .5 * uv.y); }
  let grain = textureSample(grainMap, tiled, flow * vec2f(2.8, 6.)).rg - .5;
  let stream = flow + grain * vec2f(.017, .006) - vec2f(.104, .015) * t;
  let wash = textureSample(grainMap, tiled, stream * vec2f(4., 22.)) - .5;
  let film = textureSample(grainMap, tiled, stream * vec2f(14., 48.) - vec2f(.38, .04) * t) - .5;
  let rivulet = smoothstep(.08, .41, wash.g + .45 * grain.x + .32 * film.a);
  let resolved = 1. - smoothstep(.002, .007, length(fwidth(flow)));
  let run = beads(flow + grain * .015 - vec2f(.0117, .0048) * t, wet * resolved);
  let edgeOfFilm = wash.r + .31 * film.g + .17 * wash.a;
  let blur = max(.093, fwidth(edgeOfFilm));
  let stroke = (1. - smoothstep(.0, blur, abs(edgeOfFilm))) * (.093 / blur) * resolved;
  let wave = slope(rivulet + film.r * .24, in.surface.y);
  let damp = wet * (.56 + .44 * rivulet);
  let bump = relief * 1.38 + wave * .14 * damp + (.075 * grain.rg + .133 * film.rg) * damp;
  let micro = normalize(v + vec3f(-clamp(bump, vec2f(-.39), vec2f(.39)), 0.));
  let skylight = vec3f(.57, .82, 1.);
  let silver = vec3f(.83, .96, 1.);
  let sea = vec3f(.14, .63, .79);
  let moon = max(0., dot(v, vec3f(-.53, .70, .47)));
  let edge = 1. - smoothstep(.01, .63, v.z);
  let blade = max(0., dot(micro, normalize(vec3f(-.46, .66, .61))));
  let pearl = pow(blade, 32.);
  let sheen = reflect(vec3f(0., 0., -1.), micro);
  let sky = sheen.y - .16 * sheen.x + grain.y * .17;
  let reflection = exp(-abs(sky - .81) * 10.) + .58 * exp(-abs(sky - .69) * 41.);
  let bounce = max(0., -micro.y) * (.55 + .49 * wash.g);
  let bright = clamp(1. + lightEdge * 2.7, .53, 1.55);
  let flake = smoothstep(.018, .164, lightEdge) + smoothstep(.49, .82, ink.g) * .21;
  let gloss = (.081 + .292 * damp) * (.69 + .33 * wash.r + .56 * film.b);
  let lake = max(0., dot(micro, normalize(vec3f(-.21 + .18 * sin(t - 4.), .47, .854))));
  let coat = (.186 * pow(lake, 50.) + .26 * pow(lake, 262.)) * (.73 + .94 * grain.g + .47 * wash.a + .4 * film.b);
  let lamp = gloss * (reflection + pearl) + damp * (.23 * pow(blade, 210.) + .089 * rivulet * rivulet + select(.148, .344, trunk) * stroke * rivulet);
  let gold = smoothstep(-.008, .107, ink.r - ink.b) * smoothstep(.12, .35, ink.r);
  let glint = exp(-pow(abs(along - .263 * (t - 2.7)) * 5.2, 2.));
  let spark = gold * (.17 + .58 * glint + .31 * (film.g + .5));
  let scale = .67 + .45 * moon + .12 * min(1., abs(v.y));
  var colour = max(vec3f(0.), ink.rgb + .165 * (ink.rgb - soft.rgb)) * scale * vec3f(.77, .946, 1.055);
  colour *= 1. - .258 * damp - .58 * run.x;
  colour += ink.a * (skylight * edge * (.05 + .19 * moon) + sea * (.104 * bounce + .14 * bounce * edge));
  let light = (lamp + coat * wet) * bright + flake * (.094 + .107 * damp) * (.65 + .59 * moon);
  colour += ink.a * (mix(skylight, silver, max(pearl, .52 * lake)) * light * (1. - .96 * gold) + silver * run.y * .81);
  colour = mix(colour, colour * vec3f(1.06, .911, .63), gold) + ink.a * vec3f(1., .68, .29) * spark;
  if (trunk) {
    let root = (uv - vec2f(.334, .212)) / vec2f(.087, .055);
    colour *= 1. - .45 * exp(-dot(root, root));
  } else {
    var held = smoothstep(.02, .57, in.local.x);
    if (in.part == FLUKES) { held = 1. - smoothstep(.18, .89, in.local.y); }
    if (in.part == CREST) { held = 1. - smoothstep(.39, .91, in.local.y); }
    colour *= mix(.47, .98, held) * select(1., .65, in.part == FAR_FIN);
    let rim = max(0., ink.a - textureSampleLevel(picture, clamped, uv, min(level + 1., 4.)).a);
    colour += rim * skylight * (.16 + .29 * held) * bright;
  }
  // Light through the web of a fin is strongest at its thin edges. The back catches it only on the crests.
  let place = frame.camera.xy + (its.origin + in.surface * its.span - .5 * frame.pixels) * frame.camera.z;
  let towards = normalize(vec3f(WELL - place + vec2f(0., 213.), 202.));
  let arc = reflected(place);
  let shine = max(0., dot(micro, towards));
  let amber = vec3f(1., .767, .473);
  let flush = edge * max(0., micro.y) * (.13 + .63 * shine) + .44 * pow(shine, 18.);
  let sparkle = flake * (.31 + .68 * shine) + .87 * gold + run.y;
  let brightSky = (.064 * ink.g + ink.a * (flush + sparkle)) * arc;
  colour += amber * brightSky;
  // A film slides back off each part at a different time. Foam clings to the grooves longest.
  let age = t - clearAt;
  if (age < 2.05) {
    let retreat = age - .24 * wash.r - .32 * grain.g - .29 * rivulet - .12 * flake;
    let tide = smoothstep(-.46, .19, age) * (1. - smoothstep(-.14, 1.06, retreat));
    let fizz = textureSample(grainMap, tiled, stream * vec2f(33., 66.) + .16 * wash.br - vec2f(.61, .33) * t) - .5;
    let bubbles = smoothstep(.26, .65, .73 * film.g + fizz.a + .26 * wash.a);
    let spill = smoothstep(.155, .49, wash.g + .4 * film.a + .35 * fizz.g);
    let line = exp(-abs(retreat - .12) * 9.3) * (.1 + .83 * bubbles + .29 * spill);
    let glaze = tide * (.028 + .133 * spill + .095 * bubbles);
    let cold = vec3f(.38, .73, .94) * glaze + silver * (.32 * line + .107 * spill * bubbles * tide);
    let cheek = select(1., .22 + .78 * smoothstep(.015, .083, length((uv - vec2f(.167, .182)) * vec2f(.75, 1.))), trunk);
    colour = colour * (1. - .113 * tide) + ink.a * cold * (1. - .62 * gold) * cheek;
  }
  let hot = max(colour.r, max(colour.g, colour.b));
  return colour / (1. + .79 * max(0., hot - .83));
}
@fragment fn fragment(in: Between, @builtin(front_facing) back: bool) -> @location(0) vec4f {
  if (in.part == TRUNK && back) { discard; }
  let t = its.since;
  // Of what lies below the calm sea the first upward stroke can be seen. It sinks out of sight while the water opens round the head. Then the Kun ends a little above the sea, behind the waves, and as soon as
  // these have parted somewhat below, where the near ones hide the rest. When it goes down it ends where it meets the sea until the crown round it has opened.
  let torn = smoothstep(1.55, 1.9, t); let open = smoothstep(2.75, 2.95, t);
  let sinks = smoothstep(8., 9., t) * (1. - smoothstep(10., 10.5, t));
  let east = frame.camera.x + (its.origin.x + in.surface.x * its.span - .5 * frame.pixels.x) * frame.camera.z;
  let bare = .075 * open * (1. - smoothstep(8., 9., t)) * (1. - smoothstep(200., 340., abs(east - ${float(BREACH[0])})));
  let above = in.above + bare;
  let wall = select(-.51, .055 * smoothstep(1.95, 2.3, t), torn >= 1.);
  if (above < mix(wall, -.1 * (1. - sinks), open)) { discard; }
  let drowns = select(1. - torn * (1. - smoothstep(-.03, 0., above)), 1., torn >= 1.);
  let p = in.local;
  let frost = vec3f(.52, .83, 1.);
  let sun = vec3f(1., .685, .263);
  let wind = textureSample(grainMap, tiled, in.surface * vec2f(3.2, 14.) - vec2f(.095, .33) * t) - .5;
  let curl = textureSample(grainMap, tiled, in.surface * vec2f(17., 38.) + vec2f(.13, -.44) * t) - .5;
  let height = above + .043 * wind.r + .024 * curl.b;
  let over = smoothstep(-.024, .024, height);
  let uv = in.uv + (.009 * wind.rb + .002 * curl.ga) * (1. - over);
  var ink = textureSampleBias(picture, clamped, uv, -.51);
  var paint = vec3f(0.);
  if (in.part >= NEAR_BARBEL) {
    let wide = (.39 - .21 * p.x) * (1. - smoothstep(.62, 1., p.x));
    ink.a = (1. - smoothstep(.035, max(.04, wide), abs(p.y - .5))) * (1. - smoothstep(.44, 1., p.x)) * select(.86, .52, in.part >= LOWER_RAY);
    let light = smoothstep(.16, .89, sin(p.x * 14. - t * 2.2));
    paint = mix(frost * .77, vec3f(1., .96, .76), .23 + .68 * light) * ink.a;
  } else {
    paint = wetSkin(in, ink);
    if (in.part == TRUNK) {
      let eye = (in.uv * ATLAS - vec2f(342., 280.)) / vec2f(1., .63);
      let d = dot(eye, eye);
      let iris = smoothstep(.12, .36, ink.r - ink.b);
      let pupil = exp(-.16 * (eye.x + .93) * (eye.x + .93) - .044 * (eye.y + 2.) * (eye.y + 2.));
      paint = paint * (1. - .75 * pupil) + sun * (.26 * exp(-d / 1800.) + .87 * iris * exp(-d / 460.) * (1. - pupil));
      let stock = 1. - smoothstep(.863, .931, in.uv.x);
      paint *= stock;
      ink.a *= stock;
    } else if (in.part == CREST) {
      let root = 1. - smoothstep(.53 + .16 * smoothstep(.06, .78, its.turns.x), .851, p.y);
      paint *= root;
      ink.a *= root;
    } else if (abs(in.part) == NEAR_FIN) {
      let seam = smoothstep(.018, .129, p.x + .077 * (p.y - .23));
      paint *= seam;
      ink.a *= seam;
    }
  }
  // The first stroke is still several fathoms deep. Light scatters into the water before the forehead itself comes through.
  let deep = smoothstep(.33, 1.37, t) * (1. - smoothstep(1.55, 2.58, t));
  let below = smoothstep(-.42, -.038, height + .07 * wind.b) * deep;
  let clear = max(.33 * below, smoothstep(-.064, .018, height) * (.37 + .63 * over));
  let filtered = paint * vec3f(.086, .32, .48) + ink.a * frost * .084 * (.83 + wind.g);
  return vec4f(mix(filtered, paint, over), ink.a) * clear * drowns;
}
`;

/** Below the water almost nothing reaches the eye. When the Kun leaps, the wake stays on the sea as the spray falls back. */
const TIDE = `
${COAST}
fn bloom(q: vec2f) -> f32 { return exp(-dot(q, q)); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let uv = in.at; let t = its.age; let time = frame.time * frame.alive;
  let air = textureSample(grainMap, tiled, uv * vec2f(2., 4.) + vec2f(-.029, .021) * time) - .5;
  let ice = vec3f(.62, .84, .98);
  let edge = min(uv, 1. - uv);
  let fades = smoothstep(0., .058, min(edge.x, edge.y));
  let spot = frame.camera.xy + (its.area.xy + uv * its.area.zw - .5 * frame.pixels) * frame.camera.z;
  let water = fades * afloat(spot);
  if (its.shade > 0.) {
    let shade = textureSample(picture, clamped, uv + air.rg * .042).r;
    return vec4f(.012, .044, .083, 1.) * shade * its.amount * water;
  }
  let lace = textureSample(grainMap, tiled, uv * vec2f(6., 22.) + vec2f(-.08, .05) * time) - .5;
  let rises = smoothstep(.0, 1.18, t) * (1. - smoothstep(2., 3., t));
  let show = (1. - smoothstep(1., 1.92, t)) + smoothstep(12.5, 14.5, t);
  let sense = max(its.amount, smoothstep(0., .2, t)) * (1. - smoothstep(.38, 1.52, t));
  let here = uv + (air.rg * .014 + lace.ba * .004) * vec2f(1., .5) + vec2f(0., .024 * rises);
  let deep = textureSample(picture, clamped, here).rg;
  let glimmer = smoothstep(.084, .39, air.b + lace.r * .53);
  let hidden = deep.r * (.18 + .19 * sense + .12 * air.a);
  let hint = deep.g * (.041 + .17 * glimmer + .086 * sense);
  var gaze = vec3f(0.);
  if (sense > .0) {
    let scale = max(.34, abs(its.area.z) / (${float(KUN_SHEET.width)} * frame.ratio));
    let d = (uv - vec2f(.2773, .4918) + vec2f(0., .024 * rises)) * abs(its.area.zw) / (frame.ratio * scale);
    let eye = vec2f(d.x, d.y + .21 * d.x) + air.rg * vec2f(2.5, 2.);
    let lid = eye / vec2f(21., 1.1 + 7.3 * sense);
    let open = 1. - smoothstep(.46, 1.2, lid.x * lid.x + abs(lid.y));
    let iris = open * (.80 - .72 * bloom(eye / vec2f(4.4, 6.)) + .51 * bloom((eye + vec2f(3., 2.)) / 2.6));
    let spark = iris + .25 * bloom(eye / vec2f(42., 16.)) + .126 * bloom(eye / vec2f(90., 48.));
    gaze = vec3f(1., .68, .28) * spark * sense * (.74 + .23 * lace.g + .22 * rises);
  }
  return vec4f(vec3f(.008, .035, .061) * hidden + ice * hint + gaze, hidden) * show * water;
}
`;

/** The current pose and the pose where any drop of water left the fish are independent. */
const RELEASE = `
${SHAPE}
struct Cast { source: vec2f, velocity: vec2f, seed: f32, power: f32, level: f32 }
fn shed(bone: vec4f, turns: vec4f, point: vec4f, poured: vec4f) -> Cast {
  let time = poured.x;
  let part = point.x;
  let seed = point.y * 11. + point.z * 37. + part;
  let power = 1. - smoothstep(2.8 + point.y, 6.87 + part * .53, time);
  var anchor = vec2f(0.);
  if (part == TRUNK) {
    anchor = -vec2f(sin(bone.z), cos(bone.z)) * radius(point.y) * .89;
  } else {
    let spin = basisOf(bone, turns.x);
    if (part == FLUKES) { anchor = (spin * fluke(point.yz, time, turns).offset).xy; }
    else { anchor = (spin * wing(part, point.yz, time, turns)).xy; }
  }
  let source = bone.xy + anchor * point.w;
  let water = select(${float(BREACH[1])}, ${float(SOUND[1])}, time > ${float(WESTWARD)});
  let velocity = poured.yz * vec2f(.16, .36) + vec2f(183. + 97. * sin(seed), -78. + 82. * cos(seed));
  return Cast(source, velocity, seed, power, water);
}
`;
/** The film peels off along the direction of travel, thins into threads and finally breaks up. */
const RUNOFF = `
${REFLECTION}
${RELEASE}
struct Between {
  @builtin(position) position: vec4f, @location(0) wet: vec4f, @location(1) strength: vec3f,
}
@vertex fn vertex(@location(0) bone: vec4f, @location(1) turns: vec4f, @location(2) point: vec4f, @location(3) poured: vec4f) -> Between {
  let time = poured.x;
  let age = its.since - time;
  let jet = shed(bone, turns, point, poured);
  let seed = jet.seed;
  let length_ = .53 + jet.power * .36;
  let life = clamp(age / length_, 0., 1.);
  let fall = life * length_;
  let velocity = jet.velocity;
  let gravity = vec2f(0., -${float(GRAVITY)} * fall);
  let course = normalize(velocity - poured.yz + gravity);
  let width = poured.w * (.18 + 2.67 * life) * (.84 + .14 * sin(seed * 2.7 + 5. * time));
  let at = jet.source + (velocity + .5 * gravity) * fall + vec2f(-course.y, course.x) * width;
  let clear = smoothstep(-10., 82., jet.source.y - jet.level) * smoothstep(-65., 68., at.y - jet.level);
  let grace = smoothstep(-.027, .008, age) * (1. - smoothstep(.22, 1., life));
  let strength = clear * grace * (.47 + .53 * jet.power);
  let pixel = frame.pixels * .5 + (at - frame.camera.xy) * frame.scale;
  // Interpolate distances first. Interpolating a normalised width over a widening strip kinks every filament at each triangle.
  return Between(clip(pixel), vec4f(width, life, time, seed), vec3f(strength, abs(width), reflected(at)));
}
`;
const SHEEN = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  if (in.strength.x <= .001) { discard; }
  let x = in.wet.x / max(.1, in.strength.y); let y = in.wet.y; let t = in.wet.z; let seed = in.wet.w;
  // The material coordinate is the release time. A broken strand falls with its droplets.
  let swirl = textureSample(grainMap, tiled, vec2f(seed + x * .51, t * 1.23)) - .5;
  let u = x + .066 * sin(t * 12. + seed) + .067 * swirl.r;
  let lacy = textureSample(grainMap, tiled, vec2f(u * 3.38 + seed, 9.1 * t)) - .5;
  let scatter = textureSample(grainMap, tiled, vec2f(seed * .38 + 1.73 * u, 3.7 * t) + .092 * swirl.gb) - .5;
  let lace = textureSample(grainMap, tiled, vec2f(u * 9.1, seed + 17. * t) + .26 * scatter.rb) - .5;
  let thread = .42 * swirl.a + .76 * scatter.g + .42 * lacy.b + .31 * lace.g;
  let torn = smoothstep(-.13, .31, thread + .24 - .61 * y);
  let strip = 1. - smoothstep(.014, .136, abs(scatter.b + .47 * swirl.g + .23 * lace.r));
  let sheen = (.045 + .39 * strip + .29 * smoothstep(.23, .69, lacy.r + .49 * lace.a + .58 * scatter.r)) * torn;
  let air = exp(-5. * u * u) * (.14 + .091 * swirl.g + .06 * lacy.b);
  let edge = (1. - smoothstep(.13, .88, abs(x) + .23 * swirl.g)) * in.strength.x;
  let tint = in.strength.z;
  let mist = mix(vec3f(.37, .63, .8), vec3f(.83, .79, .71), tint);
  let foamLight = mix(vec3f(.71, .86, .97), vec3f(1., .89, .7), tint);
  return (vec4f(mist, .96) * air + vec4f(foamLight, .99) * sheen) * edge * (1.09 + .71 * tint);
}
`;

/** Each point of spray is stretched along its velocity. Most drops are fine enough to see only the catchlight. */
const BEAD = `
${COAST}
${REFLECTION}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) shine: vec2f, @location(2) cloud: vec2f, @location(3) ground: vec2f }
fn hidden() -> Between { return Between(vec4f(0., 0., 0., 1.), vec2f(0.), vec2f(0.), vec2f(0.), vec2f(0.)); }
fn bead(corner: vec2f, at: vec2f, velocity: vec2f, size: f32, strength: f32, drift: f32) -> Between {
  if (strength < .002) { return hidden(); }
  let direction = normalize(velocity);
  let radius = frame.scale * size;
  let width = max(.71, radius);
  let spindrift = drift != 0.;
  let streak = select(width + frame.scale * length(velocity) * .0049, width * 1.77, spindrift);
  let p = corner * 2. - 1.;
  let offset = direction * p.y * streak + vec2f(-direction.y, direction.x) * p.x * width;
  let pixel = frame.pixels * .5 + (at - frame.camera.xy) * frame.scale + offset;
  return Between(clip(pixel), p, vec2f(strength * min(1., radius / width), smoothstep(.62, 2.64, radius)), vec2f(drift, reflected(at)), pixel);
}
`;
const DROPLETS = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let spot = frame.camera.xy + (in.ground - frame.pixels * .5) * frame.camera.z;
  let surface = aboveWater(spot);
  let offset = in.at;
  let r = dot(offset, offset);
  if (surface <= .0 || r >= 1. || in.shine.x < .002) { discard; }
  let seed = in.cloud.x;
  if (seed != 0.) {
    // An aerated parcel has an opaque core, a thin rim of reflected sky and frayed outer wisps.
    let drift = offset * vec2f(.54, .46) + seed * vec2f(8.23, 5.12);
    let curl = textureSample(grainMap, tiled, drift - vec2f(.0, .27) * its.since) - .5;
    let swirl = textureSample(grainMap, tiled, drift * 2.91 + curl.ba * .39) - .5;
    let salt = textureSample(grainMap, tiled, drift * 7.81 + .79 * curl.rg + .44 * swirl.ba) - .5;
    let tone = .53 * curl.b + .49 * swirl.g + .39 * salt.a;
    let soft = 1. - smoothstep(.0, .94, r);
    let body = clamp(.63 - .83 * r + tone, 0., 1.) * soft;
    let bright = smoothstep(-.12, .54, tone + .31 * offset.y + .26 * swirl.r);
    let light = .44 + .58 * bright;
    let hue = mix(vec3f(.087, .26, .41), vec3f(.913, .974, 1.), light);
    let alpha = body * (.67 + .79 * tone);
    return vec4f(hue, 1.) * alpha * in.shine.x * surface;
  }
  let shape = 1. - smoothstep(.21, 1., dot(in.at, in.at));
  let glint = exp(-6. * dot(in.at + vec2f(.2, .27), in.at + vec2f(.2, .27)));
  let colour = mix(vec3f(.79, .92, 1.), vec3f(.4, .59, .71) + .81 * glint, in.shine.y);
  let tint = mix(colour, vec3f(1., .86, .59) + glint, in.cloud.y);
  return vec4f(tint, .91) * in.shine.x * shape * (1. + .72 * in.cloud.y) * surface;
}
`;

/** The two sides of each row of runoff also release individual drops with slightly different inertia. */
const FLECKS = `
${BEAD}
${RELEASE}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) bone: vec4f, @location(2) turns: vec4f, @location(3) point: vec4f, @location(4) poured: vec4f) -> Between {
  let age = its.since - poured.x;
  if (age <= 0. || age > 1.5) { return hidden(); }
  let jet = shed(bone, turns, point, poured);
  if (jet.source.y < jet.level || abs(poured.w) < 1.) { return hidden(); }
  let roll = vec4f(poured.x, jet.seed, poured.w, bone.y);
  let raw = fract(roll.xzzw * vec4f(8.1443, .96371, .34129, .1071) + roll.y * .577);
  let seed = fract((raw + raw.zxwy) * (23.27 + dot(raw, raw.zwxy * 17.)));
  let life = .42 + .36 * jet.power + .73 * seed.a;
  let scatter = (seed.rg - .5) * vec2f(284., 365.) + vec2f(.64 * poured.w, 0.);
  let velocity = jet.velocity + scatter;
  let gravity = vec2f(0., -${float(GRAVITY)} * age);
  let at = jet.source + age * (velocity + .5 * gravity);
  let fade = its.airborne * smoothstep(0., .068, age) * smoothstep(0., .37, life - age) * smoothstep(-12., 44., at.y - jet.level);
  let glint = .77 + .23 * sin(11. * age + 53. * seed.x);
  if (seed.x < .16) {
    let mist = (35. + seed.y * 68.) * (.51 + age);
    return bead(corner, at, velocity + gravity - poured.yz, mist, (.14 + .14 * jet.power) * fade, seed.z + age * .04);
  }
  let size = 1.48 + 4.26 * seed.b * seed.b * seed.b;
  return bead(corner, at, velocity + gravity - poured.yz, size, (.43 + .58 * seed.g) * glint * fade, 0.);
}
`;

/**
 * The sea round the Kun, on one side of it: `layer` 0 is all of it, for the Kun is drawn over that, and 1 what is before the Kun. Its films tell for that how far each spot lies within what is before it, so that a crest is as
 * sharp against the fish as the screen is at every zoom. They tell the way to the next picture as well: for what is seen half-way, how far it moves from one to the other, and which of the two shows it where another wave hides
 * it in one of them. Each picture is carried to where its water is now, for a screen shows more of them in a second than a film has.
 */
const WATER = `
${readsOf('water')}
const WIDE = vec2f(${float(SEAS.breach[2] - SEAS.breach[0])}, ${float(SEAS.breach[3] - SEAS.breach[1])});
/** The size of the part of a sheet that holds the colours, in shares of it. */
const COLOURS = vec2f(${SHEETS.water.colour.slice(2).map(float).join(', ')});
const GROUND = vec3f(${WATER_GROUND.map((channel) => float(channel / 255)).join(', ')});
struct Water { colour: vec3f, brightest: f32, cover: f32, within: f32 }
/** How much lighter than the plain ground it is. */
fn lighter(colour: vec3f) -> f32 { let more = colour - GROUND; return max(more.r, max(more.g, more.b)); }
fn waterIn(film: texture_2d<f32>, at: vec2f) -> Water {
  let own = colourIn(film, at); let cover = coverIn(film, at); let within = (withinIn(film, at) * 2. - 1.) * ${float(WATER_EDGE)};
  // The codec softens what is finest, and so does the mean of two frames, or every other picture would be blurred. What a spot has more than its neighbours it gets once more.
  let next = 1.25 / (COLOURS * vec2f(textureDimensions(film))); let across = vec2f(next.x, -next.y);
  let a = colourIn(film, at + next); let b = colourIn(film, at - next); let c = colourIn(film, at + across); let d = colourIn(film, at - across);
  let brightest = max(lighter(own), max(max(lighter(a), lighter(b)), max(lighter(c), lighter(d))));
  return Water(own + (.5 + 1.2 * its.share * (1. - its.share)) * (own - (a + b + c + d) / 4.), brightest, cover, within);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // The way of the water to the next frame, as a share of the film.
  let way = (vec2f(eastIn(picture, in.at), southIn(picture, in.at)) * 2. - 1.) * ${float(WATER_REACH)} / WIDE;
  let first = waterIn(picture, in.at - way * its.share); let second = waterIn(home, in.at + way * (1. - its.share));
  // Where one wave passes another only one of them shows what is seen there now. Where that is not sure either, a mean of both is what a fast wave leaves in the eye.
  let apart = abs(first.colour - second.colour);
  let shown = shownIn(picture, in.at) - .5;
  let share = clamp(its.share + 4. * its.share * (1. - its.share) * shown * smoothstep(.12, .3, max(apart.r, max(apart.g, apart.b))), 0., 1.);
  let colour = clamp(mix(first.colour, second.colour, share), vec3f(0.), vec3f(1.));
  if (its.layer > .5) {
    let sharp = .6 / frame.scale;
    return vec4f(colour, 1.) * smoothstep(-sharp, sharp, mix(first.within, second.within, share));
  }
  // Foam and strokes cover by how light they are, which is told more finely than what lies within the outline of the water. At its edge foam covers as much as it still has of the light beside it, or it
  // would get a dark outline. The plain ground is taken out again where the sea of the map shows.
  let full = max(.55, mix(first.brightest, second.brightest, share));
  let cover = max(smoothstep(.5, 1., mix(first.cover, second.cover, share)), clamp(lighter(colour) / full, 0., 1.));
  return vec4f(max(colour - GROUND * (1. - cover), vec3f(0.)), cover);
}
`;

export const STAGES = {
  water: [RECTANGLE, WATER], kun: [KUN, SKIN], tide: [RECTANGLE, TIDE], runoff: [RUNOFF, SHEEN], flecks: [FLECKS, DROPLETS],
} satisfies Stages;
