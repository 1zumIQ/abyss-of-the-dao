import { CLOSING, GRAVITY, TIDES } from '../../life/kun';
import { float, GEOGRAPHY } from './numbers';

/** Height and breaking energy in two consecutive frames. No state is carried between draws.
 * The upper half of each cell holds signed heights in steps of two world units. Both planes have the same footprint. */
export const LEVELS = `
const SWELL_SIZE = vec2f(${float(TIDES.across)}, ${float(TIDES.depth)});
const TILT = ${float(TIDES.tilt)};
const UP = ${float(Math.sqrt(1 - TIDES.tilt ** 2))};
fn project(at: vec2f, h: f32) -> vec2f {
  return its.tide.xy + vec2f(at.x, at.y * TILT + h * UP);
}
const CELL = vec2f(${float(TIDES.width)}, ${float(TIDES.height)});
const GRID = vec2f(${float(TIDES.columns)}, ${float(TIDES.rows * 2)});
fn cellAt(index: f32) -> vec2f {
  let row = floor(index / GRID.x);
  return vec2f(index - row * GRID.x, row * 2.) / GRID;
}
fn betweenFrames(a: vec2f, b: vec2f, uv: vec2f, fraction: f32) -> f32 {
  return mix(textureSampleLevel(home, clamped, a + uv, 0.).r, textureSampleLevel(home, clamped, b + uv, 0.).r, fraction);
}
fn waterUV(at: vec2f) -> vec2f { return at * vec2f(1., -1.) / SWELL_SIZE + .5; }
fn insideCell(uv: vec2f) -> vec2f { return clamp(uv, .5 / CELL, 1. - .5 / CELL); }
fn heightAt(a: vec2f, b: vec2f, uv: vec2f, fraction: f32) -> f32 {
  return betweenFrames(a, b, insideCell(uv) / GRID, fraction) * 510. - 256.;
}
fn liftAt(a: vec2f, b: vec2f, uv: vec2f) -> f32 {
  return heightAt(a, b, uv, fract(its.tide.z)) * its.tide.w;
}
fn launchHeight(at: vec2f, age: f32) -> f32 {
  let start = max(.0, its.tide.z - ${float(TIDES.rate)} * age);
  return heightAt(cellAt(floor(start)), cellAt(floor(start) + 1.), waterUV(at), fract(start));
}
// Use the same sea level for the displaced surface, the fish's waterline and the spindrift.
fn levelAt(at: vec2f) -> f32 {
  let i = floor(its.tide.z);
  return liftAt(cellAt(i), cellAt(i + 1.), waterUV(at));
}
`;

/** A mask at the final pixel, including the small stacks off the two capes. The projection can put a crest nearer the rocks than its foot. */
export const COAST = `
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

/** Draw the displaced surface from far to near. Slopes are measured before foreshortening. */
export const ROLLERS = `
${COAST}
${LEVELS}
struct Between {
  @builtin(position) position: vec4f, @location(0) plane: vec2f, @location(1) world: vec2f,
  @location(2) slope: vec2f, @location(3) wave: vec4f,
}
@vertex fn vertex(@location(0) uv: vec2f) -> Between {
  let a = cellAt(floor(its.tide.z)); let b = cellAt(floor(its.tide.z) + 1.);
  let plane = (uv - .5) * SWELL_SIZE * vec2f(1., -1.);
  let rest = project(plane, 0.);
  let room = offRock(rest);
  let high = liftAt(a, b, uv);
  let dx = vec2f(1.21 / CELL.x, 0.); let dz = vec2f(0., 1.21 / CELL.y);
  let right = liftAt(a, b, uv + dx); let left = liftAt(a, b, uv - dx);
  let north = liftAt(a, b, uv - dz); let south = liftAt(a, b, uv + dz);
  let slope = vec2f(right - left, north - south) * CELL / (2.42 * SWELL_SIZE);
  let curvature = high - .25 * (right + left + north + south);
  let foam = betweenFrames(a, b, (insideCell(uv) + vec2f(0., 1.)) / GRID, fract(its.tide.z));
  let jitter = textureSampleLevel(grainMap, tiled, (plane + slope * 24.) * .00392 + vec2f(.043, .05) * its.tide.z / ${float(TIDES.rate)}, 1.3).rb - .5;
  let height = (high - .28 * curvature + (29. * jitter.x + 15. * jitter.y) * foam) * smoothstep(.38, .81, room);
  let sunward = vec2f(-.62, -.79) / SWELL_SIZE;
  let shadow = max(liftAt(a, b, uv + sunward * 51.) - 34., liftAt(a, b, uv + sunward * 116.) - 78.);
  let shade = smoothstep(-19., 82., shadow - high);
  let direction = plane / sqrt(dot(plane, plane) + 39000.);
  let drift = (slope * (26. / (1. + length(slope))) + direction * (.48 * height)) * smoothstep(.35, .71, room);
  let world = project(plane + drift, height);
  let pixel = frame.pixels * .5 + (world - frame.camera.xy) * frame.scale;
  return Between(clip(pixel), plane, world, slope, vec4f(height, foam, curvature, shade));
}
`;

/** Air that has just turned over at the crest joins the column. It follows that edge in projection. */
export const WHITECAPS = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let ridge = smoothstep(-.34, 4.4, in.wave.z);
  let slide = smoothstep(.09, .64, length(in.slope));
  let turns = smoothstep(.18, .69, in.wave.y) * smoothstep(17., 62., in.wave.x);
  let lip = turns * (.15 + .62 * ridge + .31 * slide) * (1. - smoothstep(5080., 5450., distance(in.world, MIDDLE)));
  return vec4f(0., 0., lip, 0.);
}
`;

