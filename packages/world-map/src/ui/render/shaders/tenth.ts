import { TENTH as room } from '../../art/tenth';
import { EDGES, float, vector } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

const { tile: { side, height }, sheet: { x, y, cell, columns, reaches, drawn, falls } } = room;

/** A cold edge to the gold in the afterglow. The light on the sill comes from inside, and goes out behind the silk. */
const TENTH = `
${EDGES}
const GRID = ${float(columns)};
fn drawing(at: vec2f, index: f32, level: f32) -> vec4f {
  let row = floor(index / GRID);
  return textureSampleLevel(curtain, clamped, (vec2f(index - row * GRID, row) + at) / GRID, level);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at * ${vector(side, height)};
  let uv = (p - ${vector(x, y)}) / ${float(cell)};
  var ink = textureSample(picture, clamped, in.at);
  if (its.pose >= 0. && all(uv > vec2f(.03)) && all(uv < vec2f(.97))) {
    let level = clamp(log2(f32(textureDimensions(curtain).x) * frame.grain.x * ${float(side / cell / columns)} / its.area.z), 0., 3.);
    let first = floor(its.pose);
    let silk = mix(drawing(uv, first, level), drawing(uv, min(first + 1., ${float(falls)}), level), fract(its.pose));
    ink = silk + ink * (1. - silk.a);
  }

  let lit = 1. - smoothstep(${float(reaches)}, ${float(drawn)}, its.pose);
  let flicker = .91 + .07 * sin(frame.time * 5.7) + .02 * sin(frame.time * 12.9);
  let wick = (uv - vec2f(.28, .52)) * vec2f(1.1, .95);
  let light = exp(-dot(wick, wick) * 2.6) * flicker * lit;
  let edge = edged((its.area.xy + its.area.zw * in.at) / frame.pixels);
  let gleam = smoothstep(.32, .88, ink.r) * (.064 + .62 * its.flash);
  let colour = ink.rgb * vec3f(.96, .99, 1.025) * edge + vec3f(.32, .68, 1.) * gleam;
  let candle = vec3f(1., .5, .13) * light * (.125 + .17 * its.gaze);
  // Fog crosses the masonry as the light recedes. Nothing solid moves.
  let mist = textureSample(grainMap, tiled, p * vec2f(.002, .005) - vec2f(frame.time * .036, 0.)).r;
  let showing = its.opacity + 2.8 * its.opacity * (1. - its.opacity) * (.5 - mist);
  let cold = vec2f(.51, .54) - in.at;
  let haze = vec3f(.04, .11, .175) * mist * (1. - smoothstep(0., .21, dot(cold, cold))) * (1. - ink.a);
  return vec4f(colour + candle + haze, ink.a) * clamp(showing, 0., 1.);
}`;

export const STAGES = {
  tenth: [RECTANGLE, TENTH],
} satisfies Stages;
