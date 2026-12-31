import { bytesOf, compute, kernelsOf } from '../kit/gpu';
import { ARM, bodyOf, HAIR, HAIRS, LEG, PAPER, POT, type Arms, type Pose } from './root';

/** Where in the numbers of a body each part of it begins, four numbers to a step. */
const LEGS = 5;
const ARMS = LEGS + 2 * LEG;
const THIN = ARMS + 2 * ARM;
const COUNT = THIN + HAIRS * HAIR;

function numbersOf(pose: Pose, later?: Arms) {
  const { belly, head, lean, face, stalk, legs, arms, hairs, fruit, pot, paper } = bodyOf(pose, later);
  const { turn, nod, open, tight, laugh, mouth, brow, blush } = pose;
  return Float32Array.from([
    ...belly, ...head, lean, turn * Math.PI / 2, ...face, open, tight, laugh, nod, ...mouth, brow, ...legs.flat(2), ...arms.flat(2), ...hairs.flat(2), ...stalk.flat(), blush, 0, 0, 0, ...fruit, ...pot, ...paper.slice(0, 3), later && 'hands' in later && later.paper ? later.pinches ? 2.05 : 1.82 : 0,
  ]);
}

/**
 * The root as light falls on it: one soft body whose limbs grow out of it, looked at straight from before. The face is drawn onto its skin, so it goes round with the head.
 * Everything that marks the skin is bound to the body, so nothing on it swims from one drawing to the next.
 */
