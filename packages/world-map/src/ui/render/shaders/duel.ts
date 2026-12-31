import { ARMS as SHEET, DUSK as CANYON, DUST, HEAP, SKY as CLOUDS, SLOPES, STROKES } from '../../art/duel';
import { AHEAD, BLAST, DUEL_TIME, HOLDS, LANE, MOST_LIGHTS, RANK_TIME } from '../../life/duel';
import { constants, COVERS, EDGES, float, LUMA, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE, THROUGH } from './tiles';

/** A spot of the scene lies so far east and up from the top of the heap, in 亿里, and so far within the outline of that, or below 0 above it. */
const FIELD = `
${LUMA}
${EDGES}
fn inside(p: vec2f) -> f32 { return ${float(SLOPES.crest[1])} - ${float(SLOPES.falls)} * abs(p.x - ${float(SLOPES.crest[0])}) - p.y; }
fn grain(p: vec2f) -> vec3f { return textureSampleLevel(grainMap, tiled, p, 0.).rgb - .5; }
fn placed(pixel: vec2f) -> vec2f { return (pixel - its.origin) / frame.scale; }`;

const [[COMES], [FADES, GONE]] = [DUEL_TIME.dusk, DUEL_TIME.dawn];
/** Where it comes from, low in the mist behind the heap. The rims and shafts of the maps were worked out for a light a little higher (`light` in `duel/traced.toml`), which cannot be told. */
const SUN = [23, 35] as const;
/** The red light sets out from the gorge and runs over the canyon. It goes the other way round: the gorge is the last to lose it. */
const DUSK = `
${constants({ comes: COMES, fades: FADES, lasts: GONE - FADES })}
const SUN = ${vector(...SUN)};
fn dusk(p: vec2f) -> f32 {
  let far = length((p - SUN) * vec2f(1., 1.25)) / 170.;
  return smoothstep(0., 1., (its.since - COMES - .7 * far) / 1.05) * (1. - smoothstep(0., 1., (its.since - FADES - (LASTS - 1.5) * (1. - min(far, 1.))) / 1.5));
}`;
/** A stroke of the brush: which of them, how far along it a spot lies, from where it is loaded to where it runs dry, and how far across, from -1 to 1. */
const BRUSHED = `
fn stroke(brush: texture_2d<f32>, which: f32, along: f32, across: f32, level: f32) -> f32 {
  if (abs(across) >= 1.) { return 0.; }
  return textureSampleLevel(brush, clamped, vec2f(clamp(along, .004, .996), (which + .5 + across * .5) / ${float(STROKES.bands)}), min(level, 3.5)).r;
}`;
/** How thick the dust of the bursting field hangs over the ground, so long after it began to burst: from the west to the east, and before the left half of the heap. */
const VEILS = `
fn veils(p: vec2f, age: f32) -> f32 {
  let there = (p - vec2f(-54., -34.)) / vec2f(80., 40.);
  return exp(-pow(dot(there, there), 1.4)) * smoothstep(0., .40, age - .45 * clamp((p.x + 118.) / 190., 0., 1.)) * (1. - smoothstep(1., 2.5, age));
}`;
/** Where the ground lies on which dust can run: not on the faces of the cliffs to both sides. */
const FOOT = `
fn foot(p: vec2f) -> f32 { return (1. - smoothstep(-6., 6., p.y + .10 * (p.x + 60.)) * smoothstep(-22., -34., p.x)) * (1. - smoothstep(-4., 8., p.y) * smoothstep(42., 54., p.x)); }`;
/** The ring of the wall of dust that the two great weapons drive out: its middle, how flat it lies, and how wide it is so long after their blow. */
const RING = `
const MIDDLE = ${vector(...BLAST.middle)}; const FLAT = ${float(BLAST.flat)};
fn driven(age: f32) -> f32 { return ${float(BLAST.begins)} + ${float(BLAST.widens)} * (1. - exp(-${float(BLAST.slows)} * age)); }`;
/** What the maps of the dusk know of a spot: what stands before the light, what an edge catches of it, and how far all of it goes. */
const KNOWN = `
fn known(at: vec2f) -> vec3f { return apart(picture, at, max(0., log2(f32(textureDimensions(picture).y) / abs(its.area.w)))); }`;

/** The great blade that leans against the cliff, from the ground to its pommel, and how far off a line a spot is. */
const GREAT_BLADE = `
const FOOT = vec2f(-79.1, -8.3); const HEAD = vec2f(-71.7, 14.4);
fn off(p: vec2f, a: vec2f, b: vec2f) -> f32 { let d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0., 1.)); }`;

/**
 * A light that slides up the great blade as it leans there: along both of its edges and its ridge, over the guard and up to the pommel. It only lifts what is painted there. `runs` is how far it has come, from the ground at 0 to the
 * pommel at 1, how bright it is and how much of it stays behind; `rings` how brightly it stands on the pommel.
 */
const GLEAMING = `
${LUMA}
${EDGES}
${GREAT_BLADE}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position); let p = (pixel - its.origin) / frame.scale; let at = pixel / frame.pixels; let way = HEAD - FOOT; let long = length(way);
  let u = dot(p - FOOT, way) / (long * long); let v = (p.x - FOOT.x) * way.y / long - (p.y - FOOT.y) * way.x / long;
  let own = textureSampleLevel(scene, clamped, at, 0.).rgb; let fine = max(dot(own, LUMA) - dot(textureSampleLevel(scene, clamped, at, 3.).rgb, LUMA), 0.);
  let blade = smoothstep(2.5, 2.1, abs(v)) * smoothstep(.56, .53, u) * smoothstep(-.01, .02, u); let hilt = smoothstep(.52, .55, u) * smoothstep(1.05, 1., u) * smoothstep(1.7, .7, abs(v)) + smoothstep(.055, .025, abs(u - .565 - .012 * v)) * smoothstep(5.6, 4.6, abs(v)) * smoothstep(.02, .12, fine * 3.);
  let ahead = u + .010 * v - its.runs.x; let light = its.runs.y * exp(-pow(max(ahead, 0.) / .012, 2.)) * mix(exp(min(ahead, 0.) / .07), exp(min(ahead, 0.) / .34), its.runs.z);
  // Its head throws a little of it on the air and the rock beside the blade.
  let halo = its.runs.y * exp(-pow(ahead * long / 2.6, 2.)) * exp(-pow(v / 3.1, 2.)) * smoothstep(1.06, .9, u) * smoothstep(-.05, .04, u);
  let thin = max(.13, .8 / frame.scale);
  let line = exp(-pow(off(p, vec2f(-80.7, -7.8), vec2f(-76.95, 3.7)) / thin, 2.)) + .75 * exp(-pow(off(p, FOOT, vec2f(-75.45, 2.9)) / thin, 2.)) + .55 * exp(-pow(off(p, vec2f(-77.4, -8.7), vec2f(-73.7, 2.9)) / thin, 2.));
  let q = abs(p - vec2f(-71.75, 14.1)); let star = its.rings * (exp(-q.x * .62 - q.y * 7.) + exp(-q.y * .50 - q.x * 7.) + .7 * exp(-3.2 * length(q)));
  let c = vec3f(.42, .76, 1.) * light * (line * 1.5 + (own * 1.5 + 2.4 * fine) * (blade * .95 + hilt * 1.1)) + vec3f(.20, .48, .74) * halo * (.35 + .9 * own) + vec3f(.80, .93, 1.) * star;
  return vec4f(c * edged(at), max(c.b * .25, 0.)) * its.opacity;
}`;

/** The ground where a sword stood. */
const BARED = `
@fragment fn fragment(in: Between) -> @location(0) vec4f { return textureSample(picture, clamped, its.cell.xy + in.at * its.cell.zw) * its.opacity; }
`;

const AFTERGLOW = `
${FIELD}
${DUSK}
${KNOWN}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = placed(pixelOf(in.position)); let much = dusk(p); if (much <= 0.) { return vec4f(0.); }
  let m = known(in.at);
  return vec4f(vec3f(.27, 0., .09) * much * m.b * m.r, 0.);
}`;

/**
 * The great gears: iron with nothing on it but the light behind it. They drive each other, and so have teeth of one size. `gear` is how deep inside the iron a spot lies, or below 0 how far outside, in 亿里. Of `its.gears` the first is how
 * many teeth have passed and the second how far all of them are still sunk in the haze from which they rise. Between the arms and through the holes in the rim one sees what is behind.
 */
const GEARS = `
fn joins(a: f32, b: f32, soft: f32) -> f32 { let h = max(soft - abs(a - b), 0.) / soft; return max(a, b) + h * h * soft * .25; }
fn gear(p: vec2f, wheel: vec4f) -> f32 {
  let q = p - wheel.xy + vec2f(0., its.gears.y); let radius = abs(wheel.z); let r = length(q); if (r > radius + 4.) { return -4.; }
  let turn = its.gears.x * sign(wheel.z) + fract(wheel.w); let teeth = floor(wheel.w);
  let around = atan2(q.y, q.x) / 6.2832 * teeth + turn; let pitch = 6.2832 * r / teeth; let root = radius - 5.4;
  let tooth = min(min(mix(2.4, 1.5, smoothstep(root, radius, r)) - abs(fract(around) - .5) * pitch, radius - r), r - root + .6);
  let hole = length(vec2f((fract(around + .5) - .5) * pitch, r - radius * .765)) - .72;
  let rim = min(min(root + .2 - r, r - radius * .69), hole);
  let arm = min(mix(2.5, 1.25, r / (radius * .69)) - abs(fract(around * 9. / teeth) - .5) * .69813 * r, radius * .72 - r);
  return min(joins(max(tooth, rim), joins(arm, radius * .26 - r, 1.8), 1.8), min(r - radius * .08, abs(r - radius * .17) - .24));
}
/** Where each of them hangs: its middle, its radius, below 0 if it turns the other way, and how many teeth it has, with how far these are ahead. */
const GREAT = vec4f(6., 64., -34., 28.); const UNDER = vec4f(23.4, 3.3, 29.1, 24.55); const RIGHT = vec4f(66.2, 72.5, 26.7, 22.32);
/** How much of the light gets through between the two of them that hang before it, on its way from there to a spot. Farther off than both of them reach the direction alone tells that. */
const BEHIND = 33.;
fn lets(p: vec2f) -> f32 {
  let way = p - SUN; let far = length(way); var open = 0.;
  for (var i = 0; i < 7; i++) {
    let q = SUN + way / max(far, .01) * min(far, BEHIND) * (f32(i) + .75) / 7.;
    open += 1. - smoothstep(-1.1, 1.1, max(gear(q, GREAT), gear(q, UNDER)));
  }
  return open / 7.;
}`;

