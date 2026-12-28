import { LAYER, MANNER } from '../contract';
import { WIND } from './movement';
import { constants, inMaps, LUMA, MAPS } from './numbers';
import { WRITTEN } from './tiles';

/**
 * A piece cut out of the painting, on a mesh fine enough to bend. It turns about its hinge, the more
 * the nearer to its free end where wings and cloth give way; everything is measured from where it was painted.
 */
export const PIECE = `
struct Piece {
  @location(0) corner: vec2f,   // over the piece, from its north-west corner
  @location(1) sheet: vec4f,    // its picture: corner and size, in pixels of the sheet
  @location(2) lies: vec4f,     // where it was painted: north-west corner and size, in pixels
  @location(3) held: vec4f,     // the hinge, and the way from there to the free end
  @location(4) pose: vec4f,     // how far it has moved, its tilt, and how flat the plane lies in which it turns
  @location(5) give: vec4f,     // turn of the root and of the tip, how far waves blow it about and where they are
  @location(6) spot: vec4f,     // the hinge on the ground in 亿里, the layer, and how plain it shows
  @location(7) more: vec4f,     // its manner, how wide it looks, how far its middle rises in pixels, and the length of a wave in radians
}
struct Between {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f, @location(1) over: vec2f, @location(2) painted: vec2f,
  @location(3) light: f32,
  @location(4) high: f32,       // how far above the line of a hull, in lengths from the hinge to the free end
  @location(5) @interpolate(flat) sheet: vec4f, @location(6) @interpolate(flat) layer: f32, @location(7) @interpolate(flat) shown: f32,
}
${constants(LAYER)}
/** A chain is held at its hinge and only stretches; a bird has a free end on either side; what hangs swings with the wind. */
${constants(MANNER)}
${WIND}
@vertex fn vertex(piece: Piece) -> Between {
  let sheet = piece.sheet; let held = piece.held; let pose = piece.pose; let give = piece.give; let more = piece.more; let layer = piece.spot.z;
  var out: Between;
  out.layer = layer;
  out.shown = piece.spot.w;
  out.light = 1.;
  out.sheet = sheet;
  let over = piece.corner + (piece.corner - .5) * 2. * select(0., its.halo, layer == WATER || layer == BOAT) / sheet.zw;
  out.over = over;
  out.at = (sheet.xy + over * sheet.zw) / vec2f(textureDimensions(picture));
  var p = vec2f(piece.lies.x + over.x * piece.lies.z, piece.lies.y - over.y * piece.lies.w);
  out.painted = vec2f(p.x - its.window.x, its.window.y - p.y) / its.window.z;
  p -= held.xy;
  let reach = length(held.zw);
  let along = held.zw / reach; let across = vec2f(-along.y, along.x);
  var q = vec2f(dot(p, along), dot(p, across) / pose.w);
  out.high = (q.y - .17 * q.x) / reach;        // all boats are painted from the same side, their sterns a little higher
  let share = q.x / reach; let side = select(1., sign(share), more.x == WINGS);
  // How hard the wind blows where it is held, for what swings or waves.
  var wind = 1.;
  if (more.x == SWINGS || give.z > 0.) { wind = .3 + .7 * gust(piece.spot.xy); }
  let turn = pose.z * select(1., wind, more.x == SWINGS) + side * smoothstep(0., .22, share * side) * mix(give.x, give.y, clamp(share * side, 0., 1.));
  // The flank of a sleeper rises; its feet, its head and its tail do not.
  q.x = q.x * more.y + more.z * smoothstep(0., .8, share) * exp(-q.y * q.y / (1.4 * reach * reach));
  q = vec2f(q.x * cos(turn) - q.y * sin(turn), q.x * sin(turn) + q.y * cos(turn));
  if (give.z > 0. && share > 0.) {
    // Waves run from where the cloth is held to its free end, and the folds that face the sky catch the light.
    let wave = give.w - share * more.w;
    q.y += reach * .024 * give.z * wind * share * (sin(wave) + .35 * sin(wave * 1.73 + 1.));
    out.light += .2 * min(give.z, 1.) * wind * smoothstep(0., .5, share) * cos(wave - .6);
  }
  p = held.xy + pose.xy * select(1., clamp(share, 0., 1.), more.x == STRETCHES) + along * q.x + across * q.y * pose.w;
  out.position = clip(p);
  return out;
}
`;

export const PAINT = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  return textureSample(picture, clamped, in.at) * its.opacity * in.shown * vec4f(vec3f(in.light), 1.);
}
`;

/** The outline of a piece that is solid. What a boat mirrors in the water is thinner than the boat and stays part of the water, and mist laps at the foot of an isle. */
export const OUTLINE = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // An isle stands in the mist with its foot. The glow round the lamps of a boat belongs to it, and their mirrored light below its hull to the water.
  let a = textureSample(picture, clamped, in.at).a; let boat = in.layer == BOAT;
  var firm = select(smoothstep(.62, .85, a), smoothstep(.10, .34, a), boat);
  // Mist displaced past a soft silhouette can pick up the tips of the pines a second time.
  if (its.halo > 0.) { firm = smoothstep(.015, .24, textureSampleLevel(picture, clamped, in.at, log2(its.halo)).a); }
  let bare = select(select(1., smoothstep(-.34, -.22, in.high), boat), smoothstep(1., .62, in.over.y), in.layer == ISLE);
  return vec4f(its.opacity * in.shown * firm * bare);
}
`;