const FLESH = `
struct View { corner: vec2f, unit: f32, seed: f32 }
@group(0) @binding(0) var<storage, read> body: array<vec4f>;
@group(0) @binding(1) var<uniform> view: View;
@group(0) @binding(2) var sheet: texture_storage_2d<rgba8unorm, write>;
const LEGS = ${LEGS}; const ARMS = ${ARMS}; const THIN = ${THIN}; const STALK = ${COUNT}; const BLUSH = ${COUNT + 3}; const FRUIT = ${COUNT + 4}; const POT = ${COUNT + 5}; const PAPER = ${COUNT + 6};

fn hash(p: vec3f) -> f32 { var q = fract(p * vec3f(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.x + q.y) * q.z); }
/** Noise that goes on without a seam, from -1 to 1. */
fn lumps(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3. - 2. * f);
  let a = mix(mix(hash(i), hash(i + vec3f(1., 0., 0.)), u.x), mix(hash(i + vec3f(0., 1., 0.)), hash(i + vec3f(1., 1., 0.)), u.x), u.y);
  let b = mix(mix(hash(i + vec3f(0., 0., 1.)), hash(i + vec3f(1., 0., 1.)), u.x), mix(hash(i + vec3f(0., 1., 1.)), hash(i + vec3f(1., 1., 1.)), u.x), u.y);
  return mix(a, b, u.z) * 2. - 1.;
}
fn melt(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
fn turned(p: vec2f, by: f32) -> vec2f { return vec2f(p.x * cos(by) - p.y * sin(by), p.x * sin(by) + p.y * cos(by)); }
fn egg(p: vec3f, e: vec4f) -> f32 {
  let r = vec3f(e.zw, e.z * .92); let q = vec3f(turned(p.xy - e.xy, body[2].x), p.z) / r;
  let k = length(q);
  return k * (k - 1.) / max(length(q / r), .0001);
}
fn cone(p: vec3f, a: vec4f, b: vec4f) -> f32 {
  let way = b.xyz - a.xyz; let h = clamp(dot(p - a.xyz, way) / max(dot(way, way), .000001), 0., 1.);
  return length(p - a.xyz - way * h) - mix(a.w, b.w, h);
}
/** A spot of the trunk as the skin knows it: round the axis, up along that, and out. */
fn skin(p: vec3f) -> vec3f {
  let q = vec3f(turned(p.xy - body[1].xy, body[2].x), p.z);
  let round = turned(q.xz, body[2].y);
  let high = q.y / body[1].w;
  return vec3f(round.x / body[1].z, high, round.y / body[1].z);
}
struct Found { d: f32, part: f32 }
/** How far a spot is from the surface, and whether that belongs to the trunk (0), a leg (1), an arm (2), a rootlet (3), the stalk (4), the berry (5) or a thing that only stands in for the painted one (6). */
fn near(p: vec3f) -> Found {
  let s = skin(p);
  var d = melt(egg(p, body[0]), egg(p, body[1]), .85);
  // Rings of its years, and the unevenness of all that has grown between stones.
  let wrinkle = sin(s.y * 11.5 + 1.1 * lumps(s * 2.1) + .5);
  d += .026 * lumps(s * 1.9 + 3.) + .009 * lumps(s * 5.1) - .006 * wrinkle * smoothstep(-.35, -.9, s.y);
  var part = 0.;
  for (var i = 0; i < 2; i++) {
    let j = LEGS + i * ${LEG};
    let leg = melt(cone(p, body[j], body[j + 1]), cone(p, body[j + 1], body[j + 2]), .1) + .014 * lumps(vec3f(p.xy * 4. - body[j + 2].xy * 4., f32(i) * 7.));
    if (leg < d) { part = 1.; }
    d = melt(d, leg, .17);
  }
  for (var i = 0; i < 2; i++) {
    let j = ARMS + i * ${ARM};
    var arm = 9.;
    // Where it leaves the trunk it grows out of that, and farther on it only touches it.
    for (var k = 0; k < ${ARM - 1}; k++) { let one = cone(p, body[j + k], body[j + k + 1]); arm = select(melt(arm, one, .06), one, k == 0); }
    arm += .012 * lumps(vec3f(p.xy * 5. - body[j + ${ARM - 1}].xy * 5., f32(i) * 5.));
    let along = clamp(length(p.xy - body[j].xy) / max(length(body[j + ${ARM - 1}].xy - body[j].xy), .01), 0., 1.);
    if (arm < d) { part = 2.; }
    d = melt(d, arm, mix(.26, .035, smoothstep(.12, .62, along)));
  }
  if (body[FRUIT].w > 0.) {
    let berry = length(p - body[FRUIT].xyz) - body[FRUIT].w;
    if (berry < d) { part = 5.; }
    d = min(d, berry);
  }
  if (body[POT].w > 0.) {
    // Its round bottom is up, and the near edge of its mouth below.
    let q = turned(p.xy - body[POT].xy, -body[POT].z);
    let k = length(q / select(vec2f(${POT[2]}, ${POT[3]}), vec2f(${POT[0]}, ${POT[1]}), q.y > 0.));
    let pot = max(max((k - 1.) * .6, 1.1 - p.z), (p.z - 1.3 - .45 * sqrt(max(0., 1. - k * k))) * .6);
    if (pot < d) { part = 6.; }
    d = min(d, pot);
  }
  if (body[PAPER].w > 0.) {
    let q = turned(p.xy - body[PAPER].xy, -body[PAPER].z);
    let paper = max(max(abs(q.x) - ${PAPER[0]}, max(q.y - ${PAPER[1]}, -${PAPER[2]} - q.y)), abs(p.z - body[PAPER].w) - .012);
    if (paper < d) { part = 6.; }
    d = min(d, paper);
  }
  for (var i = 0; i < ${HAIRS}; i++) {
    let j = THIN + i * ${HAIR};
    let reach = length(p - body[j].xyz) - .62;
    if (reach > d) { continue; }
    let hair = melt(cone(p, body[j], body[j + 1]), cone(p, body[j + 1], body[j + 2]), .02);
    if (hair < d) { part = 3.; }
    d = melt(d, hair, select(.05, .012, body[FRUIT].w + body[POT].w > 0.));
  }
  let stalk = melt(cone(p, body[STALK], body[STALK + 1]), cone(p, body[STALK + 1], body[STALK + 2]), .04) - .012 * sin((p.y - body[STALK].y) * 42. + 3. * p.x);
  if (stalk < d) { part = 4.; }
  d = melt(d, stalk, .10);
  return Found(d, part);
}

fn over(under: vec3f, ink: vec3f, cover: f32) -> vec3f { return mix(under, ink, clamp(cover, 0., 1.)); }
const SOFT = .009;
/** A brush stroke that bends from one end over a middle to the other and thins out at both. */
fn stroke(p: vec2f, a: vec2f, b: vec2f, c: vec2f, wide: f32) -> f32 {
  var d = 9.; var from_ = a;
  for (var i = 1; i < 11; i++) {
    let t = f32(i) / 10.; let to = mix(mix(a, b, t), mix(b, c, t), t);
    let way = to - from_; let h = clamp(dot(p - from_, way) / dot(way, way), 0., 1.);
    d = min(d, length(p - from_ - way * h) - wide * (.45 + .55 * sin(3.1416 * clamp((t - .1 + .1 * h) * .86 + .07, 0., 1.))));
    from_ = to;
  }
  return smoothstep(SOFT, -SOFT, d);
}
const INK = vec3f(.135, .092, .070);
/** The face, in map units about its middle on the skin. */
fn face(p: vec2f, under: vec3f, rough: f32) -> vec3f {
  let open = body[3].x; let tight = body[3].y; let laugh = body[3].z; let brow = body[4].w; let blush = body[BLUSH].x;
  var c = under;
  for (var i = 0; i < 2; i++) {
    let s = f32(i) * 2. - 1.;
    let cheek = length((p - vec2f(s * .62, -.13)) * vec2f(1., 1.22)) / .19 + .22 * rough;
    c = over(c, vec3f(.93, .52, .40), blush * .78 * smoothstep(1.12, .35, cheek));
    let q = vec2f((p.x - s * .405) * s, p.y - .13);
    if (tight > .5) { c = over(c, INK, max(stroke(q, vec2f(.13, .11), vec2f(.02, .055), vec2f(-.12, .0), .034), stroke(q, vec2f(.13, -.105), vec2f(.02, -.055), vec2f(-.12, .0), .034))); }
    else if (laugh > .5) { c = over(c, INK, stroke(q, vec2f(-.155, -.07), vec2f(.0, .27), vec2f(.155, -.05), .037)); }
    else if (open < .18) { c = over(c, INK, stroke(q, vec2f(-.15, .03), vec2f(.0, -.12), vec2f(.15, .04), .032)); }
    else {
      // The inner ends of its eyes stand higher: that is what makes it look so trusting.
      let e = turned(q, .38) / vec2f(.122 * (.92 + .1 * open), .158 * open);
      let eye = (length(e) - 1.) * .13;
      c = over(c, vec3f(.55, .40, .25), .55 * smoothstep(.035, .0, eye));
      c = over(c, mix(vec3f(.40, .25, .14), INK * .8, smoothstep(-.95, -.05, e.y + .25 * e.x * s)), smoothstep(SOFT, -SOFT, eye));
      let light = p - vec2f(s * .405 + .035, .13 + .066 * open + .02 * body[3].w);
      // A half shut eye covers part of its lights.
      let within = smoothstep(.0, -.016, eye) * smoothstep(.2, .55, open);
      c = over(c, vec3f(1., .99, .95), within * smoothstep(.040 + SOFT, .040 - SOFT, length(light * vec2f(1., .85))));
      c = over(c, vec3f(.92, .80, .62), .8 * within * smoothstep(.020 + SOFT, .020 - SOFT, length(light + vec2f(.075, .135 * open))));
    }
    if (abs(brow) > .12) { c = over(c, vec3f(.42, .29, .17), min(.9, abs(brow) * 1.3) * stroke(q, vec2f(-.15, .27 - .1 * brow), vec2f(.0, .34), vec2f(.16, .28 + .09 * brow), .023)); }
  }
  let wide = body[4].x * .5; let gape = body[4].y; let bend = body[4].z;
  let m = p - vec2f(.0, -.225); let u = m.x / max(wide, .01);
  if (gape < .09) {
    // A crooked line, as a crack in a root would be.
    let lip = bend * .075 * (u * u - .55) - .012 * sin(u * 5.) * step(.2, abs(bend));
    let d = abs(m.y - lip) - .024 * sqrt(max(0., 1.06 - u * u));
    c = over(c, vec3f(.33, .17, .11), smoothstep(SOFT, -SOFT, max(d, (abs(u) - 1.) * wide)));
    for (var i = 0; i < 2; i++) { let s = f32(i) * 2. - 1.; c = over(c, vec3f(.45, .27, .17), .8 * step(.2, bend) * smoothstep(.026 + SOFT, .026 - SOFT, length(m - vec2f(s * wide, bend * .036)))); }
  } else {
    // The upper lip has two soft dents. The lower one hangs from its corners.
    let upper = bend * .10 * (u * u - .35) + .026 * cos(u * 6.) * step(.3, bend) + select(gape * .42 * sqrt(max(0., 1. - u * u)), 0., bend > .3);
    let lower = -gape * pow(max(0., 1. - pow(abs(u), 2.5)), .62) + bend * .065 * u * u;
    let d = max(max(m.y - upper, lower - m.y), (abs(u) - 1.) * wide);
    c = over(c, vec3f(.38, .20, .13), smoothstep(.022 + SOFT, .022 - SOFT, d));
    let deep = mix(vec3f(.30, .09, .08), vec3f(.47, .17, .13), smoothstep(.0, -gape, m.y));
    let tongue = length((m - vec2f(.01 - .02 * wide, -gape * .98)) / vec2f(wide * .72, gape * .52)) - 1.;
    c = over(c, over(deep, vec3f(.90, .52, .43), smoothstep(.10, -.06, tongue)), smoothstep(SOFT, -SOFT, d));
  }
  return c;
}

/** What one line of sight meets: its colour and how much of it is covered. */
fn seen(q: vec2f) -> vec4f {
  var z = 2.3; var last = 9.; var graze = 9.; var from_ = 9.; var nearest = 9.; var hit = Found(9., 0.);
  for (var i = 0; i < 90; i++) {
    let one = near(vec3f(q, z));
    if (one.d < .0025) { hit = one; break; }
    nearest = min(nearest, one.d);
    if (one.d > last && last < graze && last < .05) { graze = last; from_ = z; }
    last = one.d;
    z -= max(.006, one.d * .72);
    if (z < -2.3) { break; }
  }
  let edge = lumps(vec3f(q * 5.2, view.seed));
  // The line round it is thin and dry where the light comes from, and stronger below.
  let low = clamp(.5 + .32 * (q.x - body[0].x) - .22 * (q.y - body[0].y), 0., 1.);
  let line = (.013 + .017 * low) * (1. + .45 * edge);
  let brown = mix(vec3f(.55, .41, .25), vec3f(.33, .235, .15), low);
  if (hit.d > .01) { return vec4f(brown, smoothstep(line, line - .008, nearest) * smoothstep(-.62, -.25, edge + low)); }
  let p = vec3f(q, z); let e = vec2f(.012, -.012);
  let n = normalize(e.xyy * near(p + e.xyy).d + e.yyx * near(p + e.yyx).d + e.yxy * near(p + e.yxy).d + e.xxx * near(p + e.xxx).d);
  var open = 0.;
  for (var i = 1; i < 6; i++) { let h = f32(i) * .075; open += (h - near(p + n * h).d) * exp2(-f32(i)); }
  let shut = clamp(1. - 3.4 * open, 0., 1.);
  let to = normalize(vec3f(-.52, .66, .58));
  var lit = 1.; var t = .05;
  for (var i = 0; i < 14; i++) { let d = near(p + to * t).d; lit = min(lit, 5.5 * d / t); t += clamp(d, .04, .2); if (lit < .01) { break; } }
  let s = skin(p); let limb = vec3f(p.xy * 1.7, hit.part * 3.);
  let at = select(limb, s * 1.6, hit.part < .5);
  let broad = lumps(at * 1.7 + 5.); let small = lumps(at * 6.3); let fine = lumps(vec3f(at.x * 9., at.y * 24., at.z * 9.));
  let sun = clamp(dot(n, to), 0., 1.) * mix(.55, 1., smoothstep(0., .8, lit));
  // Four flat tones with broken edges, warm in the light and cool in the shade.
  let tone = .20 + .74 * sun + .08 * n.y + .045 * broad + .045 * small + .03 * fine;
  var c = mix(vec3f(.535, .435, .290), vec3f(.735, .590, .375), smoothstep(.14, .26, tone));
  c = mix(c, vec3f(.868, .745, .515), smoothstep(.27, .40, tone));
  c = mix(c, vec3f(.950, .868, .668), smoothstep(.46, .66, tone));
  c = mix(c, vec3f(.990, .948, .800), smoothstep(.76, .94, tone));
  // The green dusk of the wood from below and behind.
  c = mix(c, vec3f(.44, .47, .37), .34 * smoothstep(.05, -.62, dot(n, normalize(vec3f(-.7, .5, .35)))));
  c *= mix(vec3f(.52, .44, .36), vec3f(1.), smoothstep(.05, .85, shut));
  c = mix(c, c * vec3f(.94, .84, .68), .34 * smoothstep(.22, .55, broad + .5 * small) + .30 * smoothstep(.34, .52, small));
  if (hit.part < .5) {
    // Rings that come and go, darker below than above, and the crease where the face ends.
    let bent = s.y + .10 * s.x * s.x + .035 * lumps(vec3f(s.x * 1.4, s.y * 3., s.z * 1.4));
    for (var i = 0; i < 8; i++) {
      let k = f32(i); let y = -.70 - .26 * k + .05 * sin(k * 2.7);
      let there = smoothstep(-.10, .30, lumps(vec3f(s.x * 1.5 + k * 5.3, k * 3.1, s.z * 1.5)));
      c *= 1. - vec3f(.20, .30, .42) * there * smoothstep(.022, .004, abs(bent - y - .02 * small)) * (.65 + .35 * small);
    }
    for (var i = 0; i < 2; i++) { let k = f32(i); c *= 1. - vec3f(.10, .16, .24) * smoothstep(.05, .45, lumps(vec3f(s.x * 1.8, k * 9., s.z * 1.8))) * smoothstep(.022, .004, abs(bent - .72 - .13 * k)); }
    let on = vec3f(turned(p.xy - body[2].zw, body[2].x), p.z);
    let round = atan2(on.x, on.z) - body[2].y;
    let turn_ = atan2(sin(round), cos(round));
    if (abs(turn_) < 1.45 && on.z * cos(body[2].y) > -1.2) {
      let f = vec2f(turn_ * .92, on.y / (1. - .15 * abs(body[3].w)));
      c = face(f, c, small);
    }
  }
  if (hit.part > 1.5 && hit.part < 2.5) { c *= 1. - vec3f(.16, .24, .34) * smoothstep(.55, .95, sin(length(p.xy - body[ARMS].xy) * 21. + 2.4 * lumps(vec3f(p.xy * 3., 2.)))) * smoothstep(-.2, .5, small + .2); }
  if (hit.part > 2.5) { c = mix(c, c * vec3f(.90, .74, .55), .7); }
  if (hit.part > 3.5) { c = mix(c, vec3f(.50, .40, .22) * (.55 + .8 * sun), .75); }
  if (hit.part > 5.5) { return vec4f(.05, .25, 1., 1.); }
  if (hit.part > 4.5) {
    // Ripe, smooth and round, with one light.
    c = mix(vec3f(.40, .03, .06), vec3f(.83, .10, .09), smoothstep(.15, .75, tone));
    c = mix(c, vec3f(.95, .34, .24), .6 * smoothstep(.80, 1.05, tone));
    c = mix(c, vec3f(1., .93, .88), smoothstep(.34, .22, length((p.xy - body[FRUIT].xy) / body[FRUIT].w - vec2f(-.36, .44)) * 1.25));
  }
  // Where a limb passes before something farther back, its edge is drawn as well.
  c = mix(c, vec3f(.44, .31, .18), .85 * smoothstep(line * 1.5, line * .6, graze) * smoothstep(.05, .16, from_ - z));
  return vec4f(c, 1.);
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2u(u32(view.corner.x), u32(view.corner.y));
  let own = vec2f(id.xy);
  var sum = vec4f(0.);
  for (var i = 0; i < 4; i++) {
    let p = own + vec2f(.25 + .5 * f32(i % 2), .25 + .5 * f32(i / 2));
    let one = seen(vec2f(p.x - body[${COUNT + 7}].x, body[${COUNT + 7}].y - p.y) / view.unit);
    sum += vec4f(one.rgb * one.a, one.a);
  }
  textureStore(sheet, id.xy + size, vec4f(sum.rgb / max(sum.a, .0001), sum.a / 4.));
}`;

