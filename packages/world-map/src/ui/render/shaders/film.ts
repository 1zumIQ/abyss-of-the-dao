import { WATER_EDGE, WATER_GROUND, WATER_REACH, WATERS } from '../../art/wonders';
import { float } from './numbers';

const [west, south, east, north] = WATERS.breach.area;

/**
 * The sea round the Kun, on one side of it: `layer` 0 is all of it, for the Kun is drawn over that, and 1 what is before the Kun. A frame of its film is a sheet. From its top to its
 * bottom, in thirteenths of its height, it holds: eight of the water in its colours on a plain dark ground; four of how much of the map it covers, on the left, and how far each spot lies within
 * what is before the Kun, on the right, so that a crest is as sharp against the fish as the screen is at every zoom; and one of the way to the next frame. That tells, for what is seen half-way, how
 * far it moves from one to the other, first to the east, then to the south, and in the last fifth which of the two shows it, where another wave hides it in one of them. Each frame is carried to
 * where its water is now, for a screen shows more of them in a second than a film has.
 */
export const FILM = `
const WIDE = vec2f(${float(east - west)}, ${float(north - south)});
const GROUND = vec3f(${WATER_GROUND.map((channel) => float(channel / 255)).join(', ')});
struct Water { colour: vec3f, brightest: f32, cover: f32, within: f32 }
/** How much lighter than the plain ground it is. */
fn lighter(colour: vec3f) -> f32 { let more = colour - GROUND; return max(more.r, max(more.g, more.b)); }
/** A part of a frame: where it begins and how large it is. */
fn planeOf(film: texture_2d<f32>, at: vec2f, from_: vec2f, size: vec2f) -> vec3f {
  // None may show at the edge of another.
  let rim = 1.5 / (size * vec2f(textureDimensions(film)));
  return textureSampleLevel(film, clamped, from_ + clamp(at, rim, 1. - rim) * size, 0.).rgb;
}
fn colourIn(film: texture_2d<f32>, at: vec2f) -> vec3f { return planeOf(film, at, vec2f(0.), vec2f(1., 8. / 13.)); }
fn waterIn(film: texture_2d<f32>, at: vec2f) -> Water {
  let own = colourIn(film, at); let cover = planeOf(film, at, vec2f(0., 8. / 13.), vec2f(.5, 4. / 13.)).g;
  let within = (planeOf(film, at, vec2f(.5, 8. / 13.), vec2f(.5, 4. / 13.)).g * 2. - 1.) * ${float(WATER_EDGE)};
  // The codec softens what is finest, and so does the mean of two frames, or every other picture would be blurred. What a spot has more than its neighbours it gets once more.
  let next = 1.25 / (vec2f(1., 8. / 13.) * vec2f(textureDimensions(film))); let across = vec2f(next.x, -next.y);
  let a = colourIn(film, at + next); let b = colourIn(film, at - next); let c = colourIn(film, at + across); let d = colourIn(film, at - across);
  let brightest = max(lighter(own), max(max(lighter(a), lighter(b)), max(lighter(c), lighter(d))));
  return Water(own + (.5 + 1.2 * its.share * (1. - its.share)) * (own - (a + b + c + d) / 4.), brightest, cover, within);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // The way of the water to the next frame, as a share of the film.
  let size = vec2f(.4, 1. / 13.); let top = 12. / 13.;
  let way = (vec2f(planeOf(picture, in.at, vec2f(0., top), size).g, planeOf(picture, in.at, vec2f(.4, top), size).g) * 2. - 1.) * ${float(WATER_REACH)} / WIDE;
  let first = waterIn(picture, in.at - way * its.share); let second = waterIn(home, in.at + way * (1. - its.share));
  // Where one wave passes another only one of them shows what is seen there now. Where that is not sure either, a mean of both is what a fast wave leaves in the eye.
  let apart = abs(first.colour - second.colour);
  let shown = planeOf(picture, in.at, vec2f(.8, top), vec2f(.2, 1. / 13.)).g - .5;
  let share = clamp(its.share + 4. * its.share * (1. - its.share) * shown * smoothstep(.12, .3, max(apart.r, max(apart.g, apart.b))), 0., 1.);
  let colour = clamp(mix(first.colour, second.colour, share), vec3f(0.), vec3f(1.));
  if (its.layer > .5) {
    let sharp = .6 / frame.scale;
    return vec4f(colour, 1.) * smoothstep(-sharp, sharp, mix(first.within, second.within, share));
  }
  // Foam and strokes cover by how light they are, which is told more finely than what lies within the outline of the water. At its edge foam covers as much as it still has of the light beside it, or it
  // would get a dark outline. The plain ground is taken out again where the sea of the map shows.
  let full = max(.55, mix(first.brightest, second.brightest, share));
  let cover = max(smoothstep(.5, 1., mix(first.cover, second.cover, share)), clamp(lighter(colour) / full, 0., 1.));
  return vec4f(max(colour - GROUND * (1. - cover), vec3f(0.)), cover);
}
`;
