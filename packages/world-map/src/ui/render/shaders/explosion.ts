import { RISE, TILT } from '../../art/kun';
import { FALLS } from '../../life/explosion-fire';
import { RELIEVED } from './blast';
import { constants, EDGES } from './numbers';

/** The few flat tones of a fire, and the edge between each two of them. */
const TONES = `
/** From how much heat on each tone is seen, and what colour it is. The first is as dark as fire gets before it is smoke. */
const FROM = array(-9., .10, .24, .39, .55, .71, .87);
const FLAT = array(vec3f(.235, .062, .120), vec3f(.420, .072, .085), vec3f(.680, .118, .062), vec3f(.905, .262, .070), vec3f(.985, .500, .115), vec3f(1., .765, .325), vec3f(1., .950, .780));
fn over(low: vec3f, high: vec3f, at: f32, heat: f32, soft: f32) -> vec3f { return mix(low, high, smoothstep(at - soft, at + soft, heat)); }
fn burning(heat: f32, soft: f32) -> vec3f {
  var c = vec3f(.235, .062, .120);
  c = over(c, vec3f(.420, .072, .085), .10, heat, soft);
  c = over(c, vec3f(.680, .118, .062), .24, heat, soft);
  c = over(c, vec3f(.905, .262, .070), .39, heat, soft);
  c = over(c, vec3f(.985, .500, .115), .55, heat, soft);
  c = over(c, vec3f(1., .765, .325), .71, heat, soft);
  return over(c, vec3f(1., .950, .780), .87, heat, soft);
}`;

/** The hills of a billow at a spot of their field: how high they are, and how steeply they rise along both its sides. */
const HILL = 'fn hill(uv: vec2f) -> vec3f { let found = textureSampleLevel(hills, tiled, uv, 0.).rgb; return vec3f(found.r, (1. - 2. * found.g) * 8., (1. - 2. * found.b) * 8.); }';
/**
 * The skin of a ball that rolls. `q` is where one looks at it, 1 at its rim, and the skin is laid flat around the spot that is nearest to us, so that nothing runs together in a pole. As it rolls, the skin moves across, and turns where one looks
 * along the axis.
 */
const SKIN = `
struct Skin { at: vec2f, turned: vec2f, bend: f32 }
fn skin(q: vec2f, far: f32, axis: vec3f, roll: f32) -> Skin {
  let bend = select(1.5708 + 1.3 * (far - 1.), asin(min(far, 1.)), far < 1.); let p = q * bend / max(far, .0001);
  let a = select(axis.z, .02, abs(axis.z) < .02); let c = cos(a * roll); let s = sin(a * roll); let v = vec2f(axis.y, -axis.x);
  let went = (v * s - vec2f(-v.y, v.x) * (1. - c)) / a;
  return Skin((vec2f(p.x * c + p.y * s, p.y * c - p.x * s) - went) / 3.14159, vec2f(c, s), bend);
}`;

/** Flames that run up through all that burns alike: by how much less hot it is between them. */
const VEINS = `
fn veins(at: vec2f, seconds: f32) -> f32 {
  let wind = vec2f(at.x / 66. + .035 * sin(at.y / 15. - 3. * seconds), (78. * seconds - at.y) / 170.); let f = hill(wind).x; let flames = hill(wind + vec2f(.05, .20) * (f - .6)).x;
  return .52 * smoothstep(.70, .50, flames) + .20 * smoothstep(.88, .72, flames);
}`;

/** The ball of light by which it begins is white in its middle and cools towards its rim, in bands with ragged edges, for its fire shoots outwards: how hot is left there of what would be so hot. It never gets darker there than it will be once it has become the crown: a rim that burns, goes dark and burns again would flash (`tooling/kit/flashes.py`). */
const COOLED = `
fn cooled(heat: f32, at: vec2f, seconds: f32) -> f32 {
  if (its.ball.y <= 0.) { return heat; }
  let q = at - vec2f(0., .30 * its.ball.x); let turn = atan2(q.y, q.x) / 6.28319; let far = length(q * vec2f(1., 1.10)) / its.ball.x;
  // Few broad rays, some narrow ones between them, and fine rags along their edges.
  let a = hill(vec2f(turn * 2. + .31, .30 * far - .8 * seconds)).x; let b = hill(vec2f(turn * 5. + .3 * (a - .6), .55 * far - 1.5 * seconds)).x; let c = hill(vec2f(turn * 13. + .2 * (b - .6), 1.2 * far - 2.6 * seconds)).x;
  // The shaft has split it from above: white reaches up to where that comes in.
  let split = .62 * its.ball.z * smoothstep(.155, .06, abs(q.x) / its.ball.x + .10 * (.66 - c)) * smoothstep(0., .25, q.y / its.ball.x);
  let r = far - split + (.60 * (.68 - a) + (.10 + .42 * a) * (.68 - b) + .15 * (.68 - c)) * smoothstep(.08, .55, far);
  return max(mix(heat, min(heat, 1.10), its.ball.y) - its.ball.y * .74 * smoothstep(.38, 1.20, r), min(heat, .42));
}`;

