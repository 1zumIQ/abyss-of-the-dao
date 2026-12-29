import { RISE, TILT } from '../../art/kun';
import { AIRED } from './explosion-spell';
import { constants, EDGES } from './numbers';
import { tileOf } from './tiles';

/** Embers: slivers that the hot air carries up and lets go of. Each follows from four chance numbers and the time. */
export const EMBER_FLIGHT = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) hot: vec2f }
fn carried(seed: vec4f, age: f32) -> vec2f {
  let turn = seed.x * 6.28319; let out_ = its.spread.x * (.25 + .75 * seed.y) + its.spread.y * age * (.4 + seed.z);
  let sway = vec2f(sin(age * (2.1 + 2. * seed.w) + seed.x * 40.), cos(age * (1.7 + 2. * seed.y) + seed.z * 40.)) * its.spread.x * .10;
  return vec2f(cos(turn) * out_, sin(turn) * out_ * .5 + its.lift * age * (.6 + .8 * seed.z) - its.falls * age * age * (.5 + seed.y)) + its.wind * age * (.6 + .8 * seed.w) + sway;
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) seed: vec4f) -> Between {
  let lives = its.lives * (.45 + .75 * fract(seed.w * 7.31)); let turns = its.age / lives + seed.z * 3.; let round_ = floor(turns); let own = fract(seed + round_ * vec4f(.754, .569, .438, .618)); let age = fract(turns) * lives;
  let born = its.age - age; let p = carried(own, age); let d = normalize(carried(own, age + .05) - p + vec2f(1e-4, 0.));
  let size = max(its.size * frame.scale * (.35 + 1.3 * own.y * own.y), .5 * frame.ratio); let q = corner * 2. - 1.; let spin = sin(age * 9. + own.x * 30.);
  let pixel = its.origin + p * frame.scale + d * q.x * size * (2.2 + 2.6 * own.w) + vec2f(-d.y, d.x) * q.y * size * (.35 + .5 * abs(spin));
  let shown = step(0., born) * step(born, its.until) * smoothstep(0., .08 * lives, age);
  return Between(clip(pixel), q, vec2f(1. - age / lives, shown * its.amount));
}`;
export const EMBER_LIGHT = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = abs(in.at); let sliver = smoothstep(1., .72, q.x + q.y * q.y * .8); let hot = in.hot.x;
  let fire = mix(mix(vec3f(.30, .05, .06), vec3f(.95, .24, .06), smoothstep(.06, .30, hot)), vec3f(1., .78, .40), smoothstep(.45, .75, hot));
  let jade = mix(mix(vec3f(.20, .58, .52), vec3f(.52, .88, .74), smoothstep(.20, .45, hot)), vec3f(.98, .93, .58), smoothstep(.66, .86, hot));
  return vec4f(mix(fire, jade, its.cool), .85) * sliver * in.hot.y * smoothstep(0., .12, hot);
}`;