/** The farthest corner of the ground of the dusk from there, with a little to spare. */
const REACH = Math.ceil(1.01 * Math.max(...[CANYON[0], CANYON[2]].flatMap((east) => [CANYON[1], CANYON[3]].map((north) => Math.hypot(east - HEAP[0] - SUN[0], north - HEAP[1] - SUN[1])))));
/** Rays around the sun, as far as the dusk goes and on beyond its ground. What gets through the gears is worked out along each of them, which is less than for every pixel by far, and only close to the sun, in the inner half of the rows, once more in every pixel. */
const RAYS = `
${DUSK}
${GEARS}
struct Between { @builtin(position) position: vec4f, @location(0) gap: f32 }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let turn = 6.2831853 * corner.x; let p = SUN + vec2f(cos(turn), sin(turn)) * select(2. * corner.y * BEHIND, ${float(REACH)}, corner.y > .75);
  return Between(clip(its.origin + p * frame.scale), lets(p));
}`;
const SUNDOWN = `
${FIELD}
${KNOWN}
${VEILS}
${FOOT}
${RING}
${GREAT_BLADE}
/** Where the clouds hang, east and up from the top of the heap, and how wide and high they are. */
const SKY = ${vector(CLOUDS.over[0] - HEAP[0], CLOUDS.over[1] - HEAP[1], CLOUDS.over[2] - CLOUDS.over[0], CLOUDS.over[3] - CLOUDS.over[1])};
/** From soot over rust to the pale heart of the light. No tone of it counts as a saturated red in kit/flashes.py, because teeth pass before it all the time. */
fn burns(v: f32) -> vec3f {
  var c = mix(vec3f(.070, .046, .054), vec3f(.235, .100, .090), smoothstep(0., .22, v));
  c = mix(c, vec3f(.475, .204, .142), smoothstep(.18, .42, v)); c = mix(c, vec3f(.705, .324, .206), smoothstep(.40, .62, v));
  c = mix(c, vec3f(.895, .500, .290), smoothstep(.60, .80, v)); return mix(c, vec3f(1., .780, .560), smoothstep(.78, 1., v));
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position); let p = placed(pixel); let at = pixel / frame.pixels; let here = (pixel - its.area.xy) / its.area.zw;
  let much = dusk(p); if (much <= 0. || any(here < vec2f(0.)) || any(here > vec2f(1.))) { return vec4f(0.); }
  let m = known(here); let reaches = m.b * much; if (reaches <= .002) { return vec4f(0.); }
  let own = textureSampleLevel(scene, clamped, at, 0.).rgb; let bright = dot(own, LUMA);
  let around = dot(textureSampleLevel(scene, clamped, at, clamp(log2(1.1 * frame.scale), 0., 6.)).rgb, LUMA);
  let away = p - SUN; let far = length(away); let near = exp(-pow(length(away / vec2f(66., 54.)), 1.35));
  let slow = grain(p * vec2f(.0061, .0088) + vec2f(.004, -.006) * its.since); let fine = grain(p * vec2f(.021, .034) + slow.rg * .10);

  // What shines besides falls on the land, most on what is light in the paint and on fine edges.
  let raised = max(bright - dot(textureSampleLevel(scene, clamped, at, 2.5).rgb, LUMA), 0.);
  var shine = vec3f(0.); var hangs = vec3f(0.);
  for (var i = 0; i < ${MOST_LIGHTS}; i++) {
    let light = its.lights[i]; if (light.w <= 0.) { continue; }
    let d = (p - light.xy) / light.z; let falls = light.w / (1. + 5. * dot(d, d)) * smoothstep(3.2, .4, length(d));
    shine += its.hues[i].rgb * falls; hangs += its.hues[i].rgb * falls * falls * its.hues[i].a;
  }

  // The light comes through between the turning teeth and past the blades of the heap, and stands in the dusty air.
  let spreads = textureSampleLevel(home, clamped, here, 0.).r; var gap = in.gap; if (far < BEHIND) { gap = lets(p); } let t = its.since;
  // It does not lie on the swords of the heap, but is lost close behind their crest.
  let below = inside(p);
  let ray = spreads * smoothstep(.10, .85, gap) * exp(-far / 92. - max(below, 0.) / 5.) * smoothstep(1., 26., far) * (.72 + .9 * slow.b + .25 * fine.r);
  // As long as the two great weapons hold each other everything else steps back.
  let hush = 1. - .32 * smoothstep(${float(DUEL_TIME.meets)}, ${float(DUEL_TIME.meets + .05)}, t) * (1. - smoothstep(${float(DUEL_TIME.parts)}, ${float(DUEL_TIME.parts + .1)}, t));

  // Before the light everything is dark, and only its edges are not. Whoever walks by on the map stays to be seen, and only what shines by itself between the blades is held back.
  let solid = m.r;
  let passes = max(smoothstep(50., 60., p.y) * smoothstep(0., -12., p.x), smoothstep(-52., -60., p.y)); let lives = mix(.3, 1., passes);
  let edge = m.g * (.72 + .9 * fine.g) * (.50 + .80 * near) * (.62 + .62 * gap);
  let warm = mix(vec3f(.62, .17, .09), vec3f(1., .60, .32), smoothstep(.25, .95, edge)) * edge * 1.2;
  // The mist on the ground takes on some of the red, so that the blades stand before it.
  // The map knows its blades from the mist between them, but for the great one. Mist is grey, and sand, which only takes on a little of the red, is not.
  let hue = max(own.r, max(own.g, own.b)) - min(own.r, min(own.g, own.b)); let grey = smoothstep(.17, .08, hue);
  var calm = max(textureSampleLevel(air, clamped, at, 0.).r * smoothstep(.40, .72, around + .10 * slow.g) * smoothstep(.10, .0, abs(bright - around)) * .62, (1. - textureSampleLevel(front, clamped, at, 0.).r) * smoothstep(.44, .66, bright) * mix(.26, .86, grey) * smoothstep(4.4, 6.5, off(p, FOOT, HEAD)));
  // East of the heap it knows neither, and there the mist is told by how even it is.
  calm = max(calm, .8 * smoothstep(.50, .62, bright) * grey * smoothstep(.09, .03, abs(bright - around)) * smoothstep(26., 34., p.x) * smoothstep(-6., -12., p.y));
  // The blow of the two great weapons stirs up the dust on the ground, which hangs there behind the wall that it drives along.
  let blast = its.since - ${float(DUEL_TIME.parts)}; let bursts = its.since - ${float(DUEL_TIME.counter)}; var stirred = 0.;
  // As the field bursts it rises everywhere between the swords, from the west to the east.
  if (bursts > 0. && bursts < 2.8) {
    // It rolls in painted masses, and most of it behind the heap.
    let rolls = textureSampleLevel(curtain, clamped, abs(fract(vec2f(p.x + 26. * bursts, p.y * 1.5 - 9. * bursts) / 210. + .08) * 2. - 1.) + slow.rg * .05, 1.).r;
    stirred = veils(p, bursts) * smoothstep(.02, .42, rolls + .16 * fine.g) * (1. - .72 * smoothstep(-3., 7., inside(p)));
  }
  if (blast > 0. && blast < 2.4) {
    let ground = (p - MIDDLE) / vec2f(1., FLAT); let front = driven(blast); let turn = atan2(ground.y, ground.x) / 6.2832; let reach = length(ground);
    // It is drawn out along its way like dry paint under a brush.
    let broad = grain(vec2f(turn * 3., reach * .0035)); let hair = grain(vec2f(turn * 11., reach * .009 + .4)); let behind = front * (1.04 + .16 * broad.r + .05 * hair.r) - reach;
    var wall = smoothstep(0., 6., behind) * exp(-max(behind, 0.) / (12. + 36. * blast)) * (1. - smoothstep(.6, 2.3, blast)) * clamp(.55 + 1.3 * hair.g + .9 * broad.b + .5 * fine.b, 0., 1.);
    wall *= foot(p); wall *= 1. - smoothstep(-26., -4., ground.y) * smoothstep(-1., 1.5, inside(p)); stirred = max(stirred, wall);
  }
  // What has just been thrown up glows, so that whatever flies before it stands out dark.
  let lit = mix(vec3f(.200, .130, .152), vec3f(.62, .255, .175), clamp(near * 1.2 + .06 + .3 * slow.r + 1.5 * ray + .52 * stirred, 0., 1.)) * (.75 + .6 * mix(around, .55, stirred));
  let mist = max(calm, .88 * stirred);
  // Steel stays steel: what is light in the paint keeps something of the cold sky.
  let dark = (mix(own, vec3f(bright), .45) * vec3f(.375, .312, .352) + vec3f(.018, .034, .052) * smoothstep(.50, .85, bright)) * (1. - lives) + vec3f(.014, .008, .011);
  let before = (dark * (1. - mist) + lit * mist + warm + vec3f(.80, .30, .135) * ray * (.42 + .9 * bright)) * hush + (own * .85 + raised * 2.6) * shine + hangs * mist;
  let keeps = .315 * lives * (1. - mist);

  // In the light: burning clouds, and before them the gears, the farther rock and smoke that drifts past.
  if (solid < .995) {
    let over = (p - SKY.xy) / SKY.zw; let drift = its.gears.x * vec2f(.0042, .0013); let bend = slow.rg * .018;
    let sky = textureSampleLevel(curtain, clamped, vec2f(over.x - drift.x + bend.x, 1. - over.y + drift.y + bend.y), 0.).r;
    let smoke = textureSampleLevel(curtain, clamped, vec2f(.96 - over.x * .76 + 1.7 * drift.x + bend.y, 1.02 - over.y * .82 + 2. * bend.x), 1.).r;
    // The farther rock sinks into the haze, and only its light and dark masses are left.
    let rock = (mix(bright, around, .55) - .50) * .26;
    var v = .06 + .72 * pow(sky, .85) + .36 * near + rock;
    let soft = .5 / frame.scale + .10; let q = p + grain(p * .05).rg * .5 + grain(p * .17).gb * .32; let to = -away / max(far, .5);
    let comes = 1. - smoothstep(0., .35, solid);
    let right = smoothstep(-soft - .25, soft + .25, gear(q, RIGHT));
    let low = smoothstep(2., 26., p.y); let below_ = smoothstep(-soft, soft, gear(q, UNDER)); let side = smoothstep(-soft, soft, gear(q + vec2f(-.9, .8), UNDER));
    let great = smoothstep(-soft, soft, gear(q, GREAT)); let back = smoothstep(-soft, soft, gear(q + vec2f(-1.3, 1.1), GREAT));
    // They are as thick as a man is high there, and the wall of that is turned to the light. So is a thin edge of the face itself.
    let glows = great * (1. - smoothstep(-soft, soft, gear(q + to * .85, GREAT))) + .7 * below_ * low * (1. - smoothstep(-soft, soft, gear(q + to * .85, UNDER)));
    let rust = .07 * fine.g + .10 * slow.r + .05 * grain(p * .13).b;
    v = mix(v, v * .52 + rust * .5, right * comes);
    v = mix(v, .30 + .42 * near + rust, side * (1. - below_) * comes * low); v = mix(v, v * .26 + .06 + rust, below_ * comes * low);
    v = mix(v, .26 + .46 * near + rust, back * (1. - great) * comes); v = mix(v, v * .20 + .03 + rust, great * comes);
    v += .05 * (1. + 2. * slow.g) * near * max(great, below_ * low) * comes + glows * comes * (.16 + .48 * near) * (.7 + .8 * fine.r) + (gap - .45) * .20 * near * smoothstep(0., 9., far);
    // Smoke before them, which gets thicker towards the top of the cliffs and swallows whatever stands higher.
    let thick = max(.62 * smoothstep(.34, .08, smoke), smoothstep(58., 82., p.y + 34. * (.34 - smoke) + 10. * slow.g));
    v = mix(v, .07 + .50 * pow(smoke, .9) + .20 * near + rock * .8, thick);
    let c = burns(clamp(v, 0., 1.)) * hush + hangs * (.35 + .8 * v);
    let shown = 1. - solid;
    return vec4f((before * solid + c * shown) * edged(at), 1. - keeps * solid) * reaches;
  }
  return vec4f(before * edged(at), 1. - keeps) * reaches;
}`;