/** A billow: one large round form that rolls about its own axis. */
export const PUFFS = `
${constants({ lies: TILT, rises: RISE })}
struct Between {
  @builtin(position) position: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) place: vec4f, @location(2) @interpolate(flat) axis: vec4f, @location(3) @interpolate(flat) looks: vec4f,
  @location(4) @interpolate(flat) more: vec2f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) place: vec4f, @location(2) turn: vec4f, @location(3) looks: vec4f) -> Between {
  let q = (corner * 2. - 1.) * 1.3;
  // Along the ring, as we see it: to the right, up the picture and towards us.
  let e = -sin(turn.x); let n = cos(turn.x);
  return Between(clip(its.origin + (place.xy + q * place.w) * frame.scale), q, place, vec4f(e, n * LIES, -n * RISES, turn.y), looks, turn.zw);
}`;

/** What burns in the cup, in the column and in the ball of light at first. One tone of all of it at a time: then the forms run together into one fire, and only the edge between two tones is drawn. */
export const FIRE = `
${EDGES}
${TONES}
${HILL}
${SKIN}
${VEINS}
${COOLED}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let far2 = dot(in.q, in.q);
  if (far2 > 1.68) { discard; }
  let luck = in.more.x; let gone = in.more.y; let pixel = 1. / (in.place.w * frame.scale); let n = vec3f(in.q, sqrt(max(1. - far2, 0.))) / max(1., sqrt(far2));
  let uv = skin(in.q, max(sqrt(far2), .0001), in.axis.xyz, in.axis.w).at + luck * vec2f(7.3, 3.9);
  let a = hill(uv).x; let b = hill(uv + vec2f(.22 * (a - .35), 0.)).x; let forms = max(b, .36) * .7 + max(hill(uv * 2. + vec2f(.2 * b, .37)).x, .4) * .3;
  let at = vec3f(in.place.xy + in.q * in.place.w, in.place.z + n.z * in.place.w); let up = at.y * RISES + at.z * LIES;
  let whole = 1.06 - sqrt(far2) + .34 * (forms - .62) - gone * (1.5 - 1.1 * forms); let cover = smoothstep(-pixel, pixel, whole) * in.looks.w * smoothstep(-1.4, 1., up + 6. * (forms - .6));
  if (cover <= .003) { discard; } let to = (its.heart - at) * vec3f(1., 1., .35); let inner = dot(n, to / max(length(to), .01)); let lit = in.looks.z;
  // Below 0 'dusty' is the ball of light at the very first, which is white but for its rim.
  let heat = cooled(min(in.looks.x + .52 * inner * lit - .27 * (forms - .6) - .16 * max(-n.y, 0.) * lit, mix(9., 1.14, its.flows)) - .86 * max(-in.looks.y, 0.) * far2 * far2 - its.flows * veins(at.xy, frame.time), at.xy, frame.time);
  let soft = clamp(1.4 * pixel, .005, .04); let tone = i32(its.tone); let shows = cover * smoothstep(FROM[tone] - soft, FROM[tone] + soft, heat);
  return vec4f(FLAT[tone] * edged(pixelOf(in.position) / frame.pixels), 1.) * shows;
}`;