/** Dust that something heavy throws up where it strikes the ground: puffs with an edge, in three tones, that run out to both sides, swell, and are worn away from their edges inwards. */
export const SCUFFS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = mix(vec2f(-1.5, -.32), vec2f(1.5, 1.5), corner) * vec2f(its.spread.x, its.spread.x * .5 + its.spread.y * .7);
  return Between(clip(its.origin + p * its.size), p);
}`;
export const SCUFF = `
${EDGES}
${AIRED}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at; let t = its.age; let runs = 1. - exp(-4.6 * t); let grain = textureSampleLevel(grainMap, tiled, p * .42 + its.luck * .31 - vec2f(0., .10 * t), 0.); let fine = textureSampleLevel(grainMap, tiled, p * 1.7 + its.luck * .17, 0.);
  var most = -9.; var light = 0.;
  for (var i = 0; i < 14; i++) {
    let own = fract(sin((f32(i) + its.luck) * vec4f(12.9898, 78.233, 37.719, 93.989)) * 43758.5453); let side = select(-1., 1., i % 2 == 0);
    // They leave to both sides. Those near the middle go up, and those farther out keep to the ground and get smaller.
    let far = (f32(i / 2) + own.x) / 7.; let c = vec2f(side * its.spread.x * (.05 + .95 * far) * runs, its.spread.y * pow(1. - far, 1.6) * (.35 + .65 * own.y) * runs * (1. - .35 * t) - .06 * own.w);
    let r = its.spread.x * mix(.24, .10, far) * (.7 + .6 * own.z) * (.34 + .95 * sqrt(t)); let q = (p - c - vec2f(0., r * .4)) / vec2f(r * 1.15, r * .78); let inside = (1. - length(q)) * r;
    if (inside > most) { most = inside; light = dot(q, vec2f(-.50, .87)); }
  }
  let worn = smoothstep(.12, 1., t); let edge = most / its.spread.x + (grain.r - .5) * .11 + (fine.g - .5) * .05 - worn * (.015 + .34 * grain.g); let pixel = 1.2 / (its.size * its.spread.x);
  let cover = smoothstep(-pixel, pixel, edge) * (1. - smoothstep(.75, 1., t)) * mix(.90, .55, worn); if (cover <= .003) { discard; }
  let tone = .55 + .30 * light + .45 * (grain.b - .5) + .25 * (fine.r - .5); var c = mix(vec3f(.470, .515, .465), vec3f(.665, .690, .605), smoothstep(.34, .39, tone)); c = mix(c, vec3f(.845, .850, .760), smoothstep(.62, .67, tone));
  return vec4f(aired(c, .5) * edged(pixelOf(in.position) / frame.pixels), 1.) * cover * its.amount;
}`;

/** The cleft in which the sword stands: the stone has split around it, and chips of that stand up along both its lips. With `near` 1 only those that lie before the blade. */
export const CLEFTS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between { let p = (corner * 2. - 1.) * vec2f(.74, .30); return Between(clip(its.origin + p * its.size), p); }`;
export const CLEFT = `
${EDGES}
${AIRED}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at; let pixel = 1.2 / its.size; let grain = textureSampleLevel(grainMap, tiled, p * vec2f(.9, 1.7) + .3, 0.); let fine = textureSampleLevel(grainMap, tiled, p * vec2f(3.1, 5.3) + .6, 0.); var paint = vec4f(0.);
  if (its.near < .5) {
    // Cracks run away from it over the stone, and it is dark in there.
    for (var i = 0; i < 6; i++) {
      let own = fract(sin(f32(i) * vec4f(12.9898, 78.233, 37.719, 93.989) + 3.7) * 43758.5453); let turn = (f32(i) + .25 + .5 * own.x) * 1.0472; let way = vec2f(cos(turn), sin(turn) * .46); let long = .26 + .40 * own.y; let along = clamp(dot(p, way) / dot(way, way), 0., long);
      let off = length((p - way * along - vec2f(0., .05 * (grain.r - .5) * along / long)) * vec2f(1., 1.6)); let wide = .013 * (1. - along / long) + .002; let crack = smoothstep(wide + pixel, wide - pixel, off) * .72; paint = vec4f(vec3f(.075, .095, .105), 1.) * crack + paint * (1. - crack);
    }
    let slit = 1. - length((p + vec2f(0., .012 * (fine.g - .5))) / vec2f(.225 + .05 * grain.g, .050)); let deep = smoothstep(-.10, .06, slit + .5 * (fine.r - .5)); paint = vec4f(vec3f(.030, .036, .046), 1.) * deep + paint * (1. - deep);
  }
  for (var i = 0; i < 9; i++) {
    let own = fract(sin((f32(i) + 5.) * vec4f(12.9898, 78.233, 37.719, 93.989) + 1.9) * 43758.5453); let turn = (f32(i) + .7 * own.x) * .69813; let foot = vec2f(cos(turn) * (.225 + .05 * own.y), sin(turn) * (.058 + .02 * own.z)); if ((foot.y < 0.) != (its.near > .5)) { continue; }
    // A chip has few faces: a pale one that looks up, and a dark one that looks at us.
    let size = .040 + .062 * own.w; let tilt = (own.z - .5) * 1.1 + .5 * cos(turn); let q = (p - foot) / size; let r = vec2f(q.x * cos(tilt) + q.y * sin(tilt), q.y * cos(tilt) - q.x * sin(tilt));
    let inside = min(min(1.25 - abs(r.x) - .55 * r.y, r.y + .34), .98 - r.y + .35 * r.x) + .22 * (fine.b - .5); let cover = smoothstep(-pixel / size, pixel / size, inside); let top = smoothstep(.02, .10, r.y - .28 + .30 * r.x + .3 * (grain.b - .5));
    let c = mix(vec3f(.215, .255, .255), vec3f(.610, .640, .560), top) * (.86 + .3 * fine.r); paint = vec4f(c, 1.) * cover + paint * (1. - cover);
  }
  if (paint.a <= .003) { discard; }
  return vec4f(aired(paint.rgb / paint.a, .35) * edged(pixelOf(in.position) / frame.pixels), 1.) * paint.a * its.amount;
}`;

