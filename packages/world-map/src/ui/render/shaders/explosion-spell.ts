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

/** A seal lies flat over the ground, so that one looks at it from the side, and it leans a little as it swings into its place. What is told of it is a share of its width, as if one looked at it from above. */
export const SEALS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let room = 1.14 + .5 * its.ground_ + 1.9 * its.broken; var q = (corner * 2. - 1.) * room;
  // Light stands up from its edge like the wall of a glass where somebody stands in it.
  q.y += corner.y * 4.8 * its.tall / (its.wide * LIES);
  let p = vec2f(q.x, q.y * LIES + its.lean.x * q.x + its.lean.y * q.y) * its.wide;
  return Between(clip(its.origin + (p + vec2f(0., its.y)) * frame.scale), q);
}`;
/**
 * What burns in a stroke of the brush, from the red of its rim to the pale gold in its middle: a few flat tones, as they are painted for a film. All strokes of a figure are laid down as heat, and the hottest of them counts, so that they run into each other
 * where they cross.
 */
const STROKES = `
const RIM = vec3f(.640, .030, .030); const SCARLET = vec3f(.965, .125, .035); const ORANGE = vec3f(1., .430, .060); const YELLOW = vec3f(1., .765, .210); const PALE = vec3f(1., .965, .735);
/** How hot the brush has left a spot, over how much of that an edge between two tones is drawn there, how much light falls beside the strokes, far and near, and how wide a pixel is, as a share of the seal across it and along the way on which it is foreshortened. */
var<private> heat: f32; var<private> wet: f32; var<private> halo: vec2f; var<private> foot: vec2f; var<private> thick: f32;
/** Lays down a stroke. 'd' is how far a spot is from its middle, 'wide' half its width, 'n' which way it lies across, and 'hot' how hard it burns. One that is thinner than a pixel only gets fainter. */
fn stroke(d: f32, wide: f32, n: vec2f, hot: f32) {
  if (hot <= .01) { return; }
  let px = length(n * foot); let own = wide * thick; let w = max(own, .75 * px); let off = abs(d);
  let h = hot * min(own / w + .12, 1.) * (1.12 - pow(off / w, 1.6));
  if (h > heat) { heat = h; wet = clamp(1.25 * px / w, .03, .42); }
  halo += min(hot, 1.5) * min(own / .010, 1.6) * vec2f(exp(-max(off - w, 0.) / .038), exp(-max(off - w, 0.) / .0095));
}
fn toned(h: f32, soft: f32) -> vec4f {
  var c = mix(RIM, SCARLET, smoothstep(.30 - soft, .30 + soft, h)); c = mix(c, ORANGE, smoothstep(.50 - soft, .50 + soft, h)); c = mix(c, YELLOW, smoothstep(.70 - soft, .70 + soft, h)); c = mix(c, PALE, smoothstep(.89 - soft, .89 + soft, h));
  return vec4f(c, 1.) * smoothstep(.10 - min(soft, .10), .10 + soft, h);
}`;
/**
 * The figures of the seals. Each is drawn with rings, rows of rings that overlap like petals, stars of thin straight lines and the script of the talismans. A row of rings and a star look the same again after so many parts of a turn, so only
 * the nearest few are looked at.
 */
export const SEAL = `
${LAND}
${SCRIPT}
${STROKES}
fn turned(p: vec2f, by: f32) -> vec2f { let c = cos(by); let s = sin(by); return vec2f(c * p.x - s * p.y, s * p.x + c * p.y); }
/** What has caught fire by now of all that is drawn, from the first at 0 to the last at 1, and how fresh that is. */
fn lit(when_: f32) -> f32 { let since = its.lit - .86 * when_; return smoothstep(0., .07, since) * (1. + .75 * exp(-11. * max(since, 0.))); }
/** The brush presses here and hardly touches there, and what it has drawn flickers. */
var<private> press: vec4f; var<private> spot: vec2f; var<private> r: f32; var<private> whole: f32;
fn ring(at: f32, wide: f32, hot: f32) { stroke(r - at, wide, spot / max(r, .001), hot); }
/** A row of rings around the middle: how many, how far out, how wide each is, by which part of a step they are turned on, how thick the brush is, and how much of that is left on the side to which they do not curl. Tells how deep a spot is in one of them. */
fn row(many: f32, out_: f32, wide: f32, shift: f32, brush: f32, other: f32, when_: f32) -> f32 {
  let step_ = 6.28319 / many; let near = floor(atan2(spot.y, spot.x) / step_ - shift + .5); var deep = 9.;
  for (var i = -2; i <= 2; i++) {
    let turn = (near + f32(i) + shift) * step_; let way = vec2f(cos(turn), sin(turn)); let q = spot - way * out_; let far = length(q); deep = min(deep, far - wide);
    let curls = smoothstep(-.35, .35, (way.x * q.y - way.y * q.x) / wide);
    stroke(far - wide, brush * mix(other, 1., curls) * mix(.72, 1.18, smoothstep(.2, .95, r)), q / max(far, .001), lit(when_ + .45 * r) * mix(.80, 1., curls));
  }
  return deep;
}
/** A star of straight lines from every point to one that lies some points farther on: how many points, how far on, how far out they are. */
fn star(many: i32, on: f32, out_: f32, brush: f32, hot: f32) {
  let step_ = 6.28319 / f32(many); let off = out_ * cos(.5 * step_ * on); let half_ = out_ * sin(.5 * step_ * on); let c = cos(step_); let s = sin(step_); var n = vec2f(1., 0.);
  for (var i = 0; i < many; i++) {
    let along = dot(spot, vec2f(-n.y, n.x)); if (abs(along) < half_) { stroke(dot(spot, n) - off, brush * (1.25 - .75 * abs(along) / half_), n, hot); }
    n = vec2f(c * n.x - s * n.y, s * n.x + c * n.y);
  }
}
/** Script in a band: how many runes, where the middle of the band is and half its height. */
fn script(many: f32, at: f32, high: f32, own: f32) {
  if (abs(r - at) > high * 1.15) { return; }
  let cell = whole * many; let number = floor(cell); let p = vec2f((fract(cell) - .5) * 6.28319 * at / many / high * .92, (r - at) / high);
  if (abs(p.x) < 1.15) { stroke(rune(p, number + own) * high, .155 * high, vec2f(.7, .7), lit(.30 + .62 * fract(cell / many * 2.)) * 1.02); }
}
/** Short strokes across a ring. */
fn ticks(many: f32, from_: f32, to_: f32, brush: f32, hot: f32) {
  if (r < from_ || r > to_) { return; }
  stroke((fract(whole * many) - .5) * 6.28319 * r / many, brush, vec2f(-spot.y, spot.x) / r, hot);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let q = in.at; let w = its.wide;
  // The half that lies behind the ray, or the one before it.
  if (its.half_ != 0. && (q.y > 0.) != (its.half_ > 0.)) { discard; }
  r = length(q); var turn = atan2(q.y, q.x) - its.turned; var gone = 0.;
  if (its.broken > 0.) {
    // It flies apart in arcs, ring by ring, with ragged ends and each at a pace of its own.
    let ragged = grain(q * 1.3 + its.style * .21); let ring_ = floor(clamp(r - its.broken * 1.15, 0., .99) * 3.4); let many = 7. + 2. * its.style + 3. * ring_; let which = floor(fract(turn / 6.28319 + .31 * ring_ + .035 * (ragged.r - .5)) * many); let own = luck(which + 11. * its.style + 37. * ring_);
    r -= its.broken * (.50 + 1.2 * own.x + .30 * ring_); turn -= (own.y - .5) * its.broken * 1.3; gone = smoothstep(.06 + .12 * own.z, .23 + .18 * own.z, its.broken);
  }
  whole = fract(turn / 6.28319); spot = vec2f(cos(turn), sin(turn)) * r; foot = vec2f(1., 1. / LIES) / (w * frame.scale); thick = mix(pow(62. / w, .42), 1.25, its.ground_); heat = 0.; wet = .05; halo = vec2f(0.);
  let seed = its.style * .173; let slow = grain(spot * .47 + seed); let fast = grain(spot * 1.7 + vec2f(seed, .13 * frame.time)); let fine = grain(spot * 5.1 - vec2f(.31 * frame.time, seed));
  // Now heavy and now light, and ragged where it burns. On the ground the stone is rough, and has cracks.
  let presses = smoothstep(.24, .80, .66 * slow.r + .34 * fast.r); let heavy = (.42 + 1.75 * presses) * (.86 + .28 * fine.g); let light_ = .60 + 1.1 * smoothstep(.25, .75, fast.b);
  let worn = mix(1., smoothstep(.29, .44, grain(q * .85 + .2).g * .6 + grain(q * 2.9 + .4).b * .4), its.ground_);
  let wobble = .008 * (fast.g - .5); r += wobble; let burst = mix(.80, 1.08, presses) + .42 * its.jerk + .22 * its.pulse + .5 * max(its.shine - 1., 0.);
  // Two brushes draw a ring at once, from both ends of it. Until it is closed each stroke begins as thin as the tip of its brush.
  let round_ = lit(mix(.40, 0., step(its.style, .5)) + mix(.58, 1., step(its.style, .5)) * fract(whole * 2.)) * burst; let rim = heavy * mix(smoothstep(-.004, .07, fract(whole * 2.)), 1., smoothstep(.90, 1.02, its.lit)); var body = r - .972;
  if (its.style < .5) {
    // The great one: script within a double rim, twelve small seals, petals, and a star of twelve points around its heart.
    ring(.968, .0150 * rim, round_); ring(.926, .0042 * light_, lit(.2 + .5 * whole)); ticks(96., .934, .952, .0022, lit(.35) * .8); script(52., .868, .038, 0.); ring(.808, .0068 * light_, lit(.25 + .5 * fract(whole + .5)) * burst);
    let step_ = 6.28319 / 12.; let near = (floor(turn / step_) + .5) * step_; let c = vec2f(cos(near), sin(near)); let m = turned(spot - c * .672, -near + .35 * frame.time); let far = length(m); let own = lit(.42 + .3 * fract(near / 6.28319));
    stroke(far - .119, .0092 * heavy, m / max(far, .001), own * burst); stroke(far - .088, .0030, m / max(far, .001), own * .85);
    if (far < .088) { let k = m / .068; stroke(max(abs(k.x), abs(k.y)) * .068 - .040, .0030, vec2f(.7, .7), own * .8); stroke((min(abs(k.x + k.y), abs(k.x - k.y)) * .7071 + .16 * length(k) - .13) * .068, .0035, vec2f(.7, .7), own); }
    ring(.538, .0056 * light_, lit(.5) * burst); _ = row(12., .345, .205, .5, .0082 * heavy, .45, .25); star(12, 5., .535, .0024, lit(.62) * .92); ring(.242, .0150 * heavy, lit(.08) * burst * 1.08); ring(.200, .0034, lit(.1));
  } else if (its.style < 1.5) {
    // Eight petals that all curl the same way around a white ring.
    body = min(r - .60, row(8., .566, .398, 0., .0175 * heavy, .36, .05)); ring(.300, .0240 * heavy, lit(.0) * burst * 1.12); ring(.228, .0050, lit(.05)); ring(.655, .0034 * light_, lit(.5) * .8); _ = row(16., .465, .165, .5, .0036 * light_, .5, .35);
  } else if (its.style < 2.5) {
    // A star of eight points in a heavy rim, with a bead on every one of them.
    ring(.960, .0230 * rim, round_); ring(.880, .0042, lit(.3)); star(8, 3., .880, .0066 * light_, lit(.35) * burst); body = min(body, row(8., .880, .080, 0., .0092, .8, .25)); ring(.345, .0195 * heavy, lit(.02) * burst * 1.08); _ = row(6., .170, .172, .5, .0078, .5, .0);
  } else if (its.style < 3.5) {
    // Nine rings around nine smaller ones, as wheels that drive each other.
    body = min(r - .74, row(9., .732, .236, 0., .0170 * heavy, .55, .2)); ring(.498, .0130 * heavy, lit(.3) * burst); _ = row(9., .382, .114, .5, .0074 * light_, .8, .15); ring(.262, .0210 * heavy, lit(.02) * burst * 1.08); ring(.210, .0040, lit(.05)); star(9, 4., .735, .0027, lit(.6) * .85);
  } else if (its.style > 4.5) {
    // A hoop: nothing but script between two thin rims.
    body = max(r - .985, .868 - r); ring(.972, .0066 * rim, round_); ring(.880, .0048 * light_, lit(.15 + .6 * whole)); script(72., .926, .034, 160.); ticks(24., .985, 1.012, .0040, lit(.7));
  } else {
    // The crown: an iris of thin petals between a band of script and a small white ring.
    ring(.968, .0168 * rim, round_ * 1.02); ring(.934, .0040, lit(.45 + .45 * whole)); script(64., .880, .036, 80.); ring(.822, .0076 * light_, lit(.3 + .4 * whole) * burst); _ = row(16., .478, .342, 0., .0095 * heavy, .30, .12); ring(.560, .0030, lit(.5) * .8); ticks(28., .790, .815, .0035, lit(.6));
    ring(.158, .0270 * heavy, lit(.0) * burst * 1.15); ring(.108, .0054, lit(.05)); star(7, 3., .815, .0021, lit(.7) * .7);
  }
  // As it flies apart its skin burns away like paper, and what is left of the strokes burns out.
  heat *= mix(.55, 1., worn) * (1. - .95 * gone); halo *= 1. - gone; var skin = 1.;
  if (its.broken > 0.) { let hole = its.broken - .10 - .30 * smoothstep(.22, .78, slow.b * .62 + fast.r * .38); skin = smoothstep(.030, -.02, hole) * (1. - gone); heat = max(heat, .62 * smoothstep(.034, .006, abs(hole)) * step(body, 0.) * (1. - gone)); }
  // Thin red air is spanned over it, in two flat tones like a stain, and it is hottest around the heart.
  let px = length(q / max(r, .001) * foot); let on = smoothstep(.12, .85, its.lit); let inside = smoothstep(px, -px, body) * on * skin; let stain = smoothstep(.47, .52, slow.g * .65 + fast.r * .35 + .10 * (r - .5));
  let ember = exp(-pow(r / .30, 2.)) * on; let red = mix(vec3f(.300, .012, .022), vec3f(.610, .040, .030), stain) + vec3f(.55, .16, .03) * ember; let veil = inside * mix(.50, .60, stain) * mix(1., .60, step(its.style, .5)) * mix(1., .30, its.ground_);
  var paint = vec4f(red, 1.) * veil;
  // Beside every stroke and around its rim the air glows.
  let glows = 1. - exp(-vec2f(.60, .50) * halo); let near = 1. + .5 * its.pulse + .8 * its.jerk;
  paint = vec4f(paint.rgb + (vec3f(1., .105, .040) * glows.x * .62 + vec3f(1., .400, .080) * glows.y * .52 + vec3f(1., .10, .04) * exp(-max(body, 0.) / .046) * step(0., body) * .62 * on * skin) * near, paint.a);
  let ink = toned(heat * mix(.93, 1.05, fast.r), wet); paint = ink + paint * (1. - ink.a);
  if (its.tall > 0. && abs(q.x) < 1. && its.broken <= 0.) {
    let edge = sqrt(1. - q.x * q.x); let high = its.tall * (1. + 2.6 * its.jerk) / (w * LIES);
    for (var i = 0; i < 2; i++) {
      let side = select(-1., 1., i == 0); let h = q.y - side * edge; if (h < 0. || h > 3.5 * high) { continue; }
      let around = atan2(side * edge, q.x) - its.turned; let streaks = grain(vec2f(around * .7, .13 + h / high * .02 - frame.time * .11)).r * .6 + grain(vec2f(around * 1.9, .57)).g * .6;
      paint += vec4f(vec3f(1., .15, .05) * exp(-2.1 * h / high / (.3 + 1.6 * grain(vec2f(around * 1.1, .81)).b)) * smoothstep(.36, .86, streaks) * (.20 + .5 * smoothstep(.80, .95, its.lit) + .8 * its.jerk) * .8, 0.);
    }
  }
  if (its.ground_ > 0.) {
    // The ground around is red with it, in flat steps with a ragged border.
    let reach = r + (grain(q * .30 + .37).r - .5) * .36; let lies_ = smoothstep(1.44, 1.38, reach) * .07 + smoothstep(1.24, 1.19, reach) * .09 + smoothstep(1.03, .97, r) * .10; paint += vec4f(vec3f(1., .13, .06) * lies_ * clamp(its.lit, 0., 1.) * (1. + .9 * its.jerk) * (1. - gone), 0.);
  }
  return paint * (min(its.shine, 1.) * edged(pixelOf(in.position) / frame.pixels));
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
  // Its head is round. The ray through the tower runs out thin above the crown.
  let d = length(vec2f(in.at.y, max(in.nose, 0.) * .62)) / mix(1., smoothstep(-.01, .16, in.at.x), its.gold); let runs = .5 + .5 * sin(in.at.x * 60. - frame.time * 24.); let head = exp(-90. * abs(in.at.x - min(its.head, 1.))) * step(its.head, 1.);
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