/** Pockets of clear water open in the foam where the sheet stretches. They share an edge as they join. */
const AERATION = `
fn pockets(q: vec2f) -> vec2f {
  let cell = floor(q);
  let within = q - cell;
  var distance_ = 1.;
  for (var i = 0; i < 4; i++) {
    let corner = vec2f(f32(i & 1), f32(i >> 1));
    let random = textureSampleLevel(grainMap, tiled, (cell + corner) * vec2f(.379, .227), 1.7) - .5;
    let centre = corner + .74 * random.rg;
    let size = .266 + .31 * random.b;
    let d = length((within - centre) * vec2f(1. + .53 * random.a, 1. - .42 * random.a)) - size;
    let merge = max(.0, .16 - abs(distance_ - d));
    distance_ = min(distance_, d) - merge * merge / .64;
  }
  return vec2f(1. - smoothstep(-.14, .09, distance_), 1. - smoothstep(.012, .13, abs(distance_)));
}
`;

/** A thin illuminated edge on a translucent face, deep blue in the trough. Foam travels with
 * the surface and breaks up in its own coordinates. The sky is broad, with a few short, bright reflections. */
export const BREAKERS = `
${AERATION}
@fragment fn fragment(in: Between, @builtin(front_facing) folded: bool) -> @location(0) vec4f {
  let h = in.wave.x;
  let froth = in.wave.y;
  let grade = length(in.slope);
  let shade = in.wave.w;
  let energy = smoothstep(2., 47., abs(h) + 61. * grade + 68. * froth);
  if (folded || energy <= 0.) { discard; }
  let shore = offRock(in.world);
  let ocean = smoothstep(.113, .52, shore) * smoothstep(.098, .29, offRock(project(in.plane, 0.)));
  let horizon = 1. - smoothstep(5120., 5530., distance(in.world, MIDDLE));
  if (ocean * horizon <= 0.) { discard; }
  let t = its.tide.z / ${float(TIDES.rate)};
  let direction = in.plane / sqrt(dot(in.plane, in.plane) + 59000.);
  let peak = smoothstep(2., 97., h);
  let hollow = smoothstep(4., 86., -h);
  let pitch = dot(in.slope, direction);
  let p = in.plane - direction * (.31 * h + 17. * t) + in.slope * 11.;
  let drift = textureSample(grainMap, tiled, mat2x2f(.87, .49, -.49, .87) * p / 813. + vec2f(.026, -.08) * t) - .5;
  let q = p + 68. * drift.rb;
  let curl = textureSample(grainMap, tiled, mat2x2f(.44, -.9, .9, .44) * q / 289. - vec2f(.09, .084) * t) - .5;
  let road = mix(q, (in.world - its.tide.xy) * vec2f(1., 1.63), .28) + 29. * curl.rg;
  let silk = textureSample(grainMap, tiled, mat2x2f(.83, .557, -.557, .83) * road / 107. + vec2f(.06, -.11) * t) - .5;
  let normal = normalize(vec3f(-in.slope - .174 * drift.gb - .181 * curl.ra - .139 * silk.ga, 1.));
  let facing = clamp(dot(normal, vec3f(0., -UP, TILT)), 0., 1.);
  let edge = pow(1. - facing, 3.);
  let light = clamp(.64 + .48 * in.slope.y - .31 * in.slope.x - .44 * shade + .21 * drift.r, .09, .99);
  let offset = (project(in.plane, 0.) - in.world - normal.xy * vec2f(65., 36.)) * smoothstep(.27, .71, shore);
  let here = (in.world - frame.camera.xy) * frame.scale / frame.pixels + .5;
  let sourceUV = here + offset * smoothstep(.22, .52, offRock(in.world + offset)) * frame.scale / frame.pixels;
  let ink = textureSampleLevel(scene, clamped, sourceUV, 1.42).rgb;
  let deep = ink * (.74 + .55 * light - .36 * hollow);
  let glass = vec3f(.048, .34, .419) * (.34 + .65 * light) * (peak + .31 * min(1., grade)) * (1. - .45 * shade);
  let sky = reflect(vec3f(0., UP, -TILT), normal);
  let sheen = pow(max(0., dot(sky, normalize(vec3f(-.46, .69, .63)))), 38.) * (.044 + .133 * peak);
  let water = deep + glass + vec3f(.24, .42, .56) * (.055 + .46 * edge) + vec3f(.46, .784, 1.) * sheen;
  // A crest only turns white along its lip. As it falls, the air opens into connected rafts and rivulets.
  let swirl = textureSample(grainMap, tiled, mat2x2f(.67, -.742, .742, .67) * (road + silk.gb * 13.) / 54. - .12 * t) - .5;
  let fleck = textureSample(grainMap, tiled, (road + 9. * silk.rb + 4. * swirl.ar) / 28. - vec2f(.16, .11) * t) - .5;
  let roll = .27 * drift.r + .22 * curl.b + .107 * silk.r;
  let ridge = 1. - smoothstep(.04, .73, abs(pitch + .11 + roll));
  let summit = smoothstep(10., 68., h + 22. * curl.g);
  let lip = summit * (.26 + .74 * ridge) * smoothstep(.08, .42, froth);
  let amount = smoothstep(.056, .78, froth);
  let thick = .64 * froth + .37 * lip;
  let pits = abs(curl.g + .45 * drift.r + .26 * silk.r + .16 * swirl.g + .077 * fleck.g);
  let torn = .29 * curl.a + .27 * silk.g + .23 * swirl.b + .145 * fleck.r;
  let rim = 1. - smoothstep(.033, .16, pits);
  let channels = smoothstep(.04, .26, pits + .21 * swirl.a);
  let crack = smoothstep(.1, .38, curl.b + .47 * silk.b + .26 * swirl.r);
  let rolling = smoothstep(.22, .79, thick + torn - .27 * crack + .13 * rim);
  let frothy = min(1., rolling + .44 * amount * rim + .16 * amount * (1. - channels));
  let pore = pockets(mat2x2f(.87, .49, -.49, .87) * (road + silk.ra * 17. + swirl.ba * 6.) / 54.);
  let trail = (1. - .41 * rolling) * smoothstep(.09, .36, amount);
  let white = clamp(.19 * amount + .71 * frothy + (.24 * pore.y - .38 * pore.x) * trail, .0, .966);
  let lightFoam = clamp(.18 + .29 * light + .31 * rolling + .22 * rim + .24 * silk.g + .19 * swirl.a + .178 * fleck.a - .26 * shade + .15 * pore.y, .0, 1.);
  let milk = mix(vec3f(.203, .442, .572), vec3f(.968, .986, 1.), lightFoam);
  let wet = mix(water, milk, white);
  let under = textureSampleLevel(scene, clamped, here, .74).rgb;
  let through = (.89 - .27 * hollow - .26 * peak) * (1. - .86 * white);
  return vec4f(max(vec3f(0.), wet - under * through), 1. - through) * horizon * ocean * energy * its.tide.w * (.89 + .11 * white);
}
`;

