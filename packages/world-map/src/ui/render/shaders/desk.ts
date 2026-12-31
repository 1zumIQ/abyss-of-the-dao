import { DESK as study } from '../../art/desk';
import { CLOUDS } from './air';
import { constants, EDGES, float, GEOGRAPHY, LEVEL, OVER, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

const { width, height, sky, dot, hand, paper, sheet, island, sea, pineWidth } = study;
const materials = `
const SIDE = ${float(width)};
fn soft(q: vec2f) -> f32 { return exp(-dot(q, q)); }
fn fromSheet(cell: vec4f, q: vec2f) -> vec4f {
  let uv = (cell.xy + q * cell.zw) / SIDE;
  let px = f32(textureDimensions(picture).x);
  let size = max(length(dpdx(uv)), length(dpdy(uv)));
  let edge = min(q, 1. - q) * cell.zw;
  let cover = smoothstep(0., 5., min(edge.x, edge.y));
  if (cover == 0.) { return vec4f(0.); }
  return textureSampleLevel(picture, clamped, uv, log2(px * min(size, 10. / SIDE))) * cover;
}`;

/** Broken ink first. Ochre, celadon and the pine follow it up out of the water. */
const INK_ISLAND = `
${materials}
${GEOGRAPHY}
${LEVEL}
${EDGES}
${CLOUDS}
const PINE = ${vector(...sheet.pine)};
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at * ${vector(sea[2] - sea[0], sea[3] - sea[1])} - ${vector(island[0] - sea[0], sea[3] - island[1])};
  let t = frame.time;
  let n = textureSample(grainMap, tiled, p * vec2f(.005, .037) - vec2f(.041, .023) * t).rgb - .5;
  let cloud = textureSample(grainMap, tiled, p * .008).rgb - .5;
  let q = vec2f(p.x, p.y - 52.);
  let coast = length(q / vec2f(111., 32.));
  let wave = coast + n.g * .23 + .037 * sin(q.x * .19 + t * 1.3);
  let mark = length(q / vec2f(143., 154.)) + .39 * cloud.g + .16 * cloud.r;
  let age = 1.31 * its.wet - mark;
  let struck = smoothstep(-.10, .14, age);
  let pigment = smoothstep(.02, .32, age);
  let size = ${vector(pineWidth, pineWidth * sheet.pine[3] / sheet.pine[2])};
  let land = fromSheet(PINE, p / size + .5);
  let ink = mix(vec3f(.012, .044, .071) * land.a, land.rgb * vec3f(.91, .98, 1.), pigment);
  let stone = vec4f(ink, land.a) * struck;
  let shade = soft(q / vec2f(99., 31.)) * .73;
  let glass = vec2f(p.x + n.b * 27., 99. - p.y * 1.12 + n.r * 13.);
  let pine = fromSheet(PINE, glass / size + .5);
  let gleam = smoothstep(.015, .26, n.b) * smoothstep(0., 18., q.y) * .39;
  let shadow = vec4f(.012, .053, .102, 1.) * shade;
  let wet = shadow + vec4f(pine.rgb * vec3f(.43, .76, .84), pine.a) * gleam * (1. - shade);
  let ripple = smoothstep(.058, .004, abs(wave - 1.68 * its.ring)) * sin(its.ring * 3.141593);
  let spray = smoothstep(.082, .01, abs(.9 - wave)) * (n.r + .5);
  let surf = (.37 * ripple + .45 * spray) * smoothstep(-.19, .33, n.g + .42 * n.r) * its.wet;
  let water = wet * its.wet + vec4f(.52, .82, .91, .82) * surf;
  let rim = min(in.at, 1. - in.at);
  let island = stone + water * (1. - stone.a);
  let screen = pixelOf(in.position) / frame.pixels;
  let ground = ${vector(...island)} + p * vec2f(1., -1.);
  if (island.a < .001) { return vec4f(0.); }
  var colour = island.rgb / island.a;
  if (frame.level <= 5.) { colour = clouds(colour, ground, 1. - wallAt(ground)); }
  let alpha = island.a * its.opacity * smoothstep(0., .1, min(rim.x, rim.y)) * smoothstep(0., .18, its.wet);
  return vec4f(colour * edged(screen), 1.) * alpha;
}`;

const DESK = `
${materials}
${constants(paper)}
const TABLE = ${vector(...sheet.table)};
const MOUNT = ${vector(...sheet.mount)};
const ROLLER = ${vector(...sheet.roller)};
const CORD = ${vector(...sheet.cord)};
const PEN = ${vector(...sheet.pen)};
const DOT = ${vector(...dot)};
${OVER}

// The nearer end of the rod hides the cut end of the silk. The shadow grows as the paper winds on.
fn rod(q: vec2f, travel: f32, grain: vec3f) -> vec4f {
  let r = 30. + 13. * travel;
  let along = q.x / r;
  let shade = soft(vec2f((q.x - 8.) / (1.41 * r), 0.)) * smoothstep(.67, .52, abs(q.y - .54));
  let edge = smoothstep(.10, .01, abs(q.y - .5) - .44);
  let turn = asin(clamp(along, -1., 1.)) + 23. * travel;
  let fold = smoothstep(.94, 1., cos(turn + grain.r * .05)) * edge;
  let tube = fromSheet(ROLLER, vec2f(along * .43 + .5, .5 + (q.y - .462) * .792) + grain.xy * vec2f(.012, .0021));
  let light = .93 + .031 * sin(turn * 3.) * edge - .14 * fold + grain.g * .13;
  let silk = tube.rgb * light * vec3f(.96, .99, 1.);
  return over(vec4f(silk, tube.a), vec4f(.079, .048, .086, 1.) * shade * .79);
}
fn painting(p: vec2f, grain: vec3f, table: vec4f) -> vec4f {
  let v = (p.y - TOP - (p.x - PIVOT) * SLOPE) / DEPTH;
  let wide = SPAN + SPREAD * v;
  let x = p.x - LEFT - v * LEAN;
  let dx = x - wide * its.roll;
  let u = x / wide;
  let drop = smoothstep(-11., 2., DEPTH * min(v, 1. - v) + 8. * sign(v - .5));
  let shade = drop * smoothstep(-12., 2., min(x, -dx));
  var c = over(vec4f(.076, .047, .088, 1.) * shade * .67, table);
  if (x > 0. && dx < 0. && v > -.01 && v < 1.01) {
    let d = min(x, -dx);
    let curve = exp(-d / 52.);
    let q = vec2f(u, v + .013 * curve * sin(v * 3.14159));
    let silk = fromSheet(MOUNT, clamp(q + grain.xy * .0011, vec2f(.011), vec2f(.989)));
    let lit = vec3f(.88, .91, 1.) + vec3f(.24, .13, .014) * u * u;
    let fleck = .064 * grain.r + .049 * grain.b;
    let shadow = .57 * curve + .076 * sin(v * 3.14159);
    let stain = p - DOT;
    let spot = length(stain / vec2f(15., 9.)) + grain.r * .19 - its.wet * .6;
    let bleed = smoothstep(1., .21, spot) + .15 * smoothstep(1.67, .7, spot);
    let ink = mix(silk.rgb * lit * (1. - shadow + fleck), vec3f(.018, .033, .061), min(1., its.wet * bleed));
    let glint = vec3f(.73, .83, .86) * soft((stain + vec2f(7., 4.)) / vec2f(4., 1.5)) * its.wet;
    let thickness = max(.001, fwidth(v));
    c = mix(c, vec4f(ink + glint, 1.), smoothstep(-thickness, thickness, min(v, 1. - v) + .002 * grain.b));
  }
  c = over(rod(vec2f(x, v), 0., grain), c);
  c = over(rod(vec2f(dx, v), 1. - its.roll, grain), c);
  if (its.binding > 0.) {
    let bow = (vec2f(x + 42., (v - .49) * DEPTH + 23.) + grain.xy) / (CORD.zw * .64);
    let loose = smoothstep(.54, .89, bow.x) * (1. - its.binding);
    let red = fromSheet(CORD, bow + vec2f(0., loose * .82));
    let tied = smoothstep(-.08, .04, its.binding - bow.x);
    c = over(red * tied, c);
  }
  return c;
}

const CELL = ${vector(hand.width, hand.height)};
const GRID = ${vector(hand.columns, hand.rows)};
fn handAt(q: vec2f, index: f32, level: f32) -> vec4f {
  let uv = (q + ${vector(...hand.origin)}) / CELL;
  let edge = min(uv, 1. - uv);
  if (min(edge.x, edge.y) <= 0.) { return vec4f(0.); }
  let cell = vec2f(wrapped(index, GRID.x), floor(index / GRID.x));
  return textureSampleLevel(home, clamped, (cell + uv) / GRID, level) * smoothstep(0., .025, min(edge.x, edge.y));
}
fn handOver(p: vec2f, grain: vec3f, base: vec4f) -> vec4f {
  let wrist = its.palm.xy;
  let lift = its.palm.w;
  let made = its.ink.y;
  let slip = its.ink.w;
  if (its.ink.x <= 0. || slip >= 1.) { return base; }
  let px = f32(textureDimensions(home).x) / (GRID.x * CELL.x);
  let level = clamp(log2(px * SIDE * frame.grain.x / its.area.z), 0., 3.);
  var c = base;
  // The outline is in the silk. The lit fingers separate from it, little finger first.
  if (lift < 1.) {
    let q = p - ${vector(...hand.wrist)};
    let line = handAt(q, 0., level).rgb;
    let t = its.ink.x - line.r;
    let fresh = smoothstep(-.006, .004, t + .021 * made);
    let ink = fresh * (.8 * line.g + .38 * line.b);
    let wet = line.b * soft(vec2f(t * 21., 0.));
    let wash = smoothstep(.035, .74, line.b) * fresh;
    c = mix(c, vec4f(.94, .83, .63, 1.), wash * (1. - lift) * .83);
    c = mix(c, vec4f(.034, .049, .089, 1.), min(1., ink) * (1. - lift));
    c += vec4f(.58, .43, .21, 0.) * wet * (1. - made);
  }
  if (made <= 0.) { return c; }

  let q = p - wrist;
  let a = floor(its.palm.z);
  let b = fract(its.palm.z);
  let press = smoothstep(${float(hand.reach)}, ${float(hand.grip)}, its.palm.z);
  let tip = smoothstep(109., 267., q.x);
  let high = smoothstep(17., 110., its.well.y - p.y);
  let distance = lift * (1. - slip) * (1. - .86 * press * tip) * mix(high, 1., smoothstep(-14., 42., q.x));
  let offset = q - vec2f(13., 61.) * distance - vec2f(3., 4.);
  let blur = level + 1. + 2.6 * distance;
  let shadow = mix(handAt(offset, a, blur).a, handAt(offset, a + 1., blur).a, b);
  let inside = smoothstep(20., 0., p.y - its.well.y) * smoothstep(.65, .13, slip);
  c = mix(c, vec4f(.061, .041, .107, 1.), shadow * (.49 - .2 * distance) * made * inside);

  // A well opens under the wrist. The lower fold goes behind its near rim, down into the paper.
  let local = p - its.well;
  let ink = textureSample(grainMap, tiled, p * vec2f(.008, .016) + frame.time * vec2f(.048, .002)).rgb - .5;
  let r = length(local / vec2f(106., 21.)) + grain.g * .08 + ink.r * .16;
  let dark = smoothstep(1.27, .49, r);
  let ripple = smoothstep(.077, .0, abs(r - 1.13 - .12 * sin(4.3 * frame.time)));
  let open = its.ink.z * smoothstep(1., .77, slip);
  c = mix(c, vec4f(.028, .055, .087, 1.), dark * open);
  c += vec4f(.66, .51, .32, 0.) * ripple * (.51 + grain.r + .48 * ink.b) * open;
  let edge = local.y - 12. + min(15., local.x * local.x * .0011) + grain.r * 5.;
  let through = smoothstep(-4., 5., edge) * max(smoothstep(221., 128., local.x), smoothstep(0., .36, slip));
  let body = q + grain.xy * 1.4;
  let pose = mix(handAt(body, a, level), handAt(body, a + 1., level), b);
  // On its way down the wash runs the length of the arm. The pads leave their colour on the moving axis last.
  let soaked = max(dark, smoothstep(-68., 0., edge + 16. * ink.r) * smoothstep(.03, .52, slip));
  let tint = mix(vec3f(.69, .78, .85), vec3f(.97, .92, .87), smoothstep(-72., 144., q.x + grain.r * 18.));
  let skin = mix(vec3f(.10, .19, .26) * pose.a, pose.rgb * tint, .36 + .64 * lift);
  let light = soft((p - vec2f(1294., 245.)) / 287.);
  let dye = mix(skin + vec3f(.24, .117, .029) * light * pose.a, vec3f(.031, .084, .139) * pose.a, soaked * .87);
  let hand = vec4f(dye * (.961 + .098 * grain.r + .023 * ink.b), pose.a);
  let above = (1. - through * its.ink.z) * smoothstep(1., .84, slip);
  return over(hand * (made * above), c);
}

fn brush(p: vec2f, t: f32, grain: vec3f) -> vec4f {
  let a = its.pen.z;
  let rise = its.pen.w;
  let offset = p - its.pen.xy;
  let q = vec2f(dot(offset, vec2f(cos(a), sin(a))), dot(offset, vec2f(-sin(a), cos(a))));
  let hair = smoothstep(-111., 0., q.y);
  let press = smoothstep(23., 0., rise);
  let knot = smoothstep(-17., -38., q.x) * smoothstep(-334., -417., q.y);
  let thread = knot * (sin(t * 3.4 + q.y * .031) * 7. + sin(t * 2.1 + q.y * .023) * 8.);
  let pin = vec2f(56., 472.);
  let nib = q + vec2f(thread + 21. * hair * (1. - hair) * press, 0.) + grain.xy * .86;
  let wood = fromSheet(PEN, (pin + nib / 1.1) / PEN.zw);
  let shade = soft((offset - vec2f(2., rise)) / vec2f(39. + rise * .22, 12. + rise * .29));
  let brushShadow = shade * .64 * exp(-rise / 84.);
  let metal = soft((q - vec2f(-13., -117.)) / vec2f(31., 23.));
  let light = (.16 + .63 * its.gaze) * metal + its.gaze * .42 * soft(offset / 42.);
  let colour = wood.rgb * (vec3f(.92, .9, .93) + grain.r * .16 + its.gaze * .19);
  let painted = over(vec4f(colour, wood.a), vec4f(.027, .02, .059, 1.) * brushShadow);
  return painted + vec4f(1., .74, .38, 0.) * light;
}

@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at * vec2f(SIDE, ${float(height + sky)}) - vec2f(0., ${float(sky)});
  let t = frame.time * frame.alive;
  let grain = textureSample(grainMap, tiled, p * vec2f(.023, .049)).rgb - .5;
  let stone = fromSheet(TABLE, p / vec2f(SIDE, ${float(height)}));
  let mist = textureSample(grainMap, tiled, p * vec2f(.0021, .0056) + vec2f(.036, .006) * t).rg - .5;
  let low = smoothstep(705., 1210., p.y + mist.g * 142.);
  let lit = p - vec2f(1302., 254.);
  let lamp = (.23 + .029 * sin(t * 6.7) + .027 * sin(11. * t)) * soft(lit / 108.);
  let blue = vec3f(.93, .94, 1.) * stone.rgb + vec3f(.11, .16, .25) * low * (.5 + mist.r) * stone.a;
  let table = vec4f(blue, stone.a) * (1. - low * .91) + vec4f(1., .53, .15, 0.) * lamp;
  // Wind from the wall catches the fine grass first. The bank thins at the corners of the foothold.
  let veil = textureSample(grainMap, tiled, p * vec2f(.00053, .0027) - vec2f(.014, .002) * t + mist * .045).rg;
  let bank = smoothstep(.42, .89, veil.x + mist.y * .25) * soft(vec2f((p.y - 930.) / 171., 0.));
  let cloud = vec4f(.46, .56, .72, 1.) * (.25 * bank * smoothstep(.5, .29, abs(in.at.x - .5)));
  var c = over(cloud, table);
  if (p.y > 200. && p.y < 720. && p.x > 235. && p.x < 1370.) { c = painting(p, grain, c); }
  c = handOver(p, grain, c);
  return over(brush(p, t, grain), c) * its.opacity;
}`;

export const STAGES = {
  desk: [RECTANGLE, DESK], inkIsland: [RECTANGLE, INK_ISLAND],
} satisfies Stages;
