import { FRAMES_A_SECOND, WATER_REACH, WATERS } from '../../art/wonders';
import { float, LUMA } from './numbers';

const [west, south, east, north] = WATERS.breach.area;

/**
 * One layer of the filmed sea: 0 is behind the Kun, 1 before it. A frame holds side by side what lies behind and what lies
 * before, and from its top to its bottom, in thirteenths of its height: eight of colours, four of how far they hide the map,
 * and one of how far the water moves until the next frame, first to the east, then to the south. The colours are kept as the
 * square roots of how far they are from the tint of foam, or the night would come in steps, and twice as gaudy, or the codec
 * would turn the foam to cream. By its motion each of two frames is carried to where the water is now, for a screen shows
 * more of them than the film has.
 */
export const FILM = `
${LUMA}
const WIDE = vec2f(${float(east - west)}, ${float(north - south)});
const FOAM = vec3f(.88, .955, 1.);
struct Sea { colour: vec3f, hides: f32 }
/** The colours, how far they hide the map, and the motion in one direction: where each begins in a frame, and how large it is. */
fn planeOf(film: texture_2d<f32>, at: vec2f, from_: vec2f, size: vec2f) -> vec3f {
  // None may show at the edge of another.
  let rim = 1.5 / (size * vec2f(textureDimensions(film)));
  return textureSampleLevel(film, clamped, from_ + clamp(at, rim, 1. - rim) * size, 0.).rgb;
}
fn paint(film: texture_2d<f32>, at: vec2f) -> vec3f { return planeOf(film, at, vec2f(.5 * its.layer, 0.), vec2f(.5, 8. / 13.)); }
fn seaIn(film: texture_2d<f32>, at: vec2f) -> Sea {
  let own = paint(film, at); let hides = planeOf(film, at, vec2f(.5 * its.layer, 8. / 13.), vec2f(.5, 4. / 13.)).g;
  if (max(own.g, hides) < .008) { return Sea(vec3f(0.), 0.); }
  // The codec softens what is finest, and so does the mean of two frames, or every other picture would be blurred. What a spot has more than its neighbours it gets once more.
  let next = 1.25 / (vec2f(.5, 8. / 13.) * vec2f(textureDimensions(film))); let across = vec2f(next.x, -next.y);
  let around = (paint(film, at + next) + paint(film, at - next) + paint(film, at + across) + paint(film, at - across)) / 4.;
  let sharp = max(own + (.8 + 1.2 * its.share * (1. - its.share)) * (own - around), vec3f(0.));
  let root = mix(vec3f(dot(sharp, LUMA)), sharp, .5);
  return Sea(root * root * FOAM, hides);
}
/** How far the water moves until the next frame, as a share of the layer. */
fn moves(film: texture_2d<f32>, at: vec2f) -> vec2f {
  let from_ = vec2f(.5 * its.layer, 12. / 13.); let size = vec2f(.25, 1. / 13.);
  return (vec2f(planeOf(film, at, from_, size).g, planeOf(film, at, from_ + vec2f(.25, 0.), size).g) * 2. - 1.) * ${float(WATER_REACH)} / WIDE;
}
/** Fine lace at a spot, in 亿里: above 0 on a thread and below it in a mesh. */
fn threads(spot: vec2f) -> f32 {
  let bent = spot + (textureSampleLevel(grainMap, tiled, spot / 610., 0.).rg - .5) * 110.;
  let wide = textureSampleLevel(grainMap, tiled, bent / 148., 0.); let fine = textureSampleLevel(grainMap, tiled, bent / 71. + .37, 0.);
  let line = max(1. - smoothstep(0., .10, abs(wide.r + .16 * (fine.a - .5) - .5)), 1. - smoothstep(0., .13, abs(fine.b + .2 * (wide.a - .5) - .5)));
  return line * (.6 + .8 * smoothstep(.3, .7, wide.g)) - .42;
}
/** Seconds in which a thread is carried along before another takes its place. */
const CARRIED = .36;
/** A film is only as sharp as its pixels. So threads of foam go along with the water, as sharp as the screen, and take their light from the film. */
fn laced(sea: Sea, at: vec2f, way: vec2f) -> vec3f {
  let tone = dot(sea.colour, LUMA) / max(sea.hides, .12); let light = smoothstep(.08, .4, tone);
  if (light <= 0.) { return sea.colour; }
  let turn = frame.time / CARRIED; let a = fract(turn); let b = fract(turn + .5); let run = way * WIDE * ${float(FRAMES_A_SECOND)} * CARRIED;
  let lace = mix(threads(at * WIDE - run * (a - .5) + floor(turn) * vec2f(41., 67.)), threads(at * WIDE - run * (b - .5) + floor(turn + .5) * vec2f(29., 83.)), abs(2. * a - 1.));
  // Between the white of the crests and the dark of the calm sea foam is blue. In fine threads the codec leaves it grey.
  let blue = smoothstep(.10, .20, tone) * (1. - smoothstep(.35, .80, tone));
  return sea.colour * mix(vec3f(1.), vec3f(.78, 1.01, 1.15), blue) * (1. + .26 * lace * light);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let way = mix(moves(picture, in.at), moves(home, in.at), its.share);
  let first = seaIn(picture, in.at - way * its.share); let second = seaIn(home, in.at + way * (1. - its.share));
  let sea = Sea(mix(first.colour, second.colour, its.share), mix(first.hides, second.hides, its.share));
  return vec4f(laced(sea, in.at, way), sea.hides);
}
`;

/** The drops that the sea sheds. A film would blur them, so each flies on its own: thrown up, slowed by the air, drawn out by its speed as the eye sees it. */
export const SPRAY = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) bright: f32 }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) leaves: vec4f, @location(2) flies: vec4f, @location(3) lives: vec3f) -> Between {
  let age = its.since - lives.x; let left = lives.y - its.since;
  if (age <= 0. || left <= 0. || flies.w * its.side < 0.) { return Between(vec4f(0., 0., 0., 1.), vec2f(0.), 0.); }
  let keeps = exp(-flies.z * age);
  let at = leaves.xy + flies.xy * age + (leaves.zw - flies.xy) * (1. - keeps) / flies.z;
  let way = mix(flies.xy, leaves.zw, keeps) * frame.scale;
  let thick = 1.1 * abs(flies.w) * frame.scale; let wide = max(thick, .5 * frame.ratio); let long = wide + length(way) * .0085;
  let along = normalize(way + vec2f(0., .001)); let p = corner * 2. - 1.;
  let pixel = .5 * frame.pixels + (at - frame.camera.xy) * frame.scale + along * p.y * long + vec2f(-along.y, along.x) * p.x * wide;
  // What is thinner than a pixel or drawn out is fainter by as much.
  let bright = 2.1 * lives.z * min(1., thick / wide) * sqrt(wide / long) * smoothstep(0., .06, age) * smoothstep(0., .14, left);
  return Between(clip(pixel), p, bright);
}
`;
export const DROP = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let shape = exp(-3.2 * in.at.x * in.at.x) * (1. - smoothstep(.8, 1., abs(in.at.x))) * (1. - smoothstep(.15, 1., abs(in.at.y)));
  return vec4f(mix(vec3f(.46, .70, .86), vec3f(.95, .985, 1.), smoothstep(.1, .8, in.bright)), 1.) * shape * min(in.bright, 1.);
}
`;