/** What sparks have done to the ground, on the ground itself, so that mist and light lie over it: burns that are bare and black, or with `grown` 1 such as have long been grown over. */
export const SCORCH = `
${constants({ lies: TILT, rises: RISE })}
fn grain(at: vec2f) -> vec4f { return textureSampleLevel(grainMap, tiled, at, 0.); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = vec2f(mix(its.ground.x, its.ground.z, in.at.x), mix(its.ground.w, its.ground.y, in.at.y));
  var dark = 0.; var ash = 0.;
  for (var i = 0; i < 10; i++) {
    let mark = its.marks[i]; if (mark.w <= 0.) { continue; }
    let g = vec2f(p.x - mark.x, (p.y - mark.y) / LIES) / mark.z; let r = length(g); if (r > 1.75) { continue; }
    let own = fract(mark.x * .137 + mark.y * .071 + mark.z * .31); let soil = grain(g * .42 + own * 3.); let fine = grain(g * 1.7 + own * 5.);
    if (its.grown > .5) {
      // Grass covers it, a little thinner and drier than around it. Its border is lost in that.
      dark = max(dark, mark.w * smoothstep(1.06, .10, r + .62 * (soil.b - .5) + .34 * (fine.g - .5)) * (.50 + .55 * fine.r + .45 * soil.r)); ash = max(ash, soil.r); continue;
    }
    // Burnt to the ground in its middle, and torn into rays towards its rim, long and short ones.
    let turn = atan2(g.y, g.x) / 6.28319; let rays = grain(vec2f(turn * 2., own)).r * .62 + grain(vec2f(turn * 7., own + .37)).g * .26 + grain(vec2f(turn * 19., own + .61)).b * .12; let edge = .46 + 1.05 * max(rays - .30, 0.);
    let bare = r + .42 * (soil.b - .5) + .26 * (fine.g - .5); let burnt = smoothstep(edge + .24, edge - .16, bare); let core = smoothstep(.58, .10, r + .46 * (soil.r - .5));
    dark = max(dark, mark.w * (.66 * burnt * (.55 + .8 * fine.r) + .42 * core)); ash = max(ash, mark.w * smoothstep(.18, .02, abs(bare - .42)) * burnt * .55 * soil.a);
  }
  if (its.grown > .5) { return vec4f(mix(vec3f(.215, .290, .195), vec3f(.330, .335, .205), ash), 1.) * (min(dark, 1.) * .30 * its.opacity); }
  return vec4f(mix(vec3f(.098, .088, .082), vec3f(.400, .390, .370), clamp(ash, 0., .6)), 1.) * (clamp(dark, 0., .86) * its.opacity);
}`;