/** Each weapon is turned in space. Its box is seen as a rectangle that lies along it. */
const ARMS = `
const FINE = ${float(SHEET.fine)}; const HIGH = ${float(SHEET.high)};
struct Between {
  @builtin(position) position: vec4f, @location(0) p: vec2f, @location(1) @interpolate(flat) at: vec2f,
  @location(2) @interpolate(flat) along: vec3f, @location(3) @interpolate(flat) across: vec3f, @location(4) @interpolate(flat) front: vec3f,
  @location(5) @interpolate(flat) cell: vec4f, @location(6) @interpolate(flat) how: vec2f, @location(7) @interpolate(flat) state: vec4f, @location(8) @interpolate(flat) ring: vec4f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) place: vec4f, @location(2) state: vec4f, @location(3) cell: vec4f, @location(4) ring: vec4f, @location(5) how: vec2f) -> Between {
  let c = cos(vec3f(place.z, place.w, state.x)); let s = sin(vec3f(place.z, place.w, state.x));
  let along = vec3f(c.x * c.z, s.x * c.z, s.z); let level = vec3f(-s.x, c.x, 0.); let up = cross(along, level);
  let across = level * c.y + up * s.y; let front = up * c.y - level * s.y;
  let seen = length(along.xy); let e = select(vec2f(1., 0.), along.xy / max(seen, .001), seen > .05); let f = vec2f(-e.y, e.x);
  let ends = vec2f(-state.y, cell.z / FINE - state.y) * dot(along.xy, e); let half = cell.w * .5 / FINE;
  let beyond = abs(dot(across.xy, e)) * half + abs(dot(front.xy, e)) * HIGH + .2; let aside = abs(dot(across.xy, f)) * half + abs(dot(front.xy, f)) * HIGH + .2;
  let p = e * mix(min(ends.x, ends.y) - beyond, max(ends.x, ends.y) + beyond, corner.x) + f * mix(-aside, aside, corner.y);
  return Between(clip(its.origin + (place.xy + p * how.y) * frame.scale), p, place.xy, along, across, front, cell, how, state, ring);
}`;