/** The rectangle in which a half of the crown is, in 亿里 from the spot of the blast. */
export const ROOM = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between { let p = mix(its.room.xy, its.room.zw, corner); return Between(clip(its.origin + p * frame.scale), p); }`;
/**
 * The billows of the crown and of its smoke, which grow out of each other: at every pixel the nearest surface of all of them is looked for, so that two of them meet in a crease and none lies over the next one like a coin. Each has hills of
 * two sizes that roll with it, and every hill has a lit side of its own.
 */
export const CROWN = `
${constants({ lies: TILT, rises: RISE })}
${EDGES}
${TONES}
${HILL}
${SKIN}
${COOLED}
/** Where a pixel meets a billow: how near to us, how much of the pixel that covers, which way the surface faces, how high its hill is there, and which billow it is. */
struct Found { near: f32, cover: f32, n: vec3f, hill: f32, which: i32 }
fn met(which: i32, q: vec2f, far2: f32) -> Found {
  let place = its.forms[which * 3]; let turn = its.forms[which * 3 + 1]; let thin = 1. - its.forms[which * 3 + 2].w;
  let far = max(sqrt(far2), .0001); let deep = sqrt(max(1. - far2, 0.)); let n = vec3f(q, deep) / max(1., far);
  // The axis about which it rolls lies along the ring: to the right, up the picture and towards us.
  let e = -sin(turn.x); let m = cos(turn.x); let on_ = skin(q, far, vec3f(e, m * LIES, -m * RISES), turn.y); let uv = on_.at * .86 + turn.z * vec2f(7.3, 3.9);
  // The hills lean over like hooks, and small ones stand on the large.
  let broad = hill(uv); let warp = .16 * (broad.x - .35); let one = hill(uv + vec2f(warp, -.5 * warp)); let two = hill(uv * 2.35 + vec2f(1.2 * warp, .37)); let h = one.x * .82 + two.x * .18;
  let steep = (one.yz * .82 + two.yz * .30) * .86 / 3.14159; let seen_ = vec2f(steep.x * on_.turned.x - steep.y * on_.turned.y, steep.x * on_.turned.y + steep.y * on_.turned.x);
  let out_ = q / far; let side = vec2f(-out_.y, out_.x);
  let facing = normalize(n - its.steep * (dot(seen_, out_) * vec3f(out_ * deep, -min(far, 1.)) + dot(seen_, side) * min(on_.bend / max(sin(min(on_.bend, 1.5708)), .1), 1.6) * vec3f(side, 0.)));
  // The outline is a row of hills as well. What dissolves is eaten away from its creases.
  let whole = 1.05 - far + .40 * (h - .60) - turn.w * (1.5 - 1.1 * h); let pixel = 1. / (place.w * frame.scale);
  let near = place.z + place.w * (deep + .40 * (h - .60)); let up = (place.y + q.y * place.w) * RISES + near * LIES;
  // Smoke has torn edges that the wind draws out, and is lost in them. Below the ground there is nothing.
  let torn = its.torn * (textureSampleLevel(grainMap, tiled, (place.xy + q * place.w) / vec2f(62., 27.) + turn.z, 0.).b - .5); let blur = pixel * its.edge + .16 * its.torn;
  return Found(near, smoothstep(-blur - .30 * thin, blur + .55 * thin, whole + .55 * torn) * (1. - thin) * smoothstep(-1.4, 1., up + 5. * (h - .6)), facing, h, which);
}
fn shade(f: Found, at: vec2f, gap: f32) -> vec3f {
  let place = its.forms[f.which * 3]; let looks = its.forms[f.which * 3 + 2]; let hot = looks.x; let lit = looks.z; let thin = 1. - looks.w; let soft = clamp(1.6 / (place.w * frame.scale), .006, .05);
  let grain = textureSampleLevel(grainMap, tiled, (at - place.xy) / 46. + its.forms[f.which * 3 + 1].z * 5., 0.); let own = (grain.g - .5) * .07; let h = f.hill - .60;
  // The light comes round from behind, but not so far that a billow before it would have a bright ring.
  let to = (its.heart - vec3f(at, f.near)) * vec3f(1., 1., .35); let far = max(length(to), .01); let inner = dot(f.n, to / far); let sky = dot(f.n, vec3f(-.50, .78, .38));
  // What burns within shows through the creases, those between two billows and those between two hills.
  let seam = 1. - smoothstep(0., .30 * place.w, gap); let core = its.core * exp(-far * far / 1500.); let below = max(-dot(f.n.xy, vec2f(.12, .99)), 0.);
  var heat = hot + .46 * inner * lit - .20 * h * smoothstep(1.5, 1., hot) - .16 * below * lit + core * (.62 * seam * seam + .5 * max(-h - .10, 0.)) + own;
  // While it is still a ball of light, that is all one sees of it.
  heat = cooled(heat, at, frame.time); heat -= its.ball.y * (.28 * h + .20 * seam) * smoothstep(1., .62, heat);
  let fire = burning(heat, soft);
  // Smoke has four tones, cool where the sky lies on it. Its edges are drawn with a wetter brush than those of the fire.
  let wet = soft + .055;
  // The higher it hangs, the more light of the sky it has, and its lower side is warmed by what burns below.
  let tone = .47 + .36 * sky + mix(.34, .24, its.torn) * h - mix(.16, .10, its.torn) * seam + own + mix(.0011, .0024, its.torn) * (at.y - its.heart.y) + .20 * its.torn * smoothstep(.42, .95, sky);
  var cold = over(vec3f(.125, .086, .140), vec3f(.205, .155, .232), .22, tone, wet); cold = over(cold, vec3f(.312, .262, .372), .48, tone, wet); cold = over(cold, vec3f(.462, .432, .552), .72, tone, wet); cold = over(cold, vec3f(.690, .680, .790), .93, tone, wet);
  // By day it is as grey as the mist into which it goes over.
  let day = smoothstep(.55, 1., its.night);
  if (day > 0.) { var pale = over(vec3f(.260, .280, .305), vec3f(.365, .390, .410), .22, tone, wet + .04); pale = over(pale, vec3f(.485, .518, .530), .48, tone, wet + .04); pale = over(pale, vec3f(.635, .668, .668), .76, tone, wet + .04); cold = mix(cold, pale, day); }
  // In the dusk it only has what the fire lends it, on the side that faces that.
  let gives = cold + .07; let warm = inner - .4 * h + own; cold *= its.night;
  cold = over(cold, cold + gives * its.glare * lit * .55, .02, warm, wet * 1.5); cold = over(cold, cold + gives * its.glare * lit * 1.2, .50, warm, wet * 1.5); cold += vec3f(.34, .10, .055) * its.torn * its.core * smoothstep(.15, .95, below) * smoothstep(70., 10., abs(at.x) * .55);
  cold = mix(cold, vec3f(.42, .45, .51) * its.night, .45 * thin);
  return mix(cold, fire, smoothstep(.02, .02 + 2. * soft, heat));
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  var first = Found(-1e5, 0., vec3f(0., 0., 1.), 0., -1); var second = first; let count = i32(its.count);
  for (var i = 0; i < count; i++) {
    let place = its.forms[i * 3]; let q = (in.at - place.xy) / place.w; let far2 = dot(q, q);
    if (far2 > 2.) { continue; }
    let found = met(i, q, far2);
    if (found.cover <= .003) { continue; }
    if (found.near > first.near) { second = first; first = found; } else if (found.near > second.near) { second = found; }
  }
  if (first.which < 0) { discard; }
  let gap = first.near - second.near; var paint = vec4f(shade(first, in.at, gap), 1.);
  if (second.which < 0) { paint *= first.cover; } else {
    let part = first.cover * (.5 + .5 * smoothstep(0., 1.6 / frame.scale + 3.4 * its.torn, gap)); let rest = (1. - part) * second.cover;
    paint = paint * part + vec4f(shade(second, in.at, gap), 1.) * rest;
  }
  return paint * vec4f(vec3f(edged(pixelOf(in.position) / frame.pixels)), 1.);
}`;

/** Stones that the blast throws out, each with its smoke behind it, along the way that it has flown. */
export const STONES = `
${constants({ falls: FALLS })}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) old: f32, @location(2) @interpolate(flat) looks: vec4f, @location(3) @interpolate(flat) side: f32 }
/** Where it is after so many seconds, as seen, and which way it goes. */
fn flown(way: vec4f, t: f32) -> vec2f { return way.xy + vec2f(way.z * t * (1. - .05 * t), way.w * t - .5 * FALLS * t * t); }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) way: vec4f, @location(2) looks: vec4f) -> Between {
  let size = looks.x; let age = looks.y; let long = min(age, 1.1); let head = .10; let old = (1. - corner.x) * (long + head) - head;
  let p = flown(way, max(age - max(old, 0.), 0.)); let ahead = normalize(flown(way, max(age - max(old, 0.), 0.) + .02) - p); let along = select(-old / head * size * 2., -length(p - flown(way, age)), old > 0.);
  let room = size * (2.2 + 2.6 * max(old, 0.)); let side = (corner.y * 2. - 1.) * room; let on_ = p + ahead * max(along, 0.) + vec2f(-ahead.y, ahead.x) * side;
  return Between(clip(its.origin + on_ * frame.scale), vec2f(along, side), old, looks, sign(way.z));
}`;
export const STONE = `
${constants({ lies: TILT })}
${EDGES}
${TONES}
${HILL}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let size = in.looks.x; let age = in.looks.y; let luck = in.looks.z; let old = max(in.old, 0.); let soft = clamp(1.6 / (size * frame.scale), .01, .2);
  let wide = size * (.42 + 1.75 * pow(old, .8)); let side = in.side; let along = old * 2.1 + luck * 7.; let across = in.at.y / (size * 5.);
  let a = hill(vec2f(along, across + luck * 3.)); let b = hill(vec2f(along * 1.9 + .2 * a.x, across * 1.9 + luck * 5.)); let h = .7 * a.x + .3 * b.x - .58;
  // Its smoke widens, and is eaten away from its far end on.
  let lost = smoothstep(.10, 1.05, old + .5 * in.looks.w); let whole = wide * (1. + 1.1 * h) - abs(in.at.y) - wide * 1.7 * lost * (1. - 1.6 * h); let px = 1.2 / frame.scale; let blur = px + wide * (.10 + .55 * lost);
  var paint = vec4f(0.); let trail = smoothstep(-px, blur, whole) * step(0., in.old) * mix(.86, .12, lost);
  if (trail > 0.) {
    let tone = .5 + .24 * in.at.y / wide * side + .60 * h; var c = over(vec3f(.340, .280, .320), vec3f(.460, .395, .420), .40, tone, soft + .10); c = over(c, vec3f(.600, .530, .540), .70, tone, soft + .10);
    c = c * its.night + (c + .05) * its.glare * .40; let heat = 1.05 - 4.4 * old - .80 * age + .5 * h;
    paint = vec4f(mix(c, burning(heat, soft), smoothstep(.04, .04 + soft, heat)), 1.) * trail;
  }
  // The stone itself is hewn: a few flat faces, and it tumbles.
  let p = in.at; let turned = age * (3. + 3. * luck) + luck * 20.; var out_ = -9.; var face = vec2f(0.);
  for (var i = 0; i < 6; i++) {
    let angle = turned + (f32(i) + .55 * fract(luck * 91.7 * f32(i + 1))) * 1.0472; let way = vec2f(cos(angle), sin(angle)); let d = dot(p, way) - size * (.72 + .34 * fract(luck * 37.3 * f32(i + 2)));
    if (d > out_) { out_ = d; face = way; }
  }
  let stone = smoothstep(px, -px, out_) * smoothstep(1., .2, in.looks.w);
  // The sky lights it from above, and the fire from behind.
  let above = face.y * in.side * .8 - face.x * .2; var rock = over(vec3f(.150, .115, .145), vec3f(.290, .240, .275), .05, above, .04); rock = over(rock, vec3f(.500, .450, .480), .55, above, .04);
  rock = rock * its.night + (rock + .16) * its.glare * smoothstep(.1, -.7, face.x) * 1.5;
  paint = mix(paint, vec4f(rock, 1.), stone);
  if (paint.a <= .003) { discard; }
  return paint * vec4f(vec3f(edged(pixelOf(in.position) / frame.pixels)), 1.);
}`;

/** What burns along the line lies behind the hills on the near side of that, and behind the rocks that float over there. */
const HIDDEN = `
fn unhidden(at: vec2f) -> f32 {
  if (its.lies_ <= 0.) { return 1.; }
  let there = relieved(at); return smoothstep(.006, .018, there.z) * smoothstep(-34., -26., (at.y - there.x) / LIES);
}`;

/** A tongue of flame along a spine that bends more and more towards its tip. Its root can tear off, and then only its upper part is left. */
export const TONGUES = `
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) looks: vec4f, @location(2) @interpolate(flat) size: vec3f, @location(3) spot: vec2f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) place: vec4f, @location(2) shape: vec4f, @location(3) looks: vec4f) -> Between {
  let t = frame.time; let s = corner.x * 1.04; let long = place.w;
  var p = vec2f(0.); var turn = 0.;
  const STEPS = 10;
  for (var i = 0; i < STEPS; i++) {
    let u = s * (f32(i) + .5) / f32(STEPS);
    turn = shape.x * (1. - looks.w * u) + shape.y * u * u * u + looks.z * u * (.46 * sin(4.6 * t - 5.4 * u + looks.y * 40.) + .20 * sin(9. * t - 10. * u + looks.y * 90.));
    p += vec2f(sin(turn), cos(turn)) * long * s / f32(STEPS);
  }
  let side = (corner.y * 2. - 1.) * 1.5; let across = vec2f(cos(turn), -sin(turn));
  let room = shape.z * mix(1., .35, s);
  let spot = place.xy + p + across * side * room; return Between(clip(its.origin + spot * frame.scale), vec2f(s, side * room / shape.z), looks, vec3f(shape.w, long, shape.z), spot);
}`;
export const TONGUE_FIRE = `
${EDGES}
${constants({ lies: TILT })}
${TONES}
${HILL}
${VEINS}
${RELIEVED}
${HIDDEN}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let s = in.at.x; let d = in.at.y; let long = in.size.y; let wide = in.size.z; let luck = in.looks.y; let t = frame.time;
  // Little hooks run up both its edges.
  let uv = vec2f(s * long / 58. - .95 * t + luck * 5., .5 * d * wide / 24. + luck * 3.);
  let a = textureSampleLevel(hills, tiled, uv, 0.).r; let b = textureSampleLevel(hills, tiled, uv * 2. - vec2f(.26 * a, 0.), 0.).r;
  let forms = max(a, .30) * .66 + max(b, .34) * .34 - .56;
  let torn = in.size.x * 1.25;
  // As wide as a leaf: soon full, then ever narrower to a point.
  // Torn off, it is pointed at both ends, and the lower one is in rags.
  let rags = s + smoothstep(.05, .35, in.size.x) * (.42 * (a - .64) + .26 * (b - .64));
  let leaf = pow(max(1. - s, 0.), .92) * (.74 + .46 * smoothstep(0., .30, s)) * smoothstep(torn - .36, torn + .12 + .34 * smoothstep(.05, .5, in.size.x), rags) * pow(smoothstep(-.02, .10, s), .6);
  let inside = leaf + .46 * forms * smoothstep(.04, .30, s) * smoothstep(1., .72, s) - abs(d);
  let pixel = 1. / (wide * frame.scale);
  let cover = smoothstep(-pixel, pixel, inside) * unhidden(in.spot);
  if (cover <= .003) { discard; }
  // White only at its root, and vermilion along its edges up to the tip.
  let heat = min(in.looks.x, 1.) + .13 - .58 * s + .92 * (min(inside, .66) - .34) + .34 * forms - .52 * in.size.x - .8 * veins(in.spot, frame.time) * smoothstep(.75, .2, s);
  let tone = i32(its.tone); let soft = clamp(1.4 * pixel, .005, .04);
  let shows = cover * smoothstep(FROM[tone] - soft, FROM[tone] + soft, max(heat, mix(.245, .93, smoothstep(1.02, 1.42, in.looks.x))));
  return vec4f(FLAT[tone] * edged(pixelOf(in.position) / frame.pixels), 1.) * shows;
}`;

/** The ground around the blast as far as its dust goes, and so high up as that stands. */
export const CARPET = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let wide = its.front * 1.36; let deep = wide * ${TILT}; let far = its.behind > .5; let p = vec2f((corner.x * 2. - 1.) * wide, mix(select(-deep, -4., far), 1.4 * its.high + select(0., deep, far), corner.y));
  return Between(clip(its.origin + p * frame.scale), p);
}`;
/**
 * The dust that rolls out over the ground, as soft as the mist of this valley and in its colours: rolls that lie across its way, large ones here and small ones there, with a low ragged front. Behind it the ground is swept, and only streaks that
 * point away from the blast are left. How high it stands at a spot of the ground follows from that, and one looks down on it at a slant: so it is followed from its highest billows down to the ground until something is met.
 */