/** The land that it leaves behind, tile by tile, as far as the fire has run out over it: `blast` has the spot on the ground and how far that is, in 亿里. */
export const UNEARTHED = `
${constants({ lies: TILT })}
fn laidBare(position: vec4f) -> f32 {
  let d = frame.camera.xy + (pixelOf(position) - .5 * frame.pixels) * frame.camera.z - its.blast.xy; let g = vec2f(d.x, d.y / LIES); let ragged = textureSampleLevel(grainMap, tiled, g / 96., 0.);
  return smoothstep(its.blast.z, its.blast.z - 14., length(g) + 26. * (ragged.r - .5));
}
${tileOf(' * laidBare(in.position)')}`;

/**
 * The crater as it cools. A small picture tells for each spot of it how deep that lies, whether a crack was painted there, and whether water stands or falls there (`tooling/explosion/land.py`). The deeper, the longer it glows, and the cracks go out last. Where
 * water runs it is dark at once.
 */
export const COOLING = `
${EDGES}
fn grain(at: vec2f) -> vec4f { return textureSampleLevel(grainMap, tiled, at, 0.); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let told = apart(picture, in.at, 0.); let deep = told.r; if (deep <= .01) { discard; }
  let p = in.at * vec2f(1.78, 1.96); let slow = grain(p * .9 + .2); let fine = grain(p * 3.7 + .6); let breathes = grain(p * 1.4 + vec2f(.031, -.022) * frame.time).g;
  // Beside the painted cracks a finer net of them glows.
  let net = smoothstep(.040, .006, abs(slow.r - .5)) * .26 + smoothstep(.060, .010, abs(fine.g - .5)) * .20; let cracks = max(told.g, net * smoothstep(.55, .95, deep));
  let heat = its.glow * (1.42 - .30 * its.glow) * smoothstep(.05, 1., deep) * (.72 + .56 * slow.b) + .22 * its.glow * (breathes - .5) - .10; let dry = 1. - smoothstep(.10, .45, told.b);
  // Flat tones again: the red of the stone, then orange and yellow in what is open.
  let stone = mix(vec3f(0.), vec3f(.30, .035, .018), smoothstep(.16, .44, heat)) + mix(vec3f(0.), vec3f(.34, .110, .020), smoothstep(.55, .92, heat + .16 * (fine.r - .5)));
  let open_ = mix(mix(vec3f(.50, .045, .020), vec3f(1., .270, .045), smoothstep(.22, .42, heat)), vec3f(1., .780, .330), smoothstep(.52, .80, heat)) * smoothstep(.06, .24, heat);
  let light = (stone * (.55 + .7 * fine.b) + open_ * cracks * 1.15) * dry; let shown = max(light.r, max(light.g, light.b));
  return vec4f(light, .55 * min(shown, 1.)) * edged(pixelOf(in.position) / frame.pixels);
}`;