const STEEL = `
${FIELD}
${DUSK}
const SHEET = ${vector(...SHEET.size)};
/** A spot of the weapon on its sheet. */
fn cell(q: vec2f, in: Between) -> vec2f { return (in.cell.xy + vec2f((q.x + in.state.y) * FINE, in.cell.w * .5 - q.y * FINE)) / SHEET; }
fn stands(q: vec2f, in: Between, level: f32) -> f32 { let h = textureSampleLevel(home, clamped, cell(q, in), level).r; return h * h * HIGH; }
/** What the eye meets where it looks at the weapon at a spot of its picture. */
fn met(spot: vec2f, in: Between) -> vec4f {
  let start = vec3f(dot(in.along.xy, spot), dot(in.across.xy, spot), dot(in.front.xy, spot)); let way = vec3f(in.along.z, in.across.z, in.front.z);
  let half = in.cell.w * .5 / FINE - .06; let low = vec3f(-in.state.y, -half, -HIGH); let high = vec3f(in.cell.z / FINE - in.state.y, half, HIGH);
  // Its way through the box, from the front to the back.
  let safe = select(way, vec3f(.0005), abs(way) < vec3f(.0005)); let one = (low - start) / safe; let two = (high - start) / safe;
  let ends = min(one, two); let begins = max(one, two); let first = min(begins.x, min(begins.y, begins.z)); let last = max(ends.x, max(ends.y, ends.z));
  if (first <= last) { return vec4f(0.); }
  let unit = frame.scale * in.how.y; let level = max(0., log2(FINE * f32(textureDimensions(picture).x) / SHEET.x / unit));
  // The more it is seen from the side the farther the eye goes along its face, and must not step over an edge.
  let steps = clamp(length(way.xy) * (first - last) / .20, 6., 44.); let step_ = (first - last) / steps;
  var t = first; var before = first; var hit = false;
  for (var i = 0; i < 46; i++) {
    if (f32(i) > steps + 1.) { break; }
    let q = start + way * t; if (abs(q.z) < stands(q.xy, in, level)) { hit = true; break; }
    before = t; t -= step_;
  }
  if (hit) { for (var i = 0; i < 5; i++) { let middle = (t + before) * .5; let q = start + way * middle; if (abs(q.z) < stands(q.xy, in, level)) { t = middle; } else { before = middle; } } }
  else { if (abs(way.z) < .30) { return vec4f(0.); } t = -start.z / way.z; }
  let q = start + way * t; if (q.x < low.x || q.x > high.x || abs(q.y) > half) { return vec4f(0.); }
  let ink = textureSampleLevel(picture, clamped, cell(q.xy, in), level);
  var cover = select(ink.a, smoothstep(0., .45, ink.a), hit); if (cover <= .01) { return vec4f(0.); }
  let paint = ink.rgb / max(ink.a, .02);

  let e = max(1. / FINE, .8 / unit); let side = select(-1., 1., q.z >= 0.);
  let slope = vec2f(stands(q.xy + vec2f(e, 0.), in, level) - stands(q.xy - vec2f(e, 0.), in, level), stands(q.xy + vec2f(0., e), in, level) - stands(q.xy - vec2f(0., e), in, level)) / (2. * e);
  let own = normalize(vec3f(-slope, side)); let n = own.x * in.along + own.y * in.across + own.z * in.front;
  let p = in.at + spot * in.how.y; let gold = in.how.x; let d = dusk(p); let hand = grain(p * vec2f(.11, .16));

  // Daylight falls from the upper left, as everywhere on the map.
  let day = paint * (.74 + .42 * smoothstep(-.2, .95, dot(n, vec3f(-.42, .58, .70)) + .2 * hand.r));
  // In the dusk its face is dark. The edge towards the light glows, and on the other side a cold sky lies along the steel, so that it stands out from the dark ground.
  let to = SUN - p; let far = length(to); let light = to / max(far, 1.); let wide = max(.20, 1.6 / unit); let cold = vec2f(-.50, .866);
  let rim = 1. - smoothstep(.02, .22, stands(q.xy + vec2f(dot(in.along.xy, light), dot(in.across.xy, light)) * wide, in, level));
  let chill = 1. - smoothstep(.01, .085, stands(q.xy + vec2f(dot(in.along.xy, cold), dot(in.across.xy, cold)) * .8 * wide, in, level));
  let graze = pow(max(dot(n, normalize(vec3f(light, -.30))), 0.), 1.6);
  let warm = clamp((rim * .85 + graze) * (.75 + .8 * hand.g) * exp(-far / 170.) * 1.25, 0., 1.);
  let sky = smoothstep(.55, .95, dot(n, vec3f(-.30, .74, .60)) + .16 * hand.b);
  var shine = vec3f(0.);
  for (var i = 0; i < ${MOST_LIGHTS}; i++) {
    let lamp = its.lights[i]; if (lamp.w <= 0.) { continue; }
    let off = lamp.xy - p; let near = length(off) / lamp.z; if (near > 3.2) { continue; }
    shine += its.hues[i].rgb * lamp.w / (1. + 5. * near * near) * smoothstep(3.2, .4, near) * (.30 + 1.5 * pow(max(dot(n, normalize(vec3f(off, 9.))), 0.), 3.));
  }
  let red = mix(vec3f(.66, .19, .10), vec3f(1., .66, .38), smoothstep(.3, .95, warm)) * warm;
  // As long as a sword stands in the ground it is as dark as that, and the haze and the light that lie over the painting there lie over it as well, the more the higher it stands.
  let free = select(clamp(-in.state.z, 0., 1.), 1., gold > .5); let haze = vec3f(.62, .34, .30) * (.03 + .17 * smoothstep(-40., 2., p.y)) * (1. - free);
  let iron = haze + paint * mix(vec3f(.36, .30, .335), vec3f(.44, .38, .42), free) + red * mix(.6, 1., free) + mix(paint, vec3f(.66, .82, .98), .55) * (sky * .30 + chill * (.32 + .3 * hand.r)) * free * (1. + .9 * smoothstep(1., 1.12, in.how.y)) + (paint * 1.5 + .12) * shine;
  let flash = smoothstep(.80, .985, dot(n, vec3f(.36, .56, .745)) + .10 * hand.b);
  let gilt = paint * mix(vec3f(1.), vec3f(1.12, .95, .74), d) * (mix(.92, .66, d) + .34 * dot(n, vec3f(-.2, .6, .7))) + vec3f(.10, .065, .015) * (1. - d) + vec3f(1., .84, .50) * flash * .75 + red * .5 + paint * 1.4 * shine;
  // Steel that comes very near by day rises out of the mist into the sun.
  let close = smoothstep(1.1, 2., in.how.y) * (1. - gold);
  var c = mix(mix(day, mix(vec3f(dot(day, LUMA)), day, .62) * vec3f(1.05, .92, .84) + vec3f(1., .95, .84) * chill * .24, close), mix(iron, gilt, gold), mix(d, 1., gold));

  // Before the light of its ring it is a dark shape. Only where the liquid still clings to it does it glow.
  // Beaten gold has lost its glow, and at last comes down behind the heap.
  if (in.ring.w < 0.) { c *= mix(1., .62, d * min(-2. * in.ring.w, 1.)); cover *= 1. - step(in.ring.w, -.75) * smoothstep(-1., 1., inside(p)) * textureSampleLevel(front, clamped, (its.origin + p * frame.scale) / frame.pixels, 0.).r; }
  if (in.ring.w > 0.) {
    let out_ = dot(p - in.ring.xy, vec2f(cos(in.ring.z), sin(in.ring.z))) + .35 * hand.r; cover *= smoothstep(-.12, .22, out_);
    if (in.ring.w > .1) { c = mix(c, c * vec3f(.34, .26, .22) + red * .3 + vec3f(1., .74, .34) * chill * .55, .85 * exp(-pow(max(out_, 0.) / 7.5, 2.))); }
    // Gold that sticks in the ground is in its own shadow there.
    if (in.ring.w < .1 && gold > .5) {
      c *= mix(.30, 1., smoothstep(-.3, 6., out_)) * mix(1., .62, clamp((in.ring.w - .001) / .08, 0., 1.));
      // The blades that are painted before it stand before it.
      cover *= 1. - textureSampleLevel(front, clamped, (its.origin + p * frame.scale) / frame.pixels, 0.).r * smoothstep(5.5, 2., out_);
    }
    let hot = in.ring.w * exp(-max(out_, 0.) / .9); c = mix(c, vec3f(1., .80, .40), smoothstep(.12, .85, hot)); c = mix(c, vec3f(1., .97, .86), smoothstep(.55, 1., hot));
  }
  c = mix(c, mix(vec3f(.52, .56, .58), vec3f(.44, .17, .11), d), max(in.state.z, 0.));
  return vec4f(c, 1.) * cover;
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // Four looks at every pixel, or its edges would be ragged.
  let one = .125 / (frame.scale * in.how.y); var c = vec4f(0.);
  c += met(in.p + vec2f(one, 3. * one), in); c += met(in.p + vec2f(3. * one, -one), in); c += met(in.p - vec2f(one, 3. * one), in); c += met(in.p - vec2f(3. * one, -one), in);
  return c * .25 * in.state.w * vec4f(vec3f(edged(pixelOf(in.position) / frame.pixels)), 1.);
}`;

/** Molten gold, from its dark hollows to where it is white. */
const GOLDEN = `
fn gild(v: f32) -> vec3f {
  var c = mix(vec3f(.20, .070, .020), vec3f(.56, .255, .050), smoothstep(0., .30, v)); c = mix(c, vec3f(.88, .52, .12), smoothstep(.26, .50, v));
  c = mix(c, vec3f(1., .77, .31), smoothstep(.48, .70, v)); c = mix(c, vec3f(1., .94, .67), smoothstep(.68, .88, v)); return mix(c, vec3f(1., 1., .93), smoothstep(.86, 1., v));
}`;
/** Where each ring hangs. It is worked out along the way that it faces and across that, as shares of its own radius. */
const GATES = `
struct Between { @builtin(position) position: vec4f, @location(0) p: vec2f, @location(1) spot: vec2f, @location(2) @interpolate(flat) state: vec4f, @location(3) @interpolate(flat) own: vec4f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) place: vec4f, @location(2) state: vec4f, @location(3) more: vec2f) -> Between {
  let p = (corner * 2. - 1.) * vec2f(1.30, 1.55); let way = vec2f(cos(state.x), sin(state.x));
  let spot = place.xy + (way * p.x + vec2f(-way.y, way.x) * p.y) * place.z;
  return Between(clip(its.origin + spot * frame.scale), p, spot, state, vec4f(place.w, more.x, place.z, more.y));
}`;
/**
 * A gate in the air: the surface of a pool of gold, seen at an angle. Ripples run outward over it from the shaft that comes through, broken as a brush would break them, and it bulges out around that. Behind it another surface shows,
 * so that one sees into it. Towards its edge it comes apart into strokes.
 */
const GATE_OF_GOLD = `
${FIELD}
${DUSK}
${GOLDEN}
${BRUSHED}
/** How much of what stands out from it is seen from the side. */
const ASIDE = .80;
fn bulges(r: f32, state: vec4f) -> f32 {
  let shot = state.w; let wave = smoothstep(0., .09, shot) * exp(-2.2 * shot) * .13 * sin((r - 1.35 * shot) * 15.) * exp(-5. * abs(r - 1.15 * shot));
  return state.z * (.34 * exp(-30. * r * r) + .10 * exp(-5. * r * r)) + wave;
}
fn luck(n: f32) -> f32 { return fract(sin(n * 91.7) * 4375.85); }
/** Ripples: how bright a crest is at a spot, and which way the surface falls there. Each is one stroke of a loaded brush that goes once around and runs dry. */
fn ripples(r: f32, around: f32, many: f32, t: f32, seed: f32, size: f32) -> vec2f {
  let turn = 6.2832 * around; let own = 40. * seed;
  let bends = .15 * sin(2. * turn + own + 2.1 * r + .5 * t) + .11 * sin(3. * turn - 1.7 * own - 3.3 * r - .7 * t) + .06 * sin(5. * turn + 2.9 * own + 4.7 * r + t);
  let phase = r * many - t + bends; let ring = floor(phase); let f = fract(phase) - .5; let n = ring * 1.37 + own;
  let wide = mix(.17, .48, luck(n)) * mix(1.12, .72, smoothstep(.15, 1.1, r)); let which = floor(luck(n + 3.1) * 6.99);
  let along = fract(around * select(-1., 1., luck(n + 5.3) > .4) + luck(n + 7.7)); let level = max(0., log2(30. * many / max(wide * size, .01)));
  return vec2f(stroke(picture, which, along, f / wide, level), sin(6.2832 * f));
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let open = in.state.y; if (open <= .01) { return vec4f(0.); }
  // How far it leans away from the eye.
  let leans = mix(.50, .74, fract(in.own.y * 7.7)); let size = in.own.z * frame.scale * open;
  let t = its.since; let seed = in.own.y; var h = 0.; var q = vec2f(in.p.x / leans, in.p.y) / open;
  for (var i = 0; i < 4; i++) { h = bulges(length(q), in.state); q = vec2f((in.p.x / open - h * ASIDE) / leans, in.p.y / open); }
  let r = length(q); if (r > 1.5) { return vec4f(0.); }
  let around = atan2(q.y, q.x) / 6.2832; let edge = textureSampleLevel(grainMap, tiled, vec2f(around * 3., seed + .04 * t), 0.).rg - .5;
  let near = ripples(r, around, 4.6, .85 * t + in.own.w, seed, size);
  let deep = ripples(length(vec2f((in.p.x / open + .15) / leans, in.p.y / open)) * 1.25, around + .13, 4.2, .42 * t, seed + .41, size);
  // The light on the liquid comes from the upper left, like all light on the map.
  let way = vec2f(cos(in.state.x), sin(in.state.x)); let out_ = normalize(way * q.x * leans + vec2f(-way.y, way.x) * q.y + vec2f(.0001, 0.));
  let falls = dot(out_, vec2f(-.50, .86)) * near.y; let heart = exp(-2.1 * r);
  var v = .24 + .44 * heart + .15 * falls * smoothstep(1.1, .3, r) + near.x * (.25 + .46 * heart) + deep.x * .10 * (1. - near.x) + .60 * exp(-40. * r * r) * (.4 + .6 * in.state.z);
  v += .30 * smoothstep(0., .09, in.state.w) * exp(-2.4 * in.state.w) * exp(-9. * abs(r - 1.1 * in.state.w));
  let body = smoothstep(1.02, .74, r + .30 * edge.r) * (.66 + .30 * heart);
  let strokes = near.x * smoothstep(1.34, .95, r + .35 * edge.g) * .95;
  var cover = max(body, strokes) * smoothstep(0., .25, open); var c = gild(clamp(v, 0., 1.));
  let far = in.own.x; c = mix(c, vec3f(.62, .28, .13), .42 * far); cover *= 1. - .30 * far;
  // What it throws on the air around it.
  let hangs = exp(-3.6 * max(r - .55, 0.)) * .20 * min(open, 1.) * (.8 + .8 * edge.g) * smoothstep(1.5, 1.1, r);
  return vec4f(c * cover + vec3f(.86, .44, .13) * hangs * (1. - cover), cover * .94) * edged(pixelOf(in.position) / frame.pixels);
}`;