export const DUST = `
${constants({ lies: TILT, rises: RISE })}
${EDGES}
fn grain(at: vec2f) -> vec4f { return textureSampleLevel(grainMap, tiled, at, 0.); }
/** What is the same for all that lies above one another in a pixel: how far behind the rest the front lags there, where small rolls take the place of large ones, and how ragged its edge is. */
var<private> ragged: vec3f;
/** How far a spot on the ground is on the way to the front. */
fn on_way(g: vec2f) -> f32 { return length(g) / its.front * ragged.x; }
/** How high it stands at a spot on the ground, and the hills there. It turns over outwards as it goes. The finest of them count for little, and are left out on the way to the surface. */
fn stands(g: vec2f, fine: bool) -> vec2f {
  let turn = atan2(g.y, g.x) / 6.28319; let t = its.age; let which = ragged.y; let out_ = on_way(g); let deep = log(max(out_, .02));
  let a = textureSampleLevel(hills, tiled, vec2f(turn * 3., .80 * deep - .07 * t), 0.).r; let b = textureSampleLevel(hills, tiled, vec2f(turn * 7. + .12 * (a - .6), 1.9 * deep - .15 * t + .2 * a), 0.).r; var c = .72;
  if (fine) { c = textureSampleLevel(hills, tiled, vec2f(turn * 17. + .14 * (b - .6), 4.1 * deep - .30 * t + .3 * b), 0.).r; }
  let forms = mix(.62 * a + .26 * b + .12 * c, .20 * a + .46 * b + .34 * c, which);
  let rim = (out_ * ragged.z - .84) / .17; let body = (smoothstep(1.10, .80, out_ * ragged.z - .22 * (forms - .66)) * mix(.05, .72, smoothstep(.24, .78, out_)) + .52 * exp(-rim * rim)) * smoothstep(its.hole - 5., its.hole + 14., length(g)) * mix(1.15, .62, which);
  return vec2f(its.high * (body * max(2.1 * forms - .80, .02) - its.gone * (1.32 - forms)), forms);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at; let deep = its.high * 1.25; var h = deep; let down = deep / 11.; var found = false; var above = 0.; var ground_ = vec2f(p.x, p.y / LIES); var here_ = vec2f(0.);
  let around_ = vec2f(p.x, (p.y - .35 * deep * RISES) / LIES); let turned = atan2(around_.y, around_.x) / 6.28319;
  ragged = vec3f(1. + .62 * (textureSampleLevel(grainMap, tiled, vec2f(turned * 2., .13), 1.).r - .5), smoothstep(.40, .62, grain(vec2f(turned * 3. + .2, .40 * log(max(length(around_) / its.front, .02)) - .03 * its.age)).b), 1. + .30 * (grain(vec2f(turned * 9., .61)).g - .5));
  // Beyond its front there is nothing, neither on the ground nor over it.
  let low = on_way(ground_); let high = on_way(vec2f(p.x, (p.y - deep * RISES) / LIES));
  if (min(low, high) > 1.38) { discard; }
  if (max(low, high) > .20) {
    for (var i = 0; i < 11; i++) {
      let s = stands(vec2f(p.x, (p.y - h * RISES) / LIES), false);
      if (s.x >= h) {
        // Between this step and the one before, found in two more steps.
        var low_ = h; var high_ = h + down; var under = s.x - h; var over_ = above;
        for (var j = 0; j < 2; j++) {
          let middle = mix(low_, high_, clamp(under / max(under + over_, .001), .08, .92)); let there = stands(vec2f(p.x, (p.y - middle * RISES) / LIES), true).x - middle;
          if (there >= 0.) { low_ = middle; under = there; } else { high_ = middle; over_ = -there; }
        }
        h = mix(low_, high_, clamp(under / max(under + over_, .001), 0., 1.)); ground_ = vec2f(p.x, (p.y - h * RISES) / LIES); here_ = stands(ground_, true); found = true; break;
      }
      above = h - s.x; h -= down;
    }
  }
  // The far half lies behind the fire, and the near one before it.
  let side = smoothstep(-3., 3., ground_.y); let shown = select(1. - side, side, its.behind > .5) * its.amount;
  if (shown <= .003) { discard; }
  let r = max(length(ground_), .01); let way = ground_ / r; let near = exp(-r / 105.); let turn = atan2(ground_.y, ground_.x) / 6.28319;
  let streak = grain(vec2f(turn * 23., r * .0034 - .05 * its.age)).g * .6 + grain(vec2f(turn * 61., r * .006 - .09 * its.age)).b * .4;
  let thin = smoothstep(.40, .68, streak) * smoothstep(its.front, its.front * .55, r) * smoothstep(its.hole, its.hole + 22., r) * .20;
  var paint = vec4f(vec3f(.50, .49, .52) * its.night + vec3f(.58, .54, .52) * its.glare * near * .8, 1.) * thin;
  if (found && h > .2) {
    // What rises towards us from the fire is dark, and what falls away towards it is lit. All edges are drawn with a wet brush.
    let d = 3.4; let slope = (stands(ground_ - way * d, true).x - stands(ground_ + way * d, true).x) / (2. * d); let west = (stands(ground_ + vec2f(-d, d * .8), true).x - here_.x) / d; let own = (grain(p / 52.).g - .5) * .16;
    // At first these are heavy rolls. As they come to rest they lose their edges and their weight, and what is left are wisps like those of this valley, which blow away from where it was.
    let rests = smoothstep(1.3, 3.8, its.age); let blown = grain(vec2f(turn * 9., r * .0036 - .045 * its.age)).g * .55 + grain(vec2f(turn * 26., r * .0062 - .07 * its.age)).b * .45;
    let tone = .52 - .26 * west + .55 * (here_.y - .68) + own; var c = mix(vec3f(.285, .275, .325), vec3f(.430, .415, .445), smoothstep(mix(.31, .02, rests), mix(.43, .66, rests), tone)); c = mix(c, vec3f(.610, .592, .600), smoothstep(mix(.56, .34, rests), mix(.70, .98, rests), tone)); c = mix(c, vec3f(.560, .600, .615), .62 * rests);
    let gives = c + .08; c *= its.night; let faces = -slope * .75 + .5 * (here_.y - .62) + own; c += gives * its.glare * near * (.75 * smoothstep(-.32, .06, faces) + 1.0 * smoothstep(.10, .42, faces));
    // Thin where it is low, so that the river and the trees show through.
    let cover = smoothstep(.1, 5. + 12. * (1. - its.amount) + 22. * rests, h) * mix(.90, .74 * smoothstep(.34, .64, blown), rests); paint = vec4f(c, 1.) * cover + paint * (1. - cover);
  }
  if (paint.a <= .003) { discard; }
  return paint * vec4f(vec3f(edged(pixelOf(in.position) / frame.pixels)), 1.) * shown;
}`;