/** Each stream follows a prescribed arc from the wave it leaves. Accumulate thickness, not colour.
 * The two channels keep the front and back halves of the spray on opposite sides of the fish. */
export const CROWN = `
${LEVELS}
struct Between { @builtin(position) position: vec4f, @location(0) p: vec2f, @location(1) liquid: vec3f }
fn empty() -> Between { return Between(vec4f(0., 0., 0., 1.), vec2f(0.), vec3f(0.)); }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) born: vec4f, @location(2) speed: vec4f) -> Between {
  let elapsed = its.since - born.z;
  let closing = smoothstep(${float(CLOSING[0])}, ${float(CLOSING[1])}, its.since);
  let duration = 2. * speed.z / ${float(GRAVITY)};
  if (elapsed <= .0 || elapsed >= duration * 1.16) { return empty(); }
  let u = corner.x;
  let across = corner.y * 2. - 1.;
  let lag = .18 + .24 * speed.w;
  let lift = speed.z * (.24 + .82 * u * (1.46 - .46 * u));
  let life = 2. * lift / ${float(GRAVITY)};
  let age = clamp(elapsed - lag * (1. - u) + .1 * closing, .0, life);
  let phase = age / life;
  let launch = max(-24., launchHeight(born.xy, age));
  let reach = .22 + .33 * u + .48 * u * u;
  let travel = reach * age * (1. - .19 * phase);
  let plane = born.xy + speed.xy * travel;
  let high = launch * (1. - phase) + age * (lift - .5 * ${float(GRAVITY)} * age);
  let above = high - levelAt(plane);
  let wet = (1. - closing) * smoothstep(-28., 56., above) * smoothstep(.0, .09, age) * (1. - smoothstep(.37, .816, phase));
  let world = project(plane, high);
  let along = speed.xy * ((.31 + .96 * u) * age * (1. - .19 * phase) + reach * lag * (1. - .38 * phase));
  let up = speed.z * .82 * (1.46 - .92 * u) * age + (lift - ${float(GRAVITY)} * age) * lag;
  let tangent = normalize(vec2f(along.x, along.y * TILT + UP * up) + vec2f(.01));
  let shear = smoothstep(.29, .76, u) * smoothstep(.17, .61, phase);
  let fingers = 1. + (.27 * u + .41 * shear) * sin(u * 15. + speed.w * 42. - 1.7 * phase);
  let width = abs(born.w) * (.61 + .76 * phase) * (1. - .68 * u * u) * fingers;
  let bend = u * (.69 * sin(8.9 * u + 47. * speed.w + age * 4.) + .31 * cos(16. * u + 74. * speed.w - age));
  let extent = vec2f(-tangent.y, tangent.x) * (across + bend) * width;
  let pixel = frame.pixels * .5 + (world + extent - frame.camera.xy) * frame.scale;
  let gap = smoothstep(.21, .88, sin(u * 21. - speed.w * 147.) + .45 * cos(u * 13. + speed.w * 9.));
  let strength = wet * (.023 + speed.w * .064) * (1. - .4 * u * u) * (1. - shear * gap);
  let depths = select(vec2f(strength, .0), vec2f(.0, strength), born.w < .0);
  return Between(clip(pixel), vec2f(across, u), vec3f(depths, 0.));
}
`;
export const THICKNESS = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let round_ = max(.0, 1. - in.p.x * in.p.x);
  let ends = smoothstep(.0, .19, in.p.y) * smoothstep(.0, .39, 1. - in.p.y);
  return vec4f(in.liquid * (round_ * round_ * ends), 0.);
}
`;

/** Read the optical depth once for the whole spray. A continuous surface carries the light. */
export const SPLASH = `
${COAST}
fn thickness(both: vec4f) -> f32 { return mix(both.r + both.b * .24, both.g, its.near); }
fn columnAt(uv: vec2f) -> f32 { return thickness(textureSampleLevel(spume, clamped, uv, 0.)); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = its.area.xy + in.at * its.area.zw;
  let here = pixel / frame.pixels;
  let world = frame.camera.xy + (pixel - frame.pixels * .5) * frame.camera.z;
  let local = world - its.tide.xy;
  // Once the cavity has closed, the last water drains back down through the rising mist.
  let returnTime = clamp(its.since - 12.07, 0., .91);
  let t = its.since - 1.37 * returnTime * returnTime;
  let direction = normalize(vec2f(local.x * .74 - 68., max(103., local.y + 147.)));
  let path = local - direction * (.31 * dot(direction, local));
  let drift = path * vec2f(.0033, .0036) - vec2f(.061, .21) * t;
  let roll = textureSample(grainMap, tiled, drift) - .5;
  let basisUV = here + (roll.rb * 43. - vec2f(.0, 8.)) * frame.scale / frame.pixels;
  let head = textureSampleLevel(spume, clamped, basisUV, 0.);
  let thick = thickness(head);
  if (thick < .003) { discard; }
  let water = aboveWater(world);
  if (water <= .0) { discard; }
  let stream = path + roll.gb * 31. + vec2f(41., -207.) * t;
  let flow = textureSample(grainMap, tiled, stream * vec2f(.0078, .0048) + roll.rb * .13) - .5;
  let wind = stream + flow.ra * 18.;
  let torn = textureSample(grainMap, tiled, mat2x2f(.94, -.342, .342, .94) * wind / 67. + .21 * roll.ab) - .5;
  let fine = textureSample(grainMap, tiled, (wind + 7. * torn.rg) / 30. + .23 * flow.gb) - .5;
  let shift = (flow.rg * 27. + torn.ba * 17. + fine.gb * 8.) * frame.scale / frame.pixels;
  let uv = basisUV + shift;
  let step_ = max(vec2f(1.) / vec2f(textureDimensions(spume)), 22. * frame.scale / frame.pixels);
  let x = vec2f(step_.x, 0.); let y = vec2f(0., step_.y);
  let depth = columnAt(uv);
  let north = columnAt(uv + y); let west = columnAt(uv - x);
  let south = columnAt(uv - y); let east = columnAt(uv + x);
  let slope = vec2f(east - west, north - south) / (.125 + depth);
  let normal = normalize(vec3f(-slope - .43 * flow.ra - .26 * torn.rb, .66));
  let lit = clamp(dot(normal, vec3f(-.54, .72, .422)), 0., 1.);
  let lobe = pow(lit, 4.);
  let sun = .37 + .57 * lit + clamp(local.y / 1520., -.17, .27) - its.near * .086;
  let free = 1. - smoothstep(.017, .143, .64 * north + .36 * columnAt(uv + 2.3 * y - x));
  let skin = smoothstep(.025, .18, depth);
  let back = .46 * roll.r + .51 * flow.b + .42 * torn.g + .24 * fine.r;
  let patches = smoothstep(-.17, .38, back + .31 * fine.r);
  let over = .14 * thick + depth * (.86 + .57 * back + .36 * fine.a);
  let open = smoothstep(.002, .032, thick) * smoothstep(.0, .068, over);
  let crest = free * (.38 + .5 * patches) + .23 * head.b;
  let bubbles = 1. - smoothstep(.03, .21, abs(torn.a + .48 * flow.r + .37 * fine.g));
  let frill = smoothstep(.12, .52, patches * .48 + .49 * bubbles + .19 * fine.b);
  let foam = clamp(.11 + .34 * patches + .49 * crest + .27 * lobe + .32 * frill * smoothstep(.08, .49, length(slope)) + .16 * fine.r, .0, 1.);
  let light = clamp(.22 + .71 * sun + .2 * crest + .24 * torn.b + .28 * fine.a, .0, 1.);
  let glass = vec3f(.031, .162, .276) + vec3f(.11, .227, .267) * light;
  let milk = mix(vec3f(.245, .483, .661), vec3f(.93, .987, 1.), light);
  let silver = .21 * lobe * smoothstep(.05, .41, length(slope)) * skin;
  let colour = mix(glass, milk, foam) + vec3f(.66, .88, 1.) * silver;
  let opacity = (.12 + .46 * smoothstep(.027, .28, over) + .39 * foam) * open * (1. - .45 * smoothstep(.09, .4, -back - .21 * fine.b));
  return vec4f(colour, 1.) * opacity * water * its.tide.w;
}
`;