/** What a weapon leaves on its way: from the middle of that to both sides, when it passed there, how far that is from its beginning, and 1 and more for gold, with how strong it is behind the point. It is below 0 for a swing, the point of which is at the far side. */
const WAKES = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec4f, @location(1) p: vec2f }
@vertex fn vertex(@location(0) spot: vec4f, @location(1) more: vec4f) -> Between { let p = spot.xy + spot.zw * more.x; return Between(clip(its.origin + p * frame.scale), more, p); }`;
/** One stroke of the brush: loaded and hot where the weapon has just been, and dry where it came from. Which stroke it is stands before the length, in thousands. */
const WAKE = `
${FIELD}
${DUSK}
${BRUSHED}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let age = its.since - in.at.y; if (age < 0. || age > .62) { return vec4f(0.); }
  let gold = step(.5, abs(in.at.w)); let strength = fract(abs(in.at.w)) * 2.; let which = floor(in.at.z / 1000.); let along = in.at.z - 1000. * which;
  let swing = step(in.at.w, 0.); let lasts = mix(mix(.40, .52, gold), .24, swing); let left = clamp(1. - age / lasts, 0., 1.); if (left <= 0.) { return vec4f(0.); }
  // It opens behind the end of the shaft and closes again far behind.
  let narrow = mix(.16, 1., pow(left, .7)) * mix(mix(.30, 1., smoothstep(0., .05, age)), 1., swing) * smoothstep(0., 16., along);
  let sways = grain(vec2f(along * .012, .37 + in.at.w)).r; let side = (in.at.x + .22 * sways * (1. - swing) - swing * (1. - narrow)) / narrow;
  // Where it is thinner than a pixel it covers only a part of that. The less of its hairs it can show, the softer they are.
  let half = 1. / max(length(vec2f(dpdx(side), dpdy(side))), .001); let covers = clamp(half * (1. - abs(side)) + .5, 0., min(2. * half, 1.)); if (covers <= 0.) { return vec4f(0.); }
  let across = side * clamp(half / 4., 0., 1.); let level = max(0., log2(64. / half)) + .6 * swing; let blunt = .30 * clamp(level / 3., 0., 1.);
  // It is torn into its hairs as it runs dry, and a swing is on its inner side from the beginning.
  let dry = max(pow(1. - left, .8), swing * (.06 + .32 * (1. - side))); let hairs = stroke(picture, which, .02 + .95 * dry, clamp(across, -.98, .98), level); let ink = smoothstep(mix(.10, .62, dry) - blunt, mix(.42, .86, dry) + blunt, hairs - .30 * across * across * (1. - swing));
  // The hottest paint lies in the middle, and is streaked like all of it.
  let streaks = smoothstep(.45, .95, hairs + .5 * grain(vec2f(along * .006, across * .9 + in.at.w)).g); let core = smoothstep(.25, 1., streaks * (1.25 - 1.5 * abs(across + .3 * sways))) * pow(left, 2.4) * (1. - swing);
  let hot = pow(left, 2.2) * mix(.55, 1., streaks); let lit = dusk(in.p);
  let fire = mix(mix(mix(vec3f(.80, .52, .20), vec3f(.50, .150, .040), lit), mix(vec3f(1., .80, .40), vec3f(1., .60, .18), lit), hot), vec3f(1., .965, .82), core);
  let silver = mix(mix(mix(vec3f(.70, .72, .70), vec3f(.52, .58, .66), lit), mix(vec3f(.93, .94, .92), vec3f(.80, .89, .98), lit), hot), vec3f(.97, .99, 1.), core);
  let a = max(ink * mix(mix(.30, .62, gold), .94, hot), .9 * core) * covers * strength * smoothstep(0., .22, left);
  return vec4f(mix(silver, fire, gold) * a, a * mix(.92, .86, lit * gold)) * edged(pixelOf(in.position) / frame.pixels);
}`;

/** `strike` is where edge meets edge, along which line and how hard; `goes` is how long ago, for how many seconds they slide along each other then, and how far. */
const STRUCK = `
fn slid(age: f32) -> vec2f { return its.strike.xy + its.goes.zw * clamp((age - ${float(HOLDS.slides)}) / max(its.goes.y, .01), 0., 1.) * step(.01, its.goes.y); }
fn luck(n: f32) -> f32 { return fract(sin(n * 91.7 + its.strike.x * 3.1) * 4375.85); }`;
const STRIKE = `
${STRUCK}
struct Between { @builtin(position) position: vec4f, @location(0) p: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let reach = 30. * its.strike.w; let p = (corner * 2. - 1.) * reach; let way = vec2f(cos(its.strike.z), sin(its.strike.z));
  return Between(clip(its.origin + (slid(its.goes.x) + way * p.x + vec2f(-way.y, way.x) * p.y) * frame.scale), p / its.strike.w);
}`;
/** The contact: a blade of light across both weapons and a longer one along them. It stands still for an instant, then it is sheared off along the line in streaks. It is never round. */
const CONTACT = `
${EDGES}
${BRUSHED}
fn needle(p: vec2f, from_: f32, to_: f32, wide: f32) -> f32 {
  let u = (p.x - from_) / max(to_ - from_, .01); if (u <= 0. || u >= 1.) { return 0.; }
  let w = wide * min(u * 3.5, 1.) * (1. - u); let one = 1. / (frame.scale * its.strike.w); let thick = max(w, one); let shape = smoothstep(thick, thick * .25, abs(p.y)) * min(w / one, 1.);
  // A broad one shows the hairs of the brush.
  let hairs = stroke(picture, floor(luck(wide * 53. + from_) * 4.99), u, p.y / thick, max(0., log2(32. * one / thick))); return shape * mix(1., hairs, smoothstep(2.5, 6., w / one) * smoothstep(.08, .4, u));
}
fn turned(p: vec2f, angle: f32) -> vec2f { let c = cos(angle); let s = sin(angle); return vec2f(p.x * c + p.y * s, p.y * c - p.x * s); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let age = its.goes.x; let slides = its.goes.y; let holds = ${float(HOLDS.lets)} + slides; let kind = i32(its.kind + .5);
  let comes = smoothstep(-.012, .035, age); let flies = max(age - holds, 0.); let dims = 1. - smoothstep(0., .30, flies);
  if (dims <= 0. || comes <= 0.) { return vec4f(0.); }
  let shut = 1. - smoothstep(0., .10, flies); let beat = mix(1., .55 + .45 * luck(floor(age * 30.)), step(.01, slides) * step(${float(HOLDS.lets)}, age));
  // No stroke of a brush is quite straight.
  let p = in.p + vec2f(0., (luck(3.) - .5) * .016 * in.p.x * in.p.x);
  // White in the middle, gold along the way of the gold and cool across it.
  var white = 0.; var warm = 0.; var cool = 0.; let long = 24. * comes; var many = 11; var fan = .42; var turns = 0.; var size_ = 1.;
  if (kind == 0) {
    // It glances off: everything is sheared off to one side, in a bow.
    let q = in.p + vec2f(0., .022 * in.p.x * in.p.x * sign(luck(7.) - .5));
    white += needle(-q, -3., long * 1.15, 1.0 * shut) + .7 * needle(turned(-q, .16), -1., long * .7, .7 * shut); many = 7; fan = .26; turns = 3.1416;
  } else if (kind == 1) {
    // Two edges lie on each other.
    let shifts = 1.1 + 5. * clamp((age - .1) / max(slides, .1), 0., 1.);
    white += needle(p - vec2f(-shifts, .55), -9., 9., .62) + needle(-(p - vec2f(shifts, -.55)), -9., 9., .62); many = 8; fan = .20; size_ = .7;
  } else if (kind == 2) {
    // It bursts up out of the heap.
    white += needle(-p, -1.5, long * .5, 1.05 * shut) + needle(p, -1.5, long * .9, .9 * shut); many = 11; fan = 1.5; size_ = .85;
  } else {
    let across = mix(12.5, 19., smoothstep(1.2, 1.5, its.strike.w)) * comes * shut;
    white += needle(p, -1.5, long, 1.05 * shut) + needle(-p, -1.5, long * .82, 1.05 * shut);
    // Only the two great weapons strike a light across their line.
    cool += (needle(turned(p, 1.62), -1., across, .62) + needle(-turned(p, 1.62), -1., across * .74, .62)) * smoothstep(1.3, 1.5, its.strike.w);
  }
  for (var i = 0; i < 11; i++) {
    if (i >= many) { break; }
    let n = f32(i); let half = select(f32(i & 1) * 3.1416, turns, kind == 0) + select(0., 1.1, kind == 2) * (1. - 2. * f32(i & 1)); let bend = (luck(n + 1.) - .5) * (fan + 1.1 * luck(n + 5.) * luck(n + 9.));
    let from_ = .6 + flies * (62. + 90. * luck(n + 13.)); let size = (4.5 + 11. * luck(n + 17.)) * size_ * comes * (1. + 2.2 * smoothstep(0., .1, flies)) * (.35 + .65 * dims);
    warm += needle(turned(p, half + bend), from_, from_ + size, .20 + .34 * luck(n + 21.) * shut);
  }
  let heart = smoothstep(1.7 * comes * shut + .01, .5 * comes * shut, length(p * vec2f(.55, 1.))) * select(1., .55, kind == 1);
  let light = (vec3f(1., .985, .95) * min(white + heart * 1.4, 1.5) + vec3f(1., .72, .32) * min(warm, 1.3) + vec3f(.72, .87, 1.) * min(cool, 1.)) * dims * beat;
  let veil = exp(-.34 * length(p * vec2f(.42, 1.))) * shut * comes * .34 * beat;
  let c = light + vec3f(1., .62, .30) * veil;
  return vec4f(c, clamp(max(c.r, c.b) * .72, 0., 1.)) * edged(pixelOf(in.position) / frame.pixels);
}`;
/** Sparks that shoot off both ways along the line, slow down in the air and fall, and a few cool splinters across it. */
const SPARKS_FLY = `
${STRUCK}
struct Between { @builtin(position) position: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) hue: vec4f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let splinter = step(.90, seed.w); let born = .115 + .05 * seed.x + its.goes.y * fract(seed.w * 7.31); let t = its.goes.x - born;
  let lasts = mix(.28 + .85 * seed.z * seed.z, .55 + .35 * seed.z, splinter); if (t <= 0. || t >= lasts) { return Between(vec4f(2., 2., 2., 1.), vec2f(0.), vec4f(0.)); }
  // What glances off throws nearly all of them one way, and what bursts throws them up.
  let ways = select(select(.56, .10, its.kind < .5), .5, its.kind > 1.5 && its.kind < 2.5); let half = step(ways, seed.x) * 3.1416 + select(0., 1.1, its.kind > 1.5 && its.kind < 2.5) * (1. - 2. * step(ways, seed.x)); let spread = (seed.y - .5) * (.55 + 1.5 * seed.z * seed.y);
  let angle = its.strike.z + mix(half + spread, half + 1.5708 + (seed.y - .5) * 1.5, splinter); let way = vec2f(cos(angle), sin(angle));
  let fast = mix(34. + 150. * seed.z * seed.z, 26. + 42. * seed.z, splinter) * sqrt(its.strike.w); let drag = mix(3.1, 1.3, splinter); let gone = exp(-drag * t);
  let at = slid(born) + way * fast * (1. - gone) / drag - vec2f(0., 27. * t * t); let moves = way * fast * gone - vec2f(0., 54. * t);
  let speed = length(moves); let u = moves / max(speed, .01); let left = 1. - t / lasts;
  let long = mix(.35 + .030 * speed, .34 + .50 * seed.y, splinter) * its.strike.w; let wide = max(mix(.13 + .16 * seed.y, .10 + .07 * seed.x, splinter) * sqrt(its.strike.w), .55 * frame.ratio / frame.scale);
  let spin = mix(0., 23. * t * (seed.y + .4), splinter); let c = cos(spin); let s = sin(spin); let a = vec2f(u.x * c - u.y * s, u.x * s + u.y * c);
  let q = corner * 2. - 1.; let p = at + a * q.x * long + vec2f(-a.y, a.x) * q.y * wide * mix(1., .35 + .65 * abs(cos(spin * 1.7)), splinter);
  let hot = mix(mix(vec3f(.62, .13, .03), vec3f(1., .53, .13), smoothstep(0., .45, left)), vec3f(1., .93, .68), smoothstep(.45, .95, left)); let cold = mix(vec3f(.36, .50, .66), vec3f(.92, .97, 1.), abs(cos(spin * 1.7)));
  return Between(clip(its.origin + p * frame.scale), q, vec4f(mix(hot, cold, splinter), smoothstep(0., .30, left) * .98 + splinter * 1.002));
}`;
const SPARK_FLIES = `
${COVERS}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let one = max(fwidth(in.q.y), .001); let splinter = step(1.001, in.hue.a);
  let streak = covers(in.q.y, (.5 + .5 * in.q.x) * .62, one) * smoothstep(1., .72, in.q.x); let sliver = covers(in.q.y, (1. - abs(in.q.x + .25) / 1.25) * .78, one);
  let a = mix(streak * in.hue.a, sliver * (in.hue.a - 1.) * .8, splinter); return vec4f(in.hue.rgb * a, a * .55);
}`;

/** Dust thrown up, as it was painted. `place` is where its foot stands, half its width and when it comes; `form` how long it lasts, a number of its own, which of the twelve it is, and how thick it is, below 0 if it is turned round. */
const BILLOWS = `
const ROWS = ${vector(...DUST.rows)}; const SHEET = ${vector(...DUST.size)};
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) p: vec2f,
  @location(2) @interpolate(flat) cell: vec4f, @location(3) @interpolate(flat) how: vec4f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) place: vec4f, @location(2) form: vec4f) -> Between {
  let t = its.since - place.w; if (t <= 0. || t >= form.x) { return Between(vec4f(2., 2., 2., 1.), vec2f(0.), vec2f(0.), vec4f(0.), vec4f(0.)); }
  let share = t / form.x; let row = floor(form.z / 4.); let rows = select(select(vec2f(0., ROWS.x), vec2f(ROWS.x, ROWS.y), row > .5), vec2f(ROWS.x + ROWS.y, ROWS.z), row > 1.5);
  // It shoots up, stands for a moment and sinks. A jet falls back the farthest, and a front spreads the most and rolls on.
  let up = 1. - pow(1. - min(share * select(3.4, 2.7, row == 1.), 1.), 3.); let sinks = smoothstep(.34, 1., share);
  let tall = up * (1. - select(select(.22, .52, row == 1.), .30, row == 2.) * sinks); let wide = mix(.46, 1., 1. - pow(1. - min(share * 2.6, 1.), 2.)) + select(.14, .26, row == 2.) * share;
  let across = SHEET.x / 4.; let odd = fract(form.y * vec2f(7.3, 13.7)); let high = 2. * place.z * rows.y / across * tall * mix(.72, 1.3, odd.x); let p = place.xy + vec2f((corner.x * 2. - 1.) * place.z * wide * mix(.8, 1.2, odd.y) + select(0., .5 * place.z * share * sign(form.w), row == 2.), (corner.y - .06) * high);
  return Between(clip(its.origin + p * frame.scale), vec2f(select(corner.x, 1. - corner.x, form.w < 0.), corner.y), p, vec4f((form.z - 4. * row) * across, rows.x, across, rows.y), vec4f(share, form.y, row, abs(form.w)));
}`;
/** Its tones, lit from the gorge in the dusk and from above by day. Towards its rim the paint gets thinner and not darker. */
const DUST_TONES = `
fn toned(ink: f32) -> f32 { return mix(.64, ink, smoothstep(.10, .42, ink)); }
fn dusted(light: f32, near: f32, d: f32) -> vec3f {
  let mid = smoothstep(.36, .56, light); let high = smoothstep(.56, .82, light); let peak = smoothstep(.82, .98, light);
  let red = mix(mix(mix(mix(vec3f(.206, .150, .165), vec3f(.340, .184, .154), near), mix(vec3f(.322, .226, .228), vec3f(.500, .272, .208), near), mid), mix(vec3f(.480, .340, .315), vec3f(.760, .440, .300), near), high), mix(vec3f(.660, .480, .420), vec3f(1., .690, .480), near), peak);
  let sand = mix(mix(vec3f(.50, .50, .48), vec3f(.62, .61, .58), mid), mix(vec3f(.75, .73, .69), vec3f(.89, .87, .82), peak), high);
  return mix(sand, red, d);
}`;
const BILLOW = `
${FIELD}
${DUSK}
${DUST_TONES}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let share = in.how.x; let seed = in.how.y; let rolls = step(1.5, in.how.z); let jet = step(.5, in.how.z) - rolls; let at = in.at;
  // The strokes are carried on: a jet's along themselves, those of a front round and round.
  let size = in.cell.zw / in.cell.w; let drifts = grain(at * size * vec2f(.21, mix(.21, .07, jet)) + seed * vec2f(7.3, 3.7) - vec2f(0., .10 + .22 * jet) * share); let small = grain(at * size * vec2f(.62, mix(.62, .21, jet)) + seed * vec2f(2.9, 9.1) - vec2f(0., .3 * share));
  let turn = 6.2832 * (at.x * 1.6 * size.x + share * .7 + seed); let swirl = rolls * vec2f(cos(turn), sin(turn)) * .035 * smoothstep(0., .5, at.y);
  let bend = (drifts.rg * vec2f(.24, .18) + small.rg * .05) * (.10 + .75 * share) * smoothstep(0., .22, at.y) + swirl * (.3 + share);
  let spot = clamp(at + bend, vec2f(.006), vec2f(.994)); let level = max(0., log2(in.cell.w * fwidth(at.y)));
  let place = (in.cell.xy + vec2f(spot.x, 1. - spot.y) * in.cell.zw) / SHEET; let ink = textureSampleLevel(picture, clamped, place, level).r;
  // It wears away from its thin and dark parts, and the last to go are the lit crests.
  let worn = .5 + .95 * drifts.b + .22 * small.b + .30 * ink; let gone = mix(-.55, 1.12, smoothstep(.20, 1., share));
  // Its foot is lost in the dust on the ground.
  let foot = smoothstep(.0, mix(.36, .16, jet), at.y - .05 + .16 * small.r);
  // Its outline is soft, and only within it one sees the brush.
  let cloud = textureSampleLevel(picture, clamped, place, level + 2.6).r;
  let cover = smoothstep(.03, .42, cloud) * mix(.72, 1., smoothstep(.1, .4, ink)) * smoothstep(gone, gone + .52, worn) * foot; if (cover <= .01) { return vec4f(0.); }
  let d = dusk(in.p); let near = exp(-length(SUN - in.p) / 80.);
  let tone = mix(.60, toned(ink), .74 * in.how.w) * (1. - .12 * share) + .10 * drifts.g;
  return vec4f(dusted(tone, near, d) * edged(pixelOf(in.position) / frame.pixels), 1.) * cover * mix(.90, .56, share) * in.how.w;
}`;

/**
 * The blow of the two great weapons drives a wall of dust out over the ground. It is the painted front, laid around a ring that widens, so its rolls grow with it: `blast` is how long ago that was. Of a spot the eye meets first the near side
 * of the ring and then the far one, and there are two rings, one close behind the other, so that no gap goes through.
 */
const ROLLING = `
${FIELD}
${DUSK}
${DUST_TONES}
${FOOT}
${RING}
const ROWS = ${vector(...DUST.rows)}; const SHEET = ${vector(...DUST.size)};
fn wall(p: vec2f, round: f32, high: f32, side: f32, ahead: f32, age: f32, row: vec2f) -> vec2f {
  let d = p - MIDDLE; var u = clamp(d.x / round, -1., 1.); var up = (d.y - side * FLAT * round * sqrt(1. - u * u)) / high;
  // Its crest leans outwards and is torn, and so is what one sees of it from the end.
  let torn = grain(vec2f(d.x * .004 + side * .3 + ahead, clamp(up, 0., 1.) * .11 + .2 * age)).rg; let at = round * (1. + .05 * smoothstep(0., 1., up) + .13 * torn.r);
  u = d.x / at; if (abs(u) >= 1.) { return vec2f(0.); }
  let deep = sqrt(1. - u * u); up = (d.y - side * FLAT * at * deep) / high; if (up <= 0. || up >= 1.) { return vec2f(0.); }
  // Two times four forms go around it.
  let around = atan2(side * deep, u) / 6.2832 * 8. + ahead; let drifts = grain(vec2f(around * .23 + ahead, up * .20 - .22 * age)); let small = grain(vec2f(around * .71, up * .55 - .5 * age + ahead));
  let turn = 6.2832 * (around * 2.3 + age * 1.1); let bend = drifts.rg * vec2f(.34, .30) * (.4 + .7 * age) + small.rg * .06 + vec2f(cos(turn), sin(turn)) * .035 * up;
  let form = around + bend.x; let which = floor(form) - 4. * floor(floor(form) / 4.); let cell = vec2f((which + clamp(fract(form), .01, .99)) / 4., (row.x + row.y * (1. - clamp(up * .92 + .03 + bend.y * smoothstep(0., .3, up), .01, .99))) / SHEET.y);
  let level = max(0., log2(SHEET.x * 2. / (6.2832 * at * max(deep, .06) * frame.scale)));
  let ink = textureSampleLevel(picture, clamped, cell, level).r; let cloud = textureSampleLevel(picture, clamped, cell, level + 2.2).r;
  let worn = .5 + .85 * drifts.b + .40 * small.b + .30 * ink; let gone = mix(-.35, 1.1, smoothstep(.25, 1.7, age));
  // Between the forms there is dust as well, low on the ground.
  let low = smoothstep(.70, .34, up + .6 * drifts.g + .3 * small.r); let paint = smoothstep(.03, .40, cloud) * mix(.75, 1., smoothstep(.1, .4, ink));
  return vec2f(max(paint, .92 * low) * smoothstep(gone, gone + .34, worn + .25 * low) * smoothstep(0., .16, up + .08 * small.g) * smoothstep(1., .95, abs(u)), mix(.42 + .5 * small.b + .3 * up, mix(.60, toned(ink), .78), paint) + .16 * drifts.g);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position); let p = placed(pixel); let age = its.blast; let round = driven(age); let high = 9. + 19. * smoothstep(0., .8, age);
  let far = length((p - MIDDLE) / vec2f(1., FLAT)); if (far > round * 1.2 + high / FLAT + 2. || far < round * .7 - high / FLAT - 2.) { return vec4f(0.); }
  let d = dusk(p); let near = exp(-length(SUN - p) / 85.); let hides = smoothstep(-1., 1.5, inside(p));
  var c = vec4f(0.);
  // For a moment it is lit from its midst.
  let struck = .20 * exp(-4. * age);
  for (var i = 0; i < 5; i++) {
    // The far side first, then three rings on the near one, the widest at last. High bursts stand up behind the rolls at the front.
    let side = select(-1., 1., i < 2); let ring = select(f32(i - 2) * .5, f32(i), i < 2); let bursts = ring > .3 && ring < .7;
    let met = wall(p, round * mix(.78, 1., ring), high * select(mix(.80, 1., ring), 1.55, bursts), side, ring * 1.37 + .2, age, select(vec2f(ROWS.x + ROWS.y, ROWS.z), vec2f(0., ROWS.x), bursts));
    let a = met.x * mix(.66, .92, ring) * select(1., (1. - hides) * .86, i < 2) * foot(p - vec2f(0., .4 * high)); c = vec4f(dusted(met.y * mix(.84, 1., ring) + struck, near, d), 1.) * a + c * (1. - a);
  }
  return c * vec4f(vec3f(edged(pixel / frame.pixels)), 1.) * smoothstep(1.75, 1., age);
}`;

/** The rest of the fight, far off: a stroke of gold and one of silver that meet, and the glint where they do. Where that happens moves with the fortunes of the fight. */
const EXCHANGES = `
struct Between { @builtin(position) position: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) how: vec3f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) way: vec4f, @location(2) when: vec4f) -> Between {
  let t = its.since - when.x; let kind = when.z; let q = corner * 2. - 1.; let path = way.zw - way.xy; let long = length(path); let u = path / max(long, .01); let v = vec2f(-u.y, u.x);
  if (kind > 1.5) {
    if (t < 0. || t > .20) { return Between(vec4f(2., 2., 2., 1.), vec2f(0.), vec3f(0.)); }
    let size = when.w * (1.1 + 1.5 * smoothstep(0., .04, t)) * (1. - smoothstep(.06, .20, t)); return Between(clip(its.origin + (way.zw + (u * q.x + v * q.y) * size) * frame.scale), q, vec3f(kind, 1., when.w));
  }
  let gone = t + when.y; let dies = .16; if (gone < 0. || t > dies) { return Between(vec4f(2., 2., 2., 1.), vec2f(0.), vec3f(0.)); }
  let head = pow(clamp(gone / when.y, 0., 1.), 1.7) * long; let back = max(head - long * mix(.50, .34, kind), 0.); let tail = mix(back, head, smoothstep(0., dies, t));
  let wide = max(when.w * mix(.34, .24, kind), .7 * frame.ratio / frame.scale); let p = way.xy + u * mix(tail - .3, head + .3, corner.x) + v * q.y * wide;
  return Between(clip(its.origin + p * frame.scale), vec2f(corner.x, q.y), vec3f(kind, 1. - smoothstep(0., dies, t), when.w));
}`;
const EXCHANGE = `
${BRUSHED}
${COVERS}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = in.q; let one = fwidth(q.y);
  if (in.how.x > 1.5) {
    let bow = q.y + .22 * q.x * q.x - .08; let dash = covers(bow, .20 * (1. - abs(q.x)), one); let second = .8 * covers(q.y + .55 * q.x - .1, .10 * (1. - 1.5 * abs(q.x + .15)), one); let a = clamp(dash + second, 0., 1.);
    return vec4f(mix(vec3f(1., .82, .50), vec3f(.94, .97, 1.), second) * a, a * .7);
  }
  // A blade with its trail: pointed, widest behind the point, and running dry.
  let wide = min((1. - q.x) * 5., 1.); let hairs = stroke(picture, floor(in.how.z * 5.), 1. - q.x, q.y / max(wide, .02), max(0., log2(32. * one)));
  let a = mix(covers(q.y, wide * q.x, one), hairs, smoothstep(.5, .1, one)) * smoothstep(.0, .5, q.x) * in.how.y;
  let gold = mix(vec3f(.80, .34, .07), vec3f(1., .86, .50), q.x * q.x); let silver = mix(vec3f(.40, .47, .56), vec3f(.88, .95, 1.), q.x * q.x);
  return vec4f(mix(gold, silver, in.how.x) * a, a * .6);
}`;

/**
 * The ranks of the counter. Each comes out of the sand with its point first, flies to its place beside the open lane and goes on with the line of the fight. It hangs there while the two great weapons are in contact. When all is over it turns
 * over and strikes the ground from which it came, stands there quivering, and then the sand takes it. `rank` is where that is, how long it is and how far off; `flies` when it comes and when it goes home, and its place in the air.
 */
const RANKS = `
const FINE = ${float(SHEET.fine)};
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) p: vec2f, @location(2) @interpolate(flat) cell: vec4f, @location(3) @interpolate(flat) ground: vec4f, @location(4) @interpolate(flat) how: vec4f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) rank: vec4f, @location(2) flies: vec4f, @location(3) own: vec3f) -> Between {
  let t = its.since; let stops = ${float(DUEL_TIME.meets)}; let goes = ${float(DUEL_TIME.parts)}; let clock = select(max(stops, t - (goes - stops)), t, t < stops);
  let gone = ${float(0.7)} + .25 * own.x; let rises = clamp((clock - flies.x) / gone, 0., 1.); let falls = clamp((t - flies.y) / ${float(RANK_TIME.falls)}, 0., 1.);
  let landed = max(t - flies.y - ${float(RANK_TIME.falls)}, 0.); if (rises <= 0. || landed >= ${float(RANK_TIME.stands + RANK_TIME.sinks)} || rank.z * frame.scale < its.least) { return Between(vec4f(2., 2., 2., 1.), vec2f(0.), vec2f(0.), vec4f(0.), vec4f(0.), vec4f(0.)); }
  // It comes out steeply and bends over towards the enemy, as rankAt in life/duel.ts has it.
  let to = flies.zw - rank.xy; let share = pow(rises, 1.7); let aside = vec2f(-to.y, to.x) * own.z;
  let runs = to + aside * (1. - 2. * share); let heads = atan2(runs.y, runs.x); let first = to + aside;
  let on = 9. * smoothstep(0., 1., (clock - flies.x - gone) / 1.6) + .5 * sin(3. * clock + 20. * own.x) * step(1., rises);
  // The blow reaches the nearest first. It throws each of them back, and from there it tumbles down.
  let off = flies.zw - ${vector(...LANE.through)}; let struck = max(t - goes - length(off) / 260., 0.); let shaken = 1. - exp(-3.2 * struck); let away = normalize(off + vec2f(.01, 0.));
  // At first all of it is still in the ground.
  var at = rank.xy + to * share + aside * share * (1. - share) + vec2f(cos(heads), sin(heads)) * (on - ${float(AHEAD)} * rank.z * (1. - smoothstep(0., .25, rises))) + away * shaken * (9. + 17. * own.x) - vec2f(0., 7. * struck * struck); let turn = smoothstep(0., .62, falls);
  let stuck = -1.5708 - .3 * (own.x - .5) + .09 * sin(44. * landed) * exp(-7. * landed); let deep = .32 + .8 * smoothstep(${float(RANK_TIME.stands)}, ${float(RANK_TIME.stands + RANK_TIME.sinks)}, landed);
  at = mix(at, rank.xy - vec2f(cos(stuck), sin(stuck)) * (${float(AHEAD)} - deep) * rank.z, falls * falls * falls) + vec2f(0., 6. * falls * (1. - falls)); let tip = mix(heads + (own.x - .5) * 5.5 * shaken * (1. + .6 * struck), stuck, turn);
  let kind = own.y * 4.; let cell = select(select(select(${vector(...SHEET.cells.olive)}, ${vector(...SHEET.cells.grey)}, kind > 1.), ${vector(...SHEET.cells.brown)}, kind > 2.), ${vector(...SHEET.cells.tassel)}, kind > 3.3);
  let unit = rank.z / (cell.z / FINE); let along = vec2f(cos(tip), sin(tip)); let roll = cos(own.x * 17. + 5. * share + 6. * turn); let slim = max(abs(roll), .30);
  let speed = (1. - step(1., rises)) * smoothstep(.2, .9, rises); let q = vec2f(corner.x - .4, corner.y - .5); let tail = select(1., 1. + 2.2 * speed, corner.x < .5);
  let p = at + along * (q.x * tail) * rank.z + vec2f(-along.y, along.x) * q.y * cell.w / FINE * unit * slim;
  // Where it leaves the ground, and where it goes in again.
  let home = select(vec4f(rank.xy, normalize(first)), vec4f(rank.xy, 0., 1.), falls > .3);
  return Between(clip(its.origin + p * frame.scale), vec2f(corner.x, 1. - corner.y), p, cell, home, vec4f(rank.w, tip, speed, 0.));
}`;
const RANK = `
${FIELD}
${DUSK}
${VEILS}
const SHEET = ${vector(...SHEET.size)};
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let level = max(0., log2(in.cell.w * fwidth(in.at.y)) - .4); let ink = textureSampleLevel(picture, clamped, (in.cell.xy + clamp(in.at, vec2f(.01), vec2f(.99)) * in.cell.zw) / SHEET, level);
  var cover = ink.a * smoothstep(-.1, .5, dot(in.p - in.ground.xy, in.ground.zw)); if (cover <= .01) { return vec4f(0.); }
  let paint = ink.rgb / max(ink.a, .02); let d = dusk(in.p); let to = SUN - in.p; let near = exp(-length(to) / 95.);
  // Every one of them has an edge that is lit on the side of the glow and no broader than a line. Farther off they sink into the haze.
  let along = vec2f(cos(in.how.y), sin(in.how.y)); let glow = to / max(length(to), 1.); let thin = max(3., 1.4 * exp2(level));
  let edge = 1. - smoothstep(.0, .55, textureSampleLevel(picture, clamped, (in.cell.xy + clamp(in.at, vec2f(.01), vec2f(.99)) * in.cell.zw + vec2f(dot(glow, along), -dot(glow, vec2f(-along.y, along.x))) * thin) / SHEET, level).a);
  // Against the light at the end of the gorge they are dark shapes with a burning edge, beside it dull steel.
  let away = (in.p - SUN) / vec2f(48., 40.); let against = max(exp(-dot(away, away)), .85 * veils(in.p, its.since - ${float(DUEL_TIME.counter)}));
  let iron = paint * mix(vec3f(.42, .37, .42), vec3f(.150, .090, .090), against) + vec3f(1., .50, .22) * edge * (.12 + .62 * near + .30 * against) + vec3f(.62, .74, .87) * (edge * .40 + smoothstep(.50, .80, dot(paint, LUMA)) * .42) * (1. - against) * (1. - .5 * near);
  var c = mix(paint * .95, iron, d); c = mix(c, mix(vec3f(.56, .60, .61), mix(mix(vec3f(.27, .150, .150), vec3f(.60, .26, .16), near), vec3f(.36, .130, .090), against), d), in.how.x);
  let drawn = in.how.z; c = mix(c, mix(vec3f(.80, .86, .90), mix(vec3f(.58, .66, .75), vec3f(.95, .52, .26), against), d), drawn * (.22 + .50 * smoothstep(.45, .75, dot(paint, LUMA))) * (1. - .7 * in.how.x));
  cover *= 1. - drawn * smoothstep(.55, .0, in.at.x) * (.6 + grain(vec2f(in.at.x * .1, in.at.y * .8 + in.ground.x)).r);
  return vec4f(c * edged(pixelOf(in.position) / frame.pixels), 1.) * cover;
}`;

/**
 * Sand that the wind carried over the canyon and that stops in the air, still in the long streaks in which it blew. `own` is where a grain hangs, how large it is and a number of its own. `blows` is how far it has still to go. The blast
 * sweeps it out, and with the daylight it comes down.
 */
const HANGING = `
struct Between { @builtin(position) position: vec4f, @location(0) q: vec2f, @location(1) p: vec2f, @location(2) @interpolate(flat) shows: vec3f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) own: vec4f) -> Between {
  let t = its.since; let floats = vec2f(sin(t * .7 + own.w * 40.), cos(t * .6 + own.w * 71.)) * .22; let luck = fract(own.w * 17.3); let wisp = step(own.z, 0.);
  let blast = its.blast; let off = own.xy - vec2f(${float(BLAST.middle[0])}, 4.); let far = length(off * vec2f(1., 1.7)); let swept = smoothstep(far - 14., far + 10., blast) * step(.1, blast);
  let drops = max(t - ${float(DUEL_TIME.dawn[0] + .4)} - 1.2 * luck, 0.);
  let p = own.xy - vec2f(1., -.16) * its.blows * (.8 + .4 * own.w) + floats + normalize(off + vec2f(.01)) * swept * (26. + 30. * luck) * vec2f(1., .6) - vec2f(0., 5. * drops * drops) * (1. - wisp);
  let moves = its.speed * (.8 + .4 * own.w); let q = corner * 2. - 1.; let way = vec2f(.988, -.156);
  let size = mix(max(own.z * frame.scale, .55 * frame.ratio), -own.z * frame.scale * (.10 + .10 * luck), wisp); let long = mix(size * (1.35 + 1.5 * luck * luck + .05 * moves), -own.z * frame.scale * (1. + .012 * moves), wisp);
  let shows = smoothstep(0., .5, t) * (1. - smoothstep(.2, 1., drops)) * (1. - mix(.8, 1., wisp) * swept) * mix(min(1., own.z * frame.scale / (.55 * frame.ratio)), 1., wisp);
  return Between(clip(its.origin + p * frame.scale + way * q.x * long + vec2f(-way.y, way.x) * q.y * size), q, p, vec3f(shows, luck, wisp));
}`;
const HANGS = `
${FIELD}
${DUSK}
${BRUSHED}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let d = dusk(in.p); let near = exp(-length((SUN - in.p) / vec2f(1.2, 1.)) / 60.); let c = mix(vec3f(.86, .77, .60), mix(vec3f(.46, .25, .19), vec3f(1., .68, .40), min(near * 1.5 + .3 * in.shows.y, 1.)), d);
  if (in.shows.z > .5) {
    let ink = stroke(picture, select(3., 7., in.shows.y > .45), .5 - .5 * in.q.x, in.q.y, max(0., log2(64. * fwidth(in.q.y))) + 1.5) * smoothstep(1., .35, abs(in.q.x));
    return vec4f(c, 1.) * ink * in.shows.x * mix(.30, .11 + .22 * near, d);
  }
  let a = smoothstep(1., .3, dot(in.q, in.q)) * in.shows.x * mix(.40, .34 + .62 * near, d); return vec4f(c, 1.) * a;
}`;

export const STAGES = {
  sundown: [RAYS, SUNDOWN], afterglow: [RECTANGLE, AFTERGLOW], arms: [ARMS, STEEL], bared: [THROUGH, BARED], gleaming: [RECTANGLE, GLEAMING],
  gates: [GATES, GATE_OF_GOLD], wakes: [WAKES, WAKE], billows: [BILLOWS, BILLOW], rolling: [RECTANGLE, ROLLING], exchanges: [EXCHANGES, EXCHANGE],
  ranks: [RANKS, RANK], hanging: [HANGING, HANGS], strike: [STRIKE, CONTACT], scatter: [SPARKS_FLY, SPARK_FLIES],
} satisfies Stages;
