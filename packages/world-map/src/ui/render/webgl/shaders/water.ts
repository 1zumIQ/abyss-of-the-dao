import { FINEST_LEVEL, scaleOf } from '../../../art/index';
import { MOST_RESTING } from '../../contract';
import { float } from './numbers';

/** Falls, rivers and lava that run, and water that lies open. */
export const WATER = `
uniform vec4 resting[${MOST_RESTING}];      // boats that lie still: where, half their length in pixels, and a number of their own
uniform sampler2D sea;         // wide water, seen from afar as well: how far the coast is, the same smoothly for the fronts of the waves, and how much surf there is

/** Seconds a sample travels before another takes its place, and its speed at full pace in CSS pixels a second. */
const float SPAN = 1.7, PACE = 84.;
/** CSS pixels of an 亿里 at the closest zoom. */
const float CLOSEST = ${float(scaleOf(FINEST_LEVEL))};

/** Way and pace of the paint, how far it moves at all and how far it is water, from what the map holds. */
vec4 course(vec4 m) {
  vec2 v = (m.rg * 255. - 128.) / 127. * alive;
  float runs = m.b * 2. - 1.;
  return vec4(v * smoothstep(.02, .06, length(v)), smoothstep(.05, .25, abs(runs)), smoothstep(.05, .25, -runs));
}
vec4 flowing(vec2 offset) { return course(texture(motion, here + offset / pixels)); }
/** How little stands before the water where a displaced sample comes from. The soft edge of a post or a hull is a little wider than its outline. */
float open(vec2 offset) {
  vec2 rim = vec2(1.6 * ratio);
  return 1. - max(stands(offset), max(stands(offset + rim), stands(offset - rim)));
}
/** How far the paint there is clear of the bank. */
float inner(vec4 m) { return m.b > .5 ? 1. : smoothstep(.28, .46, 1. - m.b * 2.); }
/** CSS pixels to the shore, from what the map holds at a spot: half of its scale is reached 3 亿里 out, and at the edge of a window it is mixed with nothing. */
float shore(vec4 m) {
  float far = clamp((.7 - 2. * (.5 + (m.b - .5) / max(m.a, .02))) / .7, 0., .96);
  return 3. * far / (1. - far) / (camera.z * ratio);
}
/** What the water at the pixel is like: how much of it is there, CSS pixels to its shore and to the shore as the fronts of the waves see it, how much surf it has, 1 where it is so wide that it lies open even while it moves, how little stands before it, and what the map holds there. */
struct Water { float much, room, coast, surf, wide, bare; vec4 map; } lies;
Water waterHere(vec4 m) {
  float css = 1. / (camera.z * ratio);                          // CSS pixels in an 亿里
  vec4 map = texture(motion, here);
  vec3 far = texture(sea, vec2(ground.x - WORLD.x, WORLD.y - ground.y) / WORLD.z).rgb;
  vec2 off = min((far.rg - .12) / .88, .97);
  off = 90. * off / (1. - off);
  // The maps of a window know the shore exactly, but count in coarser and coarser steps farther out.
  float near = shore(map) / css, room = mix(max(off.x, 0.), mix(near, max(near, off.x), smoothstep(7., 18., near)), known), out_ = off.y * step(0., off.x);
  float bare = 1. - stands(vec2(0.));
  return Water(mix(smoothstep(-.5, 1., off.x * css), m.w, known) * bare, room * css, out_ * css, far.b * step(-9., off.x), smoothstep(16., 30., max(room, out_)), bare, map);
}
/** How far a sample that has travelled belongs to the same stream: it runs the same way there, nothing stands before it, and it is no nearer to the bank, whose painted line would drift along. */
float kin(vec2 way, vec2 offset) {
  vec4 map = texture(motion, here + offset / pixels), from = course(map);
  return within(offset) * open(offset) * smoothstep(.1, .9, from.z) * smoothstep(.2, .7, dot(way, from.xy) / max(dot(way, way), dot(from.xy, from.xy))) * min(1., (inner(map) + .02) / max(inner(lies.map), .1));
}
/** A way along the stream follows its bend, so that a line of the paint stays the line it is. */
vec2 round_(vec2 way) {
  vec4 half_ = flowing(way * .5);
  float turned = dot(half_.xy, way) < 0. ? -1. : 1.;
  return mix(way, length(way) * turned * half_.xy / max(length(half_.xy), .01), half_.z * step(.05, length(half_.xy)));
}
/** 0 for a sample of rock, moss or lamps on its way over water that is not as warm. */
float hue(vec3 from, vec3 own) { return smoothstep(.05, 0., max(from.r - from.b, 0.) - max(own.r - own.b, 0.)); }
/** 0 for a sample of the crust on its way over glowing lava. */
float glows(vec3 from, vec3 own) { return smoothstep(.12, .03, dot(own - from, LUMA)); }
/** Threads of light that run along a stream, from -.5 to .5, new ones each time a sample starts afresh. */
float threads(vec2 way, vec2 back, vec2 on, float turn, float share) {
  float run = 0.;
  for (int i = 0; i < 2; i++) {
    vec2 along = way * (float(i) - .5) * 20. * ratio;
    run += mix(grain(ground + (along + back) * camera.z, 78., vec2(.37, .61) * floor(turn)).r, grain(ground + (along + on) * camera.z, 78., vec2(.37, .61) * floor(turn + .5) + .19).r, share);
  }
  return run * .5 - .5;
}
/**
 * A fall is a veil of many fine threads. Its paint stays where it is, so nothing tears at a lip, on a ledge or in the mist it goes
 * down in: only light runs down in it, in long runs that overtake each other and in threads finer than the painted ones.
 */
vec3 falling(vec3 c, float much) {
  // It lies on water painted lighter than what is around it, the more the plainer that stands out: not on the rock or
  // the mist between, not on a pale stone, and it ends softly where the map does.
  vec3 own = paint(vec2(0.)), low = textureLod(scene, here, 5.5 + log2(ratio)).rgb;
  float light = dot(c, LUMA), stands_out = dot(own - low, LUMA), thread = dot(own - textureLod(scene, here, 3.5 + log2(ratio)).rgb, LUMA);
  float veil = smoothstep(-.08, .12, thread) * max(smoothstep(.02, .15, stands_out), smoothstep(.01, .07, thread)) * hue(own, low) * smoothstep(.30, .42, 1. - lies.map.b * 2.);
  float runs = grain(ground * vec2(1., .14), 110., vec2(0., .16) * time).r * .5 + grain(ground * vec2(1.6, .18), 130., vec2(.41, .30) * time).g * .5 - .5;
  float threads_ = grain(ground * vec2(2.4, .16), 74., vec2(.17, .62) * time).b - .5;
  float gain = clamp(runs * 2.1 + threads_ * 1.8, -.55, .6) * much * veil;
  return c * (1. + min(gain, 0.) * smoothstep(.10, .25, stands_out) * vec3(.62, .52, .44)) + c * (1. - light) * max(gain, 0.) * 1.5;
}

/**
 * Rivers and lava run, mist drifts and whirls turn: two samples of the paint travel along the stream
 * and take turns, so it moves for ever and never leaves its place. A fall is lit instead.
 */
vec3 streams(vec3 c, vec4 m) {
  lies = waterHere(m);
  float pace = length(m.xy), liquid = m.w / max(m.z, .01);  // 1 on water, up to its very edge; 0 on lava and cloud
  // Lava and cloud stand still along their rims, which lie on rock.
  float moves = m.z * lies.bare * mix(smoothstep(.2, .8, lies.map.b * 2. - 1.), 1., liquid);
  if (pace <= .02 || moves <= .01) return c;
  float room = lies.room;
  float falls = smoothstep(.46, .60, pace) * (1. - lies.wide) * liquid;
  if (falls > .01) c = falling(c, falls * moves);
  moves *= 1. - falls;
  if (moves <= .01) return c;
  float reach = PACE * SPAN * ratio * exp2((min(level, 7.) - 6.6) * .6);
  // Places far apart change samples at different moments, so the change never shows as a beat. Close
  // neighbours must agree, or the paint between them would be stretched.
  float turn = time / SPAN + dot(ground, vec2(.0011, .0007));
  float a = fract(turn), b = fract(turn + .5), share = abs(1. - 2. * a);
  // Every sample sets out from another spot, or the stream would show the same picture again and again.
  vec2 off = (fract(sin(vec2(floor(turn), floor(turn + .5) + .5) * 12.9898) * 43758.5453) - .5) * .7 - .5;
  vec2 back = round_(-m.xy * (a + off.x) * reach), on = round_(-m.xy * (b + off.y) * reach);
  // Where the pace changes within a few pixels, as at the lip of a fall, a sample would be squeezed into a line.
  float step_ = 3. * ratio;
  vec4 change = vec4(texture(motion, here + vec2(step_, 0.) / pixels).rg, texture(motion, here + vec2(0., step_) / pixels).rg) - lies.map.rgrg;
  float torn = length(change) * 2. / step_ * reach;
  // A sample from outside the stream counts for nothing, so banks and halls are never dragged along.
  // Light and shade belong to the place, and only the grain of the paint travels: so the dark under a bridge stays there.
  // Close to a bank it is measured in a smaller circle, or the bank itself would darken the water.
  float broad = mix(3.5, min(3.5, log2(max(room, 1.)) + .5), liquid) + log2(ratio);
  vec3 low = textureLod(scene, here, broad).rgb, own = paint(vec2(0.)), first = paint(back), second = paint(on);
  float one = (1. - share) * kin(m.xy, back) * smoothstep(.8, .3, torn * abs(a + off.x)) * mix(glows(first, own), hue(first, own), liquid);
  float two = share * kin(m.xy, on) * smoothstep(.8, .3, torn * abs(b + off.y)) * mix(glows(second, own), hue(second, own), liquid);
  // Where a stream ends one of them is missing, and the paint that stays takes its turn.
  float rest = .05 + .8 * (1. - one - two);
  vec3 parts = vec3(one, two, rest) / (one + two + rest);
  first -= textureLod(scene, here + back / pixels, broad).rgb;
  second -= textureLod(scene, here + on / pixels, broad).rgb;
  own -= low;
  vec3 moved = first * parts.x + second * parts.y + own * parts.z;
  // Laid over each other the samples are flatter than one alone, which would show as breathing.
  // What others have moved here already, such as mist, stays.
  c = max(c + (moved * mix(1., 1. / length(parts), .6 * (1. - .8 * hot)) - own) * moves, 0.);

  // Threads of light run along with it, but not on a sea, which is too wide for them and keeps the light of open water while it turns.
  float river = smoothstep(.10, .45, pace) * (1. - max(lies.wide, smoothstep(2., 8., lies.coast * camera.z * ratio))), lava = hot * (1. - liquid);
  // From afar a river is a few pixels wide, and all of it is lit.
  float bank = mix(.8, 7., smoothstep(2.4, 5.2, level)), stream = max(river * liquid * smoothstep(0., bank, room), lava * .7) * moves;
  if (stream <= .01) return c;
  float light = dot(c, LUMA), thread = threads(m.xy / pace, back, on, turn, share), water = stream * (1. - lava) * mix(1.6, 1., smoothstep(2.4, 5.2, level));
  float gain = thread * stream * .55, heat = thread * stream * 2.6;
  // What is bright already gains little, so that mist and foam never burn out. Fire glows up in its own colour and cools to a dark red.
  vec3 lit = c * (1. + min(gain, 0.)) + c * 1.4 * (1. - c) * max(gain, 0.);
  vec3 burns = heat < 0. ? c * mix(vec3(1.), vec3(.86, .40, .25), min(-heat, 1.)) : 1. - (1. - c) * (1. - vec3(.80, .34, .07) * light * min(heat, 1.));
  c = mix(lit, burns, lava);
  c += gleam(c) * (1. - light) * smoothstep(.03, .28, thread) * water * .12;
  // Close up the foam that is painted where a river brushes its banks and the rocks in it comes and goes.
  return c + gleam(c) * (1. - light) * smoothstep(0., .06, light - dot(low, LUMA)) * smoothstep(9., 3., room) * smoothstep(.02, .2, thread) * water * smoothstep(5., 6.4, level) * .2;
}

/** Where a fall breaks, white mist churns, rises and drifts off. */
vec3 spray(vec3 c) {
  float near = texture(air, here).g * lies.bare * alive;
  if (near <= .01) return c;
  // Billows bend far and puffs a little, and the thinner the mist the fewer of them are left, so that it frays and ends nowhere in a line.
  vec2 bend = (grain(ground, 240., vec2(.02, -.06) * time).rg - .5) * camera.z * ratio;
  float puffs = grain((ground + bend * 46.) * vec2(1., .8), 210., vec2(.032, -.14) * time).r * .55 + grain(ground + bend * 20., 76., vec2(-.05, -.42) * time).g * .45;
  float body = near * smoothstep(.34, .84, puffs + near * .32);
  // It takes its light from the place: over a black abyss there is none, and where the air is bright with mist already there is little to add.
  vec3 around = textureLod(scene, here, 6.).rgb, tone = mix(min(around * 1.45, .9), vec3(.86, .93, .97), .45 + .3 * near);
  float lit = dot(around, LUMA);
  return mix(c, tone, body * mix(.5, .8, near) * smoothstep(.05, .20, lit) * (1. - .75 * smoothstep(.35, .65, lit)));
}

/** Three numbers from 0 to 1 that follow from a cell of the ground and a count. */
vec3 chances(vec2 cell, float count) {
  uvec3 v = uvec3(ivec3(vec3(cell, count))) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v) / 4294967295.;
}
/** A spark in every cell, each at a spot and a moment of its own, and few of them large. */
float spark(vec2 p, vec2 cell, float beat, float grow) {
  vec2 id = floor(p / cell);
  float turn = time / beat + chances(id, 0.).x * 7., life = fract(turn);
  vec3 h = chances(id, floor(turn) + 1.);
  vec2 d = (p - (id + .25 + .5 * h.xy) * cell) * grow / (vec2(1.9, .95) + vec2(2.6, .5) * h.z * h.z);
  return (.35 + .65 * h.z) * smoothstep(0., .04, life) * smoothstep(.22, .04, life) * exp(-dot(d, d) * 1.1);
}
/** Rings on their way out, so many CSS pixels from where they began and so many seconds old. The first one runs ahead, and those behind it follow closer and closer together. */
float ringing(float r, float age) {
  float behind = max(3. + 17. * age - r, 0.);
  return sin(behind * (.34 + .006 * behind)) * exp(-behind * .055) * smoothstep(0., 3., behind) * smoothstep(4.6, 1., age) * smoothstep(0., .2, age);
}
/** Where a fish rose or a drop fell: the slope of its rings, and how bright they are. */
vec3 rings(vec2 p, vec2 cell, float beat) {
  vec2 id = floor(p / cell);
  float turn = time / beat + chances(id, 0.).x * 7., age = fract(turn) * beat;
  vec3 h = chances(id, floor(turn) + 1.);
  if (h.z < .5 || age > 4.6) return vec3(0.);
  vec2 d = (p - (id + .5 + (h.xy - .5) * .3) * cell) * vec2(1., 2.);
  float r = length(d);
  return vec3(d / max(r, 1.), 1.) * ringing(r, age);
}
/** The same round a boat at rest, which gives with the swell and sends them out from its sides. */
vec3 rocking() {
  vec3 sum = vec3(0.);
  for (int i = 0; i < 12; i++) {
    if (resting[i].z <= 0.) break;
    vec2 d = (px - resting[i].xy) * camera.z * CLOSEST;
    float half_ = resting[i].z * camera.z * CLOSEST;
    d = vec2(sign(d.x) * max(abs(d.x) - half_ * .8, 0.), d.y * 2.);
    float r = length(d);
    if (r > 90.) continue;
    float beat = 6. + 4. * fract(resting[i].w * 7.), turn = time / beat + resting[i].w, age = fract(turn) * beat;
    sum += vec3(d / max(r, 1.), 1.) * ringing(max(r - half_ * .3, 0.), age) * (.35 + .65 * chances(vec2(floor(turn), i), 3.).x);
  }
  return sum;
}
/** Light that ripples gather on the bottom: the seams between cells that wander. */
float net(vec2 p, float t) {
  vec2 id = floor(p), f = p - id;
  float near = 9., next = 9.;
  for (int i = 0; i < 9; i++) {
    vec2 o = vec2(i % 3, i / 3) - 1.;
    vec3 h = chances(id + o, 5.);
    float d = length(o + .5 + .46 * sin(t * (.5 + h.z) + h.xy * 6.283) - f);
    next = d < near ? near : min(next, d);
    near = min(near, d);
  }
  return next - near;
}
/** The surface as the wind leaves it: the slope of its ripples, sideways and towards the reader, how hard a gust blows, how much light lies on it, and its slow swell. */
struct Surface { vec2 lean; float gust, glade; vec4 swell; };
Surface surfaceAt(vec2 p) {
  vec4 breeze = texture(grainMap, p * vec2(.62, 1.35) / 1250. + vec2(-.014, .009) * time), swell = texture(grainMap, p * vec2(.35, 1.2) / 760. + vec2(.006, .022) * time);
  float gust = smoothstep(.49, .70, breeze.r * .8 + swell.a * .2);
  // A gust draws short, crowded strokes, and between gusts the water lies calm under a few long ones. They are bent
  // and crowded unevenly, so that they never lie like the ribs of a cloth.
  p += (breeze.gb - .5) * vec2(150., 62.);
  vec2 rise = vec2(0., 2.4), crowded = vec2(.40, 1.9) / 260., long_ = vec2(.13, .80) / 330., one = vec2(.016, .070) * time, two = vec2(-.010, .034) * time;
  vec2 a = texture(grainMap, p * crowded + one).rg, b = texture(grainMap, p * long_ + two).ba;
  float up = texture(grainMap, (p + rise) * crowded + one).r, over = texture(grainMap, (p + rise) * long_ + two).b;
  vec2 calm_ = vec2((b.y - .5) * 1.1, (over - b.x) * 4.6), windy = vec2((a.y - .5) * .45 + (b.y - .5) * .9, (up - a.x) * 5.2 + (over - b.x) * 2.6);
  return Surface(mix(calm_, windy, gust), gust, smoothstep(.44, .76, breeze.a * .7 + swell.b * .3), swell);
}
/** The surface keeps its size on screen at every zoom: as the camera comes nearer a finer one takes over. Laid over each other the two are flatter than one alone, which is made up for. */
Surface surface(vec2 p) {
  float part = fract(level), whole = 1. / length(vec2(part, 1. - part));
  Surface a = surfaceAt(p), b = surfaceAt(p * 2.);
  return Surface(mix(a.lean, b.lean, part) * whole, mix(a.gust, b.gust, part), mix(a.glade, b.glade, part), .5 + (mix(a.swell, b.swell, part) - .5) * whole);
}

/**
 * Surf: how much foam there is. Here and there a wave runs up the foot of the rock, breaks into lace and draws back, while the water
 * beside it lies calm. No stretch of a coast has its waves when the next has them, so nowhere do they draw the line of it.
 */
float surf(float room, vec4 torn, vec4 lace) {
  float foam = 0.;
  for (int i = 0; i < 2; i++) {
    float grow = exp2(fract(level) - float(i)), share = i == 0 ? 1. - fract(level) : fract(level);
    float turn = time * .13 + torn.a * 3., f = fract(turn);
    vec3 luck = chances(vec2(floor(turn), 7.), 0.);
    float stretch = smoothstep(.46, .62, mix(torn.r, torn.g, luck.y) + luck.x * .06), reach = (3. + 9. * luck.z * torn.b) * smoothstep(0., .22, f) * smoothstep(1., .30, f);
    foam += share * stretch * smoothstep(0., .10, f) * smoothstep(1., .45, f) * smoothstep(0., .34, lace.r * .6 + lace.g * .4 - .28 - room / grow / max(reach, .5) * .30);
  }
  return foam;
}

/** How plainly the paint shows a shore. The maps may end where the paint goes on, in mist above all. */
float shored() {
  float near = 5. * ratio;
  return smoothstep(.05, .16, max(distance(paint(vec2(0., near)), paint(vec2(0., -near))), distance(paint(vec2(near, 0.)), paint(vec2(-near, 0.)))));
}

/**
 * Open water. Ripples bend what it shows, sideways above all, so that reflections waver; gusts wander
 * over it; sparks, rings and a net of light on a clear bottom play in it, and surf runs up its shores.
 */
vec3 openWater(vec3 c, vec4 m) {
  if (lies.much * alive <= .01) return c;
  float room = lies.room, still = 1. - smoothstep(.12, .45, length(m.xy));
  // The water is calmest at its shore, so the waves grow out from there; mist that hangs over it hides them, and at the wall of heaven and under its void they end.
  float wet = lies.much * smoothstep(-.5, 8., room) * (1. - texture(air, here).r) * (1. - smoothstep(5400., 5750., distance(ground, MIDDLE))) * smoothstep(5200., 4950., ground.y) * alive * max(still, lies.wide);
  if (wet <= .01) return c;
  float part = fract(level), grow = exp2(part);
  vec2 p = ground * COARSEST * exp2(floor(level)) / ratio;           // CSS pixels at a whole level
  Surface s = surface(p);
  vec2 lean = s.lean;
  vec4 swell = s.swell;
  // Strokes of the wind fade where a current crosses them.
  float gust = s.gust, glade = s.glade, lively = mix(.26, 1., gust) * mix(.35, 1., still);
  // Rings and the net of light keep their size on the ground, that of the closest zoom, and fade before they get too fine. A current bears no rings.
  float high = level - log2(ratio);
  vec2 q = ground * CLOSEST;
  vec3 ring = high < 5.3 || still < .5 ? vec3(0.) : smoothstep(5.3, 6.3, high) * smoothstep(.5, .9, still) * (rings(q, vec2(460., 260.), 11.) + .8 * rocking());
  vec2 shift = (vec2(lean.x * 10., lean.y * 1.5) * mix(.55, 1.25, gust) + (swell.rg - .5) * vec2(8., 7.) + ring.xy * vec2(7., 4.)) * min(1., room / 24.);
  // What stands or sails in the water is not to be bent with it.
  float free = mix(1., flowing(shift * ratio).w, known) * open(shift * ratio);
  c = mix(c, paint(shift * ratio), wet * still * free);

  float light = dot(c, LUMA);
  vec3 glow = gleam(c), tone = textureLod(scene, here, 5. + log2(ratio)).rgb;
  float bright = dot(tone, LUMA), cold = smoothstep(.02, .14, tone.b - tone.r);
  // Dark, wide water shows little by itself: there the sky lies on it, in glades that wander.
  float open = smoothstep(6., 60., room) * (1. - smoothstep(.12, .30, bright));
  // A trough is the deeper colour of the water and never black.
  float relief = wet * (lean.y * .27 * lively + (swell.b - .5) * .14 - gust * .05 + ring.z * .22);
  c *= relief > 0. ? vec3(1. + relief) : 1. + max(relief, -.45) * vec3(.80, .62, .48);
  c += wet * glow * (smoothstep(.35, 1.1, lean.y * lively) * (.04 + min(light, bright * 1.2) * .32) + max(ring.z, 0.) * .20);
  c += wet * open * vec3(.30, .52, .80) * (smoothstep(.10, .95, lean.y * mix(.5, 1., gust)) * (.06 + .24 * glade) + .025 + .070 * glade * (.5 + swell.r));

  // Sparks gather in the light of lamps and the moon, in the glades and where a gust passes, on the crests alone.
  float path = (smoothstep(.16, .70, bright) + gust * .35 + open * glade * .7) * smoothstep(.05, .55, lean.y);
  if (path > .01) c += wet * mix(glow, vec3(.9, .97, 1.), cold * .6) * path * 1.1 * ((1. - part) * spark(p, vec2(17., 9.), 1.5, grow) + part * spark(p * 2., vec2(17., 9.), 1.5, grow * .5));

  // Clear water over a bottom that can be seen, because it is pale or because stones are painted on it.
  float clear = high < 5.1 ? 0. : wet * smoothstep(.12, .24, tone.g - tone.r) * smoothstep(3., 12., room) * smoothstep(5.1, 6.1, high) * smoothstep(.40, .68, swell.a);
  if (clear > .02) clear *= max(smoothstep(.48, .60, bright), smoothstep(.31, .37, bright) * smoothstep(.015, .06, dot(textureLod(scene, here, 3. + log2(ratio)).rgb - tone, LUMA)));
  if (clear > .02) {
    q += lean * vec2(3.4, 1.6) + (swell.rg - .5) * vec2(26., 14.);
    c += glow * clear * pow(1. - smoothstep(0., .40, net(q * vec2(1., 1.7) / 38., time * .9)), 2.) * .17;
  }

  // A lake laps at the foot of what stands behind it: a soft light runs up, broken along the shore, and draws back.
  float calm_ = (1. - smoothstep(.0, .3, lies.surf)) * still * known;
  if (room < 18. && calm_ > .01) {
    vec4 shoal = grain(ground, 210., vec2(.004, .003) * time);
    float beat = sin(time * .75 + shoal.r * 9. + swell.a * 5.), off = room - 5. - 3.4 * beat, foot = smoothstep(.2, 2.4, room - shore(texture(motion, here + vec2(0., 5. * ratio) / pixels)));
    float run = exp(-off * off / (off > 0. ? 5. : 26.)) * smoothstep(.36, .62, shoal.g) * (.75 - .25 * beat) * smoothstep(0., 2.5, room);
    c += wet * calm_ * foot * run * glow * (.06 + light * .42) * shored();
  }
  // Mist that turns with the sea lies at no distance from its shore, and has no surf.
  float breaks = lies.surf * lies.much * alive * still * smoothstep(.1, 1.2, room) * mix(.35, 1., smoothstep(.6, 2.6, level));
  if (breaks > .02 && room < 30.) {
    vec4 torn = grain(ground, 330., vec2(.006, .004) * time), lace = grain(ground, 52., vec2(-.03, .02) * time);
    // The lace the painter laid along the rock swells and sinks with it.
    float painted = smoothstep(.16, .40, light) * smoothstep(9., 3., room), foam = surf(room, torn, lace) * breaks * shored();
    c = mix(c * (1. + painted * breaks * (.55 * lace.g - .30)), vec3(.76, .86, .92), foam * (.42 + .40 * painted));
  }
  return c;
}
`;