/**
 * The same piece in the maps. Its paint holds still, so that neither water nor mist bends it, and what is alive on it,
 * lamps and leaves, comes along from where it was painted. Where a boat was painted there is open water without its lamps.
 */
export const STILL = `
${WRITTEN}
${LUMA}
@fragment fn fragment(in: Between) -> Written {
  let layer = in.layer; let over = in.over; let opacity = its.opacity * in.shown;
  let size = vec2f(textureDimensions(picture)); let at = (in.sheet.xy + clamp(over, vec2f(0.), vec2f(1.)) * in.sheet.zw) / size;
  // The maps are coarser than the sheet, so the pole of a lamp is looked for in the sheet's own pixels, or water would bend it.
  // The water goes on under a boat: its outline alone holds the ripples off.
  var a = 0.; let far = max(2.4, .5 * fwidth(over.x) * in.sheet.z);
  for (var i = 0; i < 9; i++) { a = max(a, textureSampleLevel(picture, clamped, at + vec2f(vec2i(i % 3 - 1, i / 3 - 1)) * far / size, 0.).a); }
  let beyond = length(max(abs(over - .5) - .5, vec2f(0.)) * in.sheet.zw); let inside = step(beyond, 0.);
  let water = layer == WATER; let boat = layer == BOAT; let behind = layer == BEHIND;
  let sure = opacity * inside * select(select(select(smoothstep(.62, .85, a), smoothstep(.1, .4, a), layer == GHOST), 0., layer == RUNS), a, water);
  let own = textureSample(picture, clamped, at);
  // The light of a lamp reaches a little beyond the boat that carries it.
  let lit = opacity * smoothstep(.02, .3, textureSampleLevel(picture, clamped, at, 4.).a) * (1. - smoothstep(0., its.halo, beyond));
  // The sky between branches was cut out with them: it is pale without the warmth of a blossom, and no leaf that a gust could turn.
  let hue = own.rgb / max(own.a, .01);
  let leaf = max(smoothstep(.06, .14, hue.r - hue.b), smoothstep(.62, .46, dot(hue, LUMA)));
  let carried = apart(home, ${inMaps('in.painted', MAPS.indexOf('things'))}, 0.) * vec3f(leaf, 1., 1.) * its.awake;
  return Written(
    vec4f(128. / 255., 128. / 255., select(.5, 0., water), select(sure, 0., behind || boat)),
    // Mist hangs right up to the piece: any margin would show as a bare rim around it. It laps at the foot of an isle.
    vec4f(0., 0., 0., select(opacity * inside * own.a * select(1., smoothstep(1., .62, over.y), layer == ISLE), 0., behind || layer == RUNS)),
    vec4f(select(carried, vec3f(0.), layer == GROUND || water || behind), select(sure, lit, water || boat)),
  );
}
`;

/** A stretch of a wheel between two of its rings. */
export const RING = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }    // how far round from the east, and the row of the band
/** Where a ring, given by its middle and half axes in pixels, lies at an angle. */
fn on(ring: vec4f, tilt: f32, angle: f32) -> vec2f {
  let p = ring.zw * vec2f(cos(angle - tilt), sin(angle - tilt));
  return ring.xy + vec2f(p.x * cos(tilt) - p.y * sin(tilt), p.x * sin(tilt) + p.y * cos(tilt));
}
/** The corner runs round the wheel from the east, and from the inner ring to the outer one; \`turn\` holds the tilt of either ring and the rows of the band that lie on them. */
@vertex fn vertex(@location(0) corner: vec2f, @location(1) inner: vec4f, @location(2) outer: vec4f, @location(3) turn: vec4f) -> Between {
  let angle = corner.x * 6.283185;
  return Between(clip(mix(on(inner, turn.x, angle), on(outer, turn.y, angle), corner.y)), vec2f(corner.x, mix(turn.z, turn.w, corner.y)));
}
`;

export const BAND = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // The band closes on itself: its two ends are painted a few pixels past each other, and how fast it runs is measured before it wraps.
  let at = in.at; let band = its.band; let veil = its.veil;
  let size = vec2f(textureDimensions(picture)); let run = at * vec2f(band.z, 1.);
  let c = textureSampleGrad(picture, clamped, (band.xy + vec2f(fract(at.x - its.turned) * band.z, at.y)) / size, dpdx(run) / size, dpdy(run) / size);
  let v = textureSampleLevel(picture, clamped, (veil.xy + vec2f(at.x, at.y / band.w) * veil.zw) / size, 0.);
  return vec4f(c.rgb * (1. - v.a) + v.rgb * c.a, c.a) * its.opacity;
}
`;
