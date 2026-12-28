import { SEA_SHORE, WINDOW_SHORE } from '../../art/motion';
import { FINEST_LEVEL, scaleOf } from '../../art/scroll';
import { MOST_RESTING } from '../contract';
import { float } from './numbers';

/** How the scene and reflections read the current and the edge of the water. */
export const COURSE = `
/** Way and pace of the paint, how far it moves at all and how far it is water, from what the map holds. */
fn course(m: vec4f) -> vec4f {
  let v = (m.rg * 255. - 128.) / 127. * frame.alive;
  let runs = m.b * 2. - 1.;
  return vec4f(v * smoothstep(.02, .06, length(v)), smoothstep(.05, .25, abs(runs)), smoothstep(.05, .25, -runs));
}`;

/** Falls, rivers and lava that run, and water that lies open. */
export const WATER = `
/** Seconds a sample travels before another takes its place, and its speed at full pace in CSS pixels a second. */
const SPAN = 1.7; const PACE = 84.;
/** CSS pixels of an 亿里 at the closest zoom. */
const CLOSEST = ${float(scaleOf(FINEST_LEVEL))};

${COURSE}
fn flowing(offset: vec2f) -> vec4f { return course(textureSampleLevel(motion, clamped, here + offset / frame.pixels, 0.)); }
/** How little stands before the water where a displaced sample comes from. The soft edge of a post or a hull is a little wider than its outline. */
fn open(offset: vec2f) -> f32 {
  let rim = vec2f(1.6 * frame.ratio);
  return 1. - max(stands(offset), max(stands(offset + rim), stands(offset - rim)));
}
/** How far the paint there is clear of the bank. */
fn inner(m: vec4f) -> f32 { return select(smoothstep(.28, .46, 1. - m.b * 2.), 1., m.b > .5); }
/** Distance to the shore in 亿里, a little way into the land below 0. The map reaches half its scale 3 亿里 out and fades away at the edge of a window. */
fn shore(m: vec4f) -> f32 {
  let far = clamp((${float(1 - WINDOW_SHORE.at)} - 2. * (.5 + (m.b - .5) / max(m.a, .02))) / ${float(1 - WINDOW_SHORE.at)}, -.43, .96);
  return ${float(WINDOW_SHORE.halfway)} * far / (1. - max(far, 0.));
}
/** How much water there is, room to move in CSS pixels, distance to the open coast in 亿里, how much surf it has, whether it lies open even while it moves, how little stands before it, and how far the coast of the sea is in 亿里 where the maps of a window know it, below 0 on land. */
struct Water { much: f32, room: f32, coast: f32, surf: f32, wide: f32, bare: f32, edge: f32 }
var<private> lies: Water;
fn waterHere(m: vec4f) -> Water {
  // Most ground is dry, and close up the maps know it.
  if (known >= 1. && max(m.z, m.w) <= 0.) { return Water(0., 0., 0., 0., 0., 1. - stood, -9.); }
  let css = frame.scale / frame.ratio;
  let far = apart(sea, vec2f(ground.x - WORLD.x, WORLD.y - ground.y) / WORLD.z, log2(frame.camera.z / WORLD.z * f32(textureDimensions(sea).y)));
  var off = min((far.rg - ${float(SEA_SHORE.at)}) / ${float(1 - SEA_SHORE.at)}, vec2f(.97));
  off = ${float(SEA_SHORE.halfway)} * off / (1. - off);
  // The maps of a window know the shore exactly, but count in coarser and coarser steps farther out.
  let edge = shore(moving); let near = max(edge, 0.); let room = mix(max(off.x, 0.), mix(near, max(near, off.x), smoothstep(7., 18., near)), known); let out_ = off.y * step(0., off.x);
  let bare = 1. - stood;
  return Water(mix(smoothstep(-.5, 1., off.x * css), m.w, known) * bare, room * css, out_, far.b * step(-9., off.x), smoothstep(16., 30., max(room, out_)), bare, edge - 9. * smoothstep(-3.5, -6., off.x));
}
/** How far a sample that has travelled belongs to the same stream: it runs the same way there, nothing stands before it, and it is no nearer to the bank, whose painted line would drift along. */
fn kin(way: vec2f, offset: vec2f) -> f32 {
  let map = textureSampleLevel(motion, clamped, here + offset / frame.pixels, 0.); let begin = course(map);
  return within(offset) * open(offset) * smoothstep(.1, .9, begin.z) * smoothstep(.2, .7, dot(way, begin.xy) / max(dot(way, way), dot(begin.xy, begin.xy))) * min(1., (inner(map) + .02) / max(inner(moving), .1));
}
/** A way along the stream follows its bend, so that a line of the paint stays the line it is. */
fn round_(way: vec2f) -> vec2f {
  let half_ = flowing(way * .5);
  let turned = select(1., -1., dot(half_.xy, way) < 0.);
  return mix(way, length(way) * turned * half_.xy / max(length(half_.xy), .01), half_.z * step(.05, length(half_.xy)));
}
/** 0 for a sample of rock, moss or lamps on its way over water that is not as warm. */
fn warmth(begin: vec3f, own: vec3f) -> f32 { return smoothstep(.05, 0., max(begin.r - begin.b, 0.) - max(own.r - own.b, 0.)); }
/** 0 for a sample of the crust on its way over glowing lava. */
fn glows(begin: vec3f, own: vec3f) -> f32 { return smoothstep(.12, .03, dot(own - begin, LUMA)); }
/** Threads of light that run along a stream, from -.5 to .5, new ones each time a sample starts afresh. */
fn threads(way: vec2f, back: vec2f, on: vec2f, turn: f32, share: f32) -> f32 {
  var run = 0.;
  for (var i = 0; i < 2; i++) {
    let along = way * (f32(i) - .5) * 20. * frame.detail;
    run += mix(grain(ground + (along + back) * frame.camera.z, 78., vec2f(.37, .61) * floor(turn)).r, grain(ground + (along + on) * frame.camera.z, 78., vec2f(.37, .61) * floor(turn + .5) + .19).r, share);
  }
  return run * .5 - .5;
}
/**
 * A fall is a veil of many fine threads. Its paint stays where it is, so nothing tears at a lip, on a ledge or in the mist it goes
 * down in: only light runs down in it, in long runs that overtake each other and in threads finer than the painted ones.
 */
fn falling(c: vec3f, much: f32) -> vec3f {
  // It lies on water painted lighter than what is around it, the more the plainer that stands out: not on the rock or
  // the mist between, not on a pale stone, and it ends softly where the map does.
  let own = paint(vec2f(0.)); let low = textureSampleLevel(scene, clamped, here, 5.5 + log2(frame.detail)).rgb;
  let light = dot(c, LUMA); let stands_out = dot(own - low, LUMA); let thread = dot(own - textureSampleLevel(scene, clamped, here, 3.5 + log2(frame.detail)).rgb, LUMA);
  let veil = smoothstep(-.08, .12, thread) * max(smoothstep(.02, .15, stands_out), smoothstep(.01, .07, thread)) * warmth(own, low) * smoothstep(.30, .42, 1. - moving.b * 2.);
  let runs = grainOver(ground, vec2f(1., .14), 110., vec2f(0., .16) * frame.time).r * .5 + grainOver(ground, vec2f(1.6, .18), 130., vec2f(.41, .30) * frame.time).g * .5 - .5;
  let threads_ = grainOver(ground, vec2f(2.4, .16), 74., vec2f(.17, .62) * frame.time).b - .5;
  let gain = clamp(runs * 2.1 + threads_ * 1.8, -.55, .6) * much * veil;
  return c * (1. + min(gain, 0.) * smoothstep(.10, .25, stands_out) * vec3f(.62, .52, .44)) + c * (1. - light) * max(gain, 0.) * 1.5;
}

/**
 * Rivers and lava run, mist drifts and whirls turn: two samples of the paint travel along the stream
 * and take turns, so it moves for ever and never leaves its place. A fall is lit instead.
 */
fn streams(c_: vec3f, m: vec4f) -> vec3f {
  var c = c_;
  lies = waterHere(m);
  let pace = length(m.xy); let liquid = m.w / max(m.z, .01);          // 1 on water, up to its very edge; 0 on lava and cloud
  // Lava and cloud stand still along their rims, which lie on rock.
  var moves = m.z * lies.bare * mix(smoothstep(.2, .8, moving.b * 2. - 1.), 1., liquid);
  if (pace <= .02 || moves <= .01) { return c; }
  stir(SUDDENLY);
  let room = lies.room;
  let falls = smoothstep(.46, .60, pace) * (1. - lies.wide) * liquid;
  if (falls > .01) { c = falling(c, falls * moves); }
  moves *= 1. - falls;
  if (moves <= .01) { return c; }
  let reach = PACE * SPAN * frame.detail * exp2((min(frame.patternLevel, 7.) - 6.6) * .6);
  // Places far apart change samples at different moments, so the change never shows as a beat. Close
  // neighbours must agree, or the paint between them would be stretched.
  let turn = frame.time / SPAN + dot(ground, vec2f(.0011, .0007));
  let a = fract(turn); let b = fract(turn + .5); let share = abs(1. - 2. * a);
  // Every sample sets out from another spot, or the stream would show the same picture again and again.
  let off = (fract(sin(vec2f(floor(turn), floor(turn + .5) + .5) * 12.9898) * 43758.5453) - .5) * .7 - .5;
  let back = round_(-m.xy * (a + off.x) * reach); let on = round_(-m.xy * (b + off.y) * reach);
  // Where the pace changes within a few pixels, as at the lip of a fall, a sample would be squeezed into a line.
  let step_ = 3. * frame.ratio;
  let change = vec4f(textureSampleLevel(motion, clamped, here + vec2f(step_, 0.) / frame.pixels, 0.).rg, textureSampleLevel(motion, clamped, here + vec2f(0., step_) / frame.pixels, 0.).rg) - moving.rgrg;
  let torn = length(change) * 2. / step_ * reach;
  // A sample from outside the stream counts for nothing, so banks and halls are never dragged along.
  // Light and shade belong to the place, and only the grain of the paint travels: so the dark under a bridge stays there.
  // Close to a bank it is measured in a smaller circle, or the bank itself would darken the water.
  let broad = mix(3.5, min(3.5, log2(max(room, 1.)) + .5), liquid) + log2(frame.detail);
  let low = textureSampleLevel(scene, clamped, here, broad).rgb; var own = paint(vec2f(0.)); var first = paint(back); var second = paint(on);
  let one = (1. - share) * kin(m.xy, back) * smoothstep(.8, .3, torn * abs(a + off.x)) * mix(glows(first, own), warmth(first, own), liquid);
  let two = share * kin(m.xy, on) * smoothstep(.8, .3, torn * abs(b + off.y)) * mix(glows(second, own), warmth(second, own), liquid);
  // Where a stream ends one of them is missing, and the paint that stays takes its turn.
  let rest = .05 + .8 * (1. - one - two);
  let parts = vec3f(one, two, rest) / (one + two + rest);
  first -= textureSampleLevel(scene, clamped, here + back / frame.pixels, broad).rgb;
  second -= textureSampleLevel(scene, clamped, here + on / frame.pixels, broad).rgb;
  own -= low;
  let moved = first * parts.x + second * parts.y + own * parts.z;
  // Laid over each other the samples are flatter than one alone, which would show as breathing.
  // What others have moved here already, such as mist, stays.
  c = max(c + (moved * mix(1., 1. / length(parts), .6 * (1. - .8 * hot)) - own) * moves, vec3f(0.));

  // Threads of light run along with it, but not on a sea, which is too wide for them and keeps the light of open water while it turns.
  let river = smoothstep(.10, .45, pace) * (1. - max(lies.wide, smoothstep(2., 8., lies.coast))); let lava = hot * (1. - liquid);
  // From afar a river is a few pixels wide, and all of it is lit.
  let bank = mix(.8, 7., smoothstep(2.4, 5.2, frame.level)); let stream = max(river * liquid * smoothstep(0., bank, room), lava * .7) * moves;
  if (stream <= .01) { return c; }
  let light = dot(c, LUMA); let thread = threads(m.xy / pace, back, on, turn, share); let water = stream * (1. - lava) * mix(1.6, 1., smoothstep(2.4, 5.2, frame.level));
  let fuller = swollen(); let gain = (thread + .22 * fuller) * stream * (.55 + .5 * fuller); let heat = thread * stream * 2.6;
  // What is bright already gains little, so that mist and foam never burn out. Fire glows up in its own colour and cools to a dark red.
  let lit = c * (1. + min(gain, 0.)) + c * 1.4 * (1. - c) * max(gain, 0.);
  let burns = select(1. - (1. - c) * (1. - vec3f(.80, .34, .07) * light * min(heat, 1.)), c * mix(vec3f(1.), vec3f(.86, .40, .25), min(-heat, 1.)), heat < 0.);
  c = mix(lit, burns, lava);
  c += gleam(c) * (1. - light) * smoothstep(.03, .28, thread) * water * .12;
  // Close up the foam that is painted where a river brushes its banks and the rocks in it comes and goes.
  return c + gleam(c) * (1. - light) * smoothstep(0., .06, light - dot(low, LUMA)) * smoothstep(9., 3., room) * smoothstep(.02, .2, thread + .16 * fuller) * water * smoothstep(5., 6.4, frame.level) * (.2 + .36 * fuller);
}

/** Where a fall breaks, white mist churns, rises and drifts off. */
fn spray(c: vec3f) -> vec3f {
  let near = hung.g * lies.bare * frame.alive;
  if (near <= .01) { return c; }
  stir(SUDDENLY);
  // Billows bend far and puffs a little, and the thinner the mist the fewer of them are left, so that it frays and ends nowhere in a line.
  let bend = (grain(ground, 240., vec2f(.02, -.06) * frame.time).rg - .5) * frame.camera.z * frame.detail;
  let puffs = grainOver(ground + bend * 46., vec2f(1., .8), 210., vec2f(.032, -.14) * frame.time).r * .55 + grain(ground + bend * 20., 76., vec2f(-.05, -.42) * frame.time).g * .45;
  let body = near * smoothstep(.34, .84, puffs + near * .32);
  // It takes its light from the place: over a black abyss there is none, and where the air is bright with mist already there is little to add.
  let around = textureSampleLevel(scene, clamped, here, 6.).rgb; let tone = mix(min(around * 1.45, vec3f(.9)), vec3f(.86, .93, .97), .45 + .3 * near);
  let lit = dot(around, LUMA);
  return mix(c, tone, body * mix(.5, .8, near) * smoothstep(.05, .20, lit) * (1. - .75 * smoothstep(.35, .65, lit)));
}

/** Three numbers from 0 to 1 that follow from a cell of the ground and a count. */
fn chances(cell: vec2f, count: f32) -> vec3f {
  var v = vec3u(vec3i(vec3f(cell, count))) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3f(v) / 4294967295.;
}
/** A spark in every cell, each at a spot and a moment of its own, and few of them large. */
fn spark(p: vec2f, cell: vec2f, beat: f32, grow: f32) -> f32 {
  let id = floor(p / cell);
  let turn = frame.time / beat + chances(id, 0.).x * 7.; let life = fract(turn);
  let h = chances(id, floor(turn) + 1.);
  let d = (p - (id + .25 + .5 * h.xy) * cell) * grow / (vec2f(1.9, .95) + vec2f(2.6, .5) * h.z * h.z);
  return (.35 + .65 * h.z) * smoothstep(0., .04, life) * smoothstep(.22, .04, life) * exp(-dot(d, d) * 1.1);
}
/** Rings on their way out, so many CSS pixels from where they began and so many seconds old. The first one runs ahead, and those behind it follow closer and closer together. */
fn ringing(r: f32, age: f32) -> f32 {
  let behind = max(3. + 17. * age - r, 0.);
  return sin(behind * (.34 + .006 * behind)) * exp(-behind * .055) * smoothstep(0., 3., behind) * smoothstep(4.6, 1., age) * smoothstep(0., .2, age);
}
/** Where a fish rose or a drop fell: the slope of its rings, and how bright they are. */
fn rings(p: vec2f, cell: vec2f, beat: f32) -> vec3f {
  let id = floor(p / cell);
  let turn = frame.time / beat + chances(id, 0.).x * 7.; let age = fract(turn) * beat;
  let h = chances(id, floor(turn) + 1.);
  if (h.z < .5 || age > 4.6) { return vec3f(0.); }
  let d = (p - (id + .5 + (h.xy - .5) * .3) * cell) * vec2f(1., 2.);
  let r = length(d);
  return vec3f(d / max(r, 1.), 1.) * ringing(r, age);
}
/** The same round a boat at rest, which gives with the swell and sends them out from its sides. */
fn rocking() -> vec3f {
  var sum = vec3f(0.);
  for (var i = 0; i < ${MOST_RESTING}; i++) {
    if (its.resting[i].z <= 0.) { break; }
    var d = (px - its.resting[i].xy) * frame.camera.z * CLOSEST;
    let half_ = its.resting[i].z * frame.camera.z * CLOSEST;
    d = vec2f(sign(d.x) * max(abs(d.x) - half_ * .8, 0.), d.y * 2.);
    let r = length(d);
    if (r > 90.) { continue; }
    let beat = 6. + 4. * fract(its.resting[i].w * 7.); let turn = frame.time / beat + its.resting[i].w; let age = fract(turn) * beat;
    sum += vec3f(d / max(r, 1.), 1.) * ringing(max(r - half_ * .3, 0.), age) * (.35 + .65 * chances(vec2f(floor(turn), f32(i)), 3.).x);
  }
  return sum;
}
/** Light that ripples gather on the bottom: the seams between cells that wander. */
fn net(p: vec2f, t: f32) -> f32 {
  let id = floor(p); let f = p - id;
  var near = 9.; var next = 9.;
  for (var i = 0; i < 9; i++) {
    let o = vec2f(f32(i % 3), f32(i / 3)) - 1.;
    let h = chances(id + o, 5.);
    let d = length(o + .5 + .46 * sin(t * (.5 + h.z) + h.xy * 6.283) - f);
    next = select(min(next, d), near, d < near);
    near = min(near, d);
  }
  return next - near;
}
/** The surface as the wind leaves it: the slope of its ripples, sideways and towards the reader, how hard a gust blows, how much light lies on it, and its slow swell. */
struct Surface { lean: vec2f, gust: f32, glade: f32, swell: vec4f }
fn surfaceAt(p_: vec2f, apart: f32) -> Surface {
  var p = p_;
  let breeze = textureSampleLevel(grainMap, tiled, p * vec2f(.62, 1.35) / 1250. + vec2f(-.014, .009) * frame.time, levelOf(grainMap, apart * 1.35 / 1250.)); let swell = textureSampleLevel(grainMap, tiled, p * vec2f(.35, 1.2) / 760. + vec2f(.006, .022) * frame.time, levelOf(grainMap, apart * 1.2 / 760.));
  let gust = smoothstep(.49, .70, breeze.r * .8 + swell.a * .2);
  // A gust draws short, crowded strokes, and between gusts the water lies calm under a few long ones. They are bent
  // and crowded unevenly, so that they never lie like the ribs of a cloth.
  p += (breeze.gb - .5) * vec2f(150., 62.);
  let rise = vec2f(0., 2.4); let crowded = vec2f(.40, 1.9) / 260.; let long_ = vec2f(.13, .80) / 330.; let one = vec2f(.016, .070) * frame.time; let two = vec2f(-.010, .034) * frame.time;
  let sharp = levelOf(grainMap, apart * crowded.y); let soft_ = levelOf(grainMap, apart * long_.y);
  let a = textureSampleLevel(grainMap, tiled, p * crowded + one, sharp).rg; let b = textureSampleLevel(grainMap, tiled, p * long_ + two, soft_).ba;
  let up = textureSampleLevel(grainMap, tiled, (p + rise) * crowded + one, sharp).r; let over = textureSampleLevel(grainMap, tiled, (p + rise) * long_ + two, soft_).b;
  let calm_ = vec2f((b.y - .5) * 1.1, (over - b.x) * 4.6); let windy = vec2f((a.y - .5) * .45 + (b.y - .5) * .9, (up - a.x) * 5.2 + (over - b.x) * 2.6);
  return Surface(mix(calm_, windy, gust), gust, smoothstep(.44, .76, breeze.a * .7 + swell.b * .3), swell);
}
/**
 * The surface at a spot. Its strokes shrink with the ground, and from afar one would see how they repeat. So there they are left only in the
 * heart of a gust, and farther out none is, while gusts and glades stay as broad as the view.
 */
fn surface(p: vec2f) -> Surface {
  let out_ = frame.patternLevel - frame.level; let close = smoothstep(1.9, .7, out_);
  var far = Surface(vec2f(0.), 0., 0., vec4f(.5)); var stroked = 1.;
  if (close < 1.) {
    let breeze = noiseAt(frame.level, ground, vec2f(.62, 1.35), 1250., vec2f(-.014, .009) * frame.time);
    far.gust = smoothstep(.49, .70, breeze.r); far.glade = smoothstep(.44, .76, breeze.a);
    stroked = max(close, smoothstep(.70, .90, breeze.r)) * smoothstep(2.9, 1.9, out_);
  }
  if (stroked <= 0.) { return far; }
  // The two levels are flatter together than one alone, which is made up for.
  let part = fract(frame.patternLevel); let whole = 1. / length(vec2f(part, 1. - part));
  let apart = exp2(-part) / frame.detail;
  let a = surfaceAt(p, apart); let b = surfaceAt(p * 2., apart * 2.);
  return Surface(mix(a.lean, b.lean, part) * whole * stroked, mix(far.gust, mix(a.gust, b.gust, part), close), mix(far.glade, mix(a.glade, b.glade, part), close), .5 + (mix(a.swell, b.swell, part) - .5) * whole * close);
}

/**
 * Surf: how much foam there is so many pixels of the pattern from the rock. Here and there a wave runs up its foot, whitens and draws back, while
 * the water beside it lies calm. No stretch of a coast has its waves when the next has them, so nowhere do they draw the line of it. 'when_' changes
 * slowly along the coast, or a wave would be cut in pieces. The foam is densest at the rock and thins out, so no scrap of it ever lies by itself.
 */
fn surf(far: f32, when_: vec4f, lace: f32) -> f32 {
  let part = fract(frame.patternLevel);
  var foam = 0.;
  for (var i = 0; i < 2; i++) {
    let grow = exp2(part - f32(i)); let share = select(part, 1. - part, i == 0);
    let turn = frame.time * .13 + when_.a * 5.; let f = fract(turn);
    let luck = chances(vec2f(floor(turn), 7.), 0.);
    let stretch = smoothstep(.47, .57, mix(when_.r, when_.g, luck.y) + luck.x * .04); let reach = (6. + 12. * luck.z) * smoothstep(0., .22, f) * smoothstep(1., .30, f);
    let thin = clamp(1. - far / grow / max(reach, .5), 0., 1.);
    foam += share * stretch * smoothstep(0., .12, f) * smoothstep(1., .45, f) * smoothstep(0., 1., thin - .3 * (1. - thin) * lace);
  }
  return foam;
}

/** How plainly the paint shows a shore. The maps may end where the paint goes on, in mist above all. */
fn shored() -> f32 {
  let near = 5. * frame.detail;
  return smoothstep(.05, .16, max(distance(paint(vec2f(0., near)), paint(vec2f(0., -near))), distance(paint(vec2f(near, 0.)), paint(vec2f(-near, 0.)))));
}

/** How much of the water mist hides: what the maps claim of it, as far as the paint is pale there. They tell its kind in steps, and a step would cut the waves along a line. */
fn veiled() -> f32 {
  if (hung.r <= .01) { return 0.; }
  return hung.r * smoothstep(.15, .26, dot(textureSampleLevel(scene, clamped, here, 3.).rgb, LUMA));
}

/**
 * Open water. Ripples bend what it shows, sideways above all, so that reflections waver; gusts wander
 * over it; sparks, rings and a net of light on a clear bottom play in it, and it laps at calm shores.
 */
fn openWater(c_: vec3f, m: vec4f) -> vec3f {
  var c = c_;
  if (lies.much * frame.alive <= .01) { return c; }
  let room = lies.room; let still = 1. - smoothstep(.12, .45, length(m.xy));
  // The water is calmest at its shore, so the waves grow out from there; mist that hangs over it hides them, and at the wall of heaven and under its void they end.
  let wet = lies.much * smoothstep(-.5, 8., room) * (1. - veiled()) * (1. - smoothstep(5400., 5750., distance(ground, MIDDLE))) * smoothstep(5200., 4950., ground.y) * frame.alive * max(still, lies.wide);
  if (wet <= .01) { return c; }
  stir(SUDDENLY);
  let part = fract(frame.patternLevel); let grow = exp2(part);
  let p = ground * patternScale(1.);
  var s = surface(p);
  let lean = s.lean;
  let swell = s.swell;
  // Strokes of the wind fade where a current crosses them.
  let gust = s.gust; let glade = s.glade; let lively = mix(.26, 1., gust) * mix(.35, 1., still);
  // Rings and the net of light keep their size on the ground, that of the closest zoom, and fade before they get too fine. A current bears no rings.
  let high = frame.level - log2(frame.ratio);
  var q = ground * CLOSEST;
  var ring = vec3f(0.);
  if (high > 5.3 && still > .5) { ring = smoothstep(5.3, 6.3, high) * smoothstep(.5, .9, still) * (rings(q, vec2f(460., 260.), 11.) + .8 * rocking()); }
  let shift = (vec2f(lean.x * 10., lean.y * 1.5) * mix(.55, 1.25, gust) + (swell.rg - .5) * vec2f(8., 7.) + ring.xy * vec2f(7., 4.)) * min(1., room / 24.) * frame.detail;
  // What stands or sails in the water is not to be bent with it.
  let free = mix(1., flowing(shift).w, known) * open(shift);
  c = mix(c, paint(shift), wet * still * free);

  let light = dot(c, LUMA);
  let glow = gleam(c); let tone = textureSampleLevel(scene, clamped, here, 5. + log2(frame.detail)).rgb;
  let bright = dot(tone, LUMA); let cold = smoothstep(.02, .14, tone.b - tone.r);
  // Dark, wide water shows little by itself: there the sky lies on it, in glades that wander.
  let open = smoothstep(6., 60., room) * (1. - smoothstep(.12, .30, bright));
  // A trough is the deeper colour of the water and never black.
  let relief = wet * (lean.y * .27 * lively + (swell.b - .5) * .14 - gust * .05 + ring.z * .22);
  c *= select(1. + max(relief, -.45) * vec3f(.80, .62, .48), vec3f(1. + relief), relief > 0.);
  c += wet * glow * (smoothstep(.35, 1.1, lean.y * lively) * (.04 + min(light, bright * 1.2) * .32) + max(ring.z, 0.) * .20);
  c += wet * open * vec3f(.30, .52, .80) * (smoothstep(.10, .95, lean.y * mix(.5, 1., gust)) * (.06 + .24 * glade) + .025 + .070 * glade * (.5 + swell.r));

  // Sparks gather in the light of lamps and the moon, in the glades and where a gust passes, on the crests alone.
  let path = (smoothstep(.16, .70, bright) + gust * .35 + open * glade * .7) * smoothstep(.05, .55, lean.y) * min(1., frame.detail * frame.detail);
  if (path > .01) { c += wet * mix(glow, vec3f(.9, .97, 1.), cold * .6) * path * 1.1 * ((1. - part) * spark(p, vec2f(17., 9.), 1.5, grow) + part * spark(p * 2., vec2f(17., 9.), 1.5, grow * .5)); }

  // Clear water over a bottom that can be seen, because it is pale or because stones are painted on it.
  var clear = select(wet * smoothstep(.12, .24, tone.g - tone.r) * smoothstep(3., 12., room) * smoothstep(5.1, 6.1, high) * smoothstep(.40, .68, swell.a), 0., high < 5.1);
  if (clear > .02) { clear *= max(smoothstep(.48, .60, bright), smoothstep(.31, .37, bright) * smoothstep(.015, .06, dot(textureSampleLevel(scene, clamped, here, 3. + log2(frame.ratio)).rgb - tone, LUMA))); }
  if (clear > .02) {
    q += lean * vec2f(3.4, 1.6) + (swell.rg - .5) * vec2f(26., 14.);
    c += glow * clear * pow(1. - smoothstep(0., .40, net(q * vec2f(1., 1.7) / 38., frame.time * .9)), 2.) * .17;
  }

  // Visibility depends on the room on screen. The light and foam run a distance measured in the pattern.
  let shoreRoom = room * (frame.ratio / frame.detail);
  let calm_ = (1. - smoothstep(.0, .3, lies.surf)) * still * known;
  if (shoreRoom < 18. && calm_ > .01) {
    let shoal = grain(ground, 210., vec2f(.004, .003) * frame.time);
    let beat = sin(frame.time * .75 + shoal.r * 9. + swell.a * 5.); let off = shoreRoom - 5. - 3.4 * beat;
    let ahead = max(shore(textureSampleLevel(motion, clamped, here + vec2f(0., 5. * frame.detail) / frame.pixels, 0.)), 0.);
    let foot = smoothstep(.2, 2.4, room - ahead * frame.scale / frame.ratio);
    let run = exp(-off * off / select(26., 5., off > 0.)) * smoothstep(.36, .62, shoal.g) * (.75 - .25 * beat) * smoothstep(0., 2.5, shoreRoom);
    c += wet * calm_ * foot * run * glow * (.06 + light * .42) * shored();
  }
  return c;
}

/**
 * The surf lies over the lace that is painted along the land and joins it, but never on the stone: water and foam are bluer than that.
 * How much there is of it says sea.webp, which has none where mist hides the coast or a peak its foot. It breaks only where the maps of a
 * window know the coast, and near enough to be wider than a line, which it would else draw around the land.
 */
fn breakers(c_: vec3f, m: vec4f) -> vec3f {
  var c = c_;
  // In pixels of the pattern, with which it shrinks.
  let far = lies.edge * frame.scale / frame.detail;
  let near = lies.surf * known * frame.alive * smoothstep(3.9, 4.7, frame.level);
  if (near <= .02 || far > 24. || lies.edge < -1.3) { return c; }
  let breaks = near * lies.bare * (1. - veiled()) * smoothstep(-1.3, -.4, lies.edge) * (1. - smoothstep(.12, .45, length(m.xy))) * smoothstep(.03, .11, c.b - c.r);
  if (breaks <= .02) { return c; }
  stir(SUDDENLY);
  let lace = grain(ground, 52., vec2f(-.03, .02) * frame.time); let strands = smoothstep(.22, .78, grainOver(ground, vec2f(1., 1.7), 130., vec2f(-.012, .008) * frame.time).r * .7 + lace.g * .3);
  let light = dot(c, LUMA); let painted = smoothstep(.16, .40, light) * smoothstep(9., 3., far); let foam = surf(max(far, 0.), calm(ground, 2600., vec2f(.0009, .0006) * frame.time), 1. - strands) * breaks;
  // The painted lace swells and sinks with it.
  c *= 1. + painted * breaks * (.55 * lace.g - .30);
  // Churned water is pale and lets the deep through. Towards the rock its strands turn white.
  c = mix(c, vec3f(.38, .62, .72), foam * (.16 + .22 * strands));
  return mix(c, vec3f(.84, .92, .96), foam * foam * strands * (.60 + .20 * painted));
}`;