/** The steam that stands up where the river falls into the hot crater. */
export const STEAMS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between { let p = mix(vec2f(-110., -54.), vec2f(104., 116.), corner); return Between(clip(its.origin + p * frame.scale), p); }`;
/** Wisps that climb, lean with the wind and are torn off by it, as soft and as pale as the mist of this valley. Only at its foot it is lit by what glows there. */
export const STEAM = `
${EDGES}
fn grain(at: vec2f) -> vec4f { return textureSampleLevel(grainMap, tiled, at, 0.); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at; let t = its.age; let up = (p.y + 24.) / 118.; let lean = 58. * up * up; var cover = 0.; var tone = 0.;
  // The air rolls as it climbs, and takes along what is in it.
  let rolls = vec2f(grain(vec2f(p.x / 150., (p.y - 9. * t) / 130.)).r, grain(vec2f(p.x / 130. + .4, (p.y - 12. * t) / 110.)).g) - .5; let q = p + rolls * mix(4., 44., smoothstep(0., .7, up));
  // One column over the foot of the falls and two small ones over the edge of the water.
  for (var i = 0; i < 3; i++) {
    let own = vec3f(array(-26., 3., -9.)[i], array(1., .58, .42)[i], array(0., .37, .71)[i]); let high = up / own.y; let x = q.x - own.x - lean; let wide = (6. + 27. * pow(max(high, 0.), .8)) * own.y; let far = abs(x) / wide;
    let folds = textureSampleLevel(hills, tiled, vec2f(x / 74. + own.z, (q.y - 14. * t) / 88.), 0.).r; let a = grain(vec2f(x / 70. + own.z, (q.y - 16. * t) / 120.)); let b = grain(vec2f(x / 30. + own.z, (q.y - 22. * t) / 64.));
    let forms = .46 * folds + .36 * a.g + .24 * b.b; let climbs = smoothstep(-.06, .26, high) * smoothstep(1.02, .14, high + .6 * (a.b - .5)); let body = (1. - far * far) * .62 + 1.50 * (forms - .54) - .95 * (1. - climbs) - .8 * (1. - its.amount);
    let own_ = smoothstep(-.05, .95, body) * .62 * mix(1., .50, smoothstep(.15, .9, high)); tone = mix(tone, smoothstep(.40, .70, forms + .08 * high), own_ / max(own_ + cover * (1. - own_), .001)); cover = own_ + cover * (1. - own_);
  }
  // It all begins as a low haze over the water.
  let low = (p - vec2f(-20., -23.)) / vec2f(30., 8.5); let haze_ = exp(-dot(low, low)) * (.30 + .5 * grain(vec2f((p.x - 6. * t) / 90., p.y / 40.)).b) * its.amount; cover = haze_ + cover * (1. - haze_); tone = mix(tone, .6, haze_);
  if (cover <= .004) { discard; }
  // The dusk lies on it as on all else.
  let c = mix(vec3f(.56, .63, .66), vec3f(.88, .92, .92), tone) * mix(vec3f(1.), vec3f(.46, .57, .74), (1. - its.night) / .62); let lit = c + vec3f(.46, .130, .040) * its.glow * smoothstep(.26, -.05, up) * (1. - .5 * tone);
  return vec4f(lit * edged(pixelOf(in.position) / frame.pixels), 1.) * cover;
}`;

/** A spirit stone that catches the light: a small cut crystal in the grass, and a star over it that is drawn with four strokes. From afar only the star is left, and that never gets too small to be found. */
export const GLINTS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let half_ = max(its.wide * its.size, 5.5 * frame.ratio * its.wide); let q = corner * 2. - 1.;
  return Between(clip(its.origin + q * half_), q);
}`;
export const GLINT = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = in.at; let pixel = fwidth(q.x) + .001; let half_ = 1. / pixel;
  let a = abs(q); let thin = .055; let up = (1. - a.y) * thin * 1.25 - a.x; let side = (1. - a.x / .74) * thin - a.y; let o = abs(vec2f(q.x + q.y, q.x - q.y)) * .7071; let slant = (.40 - max(o.x, o.y)) * .09 - min(o.x, o.y);
  let star = smoothstep(-pixel, pixel, max(max(up, side), slant)); let heart = exp(-dot(q, q) * 60.); let air = exp(-dot(q, q) * 11.) * .16;
  // The stone itself, once it is large enough to be one.
  let s = (q - vec2f(0., -.02)) * its.wide / .115; let cut = .92 - max(abs(s.x) * .86 + abs(s.y) * .52, abs(s.y)); let shows = smoothstep(26., 60., half_ / its.wide * .115) ; let body = smoothstep(-pixel * 9., pixel * 9., cut) * shows;
  let face = select(select(vec3f(.36, .70, .74), vec3f(.62, .90, .90), s.x < 0.), select(vec3f(.80, .97, .95), vec3f(.95, 1., .98), s.x < .12), s.y > .18); let edge = smoothstep(.10, .0, cut);
  let stone = vec4f(mix(face, vec3f(.24, .48, .55), .45 * edge), 1.) * body * .96;
  let light = vec3f(.92, 1., .97) * (star * .95 + heart) + vec3f(.45, .95, .90) * air;
  return (stone * (1. - star * its.shine) + vec4f(light, .72 * max(star, heart)) * its.shine) * its.amount;
}`;