/** The foot of the fire along the line: what burns on the ground there, and the dust in which that sinks and which glows with it. */
export const CURTAINS = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) out_: f32, @location(2) spot: vec2f }
@vertex fn vertex(@location(0) spot: vec4f) -> Between {
  let up = mix(-17., 24., spot.w * .5 + .5); let there = vec2f(spot.x, spot.y + up);
  return Between(clip(its.origin + there * frame.scale), vec2f(spot.x, up), spot.z, there);
}`;
export const CURTAIN = `
${constants({ lies: TILT })}
${EDGES}
${TONES}
${HILL}
${RELIEVED}
${HIDDEN}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let x = in.at.x; let up = in.at.y; let far = abs(in.out_); let t = its.age; let own = t - .02 - .46 * far; if (own <= 0.) { discard; }
  let shown = unhidden(in.spot); if (shown <= .003) { discard; }
  // It swells where flames stand and rolls away from the blast, with hardly any of it in between.
  let runs = sign(x) * 16. * t; let grain = textureSampleLevel(grainMap, tiled, vec2f((x - runs) / 190., up / 90. + .2), 0.); let crowd = smoothstep(.26, .66, grain.r * .6 + textureSampleLevel(grainMap, tiled, vec2f((x - runs) / 62., .37), 0.).g * .4);
  let a = hill(vec2f((x - runs) / 58., (up - 16. * t) / 34.)); let b = hill(vec2f((x - runs) / 27. + .2 * (a.x - .6), (up - 26. * t) / 17.)); let forms = .60 * a.x + .40 * b.x;
  // Thick here and thin there, and in between only a glow is left.
  let heat = mix(.30, 1.24, smoothstep(.16, .66, crowd)) - 1.45 * own / (.60 + .55 * crowd) - (.50 - .22 * crowd) * abs(up - .3 - .8 * crowd) / smoothstep(0., .14, own) + 1.45 * (forms - .66); let soft = clamp(1.3 / (9. * frame.scale), .008, .05);
  let burns = smoothstep(.24 - soft, .24 + soft, heat) * smoothstep(1., .94, far); var paint = vec4f(burning(heat, soft), 1.) * burns;
  // Upwards the dust ends in heads, and downwards it runs out over the meadow. Both ends are as soft as the mist that lies there.
  let swells = smoothstep(.04, .50, own) * (1. - smoothstep(.80, 1.9, own)) * (1. - far * far); let high = (2. + 11. * crowd) * swells;
  let over = high * (.40 + 1.5 * (forms - .22)) - up; let below = up + 7. + 13. * grain.g * crowd + 8. * (forms - .7); let cover = smoothstep(-2.4, 5., over) * smoothstep(-5., 6., below) * swells;
  if (cover > .003) {
    let tone = .5 + .55 * (forms - .66) + .016 * (up - .5 * high) + .3 * (grain.b - .5); var c = mix(vec3f(.400, .365, .385), vec3f(.540, .500, .500), smoothstep(.30, .56, tone)); c = mix(c, vec3f(.670, .620, .600), smoothstep(.52, .84, tone));
    // The fire over it lights its heads, and shines through where it is thin.
    let hot = exp(-2.1 * own) * (.40 + .60 * crowd) * (.35 + .65 * smoothstep(-6., 4., up)); let glows = .45 + .75 * smoothstep(.50, .84, forms);
    c = c * its.night + (c + .08) * its.glare * .34 + mix(vec3f(.80, .20, .05), vec3f(1., .62, .24), smoothstep(.25, .80, hot * glows)) * hot * glows * .95;
    let part = cover * .84 * (1. - .75 * burns * smoothstep(-3., 3., up)); paint = vec4f(c, 1.) * part + paint * (1. - part);
  }
  if (paint.a <= .003) { discard; }
  return paint * vec4f(vec3f(edged(pixelOf(in.position) / frame.pixels)), 1.) * shown;
}`;

/** The fire that runs out over the ground from under the ball of light. */
export const SPILLS = `
${constants({ lies: TILT })}
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between { let p = (corner * 2. - 1.) * its.reach * 1.5 * vec2f(1., LIES); return Between(clip(its.origin + p * frame.scale), p); }`;
/** It lies flat, with fingers that all point away from the blast, and is torn to shreds as it burns out. */
export const SPILL = `
${EDGES}
${TONES}
${HILL}
${RELIEVED}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let there = relieved(in.at); let g = vec2f(in.at.x, (in.at.y - there.x) / LIES); let far = max(length(g), .01); let t = its.age; let out_ = far / its.reach; if (out_ > 1.5) { discard; }
  let turn = atan2(g.y, g.x) / 6.28319; let a = hill(vec2f(turn * 3. + .2, far / 420. - .7 * t)).x; let b = hill(vec2f(turn * 9. + .16 * (a - .6), far / 260. - 1.2 * t)).x; let c = hill(vec2f(turn * 29. + .12 * (b - .6), far / 150. - 1.9 * t)).x;
  let forms = .40 * a + .36 * b + .24 * c; let dies = smoothstep(.36, 1.30, t);
  let whole = 1.02 - out_ + 1.55 * (forms - .66) - dies * (1.62 - .95 * forms); let px = 1.4 / (its.reach * frame.scale) + .004;
  let cover = smoothstep(-px, px, whole) * smoothstep(.006, .018, there.z); if (cover <= .003) { discard; }
  let heat = 1.30 - .72 * out_ + .95 * (forms - .66) + .62 * min(whole, .4) - .95 * t; let soft = .012 + px;
  return vec4f(burning(max(heat, .12), soft) * edged(pixelOf(in.position) / frame.pixels), 1.) * cover;
}`;