/** Draws poses on a sheet, each in a cell of its own: so many pixels wide and high, the spot between the soles so far from its corner, and so many pixels to a map unit. */
export type Cells = Readonly<{ size: readonly [number, number]; cell: readonly [number, number]; foot: readonly [number, number]; scale: number }>;
export async function drawFlesh(gpu: GPUDevice, poses: readonly (Readonly<{ pose: Pose; later?: Arms; at: readonly [left: number, top: number] }>)[], { size: [wide, high], cell, foot, scale }: Cells) {
  const picture = gpu.createTexture({ size: [wide, high], format: 'rgba8unorm', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC });
  const run = kernelsOf(gpu, FLESH, { body: 0, view: 1, sheet: 2 })('main');
  const sheet = picture.createView() as unknown as GPUTexture;
  for (const { pose, later, at } of poses) {
    const numbers = Float32Array.from([...numbersOf(pose, later), ...foot, 0, 0]);
    const body = gpu.createBuffer({ size: numbers.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    gpu.queue.writeBuffer(body, 0, numbers);
    const view = gpu.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    gpu.queue.writeBuffer(view, 0, Float32Array.from([...at, scale, 1]));
    compute(gpu, (pass) => { run(pass, { body, view, sheet }, [Math.ceil(cell[0] / 8), Math.ceil(cell[1] / 8)]); });
    await gpu.queue.onSubmittedWorkDone();
    body.destroy();
    view.destroy();
  }
  const canvas = new OffscreenCanvas(wide, high);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray((await bytesOf(gpu, picture)).buffer), wide, high), 0, 0);
  picture.destroy();
  return canvas;
}
